import http from 'http';
import https from 'https';
import {URL} from 'url';

const DEFAULT_REGISTRY_REPO = 'Khuuxuanngoc/OpenBlock_Mangager';
const DEFAULT_REGISTRY_NAME = 'Khuuxuanngoc / OpenBlock_Mangager';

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

export {
    DEFAULT_REGISTRY_NAME,
    DEFAULT_REGISTRY_REPO,
    compareVersions,
    normalizeGitHubFileUrl,
    parseGitHubRepoUrl,
    parseRawGitHubUrl,
    requestBuffer,
    requestFreshBuffer,
    resolveGitHubCandidateBranches,
    resolveUrlRelative
};
