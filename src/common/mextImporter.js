const path = require('path');

const {sanitizeExtensionId} = require('./customExtensions');
const {
    CATEGORY_COLORS,
    compileBuilderProject,
    createDefaultBuilderProject
} = require('./extensionBuilder');

const MIME_BY_EXT = {
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp'
};

const MBLOCK_TARGET_MAP = {
    arduino_uno: 'arduinoUno',
    vietduino_uno_2019: 'arduinoUno',
    arduino_nano: 'arduinoNano',
    arduino_mega2560: 'arduinoMega2560',
    arduino_leonardo: 'arduinoLeonardo',
    arduino_uno_r4: 'arduinoUnoR4Minima',
    esp32: 'arduinoEsp32',
    esp32s3: 'arduinoEsp32S3',
    esp8266: 'arduinoEsp8266',
    microbit: 'microbit',
    microbit_v2: 'microbitV2'
};

/**
 * Check whether a JSZip archive is an mBlock 5 `.mext` extension package.
 * @param {object} zip - loaded JSZip instance.
 * @returns {boolean} true if archive matches mBlock 5 `.mext` layout.
 */
const isMextArchive = zip => Boolean(
    zip && (
        zip.file('data.bak/ext.json') ||
        zip.file('data.bak/block.json') ||
        (zip.file('manifest.json') && zip.file('data.bak/categroy.json'))
    )
);

/**
 * Map mBlock target device IDs to OpenBlock `supportDevice` identifiers.
 * @param {Array.<string>} targets - mBlock targets array.
 * @returns {Array.<string>} mapped OpenBlock device IDs.
 */
const mapMextTargetsToOpenBlock = targets => {
    if (!Array.isArray(targets) || targets.length === 0) {
        return ['arduinoUno', 'arduinoNano', 'arduinoLeonardo', 'arduinoMega2560'];
    }
    const mapped = [];
    targets.forEach(t => {
        const key = String(t || '').trim()
            .toLowerCase();
        const obId = MBLOCK_TARGET_MAP[key];
        if (obId && !mapped.includes(obId)) {
            mapped.push(obId);
        }
    });
    return mapped.length > 0 ? mapped : ['*'];
};

/**
 * Convert mBlock Arduino C template placeholders `/*{param}*\/` to `{param}` and normalize line endings.
 * @param {string} rawCode - mBlock C++ snippet.
 * @returns {string} normalized OpenBlock builder C++ template.
 */
const convertMextCodeTemplate = rawCode => String(rawCode || '')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*\{([a-zA-Z_][a-zA-Z0-9_]*)\}\*\//g, '{$1}');

/**
 * Normalize mBlock `include` array + `lib` string into a deduplicated array of include strings.
 * @param {Array.<string>|string} rawInclude - mBlock `codes.arduinoc.include`.
 * @param {string} rawLib - mBlock `codes.arduinoc.lib`.
 * @returns {Array.<string>} array of include directives/paths.
 */
const normalizeMextIncludes = (rawInclude, rawLib) => {
    const out = [];
    const pushUnique = val => {
        const trimmed = String(val || '').trim();
        if (trimmed && !out.includes(trimmed)) {
            out.push(trimmed);
        }
    };

    if (Array.isArray(rawInclude)) {
        rawInclude.forEach(pushUnique);
    } else if (typeof rawInclude === 'string') {
        rawInclude.split(/\r?\n/).forEach(pushUnique);
    }

    if (typeof rawLib === 'string' && rawLib.trim()) {
        rawLib.split(/\r?\n/).forEach(pushUnique);
    }

    return out;
};

/**
 * Sanitize an identifier for block IDs and parameter names.
 * @param {string} raw - raw identifier.
 * @param {string} fallback - fallback name.
 * @returns {string} clean alphanumeric/underscore identifier.
 */
const cleanIdent = (raw, fallback) => {
    const cleaned = String(raw || '').trim()
        .replace(/[^a-zA-Z0-9_]/g, '_');
    if (!cleaned) {
        return fallback;
    }
    return /^[a-zA-Z]/.test(cleaned) ? cleaned : `p_${cleaned}`;
};

/**
 * Convert mBlock block name (`@[Type](argType)`) and `args` into builder `content` and `params`.
 * @param {string} rawName - mBlock `block.name` template.
 * @param {Array.<object>} rawArgs - mBlock `block.args`.
 * @param {Map.<string, string>} imgDataUriByBasename - image data URIs keyed by filename.
 * @returns {{content: string, params: Array.<object>}} converted content and parameter definitions.
 */
const convertMextBlockContentAndParams = (rawName, rawArgs, imgDataUriByBasename) => {
    const args = Array.isArray(rawArgs) ? rawArgs : [];
    const params = [];
    const usedParamNames = new Set();
    let argIndex = 0;

    const tokenRegex = /@\[[^\]]*\]\(([^)]+)\)/g;
    const content = String(rawName || '').replace(tokenRegex, (fullMatch, tokenType) => {
        const arg = args[argIndex] || {};
        argIndex += 1;

        let paramName = cleanIdent(arg.name, `param${argIndex}`);
        let suffix = 2;
        while (usedParamNames.has(paramName)) {
            paramName = `${cleanIdent(arg.name, 'param')}_${suffix++}`;
        }
        usedParamNames.add(paramName);

        const rawType = String(arg.type || tokenType || 'number');
        if (rawType === 'fieldMenu') {
            const options = Array.isArray(arg.menus) ?
                arg.menus.map(m => ({
                    label: String(typeof m.text === 'undefined' ? (m.value || '') : m.text),
                    value: String(typeof m.value === 'undefined' ? (m.text || '') : m.value)
                })) :
                [{label: '1', value: '1'}];
            params.push({
                name: paramName,
                type: 'dropdown',
                defaultValue: String(typeof arg.val === 'undefined' ?
                    ((options[0] && options[0].value) || '1') :
                    arg.val),
                options: options
            });
        } else if (rawType === 'image') {
            const imgRef = (arg.val && (arg.val.url || arg.val.name)) || '';
            const base = imgRef ? path.posix.basename(String(imgRef).replace(/\\/g, '/')) : '';
            const imgDataUri = (base && imgDataUriByBasename.get(base)) || '';
            params.push({
                name: paramName,
                type: 'image',
                defaultValue: '',
                imageDataUri: imgDataUri,
                options: []
            });
        } else if (rawType === 'boolean') {
            params.push({
                name: paramName,
                type: 'boolean',
                defaultValue: String(typeof arg.val === 'undefined' ? 'true' : arg.val),
                options: []
            });
        } else if (rawType === 'string') {
            params.push({
                name: paramName,
                type: 'string',
                defaultValue: String(typeof arg.val === 'undefined' ? '' : arg.val),
                options: []
            });
        } else {
            params.push({
                name: paramName,
                type: 'number',
                defaultValue: String(typeof arg.val === 'undefined' ? '0' : arg.val),
                options: []
            });
        }

        return `{${paramName}}`;
    });

    return {content, params};
};

/**
 * Pick a localized string from an mBlock i18n map (or plain string).
 * @param {string|object} val - string or `{en, zh, ...}` map.
 * @param {string} fallback - fallback string.
 * @returns {string} resolved string.
 */
const pickLocalizedText = (val, fallback = '') => {
    if (typeof val === 'string') {
        return val;
    }
    if (val && typeof val === 'object') {
        return String(val.en || val.zh || Object.values(val)[0] || fallback);
    }
    return fallback;
};

/**
 * Convert an mBlock 5 `.mext` JSZip archive into an OpenBlock custom extension save payload.
 * @param {object} zip - loaded JSZip archive instance.
 * @returns {Promise<object>} payload compatible with `saveCustomExtension`.
 */
const convertMextZipToPayload = async zip => {
    const readJsonEntry = async entryPath => {
        const file = zip.file(entryPath);
        if (!file) {
            return null;
        }
        const text = await file.async('string');
        return JSON.parse(text);
    };

    const manifest = (await readJsonEntry('manifest.json')) || {};
    const extJson = (await readJsonEntry('data.bak/ext.json')) || {};
    const categoriesJson = (await readJsonEntry('data.bak/categroy.json')) || [];
    const blocksJson = (await readJsonEntry('data.bak/block.json')) || [];

    const imgDataUriByBasename = new Map();
    const imgEntries = Object.values(zip.files).filter(entry =>
        !entry.dir && entry.name.replace(/\\/g, '/').startsWith('imgs/')
    );
    for (const entry of imgEntries) {
        const base = path.posix.basename(entry.name.replace(/\\/g, '/'));
        const ext = path.extname(base).toLowerCase();
        const mime = MIME_BY_EXT[ext];
        if (mime) {
            const buf = await entry.async('nodebuffer');
            imgDataUriByBasename.set(base, `data:${mime};base64,${buf.toString('base64')}`);
        }
    }

    const extensionId = sanitizeExtensionId(
        extJson.identify || manifest.id || 'mextExtension',
        'mextExtension'
    );
    const extName = pickLocalizedText(extJson.name || manifest.name, extensionId);
    const extDesc = pickLocalizedText(extJson.description || manifest.description, extName);

    let iconDataUri = '';
    let iconRelPath = '';
    const iconCandidate = manifest.iconURL || manifest.coverURL ||
        (extJson.cover && (extJson.cover.url || extJson.cover.name)) || '';
    if (iconCandidate) {
        const iconBase = path.posix.basename(String(iconCandidate).replace(/\\/g, '/'));
        if (imgDataUriByBasename.has(iconBase)) {
            iconDataUri = imgDataUriByBasename.get(iconBase);
            const iconExt = path.extname(iconBase).toLowerCase() || '.png';
            iconRelPath = `assets/${extensionId}${iconExt}`;
        }
    }

    const sortedCategories = (Array.isArray(categoriesJson) ? categoriesJson : [])
        .slice()
        .sort((a, b) => (Number(a.sort || 0) - Number(b.sort || 0)));

    const blocksByCid = new Map();
    (Array.isArray(blocksJson) ? blocksJson : []).forEach(blk => {
        const cid = String(blk.cid || '');
        if (!blocksByCid.has(cid)) {
            blocksByCid.set(cid, []);
        }
        blocksByCid.get(cid).push(blk);
    });

    const convertedCategories = sortedCategories.map((cat, catIdx) => {
        const rawBlocks = (blocksByCid.get(String(cat.id || '')) || [])
            .slice()
            .sort((a, b) => (Number(a.sort || 0) - Number(b.sort || 0)));

        const convertedBlocks = rawBlocks.map((blk, blkIdx) => {
            const blockId = cleanIdent(blk.opcode || blk.id, `blk_${catIdx}_${blkIdx}`);
            if (blk.blockType === 'button') {
                return {
                    id: blockId,
                    shape: 'label',
                    content: String(blk.name || 'Section'),
                    params: [],
                    includes: [],
                    declare: '',
                    setup: '',
                    code: '',
                    loop: ''
                };
            }

            let shape = 'statement';
            if (blk.blockType === 'number') {
                shape = 'number';
            } else if (blk.blockType === 'string') {
                shape = 'string';
            } else if (blk.blockType === 'boolean') {
                shape = 'boolean';
            }

            const {content, params} = convertMextBlockContentAndParams(
                blk.name || '',
                blk.args || [],
                imgDataUriByBasename
            );

            const arduinoc = (blk.codes && blk.codes.arduinoc) || {};
            return {
                id: blockId,
                shape: shape,
                content: content,
                params: params,
                includes: normalizeMextIncludes(arduinoc.include, arduinoc.lib),
                declare: convertMextCodeTemplate(arduinoc.declare),
                setup: convertMextCodeTemplate(arduinoc.setup),
                code: convertMextCodeTemplate(arduinoc.code),
                loop: convertMextCodeTemplate(arduinoc._loop)
            };
        });

        return {
            id: cleanIdent(cat.identify || cat.id, `cat_${catIdx + 1}`),
            name: String(cat.name || cat.identify || `Category ${catIdx + 1}`),
            color: cat.colors || CATEGORY_COLORS[catIdx % CATEGORY_COLORS.length],
            blocks: convertedBlocks
        };
    });

    const arduinocSources = (extJson.generator &&
        extJson.generator.arduinoc &&
        Array.isArray(extJson.generator.arduinoc.sources)) ?
        extJson.generator.arduinoc.sources :
        [];

    const libFiles = arduinocSources
        .filter(src => src && src.name && typeof src.fileData === 'string')
        .map(src => ({
            path: String(src.name).replace(/\\/g, '/')
                .replace(/^\/+/, ''),
            content: src.fileData
        }));

    const baseProject = createDefaultBuilderProject();
    const builderProject = Object.assign({}, baseProject, {
        meta: {
            name: extName,
            extensionId: extensionId,
            version: String(extJson.version || manifest.version || '1.0.0'),
            author: 'mBlock Import',
            description: extDesc,
            tag: 'other',
            learnMore: String(extJson.learnMore || manifest.learnMore || '').trim(),
            helpLink: String(extJson.homepage || manifest.homepage || '').trim(),
            buyUrl: String(extJson.buyUrl || extJson.buyLink || manifest.buyUrl || manifest.buyLink || '').trim(),
            supportDevice: mapMextTargetsToOpenBlock(extJson.targets || manifest.targets),
            iconDataUri: iconDataUri,
            iconRelPath: iconRelPath
        },
        categories: convertedCategories.length > 0 ? convertedCategories : baseProject.categories
    });

    const files = compileBuilderProject(builderProject, {hasLibrary: libFiles.length > 0});

    return {
        extensionId: extensionId,
        files: files,
        builderProject: builderProject,
        libFiles: libFiles,
        iconDataUri: iconDataUri,
        iconRelPath: iconRelPath
    };
};

module.exports = {
    convertMextZipToPayload,
    isMextArchive,
    mapMextTargetsToOpenBlock
};
