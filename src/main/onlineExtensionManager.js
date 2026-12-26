import {app} from 'electron';
import fs from 'fs-extra';
import path from 'path';
import {URL} from 'url';

import {isOfficialRegistryUrl} from '../common/developerAttribution';
import {
    importCustomExtensionFromFile,
    listCustomExtensions,
    saveExtensionOriginMetadata
} from './customExtensionsStore';
import {
    DEFAULT_REGISTRY_NAME,
    DEFAULT_REGISTRY_REPO,
    STORE_SCHEMA_VERSION,
    buildUpdatedCatalogCache,
    cacheImageFields,
    compareVersions,
    normalizeGitHubFileUrl,
    parseGitHubRepoUrl,
    readCachedCatalog,
    requestBuffer,
    requestFreshBuffer,
    resolveGitHubCandidateBranches,
    resolveStoredRegistries,
    resolveUrlRelative
} from './githubRegistryClient';

const DEFAULT_REGISTRY_URL =
    `https://raw.githubusercontent.com/${DEFAULT_REGISTRY_REPO}/main/registry.json`;

const STORE_KEY = 'onlineExtensions';

const SAMPLE_REGISTRY_JSON = JSON.stringify({
    name: 'MakerEDU Extensions',
    extensions: [
        {
            extensionId: 'mkl_vn',
            name: 'MakerEdu Hardware',
            version: '1.0.3',
            author: 'MakerEduVN',
            description: 'Hardware Extension by MakerEdu.vn',
            iconURL: 'icons/mkl_vn.jpg',
            downloadUrl: 'extensions/mkl_vn_010003.zip',
            tags: ['sensor', 'actuator'],
            supportDevice: ['arduinoUno', 'makerEduUnoPlus'],
            versions: [
                {
                    version: '1.0.3',
                    downloadUrl: 'extensions/mkl_vn_010003.zip',
                    notes: 'Latest MKEBlock package'
                },
                {
                    version: '1.0.2',
                    downloadUrl: 'extensions/mkl_vn.mext',
                    notes: 'Previous stable mext package'
                }
            ]
        }
    ]
}, null, 2);

/**
 * Load persisted online extension registry settings, ensuring the default repo is present.
 * @param {object} storage - ElectronStore instance.
 * @returns {{registries: Array.<object>, activeRegistryUrl: string}} normalized settings.
 */
const getOnlineExtensionConfig = storage => {
    const saved = storage ? storage.get(STORE_KEY) : null;
    const {registries, activeRegistryUrl, migrated} = resolveStoredRegistries(
        saved,
        DEFAULT_REGISTRY_URL,
        DEFAULT_REGISTRY_NAME
    );

    if (migrated && storage) {
        storage.set(STORE_KEY, Object.assign({}, saved, {
            schemaVersion: STORE_SCHEMA_VERSION,
            registries,
            activeRegistryUrl
        }));
    }

    return {
        registries,
        activeRegistryUrl
    };
};

/**
 * Save online registry settings in ElectronStore.
 * @param {object} storage - ElectronStore instance.
 * @param {object} nextConfig - `{registries, activeRegistryUrl}`.
 * @returns {{registries: Array.<object>, activeRegistryUrl: string}} saved config.
 */
const saveOnlineExtensionConfig = (storage, nextConfig) => {
    if (storage) {
        const currentRaw = storage.get(STORE_KEY);
        storage.set(STORE_KEY, {
            schemaVersion: STORE_SCHEMA_VERSION,
            registries: nextConfig.registries,
            activeRegistryUrl: nextConfig.activeRegistryUrl,
            cachedCatalogs: nextConfig.cachedCatalogs || (currentRaw && currentRaw.cachedCatalogs) || {}
        });
    }
    return getOnlineExtensionConfig(storage);
};

/**
 * Register and activate a registry URL in ElectronStore.
 * @param {object} storage - ElectronStore instance.
 * @param {string} registryUrl - registry JSON URL.
 * @param {string} [displayName] - optional human-friendly label.
 * @returns {{registries: Array.<object>, activeRegistryUrl: string}} updated config.
 */
const addOrActivateRegistry = (storage, registryUrl, displayName) => {
    const current = getOnlineExtensionConfig(storage);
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
            isDefault: cleanUrl === DEFAULT_REGISTRY_URL
        });
    }

    return saveOnlineExtensionConfig(storage, {
        registries: current.registries,
        activeRegistryUrl: cleanUrl
    });
};

/**
 * Remove a user-added registry URL (default registry cannot be removed).
 * @param {object} storage - ElectronStore instance.
 * @param {string} registryUrl - registry URL to remove.
 * @returns {{registries: Array.<object>, activeRegistryUrl: string}} updated config.
 */
const removeRegistryUrl = (storage, registryUrl) => {
    const current = getOnlineExtensionConfig(storage);
    const filtered = current.registries.filter(item => item.isDefault || item.url !== registryUrl);
    const nextActive = filtered.some(item => item.url === current.activeRegistryUrl) ?
        current.activeRegistryUrl :
        DEFAULT_REGISTRY_URL;

    return saveOnlineExtensionConfig(storage, {
        registries: filtered,
        activeRegistryUrl: nextActive
    });
};

/**
 * Fetch and parse a registry JSON document from a direct URL or GitHub repo URL.
 * @param {string} rawUrl - registry JSON URL or GitHub repo URL.
 * @returns {Promise<object>} parsed registry payload.
 */
const fetchRawRegistryDocument = async rawUrl => {
    const cleanUrl = normalizeGitHubFileUrl(rawUrl);
    const repoInfo = parseGitHubRepoUrl(cleanUrl);
    if (repoInfo) {
        const branches = repoInfo.branch ?
            [repoInfo.branch] :
            await resolveGitHubCandidateBranches(repoInfo.owner, repoInfo.repo);
        const candidates = [];
        branches.forEach(branch => {
            candidates.push(`https://raw.githubusercontent.com/${repoInfo.owner}/${repoInfo.repo}/${branch}/registry.json`);
            candidates.push(
                `https://raw.githubusercontent.com/${repoInfo.owner}/${repoInfo.repo}/${branch}/extensions.json`
            );
        });

        let sawHttpResponse = false;
        let lastNetworkError = null;
        for (const candidateUrl of candidates) {
            try {
                const res = await requestFreshBuffer(candidateUrl, {preferGitHubApi: true});
                sawHttpResponse = true;
                if (res.statusCode === 200) {
                    const parsed = JSON.parse(res.buffer.toString('utf8'));
                    const rawList = Array.isArray(parsed) ?
                        parsed :
                        (parsed && Array.isArray(parsed.extensions) ? parsed.extensions : null);
                    if (rawList) {
                        return {
                            ok: true,
                            registryUrl: res.finalUrl,
                            registryName: (parsed && !Array.isArray(parsed) && parsed.name) ?
                                String(parsed.name) :
                                `${repoInfo.owner}/${repoInfo.repo}`,
                            extensions: rawList
                        };
                    }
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
            registryUrl: `https://raw.githubusercontent.com/${repoInfo.owner}/${repoInfo.repo}/${branches[0]}/registry.json`,
            registryName: `${repoInfo.owner}/${repoInfo.repo}`,
            extensions: [],
            error: `Repository "${repoInfo.owner}/${repoInfo.repo}" does not have a registry.json file yet.`
        };
    }

    const res = await requestFreshBuffer(cleanUrl, {preferGitHubApi: true});
    if (res.statusCode !== 200) {
        const rawPattern =
            /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(registry|extensions)\.json$/i;
        const rawMatch = rawPattern.exec(cleanUrl);
        if (res.statusCode === 404 && rawMatch) {
            const owner = rawMatch[1];
            const repo = rawMatch[2];
            const fallbackResult = await fetchRawRegistryDocument(`${owner}/${repo}`);
            if (fallbackResult.ok) {
                return fallbackResult;
            }
            return {
                ok: false,
                notInitialized: true,
                repoUrl: `https://github.com/${owner}/${repo}`,
                registryUrl: cleanUrl,
                registryName: `${owner}/${repo}`,
                extensions: [],
                error: `HTTP 404: registry.json was not found in "${owner}/${repo}".`
            };
        }
        throw new Error(`Failed to fetch registry (HTTP ${res.statusCode}): ${cleanUrl}`);
    }

    let parsed;
    try {
        parsed = JSON.parse(res.buffer.toString('utf8'));
    } catch (err) {
        throw new Error(`Invalid JSON in registry (${cleanUrl}): ${err.message}`);
    }

    const rawList = Array.isArray(parsed) ?
        parsed :
        (parsed && Array.isArray(parsed.extensions) ? parsed.extensions : null);
    if (!rawList) {
        throw new Error('Registry JSON must be an array or an object with an "extensions" array.');
    }

    return {
        ok: true,
        registryUrl: res.finalUrl,
        registryName: (parsed && !Array.isArray(parsed) && parsed.name) ? String(parsed.name) : cleanUrl,
        extensions: rawList
    };
};

/**
 * Resolve a raw extension download field (GitHub repo or archive URL/path) against a registry base URL.
 * @param {string} downloadRaw - raw URL, GitHub `owner/repo`, or relative path.
 * @param {string} baseUrl - base registry URL.
 * @returns {string} resolved download URL or empty string.
 */
const resolveExtensionDownloadTarget = (downloadRaw, baseUrl) => {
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
 * Normalize and sort available versions (`versions[]` + top-level fallback) for a registry item.
 * @param {object} item - raw registry extension entry.
 * @param {string} baseUrl - registry base URL.
 * @param {?string} installedVersion - currently installed version on disk, if any.
 * @returns {Array.<{version: string, downloadUrl: string, notes: string, cmpToInstalled: number}>}
 * descending list of version entries.
 */
const normalizeVersionEntries = (item, baseUrl, installedVersion) => {
    const versionMap = new Map();
    const rawVersions = Array.isArray(item.versions) ? item.versions : [];

    rawVersions.forEach(entry => {
        if (!entry || typeof entry !== 'object') {
            return;
        }
        const ver = String(entry.version || '').trim();
        const url = resolveExtensionDownloadTarget(
            entry.downloadUrl || entry.url || entry.mextUrl || entry.zipUrl || entry.repo || '',
            baseUrl
        );
        if (ver && url && !versionMap.has(ver)) {
            versionMap.set(ver, {
                version: ver,
                downloadUrl: url,
                notes: String(entry.notes || entry.changelog || '').trim()
            });
        }
    });

    const topUrl = resolveExtensionDownloadTarget(
        item.downloadUrl || item.url || item.mextUrl || item.zipUrl || item.repo || '',
        baseUrl
    );
    const firstListedVer = rawVersions[0] && rawVersions[0].version;
    const topVersion = String(item.version || firstListedVer || '1.0.0').trim();
    if (topVersion && topUrl && !versionMap.has(topVersion)) {
        versionMap.set(topVersion, {
            version: topVersion,
            downloadUrl: topUrl,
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
 * Annotate registry extension items with local installation and update status.
 * @param {Array.<object>} rawItems - raw registry items.
 * @param {string} baseUrl - registry base URL for relative paths.
 * @param {string} [locale] - active UI locale.
 * @returns {Array.<object>} normalized extension items.
 */
const normalizeRegistryItems = (rawItems, baseUrl, locale = 'en') => {
    const allowBuyUrl = String(baseUrl || '').trim() === DEFAULT_REGISTRY_URL;
    const {extensions: installedList} = listCustomExtensions(locale);
    const installedById = new Map();
    installedList.forEach(item => {
        installedById.set(item.extensionId, item);
    });

    return rawItems
        .filter(item => item && typeof item === 'object')
        .map((item, idx) => {
            const extensionId = String(item.extensionId || item.id || `online_ext_${idx + 1}`).trim();
            const resolvedIconUrl = resolveUrlRelative(item.iconURL || item.iconUrl || item.icon || '', baseUrl);
            const installedExt = installedById.get(extensionId) || null;
            const installedVersion = installedExt ? String(installedExt.version || '0.0.1') : null;
            const versions = normalizeVersionEntries(item, baseUrl, installedVersion);
            const latestEntry = versions[0] || null;
            const remoteVersion = latestEntry ? latestEntry.version : String(item.version || '1.0.0');
            const resolvedDownloadUrl = latestEntry ? latestEntry.downloadUrl : '';
            const hasUpdate = Boolean(
                installedExt && compareVersions(remoteVersion, installedVersion) > 0
            );

            return {
                extensionId,
                name: String(item.name || extensionId),
                version: remoteVersion,
                author: String(item.author || ''),
                description: String(item.description || ''),
                iconURL: resolvedIconUrl,
                learnMore: typeof item.learnMore === 'string' ? item.learnMore.trim() : '',
                helpLink: typeof item.helpLink === 'string' ? item.helpLink.trim() : '',
                buyUrl: allowBuyUrl ? String(item.buyUrl || item.buyLink || '').trim() : '',
                downloadUrl: resolvedDownloadUrl,
                versions,
                tags: Array.isArray(item.tags) ? item.tags.map(t => String(t).toLowerCase()) : ['custom'],
                supportDevice: Array.isArray(item.supportDevice) && item.supportDevice.length > 0 ?
                    item.supportDevice.slice() :
                    ['*'],
                developerOrigin: isOfficialRegistryUrl(baseUrl) ? 'official' : 'third-party',
                sourceRegistryUrl: baseUrl,
                isInstalled: Boolean(installedExt),
                installedVersion,
                hasUpdate
            };
        })
        .filter(item => Boolean(item.downloadUrl));
};

/**
 * Fetch an online registry and compare its extensions against locally installed custom extensions.
 * @param {string} registryUrl - registry JSON URL or GitHub repo URL.
 * @param {object} storage - ElectronStore instance.
 * @param {string} [locale] - active UI locale.
 * @returns {Promise<object>} registry result with normalized items and saved config.
 */
const fetchOnlineRegistry = async (registryUrl, storage, locale = 'en') => {
    const config = getOnlineExtensionConfig(storage);
    const targetUrl = (registryUrl && registryUrl.trim()) || config.activeRegistryUrl || DEFAULT_REGISTRY_URL;

    let fetched = null;
    let fetchError = null;
    try {
        fetched = await fetchRawRegistryDocument(targetUrl);
    } catch (err) {
        fetchError = err;
    }

    if (fetchError || !fetched || !fetched.ok) {
        const isNotInit = Boolean(fetched && fetched.notInitialized);
        if (!isNotInit) {
            const cached = readCachedCatalog(storage, STORE_KEY, [
                targetUrl,
                fetched && fetched.registryUrl
            ]);
            if (cached) {
                const offlineReason = fetchError ?
                    fetchError.message :
                    ((fetched && fetched.error) || 'Network unavailable');
                const cachedUrl = cached.registryUrl || targetUrl;
                return {
                    ok: true,
                    offline: true,
                    offlineReason,
                    cachedAt: cached.updatedAt || null,
                    isOfficialRegistry: cachedUrl === DEFAULT_REGISTRY_URL,
                    registryUrl: cachedUrl,
                    registryName: cached.registryName || targetUrl,
                    extensions: normalizeRegistryItems(cached.items || [], cachedUrl, locale),
                    sampleRegistryJson: SAMPLE_REGISTRY_JSON,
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
            sampleRegistryJson: SAMPLE_REGISTRY_JSON,
            extensions: [],
            config,
            error: fetchError ? fetchError.message : ((fetched && fetched.error) || 'Failed to load registry.')
        };
    }

    const cachedExtensions = fetched.extensions.map(item => {
        if (!item || typeof item !== 'object') {
            return item;
        }
        const clone = Object.assign({}, item);
        const resolvedIcon = resolveUrlRelative(item.iconURL || item.iconUrl || item.icon || '', fetched.registryUrl);
        if (resolvedIcon) {
            clone.iconURL = resolvedIcon;
        }
        return clone;
    });
    await cacheImageFields(cachedExtensions, ['iconURL']);

    const nextCatalogCache = buildUpdatedCatalogCache(storage, STORE_KEY, [targetUrl, fetched.registryUrl], {
        registryUrl: fetched.registryUrl,
        registryName: fetched.registryName,
        items: cachedExtensions
    });

    let updatedConfig = addOrActivateRegistry(storage, fetched.registryUrl, fetched.registryName);
    updatedConfig = saveOnlineExtensionConfig(storage, {
        registries: updatedConfig.registries,
        activeRegistryUrl: updatedConfig.activeRegistryUrl,
        cachedCatalogs: nextCatalogCache
    });
    const extensions = normalizeRegistryItems(cachedExtensions, fetched.registryUrl, locale);

    return {
        ok: true,
        isOfficialRegistry: fetched.registryUrl === DEFAULT_REGISTRY_URL,
        registryUrl: fetched.registryUrl,
        registryName: fetched.registryName,
        extensions,
        sampleRegistryJson: SAMPLE_REGISTRY_JSON,
        config: updatedConfig
    };
};

/**
 * Infer archive extension (`.mext` or `.zip`) from URL, HTTP headers, or archive bytes.
 * @param {string} sourceUrl - download URL.
 * @param {object} headers - HTTP response headers.
 * @param {string} [fallbackExt] - fallback extension if headers/URL omit it.
 * @returns {string} `.mext` or `.zip`.
 */
const inferArchiveExtension = (sourceUrl, headers, fallbackExt = '.zip') => {
    const disposition = String((headers && headers['content-disposition']) || '');
    const dispMatch = /filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i.exec(disposition);
    if (dispMatch && dispMatch[1]) {
        const extFromDisp = path.extname(dispMatch[1].trim()).toLowerCase();
        if (extFromDisp === '.mext' || extFromDisp === '.zip') {
            return extFromDisp;
        }
    }

    try {
        const parsed = new URL(sourceUrl);
        const extFromUrl = path.extname(parsed.pathname).toLowerCase();
        if (extFromUrl === '.mext' || extFromUrl === '.zip') {
            return extFromUrl;
        }
    } catch (_) {
        // Ignore URL parse issues
    }

    return fallbackExt;
};

/**
 * Download an `.mext` or `.zip` archive from a URL and import it into `<userData>/custom-extensions`.
 * @param {string} archiveUrl - direct download URL to `.zip` or `.mext`.
 * @param {string} [locale] - active UI locale.
 * @param {string} [fallbackExt] - fallback file extension.
 * @returns {Promise<{ok: boolean, imported: Array.<object>, extensions: Array.<object>, extensionsDir: string}>}
 * import result.
 */
const downloadAndImportArchiveUrl = async (archiveUrl, locale = 'en', fallbackExt = '.zip') => {
    const normalizedUrl = normalizeGitHubFileUrl(archiveUrl);
    const res = await requestFreshBuffer(normalizedUrl, {fallbackGitHubApiOn404: true});
    if (res.statusCode !== 200) {
        throw new Error(`Failed to download extension archive (HTTP ${res.statusCode}): ${normalizedUrl}`);
    }

    const extName = inferArchiveExtension(res.finalUrl || archiveUrl, res.headers, fallbackExt);
    const tempFile = path.join(
        app.getPath('temp'),
        `openblock-online-ext-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2, 8)}${extName}`
    );

    try {
        fs.writeFileSync(tempFile, res.buffer);
        return await importCustomExtensionFromFile(tempFile, locale);
    } finally {
        fs.removeSync(tempFile);
    }
};

/**
 * Install an extension from a GitHub repository (index.js repo or latest release asset) or load its registry.json.
 * @param {object} repoInfo - parsed `{owner, repo, branch, repoUrl}`.
 * @param {object} storage - ElectronStore instance.
 * @param {string} [locale] - active UI locale.
 * @param {boolean} [preferArchiveOnly] - when true, install archive even if registry.json exists.
 * @returns {Promise<object>} install or registry load result.
 */
const resolveGitHubRepoSource = async (repoInfo, storage, locale = 'en', preferArchiveOnly = false) => {
    const branches = repoInfo.branch ?
        [repoInfo.branch] :
        await resolveGitHubCandidateBranches(repoInfo.owner, repoInfo.repo);

    if (!preferArchiveOnly) {
        const registryCheck = await fetchRawRegistryDocument(repoInfo.repoUrl);
        if (registryCheck.ok) {
            const config = addOrActivateRegistry(storage, registryCheck.registryUrl, registryCheck.registryName);
            const extensions = normalizeRegistryItems(registryCheck.extensions, registryCheck.registryUrl, locale);
            return {
                ok: true,
                action: 'loaded_registry',
                registryUrl: registryCheck.registryUrl,
                registryName: registryCheck.registryName,
                extensions,
                config
            };
        }
    }

    for (const branch of branches) {
        const indexCheckUrl =
            `https://raw.githubusercontent.com/${repoInfo.owner}/${repoInfo.repo}/${branch}/index.js`;
        try {
            const indexRes = await requestBuffer(indexCheckUrl, {timeoutMs: 10000});
            if (indexRes.statusCode === 200) {
                const archiveUrl =
                    `https://codeload.github.com/${repoInfo.owner}/${repoInfo.repo}/zip/refs/heads/${branch}`;
                const importRes = await downloadAndImportArchiveUrl(archiveUrl, locale, '.zip');
                return Object.assign({action: 'installed', sourceUrl: repoInfo.repoUrl}, importRes);
            }
        } catch (_) {
            // Try next branch or release asset
        }
    }

    try {
        const releaseRes = await requestBuffer(
            `https://api.github.com/repos/${repoInfo.owner}/${repoInfo.repo}/releases/latest`,
            {headers: {Accept: 'application/vnd.github+json'}, timeoutMs: 10000}
        );
        if (releaseRes.statusCode === 200) {
            const releaseJson = JSON.parse(releaseRes.buffer.toString('utf8'));
            const assets = Array.isArray(releaseJson && releaseJson.assets) ? releaseJson.assets : [];
            const extAsset = assets.find(asset => /\.(mext|zip)$/i.test(String(asset.name || '')));
            if (extAsset && extAsset.browser_download_url) {
                const importRes = await downloadAndImportArchiveUrl(
                    extAsset.browser_download_url,
                    locale,
                    path.extname(extAsset.name).toLowerCase() || '.zip'
                );
                return Object.assign({action: 'installed', sourceUrl: extAsset.browser_download_url}, importRes);
            }
        }
    } catch (_) {
        // Fall through to informative error
    }

    throw new Error(
        `No registry.json, extension index.js, or .mext/.zip release asset found in ${repoInfo.repoUrl}.`
    );
};

/**
 * Install an extension from a registry entry (`downloadUrl` may be `.mext`, `.zip`, or GitHub repo).
 * @param {object} payload - `{downloadUrl, registryUrl}`.
 * @param {object} storage - ElectronStore instance.
 * @param {string} [locale] - active UI locale.
 * @returns {Promise<object>} install result with refreshed registry list when available.
 */
const installOnlineExtension = async (payload, storage, locale = 'en') => {
    const rawTarget = String((payload && payload.downloadUrl) || '').trim();
    if (!rawTarget) {
        throw new Error('Extension downloadUrl is required.');
    }

    const repoInfo = parseGitHubRepoUrl(rawTarget);
    let importResult;
    if (repoInfo) {
        importResult = await resolveGitHubRepoSource(repoInfo, storage, locale, true);
    } else {
        importResult = await downloadAndImportArchiveUrl(rawTarget, locale, '.zip');
    }

    const sourceRegUrl = (payload && (payload.registryUrl || payload.sourceRegistryUrl)) || rawTarget;
    const devOrigin = isOfficialRegistryUrl(sourceRegUrl) ? 'official' : 'third-party';
    if (importResult && Array.isArray(importResult.imported)) {
        importResult.imported.forEach(item => {
            if (item && item.extDir) {
                saveExtensionOriginMetadata(item.extDir, {
                    developerOrigin: devOrigin,
                    sourceRegistryUrl: sourceRegUrl
                });
            }
        });
        const refreshedLocal = listCustomExtensions(locale);
        importResult.extensions = refreshedLocal.extensions;
    }

    let refreshedRegistry = null;
    if (payload && payload.registryUrl) {
        try {
            refreshedRegistry = await fetchOnlineRegistry(payload.registryUrl, storage, locale);
        } catch (_) {
            refreshedRegistry = null;
        }
    }

    return Object.assign({}, importResult, {
        action: 'installed',
        registry: refreshedRegistry
    });
};

/**
 * MakeCode-style entrypoint: accept a GitHub repo URL (`owner/repo` or `https://github.com/owner/repo`),
 * a direct `.mext`/`.zip` URL, or a `registry.json` URL and either install or load the registry.
 * @param {string} rawUrl - user-supplied URL or `owner/repo` string.
 * @param {object} storage - ElectronStore instance.
 * @param {string} [locale] - active UI locale.
 * @returns {Promise<object>} `{ok, action: 'installed'|'loaded_registry', ...}`.
 */
const installOrLoadFromUrl = async (rawUrl, storage, locale = 'en') => {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) {
        throw new Error('Please enter an extension URL or GitHub repository.');
    }

    const repoInfo = parseGitHubRepoUrl(trimmed);
    if (repoInfo) {
        return resolveGitHubRepoSource(repoInfo, storage, locale, false);
    }

    const normalizedUrl = normalizeGitHubFileUrl(trimmed);
    const parsed = new URL(normalizedUrl);
    const lowerPath = parsed.pathname.toLowerCase();
    if (lowerPath.endsWith('.json')) {
        const registry = await fetchOnlineRegistry(normalizedUrl, storage, locale);
        if (!registry.ok) {
            throw new Error(registry.error || `Could not load registry from ${normalizedUrl}`);
        }
        return {
            ok: true,
            action: 'loaded_registry',
            isOfficialRegistry: Boolean(registry.isOfficialRegistry),
            registryUrl: registry.registryUrl,
            registryName: registry.registryName,
            extensions: registry.extensions,
            config: registry.config
        };
    }

    const importRes = await downloadAndImportArchiveUrl(normalizedUrl, locale, '.zip');
    return Object.assign({action: 'installed', sourceUrl: normalizedUrl}, importRes);
};

/**
 * Collect approved `buyUrl` links exclusively from the official default extension registry (`makereduvn`).
 * @param {object} storage - ElectronStore instance.
 * @returns {object} map of `{[extensionId]: buyUrl}`.
 */
const getOfficialExtensionBuyUrls = storage => {
    const buyMap = {};
    const cachedOfficial = readCachedCatalog(storage, STORE_KEY, [DEFAULT_REGISTRY_URL]);
    if (cachedOfficial && Array.isArray(cachedOfficial.items)) {
        cachedOfficial.items.forEach(item => {
            if (!item || typeof item !== 'object') {
                return;
            }
            const extId = String(item.extensionId || item.id || '').trim();
            const rawBuy = String(item.buyUrl || item.buyLink || '').trim();
            if (extId && rawBuy && /^https?:\/\//i.test(rawBuy)) {
                buyMap[extId] = rawBuy;
            }
        });
    }
    return buyMap;
};

export {
    DEFAULT_REGISTRY_NAME,
    DEFAULT_REGISTRY_REPO,
    DEFAULT_REGISTRY_URL,
    SAMPLE_REGISTRY_JSON,
    addOrActivateRegistry,
    compareVersions,
    fetchOnlineRegistry,
    getOfficialExtensionBuyUrls,
    getOnlineExtensionConfig,
    installOnlineExtension,
    installOrLoadFromUrl,
    parseGitHubRepoUrl,
    removeRegistryUrl
};
