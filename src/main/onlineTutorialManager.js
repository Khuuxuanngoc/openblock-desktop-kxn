import {app} from 'electron';
import crypto from 'crypto';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import {URL, fileURLToPath, pathToFileURL} from 'url';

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
    const image = (typeof rawImg === 'string' && rawImg.trim()) ?
        normalizeGitHubFileUrl(resolveUrlRelative(rawImg.trim(), baseUrl)) :
        '';
    const rawProj = step.sampleProjectUrl || step.projectUrl || step.obUrl || step.sampleOb;
    const sampleProjectUrl = (typeof rawProj === 'string' && rawProj.trim()) ?
        normalizeGitHubFileUrl(resolveUrlRelative(rawProj.trim(), baseUrl)) :
        '';
    const code = typeof step.code === 'string' ? step.code : '';
    const codeLanguage = typeof step.codeLanguage === 'string' ?
        step.codeLanguage :
        (typeof step.language === 'string' ? step.language : 'cpp');

    return {
        title,
        description,
        image,
        code,
        codeLanguage,
        sampleProjectUrl
    };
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
    const img = (typeof rawImg === 'string' && rawImg.trim()) ?
        normalizeGitHubFileUrl(resolveUrlRelative(rawImg.trim(), baseUrl)) :
        '';

    const rawSampleUrl = rawItem.sampleProjectUrl || rawItem.projectUrl || rawItem.obUrl || rawItem.sampleOb;
    const sampleProjectUrl = (typeof rawSampleUrl === 'string' && rawSampleUrl.trim()) ?
        normalizeGitHubFileUrl(resolveUrlRelative(rawSampleUrl.trim(), baseUrl)) :
        '';

    const tags = Array.isArray(rawItem.tags) ?
        rawItem.tags
            .map(t => String(t || '').trim())
            .map(t => t.toLowerCase())
            .filter(Boolean) :
        ['mke', 'tutorial'];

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
        deviceId,
        img,
        sampleProjectUrl,
        steps,
        source: 'online',
        registryUrl: baseUrl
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
 * Build candidate raw URLs for a tutorial manifest (`owner/repo`, GitHub web URL, or raw URL).
 * @param {string} targetInput - repository shorthand or manifest URL.
 * @param {string} [defaultFile] - manifest filename when resolving repo roots.
 * @returns {Promise<{candidateUrls: Array.<string>, primaryUrl: string, repoInfo: ?object}>} resolved URLs.
 */
const resolveManifestCandidateUrls = async (targetInput, defaultFile = 'tutorials.json') => {
    const trimmed = String(targetInput || '').trim();
    const repoInfo = parseGitHubRepoUrl(trimmed);
    if (repoInfo) {
        const branches = repoInfo.branch ?
            [repoInfo.branch] :
            await resolveGitHubCandidateBranches(repoInfo.owner, repoInfo.repo);
        const candidateUrls = branches.map(
            branch => `https://raw.githubusercontent.com/${repoInfo.owner}/${repoInfo.repo}/${branch}/${defaultFile}`
        );
        return {
            candidateUrls,
            primaryUrl: candidateUrls[0] || trimmed,
            repoInfo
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
            }
        };
    }

    return {
        candidateUrls: [normalized],
        primaryUrl: normalized,
        repoInfo: null
    };
};

/**
 * Cache tutorial thumbnail and step images into base64 data URIs so Kiểu A cards render cleanly offline.
 * Supports both HTTP(S) URLs and local `file://` images.
 * @param {Array.<object>} tutorials - normalized tutorial list.
 * @returns {Promise<Array.<object>>} tutorials enriched with data URIs where available.
 */
const cacheTutorialAssets = async tutorials => {
    const out = [];
    for (const item of tutorials) {
        const cloned = Object.assign({}, item);
        if (cloned.img && String(cloned.img).startsWith('file://')) {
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
                if (nextStep.image && !String(nextStep.image).startsWith('data:')) {
                    if (String(nextStep.image).startsWith('file://')) {
                        const localStepImg = await readLocalImageDataUri(nextStep.image);
                        if (localStepImg) {
                            nextStep.image = localStepImg;
                        }
                    } else {
                        const dataUri = await downloadImageAsDataUri(nextStep.image, {timeoutMs: 8000});
                        if (dataUri) {
                            nextStep.image = dataUri;
                        }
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
    const cachedCatalogs = (saved && saved.cachedCatalogs && typeof saved.cachedCatalogs === 'object') ?
        saved.cachedCatalogs :
        {};
    const result = {
        schemaVersion: STORE_SCHEMA_VERSION,
        registries: resolved.registries,
        activeRegistryUrl: resolved.activeRegistryUrl,
        cachedCatalogs
    };
    if (storage && (!saved || resolved.migrated)) {
        storage.set(STORE_KEY, result);
    }
    return result;
};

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
 * Remove a user-added tutorial registry URL (default URL cannot be removed).
 * @param {object} storage - ElectronStore instance.
 * @param {string} urlToRemove - registry URL.
 * @returns {object} updated configuration.
 */
const removeTutorialRegistryUrl = (storage, urlToRemove) => {
    const config = getOnlineTutorialConfig(storage);
    const clean = String(urlToRemove || '').trim();
    if (!clean || clean === DEFAULT_TUTORIALS_URL) {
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
            isDefault: cleanUrl === DEFAULT_TUTORIALS_URL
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
    const {candidateUrls, primaryUrl: normalizedUrl, repoInfo} =
        await resolveManifestCandidateUrls(targetInput, 'tutorials.json');

    let lastStatusCode = 0;
    let lastError = null;
    let resolvedUrl = normalizedUrl;
    let parsedCatalog = null;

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

    if (parsedCatalog) {
        const cachedTutorials = await cacheTutorialAssets(parsedCatalog.tutorials);
        if (config.registries.every(r => r.url !== normalizedUrl && r.url !== resolvedUrl)) {
            config.registries.push({
                name: parsedCatalog.name || (repoInfo ? `${repoInfo.owner}/${repoInfo.repo}` : resolvedUrl),
                url: resolvedUrl,
                isDefault: resolvedUrl === DEFAULT_TUTORIALS_URL
            });
        }
        config.activeRegistryUrl = resolvedUrl;
        config.cachedCatalogs = buildUpdatedCatalogCache(
            storage,
            STORE_KEY,
            [targetInput, normalizedUrl, resolvedUrl],
            {
                registryUrl: resolvedUrl,
                registryName: parsedCatalog.name,
                items: cachedTutorials
            }
        );
        saveOnlineTutorialConfig(storage, config);

        return {
            ok: true,
            registryUrl: resolvedUrl,
            registryName: parsedCatalog.name,
            tutorials: cachedTutorials,
            config,
            offlineFallback: false,
            notInitialized: false
        };
    }

    const cachedEntry = readCachedCatalog(storage, STORE_KEY, [targetInput, normalizedUrl, resolvedUrl]);
    if (cachedEntry && Array.isArray(cachedEntry.items)) {
        return {
            ok: true,
            registryUrl: cachedEntry.registryUrl || resolvedUrl,
            registryName: cachedEntry.registryName || DEFAULT_TUTORIALS_NAME,
            tutorials: cachedEntry.items,
            config,
            offlineFallback: true,
            notInitialized: false,
            warning: lastError ? lastError.message : 'Using cached tutorials offline.'
        };
    }

    if (lastStatusCode === 404) {
        const repoLabel = repoInfo ? `${repoInfo.owner}/${repoInfo.repo}` : resolvedUrl;
        return {
            ok: false,
            notInitialized: true,
            registryUrl: resolvedUrl,
            tutorials: [],
            config,
            sampleManifest: SAMPLE_TUTORIALS_JSON,
            error: `Repository "${repoLabel}" does not contain tutorials.json yet.`
        };
    }

    return {
        ok: false,
        offlineFallback: false,
        registryUrl: resolvedUrl,
        tutorials: [],
        config,
        sampleManifest: SAMPLE_TUTORIALS_JSON,
        error: lastError ? lastError.message : 'Unable to fetch online tutorials.'
    };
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
    const resolvedTutorials = await cacheTutorialAssets(parsedCatalog.tutorials);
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
    cacheTutorialAssets,
    fetchOnlineTutorialsRegistry,
    getOnlineTutorialConfig,
    getSampleProjectCachePath,
    getTutorialProjectsCacheDir,
    importLocalTutorialsManifest,
    loadTutorialSampleProject,
    normalizeLocalizedText,
    normalizeTutorialEntry,
    normalizeTutorialStep,
    parseTutorialsManifest,
    removeTutorialRegistryUrl,
    resolveManifestCandidateUrls,
    unwrapText
};
