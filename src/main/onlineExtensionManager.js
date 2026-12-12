import {app} from 'electron';
import fs from 'fs-extra';
import http from 'http';
import https from 'https';
import path from 'path';
import {URL} from 'url';

import {
    importCustomExtensionFromFile,
    listCustomExtensions
} from './customExtensionsStore';

const DEFAULT_REGISTRY_REPO = 'Khuuxuanngoc/OpenBlock_Mangager';
const DEFAULT_REGISTRY_NAME = 'Khuuxuanngoc / OpenBlock_Mangager';
const DEFAULT_REGISTRY_URL =
    `https://raw.githubusercontent.com/${DEFAULT_REGISTRY_REPO}/main/registry.json`;

const STORE_KEY = 'onlineExtensions';
const REQUEST_TIMEOUT_MS = 20000;
const MAX_REDIRECTS = 8;
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;

const SAMPLE_REGISTRY_JSON = JSON.stringify({
    name: 'OpenBlock_Mangager Extensions',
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
                    notes: 'Latest OpenBlock package'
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
 * Perform an HTTP/HTTPS GET request following redirects with timeout and size limits.
 * @param {string} targetUrl - HTTP or HTTPS URL.
 * @param {object} [options] - optional headers, timeoutMs, maxBytes, redirectCount.
 * @returns {Promise<{statusCode: number, headers: object, finalUrl: string, buffer: Buffer}>} response data.
 */
const requestBuffer = (targetUrl, options = {}) => new Promise((resolve, reject) => {
    const redirectCount = options.redirectCount || 0;
    const timeoutMs = options.timeoutMs || REQUEST_TIMEOUT_MS;
    const maxBytes = options.maxBytes || MAX_DOWNLOAD_BYTES;

    let parsed;
    try {
        parsed = new URL(targetUrl);
    } catch (err) {
        reject(new Error(`Invalid URL: ${targetUrl}`));
        return;
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        reject(new Error(`Unsupported URL protocol "${parsed.protocol}". Only http/https are allowed.`));
        return;
    }

    const client = parsed.protocol === 'https:' ? https : http;
    const reqOptions = {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        path: `${parsed.pathname}${parsed.search}`,
        headers: Object.assign({
            'User-Agent': 'OpenBlockDesktop-ExtensionManager/1.0',
            'Accept': '*/*',
            'Cache-Control': 'no-cache',
            'Pragma': 'no-cache'
        }, options.headers || {})
    };
    if (parsed.port) {
        reqOptions.port = parsed.port;
    }
    const req = client.get(reqOptions, res => {
        const statusCode = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(statusCode) && res.headers.location) {
            res.resume();
            if (redirectCount >= MAX_REDIRECTS) {
                reject(new Error(`Too many redirects while fetching ${targetUrl}`));
                return;
            }
            const nextUrl = new URL(res.headers.location, parsed).toString();
            requestBuffer(nextUrl, Object.assign({}, options, {redirectCount: redirectCount + 1}))
                .then(resolve, reject);
            return;
        }

        const chunks = [];
        let totalLength = 0;
        let settled = false;

        res.on('data', chunk => {
            totalLength += chunk.length;
            if (totalLength > maxBytes) {
                settled = true;
                req.destroy();
                reject(new Error(`Download exceeded maximum allowed size (${Math.round(maxBytes / 1024 / 1024)} MB).`));
                return;
            }
            chunks.push(chunk);
        });

        res.on('end', () => {
            if (settled) {
                return;
            }
            resolve({
                statusCode,
                headers: res.headers || {},
                finalUrl: parsed.toString(),
                buffer: Buffer.concat(chunks)
            });
        });

        res.on('error', err => {
            if (!settled) {
                settled = true;
                reject(err);
            }
        });
    });

    req.setTimeout(timeoutMs, () => {
        req.destroy(new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s: ${targetUrl}`));
    });

    req.on('error', reject);
});

/**
 * Parse a `raw.githubusercontent.com` URL into owner, repo, branch, and file path.
 * @param {string} targetUrl - URL to inspect.
 * @returns {?{owner: string, repo: string, branch: string, filePath: string}} parsed components or null.
 */
const parseRawGitHubUrl = targetUrl => {
    const match = /^https?:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/?#]+)\/([^?#]+)/i.exec(
        String(targetUrl || '').trim()
    );
    if (!match) {
        return null;
    }
    return {
        owner: match[1],
        repo: match[2],
        branch: decodeURIComponent(match[3]),
        filePath: match[4]
    };
};

/**
 * Fetch raw file contents from GitHub Contents API (`Accept: application/vnd.github.raw`) to bypass
 * `raw.githubusercontent.com`'s 5-minute Fastly CDN cache immediately after a `git push`.
 * @param {{owner: string, repo: string, branch: string, filePath: string}} rawParts - parsed GitHub raw parts.
 * @param {string} cleanRawUrl - canonical `raw.githubusercontent.com` URL to preserve as `finalUrl`.
 * @returns {Promise<?object>} HTTP response object when API returns 200, or null on fallback.
 */
const fetchGitHubRawViaApi = async (rawParts, cleanRawUrl) => {
    try {
        const encodedPath = rawParts.filePath
            .split('/')
            .map(seg => encodeURIComponent(decodeURIComponent(seg)))
            .join('/');
        const apiUrl = `https://api.github.com/repos/${rawParts.owner}/${rawParts.repo}/contents/` +
            `${encodedPath}?ref=${encodeURIComponent(rawParts.branch)}`;
        const apiRes = await requestBuffer(apiUrl, {
            headers: {
                'Accept': 'application/vnd.github.raw',
                'Cache-Control': 'no-cache'
            },
            timeoutMs: 12000
        });
        if (apiRes.statusCode === 200) {
            return {
                statusCode: 200,
                headers: apiRes.headers,
                finalUrl: cleanRawUrl,
                buffer: apiRes.buffer
            };
        }
    } catch (_) {
        // Fall back to raw.githubusercontent.com when offline or API rate-limited
    }
    return null;
};

/**
 * Fetch a URL with cache-bypassing support for GitHub raw URLs.
 * @param {string} targetUrl - URL to fetch.
 * @param {object} [options] - `{preferGitHubApi?: boolean, fallbackGitHubApiOn404?: boolean}`.
 * @returns {Promise<{statusCode: number, headers: object, finalUrl: string, buffer: Buffer}>} response data.
 */
const requestFreshBuffer = async (targetUrl, options = {}) => {
    const cleanUrl = String(targetUrl || '').trim();
    const rawParts = parseRawGitHubUrl(cleanUrl);

    if (options.preferGitHubApi && rawParts) {
        const apiRes = await fetchGitHubRawViaApi(rawParts, cleanUrl);
        if (apiRes) {
            return apiRes;
        }
    }

    let requestUrl = cleanUrl;
    if (rawParts) {
        const sep = cleanUrl.indexOf('?') === -1 ? '?' : '&';
        requestUrl = `${cleanUrl}${sep}_t=${Date.now()}`;
    }

    const res = await requestBuffer(requestUrl, options);
    if (res.statusCode === 404 && options.fallbackGitHubApiOn404 && rawParts) {
        const apiRes = await fetchGitHubRawViaApi(rawParts, cleanUrl);
        if (apiRes) {
            return apiRes;
        }
    }
    return {
        statusCode: res.statusCode,
        headers: res.headers,
        finalUrl: rawParts ? cleanUrl : res.finalUrl,
        buffer: res.buffer
    };
};

/**
 * Compare two dotted version strings (e.g. `1.0.2` vs `v1.0.10`).
 * @param {string} versionA - first version string.
 * @param {string} versionB - second version string.
 * @returns {number} 1 if versionA > versionB, -1 if versionA < versionB, 0 if equal.
 */
const compareVersions = (versionA, versionB) => {
    const clean = val => String(val || '0.0.0')
        .trim()
        .replace(/^v/i, '')
        .split('-')[0]
        .split('.')
        .map(part => {
            const num = parseInt(part, 10);
            return Number.isNaN(num) ? 0 : num;
        });

    const aParts = clean(versionA);
    const bParts = clean(versionB);
    const maxLen = Math.max(aParts.length, bParts.length);

    for (let i = 0; i < maxLen; i++) {
        const aVal = aParts[i] || 0;
        const bVal = bParts[i] || 0;
        if (aVal > bVal) return 1;
        if (aVal < bVal) return -1;
    }
    return 0;
};

/**
 * Parse a MakeCode-style GitHub repository reference (`owner/repo`, `https://github.com/owner/repo.git`, etc.).
 * Returns null if the input points to a specific file (e.g. `.zip`, `.mext`, `raw.githubusercontent.com`).
 * @param {string} rawInput - URL or `owner/repo` shorthand.
 * @returns {?{owner: string, repo: string, branch: ?string, repoUrl: string}} parsed GitHub repo info or null.
 */
const parseGitHubRepoUrl = rawInput => {
    const trimmed = String(rawInput || '').trim();
    if (!trimmed) {
        return null;
    }

    const shortMatch = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(trimmed);
    if (shortMatch) {
        const owner = shortMatch[1];
        const repo = shortMatch[2];
        const isFileExt = /\.(mext|zip|json|js|png|jpg|jpeg|svg|gif)$/i.test(repo);
        if (!trimmed.startsWith('./') && !trimmed.startsWith('../') && !trimmed.startsWith('/') && !isFileExt) {
            return {
                owner,
                repo,
                branch: null,
                repoUrl: `https://github.com/${owner}/${repo}`
            };
        }
    }

    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch (_) {
        return null;
    }

    if (parsed.hostname.toLowerCase() !== 'github.com') {
        return null;
    }

    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length < 2) {
        return null;
    }

    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');

    if (parts.length === 2) {
        return {
            owner,
            repo,
            branch: null,
            repoUrl: `https://github.com/${owner}/${repo}`
        };
    }

    if (parts[2] === 'tree' && parts[3]) {
        return {
            owner,
            repo,
            branch: parts[3],
            repoUrl: `https://github.com/${owner}/${repo}`
        };
    }

    return null;
};

/**
 * Convert a GitHub `/blob/<branch>/<path>` web URL into its raw file download URL.
 * @param {string} rawUrl - input URL.
 * @returns {string} normalized download URL.
 */
const normalizeGitHubFileUrl = rawUrl => {
    const clean = String(rawUrl || '').trim();
    const blobMatch = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/i.exec(clean);
    if (blobMatch) {
        return `https://raw.githubusercontent.com/${blobMatch[1]}/${blobMatch[2]}/${blobMatch[3]}/${blobMatch[4]}`;
    }
    return clean;
};

/**
 * Resolve a relative or GitHub URL against a base URL.
 * @param {string} target - candidate URL or relative path.
 * @param {string} baseUrl - base registry URL.
 * @returns {?string} resolved URL or null.
 */
const resolveUrlRelative = (target, baseUrl) => {
    if (!target || typeof target !== 'string') {
        return null;
    }
    const clean = normalizeGitHubFileUrl(target.trim());
    if (!clean) {
        return null;
    }
    if (clean.startsWith('data:')) {
        return clean;
    }
    try {
        return new URL(clean, baseUrl).toString();
    } catch (_) {
        return clean;
    }
};

/**
 * Load persisted online registry settings, ensuring the default `Khuuxuanngoc/OpenBlock_Mangager` repo is present.
 * @param {object} storage - ElectronStore instance.
 * @returns {{registries: Array.<object>, activeRegistryUrl: string}} normalized settings.
 */
const getOnlineExtensionConfig = storage => {
    const saved = storage ? storage.get(STORE_KEY) : null;
    const savedList = Array.isArray(saved && saved.registries) ? saved.registries : [];

    const registryMap = new Map();
    registryMap.set(DEFAULT_REGISTRY_URL, {
        name: DEFAULT_REGISTRY_NAME,
        url: DEFAULT_REGISTRY_URL,
        isDefault: true
    });

    savedList.forEach(item => {
        if (!item || typeof item.url !== 'string' || !item.url.trim()) {
            return;
        }
        const cleanUrl = item.url.trim();
        if (!registryMap.has(cleanUrl)) {
            registryMap.set(cleanUrl, {
                name: String(item.name || cleanUrl),
                url: cleanUrl,
                isDefault: cleanUrl === DEFAULT_REGISTRY_URL
            });
        }
    });

    const registries = Array.from(registryMap.values());
    const active = (saved && typeof saved.activeRegistryUrl === 'string' && registryMap.has(saved.activeRegistryUrl)) ?
        saved.activeRegistryUrl :
        DEFAULT_REGISTRY_URL;

    return {
        registries,
        activeRegistryUrl: active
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
        storage.set(STORE_KEY, {
            registries: nextConfig.registries,
            activeRegistryUrl: nextConfig.activeRegistryUrl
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
 * Determine default branch name for a GitHub repository via GitHub API, falling back to `['main', 'master']`.
 * @param {string} owner - GitHub username/org.
 * @param {string} repo - GitHub repository name.
 * @returns {Promise<Array.<string>>} ordered candidate branches.
 */
const resolveGitHubCandidateBranches = async (owner, repo) => {
    try {
        const apiRes = await requestBuffer(`https://api.github.com/repos/${owner}/${repo}`, {
            headers: {Accept: 'application/vnd.github+json'},
            timeoutMs: 8000
        });
        if (apiRes.statusCode === 200) {
            const repoInfo = JSON.parse(apiRes.buffer.toString('utf8'));
            if (repoInfo && repoInfo.default_branch) {
                return Array.from(new Set([repoInfo.default_branch, 'main', 'master']));
            }
        }
    } catch (_) {
        // Fallback silently when offline or GitHub API rate-limited
    }
    return ['main', 'master'];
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

        for (const candidateUrl of candidates) {
            try {
                const res = await requestFreshBuffer(candidateUrl, {preferGitHubApi: true});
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
            } catch (_) {
                // Try next branch/filename candidate
            }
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
                downloadUrl: resolvedDownloadUrl,
                versions,
                tags: Array.isArray(item.tags) ? item.tags.map(t => String(t).toLowerCase()) : ['custom'],
                supportDevice: Array.isArray(item.supportDevice) && item.supportDevice.length > 0 ?
                    item.supportDevice.slice() :
                    ['*'],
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
    const fetched = await fetchRawRegistryDocument(targetUrl);

    if (!fetched.ok) {
        return {
            ok: false,
            notInitialized: Boolean(fetched.notInitialized),
            repoUrl: fetched.repoUrl || null,
            registryUrl: fetched.registryUrl,
            registryName: fetched.registryName,
            sampleRegistryJson: SAMPLE_REGISTRY_JSON,
            extensions: [],
            config,
            error: fetched.error
        };
    }

    const updatedConfig = addOrActivateRegistry(storage, fetched.registryUrl, fetched.registryName);
    const extensions = normalizeRegistryItems(fetched.extensions, fetched.registryUrl, locale);

    return {
        ok: true,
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
            registryUrl: registry.registryUrl,
            registryName: registry.registryName,
            extensions: registry.extensions,
            config: registry.config
        };
    }

    const importRes = await downloadAndImportArchiveUrl(normalizedUrl, locale, '.zip');
    return Object.assign({action: 'installed', sourceUrl: normalizedUrl}, importRes);
};

export {
    DEFAULT_REGISTRY_NAME,
    DEFAULT_REGISTRY_REPO,
    DEFAULT_REGISTRY_URL,
    SAMPLE_REGISTRY_JSON,
    compareVersions,
    fetchOnlineRegistry,
    getOnlineExtensionConfig,
    installOnlineExtension,
    installOrLoadFromUrl,
    parseGitHubRepoUrl,
    removeRegistryUrl
};
