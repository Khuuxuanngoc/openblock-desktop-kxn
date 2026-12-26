import {app} from 'electron';
import fs from 'fs-extra';
import JSZip from 'jszip';
import path from 'path';
import {URL} from 'url';

import defaultBoardsSnapshot from './defaultBoardsSnapshot.json';
import {isOfficialRegistryUrl} from '../common/developerAttribution';
import {normalizeCustomBoardConfig} from '../common/customBoards';
import {
    importCustomBoardFromFile,
    listCustomBoards,
    saveCustomBoard
} from './customBoardsStore';
import {
    DEFAULT_BOARDS_NAME,
    DEFAULT_BOARDS_REPO,
    STORE_SCHEMA_VERSION,
    buildUpdatedCatalogCache,
    cacheImageFields,
    compareVersions,
    normalizeGitHubFileUrl,
    parseGitHubRepoUrl,
    readCachedCatalog,
    requestFreshBuffer,
    resolveGitHubCandidateBranches,
    resolveStoredRegistries,
    resolveUrlRelative
} from './githubRegistryClient';

const DEFAULT_BOARDS_URL =
    `https://raw.githubusercontent.com/${DEFAULT_BOARDS_REPO}/main/boards.json`;

const STORE_KEY = 'onlineBoards';
const BOARD_IMAGE_FIELDS = ['iconURL', 'connectionIconURL', 'connectionSmallIconURL'];

/**
 * Resolve `iconURL`, `connectionIconURL`, and `connectionSmallIconURL` fields relative to a registry base URL.
 * @param {object} source - source board/override object.
 * @param {string} baseUrl - base registry URL.
 * @param {object} [target] - object to mutate (defaults to a shallow copy of source).
 * @returns {object} object with resolved image URLs where present.
 */
const resolveBoardImageFields = (source, baseUrl, target = null) => {
    const dest = target || Object.assign({}, source);
    const rawIcon = source.iconURL || source.iconUrl || source.icon;
    if (typeof rawIcon === 'string' && rawIcon.trim()) {
        dest.iconURL = resolveUrlRelative(rawIcon, baseUrl);
    }
    const rawConn = source.connectionIconURL || source.connectionIconUrl;
    if (typeof rawConn === 'string' && rawConn.trim()) {
        dest.connectionIconURL = resolveUrlRelative(rawConn, baseUrl);
    }
    const rawConnSmall = source.connectionSmallIconURL || source.connectionSmallIconUrl;
    if (typeof rawConnSmall === 'string' && rawConnSmall.trim()) {
        dest.connectionSmallIconURL = resolveUrlRelative(rawConnSmall, baseUrl);
    }
    return dest;
};

const DEFAULT_BOARD_POLICY = {
    settings: {
        hideDefaultBoards: false,
        visibleDefaultBoards: [],
        allowUserCustomBoards: false,
        allowedUserBaseBoards: null
    },
    overrides: {}
};

/**
 * Return the bundled `myBlockBoard` snapshot shipped inside the installer when available.
 * @returns {?object} bundled board snapshot or null when empty.
 */
const getBundledBoardsSnapshot = () => {
    if (!defaultBoardsSnapshot || typeof defaultBoardsSnapshot !== 'object') {
        return null;
    }
    const hasPolicy = Boolean(defaultBoardsSnapshot.policy && defaultBoardsSnapshot.policy.settings);
    const hasItems = Array.isArray(defaultBoardsSnapshot.catalogItems) &&
        defaultBoardsSnapshot.catalogItems.length > 0;
    const hasDefaults = Array.isArray(defaultBoardsSnapshot.defaultInstalledConfigs) &&
        defaultBoardsSnapshot.defaultInstalledConfigs.length > 0;
    if (!hasPolicy && !hasItems && !hasDefaults) {
        return null;
    }
    return defaultBoardsSnapshot;
};

/**
 * Return the fallback board policy for fresh offline installs (using the bundled snapshot when present).
 * @returns {{settings: object, overrides: object}} fallback policy.
 */
const getDefaultBoardPolicyFallback = () => {
    const bundled = getBundledBoardsSnapshot();
    const policy = (bundled && bundled.policy && typeof bundled.policy === 'object') ? bundled.policy : {};
    return {
        settings: Object.assign({}, DEFAULT_BOARD_POLICY.settings, policy.settings || {}),
        overrides: Object.assign({}, DEFAULT_BOARD_POLICY.overrides, policy.overrides || {})
    };
};

const SAMPLE_BOARDS_JSON = JSON.stringify({
    name: 'MKEBlock Boards Registry',
    settings: {
        hideDefaultBoards: true,
        visibleDefaultBoards: [],
        allowUserCustomBoards: true,
        allowedUserBaseBoards: [
            'arduinoUno',
            'arduinoUnoR4Minima',
            'arduinoUnoR4Wifi',
            'arduinoEsp8266NodeMCU',
            'arduinoEsp32S3',
            'arduinoRaspberryPiPico',
            'arduinoRaspberryPiPicoW',
            'microbit',
            'microbitV2'
        ]
    },
    overrides: {
        makerEduUnoPlus_arduinoUno: {
            name: 'MakerEdu Uno Plus',
            description: 'MakerEdu Uno Plus board based on Arduino Uno (ATmega328P).',
            defaultBaudRate: '9600',
            deviceExtensions: ['mkl_vn']
        }
    },
    boards: [
        {
            id: 'mkeEsp8266',
            name: 'MKE ESP8266 WiFi',
            baseBoard: 'arduinoEsp8266NodeMCU',
            version: '1.0.0',
            manufactor: 'MakerEdu',
            description: 'MKE ESP8266 WiFi development board',
            defaultBaudRate: '76800',
            programMode: ['upload'],
            iconURL: 'boards/icons/mke_esp8266.png',
            downloadUrl: 'boards/mke_esp8266.json',
            versions: [
                {
                    version: '1.0.0',
                    downloadUrl: 'boards/mke_esp8266.json',
                    notes: 'Initial release'
                }
            ]
        }
    ]
}, null, 2);

/**
 * Resolve a raw download target (GitHub repo or relative/full URL) against a registry base URL.
 * @param {string} downloadRaw - raw URL or relative path.
 * @param {string} baseUrl - registry base URL.
 * @returns {string} resolved URL or empty string.
 */
const resolveDownloadTarget = (downloadRaw, baseUrl) => {
    const raw = String(downloadRaw || '').trim();
    if (!raw) {
        return '';
    }
    const parsedRepo = parseGitHubRepoUrl(raw);
    if (parsedRepo) {
        return parsedRepo.repoUrl;
    }
    return resolveUrlRelative(raw, baseUrl) || '';
};

/**
 * Normalize board policy (`settings` + `overrides`) from raw `boards.json` contents.
 * @param {object} parsed - parsed `boards.json` object.
 * @param {string} [baseUrl] - registry base URL for resolving relative override icon URLs.
 * @returns {{settings: object, overrides: object}} normalized board policy.
 */
const normalizeBoardPolicy = (parsed, baseUrl = DEFAULT_BOARDS_URL) => {
    const rawSettings = (parsed && !Array.isArray(parsed) && parsed.settings &&
        typeof parsed.settings === 'object') ?
        parsed.settings :
        {};

    const visibleDefaultBoards = Array.isArray(rawSettings.visibleDefaultBoards) ?
        rawSettings.visibleDefaultBoards.map(id => String(id).trim()).filter(Boolean) :
        [];

    const allowedUserBaseBoards = Array.isArray(rawSettings.allowedUserBaseBoards) &&
        rawSettings.allowedUserBaseBoards.length > 0 ?
        rawSettings.allowedUserBaseBoards.map(id => String(id).trim()).filter(Boolean) :
        null;

    const rawOverrides = (parsed && !Array.isArray(parsed) && parsed.overrides &&
        typeof parsed.overrides === 'object' && !Array.isArray(parsed.overrides)) ?
        parsed.overrides :
        {};

    const isOfficialSource = String(baseUrl || '').trim() === DEFAULT_BOARDS_URL;
    const overrides = {};
    Object.keys(rawOverrides).forEach(deviceId => {
        const val = rawOverrides[deviceId];
        if (!val || typeof val !== 'object' || Array.isArray(val)) {
            return;
        }
        const cleaned = resolveBoardImageFields(val, baseUrl, Object.assign({}, val));
        if (isOfficialSource) {
            if (typeof cleaned.buyLink === 'string' && !cleaned.buyUrl) {
                cleaned.buyUrl = cleaned.buyLink.trim();
            }
        } else {
            delete cleaned.buyUrl;
            delete cleaned.buyLink;
        }
        overrides[deviceId] = cleaned;
    });

    return {
        settings: {
            hideDefaultBoards: Boolean(rawSettings.hideDefaultBoards),
            visibleDefaultBoards,
            allowUserCustomBoards: rawSettings.allowUserCustomBoards !== false,
            allowedUserBaseBoards
        },
        overrides
    };
};

/**
 * Get saved online board registries and cached board policy from ElectronStore.
 * @param {object} storage - ElectronStore instance.
 * @returns {object} `{registries, activeRegistryUrl, policy, autoInstalledIds}`.
 */
const getOnlineBoardConfig = storage => {
    const saved = storage ? storage.get(STORE_KEY) : null;
    const {registries, activeRegistryUrl, migrated} = resolveStoredRegistries(
        saved,
        DEFAULT_BOARDS_URL,
        DEFAULT_BOARDS_NAME
    );

    if (migrated && storage) {
        storage.set(STORE_KEY, Object.assign({}, saved, {
            schemaVersion: STORE_SCHEMA_VERSION,
            registries,
            activeRegistryUrl
        }));
    }

    const fallbackPolicy = getDefaultBoardPolicyFallback();
    const cachedPolicy = (saved && saved.cachedPolicy && typeof saved.cachedPolicy === 'object') ?
        saved.cachedPolicy :
        fallbackPolicy;

    return {
        registries,
        activeRegistryUrl,
        policy: {
            settings: Object.assign({}, fallbackPolicy.settings, cachedPolicy.settings || {}),
            overrides: Object.assign({}, cachedPolicy.overrides || {})
        },
        autoInstalledIds: Array.isArray(saved && saved.autoInstalledIds) ? saved.autoInstalledIds.slice() : []
    };
};

/**
 * Persist online board registry config and cached policy to ElectronStore.
 * @param {object} storage - ElectronStore instance.
 * @param {object} patch - partial state fields to persist.
 * @returns {object} updated config.
 */
const saveOnlineBoardConfig = (storage, patch) => {
    const currentRaw = storage ? storage.get(STORE_KEY) : null;
    const current = getOnlineBoardConfig(storage);
    const merged = {
        schemaVersion: STORE_SCHEMA_VERSION,
        registries: patch.registries || current.registries,
        activeRegistryUrl: patch.activeRegistryUrl || current.activeRegistryUrl,
        cachedPolicy: patch.policy || current.policy,
        autoInstalledIds: patch.autoInstalledIds || current.autoInstalledIds,
        cachedCatalogs: patch.cachedCatalogs || (currentRaw && currentRaw.cachedCatalogs) || {}
    };
    if (storage) {
        storage.set(STORE_KEY, merged);
    }
    return getOnlineBoardConfig(storage);
};

/**
 * Add or activate a board registry URL in ElectronStore.
 * @param {object} storage - ElectronStore instance.
 * @param {string} registryUrl - `boards.json` URL.
 * @param {string} [displayName] - optional human label.
 * @param {object} [policy] - optional synced policy to cache.
 * @returns {object} updated config.
 */
const addOrActivateBoardRegistry = (storage, registryUrl, displayName, policy = null) => {
    const current = getOnlineBoardConfig(storage);
    const cleanUrl = String(registryUrl || '').trim();
    if (!cleanUrl) {
        return current;
    }

    const existing = current.registries.find(item => item.url === cleanUrl);
    if (existing) {
        if (displayName && !existing.isDefault) {
            existing.name = displayName;
        }
    } else {
        current.registries.push({
            name: displayName || cleanUrl,
            url: cleanUrl,
            isDefault: cleanUrl === DEFAULT_BOARDS_URL
        });
    }

    return saveOnlineBoardConfig(storage, {
        registries: current.registries,
        activeRegistryUrl: cleanUrl,
        policy: policy || current.policy
    });
};

/**
 * Remove a user-added board registry URL (default registry cannot be removed).
 * @param {object} storage - ElectronStore instance.
 * @param {string} registryUrl - URL to remove.
 * @returns {object} updated config.
 */
const removeBoardRegistryUrl = (storage, registryUrl) => {
    const current = getOnlineBoardConfig(storage);
    const filtered = current.registries.filter(item => item.isDefault || item.url !== registryUrl);
    const nextActive = filtered.some(item => item.url === current.activeRegistryUrl) ?
        current.activeRegistryUrl :
        DEFAULT_BOARDS_URL;

    return saveOnlineBoardConfig(storage, {
        registries: filtered,
        activeRegistryUrl: nextActive
    });
};

/**
 * Fetch and parse raw `boards.json` from a URL or GitHub repo.
 * @param {string} rawUrl - `boards.json` URL or GitHub repo URL.
 * @param {number} [timeoutMs] - optional timeout in milliseconds.
 * @returns {Promise<object>} parsed document `{ok, registryUrl, registryName, boards, policy, ...}`.
 */
const fetchRawBoardsDocument = async (rawUrl, timeoutMs = 15000) => {
    const cleanUrl = normalizeGitHubFileUrl(rawUrl);
    const repoInfo = parseGitHubRepoUrl(cleanUrl);

    if (repoInfo) {
        const branches = repoInfo.branch ?
            [repoInfo.branch] :
            await resolveGitHubCandidateBranches(repoInfo.owner, repoInfo.repo);

        let sawHttpResponse = false;
        let lastNetworkError = null;
        for (const branch of branches) {
            const candidateUrl =
                `https://raw.githubusercontent.com/${repoInfo.owner}/${repoInfo.repo}/${branch}/boards.json`;
            try {
                const res = await requestFreshBuffer(candidateUrl, {preferGitHubApi: true, timeoutMs});
                sawHttpResponse = true;
                if (res.statusCode === 200) {
                    const parsed = JSON.parse(res.buffer.toString('utf8'));
                    const rawList = Array.isArray(parsed) ?
                        parsed :
                        (parsed && Array.isArray(parsed.boards) ? parsed.boards : []);
                    const policy = normalizeBoardPolicy(parsed, res.finalUrl);
                    return {
                        ok: true,
                        registryUrl: res.finalUrl,
                        registryName: (parsed && !Array.isArray(parsed) && parsed.name) ?
                            String(parsed.name) :
                            `${repoInfo.owner}/${repoInfo.repo}`,
                        boards: rawList,
                        policy
                    };
                }
            } catch (err) {
                lastNetworkError = err;
            }
        }

        if (!sawHttpResponse && lastNetworkError) {
            throw lastNetworkError;
        }

        return {
            ok: false,
            notInitialized: true,
            repoUrl: repoInfo.repoUrl,
            registryUrl: `https://raw.githubusercontent.com/${repoInfo.owner}/${repoInfo.repo}/${branches[0]}/boards.json`,
            registryName: `${repoInfo.owner}/${repoInfo.repo}`,
            boards: [],
            error: `Repository "${repoInfo.owner}/${repoInfo.repo}" does not have a boards.json file yet.`
        };
    }

    const res = await requestFreshBuffer(cleanUrl, {preferGitHubApi: true, timeoutMs});
    if (res.statusCode !== 200) {
        const rawPattern =
            /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/boards\.json$/i;
        const rawMatch = rawPattern.exec(cleanUrl);
        if (res.statusCode === 404 && rawMatch) {
            const owner = rawMatch[1];
            const repo = rawMatch[2];
            const fallbackResult = await fetchRawBoardsDocument(`${owner}/${repo}`, timeoutMs);
            if (fallbackResult.ok) {
                return fallbackResult;
            }
            return {
                ok: false,
                notInitialized: true,
                repoUrl: `https://github.com/${owner}/${repo}`,
                registryUrl: cleanUrl,
                registryName: `${owner}/${repo}`,
                boards: [],
                error: `HTTP 404: boards.json was not found in "${owner}/${repo}".`
            };
        }
        throw new Error(`Failed to fetch boards registry (HTTP ${res.statusCode}): ${cleanUrl}`);
    }

    let parsed;
    try {
        parsed = JSON.parse(res.buffer.toString('utf8'));
    } catch (err) {
        throw new Error(`Invalid JSON in boards registry (${cleanUrl}): ${err.message}`);
    }

    const rawList = Array.isArray(parsed) ?
        parsed :
        (parsed && Array.isArray(parsed.boards) ? parsed.boards : null);
    if (!rawList && (!parsed || (!parsed.settings && !parsed.overrides))) {
        throw new Error('boards.json must contain a "boards" array, "settings", or "overrides".');
    }

    return {
        ok: true,
        registryUrl: res.finalUrl,
        registryName: (parsed && !Array.isArray(parsed) && parsed.name) ? String(parsed.name) : cleanUrl,
        boards: rawList || [],
        policy: normalizeBoardPolicy(parsed, res.finalUrl)
    };
};

/**
 * Copy resolved image fields onto a target board payload without clobbering inline overrides.
 * @param {object} target - target board object.
 * @param {object} resolvedIcons - resolved image fields `{iconURL?, connectionIconURL?, connectionSmallIconURL?}`.
 * @returns {object} mutated target board object.
 */
const applyResolvedBoardIcons = (target, resolvedIcons = {}) => {
    BOARD_IMAGE_FIELDS.forEach(field => {
        if (resolvedIcons[field] && (!target[field] || (field === 'iconURL' && !target.icon))) {
            target[field] = resolvedIcons[field];
        }
    });
    return target;
};

/**
 * Extract an inline board config object when a board entry defines parameters directly inside `boards.json`.
 * @param {object} item - raw entry from `boards[]`.
 * @param {object} [resolvedIcons] - resolved icon fields.
 * @returns {?object} raw board config object or null if `baseBoard` is absent.
 */
const extractInlineBoardConfig = (item, resolvedIcons = {}) => {
    if (!item || !item.baseBoard) {
        return null;
    }
    const cfg = Object.assign({}, item);
    delete cfg.versions;
    delete cfg.downloadUrl;
    delete cfg.defaultInstalled;
    return applyResolvedBoardIcons(cfg, resolvedIcons);
};

/**
 * Normalize `versions[]` + inline/top-level download URLs for a single online board entry.
 * @param {object} item - raw board entry.
 * @param {string} baseUrl - registry base URL.
 * @param {?string} installedVersion - installed board version, if any.
 * @param {object} [resolvedIcons] - resolved icon fields.
 * @returns {Array.<object>} descending list of version entries.
 */
const normalizeBoardVersions = (item, baseUrl, installedVersion, resolvedIcons = {}) => {
    const versionMap = new Map();
    const rawVersions = Array.isArray(item.versions) ? item.versions : [];
    const fallbackInline = extractInlineBoardConfig(item, resolvedIcons);

    rawVersions.forEach(entry => {
        if (!entry || typeof entry !== 'object') {
            return;
        }
        const ver = String(entry.version || '').trim();
        const url = resolveDownloadTarget(
            entry.downloadUrl || entry.url || entry.zipUrl || entry.configUrl || '',
            baseUrl
        );
        const inlineCfg = extractInlineBoardConfig(
            Object.assign({}, fallbackInline || {}, entry),
            resolvedIcons
        );
        if (ver && (url || inlineCfg) && !versionMap.has(ver)) {
            versionMap.set(ver, {
                version: ver,
                downloadUrl: url,
                inlineConfig: inlineCfg,
                notes: String(entry.notes || entry.changelog || '').trim()
            });
        }
    });

    const topUrl = resolveDownloadTarget(
        item.downloadUrl || item.url || item.zipUrl || item.configUrl || '',
        baseUrl
    );
    const firstListedVer = rawVersions[0] && rawVersions[0].version;
    const topVersion = String(item.version || firstListedVer || '1.0.0').trim();
    if (topVersion && (topUrl || fallbackInline) && !versionMap.has(topVersion)) {
        versionMap.set(topVersion, {
            version: topVersion,
            downloadUrl: topUrl,
            inlineConfig: fallbackInline,
            notes: String(item.notes || item.changelog || '').trim()
        });
    }

    return Array.from(versionMap.values())
        .sort((a, b) => compareVersions(b.version, a.version))
        .map(entry => Object.assign({}, entry, {
            cmpToInstalled: installedVersion ? compareVersions(entry.version, installedVersion) : 1
        }));
};

/**
 * Normalize online board entries against locally installed custom boards.
 * @param {Array.<object>} rawItems - raw `boards[]` items.
 * @param {string} baseUrl - registry base URL.
 * @returns {Array.<object>} normalized board catalog entries.
 */
const normalizeBoardRegistryItems = (rawItems, baseUrl) => {
    const allowBuyUrl = String(baseUrl || '').trim() === DEFAULT_BOARDS_URL;
    const {boards: installedBoards} = listCustomBoards();
    const installedById = new Map();
    installedBoards.forEach(board => {
        installedById.set(board.deviceId, board);
    });

    return rawItems
        .filter(item => item && typeof item === 'object')
        .map(item => {
            const resolvedIcons = resolveBoardImageFields(item, baseUrl, {});
            let deviceId = item.deviceId || '';
            let baseBoard = item.baseBoard || '';
            let prefix = item.id || '';

            try {
                if (baseBoard) {
                    const normPreview = normalizeCustomBoardConfig(Object.assign({}, item, {
                        name: item.name || item.id || 'Board'
                    }));
                    deviceId = normPreview.deviceId;
                    baseBoard = normPreview.baseBoard;
                    prefix = normPreview.id;
                }
            } catch (_) {
                // Keep raw identifiers if metadata omits baseBoard (resolved on download)
            }

            if (!deviceId && prefix && baseBoard) {
                deviceId = `${prefix}_${baseBoard}`;
            }

            const installedBoard = deviceId ? (installedById.get(deviceId) || null) : null;
            const installedVersion = installedBoard ? String(installedBoard.version || '1.0.0') : null;
            const versions = normalizeBoardVersions(item, baseUrl, installedVersion, resolvedIcons);
            const latest = versions[0] || null;
            const remoteVersion = latest ? latest.version : String(item.version || '1.0.0');
            const hasUpdate = Boolean(
                installedBoard && compareVersions(remoteVersion, installedVersion) > 0
            );

            return {
                id: prefix || deviceId || String(item.name || ''),
                deviceId: deviceId || String(item.id || item.name || ''),
                baseBoard,
                name: String(item.name || deviceId || 'Custom Board'),
                version: remoteVersion,
                manufactor: String(item.manufactor || 'Custom'),
                description: String(item.description || ''),
                iconURL: resolvedIcons.iconURL || null,
                connectionIconURL: resolvedIcons.connectionIconURL || null,
                connectionSmallIconURL: resolvedIcons.connectionSmallIconURL || null,
                learnMore: typeof item.learnMore === 'string' ? item.learnMore.trim() : '',
                helpLink: typeof item.helpLink === 'string' ? item.helpLink.trim() : '',
                buyUrl: allowBuyUrl ? String(item.buyUrl || item.buyLink || '').trim() : '',
                downloadUrl: latest ? latest.downloadUrl : '',
                inlineConfig: latest ? latest.inlineConfig : null,
                versions,
                developerOrigin: isOfficialRegistryUrl(baseUrl) ? 'official' : 'third-party',
                sourceRegistryUrl: baseUrl,
                defaultInstalled: Boolean(item.defaultInstalled),
                isInstalled: Boolean(installedBoard),
                installedVersion,
                hasUpdate
            };
        })
        .filter(item => Boolean(item.downloadUrl || item.inlineConfig));
};

/**
 * Download and install a board `.json` config or `.zip` archive (containing `.json` + icon).
 * @param {object} payload - `{downloadUrl, inlineConfig, iconURL}`.
 * @returns {Promise<{ok: boolean, imported: Array.<object>, boards: Array.<object>, configDir: string}>}
 * install result.
 */
const installBoardFromSource = async payload => {
    const sourceRegUrl = String((payload && (payload.registryUrl || payload.downloadUrl)) || '').trim();
    const resolvedOrigin = (payload && payload.developerOrigin) ||
        (sourceRegUrl ? (isOfficialRegistryUrl(sourceRegUrl) ? 'official' : 'third-party') : 'third-party');

    if (payload && payload.inlineConfig && !payload.downloadUrl) {
        const inline = Object.assign({}, payload.inlineConfig, {
            developerOrigin: resolvedOrigin,
            sourceRegistryUrl: sourceRegUrl
        });
        applyResolvedBoardIcons(inline, payload);
        await cacheImageFields([inline], BOARD_IMAGE_FIELDS);
        const saveRes = saveCustomBoard(inline);
        return {
            ok: true,
            imported: [saveRes.board],
            boards: saveRes.boards,
            configDir: saveRes.configDir
        };
    }

    const rawUrl = String((payload && payload.downloadUrl) || '').trim();
    if (!rawUrl) {
        throw new Error('Board downloadUrl or inline config is required.');
    }

    const normalizedUrl = normalizeGitHubFileUrl(rawUrl);
    const res = await requestFreshBuffer(normalizedUrl, {fallbackGitHubApiOn404: true});
    if (res.statusCode !== 200) {
        throw new Error(`Failed to download board config (HTTP ${res.statusCode}): ${normalizedUrl}`);
    }

    const parsedUrl = new URL(res.finalUrl || normalizedUrl);
    const lowerPath = parsedUrl.pathname.toLowerCase();

    if (lowerPath.endsWith('.zip')) {
        const zip = await JSZip.loadAsync(res.buffer);
        const jsonEntries = Object.values(zip.files).filter(entry =>
            !entry.dir && entry.name.toLowerCase().endsWith('.json') &&
            !entry.name.replace(/\\/g, '/').startsWith('__MACOSX/')
        );
        if (jsonEntries.length === 0) {
            throw new Error('Board zip archive does not contain any .json config files.');
        }

        const stagingDir = path.join(
            app.getPath('temp'),
            `openblock-board-zip-${Date.now()}-${Math.random()
                .toString(36)
                .slice(2, 8)}`
        );
        try {
            fs.ensureDirSync(stagingDir);
            for (const entry of Object.values(zip.files)) {
                if (entry.dir) {
                    continue;
                }
                const norm = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
                if (norm.startsWith('__MACOSX/')) {
                    continue;
                }
                const dest = path.join(stagingDir, norm);
                fs.ensureDirSync(path.dirname(dest));
                fs.writeFileSync(dest, await entry.async('nodebuffer'));
            }

            const imported = [];
            let latestRes = null;
            for (const jsonEntry of jsonEntries) {
                const norm = jsonEntry.name.replace(/\\/g, '/').replace(/^\/+/, '');
                const jsonPath = path.join(stagingDir, norm);
                latestRes = importCustomBoardFromFile(jsonPath);
                for (const boardItem of latestRes.imported) {
                    const cachedItem = Object.assign({}, boardItem, {
                        developerOrigin: resolvedOrigin,
                        sourceRegistryUrl: sourceRegUrl
                    });
                    await cacheImageFields([cachedItem], BOARD_IMAGE_FIELDS);
                    latestRes = saveCustomBoard(cachedItem);
                    imported.push(latestRes.board);
                }
            }
            return {
                ok: true,
                imported,
                boards: latestRes.boards,
                configDir: latestRes.configDir
            };
        } finally {
            fs.removeSync(stagingDir);
        }
    }

    let parsedJson;
    try {
        parsedJson = JSON.parse(res.buffer.toString('utf8'));
    } catch (err) {
        throw new Error(`Invalid board JSON from ${normalizedUrl}: ${err.message}`);
    }

    const entries = Array.isArray(parsedJson) ?
        parsedJson :
        (parsedJson && Array.isArray(parsedJson.boards) ? parsedJson.boards : [parsedJson]);

    const imported = [];
    let latestRes = null;
    const baseFileUrl = res.finalUrl || normalizedUrl;
    for (const entry of entries) {
        const withIcon = Object.assign({}, entry, {
            developerOrigin: resolvedOrigin,
            sourceRegistryUrl: sourceRegUrl || baseFileUrl
        });
        applyResolvedBoardIcons(withIcon, payload || {});
        ['learnMore', 'helpLink', 'buyUrl'].forEach(field => {
            if (!withIcon[field] && payload && typeof payload[field] === 'string' && payload[field].trim()) {
                withIcon[field] = payload[field].trim();
            }
        });
        resolveBoardImageFields(withIcon, baseFileUrl, withIcon);
        await cacheImageFields([withIcon], BOARD_IMAGE_FIELDS);
        latestRes = saveCustomBoard(withIcon);
        imported.push(latestRes.board);
    }

    return {
        ok: true,
        imported,
        boards: latestRes ? latestRes.boards : listCustomBoards().boards,
        configDir: latestRes ? latestRes.configDir : ''
    };
};

/**
 * Fetch the online board registry, update cached policy, and optionally auto-install `defaultInstalled` boards.
 * @param {string} registryUrl - `boards.json` URL or GitHub repo URL.
 * @param {object} storage - ElectronStore instance.
 * @param {object} [options] - `{timeoutMs?: number, autoInstallDefaults?: boolean}`.
 * @returns {Promise<object>} registry result with normalized board items, policy, and config.
 */
const fetchOnlineBoardsRegistry = async (registryUrl, storage, options = {}) => {
    const config = getOnlineBoardConfig(storage);
    const targetUrl = (registryUrl && registryUrl.trim()) || config.activeRegistryUrl || DEFAULT_BOARDS_URL;

    let fetched = null;
    let fetchError = null;
    try {
        fetched = await fetchRawBoardsDocument(targetUrl, options.timeoutMs || 15000);
    } catch (err) {
        fetchError = err;
    }

    if (fetchError || !fetched || !fetched.ok) {
        const isNotInit = Boolean(fetched && fetched.notInitialized);
        if (!isNotInit) {
            const offlineReason = fetchError ?
                fetchError.message :
                ((fetched && fetched.error) || 'Network unavailable');
            const cached = readCachedCatalog(storage, STORE_KEY, [
                targetUrl,
                fetched && fetched.registryUrl
            ]);
            if (cached) {
                const cachedUrl = cached.registryUrl || targetUrl;
                return {
                    ok: true,
                    offline: true,
                    offlineReason,
                    cachedAt: cached.updatedAt || null,
                    isOfficialRegistry: cachedUrl === DEFAULT_BOARDS_URL,
                    registryUrl: cachedUrl,
                    registryName: cached.registryName || targetUrl,
                    boards: normalizeBoardRegistryItems(cached.items || [], cachedUrl),
                    policy: config.policy,
                    sampleBoardsJson: SAMPLE_BOARDS_JSON,
                    config
                };
            }
            const bundled = targetUrl === DEFAULT_BOARDS_URL ? getBundledBoardsSnapshot() : null;
            if (bundled && Array.isArray(bundled.catalogItems) && bundled.catalogItems.length > 0) {
                return {
                    ok: true,
                    offline: true,
                    offlineReason,
                    cachedAt: bundled.generatedAt || null,
                    isOfficialRegistry: true,
                    registryUrl: DEFAULT_BOARDS_URL,
                    registryName: bundled.registryName || DEFAULT_BOARDS_NAME,
                    boards: normalizeBoardRegistryItems(bundled.catalogItems, DEFAULT_BOARDS_URL),
                    policy: config.policy,
                    sampleBoardsJson: SAMPLE_BOARDS_JSON,
                    config
                };
            }
        }
        return {
            ok: false,
            offline: Boolean(fetchError),
            notInitialized: isNotInit,
            repoUrl: (fetched && fetched.repoUrl) || null,
            registryUrl: (fetched && fetched.registryUrl) || targetUrl,
            registryName: (fetched && fetched.registryName) || targetUrl,
            sampleBoardsJson: SAMPLE_BOARDS_JSON,
            boards: [],
            policy: config.policy,
            config,
            error: fetchError ? fetchError.message : ((fetched && fetched.error) || 'Failed to load boards registry.')
        };
    }

    await cacheImageFields(Object.values((fetched.policy && fetched.policy.overrides) || {}), BOARD_IMAGE_FIELDS);
    const cachedBoards = fetched.boards.map(item => (
        item && typeof item === 'object' ?
            resolveBoardImageFields(item, fetched.registryUrl, Object.assign({}, item)) :
            item
    ));
    await cacheImageFields(cachedBoards, BOARD_IMAGE_FIELDS);

    const nextCatalogCache = buildUpdatedCatalogCache(storage, STORE_KEY, [targetUrl, fetched.registryUrl], {
        registryUrl: fetched.registryUrl,
        registryName: fetched.registryName,
        items: cachedBoards
    });

    let updatedConfig = addOrActivateBoardRegistry(
        storage,
        fetched.registryUrl,
        fetched.registryName,
        fetched.policy
    );
    updatedConfig = saveOnlineBoardConfig(storage, {cachedCatalogs: nextCatalogCache});

    let boards = normalizeBoardRegistryItems(cachedBoards, fetched.registryUrl);

    if (options.autoInstallDefaults !== false) {
        const seenAuto = new Set(updatedConfig.autoInstalledIds || []);
        let didAutoInstall = false;
        for (const board of boards) {
            if (board.defaultInstalled && !board.isInstalled && board.deviceId && !seenAuto.has(board.deviceId)) {
                try {
                    await installBoardFromSource({
                        downloadUrl: board.downloadUrl,
                        inlineConfig: board.inlineConfig,
                        iconURL: board.iconURL,
                        connectionIconURL: board.connectionIconURL,
                        connectionSmallIconURL: board.connectionSmallIconURL
                    });
                    seenAuto.add(board.deviceId);
                    didAutoInstall = true;
                } catch (_) {
                    // Skip failed optional auto-install without blocking UI
                }
            }
        }
        if (didAutoInstall) {
            updatedConfig = saveOnlineBoardConfig(storage, {
                autoInstalledIds: Array.from(seenAuto)
            });
            boards = normalizeBoardRegistryItems(cachedBoards, fetched.registryUrl);
        }
    }

    return {
        ok: true,
        isOfficialRegistry: fetched.registryUrl === DEFAULT_BOARDS_URL,
        registryUrl: fetched.registryUrl,
        registryName: fetched.registryName,
        boards,
        policy: updatedConfig.policy,
        sampleBoardsJson: SAMPLE_BOARDS_JSON,
        config: updatedConfig
    };
};

/**
 * Install an online board entry from a board registry and refresh the board list.
 * @param {object} payload - `{downloadUrl, inlineConfig, iconURL, registryUrl}`.
 * @param {object} storage - ElectronStore instance.
 * @returns {Promise<object>} install result with refreshed registry state.
 */
const installOnlineBoard = async (payload, storage) => {
    const installRes = await installBoardFromSource(payload);
    let refreshedRegistry = null;
    if (payload && payload.registryUrl) {
        try {
            refreshedRegistry = await fetchOnlineBoardsRegistry(payload.registryUrl, storage, {
                autoInstallDefaults: false
            });
        } catch (_) {
            refreshedRegistry = null;
        }
    }
    return Object.assign({}, installRes, {
        action: 'installed',
        registry: refreshedRegistry
    });
};

/**
 * MakeCode/URL-style board loader: load a GitHub repo `boards.json` or install a direct `.json`/`.zip` board URL.
 * @param {string} rawUrl - GitHub repo URL (`owner/repo`), `boards.json` URL, or direct board `.json`/`.zip` URL.
 * @param {object} storage - ElectronStore instance.
 * @returns {Promise<object>} `{ok, action: 'installed'|'loaded_registry', ...}`.
 */
const installOrLoadBoardFromUrl = async (rawUrl, storage) => {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) {
        throw new Error('Please enter a board config URL, .zip URL, or GitHub repository.');
    }

    const repoInfo = parseGitHubRepoUrl(trimmed);
    if (repoInfo) {
        const reg = await fetchOnlineBoardsRegistry(repoInfo.repoUrl, storage);
        if (!reg.ok) {
            throw new Error(reg.error || `No boards.json found in ${repoInfo.repoUrl}`);
        }
        return {
            ok: true,
            action: 'loaded_registry',
            isOfficialRegistry: Boolean(reg.isOfficialRegistry),
            registryUrl: reg.registryUrl,
            registryName: reg.registryName,
            boards: reg.boards,
            policy: reg.policy,
            config: reg.config
        };
    }

    const normalizedUrl = normalizeGitHubFileUrl(trimmed);
    const parsed = new URL(normalizedUrl);
    const lowerPath = parsed.pathname.toLowerCase();

    if (lowerPath.endsWith('boards.json')) {
        const reg = await fetchOnlineBoardsRegistry(normalizedUrl, storage);
        if (!reg.ok) {
            throw new Error(reg.error || `Could not load boards registry from ${normalizedUrl}`);
        }
        return {
            ok: true,
            action: 'loaded_registry',
            isOfficialRegistry: Boolean(reg.isOfficialRegistry),
            registryUrl: reg.registryUrl,
            registryName: reg.registryName,
            boards: reg.boards,
            policy: reg.policy,
            config: reg.config
        };
    }

    const installRes = await installBoardFromSource({downloadUrl: normalizedUrl});
    return Object.assign({action: 'installed', sourceUrl: normalizedUrl}, installRes);
};

/**
 * Collect approved `buyUrl` links exclusively from the official default board repository (`myBlockBoard`).
 * @param {object} storage - ElectronStore instance.
 * @returns {object} map of `{[deviceId]: buyUrl}`.
 */
const getOfficialBoardBuyUrls = storage => {
    const buyMap = {};
    const config = getOnlineBoardConfig(storage);
    const overrides = (config && config.policy && config.policy.overrides) || {};
    Object.keys(overrides).forEach(deviceId => {
        const ov = overrides[deviceId];
        const rawBuy = ov && (ov.buyUrl || ov.buyLink);
        if (typeof rawBuy === 'string' && /^https?:\/\//i.test(rawBuy.trim())) {
            buyMap[deviceId] = rawBuy.trim();
        }
    });

    const cachedOfficial = readCachedCatalog(storage, STORE_KEY, [DEFAULT_BOARDS_URL]);
    if (cachedOfficial && Array.isArray(cachedOfficial.items)) {
        normalizeBoardRegistryItems(cachedOfficial.items, DEFAULT_BOARDS_URL).forEach(item => {
            if (item.deviceId && item.buyUrl && /^https?:\/\//i.test(item.buyUrl) && !buyMap[item.deviceId]) {
                buyMap[item.deviceId] = item.buyUrl;
            }
        });
    } else {
        const bundled = getBundledBoardsSnapshot();
        const bundledBuyUrls = (bundled && bundled.officialBuyUrls) || {};
        Object.keys(bundledBuyUrls).forEach(deviceId => {
            const rawBuy = bundledBuyUrls[deviceId];
            if (typeof rawBuy === 'string' && /^https?:\/\//i.test(rawBuy) && !buyMap[deviceId]) {
                buyMap[deviceId] = rawBuy;
            }
        });
    }
    return buyMap;
};

/**
 * Seed `defaultInstalled` boards from the bundled `myBlockBoard` snapshot once on fresh installs.
 * Respects `autoInstalledIds` so boards deleted later by the user are not forced back on every boot.
 * @param {object} storage - ElectronStore instance.
 * @returns {{seeded: Array.<string>}} newly seeded deviceIds.
 */
const seedBundledDefaultBoards = storage => {
    const bundled = getBundledBoardsSnapshot();
    const defaults = (bundled && Array.isArray(bundled.defaultInstalledConfigs)) ?
        bundled.defaultInstalledConfigs :
        [];
    if (defaults.length === 0) {
        return {seeded: []};
    }

    const config = getOnlineBoardConfig(storage);
    const seenAuto = new Set(config.autoInstalledIds || []);
    const installedIds = new Set(listCustomBoards().boards.map(item => item.deviceId));
    const seeded = [];

    defaults.forEach(rawConfig => {
        if (!rawConfig || typeof rawConfig !== 'object') {
            return;
        }
        try {
            const normalized = normalizeCustomBoardConfig(rawConfig);
            if (!normalized.deviceId || seenAuto.has(normalized.deviceId)) {
                return;
            }
            if (!installedIds.has(normalized.deviceId)) {
                saveCustomBoard(rawConfig);
                installedIds.add(normalized.deviceId);
                seeded.push(normalized.deviceId);
            }
            seenAuto.add(normalized.deviceId);
        } catch (_) {
            // Skip invalid bundled default board entry cleanly
        }
    });

    if (storage && (seeded.length > 0 || seenAuto.size !== (config.autoInstalledIds || []).length)) {
        saveOnlineBoardConfig(storage, {
            autoInstalledIds: Array.from(seenAuto)
        });
    }

    return {seeded};
};

export {
    DEFAULT_BOARD_POLICY,
    DEFAULT_BOARDS_URL,
    SAMPLE_BOARDS_JSON,
    addOrActivateBoardRegistry,
    fetchOnlineBoardsRegistry,
    getOfficialBoardBuyUrls,
    getOnlineBoardConfig,
    installOnlineBoard,
    installOrLoadBoardFromUrl,
    normalizeBoardPolicy,
    removeBoardRegistryUrl,
    seedBundledDefaultBoards
};
