import {app, net} from 'electron';
import {spawn} from 'child_process';
import fs from 'fs-extra';
import path from 'path';
import {URL} from 'url';

const STORAGE_URLS_KEY = 'arduinoCore.additionalUrls';
const ALLOWED_ROOT_COMMANDS = new Set(['version', 'core', 'board', 'config']);
const CORE_ID_PATTERN = /^[a-zA-Z0-9._-]+:[a-zA-Z0-9._-]+(@[a-zA-Z0-9._+-]+)?$/;
const FQBN_BASE_PATTERN = /^[a-zA-Z0-9._-]+:[a-zA-Z0-9._-]+:[a-zA-Z0-9._-]+(:[a-zA-Z0-9._=,-]+)?$/;

const resolveAppRootPath = () => {
    const appPath = app && typeof app.getAppPath === 'function' ? app.getAppPath() : process.cwd();
    if (/app/i.test(appPath)) {
        return path.join(appPath, '../../');
    }
    if (/main/i.test(appPath)) {
        return path.join(appPath, '../../');
    }
    return path.join(appPath, '../');
};

/**
 * Resolve writable `userData/arduino-cores` paths and bundled `arduino-cli` binary path.
 * @param {object} [options] - optional path overrides for unit tests (`{userDataPath, toolsPath}`).
 * @returns {object} resolved paths object.
 */
const getArduinoCorePaths = (options = {}) => {
    const userDataPath = options.userDataPath ||
        (app && typeof app.getPath === 'function' ? app.getPath('userData') : process.cwd());
    const toolsPath = options.toolsPath || path.join(resolveAppRootPath(), 'tools');
    const builtinArduinoDir = path.join(toolsPath, 'Arduino');
    const cliName = process.platform === 'win32' ? 'arduino-cli.exe' : 'arduino-cli';
    const cliBin = path.join(builtinArduinoDir, cliName);

    const coresRootDir = path.join(userDataPath, 'arduino-cores');
    const dataDir = path.join(coresRootDir, 'data');
    const downloadsDir = path.join(coresRootDir, 'staging');
    const userDir = path.join(coresRootDir, 'user');
    const configFilePath = path.join(coresRootDir, 'arduino-cli.yaml');

    return {
        userDataPath,
        toolsPath,
        builtinArduinoDir,
        cliBin,
        coresRootDir,
        dataDir,
        downloadsDir,
        userDir,
        configFilePath
    };
};

/**
 * Validate and normalize an Arduino Board Manager package index URL (`http:` / `https:`).
 * @param {string} rawUrl - user-supplied URL string.
 * @returns {string} normalized URL string.
 */
const normalizeBoardManagerUrl = rawUrl => {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) {
        throw new Error('Board Manager URL cannot be empty.');
    }
    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch (err) {
        throw new Error(`Invalid Board Manager URL: ${trimmed}`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Board Manager URL must use http:// or https://.');
    }
    return parsed.toString();
};

/**
 * Validate an Arduino platform/core identifier (`packager:arch` or `packager:arch@version`).
 * @param {string} rawCoreId - core identifier.
 * @returns {string} trimmed validated core ID.
 */
const validateCoreId = rawCoreId => {
    const clean = String(rawCoreId || '').trim();
    if (!CORE_ID_PATTERN.test(clean)) {
        throw new Error(`Invalid Core ID format "${clean}". Expected "<packager>:<arch>" (e.g. PY32Duino:PY32).`);
    }
    return clean;
};

/**
 * Read saved 3rd-party Board Manager URLs from Electron Store.
 * @param {object} storage - ElectronStore instance.
 * @returns {Array.<string>} list of valid URLs.
 */
const getAdditionalBoardUrls = storage => {
    const stored = storage && typeof storage.get === 'function' ? storage.get(STORAGE_URLS_KEY) : [];
    if (!Array.isArray(stored)) {
        return [];
    }
    const seen = new Set();
    const out = [];
    stored.forEach(item => {
        try {
            const norm = normalizeBoardManagerUrl(item);
            if (!seen.has(norm)) {
                seen.add(norm);
                out.push(norm);
            }
        } catch (err) {
            // Skip malformed legacy entries.
        }
    });
    return out;
};

/**
 * Generate and write `userData/arduino-cores/arduino-cli.yaml` safely without relying on Windows Documents folder.
 * @param {object} storage - ElectronStore instance.
 * @param {object} [options] - optional path overrides.
 * @returns {Promise<object>} `{paths, additionalUrls}`.
 */
const ensureArduinoCliConfig = async (storage, options = {}) => {
    const paths = getArduinoCorePaths(options);
    const additionalUrls = getAdditionalBoardUrls(storage);

    await fs.ensureDir(paths.coresRootDir);
    await fs.ensureDir(paths.dataDir);
    await fs.ensureDir(paths.downloadsDir);
    await fs.ensureDir(paths.userDir);

    const urlLines = additionalUrls.length > 0 ?
        additionalUrls.map(u => `    - ${JSON.stringify(u)}`).join('\n') :
        '    []';

    const yamlLines = [
        'directories:',
        `  data: ${JSON.stringify(paths.dataDir)}`,
        `  downloads: ${JSON.stringify(paths.downloadsDir)}`,
        `  user: ${JSON.stringify(paths.userDir)}`,
        'board_manager:',
        additionalUrls.length > 0 ? '  additional_urls:' : '  additional_urls: []'
    ];
    if (additionalUrls.length > 0) {
        yamlLines.push(urlLines);
    }
    yamlLines.push(
        'library:',
        '  enable_unsafe_install: false',
        'updater:',
        '  enable_notification: false',
        ''
    );

    await fs.writeFile(paths.configFilePath, yamlLines.join('\n'), 'utf8');
    return {paths, additionalUrls};
};

/**
 * Execute a strictly whitelisted `arduino-cli` subcommand (`shell: false`) with streaming output.
 * @param {Array.<string>} args - argument array starting with an allowed root subcommand.
 * @param {object} [options] - `{paths, onOutput, timeoutMs}`.
 * @returns {Promise<{code: number, stdout: string, stderr: string}>} process result.
 */
const runWhitelistedArduinoCli = (args, options = {}) => {
    if (!Array.isArray(args) || args.length === 0 || !ALLOWED_ROOT_COMMANDS.has(args[0])) {
        return Promise.reject(new Error(`Disallowed arduino-cli command: ${args && args[0]}`));
    }
    const paths = options.paths || getArduinoCorePaths(options);
    if (!fs.existsSync(paths.cliBin)) {
        return Promise.reject(new Error(
            `arduino-cli binary not found at "${paths.cliBin}". Run "npm run fetch:tools" first.`
        ));
    }

    const onOutput = typeof options.onOutput === 'function' ? options.onOutput : null;
    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 180000;

    return new Promise((resolve, reject) => {
        const child = spawn(paths.cliBin, args, {
            shell: false,
            windowsHide: true,
            cwd: paths.coresRootDir
        });

        let stdout = '';
        let stderr = '';
        let settled = false;

        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                try {
                    child.kill();
                } catch (killErr) {
                    // Ignore kill race.
                }
                reject(new Error(`arduino-cli ${args[0]} timed out after ${Math.round(timeoutMs / 1000)}s.`));
            }
        }, timeoutMs);

        const emitChunk = (streamName, buf) => {
            const text = buf.toString('utf8');
            if (onOutput && text) {
                text.split(/\r?\n/).forEach(line => {
                    if (line.trim()) {
                        onOutput({stream: streamName, line});
                    }
                });
            }
            return text;
        };

        child.stdout.on('data', buf => {
            stdout += emitChunk('stdout', buf);
        });
        child.stderr.on('data', buf => {
            stderr += emitChunk('stderr', buf);
        });
        child.on('error', err => {
            clearTimeout(timer);
            if (!settled) {
                settled = true;
                reject(err);
            }
        });
        child.on('exit', code => {
            clearTimeout(timer);
            if (!settled) {
                settled = true;
                if (code === 0) {
                    resolve({code: 0, stdout, stderr});
                } else {
                    const detail = (stderr || stdout || `Exit code ${code}`).trim();
                    reject(new Error(detail));
                }
            }
        });
    });
};

const parseCliJson = raw => {
    const clean = String(raw || '').trim();
    if (!clean) {
        return null;
    }
    const objIdx = clean.indexOf('{');
    const arrIdx = clean.indexOf('[');
    const jsonStart = objIdx !== -1 && (arrIdx === -1 || objIdx < arrIdx) ? objIdx : arrIdx;
    const slice = jsonStart >= 0 ? clean.slice(jsonStart) : clean;
    return JSON.parse(slice);
};

const normalizeCoreListJson = parsed => {
    const rawList = Array.isArray(parsed) ?
        parsed :
        ((parsed && Array.isArray(parsed.platforms)) ? parsed.platforms : []);
    return rawList.map(item => ({
        id: item.id || '',
        installed: item.installed_version || item.installed || '',
        latest: item.latest_version || item.latest || '',
        name: item.name || item.id || '',
        maintainer: item.maintainer || '',
        website: item.website || '',
        boards: Array.isArray(item.boards) ? item.boards.map(b => b.name || b).filter(Boolean) : []
    })).filter(item => Boolean(item.id));
};

/**
 * List built-in package vendor folder names inside `tools/Arduino/packages`.
 * @param {string} builtinArduinoDir - bundled Arduino directory.
 * @returns {Array.<string>} packager names shipped inside app installer.
 */
const listBuiltInPackagers = builtinArduinoDir => {
    const pkgDir = path.join(builtinArduinoDir, 'packages');
    if (!fs.existsSync(pkgDir)) {
        return [];
    }
    try {
        return fs.readdirSync(pkgDir, {withFileTypes: true})
            .filter(entry => entry.isDirectory())
            .map(entry => entry.name);
    } catch (err) {
        return [];
    }
};

/**
 * Read installed 3rd-party cores, URLs, and CLI version for status dashboard.
 * @param {object} storage - ElectronStore instance.
 * @param {object} [options] - optional path overrides.
 * @returns {Promise<object>} full status object.
 */
const getArduinoCoreStatus = async (storage, options = {}) => {
    const {paths, additionalUrls} = await ensureArduinoCliConfig(storage, options);
    const cliAvailable = fs.existsSync(paths.cliBin);
    const builtInPackagers = listBuiltInPackagers(paths.builtinArduinoDir);

    if (!cliAvailable) {
        return {
            ok: true,
            cliAvailable: false,
            cliVersion: '',
            coresRootDir: paths.coresRootDir,
            configFilePath: paths.configFilePath,
            additionalUrls,
            installedCores: [],
            builtInPackagers
        };
    }

    let cliVersion = '';
    try {
        const verRes = await runWhitelistedArduinoCli(['version', '--format', 'json'], {paths, timeoutMs: 15000});
        const verJson = parseCliJson(verRes.stdout);
        cliVersion = (verJson && (verJson.VersionString || verJson.version)) || '';
    } catch (err) {
        cliVersion = '';
    }

    const listRes = await runWhitelistedArduinoCli([
        'core', 'list',
        '--config-file', paths.configFilePath,
        '--format', 'json'
    ], {paths, timeoutMs: 30000});
    const installedCores = normalizeCoreListJson(parseCliJson(listRes.stdout));

    return {
        ok: true,
        cliAvailable: true,
        cliVersion,
        coresRootDir: paths.coresRootDir,
        configFilePath: paths.configFilePath,
        additionalUrls,
        installedCores,
        builtInPackagers
    };
};

/**
 * Save a 3rd-party Board Manager JSON URL cleanly and regenerate `arduino-cli.yaml`.
 * @param {object} storage - ElectronStore instance.
 * @param {string} rawUrl - JSON index URL.
 * @param {object} [options] - optional path overrides.
 * @returns {Promise<object>} `{ok, url, additionalUrls}`.
 */
const addBoardManagerUrl = async (storage, rawUrl, options = {}) => {
    const normUrl = normalizeBoardManagerUrl(rawUrl);
    const current = getAdditionalBoardUrls(storage);
    if (!current.includes(normUrl)) {
        current.push(normUrl);
        if (storage && typeof storage.set === 'function') {
            storage.set(STORAGE_URLS_KEY, current);
        }
    }
    await ensureArduinoCliConfig(storage, options);
    return {ok: true, url: normUrl, additionalUrls: current};
};

/**
 * Remove a saved 3rd-party Board Manager JSON URL and regenerate `arduino-cli.yaml`.
 * @param {object} storage - ElectronStore instance.
 * @param {string} rawUrl - URL to remove.
 * @param {object} [options] - optional path overrides.
 * @returns {Promise<object>} `{ok, additionalUrls}`.
 */
const removeBoardManagerUrl = async (storage, rawUrl, options = {}) => {
    const target = String(rawUrl || '').trim();
    const current = getAdditionalBoardUrls(storage).filter(u => u !== target);
    if (storage && typeof storage.set === 'function') {
        storage.set(STORAGE_URLS_KEY, current);
    }
    await ensureArduinoCliConfig(storage, options);
    return {ok: true, additionalUrls: current};
};

/**
 * Run `arduino-cli core update-index` using writable `userData/arduino-cores/arduino-cli.yaml`.
 * @param {object} storage - ElectronStore instance.
 * @param {object} [options] - `{onOutput, userDataPath, toolsPath}`.
 * @returns {Promise<object>} `{ok, additionalUrls}`.
 */
const updateCoreIndex = async (storage, options = {}) => {
    const {paths, additionalUrls} = await ensureArduinoCliConfig(storage, options);
    await runWhitelistedArduinoCli([
        'core', 'update-index',
        '--config-file', paths.configFilePath
    ], {
        paths,
        onOutput: options.onOutput,
        timeoutMs: 120000
    });
    return {ok: true, additionalUrls};
};

/**
 * Search available Arduino cores across configured Board Manager URLs.
 * @param {object} storage - ElectronStore instance.
 * @param {string} [query] - search filter (e.g. `PY32`), empty lists all indexed cores.
 * @param {object} [options] - `{onOutput, autoUpdateIndex}`.
 * @returns {Promise<object>} `{ok, cores}`.
 */
const searchCores = async (storage, query = '', options = {}) => {
    const {paths} = await ensureArduinoCliConfig(storage, options);
    if (options.autoUpdateIndex) {
        await updateCoreIndex(storage, options);
    }
    const cleanQuery = String(query || '').trim();
    const args = ['core', 'search'];
    if (cleanQuery) {
        args.push(cleanQuery);
    }
    args.push('--config-file', paths.configFilePath, '--format', 'json');
    const res = await runWhitelistedArduinoCli(args, {
        paths,
        onOutput: options.onOutput,
        timeoutMs: 60000
    });
    return {
        ok: true,
        cores: normalizeCoreListJson(parseCliJson(res.stdout))
    };
};

/**
 * List FQBNs & board names for installed 3rd-party cores in `userData/arduino-cores`.
 * @param {object} storage - ElectronStore instance.
 * @param {string} [filter] - optional board/core filter.
 * @param {object} [options] - optional path overrides.
 * @returns {Promise<object>} `{ok, boards}`.
 */
const listCoreBoards = async (storage, filter = '', options = {}) => {
    const {paths} = await ensureArduinoCliConfig(storage, options);
    const args = ['board', 'listall'];
    const cleanFilter = String(filter || '').trim();
    if (cleanFilter) {
        args.push(cleanFilter);
    }
    args.push('--config-file', paths.configFilePath, '--format', 'json');
    const res = await runWhitelistedArduinoCli(args, {paths, timeoutMs: 30000});
    const parsed = parseCliJson(res.stdout);
    const rawBoards = (parsed && Array.isArray(parsed.boards)) ? parsed.boards : [];
    const boards = rawBoards.map(b => {
        const fqbnParts = b.fqbn ? b.fqbn.split(':') : [];
        const fallbackPlatform = fqbnParts.length >= 2 ? `${fqbnParts[0]}:${fqbnParts[1]}` : '';
        return {
            name: b.name || b.fqbn || '',
            fqbn: b.fqbn || '',
            platformId: (b.platform && b.platform.id) || fallbackPlatform
        };
    }).filter(b => Boolean(b.fqbn));
    return {ok: true, boards};
};

/**
 * Inspect configurable board options (`pnum`, clock, upload method, etc.) for a given FQBN
 * using `arduino-cli board details -b <fqbn> --format json`.
 * @param {object} storage - ElectronStore instance.
 * @param {string} rawFqbn - base or full FQBN (e.g. `PY32Duino:PY32:GenF030`).
 * @param {object} [options] - optional path overrides.
 * @returns {Promise<object>} `{ok, fqbn, baseFqbn, name, configOptions, defaultFullFqbn}`.
 */
const getBoardDetails = async (storage, rawFqbn, options = {}) => {
    const cleanFqbn = String(rawFqbn || '').trim();
    if (!FQBN_BASE_PATTERN.test(cleanFqbn)) {
        throw new Error(`Invalid FQBN "${cleanFqbn}".`);
    }
    const baseParts = cleanFqbn.split(':').slice(0, 3);
    const baseFqbn = baseParts.join(':');
    const {paths} = await ensureArduinoCliConfig(storage, options);
    const res = await runWhitelistedArduinoCli([
        'board', 'details',
        '-b', baseFqbn,
        '--config-file', paths.configFilePath,
        '--format', 'json'
    ], {paths, timeoutMs: 30000});

    const parsed = parseCliJson(res.stdout) || {};
    const rawOpts = Array.isArray(parsed.config_options) ? parsed.config_options : [];
    const configOptions = rawOpts.map(opt => ({
        option: opt.option || '',
        label: opt.option_label || opt.option || '',
        values: Array.isArray(opt.values) ? opt.values.map(v => ({
            value: v.value || '',
            label: v.value_label || v.value || '',
            selected: Boolean(v.selected)
        })) : []
    })).filter(opt => Boolean(opt.option));

    const defaultPairs = configOptions.map(opt => {
        const picked = opt.values.find(v => v.selected) || opt.values[0];
        return picked ? `${opt.option}=${picked.value}` : '';
    }).filter(Boolean);

    const defaultFullFqbn = defaultPairs.length > 0 ?
        `${baseFqbn}:${defaultPairs.join(',')}` :
        baseFqbn;

    return {
        ok: true,
        fqbn: parsed.fqbn || baseFqbn,
        baseFqbn,
        name: parsed.name || baseFqbn,
        configOptions,
        defaultFullFqbn
    };
};

/**
 * Install (or upgrade) a 3rd-party Arduino Core safely into writable `userData/arduino-cores`.
 * @param {object} storage - ElectronStore instance.
 * @param {string} coreId - validated `<packager>:<arch>` or `<packager>:<arch>@<version>`.
 * @param {object} [options] - `{onOutput}`.
 * @returns {Promise<object>} `{ok, coreId, installedCores, boards}`.
 */
const installCore = async (storage, coreId, options = {}) => {
    const validId = validateCoreId(coreId);
    const {paths} = await ensureArduinoCliConfig(storage, options);

    await runWhitelistedArduinoCli([
        'core', 'update-index',
        '--config-file', paths.configFilePath
    ], {
        paths,
        onOutput: options.onOutput,
        timeoutMs: 120000
    });

    await runWhitelistedArduinoCli([
        'core', 'install', validId,
        '--config-file', paths.configFilePath
    ], {
        paths,
        onOutput: options.onOutput,
        timeoutMs: 600000
    });

    const status = await getArduinoCoreStatus(storage, options);
    const boardsRes = await listCoreBoards(storage, validId.split('@')[0], options).catch(() => ({boards: []}));
    return {
        ok: true,
        coreId: validId,
        installedCores: status.installedCores,
        boards: boardsRes.boards || []
    };
};

/**
 * Uninstall a previously installed 3rd-party Arduino Core from writable `userData/arduino-cores`.
 * @param {object} storage - ElectronStore instance.
 * @param {string} coreId - validated `<packager>:<arch>`.
 * @param {object} [options] - `{onOutput}`.
 * @returns {Promise<object>} `{ok, coreId, installedCores}`.
 */
const uninstallCore = async (storage, coreId, options = {}) => {
    const validId = validateCoreId(coreId).split('@')[0];
    const {paths} = await ensureArduinoCliConfig(storage, options);

    await runWhitelistedArduinoCli([
        'core', 'uninstall', validId,
        '--config-file', paths.configFilePath
    ], {
        paths,
        onOutput: options.onOutput,
        timeoutMs: 120000
    });

    const status = await getArduinoCoreStatus(storage, options);
    return {
        ok: true,
        coreId: validId,
        installedCores: status.installedCores
    };
};

/**
 * Resolve which `arduino-cli.yaml` should handle compiling/uploading `fqbn`.
 * Keeps built-in cores (`arduino`, `esp32`, `esp8266`, `rp2040`, ...) untouched in `tools/Arduino`,
 * and routes 3rd-party packagers installed under `userData/arduino-cores` cleanly to their config.
 * @param {string} fqbn - target board FQBN (e.g. `PY32Duino:PY32:Air001`).
 * @param {string} defaultConfigFile - OpenBlockLink built-in `arduino-cli.yaml` path.
 * @param {string} builtInArduinoDir - bundled `tools/Arduino` path.
 * @param {object} [options] - optional path overrides for unit tests.
 * @returns {string} config file path to pass to `arduino-cli`.
 */
const resolveArduinoConfigForFqbn = (fqbn, defaultConfigFile, builtInArduinoDir, options = {}) => {
    const packager = String(fqbn || '').split(':')[0].trim();
    if (!packager) {
        return defaultConfigFile;
    }
    if (builtInArduinoDir && fs.existsSync(path.join(builtInArduinoDir, 'packages', packager))) {
        return defaultConfigFile;
    }
    const corePaths = getArduinoCorePaths(options);
    if (fs.existsSync(corePaths.configFilePath) &&
        fs.existsSync(path.join(corePaths.dataDir, 'packages', packager))) {
        return corePaths.configFilePath;
    }
    return defaultConfigFile;
};

const isNetworkUnavailableError = err => {
    const msg = String((err && (err.message || err.code)) || err || '').toLowerCase();
    return [
        'enotfound',
        'eai_again',
        'etimedout',
        'econnrefused',
        'econnreset',
        'enetunreach',
        'ehostunreach',
        'err_network',
        'no such host',
        'dial tcp',
        'context deadline exceeded',
        'fetch failed',
        'network',
        'offline',
        'tls',
        'timeout'
    ].some(token => msg.includes(token));
};

/**
 * Fast filesystem check determining whether the Arduino Core needed by `fqbn` is already installed
 * (either inside built-in `tools/Arduino/packages` or writable `userData/arduino-cores/data/packages`).
 * @param {object} storage - ElectronStore instance.
 * @param {string} fqbn - target FQBN string (or platform string).
 * @param {string} [explicitCoreId] - optional explicit `packager:arch` core ID.
 * @param {object} [options] - optional path overrides for unit tests.
 * @returns {object} `{required, installed, location, packager, arch, coreId}`.
 */
const checkFqbnCoreAvailability = (storage, fqbn, explicitCoreId = '', options = {}) => {
    const rawFqbn = typeof fqbn === 'object' && fqbn ?
        (fqbn[process.platform] || fqbn.win32 || fqbn.linux || fqbn.darwin || '') :
        String(fqbn || '');
    const fqbnParts = rawFqbn.trim().split(':')
        .filter(Boolean);
    const explicitParts = String(explicitCoreId || '').trim()
        .split('@')[0]
        .split(':')
        .filter(Boolean);

    const packager = explicitParts[0] || fqbnParts[0] || '';
    const arch = explicitParts[1] || fqbnParts[1] || '';
    const coreId = packager && arch ? `${packager}:${arch}` : '';

    if (!packager) {
        return {
            required: false,
            installed: true,
            location: 'none',
            packager: '',
            arch: '',
            coreId: ''
        };
    }

    const corePaths = getArduinoCorePaths(options);
    if (fs.existsSync(path.join(corePaths.builtinArduinoDir, 'packages', packager))) {
        return {
            required: true,
            installed: true,
            location: 'builtin',
            packager,
            arch,
            coreId
        };
    }
    if (fs.existsSync(path.join(corePaths.dataDir, 'packages', packager))) {
        return {
            required: true,
            installed: true,
            location: 'userData',
            packager,
            arch,
            coreId
        };
    }
    return {
        required: true,
        installed: false,
        location: 'missing',
        packager,
        arch,
        coreId
    };
};

/**
 * Automatically ensure a board's required Arduino Core is installed when missing,
 * adding `corePackageUrl` cleanly and reporting offline network failures clearly without shortcut hints.
 * @param {object} storage - ElectronStore instance.
 * @param {object} descriptor - `{fqbn, coreId, corePackageUrl, name}`.
 * @param {object} [options] - `{onOutput, userDataPath, toolsPath}`.
 * @returns {Promise<object>} installation / verification result.
 */
const ensureBoardCoreInstalled = async (storage, descriptor = {}, options = {}) => {
    const check = checkFqbnCoreAvailability(storage, descriptor.fqbn, descriptor.coreId, options);
    if (!check.required || check.installed) {
        return Object.assign({ok: true, alreadyInstalled: true}, check);
    }

    const targetCoreId = check.coreId || String(descriptor.coreId || '').trim();
    const corePackageUrl = String(descriptor.corePackageUrl || '').trim();

    if (!targetCoreId || !CORE_ID_PATTERN.test(targetCoreId)) {
        return {
            ok: false,
            missingCore: true,
            coreId: targetCoreId,
            error: 'Board nay chua co thong tin Core hop le de tu dong cai dat.'
        };
    }

    if (!corePackageUrl) {
        return {
            ok: false,
            missingCore: true,
            coreId: targetCoreId,
            error: `Bo bien dich "${targetCoreId}" chua duoc cai dat tren may.`
        };
    }

    if (net && typeof net.isOnline === 'function' && !net.isOnline()) {
        return {
            ok: false,
            networkError: true,
            coreId: targetCoreId,
            error: 'Khong co ket noi mang. Vui long kiem tra ket noi Internet va thu lai.'
        };
    }

    try {
        await addBoardManagerUrl(storage, corePackageUrl, options);
        const installRes = await installCore(storage, targetCoreId, options);
        return Object.assign({ok: true, alreadyInstalled: false}, installRes, {coreId: targetCoreId});
    } catch (err) {
        if (isNetworkUnavailableError(err)) {
            return {
                ok: false,
                networkError: true,
                coreId: targetCoreId,
                error: 'Khong the tai bo bien dich (Core). Vui long kiem tra ket noi mang Internet va thu lai.'
            };
        }
        return {
            ok: false,
            coreId: targetCoreId,
            error: err.message || `Khong the cai dat Core "${targetCoreId}".`
        };
    }
};

export {
    addBoardManagerUrl,
    checkFqbnCoreAvailability,
    ensureArduinoCliConfig,
    ensureBoardCoreInstalled,
    getAdditionalBoardUrls,
    getArduinoCorePaths,
    getArduinoCoreStatus,
    getBoardDetails,
    installCore,
    isNetworkUnavailableError,
    listBuiltInPackagers,
    listCoreBoards,
    normalizeBoardManagerUrl,
    removeBoardManagerUrl,
    resolveArduinoConfigForFqbn,
    runWhitelistedArduinoCli,
    searchCores,
    uninstallCore,
    updateCoreIndex,
    validateCoreId
};
