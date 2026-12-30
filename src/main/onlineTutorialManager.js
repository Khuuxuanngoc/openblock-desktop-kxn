import {app} from 'electron';
import crypto from 'crypto';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import {URL, fileURLToPath, pathToFileURL} from 'url';

import {
    sanitizeAssetFileName,
    unpackTutorialsFromArchiveBuffer
} from '../common/tutorialPackage';
import builtinSequenceTutorial from './builtinTutorialsData';
import {isOfficialRegistryUrl} from '../common/developerAttribution';
import {
    DEFAULT_TUTORIALS_NAME,
    DEFAULT_TUTORIALS_REPO,
    STORE_SCHEMA_VERSION,
    buildUpdatedCatalogCache,
    cacheImageFields,
    downloadImageAsDataUri,
    normalizeGitHubFileUrl,
    parseGitHubRepoUrl,
    parseRawGitHubUrl,
    readCachedCatalog,
    requestFreshBuffer,
    resolveGitHubCandidateBranches,
    resolveStoredRegistries,
    resolveUrlRelative
} from './githubRegistryClient';

const DEFAULT_TUTORIALS_URL =
    `https://raw.githubusercontent.com/${DEFAULT_TUTORIALS_REPO}/main/tutorials.json`;

/**
 * Determine whether a repository URL or owner/repo string refers to MKEBlock's hidden built-in
 * official tutorial repository (always enabled in background and never exposed or removable in UI).
 * @param {string} rawUrl - URL or `owner/repo` shorthand.
 * @returns {boolean} true if URL points to the built-in official MKE tutorial repository.
 */
const isOfficialTutorialRepoUrl = rawUrl => {
    const clean = String(rawUrl || '').trim();
    if (!clean) {
        return false;
    }
    return /khuuxuanngoc\/myblocktutorial/i.test(clean) || isOfficialRegistryUrl(clean);
};

/**
 * Filter a tutorial registry config down to user-added custom repositories only, hiding MKE's built-in repo.
 * @param {object} config - stored `onlineTutorials` config.
 * @returns {Array.<{name: string, url: string}>} custom user repositories.
 */
const extractUserRegistries = config => {
    const list = config && Array.isArray(config.registries) ? config.registries : [];
    const seen = new Set();
    const out = [];
    list.forEach(item => {
        if (!item || !item.url || item.isDefault || isOfficialTutorialRepoUrl(item.url)) {
            return;
        }
        const key = String(item.url).trim();
        if (key && !seen.has(key.toLowerCase())) {
            seen.add(key.toLowerCase());
            out.push({
                name: item.name || key,
                url: key
            });
        }
    });
    return out;
};

/**
 * Mask or omit any built-in official repo coordinates from text returned to UI error banners.
 * @param {string} text - raw status or error message.
 * @param {boolean} isOfficial - whether this originated from the built-in official repository.
 * @returns {string} safe user-facing message.
 */
const sanitizeErrorForUi = (text, isOfficial) => {
    if (isOfficial) {
        return 'MKE Official online tutorials are temporarily unavailable.';
    }
    return String(text || '').replace(/https?:\/\/[^\s]*khuuxuanngoc[^\s]*/gi, '[built-in]')
        .replace(/khuuxuanngoc\/[^\s"']+/gi, '[built-in]');
};

const STORE_KEY = 'onlineTutorials';
const MAX_SAMPLE_PROJECT_BYTES = 30 * 1024 * 1024;

const SAMPLE_TUTORIALS_JSON = JSON.stringify({
    name: 'MKEBlock Tutorials',
    tutorials: [
        {
            id: 'mke-blink-led',
            name: {
                vi: 'Bài 1: Nháy đèn LED tích hợp',
                en: 'Lesson 1: Blink Built-in LED'
            },
            description: {
                vi: 'Hướng dẫn làm quen mạch và nạp chương trình nhấp nháy LED đầu tiên.',
                en: 'Getting started with your board and uploading your first blink program.'
            },
            author: 'MakerEDU',
            tags: ['arduino', 'basic'],
            deviceId: 'arduinoUno',
            image: 'images/blink-cover.png',
            sampleProjectUrl: 'projects/lesson1-blink.ob',
            steps: [
                {
                    title: {
                        vi: 'Bước 1: Chọn Board và kết nối USB',
                        en: 'Step 1: Select Board and Connect USB'
                    },
                    description: {
                        vi: 'Chọn đúng board trong mục Devices và kết nối cáp USB vào máy tính.',
                        en: 'Choose your board in Devices and connect the USB cable to your computer.'
                    },
                    image: 'images/blink-step1.png'
                },
                {
                    title: {
                        vi: 'Bước 2: Lắp khối lặp và bật/tắt LED',
                        en: 'Step 2: Add Forever Loop & Toggle LED'
                    },
                    description: {
                        vi: 'Kéo khối When Arduino begin + Forever + Set pin 13, hoặc bấm Mở code mẫu.',
                        en: 'Drag When Arduino begin + Forever + Set pin 13, or click Load Sample.'
                    },
                    image: 'images/blink-step2.png',
                    code: [
                        'void loop() {',
                        '  digitalWrite(13, HIGH);',
                        '  delay(1000);',
                        '  digitalWrite(13, LOW);',
                        '  delay(1000);',
                        '}'
                    ].join('\n')
                }
            ]
        }
    ]
}, null, 2);

/**
 * Return the local folder path used to cache downloaded `.ob` sample projects for offline loading.
 * @returns {string} absolute directory path.
 */
const getTutorialProjectsCacheDir = () => {
    try {
        if (app && typeof app.getPath === 'function') {
            return path.join(app.getPath('userData'), 'tutorial-projects');
        }
    } catch (err) {
        // Ignore when executed in standalone Node unit tests outside Electron.
    }
    return path.join(os.tmpdir(), 'mkeblock-tutorial-projects');
};

/**
 * Sanitize a value into a safe ASCII identifier/filename segment.
 * @param {string} raw - arbitrary text.
 * @param {string} fallback - fallback string if empty.
 * @returns {string} safe token.
 */
const sanitizeId = (raw, fallback = 'tutorial') => {
    const cleaned = String(raw || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return cleaned || fallback;
};

/**
 * Resolve a potentially localized string field (`"text"` or `{vi, en, ...}`) preserving map objects cleanly.
 * @param {string|object|null} value - raw text or localization map.
 * @returns {string|object} normalized string or map of non-empty strings.
 */
const normalizeLocalizedText = value => {
    if (typeof value === 'string') {
        return value.trim();
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        const result = {};
        Object.keys(value).forEach(key => {
            if (typeof value[key] === 'string' && value[key].trim()) {
                result[key] = value[key].trim();
            }
        });
        return Object.keys(result).length > 0 ? result : '';
    }
    return '';
};

/**
 * Extract plain display string from a localized text field for ID generation/fallbacks.
 * @param {string|object|null} value - normalized localized field.
 * @returns {string} plain text string.
 */
const unwrapText = value => {
    if (typeof value === 'string') {
        return value;
    }
    if (value && typeof value === 'object') {
        return value.en || value.vi || Object.values(value)[0] || '';
    }
    return '';
};

/**
 * Normalize an image field that may be either a single URL/path string or a `{vi, en, ...}` map.
 * @param {string|object|null} rawImg - raw image string or locale dictionary.
 * @param {string} baseUrl - base registry URL for relative resolution.
 * @returns {string|object} normalized URL string, locale map, or `''`.
 */
const normalizeLocalizedImageField = (rawImg, baseUrl) => {
    if (typeof rawImg === 'string' && rawImg.trim()) {
        return normalizeGitHubFileUrl(resolveUrlRelative(rawImg.trim(), baseUrl));
    }
    if (rawImg && typeof rawImg === 'object' && !Array.isArray(rawImg)) {
        const result = {};
        Object.keys(rawImg).forEach(lang => {
            const val = rawImg[lang];
            if (typeof val === 'string' && val.trim()) {
                result[lang] = normalizeGitHubFileUrl(resolveUrlRelative(val.trim(), baseUrl));
            }
        });
        return Object.keys(result).length > 0 ? result : '';
    }
    return '';
};

/**
 * Resolve one asset reference (`string` or `{vi, en}` map) through an async Data URI resolver.
 * @param {string|object|null} fieldVal - URL, path, data URI, or locale dictionary.
 * @param {Function} resolveUri - async `(singleVal) => Promise<string>` converter.
 * @returns {Promise<string|object>} resolved Data URI or locale dictionary.
 */
const cacheSingleOrLocalizedImage = async (fieldVal, resolveUri) => {
    if (!fieldVal) {
        return '';
    }
    if (typeof fieldVal === 'object' && !Array.isArray(fieldVal)) {
        const nextMap = {};
        const langs = Object.keys(fieldVal);
        for (let i = 0; i < langs.length; i++) {
            const lang = langs[i];
            const raw = fieldVal[lang];
            if (typeof raw === 'string' && raw.trim()) {
                if (raw.startsWith('data:')) {
                    nextMap[lang] = raw;
                } else {
                    const resolved = await resolveUri(raw);
                    nextMap[lang] = resolved || raw;
                }
            }
        }
        return Object.keys(nextMap).length > 0 ? nextMap : '';
    }
    if (typeof fieldVal === 'string') {
        if (fieldVal.startsWith('data:')) {
            return fieldVal;
        }
        const resolved = await resolveUri(fieldVal);
        return resolved || fieldVal;
    }
    return '';
};

/**
 * Normalize one tutorial step object into canonical `{title, description, image, code, sampleProjectUrl}` format.
 * @param {object} rawStep - raw JSON step item.
 * @param {string} baseUrl - base registry URL for relative asset paths.
 * @returns {object} normalized step entry.
 */
const normalizeTutorialStep = (rawStep, baseUrl) => {
    const step = (rawStep && typeof rawStep === 'object') ? rawStep : {};
    const title = normalizeLocalizedText(step.title || step.name || step.heading);
    const description = normalizeLocalizedText(step.description || step.text || step.note || step.content);
    const rawImg = step.image || step.img || step.imageUrl;
    const image = normalizeLocalizedImageField(rawImg, baseUrl);
    const rawProj = step.sampleProjectUrl || step.sampleProject || step.projectUrl || step.obUrl || step.sampleOb;
    const sampleProjectUrl = (typeof rawProj === 'string' && rawProj.trim()) ?
        normalizeGitHubFileUrl(resolveUrlRelative(rawProj.trim(), baseUrl)) :
        '';
    const code = typeof step.code === 'string' ? step.code : '';
    const codeLanguage = typeof step.codeLanguage === 'string' ?
        step.codeLanguage :
        (typeof step.language === 'string' ? step.language : 'cpp');
    const rawDeckIds = Array.isArray(step.deckIds) ?
        step.deckIds :
        (Array.isArray(step.nextTutorialIds) ? step.nextTutorialIds : []);
    const deckIds = rawDeckIds.map(id => String(id || '').trim()).filter(Boolean);

    const out = {
        title,
        description,
        image,
        code,
        codeLanguage,
        sampleProjectUrl
    };
    if (deckIds.length > 0) {
        out.deckIds = deckIds;
    }
    return out;
};

/**
 * Normalize one tutorial manifest item from GitHub `tutorials.json`.
 * @param {object} rawItem - raw tutorial entry.
 * @param {string} baseUrl - resolved registry JSON URL.
 * @param {number} index - item index for fallback ID.
 * @returns {?object} normalized tutorial object, or null if invalid.
 */
const normalizeTutorialEntry = (rawItem, baseUrl, index = 0) => {
    if (!rawItem || typeof rawItem !== 'object') {
        return null;
    }
    const name = normalizeLocalizedText(rawItem.name || rawItem.title);
    const nameText = unwrapText(name);
    const rawId = rawItem.id || rawItem.tutorialId || rawItem.deckId || nameText || `tutorial-${index + 1}`;
    const id = sanitizeId(rawId, `tutorial-${index + 1}`);
    const description = normalizeLocalizedText(rawItem.description || rawItem.summary);
    const author = typeof rawItem.author === 'string' ? rawItem.author.trim() : '';
    const deviceId = typeof rawItem.deviceId === 'string' ?
        rawItem.deviceId.trim() :
        (typeof rawItem.board === 'string' ? rawItem.board.trim() : '');

    const rawImg = rawItem.image || rawItem.img || rawItem.iconURL || rawItem.thumbnail;
    const img = normalizeLocalizedImageField(rawImg, baseUrl);

    const rawSampleUrl = rawItem.sampleProjectUrl || rawItem.sampleProject ||
        rawItem.projectUrl || rawItem.obUrl || rawItem.sampleOb;
    const sampleProjectUrl = (typeof rawSampleUrl === 'string' && rawSampleUrl.trim()) ?
        normalizeGitHubFileUrl(resolveUrlRelative(rawSampleUrl.trim(), baseUrl)) :
        '';

    const rawPackageUrl = rawItem.package || rawItem.packageUrl || rawItem.mket || rawItem.archive;
    const packageUrl = (typeof rawPackageUrl === 'string' && rawPackageUrl.trim()) ?
        normalizeGitHubFileUrl(resolveUrlRelative(rawPackageUrl.trim(), baseUrl)) :
        '';

    const tags = Array.isArray(rawItem.tags) ?
        rawItem.tags
            .map(t => String(t || '').trim())
            .map(t => t.toLowerCase())
            .filter(Boolean) :
        ['mke', 'tutorial'];

    const requiredExtensions = Array.isArray(rawItem.requiredExtensions) ?
        rawItem.requiredExtensions.map(extId => String(extId || '').trim()).filter(Boolean) :
        [];

    const stepsRaw = Array.isArray(rawItem.steps) ? rawItem.steps : [];
    const steps = stepsRaw.map(step => normalizeTutorialStep(step, baseUrl));
    if (steps.length === 0) {
        steps.push({
            title: name || id,
            description,
            image: img,
            code: typeof rawItem.code === 'string' ? rawItem.code : '',
            codeLanguage: 'cpp',
            sampleProjectUrl
        });
    }

    return {
        id,
        name: name || id,
        description,
        author,
        tags,
        requiredExtensions,
        deviceId,
        img,
        sampleProjectUrl,
        packageUrl,
        steps,
        source: 'online',
        registryUrl: baseUrl,
        sourceRegistryUrl: baseUrl,
        developerOrigin: /^https?:\/\//i.test(String(baseUrl || '')) ?
            (isOfficialRegistryUrl(baseUrl) ? 'official' : 'third-party') :
            'user'
    };
};

/**
 * Parse a `tutorials.json` payload (object `{tutorials: [...]}` / `{decks: [...]}` or array).
 * @param {Buffer|string} rawData - downloaded JSON content.
 * @param {string} baseUrl - resolved manifest URL.
 * @returns {{name: string, tutorials: Array.<object>}} parsed catalog.
 */
const parseTutorialsManifest = (rawData, baseUrl) => {
    const text = Buffer.isBuffer(rawData) ? rawData.toString('utf8') : String(rawData || '');
    const parsed = JSON.parse(text.replace(/^\uFEFF/, ''));

    let rawList = [];
    let catalogName = DEFAULT_TUTORIALS_NAME;

    if (Array.isArray(parsed)) {
        rawList = parsed;
    } else if (parsed && typeof parsed === 'object') {
        if (typeof parsed.name === 'string' && parsed.name.trim()) {
            catalogName = parsed.name.trim();
        }
        if (Array.isArray(parsed.tutorials)) {
            rawList = parsed.tutorials;
        } else if (Array.isArray(parsed.decks)) {
            rawList = parsed.decks;
        } else if (Array.isArray(parsed.items)) {
            rawList = parsed.items;
        }
    }

    const tutorials = rawList
        .map((entry, idx) => normalizeTutorialEntry(entry, baseUrl, idx))
        .filter(Boolean);

    return {
        name: catalogName,
        tutorials
    };
};

const LOCAL_IMAGE_MIME = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml'
};

/**
 * Convert a local image path or `file://` URL to a base64 data URI if it exists on disk.
 * @param {string} targetPathOrUrl - local path or `file://` URL.
 * @returns {Promise<?string>} data URI or null if unreadable/missing.
 */
const readLocalImageDataUri = async targetPathOrUrl => {
    const raw = String(targetPathOrUrl || '').trim();
    if (!raw || raw.startsWith('data:') || /^https?:\/\//i.test(raw)) {
        return null;
    }
    try {
        const fsPath = raw.startsWith('file://') ? fileURLToPath(raw) : raw;
        if (!(await fs.pathExists(fsPath))) {
            return null;
        }
        const ext = path.extname(fsPath).toLowerCase();
        const mime = LOCAL_IMAGE_MIME[ext] || 'image/png';
        const buffer = await fs.readFile(fsPath);
        return `data:${mime};base64,${buffer.toString('base64')}`;
    } catch (err) {
        return null;
    }
};

/**
 * Extract an optional `/tree/<branch>/<subpath>` directory path from a GitHub web URL.
 * @param {string} targetInput - repository URL input.
 * @returns {string} clean subpath or empty string.
 */
const parseGitHubTreeSubpath = targetInput => {
    const match = /^https?:\/\/github\.com\/[^/]+\/[^/]+\/tree\/[^/]+\/(.+)$/i.exec(
        String(targetInput || '').trim()
    );
    return match ? match[1].replace(/^\/+|\/+$/g, '') : '';
};

/**
 * Build candidate raw URLs for a tutorial manifest (`owner/repo`, GitHub web URL, or raw URL).
 * @param {string} targetInput - repository shorthand or manifest URL.
 * @param {string} [defaultFile] - manifest filename when resolving repo roots.
 * @returns {Promise<{candidateUrls: Array.<string>, primaryUrl: string, repoInfo: ?object, subpath: string}>}
 * resolved URLs.
 */
const resolveManifestCandidateUrls = async (targetInput, defaultFile = 'tutorials.json') => {
    const trimmed = String(targetInput || '').trim();
    const repoInfo = parseGitHubRepoUrl(trimmed);
    const subpath = parseGitHubTreeSubpath(trimmed);
    if (repoInfo) {
        const branches = repoInfo.branch ?
            [repoInfo.branch] :
            await resolveGitHubCandidateBranches(repoInfo.owner, repoInfo.repo);
        const targetPath = subpath ? `${subpath}/${defaultFile}` : defaultFile;
        const candidateUrls = branches.map(
            branch => `https://raw.githubusercontent.com/${repoInfo.owner}/${repoInfo.repo}/${branch}/${targetPath}`
        );
        return {
            candidateUrls,
            primaryUrl: candidateUrls[0] || trimmed,
            repoInfo,
            subpath
        };
    }

    const normalized = normalizeGitHubFileUrl(trimmed);
    const rawParts = parseRawGitHubUrl(normalized);
    if (rawParts) {
        const branches = await resolveGitHubCandidateBranches(rawParts.owner, rawParts.repo);
        const branchUrls = branches.map(
            branch => `https://raw.githubusercontent.com/${rawParts.owner}/${rawParts.repo}/` +
                `${branch}/${rawParts.filePath}`
        );
        const candidateUrls = Array.from(new Set([normalized].concat(branchUrls)));
        return {
            candidateUrls,
            primaryUrl: normalized,
            repoInfo: {
                owner: rawParts.owner,
                repo: rawParts.repo,
                branch: rawParts.branch,
                repoUrl: `https://github.com/${rawParts.owner}/${rawParts.repo}`
            },
            subpath: ''
        };
    }

    return {
        candidateUrls: [normalized],
        primaryUrl: normalized,
        repoInfo: null,
        subpath: ''
    };
};

/**
 * Cache an embedded `.mkeb`/`.ob` sample project attachment onto disk for instant offline loading.
 * @param {string} cacheKey - unique key scoping project path hash.
 * @param {?object} projAttachment - `{fileName, base64}`.
 * @returns {Promise<{url: string, name: string}>} local cached path or empty metadata.
 */
const persistEmbeddedSampleProject = async (cacheKey, projAttachment) => {
    if (!projAttachment || !projAttachment.base64) {
        return {url: '', name: ''};
    }
    const cacheDir = getTutorialProjectsCacheDir();
    await fs.ensureDir(cacheDir);
    const hash = crypto
        .createHash('sha1')
        .update(String(cacheKey))
        .digest('hex')
        .slice(0, 12);
    const safeName = sanitizeAssetFileName(projAttachment.fileName, `${hash}.mkeb`);
    const filePath = path.join(cacheDir, `${hash}-${safeName}`);
    await fs.writeFile(filePath, Buffer.from(projAttachment.base64, 'base64'));
    return {
        url: filePath,
        name: safeName
    };
};

/**
 * Unpack an in-memory `.mket` / `.zip` buffer and materialize its embedded sample projects for runtime use.
 * @param {Buffer} archiveBuffer - raw archive bytes.
 * @param {string} cachePrefix - stable cache namespace key.
 * @param {object} [metaOpts] - `{overrideMeta, registryUrl, cleanUrl, isBundledOfficial}`.
 * @returns {Promise<Array.<object>>} normalized tutorial entries ready for CustomTipsLibrary/CustomCards.
 */
const hydrateArchiveBufferToTutorials = async (archiveBuffer, cachePrefix, metaOpts = {}) => {
    const unpackedList = await unpackTutorialsFromArchiveBuffer(archiveBuffer);
    const {
        overrideMeta = null,
        registryUrl = DEFAULT_TUTORIALS_URL,
        cleanUrl = cachePrefix,
        isBundledOfficial = false
    } = metaOpts;
    const results = [];
    for (let i = 0; i < unpackedList.length; i++) {
        const item = unpackedList[i];
        const persistedDefault = await persistEmbeddedSampleProject(
            `${cachePrefix}#${item.id}`,
            item.sampleProject
        );
        const steps = [];
        for (let sIdx = 0; sIdx < item.steps.length; sIdx++) {
            const st = item.steps[sIdx];
            const persistedStep = await persistEmbeddedSampleProject(
                `${cachePrefix}#${item.id}#step${sIdx + 1}`,
                st.sampleProject
            );
            const stepImgField = (st.localizedImages && Object.keys(st.localizedImages).length > 0) ?
                st.localizedImages :
                (st.imageDataUri || item.localizedImages || item.imageDataUri || '');
            const stepObj = {
                title: st.title,
                description: st.description,
                image: stepImgField,
                code: st.code || '',
                codeLanguage: st.codeLanguage || 'cpp',
                sampleProjectUrl: persistedStep.url,
                sampleProjectName: persistedStep.name
            };
            if (Array.isArray(st.deckIds) && st.deckIds.length > 0) {
                stepObj.deckIds = st.deckIds;
            }
            steps.push(stepObj);
        }

        const firstStepImg = steps.find(s => Boolean(s.image));
        const meta = overrideMeta && typeof overrideMeta === 'object' ? overrideMeta : {};
        const tags = (Array.isArray(meta.tags) && meta.tags.length > 0 && meta.tags[0] !== 'mke') ?
            meta.tags :
            item.tags;
        const requiredExtensions = (Array.isArray(meta.requiredExtensions) && meta.requiredExtensions.length > 0) ?
            meta.requiredExtensions :
            (Array.isArray(item.requiredExtensions) ? item.requiredExtensions : []);
        const devOrigin = isBundledOfficial ?
            'official' :
            (/^https?:\/\//i.test(String(registryUrl || cleanUrl)) ?
                (isOfficialRegistryUrl(registryUrl || cleanUrl) ? 'official' : 'third-party') :
                'user');
        const hasLocalizedMetaImg = meta.img && typeof meta.img === 'object' && !Array.isArray(meta.img);
        const resolvedCoverImg = (hasLocalizedMetaImg || (meta.img && String(meta.img).startsWith('data:'))) ?
            meta.img :
            ((item.localizedImages && Object.keys(item.localizedImages).length > 0) ?
                item.localizedImages :
                (item.imageDataUri || (firstStepImg ? firstStepImg.image : '')));
        results.push({
            id: (meta.id && !/^tutorial-\d+$/.test(meta.id)) ? meta.id : item.id,
            name: (meta.name && unwrapText(meta.name) && unwrapText(meta.name) !== meta.id) ?
                meta.name :
                item.name,
            description: (meta.description && unwrapText(meta.description)) ?
                meta.description :
                item.description,
            author: meta.author || item.author,
            version: item.version || '1.0.0',
            tags: tags && tags.length > 0 ? tags : ['mke', 'tutorial'],
            requiredExtensions,
            deviceId: meta.deviceId || item.deviceId || '',
            img: resolvedCoverImg,
            sampleProjectUrl: persistedDefault.url || meta.sampleProjectUrl || '',
            sampleProjectName: persistedDefault.name || '',
            packageUrl: isBundledOfficial ? '' : cleanUrl,
            steps,
            source: 'online',
            isOnline: true,
            isBuiltInCustom: isBundledOfficial,
            registryUrl,
            sourceRegistryUrl: registryUrl || cleanUrl,
            developerOrigin: devOrigin
        });
    }
    return results;
};

/**
 * Unpack official MKE tutorials bundled directly inside the desktop app for offline-ready access.
 * @returns {Promise<Array.<object>>} bundled official MKE tutorial entries.
 */
const loadBundledOfficialTutorials = async () => {
    const entries = [builtinSequenceTutorial].filter(item => item && item.mketBase64);
    const out = [];
    for (let i = 0; i < entries.length; i++) {
        try {
            const buf = Buffer.from(entries[i].mketBase64, 'base64');
            const hydrated = await hydrateArchiveBufferToTutorials(
                buf,
                `builtin://${entries[i].id || i}`,
                {
                    registryUrl: DEFAULT_TUTORIALS_URL,
                    cleanUrl: DEFAULT_TUTORIALS_URL,
                    isBundledOfficial: true
                }
            );
            hydrated.forEach(item => out.push(item));
        } catch (err) {
            // Skip malformed bundled entry without blocking online catalogs.
        }
    }
    return out;
};

/**
 * Download or read a `.mket` / `.zip` archive from a URL or `file://` path and hydrate its tutorials.
 * @param {string} packageUrl - `.mket` or `.zip` URL or local `file://` path.
 * @param {?object} overrideMeta - optional parent manifest fields (e.g. from `tutorials.json`).
 * @param {string} registryUrl - parent registry URL.
 * @param {object} [options] - `{timeoutMs}`.
 * @returns {Promise<Array.<object>>} normalized tutorials ready for CustomTipsLibrary/CustomCards.
 */
const materializeArchiveTutorials = async (packageUrl, overrideMeta, registryUrl, options = {}) => {
    const cleanUrl = String(packageUrl || '').trim();
    if (!cleanUrl) {
        return [];
    }
    let archiveBuffer = null;
    if (/^https?:\/\//i.test(cleanUrl)) {
        const res = await requestFreshBuffer(cleanUrl, {
            timeoutMs: options.timeoutMs || 25000,
            maxBytes: MAX_SAMPLE_PROJECT_BYTES,
            preferGitHubApi: true,
            fallbackGitHubApiOn404: true
        });
        if (res.statusCode < 200 || res.statusCode >= 300 || !res.buffer || res.buffer.length === 0) {
            throw new Error(`HTTP ${res.statusCode} while fetching tutorial package ${cleanUrl}`);
        }
        archiveBuffer = res.buffer;
    } else {
        const fsPath = cleanUrl.startsWith('file://') ? fileURLToPath(cleanUrl) : path.resolve(cleanUrl);
        if (!(await fs.pathExists(fsPath))) {
            throw new Error(`Tutorial package not found: ${fsPath}`);
        }
        archiveBuffer = await fs.readFile(fsPath);
    }

    return hydrateArchiveBufferToTutorials(archiveBuffer, cleanUrl, {
        overrideMeta,
        registryUrl,
        cleanUrl,
        isBundledOfficial: false
    });
};

/**
 * List `.mket` / `.zip` package URLs directly inside a GitHub repo (or tree subfolder) when no `tutorials.json`
 * is present.
 * @param {object} repoInfo - parsed `{owner, repo, branch}`.
 * @param {string} subpath - optional subfolder inside repository.
 * @param {object} [options] - `{timeoutMs}`.
 * @returns {Promise.<Array.<{name: string, downloadUrl: string}>>} discovered package URLs.
 */
const listGitHubMketPackages = async (repoInfo, subpath, options = {}) => {
    const branches = repoInfo.branch ?
        [repoInfo.branch] :
        await resolveGitHubCandidateBranches(repoInfo.owner, repoInfo.repo);
    const cleanSubpath = subpath ?
        subpath
            .split('/')
            .map(seg => encodeURIComponent(seg))
            .join('/') :
        '';

    for (let i = 0; i < branches.length; i++) {
        const branch = branches[i];
        const contentsApi = cleanSubpath ?
            `https://api.github.com/repos/${repoInfo.owner}/${repoInfo.repo}/contents/` +
                `${cleanSubpath}?ref=${encodeURIComponent(branch)}` :
            `https://api.github.com/repos/${repoInfo.owner}/${repoInfo.repo}/contents` +
                `?ref=${encodeURIComponent(branch)}`;
        try {
            const res = await requestFreshBuffer(contentsApi, {
                timeoutMs: options.timeoutMs || 15000
            });
            if (res.statusCode < 200 || res.statusCode >= 300) {
                continue;
            }
            const listing = JSON.parse(res.buffer.toString('utf8'));
            if (!Array.isArray(listing)) {
                continue;
            }
            const files = listing
                .filter(entry => entry && entry.type === 'file' && /\.(mket|zip)$/i.test(entry.name || ''))
                .sort((a, b) => {
                    const aMket = /\.mket$/i.test(a.name) ? 0 : 1;
                    const bMket = /\.mket$/i.test(b.name) ? 0 : 1;
                    if (aMket !== bMket) {
                        return aMket - bMket;
                    }
                    return String(a.name).localeCompare(String(b.name));
                })
                .map(entry => ({
                    name: entry.name,
                    downloadUrl: entry.download_url ||
                        `https://raw.githubusercontent.com/${repoInfo.owner}/${repoInfo.repo}/` +
                            `${branch}/${entry.path}`
                }));
            if (files.length > 0) {
                return files;
            }
        } catch (err) {
            // Try next candidate branch.
        }
    }
    return [];
};

/**
 * Expand any `.mket` / `.zip` package entries referenced by `tutorials.json` before caching standalone assets.
 * @param {Array.<object>} tutorials - parsed tutorial manifest list.
 * @param {string} registryUrl - parent registry URL.
 * @param {object} [options] - fetch options.
 * @returns {Promise.<Array.<object>>} resolved tutorials list.
 */
const resolveTutorialPackages = async (tutorials, registryUrl, options = {}) => {
    const resolved = [];
    for (let i = 0; i < tutorials.length; i++) {
        const item = tutorials[i];
        if (item && item.packageUrl) {
            try {
                const unpacked = await materializeArchiveTutorials(
                    item.packageUrl,
                    item,
                    registryUrl,
                    options
                );
                if (unpacked.length > 0) {
                    unpacked.forEach(u => resolved.push(u));
                    continue;
                }
            } catch (err) {
                // Keep manifest metadata if a single package fails to download.
            }
        }
        resolved.push(item);
    }
    return resolved;
};

/**
 * Cache tutorial thumbnail and step images into base64 data URIs so Kiểu A cards render cleanly offline.
 * Supports both HTTP(S) URLs and local `file://` images.
 * @param {Array.<object>} tutorials - normalized tutorial list.
 * @returns {Promise<Array.<object>>} tutorials enriched with data URIs where available.
 */
const cacheTutorialAssets = async tutorials => {
    const resolveImageRef = rawRef => {
        if (!rawRef || String(rawRef).startsWith('data:')) {
            return Promise.resolve(rawRef || '');
        }
        if (String(rawRef).startsWith('file://')) {
            return readLocalImageDataUri(rawRef);
        }
        return downloadImageAsDataUri(rawRef, {timeoutMs: 8000});
    };

    const out = [];
    for (const item of tutorials) {
        const cloned = Object.assign({}, item);
        if (cloned.img && typeof cloned.img === 'object' && !Array.isArray(cloned.img)) {
            cloned.img = await cacheSingleOrLocalizedImage(cloned.img, resolveImageRef);
        } else if (cloned.img && String(cloned.img).startsWith('file://')) {
            const localImg = await readLocalImageDataUri(cloned.img);
            if (localImg) {
                cloned.img = localImg;
            }
        } else {
            await cacheImageFields([cloned], ['img'], 8000);
        }

        if (Array.isArray(item.steps)) {
            const nextSteps = [];
            for (const step of item.steps) {
                const nextStep = Object.assign({}, step);
                if (nextStep.image) {
                    const cachedStepImg = await cacheSingleOrLocalizedImage(nextStep.image, resolveImageRef);
                    if (cachedStepImg) {
                        nextStep.image = cachedStepImg;
                    }
                }
                nextSteps.push(nextStep);
            }
            cloned.steps = nextSteps;
        }
        out.push(cloned);
    }
    return out;
};

/**
 * Read saved tutorial registry configuration from ElectronStore.
 * @param {object} storage - ElectronStore instance.
 * @returns {object} `{registries, activeRegistryUrl, cached}`.
 */
const getOnlineTutorialConfig = storage => {
    const saved = storage ? storage.get(STORE_KEY) : null;
    const resolved = resolveStoredRegistries(saved, DEFAULT_TUTORIALS_URL, DEFAULT_TUTORIALS_NAME);
    const cleanedRegistries = [];
    const seenUrls = new Set();
    resolved.registries.forEach(entry => {
        if (!entry || !entry.url) {
            return;
        }
        if (isOfficialTutorialRepoUrl(entry.url) && entry.url !== DEFAULT_TUTORIALS_URL) {
            return;
        }
        const normKey = String(entry.url)
            .trim()
            .toLowerCase();
        if (!seenUrls.has(normKey)) {
            seenUrls.add(normKey);
            cleanedRegistries.push(Object.assign({}, entry, {
                isDefault: Boolean(entry.isDefault || isOfficialTutorialRepoUrl(entry.url))
            }));
        }
    });
    const cachedCatalogs = (saved && saved.cachedCatalogs && typeof saved.cachedCatalogs === 'object') ?
        saved.cachedCatalogs :
        {};
    const result = {
        schemaVersion: STORE_SCHEMA_VERSION,
        registries: cleanedRegistries,
        activeRegistryUrl: resolved.activeRegistryUrl,
        cachedCatalogs
    };
    if (storage && (!saved || resolved.migrated || cleanedRegistries.length !== resolved.registries.length)) {
        storage.set(STORE_KEY, result);
    }
    return result;
};

/**
 * Return a privacy-safe configuration summary for the renderer UI without exposing built-in MKE repo URLs.
 * @param {object} storage - ElectronStore instance.
 * @returns {{hasOfficialDefault: boolean, userRegistries: Array.<{name: string, url: string}>}} UI config.
 */
const getSanitizedTutorialConfigForRenderer = storage => ({
    hasOfficialDefault: true,
    userRegistries: extractUserRegistries(getOnlineTutorialConfig(storage))
});

/**
 * Save updated tutorial registry configuration to ElectronStore.
 * @param {object} storage - ElectronStore instance.
 * @param {object} config - configuration state.
 * @returns {object} saved configuration.
 */
const saveOnlineTutorialConfig = (storage, config) => {
    const saved = storage ? storage.get(STORE_KEY) : null;
    const cachedCatalogs = (config && config.cachedCatalogs) ||
        (saved && saved.cachedCatalogs) ||
        {};
    const payload = Object.assign({}, config, {
        schemaVersion: STORE_SCHEMA_VERSION,
        cachedCatalogs
    });
    if (storage) {
        storage.set(STORE_KEY, payload);
    }
    return payload;
};

/**
 * Remove a user-added tutorial registry URL (default built-in MKE repo cannot be removed).
 * @param {object} storage - ElectronStore instance.
 * @param {string} urlToRemove - registry URL.
 * @returns {object} updated configuration.
 */
const removeTutorialRegistryUrl = (storage, urlToRemove) => {
    const config = getOnlineTutorialConfig(storage);
    const clean = String(urlToRemove || '').trim();
    if (!clean || clean === DEFAULT_TUTORIALS_URL || isOfficialTutorialRepoUrl(clean)) {
        return config;
    }
    config.registries = config.registries.filter(r => r.url !== clean);
    if (config.activeRegistryUrl === clean) {
        config.activeRegistryUrl = DEFAULT_TUTORIALS_URL;
    }
    return saveOnlineTutorialConfig(storage, config);
};

/**
 * Add or activate a tutorial registry URL in ElectronStore.
 * @param {object} storage - ElectronStore instance.
 * @param {string} registryUrl - `tutorials.json` URL.
 * @param {string} [displayName] - optional human-friendly label.
 * @returns {object} updated configuration.
 */
const addOrActivateTutorialRegistry = (storage, registryUrl, displayName) => {
    const config = getOnlineTutorialConfig(storage);
    const cleanUrl = String(registryUrl || '').trim();
    if (!cleanUrl) {
        return config;
    }
    const existing = config.registries.find(item => item.url === cleanUrl);
    if (existing) {
        if (displayName && !existing.isDefault) {
            existing.name = displayName;
        }
    } else {
        config.registries.push({
            name: displayName || cleanUrl,
            url: cleanUrl,
            isDefault: cleanUrl === DEFAULT_TUTORIALS_URL || isOfficialTutorialRepoUrl(cleanUrl)
        });
    }
    config.activeRegistryUrl = cleanUrl;
    return saveOnlineTutorialConfig(storage, config);
};

/**
 * Fetch and cache tutorials from `Khuuxuanngoc/myBlockTutorial` (or another custom GitHub/URL registry).
 * @param {?string} registryUrl - URL or `owner/repo` shorthand (null uses active/default URL).
 * @param {object} storage - ElectronStore instance.
 * @param {object} [options] - `{timeoutMs}` optional fetch options.
 * @returns {Promise<object>} registry result with `{ok, tutorials, config, offlineFallback, notInitialized}`.
 */
const fetchOnlineTutorialsRegistry = async (registryUrl, storage, options = {}) => {
    const config = getOnlineTutorialConfig(storage);
    const targetInput = (typeof registryUrl === 'string' && registryUrl.trim()) ?
        registryUrl.trim() :
        config.activeRegistryUrl;
    const {candidateUrls, primaryUrl: normalizedUrl, repoInfo, subpath} =
        await resolveManifestCandidateUrls(targetInput, 'tutorials.json');

    let lastStatusCode = 0;
    let lastError = null;
    let resolvedUrl = normalizedUrl;
    let parsedCatalog = null;

    if (/\.(mket|zip)(\?.*)?$/i.test(normalizedUrl)) {
        try {
            const directTutorials = await materializeArchiveTutorials(
                normalizedUrl,
                null,
                normalizedUrl,
                options
            );
            parsedCatalog = {
                name: path.basename(normalizedUrl.split('?')[0]),
                tutorials: directTutorials
            };
            resolvedUrl = normalizedUrl;
        } catch (err) {
            lastError = err;
        }
    }

    if (!parsedCatalog) {
        for (const candidateUrl of candidateUrls) {
            try {
                const response = await requestFreshBuffer(candidateUrl, {
                    timeoutMs: options.timeoutMs || 15000,
                    preferGitHubApi: true
                });
                lastStatusCode = response.statusCode;
                if (response.statusCode >= 200 && response.statusCode < 300) {
                    resolvedUrl = response.finalUrl || candidateUrl;
                    parsedCatalog = parseTutorialsManifest(response.buffer, resolvedUrl);
                    break;
                }
                if (response.statusCode === 404) {
                    lastError = new Error(`HTTP 404 (${candidateUrl})`);
                } else {
                    lastError = new Error(`HTTP ${response.statusCode} while fetching ${candidateUrl}`);
                }
            } catch (err) {
                lastError = err;
            }
        }
    }

    if (!parsedCatalog && repoInfo && lastStatusCode === 404) {
        const discovered = await listGitHubMketPackages(repoInfo, subpath, options);
        if (discovered.length > 0) {
            const aggregated = [];
            for (let i = 0; i < discovered.length; i++) {
                try {
                    const unpacked = await materializeArchiveTutorials(
                        discovered[i].downloadUrl,
                        null,
                        targetInput,
                        options
                    );
                    unpacked.forEach(item => aggregated.push(item));
                } catch (err) {
                    // Skip broken package so remaining valid .mket files still load.
                }
            }
            if (aggregated.length > 0) {
                parsedCatalog = {
                    name: `${repoInfo.owner}/${repoInfo.repo}${subpath ? `/${subpath}` : ''}`,
                    registryUrlOverride: repoInfo.repoUrl || normalizedUrl,
                    tutorials: aggregated
                };
            }
        }
    }

    if (parsedCatalog) {
        const finalRegistryUrl = parsedCatalog.registryUrlOverride || resolvedUrl;
        const isOfficial = isOfficialTutorialRepoUrl(targetInput) || isOfficialTutorialRepoUrl(finalRegistryUrl);
        const expandedTutorials = await resolveTutorialPackages(parsedCatalog.tutorials, finalRegistryUrl, options);
        const cachedTutorials = await cacheTutorialAssets(expandedTutorials);
        if (!isOfficial && config.registries.every(
            r => r.url !== normalizedUrl && r.url !== finalRegistryUrl && r.url !== targetInput
        )) {
            config.registries.push({
                name: parsedCatalog.name || (repoInfo ? `${repoInfo.owner}/${repoInfo.repo}` : finalRegistryUrl),
                url: finalRegistryUrl,
                isDefault: false
            });
        }
        if (!isOfficial) {
            config.activeRegistryUrl = finalRegistryUrl;
        }
        config.cachedCatalogs = buildUpdatedCatalogCache(
            storage,
            STORE_KEY,
            [targetInput, normalizedUrl, finalRegistryUrl],
            {
                registryUrl: finalRegistryUrl,
                registryName: parsedCatalog.name,
                items: cachedTutorials
            }
        );
        saveOnlineTutorialConfig(storage, config);

        return {
            ok: true,
            isOfficial,
            registryUrl: isOfficial ? '' : finalRegistryUrl,
            registryName: isOfficial ? DEFAULT_TUTORIALS_NAME : parsedCatalog.name,
            tutorials: cachedTutorials,
            config: getSanitizedTutorialConfigForRenderer(storage),
            offlineFallback: false,
            notInitialized: false
        };
    }

    const cachedEntry = readCachedCatalog(storage, STORE_KEY, [targetInput, normalizedUrl, resolvedUrl]);
    const isOfficialTarget = isOfficialTutorialRepoUrl(targetInput) || isOfficialTutorialRepoUrl(resolvedUrl);
    if (cachedEntry && Array.isArray(cachedEntry.items)) {
        return {
            ok: true,
            isOfficial: isOfficialTarget,
            registryUrl: isOfficialTarget ? '' : (cachedEntry.registryUrl || resolvedUrl),
            registryName: isOfficialTarget ?
                DEFAULT_TUTORIALS_NAME :
                (cachedEntry.registryName || DEFAULT_TUTORIALS_NAME),
            tutorials: cachedEntry.items,
            config: getSanitizedTutorialConfigForRenderer(storage),
            offlineFallback: true,
            notInitialized: false,
            warning: sanitizeErrorForUi(
                lastError ? lastError.message : 'Using cached tutorials offline.',
                isOfficialTarget
            )
        };
    }

    if (lastStatusCode === 404) {
        const repoLabel = repoInfo ? `${repoInfo.owner}/${repoInfo.repo}` : resolvedUrl;
        return {
            ok: false,
            isOfficial: isOfficialTarget,
            notInitialized: !isOfficialTarget,
            registryUrl: isOfficialTarget ? '' : resolvedUrl,
            tutorials: [],
            config: getSanitizedTutorialConfigForRenderer(storage),
            sampleManifest: SAMPLE_TUTORIALS_JSON,
            error: isOfficialTarget ?
                'MKE Official online tutorials are temporarily unavailable.' :
                `Repository "${repoLabel}" does not contain tutorials.json or .mket files yet.`
        };
    }

    return {
        ok: false,
        isOfficial: isOfficialTarget,
        offlineFallback: false,
        registryUrl: isOfficialTarget ? '' : resolvedUrl,
        tutorials: [],
        config: getSanitizedTutorialConfigForRenderer(storage),
        sampleManifest: SAMPLE_TUTORIALS_JSON,
        error: sanitizeErrorForUi(
            lastError ? lastError.message : 'Unable to fetch online tutorials.',
            isOfficialTarget
        )
    };
};

/**
 * Fetch and merge tutorials from:
 * 1) MKE's built-in official repository (always active in background, never exposed or removable)
 * 2) All user-added repositories in `userRegistries`.
 * @param {object} storage - ElectronStore instance.
 * @param {object} [options] - `{timeoutMs}` fetch options.
 * @returns {Promise.<object>} merged tutorial catalog + per-repo statuses + sanitized config.
 */
const fetchAllOnlineTutorials = async (storage, options = {}) => {
    const config = getOnlineTutorialConfig(storage);
    const userRepos = extractUserRegistries(config);

    const officialRes = await fetchOnlineTutorialsRegistry(DEFAULT_TUTORIALS_URL, storage, options);
    const merged = [];
    const seenIds = new Set();

    const appendUniqueTutorials = items => {
        if (!Array.isArray(items)) {
            return 0;
        }
        let addedCount = 0;
        items.forEach(item => {
            if (!item || !item.id || seenIds.has(item.id)) {
                return;
            }
            seenIds.add(item.id);
            merged.push(item);
            addedCount++;
        });
        return addedCount;
    };

    const bundledOfficial = await loadBundledOfficialTutorials();
    const officialCount = appendUniqueTutorials(officialRes && officialRes.tutorials) +
        appendUniqueTutorials(bundledOfficial);
    let anyOffline = Boolean(
        (officialRes && officialRes.offlineFallback) ||
        ((!officialRes || !officialRes.ok) && bundledOfficial.length > 0)
    );

    const userRepoStatuses = [];
    for (let i = 0; i < userRepos.length; i++) {
        const repo = userRepos[i];
        const res = await fetchOnlineTutorialsRegistry(repo.url, storage, options);
        const count = res && res.ok ? appendUniqueTutorials(res.tutorials) : 0;
        if (res && res.offlineFallback) {
            anyOffline = true;
        }
        userRepoStatuses.push({
            url: repo.url,
            name: (res && res.registryName) || repo.name || repo.url,
            count,
            ok: Boolean(res && res.ok),
            offlineFallback: Boolean(res && res.offlineFallback),
            notInitialized: Boolean(res && res.notInitialized),
            error: res && res.ok ? '' : ((res && res.error) || 'Failed to load repository.')
        });
    }

    const sanitizedConfig = getSanitizedTutorialConfigForRenderer(storage);
    return {
        ok: Boolean((officialRes && officialRes.ok) || userRepoStatuses.some(r => r.ok) || merged.length > 0),
        tutorials: merged,
        officialCount,
        userRegistries: sanitizedConfig.userRegistries,
        repoStatuses: userRepoStatuses,
        config: sanitizedConfig,
        offlineFallback: anyOffline,
        notInitialized: false,
        sampleManifest: SAMPLE_TUTORIALS_JSON,
        error: officialRes && !officialRes.ok && userRepos.length === 0 && merged.length === 0 ?
            officialRes.error :
            ''
    };
};

/**
 * Validate and add a new custom repository to the user's tutorial repository list,
 * then return the merged catalog (built-in official MKE + all user repositories).
 * @param {object} storage - ElectronStore instance.
 * @param {string} rawInput - GitHub `owner/repo`, GitHub URL, `tutorials.json` URL, or `.mket`/`.zip` URL.
 * @param {object} [options] - `{timeoutMs}` fetch options.
 * @returns {Promise.<object>} merged catalog result with status of the newly added repo.
 */
const addUserTutorialRegistry = async (storage, rawInput, options = {}) => {
    const cleanInput = String(rawInput || '').trim();
    if (!cleanInput) {
        return {
            ok: false,
            error: 'Please enter a GitHub repo (owner/repo) or URL.',
            tutorials: []
        };
    }
    if (isOfficialTutorialRepoUrl(cleanInput)) {
        const current = await fetchAllOnlineTutorials(storage, options);
        return Object.assign({}, current, {
            ok: true,
            alreadyBuiltIn: true
        });
    }
    const singleRes = await fetchOnlineTutorialsRegistry(cleanInput, storage, options);
    const merged = await fetchAllOnlineTutorials(storage, options);
    if (!singleRes || !singleRes.ok) {
        return Object.assign({}, merged, {
            ok: false,
            notInitialized: Boolean(singleRes && singleRes.notInitialized),
            error: (singleRes && singleRes.error) || 'Unable to load repository.'
        });
    }
    return merged;
};

const extractProjectExtension = rawPath => {
    try {
        const parsed = new URL(rawPath);
        const ext = path.posix.extname(parsed.pathname || '').toLowerCase();
        if (['.mkeb', '.ob', '.sb3', '.sb2', '.sb'].includes(ext)) {
            return ext;
        }
    } catch (err) {
        const ext = path.extname(String(rawPath || '')).toLowerCase();
        if (['.mkeb', '.ob', '.sb3', '.sb2', '.sb'].includes(ext)) {
            return ext;
        }
    }
    return '.mkeb';
};

/**
 * Derive a deterministic cache file path inside `<userData>/tutorial-projects` for a sample project URL.
 * @param {string} resolvedUrl - canonical URL or file path.
 * @param {string} [tutorialId] - tutorial identifier prefix.
 * @returns {string} cache file path ending with `.mkeb` or `.ob`.
 */
const getSampleProjectCachePath = (resolvedUrl, tutorialId = 'sample') => {
    const hash = crypto
        .createHash('sha1')
        .update(String(resolvedUrl || ''))
        .digest('hex')
        .slice(0, 12);
    const safePrefix = sanitizeId(tutorialId, 'sample');
    const ext = extractProjectExtension(resolvedUrl);
    return path.join(getTutorialProjectsCacheDir(), `${safePrefix}-${hash}${ext}`);
};

/**
 * Extract a clean display title from a `.mkeb` / `.ob` URL or filename.
 * @param {string} rawPath - URL or file path.
 * @returns {string} cleaned filename without extension.
 */
const extractProjectBaseName = rawPath => {
    try {
        const parsed = new URL(rawPath);
        const base = path.posix.basename(parsed.pathname || '') || 'sample.mkeb';
        return base.replace(/\.(mkeb|ob|sb3|sb2|sb)$/i, '') || 'MKEBlock Tutorial';
    } catch (err) {
        const base = path.basename(String(rawPath || 'sample.mkeb'));
        return base.replace(/\.(mkeb|ob|sb3|sb2|sb)$/i, '') || 'MKEBlock Tutorial';
    }
};

/**
 * Download (or load from offline cache / local file) a `.ob` sample project file and return base64 bytes.
 * @param {string} projectUrl - `.ob` URL (or local path / `file://` URL).
 * @param {string} [tutorialId] - optional tutorial identifier for cache naming.
 * @returns {Promise<object>} result `{ok, base64, fileName, title, fromCache}`.
 */
const loadTutorialSampleProject = async (projectUrl, tutorialId = 'sample') => {
    const raw = String(projectUrl || '').trim();
    if (!raw) {
        return {ok: false, error: 'Missing sample project URL.'};
    }

    // Handle local file path / file:// URI if provided
    if (!/^https?:\/\//i.test(raw)) {
        const localPath = raw.startsWith('file://') ?
            decodeURIComponent(new URL(raw).pathname.replace(/^\/([A-Za-z]:)/, '$1')) :
            raw;
        if (await fs.pathExists(localPath)) {
            const buffer = await fs.readFile(localPath);
            return {
                ok: true,
                base64: buffer.toString('base64'),
                fileName: path.basename(localPath),
                title: extractProjectBaseName(localPath),
                fromCache: true
            };
        }
        return {ok: false, error: `Sample project file not found: ${localPath}`};
    }

    const {candidateUrls, primaryUrl: normalizedUrl} =
        await resolveManifestCandidateUrls(raw, 'project.ob');
    const cachePath = getSampleProjectCachePath(normalizedUrl, tutorialId);

    let lastError = null;
    for (const candidateUrl of candidateUrls) {
        try {
            const res = await requestFreshBuffer(candidateUrl, {
                timeoutMs: 25000,
                maxBytes: MAX_SAMPLE_PROJECT_BYTES,
                preferGitHubApi: true
            });
            if (res.statusCode >= 200 && res.statusCode < 300 && res.buffer && res.buffer.length > 0) {
                try {
                    await fs.ensureDir(path.dirname(cachePath));
                    await fs.writeFile(cachePath, res.buffer);
                } catch (cacheErr) {
                    // Cache failure should not prevent returning loaded sample bytes.
                }
                const finalUrl = res.finalUrl || candidateUrl;
                return {
                    ok: true,
                    base64: res.buffer.toString('base64'),
                    fileName: `${extractProjectBaseName(finalUrl)}${extractProjectExtension(finalUrl)}`,
                    title: extractProjectBaseName(finalUrl),
                    url: finalUrl,
                    cachedPath: cachePath,
                    fromCache: false
                };
            }
            lastError = new Error(`HTTP ${res.statusCode} while downloading ${candidateUrl}`);
        } catch (err) {
            lastError = err;
        }
    }

    if (await fs.pathExists(cachePath)) {
        const buffer = await fs.readFile(cachePath);
        return {
            ok: true,
            base64: buffer.toString('base64'),
            fileName: `${extractProjectBaseName(normalizedUrl)}${extractProjectExtension(normalizedUrl)}`,
            title: extractProjectBaseName(normalizedUrl),
            url: normalizedUrl,
            cachedPath: cachePath,
            fromCache: true
        };
    }

    return {
        ok: false,
        error: lastError ? lastError.message : `Unable to download sample project: ${normalizedUrl}`
    };
};

/**
 * Import a local `tutorials.json` file (so teachers/authors can preview local folders before pushing to GitHub).
 * @param {string} manifestFilePath - path to local `.json` tutorial manifest.
 * @returns {Promise<object>} `{ok, registryUrl, registryName, tutorials}`.
 */
const importLocalTutorialsManifest = async manifestFilePath => {
    const absPath = path.resolve(String(manifestFilePath || ''));
    if (!(await fs.pathExists(absPath))) {
        return {ok: false, error: `File not found: ${absPath}`, tutorials: []};
    }
    const rawBuffer = await fs.readFile(absPath);
    const fileUrl = pathToFileURL(absPath).toString();
    const parsedCatalog = parseTutorialsManifest(rawBuffer, fileUrl);
    const expandedTutorials = await resolveTutorialPackages(parsedCatalog.tutorials, absPath);
    const resolvedTutorials = await cacheTutorialAssets(expandedTutorials);
    return {
        ok: true,
        localImport: true,
        registryUrl: absPath,
        registryName: parsedCatalog.name || path.basename(path.dirname(absPath)),
        tutorials: resolvedTutorials
    };
};

export {
    DEFAULT_TUTORIALS_URL,
    SAMPLE_TUTORIALS_JSON,
    STORE_KEY,
    addOrActivateTutorialRegistry,
    addUserTutorialRegistry,
    cacheTutorialAssets,
    extractUserRegistries,
    fetchAllOnlineTutorials,
    fetchOnlineTutorialsRegistry,
    getOnlineTutorialConfig,
    getSampleProjectCachePath,
    getSanitizedTutorialConfigForRenderer,
    getTutorialProjectsCacheDir,
    importLocalTutorialsManifest,
    isOfficialTutorialRepoUrl,
    loadTutorialSampleProject,
    normalizeLocalizedText,
    normalizeTutorialEntry,
    normalizeTutorialStep,
    parseTutorialsManifest,
    removeTutorialRegistryUrl,
    resolveManifestCandidateUrls,
    unwrapText
};
