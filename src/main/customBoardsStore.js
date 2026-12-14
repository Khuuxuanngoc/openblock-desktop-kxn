import {app, nativeImage} from 'electron';
import fs from 'fs-extra';
import JSZip from 'jszip';
import path from 'path';

import log from '../common/log';
import {
    normalizeCustomBoardConfig,
    toSerializableBoardConfig
} from '../common/customBoards';

const RESERVED_BUILTIN_CUSTOM_IDS = new Set([
    'makerEduUnoPlus_arduinoUno',
    'makerEduEsp32S3Plus_arduinoEsp32S3'
]);

const MIME_BY_EXT = {
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp'
};

const EXT_BY_MIME = {
    'image/svg+xml': '.svg',
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp'
};

const MAX_ICON_BYTES = 2 * 1024 * 1024;

/**
 * Parse a `data:image/...;base64,...` URI into MIME type, file extension, and raw Buffer.
 * @param {string} dataUri - base64 image data URI.
 * @returns {?{mime: string, ext: string, buffer: Buffer}} decoded image info or null.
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
    const ext = EXT_BY_MIME[mime];
    if (!ext) {
        return null;
    }
    return {
        mime,
        ext,
        buffer: Buffer.from(match[2], 'base64')
    };
};

/**
 * Get the user custom boards configuration directory and ensure it exists.
 * @returns {string} absolute path to custom-boards directory.
 */
const getCustomBoardsDir = () => {
    const dir = path.join(app.getPath('userData'), 'custom-boards');
    fs.ensureDirSync(dir);
    return dir;
};

/**
 * Convert an image file on disk to a base64 data URI.
 * @param {string} filePath - path to image file.
 * @returns {?string} data URI or null if unsupported/missing.
 */
const imageFileToDataUri = filePath => {
    if (!filePath || !fs.existsSync(filePath)) {
        return null;
    }
    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME_BY_EXT[ext];
    if (!mime) {
        return null;
    }
    const stat = fs.statSync(filePath);
    if (stat.size > MAX_ICON_BYTES) {
        throw new Error('Board icon file is too large (max 2 MB).');
    }
    const buffer = fs.readFileSync(filePath);
    return `data:${mime};base64,${buffer.toString('base64')}`;
};

/**
 * Scale an SVG data URI proportionally to fit within maxWidth x maxHeight while preserving viewBox.
 * @param {string} dataUri - base64 SVG data URI.
 * @param {number} maxWidth - maximum allowed width in pixels.
 * @param {number} maxHeight - maximum allowed height in pixels.
 * @returns {string} scaled SVG data URI.
 */
const resizeSvgDataUri = (dataUri, maxWidth, maxHeight) => {
    const parsed = parseImageDataUri(dataUri);
    if (!parsed || parsed.mime !== 'image/svg+xml') {
        return dataUri;
    }
    const rawSvg = parsed.buffer.toString('utf8');
    const svgTagMatch = /<svg\b([^>]*)>/i.exec(rawSvg);
    if (!svgTagMatch) {
        return dataUri;
    }
    const attrs = svgTagMatch[1];
    const vbMatch = /\bviewBox\s*=\s*["']([^"']+)["']/i.exec(attrs);
    const wMatch = /\bwidth\s*=\s*["']\s*([0-9.]+)(?:px)?\s*["']/i.exec(attrs);
    const hMatch = /\bheight\s*=\s*["']\s*([0-9.]+)(?:px)?\s*["']/i.exec(attrs);

    let srcW = wMatch ? parseFloat(wMatch[1]) : 0;
    let srcH = hMatch ? parseFloat(hMatch[1]) : 0;
    if (vbMatch) {
        const vbParts = vbMatch[1].trim().split(/[\s,]+/)
            .map(Number);
        if (vbParts.length === 4 && vbParts[2] > 0 && vbParts[3] > 0) {
            if (!srcW) srcW = vbParts[2];
            if (!srcH) srcH = vbParts[3];
        }
    }
    if (!srcW || !srcH) {
        srcW = maxWidth;
        srcH = maxHeight;
    }

    const scale = Math.min(maxWidth / srcW, maxHeight / srcH);
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    let nextAttrs = attrs
        .replace(/\bwidth\s*=\s*["'][^"']*["']/ig, '')
        .replace(/\bheight\s*=\s*["'][^"']*["']/ig, '')
        .trim();
    if (!vbMatch) {
        nextAttrs = `${nextAttrs} viewBox="0 0 ${srcW} ${srcH}"`;
    }
    nextAttrs = `${nextAttrs} width="${targetW}" height="${targetH}"`.trim();
    const updatedSvg = rawSvg.replace(svgTagMatch[0], `<svg ${nextAttrs}>`);
    return `data:image/svg+xml;base64,${Buffer.from(updatedSvg, 'utf8').toString('base64')}`;
};

/**
 * Proportionally downscale an image data URI (`png`/`jpg`/`webp`/`svg`) to fit inside `maxWidth` x `maxHeight`.
 * Never upscales smaller raster images and always preserves aspect ratio.
 * @param {string} dataUri - base64 image data URI.
 * @param {object} [options] - `{maxWidth?: number, maxHeight?: number}`.
 * @returns {string} resized image data URI (or original if already smaller / unsupported).
 */
const resizeImageDataUri = (dataUri, options = {}) => {
    const maxWidth = Number(options.maxWidth) || 0;
    const maxHeight = Number(options.maxHeight) || 0;
    if (!dataUri || maxWidth <= 0 || maxHeight <= 0) {
        return dataUri;
    }

    const parsed = parseImageDataUri(dataUri);
    if (!parsed) {
        return dataUri;
    }
    if (parsed.mime === 'image/svg+xml') {
        return resizeSvgDataUri(dataUri, maxWidth, maxHeight);
    }
    if (!nativeImage || typeof nativeImage.createFromBuffer !== 'function') {
        return dataUri;
    }

    const img = nativeImage.createFromBuffer(parsed.buffer);
    if (!img || img.isEmpty()) {
        return dataUri;
    }
    const {width, height} = img.getSize();
    if (!width || !height || (width <= maxWidth && height <= maxHeight)) {
        return dataUri;
    }

    const scale = Math.min(maxWidth / width, maxHeight / height);
    const resized = img.resize({
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
        quality: 'best'
    });
    return `data:image/png;base64,${resized.toPNG().toString('base64')}`;
};

/**
 * Resolve an image path (relative, absolute, URL, or data URI) relative to a base directory.
 * @param {string} rawRef - image path or URI.
 * @param {string} baseDir - directory containing the config file.
 * @returns {?string} resolved data URI / URL or null.
 */
const resolveRelativeImageRef = (rawRef, baseDir) => {
    if (typeof rawRef !== 'string' || !rawRef.trim()) {
        return null;
    }
    const cleanRef = rawRef.trim();
    if (cleanRef.startsWith('data:') || cleanRef.startsWith('http://') || cleanRef.startsWith('https://')) {
        return cleanRef;
    }
    const resolvedPath = path.isAbsolute(cleanRef) ? cleanRef : path.resolve(baseDir, cleanRef);
    return imageFileToDataUri(resolvedPath);
};

/**
 * Resolve relative icon paths inside a board config relative to a base directory.
 * @param {object} rawConfig - raw config object.
 * @param {string} baseDir - directory containing the config file.
 * @returns {?string} resolved data URI or null.
 */
const resolveRelativeIcon = (rawConfig, baseDir) => {
    if (!rawConfig) {
        return null;
    }
    return resolveRelativeImageRef(rawConfig.icon || rawConfig.iconURL || '', baseDir);
};

/**
 * List all user-added custom boards from disk.
 * @returns {{boards: Array.<object>, configDir: string}} list of normalized boards and config directory.
 */
const listCustomBoards = () => {
    const configDir = getCustomBoardsDir();
    const files = fs.readdirSync(configDir)
        .filter(name => name.toLowerCase().endsWith('.json'))
        .sort();

    const boards = [];
    const seenIds = new Set();

    files.forEach(fileName => {
        const filePath = path.join(configDir, fileName);
        try {
            const rawConfig = fs.readJsonSync(filePath);
            const iconDataURL = resolveRelativeIcon(rawConfig, configDir);
            const normalized = normalizeCustomBoardConfig(rawConfig, {
                isBuiltIn: false,
                iconDataURL: iconDataURL
            });
            normalized.configFile = filePath;
            if (!RESERVED_BUILTIN_CUSTOM_IDS.has(normalized.deviceId) && !seenIds.has(normalized.deviceId)) {
                seenIds.add(normalized.deviceId);
                boards.push(normalized);
            }
        } catch (err) {
            log.warn(`Failed to load custom board config ${filePath}: ${err.message}`);
        }
    });

    return {boards, configDir};
};

/**
 * Save a custom board config to `<userData>/custom-boards/<deviceId>.json`.
 * @param {object} rawConfig - raw board config.
 * @param {string} [sourceDir] - optional base directory for resolving relative icon paths.
 * @returns {{ok: boolean, board: object, boards: Array.<object>, configDir: string}} save result.
 */
const saveCustomBoard = (rawConfig, sourceDir = null) => {
    const configDir = getCustomBoardsDir();
    const resolvedInput = Object.assign({}, rawConfig);
    if (sourceDir) {
        ['connectionIconURL', 'connectionSmallIconURL'].forEach(field => {
            if (typeof resolvedInput[field] === 'string' && resolvedInput[field].trim()) {
                const resolved = resolveRelativeImageRef(resolvedInput[field], sourceDir);
                if (resolved) {
                    resolvedInput[field] = resolved;
                }
            }
        });
    }
    const iconDataURL = sourceDir ? resolveRelativeIcon(resolvedInput, sourceDir) : null;
    const normalized = normalizeCustomBoardConfig(resolvedInput, {
        isBuiltIn: false,
        iconDataURL: iconDataURL
    });

    if (RESERVED_BUILTIN_CUSTOM_IDS.has(normalized.deviceId)) {
        throw new Error(`Board ID "${normalized.id}" conflicts with a built-in MakerEdu board.`);
    }

    const serializable = toSerializableBoardConfig(normalized);
    const targetFile = path.join(configDir, `${normalized.deviceId}.json`);
    fs.writeJsonSync(targetFile, serializable, {spaces: 2});

    const {boards} = listCustomBoards();
    const savedBoard = boards.find(item => item.deviceId === normalized.deviceId) || normalized;

    return {
        ok: true,
        board: savedBoard,
        boards: boards,
        configDir: configDir
    };
};

/**
 * Delete a user-added custom board config by deviceId.
 * @param {string} deviceId - full deviceId (e.g. myBoard_arduinoUno).
 * @returns {{ok: boolean, boards: Array.<object>, configDir: string}} delete result.
 */
const deleteCustomBoard = deviceId => {
    const configDir = getCustomBoardsDir();
    const files = fs.readdirSync(configDir).filter(name => name.toLowerCase().endsWith('.json'));

    files.forEach(fileName => {
        const filePath = path.join(configDir, fileName);
        if (fileName === `${deviceId}.json`) {
            fs.removeSync(filePath);
            return;
        }
        try {
            const raw = fs.readJsonSync(filePath);
            const normalized = normalizeCustomBoardConfig(raw);
            if (normalized.deviceId === deviceId) {
                fs.removeSync(filePath);
            }
        } catch (err) {
            // Ignore malformed files when deleting by ID
        }
    });

    const {boards} = listCustomBoards();
    return {
        ok: true,
        boards: boards,
        configDir: configDir
    };
};

/**
 * Import one or more board configs from a JSON file on disk.
 * @param {string} filePath - path to JSON config file.
 * @returns {{ok: boolean, imported: Array.<object>, boards: Array.<object>, configDir: string}} import result.
 */
const importCustomBoardFromFile = filePath => {
    const parsed = fs.readJsonSync(filePath);
    const sourceDir = path.dirname(filePath);
    let entries;
    if (Array.isArray(parsed)) {
        entries = parsed;
    } else if (parsed && Array.isArray(parsed.boards)) {
        entries = parsed.boards;
    } else {
        entries = [parsed];
    }

    if (entries.length === 0) {
        throw new Error('The selected config file does not contain any board definitions.');
    }

    const imported = [];
    entries.forEach(entry => {
        const res = saveCustomBoard(entry, sourceDir);
        imported.push(res.board);
    });

    const {boards, configDir} = listCustomBoards();
    return {
        ok: true,
        imported: imported,
        boards: boards,
        configDir: configDir
    };
};

/**
 * Import board configs from a `.json` file or a `.zip` package containing `.json` + icon assets.
 * @param {string} filePath - path to `.zip` or `.json` file.
 * @returns {Promise<{ok: boolean, imported: Array.<object>, boards: Array.<object>, configDir: string}>}
 * import result.
 */
const importCustomBoardPackage = async filePath => {
    if (!String(filePath || '').toLowerCase()
        .endsWith('.zip')) {
        return importCustomBoardFromFile(filePath);
    }

    const zipBuffer = fs.readFileSync(filePath);
    const zip = await JSZip.loadAsync(zipBuffer);
    const jsonEntries = Object.values(zip.files).filter(entry =>
        !entry.dir && entry.name.toLowerCase().endsWith('.json') &&
        !entry.name.replace(/\\/g, '/').startsWith('__MACOSX/')
    );
    if (jsonEntries.length === 0) {
        throw new Error('The selected .zip archive does not contain any board .json config file.');
    }

    const stagingDir = path.join(
        app.getPath('temp'),
        `openblock-board-import-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2, 8)}`
    );
    const normalizedRoot = path.resolve(stagingDir);

    try {
        fs.ensureDirSync(normalizedRoot);
        for (const entry of Object.values(zip.files)) {
            if (entry.dir) {
                continue;
            }
            const norm = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
            if (norm.startsWith('__MACOSX/')) {
                continue;
            }
            const dest = path.resolve(normalizedRoot, norm);
            if (dest !== normalizedRoot && !dest.startsWith(`${normalizedRoot}${path.sep}`)) {
                throw new Error(`Unsafe path in board zip archive: ${entry.name}`);
            }
            fs.ensureDirSync(path.dirname(dest));
            fs.writeFileSync(dest, await entry.async('nodebuffer'));
        }

        const imported = [];
        let latestRes = null;
        for (const jsonEntry of jsonEntries) {
            const norm = jsonEntry.name.replace(/\\/g, '/').replace(/^\/+/, '');
            latestRes = importCustomBoardFromFile(path.join(normalizedRoot, norm));
            imported.push(...latestRes.imported);
        }
        return {
            ok: true,
            imported,
            boards: latestRes ? latestRes.boards : listCustomBoards().boards,
            configDir: latestRes ? latestRes.configDir : getCustomBoardsDir()
        };
    } finally {
        fs.removeSync(stagingDir);
    }
};

/**
 * Export a custom board config as a self-contained `.zip` (JSON + extracted icon assets) or standalone `.json`.
 * @param {object} rawConfig - board config payload from form or saved board.
 * @param {string} targetPath - destination file path (`.zip` or `.json`).
 * @returns {Promise<{filePath: string, format: string, files: Array.<string>}>} export metadata.
 */
const exportCustomBoardToPackage = async (rawConfig, targetPath) => {
    const normalized = normalizeCustomBoardConfig(rawConfig);
    const outConfig = toSerializableBoardConfig(normalized);
    const isZip = String(targetPath || '').toLowerCase()
        .endsWith('.zip');

    if (!isZip) {
        fs.writeJsonSync(targetPath, outConfig, {spaces: 2});
        return {
            filePath: targetPath,
            format: 'json',
            files: [path.basename(targetPath)]
        };
    }

    const zip = new JSZip();
    const exportedFiles = [];
    const seenDataUris = new Map();
    const imageFields = [
        {field: 'icon', suffix: ''},
        {field: 'connectionIconURL', suffix: '_conn'},
        {field: 'connectionSmallIconURL', suffix: '_small'}
    ];

    imageFields.forEach(({field, suffix}) => {
        const val = outConfig[field];
        if (typeof val !== 'string' || !val.startsWith('data:')) {
            return;
        }
        if (seenDataUris.has(val)) {
            outConfig[field] = seenDataUris.get(val);
            return;
        }
        const parsed = parseImageDataUri(val);
        if (!parsed) {
            return;
        }
        const relPath = `icons/${normalized.deviceId}${suffix}${parsed.ext}`;
        zip.file(relPath, parsed.buffer);
        exportedFiles.push(relPath);
        seenDataUris.set(val, relPath);
        outConfig[field] = relPath;
    });

    const jsonFileName = `${normalized.deviceId}.json`;
    zip.file(jsonFileName, JSON.stringify(outConfig, null, 2));
    exportedFiles.push(jsonFileName);

    const boardsSampleEntry = {
        id: outConfig.id,
        name: outConfig.name,
        baseBoard: outConfig.baseBoard,
        version: outConfig.version || '1.0.0',
        manufactor: outConfig.manufactor || 'MakerEdu',
        description: outConfig.description || '',
        iconURL: outConfig.icon || '',
        connectionIconURL: outConfig.connectionIconURL || outConfig.icon || '',
        connectionSmallIconURL: outConfig.connectionSmallIconURL || outConfig.icon || '',
        downloadUrl: `boards/${path.basename(targetPath)}`,
        defaultInstalled: true
    };
    if (outConfig.learnMore) {
        boardsSampleEntry.learnMore = outConfig.learnMore;
    }
    if (outConfig.helpLink) {
        boardsSampleEntry.helpLink = outConfig.helpLink;
    }
    if (outConfig.buyUrl) {
        boardsSampleEntry.buyUrl = outConfig.buyUrl;
    }
    zip.file(
        'boards-json-entry.txt',
        `// Paste inside "boards": [...] of myBlockBoard/boards.json\n${JSON.stringify(boardsSampleEntry, null, 2)}\n`
    );

    const zipBuffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: {level: 6}
    });
    fs.writeFileSync(targetPath, zipBuffer);

    return {
        filePath: targetPath,
        format: 'zip',
        files: exportedFiles
    };
};

export {
    deleteCustomBoard,
    exportCustomBoardToPackage,
    getCustomBoardsDir,
    imageFileToDataUri,
    importCustomBoardFromFile,
    importCustomBoardPackage,
    listCustomBoards,
    parseImageDataUri,
    resizeImageDataUri,
    saveCustomBoard
};
