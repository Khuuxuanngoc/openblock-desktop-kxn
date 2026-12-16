import http from 'http';
import https from 'https';
import {URL} from 'url';

const DEFAULT_REGISTRY_REPO = 'makereduvn/mkeblock-extensions';
const DEFAULT_REGISTRY_NAME = 'MakerEDU Extensions';
const DEFAULT_BOARDS_REPO = 'khuuxuanngoc/myBlockBoard';
const DEFAULT_BOARDS_NAME = 'MKEBlock Board Config';
const DEFAULT_TUTORIALS_REPO = 'Khuuxuanngoc/myBlockTutorial';
const DEFAULT_TUTORIALS_NAME = 'MKEBlock Tutorials';
const DEFAULT_ADDONS_REPO = 'Khuuxuanngoc/myBlockAddon';
const DEFAULT_ADDONS_NAME = 'myBlock Addons';
const STORE_SCHEMA_VERSION = 1;
const LEGACY_DEV_REGISTRY_PATTERN = /https:\/\/raw\.githubusercontent\.com\/Khuuxuanngoc\/OpenBlock_Mangager\//i;

const REQUEST_TIMEOUT_MS = 20000;
const MAX_REDIRECTS = 8;
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;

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
            'User-Agent': 'OpenBlockDesktop-Manager/1.0',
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
 * @param {number} [timeoutMs] - optional timeout override.
 * @returns {Promise<?object>} HTTP response object when API returns 200, or null on fallback.
 */
const fetchGitHubRawViaApi = async (rawParts, cleanRawUrl, timeoutMs = 12000) => {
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
            timeoutMs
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
 * @param {object} [options] - `{preferGitHubApi?: boolean, fallbackGitHubApiOn404?: boolean, timeoutMs?: number}`.
 * @returns {Promise<{statusCode: number, headers: object, finalUrl: string, buffer: Buffer}>} response data.
 */
const requestFreshBuffer = async (targetUrl, options = {}) => {
    const cleanUrl = String(targetUrl || '').trim();
    const rawParts = parseRawGitHubUrl(cleanUrl);

    if (options.preferGitHubApi && rawParts) {
        const apiRes = await fetchGitHubRawViaApi(rawParts, cleanUrl, options.timeoutMs || 12000);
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
        const apiRes = await fetchGitHubRawViaApi(rawParts, cleanUrl, options.timeoutMs || 12000);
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

const IMAGE_MIME_BY_EXT = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml'
};

/**
 * Determine MIME type for an image response using headers first, then URL extension.
 * @param {string} imageUrl - source URL.
 * @param {object} headers - HTTP response headers.
 * @returns {?string} MIME type or null when response is clearly non-image (e.g. HTML).
 */
const inferImageMimeType = (imageUrl, headers) => {
    const rawContentType = String((headers && headers['content-type']) || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
    if (rawContentType && rawContentType.startsWith('image/')) {
        return rawContentType;
    }
    if (rawContentType === 'text/html' || rawContentType === 'application/json') {
        return null;
    }

    const extMatch = /\.(png|jpe?g|gif|webp|svg)(?:[?#]|$)/i.exec(String(imageUrl || ''));
    if (extMatch) {
        return IMAGE_MIME_BY_EXT[`.${extMatch[1].toLowerCase()}`] || 'image/png';
    }
    return 'image/png';
};

/**
 * Download an image URL and return an inline base64 data URI for offline persistence.
 * Already-inlined `data:image/...` strings are returned unchanged; failures return null.
 * @param {string} imageUrl - remote HTTP/HTTPS image URL or data URI.
 * @param {object} [options] - `{timeoutMs?: number, maxBytes?: number}`.
 * @returns {Promise<?string>} base64 data URI or null when unavailable.
 */
const downloadImageAsDataUri = async (imageUrl, options = {}) => {
    if (!imageUrl || typeof imageUrl !== 'string') {
        return null;
    }
    const cleanUrl = imageUrl.trim();
    if (/^data:image\//i.test(cleanUrl)) {
        return cleanUrl;
    }
    if (!/^https?:\/\//i.test(cleanUrl)) {
        return null;
    }

    try {
        const res = await requestFreshBuffer(cleanUrl, {
            fallbackGitHubApiOn404: true,
            timeoutMs: options.timeoutMs || 8000,
            maxBytes: options.maxBytes || (2 * 1024 * 1024)
        });
        if (res.statusCode !== 200 || !res.buffer || res.buffer.length === 0) {
            return null;
        }
        const mimeType = inferImageMimeType(res.finalUrl || cleanUrl, res.headers);
        if (!mimeType) {
            return null;
        }
        return `data:${mimeType};base64,${res.buffer.toString('base64')}`;
    } catch (_) {
        return null;
    }
};

/**
 * Download and inline HTTP(S) image fields across a list of registry records in place.
 * Deduplicates identical URLs within the batch and preserves the original URL if offline.
 * @param {Array.<object>} records - objects containing image URL fields.
 * @param {Array.<string>} [fieldNames] - image property names to convert.
 * @param {number} [timeoutMs] - per-request timeout in ms.
 * @returns {Promise<Array.<object>>} same records array after inlining available images.
 */
const cacheImageFields = async (records, fieldNames = ['iconURL'], timeoutMs = 8000) => {
    if (!Array.isArray(records) || records.length === 0) {
        return records;
    }
    const urlPromises = new Map();
    const assignments = [];
    records.forEach(record => {
        if (!record || typeof record !== 'object') {
            return;
        }
        fieldNames.forEach(field => {
            const val = record[field];
            if (typeof val === 'string' && /^https?:\/\//i.test(val.trim())) {
                const cleanUrl = val.trim();
                assignments.push({record, field, url: cleanUrl});
                if (!urlPromises.has(cleanUrl)) {
                    urlPromises.set(cleanUrl, downloadImageAsDataUri(cleanUrl, {timeoutMs}));
                }
            }
        });
    });

    const resolvedByUrl = new Map();
    await Promise.all(Array.from(urlPromises.entries()).map(async ([url, promise]) => {
        resolvedByUrl.set(url, await promise);
    }));

    assignments.forEach(({record, field, url}) => {
        const dataUri = resolvedByUrl.get(url);
        if (dataUri) {
            record[field] = dataUri;
        }
    });
    return records;
};

/**
 * Look up a cached registry catalog by exact key, canonical URL, or GitHub `owner/repo` prefix.
 * @param {object} storage - ElectronStore instance.
 * @param {string} storeKey - top-level ElectronStore key.
 * @param {Array.<string>} candidateKeys - URL or repo keys to search in priority order.
 * @returns {?{registryUrl: string, registryName: string, items: Array.<object>, updatedAt: number}} cached payload.
 */
const readCachedCatalog = (storage, storeKey, candidateKeys = []) => {
    const saved = storage ? storage.get(storeKey) : null;
    const catalogs = (saved && saved.cachedCatalogs && typeof saved.cachedCatalogs === 'object') ?
        saved.cachedCatalogs :
        null;
    if (!catalogs) {
        return null;
    }

    for (const rawKey of candidateKeys) {
        const cleanKey = String(rawKey || '').trim();
        if (!cleanKey) {
            continue;
        }
        const normalizedKey = normalizeGitHubFileUrl(cleanKey);
        if (catalogs[cleanKey]) {
            return catalogs[cleanKey];
        }
        if (catalogs[normalizedKey]) {
            return catalogs[normalizedKey];
        }
        const repoInfo = parseGitHubRepoUrl(cleanKey);
        if (repoInfo) {
            const prefix = `https://raw.githubusercontent.com/${repoInfo.owner}/${repoInfo.repo}/`.toLowerCase();
            const matchingUrl = Object.keys(catalogs).find(k => k.toLowerCase().startsWith(prefix));
            if (matchingUrl && catalogs[matchingUrl]) {
                return catalogs[matchingUrl];
            }
        }
    }
    return null;
};

/**
 * Merge a freshly fetched catalog snapshot into the existing `cachedCatalogs` map.
 * @param {object} storage - ElectronStore instance.
 * @param {string} storeKey - top-level ElectronStore key.
 * @param {Array.<string>} keys - lookup keys (e.g. `[targetUrl, resolvedUrl]`) referencing the same snapshot.
 * @param {{registryUrl: string, registryName: string, items: Array.<object>}} snapshot - catalog data to cache.
 * @returns {object} updated `cachedCatalogs` dictionary.
 */
const buildUpdatedCatalogCache = (storage, storeKey, keys, snapshot) => {
    const saved = storage ? storage.get(storeKey) : null;
    const nextMap = Object.assign(
        {},
        (saved && saved.cachedCatalogs && typeof saved.cachedCatalogs === 'object') ? saved.cachedCatalogs : {}
    );
    const entry = {
        registryUrl: snapshot.registryUrl,
        registryName: snapshot.registryName,
        items: Array.isArray(snapshot.items) ? snapshot.items : [],
        updatedAt: Date.now()
    };
    Array.from(new Set(keys.map(k => String(k || '').trim()).filter(Boolean))).forEach(key => {
        nextMap[key] = entry;
    });
    return nextMap;
};

/**
 * Resolve stored registry entries while migrating legacy schema v0 dev defaults cleanly.
 * @param {?object} saved - raw object from ElectronStore for a manager store key.
 * @param {string} defaultUrl - canonical default registry JSON URL.
 * @param {string} defaultName - human-friendly default registry label.
 * @returns {{registries: Array.<object>, activeRegistryUrl: string, migrated: boolean}} normalized state.
 */
const resolveStoredRegistries = (saved, defaultUrl, defaultName) => {
    const savedList = Array.isArray(saved && saved.registries) ? saved.registries : [];
    const currentSchema = Number(saved && saved.schemaVersion) || 0;
    const needsMigration = Boolean(saved && currentSchema < STORE_SCHEMA_VERSION);

    const registryMap = new Map();
    registryMap.set(defaultUrl, {
        name: defaultName,
        url: defaultUrl,
        isDefault: true
    });

    savedList.forEach(item => {
        if (!item || typeof item.url !== 'string' || !item.url.trim()) {
            return;
        }
        const cleanUrl = item.url.trim();
        if (needsMigration && LEGACY_DEV_REGISTRY_PATTERN.test(cleanUrl)) {
            return;
        }
        if (!registryMap.has(cleanUrl)) {
            registryMap.set(cleanUrl, {
                name: String(item.name || cleanUrl),
                url: cleanUrl,
                isDefault: cleanUrl === defaultUrl
            });
        }
    });

    const registries = Array.from(registryMap.values());
    const rawActive = (saved && typeof saved.activeRegistryUrl === 'string') ? saved.activeRegistryUrl.trim() : '';
    const activeRegistryUrl = (rawActive && registryMap.has(rawActive)) ? rawActive : defaultUrl;

    return {
        registries,
        activeRegistryUrl,
        migrated: needsMigration
    };
};

export {
    DEFAULT_ADDONS_NAME,
    DEFAULT_ADDONS_REPO,
    DEFAULT_BOARDS_NAME,
    DEFAULT_BOARDS_REPO,
    DEFAULT_REGISTRY_NAME,
    DEFAULT_REGISTRY_REPO,
    DEFAULT_TUTORIALS_NAME,
    DEFAULT_TUTORIALS_REPO,
    STORE_SCHEMA_VERSION,
    buildUpdatedCatalogCache,
    cacheImageFields,
    compareVersions,
    downloadImageAsDataUri,
    normalizeGitHubFileUrl,
    parseGitHubRepoUrl,
    parseRawGitHubUrl,
    readCachedCatalog,
    requestBuffer,
    requestFreshBuffer,
    resolveGitHubCandidateBranches,
    resolveStoredRegistries,
    resolveUrlRelative
};
