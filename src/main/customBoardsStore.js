import {app} from 'electron';
import fs from 'fs-extra';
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

const MAX_ICON_BYTES = 2 * 1024 * 1024;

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
 * Resolve relative icon paths inside a board config relative to a base directory.
 * @param {object} rawConfig - raw config object.
 * @param {string} baseDir - directory containing the config file.
 * @returns {?string} resolved data URI or null.
 */
const resolveRelativeIcon = (rawConfig, baseDir) => {
    if (!rawConfig || typeof rawConfig.icon !== 'string' || !rawConfig.icon.trim()) {
        return null;
    }
    const iconRef = rawConfig.icon.trim();
    if (iconRef.startsWith('data:') || iconRef.startsWith('http://') || iconRef.startsWith('https://')) {
        return iconRef;
    }
    const resolvedPath = path.isAbsolute(iconRef) ? iconRef : path.resolve(baseDir, iconRef);
    return imageFileToDataUri(resolvedPath);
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
    const iconDataURL = sourceDir ? resolveRelativeIcon(rawConfig, sourceDir) : null;
    const normalized = normalizeCustomBoardConfig(rawConfig, {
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

export {
    deleteCustomBoard,
    getCustomBoardsDir,
    imageFileToDataUri,
    importCustomBoardFromFile,
    listCustomBoards,
    saveCustomBoard
};
