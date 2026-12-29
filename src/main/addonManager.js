import {app} from 'electron';
import crypto from 'crypto';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';

import {
    DEFAULT_ADDONS_NAME,
    DEFAULT_ADDONS_REPO,
    STORE_SCHEMA_VERSION,
    compareVersions,
    normalizeGitHubFileUrl,
    parseGitHubRepoUrl,
    parseRawGitHubUrl,
    requestFreshBuffer,
    resolveGitHubCandidateBranches,
    resolveStoredRegistries,
    resolveUrlRelative
} from './githubRegistryClient';

const DEFAULT_ADDONS_URL =
    `https://raw.githubusercontent.com/${DEFAULT_ADDONS_REPO}/main/addon-manifest.json`;

const STORE_KEY = 'onlineAddons';
const MAX_ADDON_BUNDLE_BYTES = 20 * 1024 * 1024;
const MAX_BOOT_ATTEMPTS_BEFORE_ROLLBACK = 2;

const SAMPLE_ADDON_MANIFEST_JSON = JSON.stringify({
    name: 'myBlock Addons',
    addonId: 'myblock-addon',
    version: '1.0.0',
    minAppVersion: '2.6.0',
    maxAppVersion: '2.99.99',
    rendererBundleUrl: 'dist-addon/mkeblock-addons-renderer.js',
    sha256: '',
    notes: 'UI tools & feature updates for MKEBlock without reinstalling the desktop app.'
}, null, 2);

/**
 * Return local root directory where active and previous OTA addon bundles are stored.
 * @returns {string} absolute directory path.
 */
const getAddonsRootDir = () => {
    try {
        if (app && typeof app.getPath === 'function') {
            return path.join(app.getPath('userData'), 'addons');
        }
    } catch (err) {
        // Ignore when executed in standalone Node unit tests outside Electron.
    }
    return path.join(os.tmpdir(), 'mkeblock-addons');
};

/**
 * Compute SHA-256 hex digest of a Buffer or string.
 * @param {Buffer|string} content - content to hash.
 * @returns {string} lowercase hexadecimal digest.
 */
const computeSha256 = content => crypto
    .createHash('sha256')
    .update(Buffer.isBuffer(content) ? content : Buffer.from(String(content || ''), 'utf8'))
    .digest('hex');

/**
 * Resolve candidate URLs for `addon-manifest.json` or an addon bundle asset on GitHub.
 * @param {string} targetInput - shorthand `owner/repo`, GitHub web URL, or raw URL.
 * @param {string} [defaultFile] - manifest filename when given a repo root.
 * @returns {Promise<{candidateUrls: Array.<string>, primaryUrl: string, repoInfo: ?object}>} resolved targets.
 */
const resolveAddonCandidateUrls = async (targetInput, defaultFile = 'addon-manifest.json') => {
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
 * Check whether an addon manifest is compatible with the running desktop app version.
 * @param {object} manifest - parsed addon manifest object.
 * @param {string} appVersion - current `package.json` version.
 * @returns {{compatible: boolean, reason: string}} compatibility evaluation.
 */
const checkManifestCompatibility = (manifest, appVersion = '2.6.3') => {
    if (!manifest || typeof manifest !== 'object') {
        return {compatible: false, reason: 'Invalid addon manifest.'};
    }
    const minVer = manifest.minAppVersion ? String(manifest.minAppVersion).trim() : '';
    const maxVer = manifest.maxAppVersion ? String(manifest.maxAppVersion).trim() : '';

    if (minVer && compareVersions(appVersion, minVer) < 0) {
        return {
            compatible: false,
            reason: `Requires MKEBlock >= ${minVer} (current ${appVersion}).`
        };
    }
    if (maxVer && compareVersions(appVersion, maxVer) > 0) {
        return {
            compatible: false,
            reason: `Supports MKEBlock <= ${maxVer} (current ${appVersion}).`
        };
    }
    return {compatible: true, reason: ''};
};

/**
 * Normalize parsed `addon-manifest.json` fields and resolve relative asset URLs.
 * @param {Buffer|string|object} rawData - raw JSON or parsed object.
 * @param {string} baseUrl - resolved manifest URL or file path.
 * @returns {object} normalized manifest object.
 */
const normalizeAddonManifest = (rawData, baseUrl) => {
    let parsed = rawData;
    if (Buffer.isBuffer(rawData) || typeof rawData === 'string') {
        const text = Buffer.isBuffer(rawData) ? rawData.toString('utf8') : rawData;
        parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('addon-manifest.json must be a JSON object.');
    }

    const rawBundleUrl = parsed.rendererBundleUrl || parsed.bundleUrl || parsed.entry || '';
    const isBaseFile = baseUrl && !/^https?:\/\//i.test(baseUrl);
    let rendererBundleUrl = '';
    if (typeof rawBundleUrl === 'string' && rawBundleUrl.trim()) {
        const cleanBundle = rawBundleUrl.trim();
        if (isBaseFile && !/^https?:\/\//i.test(cleanBundle)) {
            rendererBundleUrl = path.resolve(path.dirname(baseUrl), cleanBundle);
        } else {
            rendererBundleUrl = normalizeGitHubFileUrl(resolveUrlRelative(cleanBundle, baseUrl) || cleanBundle);
        }
    }

    return {
        name: String(parsed.name || DEFAULT_ADDONS_NAME).trim(),
        addonId: String(parsed.addonId || 'mkeblock-addons').trim(),
        version: String(parsed.version || '1.0.0').trim(),
        minAppVersion: String(parsed.minAppVersion || '').trim(),
        maxAppVersion: String(parsed.maxAppVersion || '').trim(),
        rendererBundleUrl,
        sha256: String(parsed.sha256 || '').trim()
            .toLowerCase(),
        notes: String(parsed.notes || parsed.changelog || '').trim(),
        manifestUrl: baseUrl
    };
};

const LEGACY_ADDON_REPO_PATTERN = /https:\/\/raw\.githubusercontent\.com\/Khuuxuanngoc\/mkeblock-addons\//i;

/**
 * Read stored addon loader config from ElectronStore.
 * @param {object} storage - ElectronStore instance.
 * @returns {object} persisted addon configuration.
 */
const getAddonConfig = storage => {
    const saved = storage ? storage.get(STORE_KEY) : null;
    const cleanedSaved = saved ? Object.assign({}, saved, {
        registries: Array.isArray(saved.registries) ?
            saved.registries.filter(r => r && !LEGACY_ADDON_REPO_PATTERN.test(String(r.url || ''))) :
            [],
        activeRegistryUrl: LEGACY_ADDON_REPO_PATTERN.test(String(saved.activeRegistryUrl || '')) ?
            DEFAULT_ADDONS_URL :
            saved.activeRegistryUrl
    }) : null;
    const resolved = resolveStoredRegistries(cleanedSaved, DEFAULT_ADDONS_URL, DEFAULT_ADDONS_NAME);
    const result = {
        schemaVersion: STORE_SCHEMA_VERSION,
        registries: resolved.registries,
        activeRegistryUrl: resolved.activeRegistryUrl,
        enabled: cleanedSaved && typeof cleanedSaved.enabled === 'boolean' ? cleanedSaved.enabled : true,
        autoSyncPaused: Boolean(cleanedSaved && cleanedSaved.autoSyncPaused),
        pendingBootAttempts: Number(cleanedSaved && cleanedSaved.pendingBootAttempts) || 0,
        lastRollbackReason: String((cleanedSaved && cleanedSaved.lastRollbackReason) || ''),
        lastUpdatedAt: Number(cleanedSaved && cleanedSaved.lastUpdatedAt) || 0,
        lastAppVersion: String((cleanedSaved && cleanedSaved.lastAppVersion) || '')
    };
    const legacyActive = Boolean(saved && LEGACY_ADDON_REPO_PATTERN.test(String(saved.activeRegistryUrl || '')));
    if (storage && (!saved || resolved.migrated || legacyActive)) {
        storage.set(STORE_KEY, result);
    }
    return result;
};

/**
 * Persist addon config changes into ElectronStore.
 * @param {object} storage - ElectronStore instance.
 * @param {object} patch - fields to update.
 * @returns {object} updated configuration.
 */
const saveAddonConfig = (storage, patch) => {
    const next = Object.assign({}, getAddonConfig(storage), patch, {
        schemaVersion: STORE_SCHEMA_VERSION
    });
    if (storage) {
        storage.set(STORE_KEY, next);
    }
    return next;
};

/**
 * Read installed active and previous addon metadata from `<userData>/addons/`.
 * @returns {Promise<{active: ?object, previous: ?object}>} installed manifest details.
 */
const readInstalledAddonsState = async () => {
    const rootDir = getAddonsRootDir();
    const activeManifestPath = path.join(rootDir, 'active', 'manifest.json');
    const activeBundlePath = path.join(rootDir, 'active', 'renderer.bundle.js');
    const prevManifestPath = path.join(rootDir, 'previous', 'manifest.json');
    const prevBundlePath = path.join(rootDir, 'previous', 'renderer.bundle.js');

    let active = null;
    if ((await fs.pathExists(activeManifestPath)) && (await fs.pathExists(activeBundlePath))) {
        try {
            active = await fs.readJson(activeManifestPath);
        } catch (err) {
            active = null;
        }
    }

    let previous = null;
    if ((await fs.pathExists(prevManifestPath)) && (await fs.pathExists(prevBundlePath))) {
        try {
            previous = await fs.readJson(prevManifestPath);
        } catch (err) {
            previous = null;
        }
    }

    return {active, previous};
};

/**
 * Ensure stale OTA addon bundles cached for a previous desktop app version cannot shadow
 * built-in code after an app upgrade (for example V1.0.0 addon running on V1.0.1).
 * @param {object} storage - ElectronStore instance.
 * @param {string} appVersion - current running desktop app version.
 * @returns {Promise<{cleared: boolean, reason: string}>} reconciliation result.
 */
const reconcileAddonCacheForAppUpgrade = async (storage, appVersion) => {
    const curVer = String(appVersion || '').trim();
    if (!curVer) {
        return {cleared: false, reason: ''};
    }

    const config = getAddonConfig(storage);
    const rootDir = getAddonsRootDir();
    const activeDir = path.join(rootDir, 'active');
    const prevDir = path.join(rootDir, 'previous');
    const activeManifestPath = path.join(activeDir, 'manifest.json');
    const activeBundlePath = path.join(activeDir, 'renderer.bundle.js');

    let cleared = false;
    let reason = '';

    const hasActive = (await fs.pathExists(activeManifestPath)) && (await fs.pathExists(activeBundlePath));
    if (hasActive) {
        let activeManifest = null;
        try {
            activeManifest = await fs.readJson(activeManifestPath);
        } catch (err) {
            activeManifest = null;
        }
        const installedFor = activeManifest && activeManifest.installedForAppVersion ?
            String(activeManifest.installedForAppVersion).trim() :
            '';
        const appChangedSinceInstall = Boolean(
            (config.lastAppVersion && config.lastAppVersion !== curVer) ||
            (installedFor && installedFor !== curVer) ||
            (!installedFor && config.lastAppVersion !== curVer)
        );

        if (appChangedSinceInstall) {
            const prevVer = installedFor || config.lastAppVersion || 'legacy';
            reason = `Cleared cached addon from app v${prevVer} after switching to v${curVer}.`;
            await fs.emptyDir(prevDir);
            await fs.copy(activeDir, prevDir);
            await fs.emptyDir(activeDir);
            saveAddonConfig(storage, {
                lastAppVersion: curVer,
                pendingBootAttempts: 0,
                lastRollbackReason: reason
            });
            cleared = true;
            return {cleared, reason};
        }
    }

    if (config.lastAppVersion !== curVer) {
        saveAddonConfig(storage, {
            lastAppVersion: curVer
        });
    }

    return {cleared, reason};
};

/**
 * Return comprehensive Addon Manager status for UI inspection.
 * @param {object} storage - ElectronStore instance.
 * @param {string} appVersion - current desktop app version.
 * @returns {Promise<object>} full status object.
 */
const getAddonStatus = async (storage, appVersion) => {
    await reconcileAddonCacheForAppUpgrade(storage, appVersion);
    const config = getAddonConfig(storage);
    const {active, previous} = await readInstalledAddonsState();
    return {
        ok: true,
        appVersion,
        config,
        active,
        previous,
        sampleManifest: SAMPLE_ADDON_MANIFEST_JSON
    };
};

/**
 * Fetch remote `addon-manifest.json` from `Khuuxuanngoc/mkeblock-addons` (or custom URL) without installing yet.
 * @param {?string} registryUrl - GitHub `owner/repo` or URL (null uses active/default URL).
 * @param {object} storage - ElectronStore instance.
 * @param {string} appVersion - current app version.
 * @param {object} [options] - `{timeoutMs}` fetch options.
 * @returns {Promise<object>} update check summary.
 */
const checkAddonUpdates = async (registryUrl, storage, appVersion, options = {}) => {
    const config = getAddonConfig(storage);
    const targetInput = (typeof registryUrl === 'string' && registryUrl.trim()) ?
        registryUrl.trim() :
        config.activeRegistryUrl;
    const {candidateUrls, primaryUrl: normalizedUrl, repoInfo} =
        await resolveAddonCandidateUrls(targetInput, 'addon-manifest.json');

    let lastStatusCode = 0;
    let lastError = null;
    let resolvedUrl = normalizedUrl;
    let manifest = null;

    for (const candidateUrl of candidateUrls) {
        try {
            const response = await requestFreshBuffer(candidateUrl, {
                timeoutMs: options.timeoutMs || 15000,
                preferGitHubApi: typeof options.preferGitHubApi === 'boolean' ? options.preferGitHubApi : true
            });
            lastStatusCode = response.statusCode;
            if (response.statusCode >= 200 && response.statusCode < 300) {
                resolvedUrl = response.finalUrl || candidateUrl;
                manifest = normalizeAddonManifest(response.buffer, resolvedUrl);
                break;
            }
            lastError = new Error(`HTTP ${response.statusCode} while checking ${candidateUrl}`);
        } catch (err) {
            lastError = err;
        }
    }

    const {active, previous} = await readInstalledAddonsState();

    if (!manifest) {
        if (lastStatusCode === 404) {
            const label = repoInfo ? `${repoInfo.owner}/${repoInfo.repo}` : normalizedUrl;
            return {
                ok: false,
                notInitialized: true,
                registryUrl: normalizedUrl,
                config,
                active,
                previous,
                sampleManifest: SAMPLE_ADDON_MANIFEST_JSON,
                error: `Repository "${label}" does not contain addon-manifest.json yet.`
            };
        }
        return {
            ok: false,
            registryUrl: normalizedUrl,
            config,
            active,
            previous,
            sampleManifest: SAMPLE_ADDON_MANIFEST_JSON,
            error: lastError ? lastError.message : 'Unable to check addon updates.'
        };
    }

    if (config.registries.every(r => r.url !== normalizedUrl && r.url !== resolvedUrl)) {
        config.registries.push({
            name: manifest.name || (repoInfo ? `${repoInfo.owner}/${repoInfo.repo}` : resolvedUrl),
            url: resolvedUrl,
            isDefault: resolvedUrl === DEFAULT_ADDONS_URL
        });
    }
    const updatedConfig = saveAddonConfig(storage, {
        registries: config.registries,
        activeRegistryUrl: resolvedUrl
    });

    const compat = checkManifestCompatibility(manifest, appVersion);
    const isSameRemoteRepo = Boolean(
        active &&
        manifest.manifestUrl &&
        active.manifestUrl &&
        manifest.manifestUrl.toLowerCase() === active.manifestUrl.toLowerCase()
    );
    const hasSameVersionHashChange = Boolean(
        isSameRemoteRepo &&
        compareVersions(manifest.version, active.version) === 0 &&
        manifest.sha256 &&
        active.sha256 &&
        manifest.sha256 !== active.sha256
    );
    const updateAvailable = !active ||
        compareVersions(manifest.version, active.version) > 0 ||
        hasSameVersionHashChange;

    return {
        ok: true,
        notInitialized: false,
        registryUrl: resolvedUrl,
        manifest,
        compatible: compat.compatible,
        compatibilityError: compat.reason,
        updateAvailable,
        active,
        previous,
        config: updatedConfig
    };
};

/**
 * Backup existing `active/` addon directory into `previous/` and write newly verified bundle files.
 * @param {object} manifest - normalized manifest object.
 * @param {Buffer} bundleBuffer - JavaScript bundle bytes.
 * @param {object} storage - ElectronStore instance.
 * @param {string} [appVersion] - desktop app version for which the addon is installed.
 * @returns {Promise<object>} saved active manifest metadata.
 */
const commitAddonFiles = async (manifest, bundleBuffer, storage, appVersion = '') => {
    const rootDir = getAddonsRootDir();
    const activeDir = path.join(rootDir, 'active');
    const prevDir = path.join(rootDir, 'previous');
    const activeBundlePath = path.join(activeDir, 'renderer.bundle.js');
    const activeManifestPath = path.join(activeDir, 'manifest.json');

    if ((await fs.pathExists(activeBundlePath)) && (await fs.pathExists(activeManifestPath))) {
        await fs.emptyDir(prevDir);
        await fs.copy(activeDir, prevDir);
    }

    const actualSha = computeSha256(bundleBuffer);
    const cleanAppVer = String(appVersion || '').trim();
    const persistedManifest = Object.assign({}, manifest, {
        sha256: actualSha,
        installedAt: Date.now(),
        installedForAppVersion: cleanAppVer
    });

    await fs.ensureDir(activeDir);
    await fs.writeFile(activeBundlePath, bundleBuffer);
    await fs.writeJson(activeManifestPath, persistedManifest, {spaces: 2});

    const patch = {
        enabled: true,
        autoSyncPaused: false,
        pendingBootAttempts: 0,
        lastRollbackReason: '',
        lastUpdatedAt: Date.now()
    };
    if (cleanAppVer) {
        patch.lastAppVersion = cleanAppVer;
    }
    saveAddonConfig(storage, patch);

    return persistedManifest;
};

/**
 * Download, verify SHA-256 + version compatibility, and activate an OTA renderer addon update.
 * @param {?string} registryUrl - addon manifest URL or repo shorthand.
 * @param {object} storage - ElectronStore instance.
 * @param {string} appVersion - current desktop app version.
 * @param {object} [options] - `{timeoutMs, preferGitHubApi}`.
 * @returns {Promise<object>} install result with `{ok, manifest, code, active, previous, config}`.
 */
const installAddonUpdate = async (registryUrl, storage, appVersion, options = {}) => {
    const preferGitHubApi = typeof options.preferGitHubApi === 'boolean' ? options.preferGitHubApi : true;
    const check = await checkAddonUpdates(registryUrl, storage, appVersion, {
        timeoutMs: options.timeoutMs,
        preferGitHubApi
    });
    if (!check.ok || !check.manifest) {
        return check;
    }
    if (!check.compatible) {
        return {
            ok: false,
            error: check.compatibilityError || 'Addon version is not compatible with this app version.'
        };
    }
    if (!check.manifest.rendererBundleUrl) {
        return {
            ok: false,
            error: 'addon-manifest.json does not specify rendererBundleUrl.'
        };
    }

    const {candidateUrls} = await resolveAddonCandidateUrls(check.manifest.rendererBundleUrl);
    let bundleBuffer = null;
    let lastError = null;

    for (const candidateUrl of candidateUrls) {
        try {
            const res = await requestFreshBuffer(candidateUrl, {
                timeoutMs: 25000,
                maxBytes: MAX_ADDON_BUNDLE_BYTES,
                preferGitHubApi
            });
            if (res.statusCode >= 200 && res.statusCode < 300 && res.buffer && res.buffer.length > 0) {
                bundleBuffer = res.buffer;
                break;
            }
            lastError = new Error(`HTTP ${res.statusCode} downloading ${candidateUrl}`);
        } catch (err) {
            lastError = err;
        }
    }

    if (!bundleBuffer) {
        return {
            ok: false,
            error: lastError ? lastError.message : 'Unable to download addon bundle.'
        };
    }

    const actualSha = computeSha256(bundleBuffer);
    if (check.manifest.sha256 && check.manifest.sha256 !== actualSha) {
        return {
            ok: false,
            error: `SHA-256 checksum mismatch (expected ${check.manifest.sha256}, got ${actualSha}).`
        };
    }

    const savedManifest = await commitAddonFiles(check.manifest, bundleBuffer, storage, appVersion);
    const state = await readInstalledAddonsState();

    return {
        ok: true,
        manifest: savedManifest,
        code: bundleBuffer.toString('utf8'),
        active: state.active,
        previous: state.previous,
        config: getAddonConfig(storage)
    };
};

/**
 * Install an addon directly from a local `addon-manifest.json` or compiled `.js` bundle file on disk.
 * Ideal for developing/testing addons locally before pushing to `Khuuxuanngoc/mkeblock-addons`.
 * @param {string} targetPath - local `.json` manifest or `.js` bundle path.
 * @param {object} storage - ElectronStore instance.
 * @param {string} appVersion - current desktop app version.
 * @returns {Promise<object>} import result.
 */
const importLocalAddonFile = async (targetPath, storage, appVersion) => {
    const absPath = path.resolve(String(targetPath || ''));
    if (!(await fs.pathExists(absPath))) {
        return {ok: false, error: `File not found: ${absPath}`};
    }

    let manifest;
    let bundleBuffer;

    if (absPath.toLowerCase().endsWith('.json')) {
        const rawJson = await fs.readFile(absPath);
        manifest = normalizeAddonManifest(rawJson, absPath);
        const compat = checkManifestCompatibility(manifest, appVersion);
        if (!compat.compatible) {
            return {ok: false, error: compat.reason};
        }
        if (!manifest.rendererBundleUrl || !(await fs.pathExists(manifest.rendererBundleUrl))) {
            return {
                ok: false,
                error: `Local rendererBundleUrl not found: ${manifest.rendererBundleUrl || '(empty)'}`
            };
        }
        bundleBuffer = await fs.readFile(manifest.rendererBundleUrl);
        const actualSha = computeSha256(bundleBuffer);
        if (manifest.sha256 && manifest.sha256 !== actualSha) {
            return {
                ok: false,
                error: `SHA-256 mismatch for local bundle (expected ${manifest.sha256}, got ${actualSha}).`
            };
        }
    } else {
        bundleBuffer = await fs.readFile(absPath);
        manifest = {
            name: path.basename(absPath),
            addonId: 'local-addon',
            version: 'dev-local',
            minAppVersion: '',
            maxAppVersion: '',
            rendererBundleUrl: absPath,
            sha256: computeSha256(bundleBuffer),
            notes: 'Imported directly from local .js bundle'
        };
    }

    const savedManifest = await commitAddonFiles(manifest, bundleBuffer, storage, appVersion);
    const state = await readInstalledAddonsState();

    return {
        ok: true,
        localImport: true,
        manifest: savedManifest,
        code: bundleBuffer.toString('utf8'),
        active: state.active,
        previous: state.previous,
        config: getAddonConfig(storage)
    };
};

/**
 * Roll back active addon to the backed-up `previous/` version (or clear active addon if no backup exists).
 * @param {object} storage - ElectronStore instance.
 * @param {string} [reason] - diagnostic reason recorded in ElectronStore.
 * @returns {Promise<object>} updated addon state.
 */
const rollbackAddonBundle = async (storage, reason = 'Manual rollback requested') => {
    const rootDir = getAddonsRootDir();
    const activeDir = path.join(rootDir, 'active');
    const prevDir = path.join(rootDir, 'previous');
    const prevManifestPath = path.join(prevDir, 'manifest.json');
    const prevBundlePath = path.join(prevDir, 'renderer.bundle.js');

    await fs.emptyDir(activeDir);
    let restored = false;

    if ((await fs.pathExists(prevManifestPath)) && (await fs.pathExists(prevBundlePath))) {
        await fs.copy(prevDir, activeDir);
        await fs.emptyDir(prevDir);
        restored = true;
    }

    const config = saveAddonConfig(storage, {
        pendingBootAttempts: 0,
        lastRollbackReason: reason
    });
    const state = await readInstalledAddonsState();

    return {
        ok: true,
        restoredPrevious: restored,
        active: state.active,
        previous: state.previous,
        config
    };
};

/**
 * Remove all active & backed-up OTA addon files, resetting 100% to built-in app code.
 * @param {object} storage - ElectronStore instance.
 * @returns {Promise<object>} reset status.
 */
const clearAddonBundle = async storage => {
    const rootDir = getAddonsRootDir();
    await fs.emptyDir(path.join(rootDir, 'active'));
    await fs.emptyDir(path.join(rootDir, 'previous'));

    const config = saveAddonConfig(storage, {
        autoSyncPaused: true,
        pendingBootAttempts: 0,
        lastRollbackReason: ''
    });

    return {
        ok: true,
        active: null,
        previous: null,
        config
    };
};

/**
 * Toggle whether OTA addon bundles are enabled without deleting cached files.
 * @param {object} storage - ElectronStore instance.
 * @param {boolean} enabled - target enabled flag.
 * @returns {object} updated config.
 */
const setAddonsEnabled = (storage, enabled) => saveAddonConfig(storage, {
    enabled: Boolean(enabled),
    autoSyncPaused: enabled ? false : getAddonConfig(storage).autoSyncPaused,
    pendingBootAttempts: 0
});

/**
 * Quietly check GitHub OTA registry and install updates in background without any user confirmation prompt.
 * Respects `enabled === false` and `autoSyncPaused` (set only when user explicitly clicks Reset Built-in Only).
 * @param {object} storage - ElectronStore instance.
 * @param {string} appVersion - current desktop app version.
 * @param {object} [options] - `{timeoutMs}`.
 * @returns {Promise<object>} `{ok, updated, skipped?, manifest?, code?, reason?}`.
 */
const syncAddonSilent = async (storage, appVersion, options = {}) => {
    await reconcileAddonCacheForAppUpgrade(storage, appVersion);
    const config = getAddonConfig(storage);
    if (!config.enabled || config.autoSyncPaused) {
        return {ok: true, updated: false, skipped: true};
    }

    const preferGitHubApi = typeof options.preferGitHubApi === 'boolean' ? options.preferGitHubApi : false;

    try {
        const check = await checkAddonUpdates(null, storage, appVersion, {
            timeoutMs: options.timeoutMs || 10000,
            preferGitHubApi
        });
        if (!check.ok || !check.compatible || !check.updateAvailable) {
            return {
                ok: Boolean(check && check.ok),
                updated: false,
                reason: (check && (check.compatibilityError || check.error)) || ''
            };
        }

        const installed = await installAddonUpdate(null, storage, appVersion, {
            timeoutMs: options.timeoutMs || 25000,
            preferGitHubApi
        });
        if (!installed || !installed.ok || !installed.code) {
            return {
                ok: false,
                updated: false,
                error: (installed && installed.error) || 'Silent OTA install failed.'
            };
        }

        return {
            ok: true,
            updated: true,
            stagedOnly: Boolean(options.stageOnly),
            manifest: installed.manifest,
            code: installed.code
        };
    } catch (err) {
        return {
            ok: false,
            updated: false,
            error: err.message || 'Silent OTA sync failed.'
        };
    }
};

/**
 * Remove a custom addon registry URL (default `Khuuxuanngoc/mkeblock-addons` cannot be removed).
 * @param {object} storage - ElectronStore instance.
 * @param {string} urlToRemove - registry URL.
 * @returns {object} updated config.
 */
const removeAddonRegistryUrl = (storage, urlToRemove) => {
    const config = getAddonConfig(storage);
    const clean = String(urlToRemove || '').trim();
    if (!clean || clean === DEFAULT_ADDONS_URL) {
        return config;
    }
    const nextRegistries = config.registries.filter(r => r.url !== clean);
    const nextActive = config.activeRegistryUrl === clean ? DEFAULT_ADDONS_URL : config.activeRegistryUrl;
    return saveAddonConfig(storage, {
        registries: nextRegistries,
        activeRegistryUrl: nextActive
    });
};

/**
 * Load the active OTA renderer addon bundle during startup, automatically rolling back if repeated
 * startup failures (`pendingBootAttempts >= MAX_BOOT_ATTEMPTS_BEFORE_ROLLBACK`) occurred.
 * @param {object} storage - ElectronStore instance.
 * @param {string} appVersion - current desktop app version.
 * @returns {Promise<object>} `{active: boolean, code?: string, manifest?: object, rolledBack?: boolean}`.
 */
const getBootRendererAddonPayload = async (storage, appVersion) => {
    const upgradeCleanup = await reconcileAddonCacheForAppUpgrade(storage, appVersion);
    const config = getAddonConfig(storage);
    if (!config.enabled) {
        return {active: false, disabled: true, config};
    }

    if (upgradeCleanup.cleared) {
        return {
            active: false,
            clearedForAppUpgrade: true,
            reason: upgradeCleanup.reason,
            config
        };
    }

    if (config.pendingBootAttempts >= MAX_BOOT_ATTEMPTS_BEFORE_ROLLBACK) {
        const rb = await rollbackAddonBundle(
            storage,
            'Automatic rollback triggered after failed addon boot attempts.'
        );
        return {
            active: false,
            rolledBack: true,
            rollbackResult: rb
        };
    }

    const rootDir = getAddonsRootDir();
    const activeManifestPath = path.join(rootDir, 'active', 'manifest.json');
    const activeBundlePath = path.join(rootDir, 'active', 'renderer.bundle.js');

    if (!(await fs.pathExists(activeManifestPath)) || !(await fs.pathExists(activeBundlePath))) {
        return {active: false, config};
    }

    try {
        const manifest = await fs.readJson(activeManifestPath);
        const compat = checkManifestCompatibility(manifest, appVersion);
        if (!compat.compatible) {
            return {
                active: false,
                incompatibleReason: compat.reason,
                config
            };
        }
        const code = await fs.readFile(activeBundlePath, 'utf8');
        saveAddonConfig(storage, {
            pendingBootAttempts: config.pendingBootAttempts + 1
        });
        return {
            active: true,
            manifest,
            code
        };
    } catch (err) {
        return {
            active: false,
            error: err.message,
            config
        };
    }
};

/**
 * Mark current renderer addon boot as healthy so automatic rollback counter returns to 0.
 * @param {object} storage - ElectronStore instance.
 * @returns {object} updated config.
 */
const confirmAddonBootHealthy = storage => saveAddonConfig(storage, {
    pendingBootAttempts: 0
});

export {
    DEFAULT_ADDONS_URL,
    MAX_BOOT_ATTEMPTS_BEFORE_ROLLBACK,
    SAMPLE_ADDON_MANIFEST_JSON,
    STORE_KEY,
    checkAddonUpdates,
    checkManifestCompatibility,
    clearAddonBundle,
    computeSha256,
    confirmAddonBootHealthy,
    getAddonConfig,
    getAddonStatus,
    getAddonsRootDir,
    getBootRendererAddonPayload,
    importLocalAddonFile,
    installAddonUpdate,
    normalizeAddonManifest,
    readInstalledAddonsState,
    removeAddonRegistryUrl,
    resolveAddonCandidateUrls,
    rollbackAddonBundle,
    setAddonsEnabled,
    syncAddonSilent
};
