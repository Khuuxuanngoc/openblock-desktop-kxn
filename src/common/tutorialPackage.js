import JSZip from 'jszip';
import path from 'path';

import {normalizeGifProject} from './gifMotion';

const MIME_BY_EXT = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml'
};

const EXT_BY_MIME = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'image/svg+xml': '.svg'
};

const ALLOWED_CODE_LANGUAGES = new Set(['cpp', 'python', 'javascript', 'text']);

/**
 * Normalize a `{vi, en, ...}` map of image Data URIs or relative paths into a clean dictionary.
 * Returns null if no valid entries are present.
 * @param {?object} rawMap - localized image dictionary.
 * @param {Function} validateFn - value validator returning trimmed string or `''`.
 * @returns {?object} clean locale -> value map or null.
 */
const normalizeImageLocaleMap = (rawMap, validateFn) => {
    if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) {
        return null;
    }
    const out = {};
    Object.keys(rawMap).forEach(lang => {
        const clean = validateFn(rawMap[lang]);
        if (clean) {
            out[lang] = clean;
        }
    });
    return Object.keys(out).length > 0 ? out : null;
};

const normalizeGifLocaleMap = rawMap => {
    if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap) || Array.isArray(rawMap.frames)) {
        return null;
    }
    const out = {};
    Object.keys(rawMap).forEach(lang => {
        const clean = normalizeGifProject(rawMap[lang]);
        if (clean) {
            out[lang] = clean;
        }
    });
    return Object.keys(out).length > 0 ? out : null;
};

const pickFallbackGifProject = (map, primary = null) => {
    if (primary) {
        return primary;
    }
    if (!map) {
        return null;
    }
    return map.en || map.vi || Object.values(map)[0] || null;
};

const validateImageDataUri = val => (
    typeof val === 'string' && val.trim().startsWith('data:image/') ? val.trim() : ''
);

const validateImageRelPath = val => (
    typeof val === 'string' ? val.trim() : ''
);

const pickFallbackLocaleValue = (map, primary = '') => {
    if (primary) {
        return primary;
    }
    if (!map) {
        return '';
    }
    return map.en || map.vi || Object.values(map)[0] || '';
};

/**
 * Sanitize an identifier for tutorial folders and JSON IDs.
 * @param {string} rawId - raw ID or title input.
 * @returns {string} safe filesystem and registry identifier.
 */
const sanitizeTutorialId = rawId => {
    const cleaned = String(rawId || '')
        .trim()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64);
    return cleaned || 'custom-tutorial';
};

/**
 * Sanitize a file name for embedded projects or images inside a `.mket` archive.
 * @param {string} rawName - original filename.
 * @param {string} fallback - fallback name when empty.
 * @returns {string} safe single-segment filename.
 */
const sanitizeAssetFileName = (rawName, fallback) => {
    const base = path.posix.basename(String(rawName || '').replace(/\\/g, '/'));
    const cleaned = base.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
    return cleaned || fallback;
};

/**
 * Normalize a bilingual field (`string` or `{vi, en}`) into `{vi, en}`.
 * @param {string|object} value - localized text value.
 * @param {string} [fallback] - default value if empty.
 * @returns {{vi: string, en: string}} normalized object.
 */
const normalizeBilingualText = (value, fallback = '') => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        const vi = typeof value.vi === 'string' ? value.vi.trim() : '';
        const en = typeof value.en === 'string' ? value.en.trim() : '';
        return {
            vi: vi || en || fallback,
            en: en || vi || fallback
        };
    }
    const text = typeof value === 'string' ? value.trim() : String(value || '').trim();
    return {
        vi: text || fallback,
        en: text || fallback
    };
};

/**
 * Normalize tags list from array or comma-separated string.
 * @param {Array|string} rawTags - tags input.
 * @returns {Array.<string>} unique non-empty tag strings.
 */
const normalizeTags = rawTags => {
    const arr = Array.isArray(rawTags) ?
        rawTags :
        String(rawTags || '').split(',');
    const seen = new Set();
    const out = [];
    arr.forEach(item => {
        const clean = String(item || '').trim();
        if (clean && !seen.has(clean.toLowerCase())) {
            seen.add(clean.toLowerCase());
            out.push(clean);
        }
    });
    return out;
};

/**
 * Normalize a list of required extension IDs from an array or comma/whitespace-separated string.
 * Preserves canonical extension ID casing while deduplicating case-insensitively.
 * @param {Array|string} rawExts - extension IDs input.
 * @returns {Array.<string>} unique non-empty extension IDs.
 */
const normalizeRequiredExtensions = rawExts => {
    const arr = Array.isArray(rawExts) ?
        rawExts :
        String(rawExts || '').split(/[\s,]+/);
    const seen = new Set();
    const out = [];
    arr.forEach(item => {
        const clean = String(item || '').trim();
        if (clean && !seen.has(clean.toLowerCase())) {
            seen.add(clean.toLowerCase());
            out.push(clean);
        }
    });
    return out;
};

const CORE_PROJECT_EXTENSIONS = new Set([
    'argument', 'arduino', 'control', 'data', 'device', 'event', 'looks',
    'math', 'microbit', 'micropython', 'motion', 'operator', 'procedures',
    'sensing', 'sequence', 'sound'
]);

/**
 * Inspect an OpenBlock/MKEBlock `.mkeb`/`.ob`/`.sb3` buffer (or base64 string / parsed project JSON)
 * and extract non-core Sprite & Device extension IDs referenced by the project.
 * @param {Buffer|string|object} projectInput - zip buffer, base64 data string, or parsed `project.json`.
 * @returns {Promise.<Array.<string>>} unique required extension IDs.
 */
const extractProjectExtensionIds = async projectInput => {
    if (!projectInput) {
        return [];
    }
    let projectJson = null;
    try {
        if (typeof projectInput === 'object' && !Buffer.isBuffer(projectInput) &&
            !(projectInput instanceof Uint8Array)) {
            if (typeof projectInput.base64 === 'string') {
                const buf = Buffer.from(projectInput.base64, 'base64');
                const zip = await JSZip.loadAsync(buf);
                const entry = zip.file('project.json');
                if (entry) {
                    projectJson = JSON.parse(await entry.async('string'));
                }
            } else {
                projectJson = projectInput;
            }
        } else {
            const buf = Buffer.isBuffer(projectInput) || projectInput instanceof Uint8Array ?
                projectInput :
                Buffer.from(String(projectInput), 'base64');
            const zip = await JSZip.loadAsync(buf);
            const entry = zip.file('project.json');
            if (entry) {
                projectJson = JSON.parse(await entry.async('string'));
            }
        }
    } catch (err) {
        return [];
    }
    if (!projectJson || typeof projectJson !== 'object') {
        return [];
    }

    const collected = [];
    const pushExt = id => {
        const clean = String(id || '').trim();
        if (clean && !CORE_PROJECT_EXTENSIONS.has(clean.toLowerCase())) {
            collected.push(clean);
        }
    };

    if (Array.isArray(projectJson.extensions)) {
        projectJson.extensions.forEach(pushExt);
    }
    if (Array.isArray(projectJson.deviceExtensions)) {
        projectJson.deviceExtensions.forEach(pushExt);
    }
    if (Array.isArray(projectJson.targets)) {
        projectJson.targets.forEach(target => {
            const blocks = target && target.blocks && typeof target.blocks === 'object' ? target.blocks : {};
            Object.values(blocks).forEach(blk => {
                const opcode = blk && typeof blk.opcode === 'string' ? blk.opcode : '';
                const idx = opcode.indexOf('_');
                if (idx > 0) {
                    pushExt(opcode.slice(0, idx));
                }
            });
        });
    }
    return normalizeRequiredExtensions(collected);
};

/**
 * Normalize code language tag for tutorial code snippets.
 * @param {string} rawLang - input language identifier.
 * @returns {string} normalized language key.
 */
const normalizeCodeLanguage = rawLang => {
    const clean = String(rawLang || '')
        .trim()
        .toLowerCase();
    if (clean === 'py' || clean === 'micropython') {
        return 'python';
    }
    if (clean === 'c++' || clean === 'ino' || clean === 'arduino') {
        return 'cpp';
    }
    if (clean === 'js') {
        return 'javascript';
    }
    return ALLOWED_CODE_LANGUAGES.has(clean) ? clean : 'cpp';
};

/**
 * Parse a `data:image/...;base64,...` URI into MIME type, file extension, and raw Buffer.
 * @param {string} dataUri - base64 image data URI.
 * @returns {?{mime: string, ext: string, buffer: Buffer}} decoded image payload or null.
 */
const parseImageDataUri = dataUri => {
    if (typeof dataUri !== 'string') {
        return null;
    }
    const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/.exec(dataUri.trim());
    if (!match) {
        return null;
    }
    const mime = match[1].toLowerCase();
    const ext = EXT_BY_MIME[mime] || '.png';
    return {
        mime,
        ext,
        buffer: Buffer.from(match[2], 'base64')
    };
};

/**
 * Encode an image Buffer and filename/extension into a `data:image/...;base64,...` URI.
 * @param {Buffer} buffer - raw image bytes.
 * @param {string} fileName - filename or extension hint.
 * @returns {string} data URI string.
 */
const imageBufferToDataUri = (buffer, fileName = '.png') => {
    const ext = path.extname(String(fileName || '')).toLowerCase() || '.png';
    const mime = MIME_BY_EXT[ext] || 'image/png';
    return `data:${mime};base64,${Buffer.from(buffer).toString('base64')}`;
};

/**
 * Normalize an embedded project attachment (`{fileName, base64, relPath}`).
 * @param {?object} rawProj - project attachment object.
 * @param {string} [defaultName] - fallback filename when missing.
 * @returns {?{fileName: string, base64: string, relPath: string}} normalized attachment or null.
 */
const normalizeProjectAttachment = (rawProj, defaultName = 'sample.mkeb') => {
    if (!rawProj || typeof rawProj !== 'object') {
        return null;
    }
    const base64 = typeof rawProj.base64 === 'string' ? rawProj.base64.trim() : '';
    const relPath = typeof rawProj.relPath === 'string' ? rawProj.relPath.trim() : '';
    const fileName = sanitizeAssetFileName(rawProj.fileName || relPath || defaultName, defaultName);
    if (!base64 && !relPath) {
        return null;
    }
    return {
        fileName,
        base64,
        relPath: relPath || `projects/${fileName}`
    };
};

/**
 * Normalize a full tutorial builder/package payload into a canonical schema.
 * @param {object} raw - raw tutorial payload.
 * @returns {object} canonical normalized tutorial payload.
 */
const normalizeTutorialPayload = raw => {
    const source = raw && typeof raw === 'object' ? raw : {};
    const nameObj = normalizeBilingualText(source.name, 'Untitled Tutorial');
    const id = sanitizeTutorialId(source.id || nameObj.en || nameObj.vi);
    const descriptionObj = normalizeBilingualText(source.description, '');
    const rawSteps = Array.isArray(source.steps) ? source.steps : [];

    const steps = rawSteps.map((step, index) => {
        const s = step && typeof step === 'object' ? step : {};
        const stepTitle = normalizeBilingualText(
            s.title,
            `Step ${index + 1}`
        );
        const stepDesc = normalizeBilingualText(s.description, '');
        const stepLocalizedImages = normalizeImageLocaleMap(s.localizedImages, validateImageDataUri);
        const stepLocalizedRelPaths = normalizeImageLocaleMap(
            s.localizedImageRelPaths,
            validateImageRelPath
        );
        const imageDataUri = pickFallbackLocaleValue(
            stepLocalizedImages,
            validateImageDataUri(s.imageDataUri)
        );
        const imageRelPath = pickFallbackLocaleValue(
            stepLocalizedRelPaths,
            validateImageRelPath(s.imageRelPath)
        );
        const stepProject = normalizeProjectAttachment(
            s.sampleProject,
            `step-${index + 1}.mkeb`
        );
        const stepDeckIds = normalizeTags(s.deckIds || s.nextTutorialIds);
        const stepLocalizedGifProjects = normalizeGifLocaleMap(s.localizedGifProjects);
        const stepGifProject = pickFallbackGifProject(
            stepLocalizedGifProjects,
            normalizeGifProject(s.gifProject)
        );
        return {
            title: stepTitle,
            description: stepDesc,
            code: typeof s.code === 'string' ? s.code : '',
            codeLanguage: normalizeCodeLanguage(s.codeLanguage),
            blockOpcode: typeof s.blockOpcode === 'string' ? s.blockOpcode.trim() : '',
            imageDataUri,
            imageRelPath,
            localizedImages: stepLocalizedImages,
            localizedImageRelPaths: stepLocalizedRelPaths,
            gifProject: stepGifProject,
            localizedGifProjects: stepLocalizedGifProjects,
            sampleProject: stepProject,
            deckIds: stepDeckIds
        };
    });

    if (steps.length === 0) {
        steps.push({
            title: {vi: 'Bước 1: Khởi động', en: 'Step 1: Getting Started'},
            description: {
                vi: 'Kéo thả khối lệnh để bắt đầu dự án.',
                en: 'Drag blocks to start building your project.'
            },
            code: '',
            codeLanguage: 'cpp',
            imageDataUri: '',
            imageRelPath: '',
            localizedImages: null,
            localizedImageRelPaths: null,
            gifProject: null,
            localizedGifProjects: null,
            sampleProject: null,
            deckIds: []
        });
    }

    const coverLocalizedImages = normalizeImageLocaleMap(source.localizedImages, validateImageDataUri);
    const coverLocalizedRelPaths = normalizeImageLocaleMap(
        source.localizedImageRelPaths,
        validateImageRelPath
    );
    const coverImageDataUri = pickFallbackLocaleValue(
        coverLocalizedImages,
        validateImageDataUri(source.imageDataUri)
    );
    const coverImageRelPath = pickFallbackLocaleValue(
        coverLocalizedRelPaths,
        validateImageRelPath(source.imageRelPath)
    );
    const defaultSampleProject = normalizeProjectAttachment(
        source.sampleProject,
        `${id}.mkeb`
    );

    const coverLocalizedGifProjects = normalizeGifLocaleMap(source.localizedGifProjects);
    const coverGifProject = pickFallbackGifProject(
        coverLocalizedGifProjects,
        normalizeGifProject(source.gifProject)
    );

    return {
        id,
        name: nameObj,
        description: descriptionObj,
        author: typeof source.author === 'string' && source.author.trim() ? source.author.trim() : 'User',
        version: typeof source.version === 'string' && source.version.trim() ? source.version.trim() : '1.0.0',
        deviceId: typeof source.deviceId === 'string' ? source.deviceId.trim() : '',
        tags: normalizeTags(source.tags),
        requiredExtensions: normalizeRequiredExtensions(source.requiredExtensions),
        imageDataUri: coverImageDataUri,
        imageRelPath: coverImageRelPath,
        localizedImages: coverLocalizedImages,
        localizedImageRelPaths: coverLocalizedRelPaths,
        gifProject: coverGifProject,
        localizedGifProjects: coverLocalizedGifProjects,
        sampleProject: defaultSampleProject,
        steps
    };
};

/**
 * Serialize a `gifProject` (image slides + mouse effects) into a lightweight manifest `gifSource`
 * object plus binary asset buffers relative to `assetPrefix`.
 * @param {?object} gifProject - editable GIF project descriptor.
 * @param {string} assetPrefix - relative folder prefix (e.g. `"images/gif-sources/step-1"`).
 * @returns {?{gifSource: object, assets: Array.<{relPath: string, buffer: Buffer}>}} serialized result or null.
 */
const serializeGifProjectToSource = (gifProject, assetPrefix = 'images/gif-sources') => {
    const normalizedProject = normalizeGifProject(gifProject);
    if (!normalizedProject) {
        return null;
    }
    const cleanPrefix = String(assetPrefix || 'images/gif-sources').replace(/\/+$/, '');
    const assets = [];
    const manifestFrames = [];

    normalizedProject.frames.forEach((frame, fIdx) => {
        if (frame.type === 'effect') {
            manifestFrames.push({
                type: 'effect',
                effectType: frame.effectType,
                name: frame.name,
                durationMs: frame.durationMs,
                cursor: frame.cursor
            });
            return;
        }
        let relPath = frame.imageRelPath || '';
        const parsedFrame = parseImageDataUri(frame.dataUri);
        if (parsedFrame) {
            relPath = `${cleanPrefix}/frame-${fIdx + 1}${parsedFrame.ext}`;
            assets.push({
                relPath,
                buffer: parsedFrame.buffer
            });
        }
        if (relPath) {
            manifestFrames.push({
                type: 'image',
                name: frame.name,
                image: relPath,
                width: frame.width,
                height: frame.height,
                durationMs: frame.durationMs,
                cursor: frame.cursor
            });
        }
    });

    if (!manifestFrames.some(item => item.type !== 'effect')) {
        return null;
    }

    return {
        gifSource: {
            version: normalizedProject.version,
            settings: normalizedProject.settings,
            frames: manifestFrames
        },
        assets
    };
};

/**
 * Strip `imageDataUri` / `base64` payloads into disk-relative paths and produce `tutorial.json`.
 * Ensures generated archive asset paths never collide when exported to `.mket`.
 * @param {object} tutorial - canonical normalized tutorial payload.
 * @returns {{manifest: object, assets: Array.<{relPath: string, buffer: Buffer}>}} manifest and asset buffers.
 */
const serializeTutorialPackageAssets = tutorial => {
    const normalized = normalizeTutorialPayload(tutorial);
    const assets = [];
    const usedProjectPaths = new Set();

    const registerProjectAsset = (proj, fallbackName) => {
        if (!proj || !proj.base64) {
            return proj && proj.relPath ? proj.relPath : '';
        }
        const safeName = sanitizeAssetFileName(proj.fileName || fallbackName, fallbackName);
        let relPath = `projects/${safeName}`;
        if (usedProjectPaths.has(relPath)) {
            const ext = path.posix.extname(safeName) || '.mkeb';
            const stem = safeName.slice(0, safeName.length - ext.length) || 'project';
            let counter = 2;
            while (usedProjectPaths.has(`projects/${stem}-${counter}${ext}`)) {
                counter++;
            }
            relPath = `projects/${stem}-${counter}${ext}`;
        }
        usedProjectPaths.add(relPath);
        assets.push({
            relPath,
            buffer: Buffer.from(proj.base64, 'base64')
        });
        return relPath;
    };

    const serializeGifSource = (gifProject, localizedGifMap, subFolder) => {
        if (localizedGifMap && Object.keys(localizedGifMap).length > 0) {
            const gifMapOut = {};
            Object.keys(localizedGifMap).forEach(lang => {
                const serialized = serializeGifProjectToSource(
                    localizedGifMap[lang],
                    `images/gif-sources/${subFolder}-${lang}`
                );
                if (serialized) {
                    serialized.assets.forEach(asset => assets.push(asset));
                    gifMapOut[lang] = serialized.gifSource;
                }
            });
            if (Object.keys(gifMapOut).length > 0) {
                return gifMapOut;
            }
        }
        const serialized = serializeGifProjectToSource(gifProject, `images/gif-sources/${subFolder}`);
        if (!serialized) {
            return null;
        }
        serialized.assets.forEach(asset => assets.push(asset));
        return serialized.gifSource;
    };

    const serializeLocalizedImagesField = (localizedMap, singleDataUri, fallbackRelPath, baseStem) => {
        if (localizedMap && Object.keys(localizedMap).length > 0) {
            const relMap = {};
            Object.keys(localizedMap).forEach(lang => {
                const parsed = parseImageDataUri(localizedMap[lang]);
                if (parsed) {
                    const relPath = `images/${baseStem}-${lang}${parsed.ext}`;
                    relMap[lang] = relPath;
                    assets.push({
                        relPath,
                        buffer: parsed.buffer
                    });
                }
            });
            if (Object.keys(relMap).length > 0) {
                return relMap;
            }
        }
        const parsedSingle = parseImageDataUri(singleDataUri);
        if (parsedSingle) {
            const relPath = `images/${baseStem}${parsedSingle.ext}`;
            assets.push({
                relPath,
                buffer: parsedSingle.buffer
            });
            return relPath;
        }
        return fallbackRelPath || '';
    };

    const coverImageField = serializeLocalizedImagesField(
        normalized.localizedImages,
        normalized.imageDataUri,
        normalized.imageRelPath,
        'cover'
    );
    const coverGifSource = coverImageField ?
        serializeGifSource(normalized.gifProject, normalized.localizedGifProjects, 'cover') :
        null;

    const defaultProjectRelPath = registerProjectAsset(
        normalized.sampleProject,
        `${normalized.id}.mkeb`
    );

    const manifestSteps = normalized.steps.map((step, idx) => {
        const stepImgField = serializeLocalizedImagesField(
            step.localizedImages,
            step.imageDataUri,
            step.imageRelPath,
            `step-${idx + 1}`
        );

        const stepGifSource = stepImgField ?
            serializeGifSource(step.gifProject, step.localizedGifProjects, `step-${idx + 1}`) :
            null;

        const stepProjectRelPath = registerProjectAsset(
            step.sampleProject,
            `step-${idx + 1}.mkeb`
        );

        const outStep = {
            title: step.title,
            description: step.description
        };
        if (stepImgField) {
            outStep.image = stepImgField;
        }
        if (stepGifSource) {
            outStep.gifSource = stepGifSource;
        }
        if (step.code) {
            outStep.code = step.code;
            outStep.codeLanguage = step.codeLanguage;
            if (step.blockOpcode) {
                outStep.blockOpcode = String(step.blockOpcode).trim();
            }
        }
        if (stepProjectRelPath) {
            outStep.sampleProject = stepProjectRelPath;
        }
        if (Array.isArray(step.deckIds) && step.deckIds.length > 0) {
            outStep.deckIds = step.deckIds;
        }
        return outStep;
    });

    const manifest = {
        id: normalized.id,
        name: normalized.name,
        description: normalized.description,
        author: normalized.author,
        version: normalized.version,
        tags: normalized.tags,
        requiredExtensions: normalized.requiredExtensions,
        steps: manifestSteps
    };
    if (normalized.deviceId) {
        manifest.deviceId = normalized.deviceId;
    }
    if (coverImageField) {
        manifest.image = coverImageField;
    }
    if (coverGifSource) {
        manifest.gifSource = coverGifSource;
    }
    if (defaultProjectRelPath) {
        manifest.sampleProject = defaultProjectRelPath;
    }

    return {manifest, assets};
};

/**
 * Pack a tutorial payload into a `.mket` (ZIP) Buffer containing `tutorial.json`, `images/*`, and `projects/*`.
 * @param {object} tutorial - tutorial builder payload.
 * @returns {Promise.<Buffer>} `.mket` ZIP buffer.
 */
const packTutorialToMketBuffer = tutorial => {
    const {manifest, assets} = serializeTutorialPackageAssets(tutorial);
    const zip = new JSZip();
    zip.file('tutorial.json', JSON.stringify(manifest, null, 2));
    assets.forEach(asset => {
        zip.file(asset.relPath, asset.buffer);
    });
    return zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: {level: 6}
    });
};

/**
 * Resolve an entry inside a JSZip archive relative to a base directory inside the zip.
 * @param {JSZip} zip - opened JSZip archive.
 * @param {string} baseDir - directory prefix inside zip (`""` or `"sub/dir"`).
 * @param {string} relPath - relative path inside the manifest.
 * @returns {?JSZip.JSZipObject} matching archive file entry or null.
 */
const findZipEntry = (zip, baseDir, relPath) => {
    if (!relPath || typeof relPath !== 'string') {
        return null;
    }
    const cleanRel = relPath
        .trim()
        .replace(/\\/g, '/')
        .replace(/^\.\//, '');
    if (!cleanRel || /^https?:\/\//i.test(cleanRel) || cleanRel.startsWith('data:')) {
        return null;
    }
    const candidates = [
        baseDir ? path.posix.normalize(`${baseDir}/${cleanRel}`) : path.posix.normalize(cleanRel),
        path.posix.normalize(cleanRel)
    ];
    for (let i = 0; i < candidates.length; i++) {
        const entry = zip.file(candidates[i]);
        if (entry && !entry.dir) {
            return entry;
        }
    }
    const targetLower = candidates[0].toLowerCase();
    const allFiles = Object.keys(zip.files);
    for (let i = 0; i < allFiles.length; i++) {
        const key = allFiles[i];
        if (!zip.files[key].dir && key.toLowerCase() === targetLower) {
            return zip.files[key];
        }
    }
    return null;
};

/**
 * Hydrate a serialized `gifSource` manifest block back into a builder-editable `gifProject`.
 * @param {?object} rawGifSource - serialized `gifSource` object from `tutorial.json`.
 * @param {Function} readImageDataUri - async `(relPath) => dataUri` resolver.
 * @returns {Promise.<?object>} hydrated `gifProject` or null.
 */
const hydrateGifSource = async (rawGifSource, readImageDataUri) => {
    if (!rawGifSource || typeof rawGifSource !== 'object' || !Array.isArray(rawGifSource.frames)) {
        return null;
    }
    const hydratedFrames = [];
    for (let i = 0; i < rawGifSource.frames.length; i++) {
        const frame = rawGifSource.frames[i];
        if (!frame || typeof frame !== 'object') {
            continue;
        }
        if (frame.type === 'effect') {
            hydratedFrames.push({
                type: 'effect',
                effectType: frame.effectType,
                name: frame.name,
                durationMs: frame.durationMs,
                cursor: frame.cursor
            });
            continue;
        }
        const imageRef = typeof frame.image === 'string' ? frame.image : '';
        const dataUri = frame.dataUri || await readImageDataUri(imageRef);
        if (!dataUri) {
            continue;
        }
        hydratedFrames.push({
            type: 'image',
            name: frame.name || `Frame ${hydratedFrames.length + 1}`,
            dataUri,
            imageRelPath: imageRef,
            width: frame.width,
            height: frame.height,
            durationMs: frame.durationMs,
            cursor: frame.cursor
        });
    }
    return normalizeGifProject({
        version: rawGifSource.version,
        settings: rawGifSource.settings,
        frames: hydratedFrames
    });
};

/**
 * Hydrate either a single `gifSource` or a `{vi, en}` map of `gifSource` entries.
 * @param {?object} rawGifSource - single `gifSource` object or locale map.
 * @param {Function} readImageDataUri - async `(relPath) => dataUri` resolver.
 * @returns {Promise.<{gifProject: ?object, localizedGifProjects: ?object}>} hydrated GIF descriptors.
 */
const hydrateLocalizedGifSource = async (rawGifSource, readImageDataUri) => {
    if (!rawGifSource || typeof rawGifSource !== 'object' || Array.isArray(rawGifSource)) {
        return {gifProject: null, localizedGifProjects: null};
    }
    if (Array.isArray(rawGifSource.frames)) {
        return {
            gifProject: await hydrateGifSource(rawGifSource, readImageDataUri),
            localizedGifProjects: null
        };
    }
    const localizedMap = {};
    const langs = Object.keys(rawGifSource);
    for (let i = 0; i < langs.length; i++) {
        const lang = langs[i];
        const hydrated = await hydrateGifSource(rawGifSource[lang], readImageDataUri);
        if (hydrated) {
            localizedMap[lang] = hydrated;
        }
    }
    const hasMap = Object.keys(localizedMap).length > 0;
    return {
        gifProject: hasMap ? pickFallbackGifProject(localizedMap, null) : null,
        localizedGifProjects: hasMap ? localizedMap : null
    };
};

/**
 * Convert a single JSON manifest object + sibling zip assets into a canonical builder payload.
 * @param {object} entry - parsed manifest object.
 * @param {JSZip} zip - zip containing relative image/project assets.
 * @param {string} baseDir - base folder of the manifest inside `zip`.
 * @returns {Promise.<object>} canonical normalized tutorial payload with embedded Data URIs & base64 projects.
 */
const hydrateManifestEntryFromZip = async (entry, zip, baseDir) => {
    const readImageDataUri = async ref => {
        if (!ref || typeof ref !== 'string') {
            return '';
        }
        if (ref.startsWith('data:image/')) {
            return ref;
        }
        const zipEntry = findZipEntry(zip, baseDir, ref);
        if (!zipEntry) {
            return '';
        }
        const buf = await zipEntry.async('nodebuffer');
        return imageBufferToDataUri(buf, zipEntry.name);
    };

    const readProjectAttachment = async (ref, fallbackName) => {
        if (!ref || typeof ref !== 'string') {
            return null;
        }
        const zipEntry = findZipEntry(zip, baseDir, ref);
        if (!zipEntry) {
            return null;
        }
        const buf = await zipEntry.async('nodebuffer');
        const fileName = sanitizeAssetFileName(path.posix.basename(zipEntry.name), fallbackName);
        return {
            fileName,
            base64: buf.toString('base64'),
            relPath: `projects/${fileName}`
        };
    };

    const readLocalizedImageField = async refField => {
        if (refField && typeof refField === 'object' && !Array.isArray(refField)) {
            const dataUris = {};
            const relPaths = {};
            const langs = Object.keys(refField);
            for (let i = 0; i < langs.length; i++) {
                const lang = langs[i];
                const uri = await readImageDataUri(refField[lang]);
                if (uri) {
                    dataUris[lang] = uri;
                    relPaths[lang] = typeof refField[lang] === 'string' ? refField[lang].trim() : '';
                }
            }
            const primary = pickFallbackLocaleValue(dataUris, '');
            const primaryRel = pickFallbackLocaleValue(relPaths, '');
            return {
                imageDataUri: primary,
                imageRelPath: primaryRel,
                localizedImages: Object.keys(dataUris).length > 0 ? dataUris : null,
                localizedImageRelPaths: Object.keys(relPaths).length > 0 ? relPaths : null
            };
        }
        const singleUri = await readImageDataUri(refField);
        return {
            imageDataUri: singleUri,
            imageRelPath: singleUri && typeof refField === 'string' ? refField.trim() : '',
            localizedImages: null,
            localizedImageRelPaths: null
        };
    };

    const coverRef = entry.image || entry.img || '';
    const coverImgRes = await readLocalizedImageField(coverRef);
    const coverGifRes = await hydrateLocalizedGifSource(entry.gifSource, readImageDataUri);
    const defaultProjRef = entry.sampleProject || entry.sampleProjectUrl || '';
    const defaultProj = await readProjectAttachment(
        defaultProjRef,
        `${sanitizeTutorialId(entry.id || 'sample')}.mkeb`
    );

    const rawSteps = Array.isArray(entry.steps) ? entry.steps : [];
    const hydratedSteps = [];
    for (let i = 0; i < rawSteps.length; i++) {
        const step = rawSteps[i] || {};
        const stepImgRes = await readLocalizedImageField(step.image || step.img || '');
        const stepGifRes = await hydrateLocalizedGifSource(step.gifSource, readImageDataUri);
        const stepProjRef = step.sampleProject || step.sampleProjectUrl || '';
        const stepProj = await readProjectAttachment(stepProjRef, `step-${i + 1}.mkeb`);
        hydratedSteps.push({
            title: step.title || '',
            description: step.description || '',
            code: typeof step.code === 'string' ? step.code : '',
            codeLanguage: step.codeLanguage || 'cpp',
            blockOpcode: typeof step.blockOpcode === 'string' ? step.blockOpcode.trim() : '',
            imageDataUri: stepImgRes.imageDataUri,
            imageRelPath: stepImgRes.imageRelPath || (stepImgRes.imageDataUri ? `images/step-${i + 1}.png` : ''),
            localizedImages: stepImgRes.localizedImages,
            localizedImageRelPaths: stepImgRes.localizedImageRelPaths,
            gifProject: stepGifRes.gifProject,
            localizedGifProjects: stepGifRes.localizedGifProjects,
            sampleProject: stepProj,
            deckIds: normalizeTags(step.deckIds || step.nextTutorialIds)
        });
    }

    return normalizeTutorialPayload({
        id: entry.id,
        name: entry.name,
        description: entry.description,
        author: entry.author,
        version: entry.version,
        deviceId: entry.deviceId,
        tags: entry.tags,
        requiredExtensions: normalizeRequiredExtensions(entry.requiredExtensions),
        imageDataUri: coverImgRes.imageDataUri,
        imageRelPath: coverImgRes.imageRelPath || (coverImgRes.imageDataUri ? 'images/cover.png' : ''),
        localizedImages: coverImgRes.localizedImages,
        localizedImageRelPaths: coverImgRes.localizedImageRelPaths,
        gifProject: coverGifRes.gifProject,
        localizedGifProjects: coverGifRes.localizedGifProjects,
        sampleProject: defaultProj,
        steps: hydratedSteps
    });
};

/**
 * Unpack one or more tutorials from a `.mket` or `.zip` Buffer.
 * Supports:
 * 1) Single-tutorial `.mket` / `.zip` (`tutorial.json` + assets)
 * 2) Multi-lesson `.zip` containing embedded `*.mket` packages
 * 3) Bundle `.zip` containing `tutorials.json` (array or `{tutorials: [...]}`) + assets / `package` pointers.
 * @param {Buffer} zipBuffer - raw `.mket` or `.zip` archive bytes.
 * @returns {Promise.<Array.<object>>} array of hydrated canonical tutorial payloads.
 */
const unpackTutorialsFromArchiveBuffer = async zipBuffer => {
    const zip = await JSZip.loadAsync(zipBuffer);
    const fileKeys = Object.keys(zip.files).filter(k => !zip.files[k].dir);

    const tutorialJsonKey = fileKeys.find(k => /(^|\/)tutorial\.json$/i.test(k));
    if (tutorialJsonKey) {
        const text = await zip.files[tutorialJsonKey].async('string');
        const parsed = JSON.parse(text);
        const baseDir = path.posix.dirname(tutorialJsonKey) === '.' ? '' : path.posix.dirname(tutorialJsonKey);
        const hydrated = await hydrateManifestEntryFromZip(parsed, zip, baseDir);
        return [hydrated];
    }

    const nestedMketKeys = fileKeys.filter(k => /\.mket$/i.test(k));
    const tutorials = [];

    const tutorialsJsonKey = fileKeys.find(k => /(^|\/)tutorials\.json$/i.test(k));
    if (tutorialsJsonKey) {
        const text = await zip.files[tutorialsJsonKey].async('string');
        const parsed = JSON.parse(text);
        const baseDir = path.posix.dirname(tutorialsJsonKey) === '.' ? '' : path.posix.dirname(tutorialsJsonKey);
        const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.tutorials) ? parsed.tutorials : []);
        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if (!item || typeof item !== 'object') {
                continue;
            }
            const pkgRef = item.package || item.packageUrl || '';
            const pkgEntry = pkgRef ? findZipEntry(zip, baseDir, pkgRef) : null;
            if (pkgEntry) {
                const subBuf = await pkgEntry.async('nodebuffer');
                const subTutorials = await unpackTutorialsFromArchiveBuffer(subBuf);
                subTutorials.forEach(sub => tutorials.push(sub));
            } else {
                const hydrated = await hydrateManifestEntryFromZip(item, zip, baseDir);
                tutorials.push(hydrated);
            }
        }
        if (tutorials.length > 0) {
            return tutorials;
        }
    }

    if (nestedMketKeys.length > 0) {
        for (let i = 0; i < nestedMketKeys.length; i++) {
            const subBuf = await zip.files[nestedMketKeys[i]].async('nodebuffer');
            const subTutorials = await unpackTutorialsFromArchiveBuffer(subBuf);
            subTutorials.forEach(sub => tutorials.push(sub));
        }
        return tutorials;
    }

    throw new Error('Archive does not contain tutorial.json, tutorials.json, or .mket files.');
};

export {
    extractProjectExtensionIds,
    hydrateGifSource,
    hydrateLocalizedGifSource,
    imageBufferToDataUri,
    normalizeBilingualText,
    normalizeCodeLanguage,
    normalizeRequiredExtensions,
    normalizeTags,
    normalizeTutorialPayload,
    packTutorialToMketBuffer,
    parseImageDataUri,
    sanitizeAssetFileName,
    sanitizeTutorialId,
    serializeGifProjectToSource,
    serializeTutorialPackageAssets,
    unpackTutorialsFromArchiveBuffer
};
