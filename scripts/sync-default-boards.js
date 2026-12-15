/**
 * @fileoverview Fetch the official `myBlockBoard` registry (`khuuxuanngoc/myBlockBoard` or a local `--from=<dir>`)
 * and bundle an offline snapshot (`src/main/defaultBoardsSnapshot.json`) with cached base64 icons and
 * `defaultInstalled` board configs so fresh offline installations hide OpenBlock defaults immediately.
 */

const fs = require('fs-extra');
const http = require('http');
const https = require('https');
const JSZip = require('jszip');
const path = require('path');
const {URL} = require('url');

const DEFAULT_BOARDS_REPO = 'khuuxuanngoc/myBlockBoard';
const DEFAULT_BOARDS_URL = `https://raw.githubusercontent.com/${DEFAULT_BOARDS_REPO}/main/boards.json`;
const OUTPUT_PATH = path.resolve(__dirname, '../src/main/defaultBoardsSnapshot.json');
const REQUEST_TIMEOUT_MS = 20000;
const MAX_REDIRECTS = 8;
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;
const BOARD_IMAGE_FIELDS = ['iconURL', 'connectionIconURL', 'connectionSmallIconURL'];

const MIME_BY_EXT = {
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp'
};

const guessImageMime = (urlOrPath, contentType = '') => {
    const rawType = String(contentType || '').split(';')[0].trim().toLowerCase();
    if (rawType.startsWith('image/')) {
        return rawType;
    }
    const cleanPath = String(urlOrPath || '').split('?')[0].split('#')[0];
    const ext = path.extname(cleanPath).toLowerCase();
    return MIME_BY_EXT[ext] || null;
};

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
        reject(new Error(`Unsupported URL protocol "${parsed.protocol}".`));
        return;
    }

    const client = parsed.protocol === 'https:' ? https : http;
    const headers = Object.assign({
        'User-Agent': 'MKEBlock-SnapshotSync/1.0',
        'Accept': '*/*',
        'Cache-Control': 'no-cache',
        'Pragma': 'no-cache'
    }, options.headers || {});
    if (process.env.GITHUB_TOKEN && parsed.hostname === 'api.github.com' && !headers.Authorization) {
        headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }

    const reqOptions = {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        path: `${parsed.pathname}${parsed.search}`,
        headers
    };
    if (parsed.port) {
        reqOptions.port = parsed.port;
    }
    const req = client.get(reqOptions, res => {
        const statusCode = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(statusCode) && res.headers.location) {
            res.resume();
            if (redirectCount >= MAX_REDIRECTS) {
                reject(new Error(`Too many redirects: ${targetUrl}`));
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
                reject(new Error(`Response exceeded max bytes for ${targetUrl}`));
                return;
            }
            chunks.push(chunk);
        });

        res.on('end', () => {
            if (!settled) {
                resolve({
                    statusCode,
                    headers: res.headers || {},
                    finalUrl: parsed.toString(),
                    buffer: Buffer.concat(chunks)
                });
            }
        });

        res.on('error', err => {
            if (!settled) {
                settled = true;
                reject(err);
            }
        });
    });

    req.setTimeout(timeoutMs, () => {
        req.destroy(new Error(`Request timed out: ${targetUrl}`));
    });
    req.on('error', reject);
});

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

const requestFreshBuffer = async (targetUrl, options = {}) => {
    const cleanUrl = String(targetUrl || '').trim();
    const rawParts = parseRawGitHubUrl(cleanUrl);
    if (rawParts && options.preferGitHubApi) {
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
                timeoutMs: options.timeoutMs || 12000
            });
            if (apiRes.statusCode === 200) {
                return {
                    statusCode: 200,
                    headers: apiRes.headers,
                    finalUrl: cleanUrl,
                    buffer: apiRes.buffer
                };
            }
        } catch (err) {
            // Fall back to raw URL
        }
    }
    return requestBuffer(cleanUrl, options);
};

const resolveRelativeRef = (rawRef, baseLocation, isLocal) => {
    const raw = String(rawRef || '').trim();
    if (!raw) {
        return null;
    }
    if (raw.startsWith('data:') || /^https?:\/\//i.test(raw)) {
        return raw;
    }
    if (isLocal) {
        return path.resolve(baseLocation, raw);
    }
    try {
        return new URL(raw, baseLocation).toString();
    } catch (err) {
        return raw;
    }
};

const loadAssetAsDataUri = async (ref, baseLocation, isLocal, cacheMap) => {
    const resolved = resolveRelativeRef(ref, baseLocation, isLocal);
    if (!resolved) {
        return null;
    }
    if (resolved.startsWith('data:')) {
        return resolved;
    }
    if (cacheMap.has(resolved)) {
        return cacheMap.get(resolved);
    }

    let dataUri = null;
    try {
        if (/^https?:\/\//i.test(resolved)) {
            const res = await requestFreshBuffer(resolved, {timeoutMs: 12000});
            if (res.statusCode === 200 && res.buffer && res.buffer.length > 0) {
                const mime = guessImageMime(resolved, res.headers['content-type']);
                if (mime) {
                    dataUri = `data:${mime};base64,${res.buffer.toString('base64')}`;
                }
            }
        } else if (fs.existsSync(resolved)) {
            const mime = guessImageMime(resolved);
            if (mime) {
                const buf = fs.readFileSync(resolved);
                dataUri = `data:${mime};base64,${buf.toString('base64')}`;
            }
        }
    } catch (err) {
        console.warn(`Warning: failed to cache image ${resolved}: ${err.message}`);
    }

    if (!dataUri && /^https?:\/\//i.test(resolved)) {
        dataUri = resolved;
    }
    cacheMap.set(resolved, dataUri);
    return dataUri;
};

const inlineObjectImages = async (obj, baseLocation, isLocal, cacheMap) => {
    if (!obj || typeof obj !== 'object') {
        return obj;
    }
    const rawIcon = obj.iconURL || obj.iconUrl || obj.icon;
    const rawConn = obj.connectionIconURL || obj.connectionIconUrl;
    const rawSmall = obj.connectionSmallIconURL || obj.connectionSmallIconUrl;

    const [iconUri, connUri, smallUri] = await Promise.all([
        (typeof rawIcon === 'string' && rawIcon.trim()) ?
            loadAssetAsDataUri(rawIcon, baseLocation, isLocal, cacheMap) :
            Promise.resolve(null),
        (typeof rawConn === 'string' && rawConn.trim()) ?
            loadAssetAsDataUri(rawConn, baseLocation, isLocal, cacheMap) :
            Promise.resolve(null),
        (typeof rawSmall === 'string' && rawSmall.trim()) ?
            loadAssetAsDataUri(rawSmall, baseLocation, isLocal, cacheMap) :
            Promise.resolve(null)
    ]);

    const patch = {};
    if (iconUri) {
        patch.iconURL = iconUri;
    }
    if (connUri) {
        patch.connectionIconURL = connUri;
    }
    if (smallUri) {
        patch.connectionSmallIconURL = smallUri;
    }
    return Object.assign(obj, patch);
};

const readBoardSourceBuffer = async (targetRef, baseLocation, isLocal) => {
    const resolved = resolveRelativeRef(targetRef, baseLocation, isLocal);
    if (!resolved) {
        return null;
    }
    if (!/^https?:\/\//i.test(resolved)) {
        return {
            buffer: fs.readFileSync(resolved),
            location: resolved,
            isLocal: true
        };
    }
    const res = await requestFreshBuffer(resolved, {preferGitHubApi: true});
    if (res.statusCode !== 200) {
        throw new Error(`HTTP ${res.statusCode} downloading ${resolved}`);
    }
    return {
        buffer: res.buffer,
        location: res.finalUrl || resolved,
        isLocal: false
    };
};

const extractConfigsFromSource = async (item, baseLocation, isLocal, cacheMap) => {
    const downloadRef = item.downloadUrl || item.url || item.zipUrl || item.configUrl || '';
    const configs = [];

    if (downloadRef) {
        const source = await readBoardSourceBuffer(downloadRef, baseLocation, isLocal);
        const lowerLoc = String(source.location || '').toLowerCase();
        if (lowerLoc.endsWith('.zip')) {
            const zip = await JSZip.loadAsync(source.buffer);
            const entries = Object.values(zip.files);
            const zipDataUris = new Map();
            for (const entry of entries) {
                if (entry.dir) continue;
                const norm = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
                if (norm.startsWith('__MACOSX/')) continue;
                const mime = guessImageMime(norm);
                if (mime) {
                    const buf = await entry.async('nodebuffer');
                    zipDataUris.set(norm.toLowerCase(), `data:${mime};base64,${buf.toString('base64')}`);
                }
            }

            const jsonEntries = entries.filter(entry =>
                !entry.dir &&
                entry.name.toLowerCase().endsWith('.json') &&
                !entry.name.replace(/\\/g, '/').startsWith('__MACOSX/')
            );
            for (const jsonEntry of jsonEntries) {
                const normJson = jsonEntry.name.replace(/\\/g, '/').replace(/^\/+/, '');
                const jsonDir = path.posix.dirname(normJson);
                const parsed = JSON.parse((await jsonEntry.async('nodebuffer')).toString('utf8'));
                const list = Array.isArray(parsed) ?
                    parsed :
                    (parsed && Array.isArray(parsed.boards) ? parsed.boards : [parsed]);
                for (const cfg of list) {
                    const cloned = Object.assign({}, cfg);
                    for (const field of ['icon', 'iconURL', 'connectionIconURL', 'connectionSmallIconURL']) {
                        const val = cloned[field];
                        if (typeof val === 'string' && val.trim() &&
                            !val.startsWith('data:') && !/^https?:\/\//i.test(val)) {
                            const joined = path.posix.normalize(
                                jsonDir === '.' ? val : `${jsonDir}/${val}`
                            ).replace(/^\/+/, '');
                            if (zipDataUris.has(joined.toLowerCase())) {
                                const targetField = field === 'icon' ? 'iconURL' : field;
                                cloned[targetField] = zipDataUris.get(joined.toLowerCase());
                                if (field === 'icon') {
                                    delete cloned.icon;
                                }
                            }
                        }
                    }
                    configs.push(cloned);
                }
            }
        } else {
            const parsed = JSON.parse(source.buffer.toString('utf8'));
            const list = Array.isArray(parsed) ?
                parsed :
                (parsed && Array.isArray(parsed.boards) ? parsed.boards : [parsed]);
            const fileBase = source.isLocal ? path.dirname(source.location) : source.location;
            for (const cfg of list) {
                const cloned = Object.assign({}, cfg);
                await inlineObjectImages(cloned, fileBase, source.isLocal, cacheMap);
                configs.push(cloned);
            }
        }
    } else if (item.baseBoard) {
        const inline = Object.assign({}, item);
        delete inline.versions;
        delete inline.downloadUrl;
        delete inline.defaultInstalled;
        configs.push(inline);
    }

    for (const cfg of configs) {
        BOARD_IMAGE_FIELDS.forEach(field => {
            if (item[field] && !cfg[field] && !(field === 'iconURL' && cfg.icon)) {
                cfg[field] = item[field];
            }
        });
        ['learnMore', 'helpLink', 'buyUrl'].forEach(field => {
            if (!cfg[field] && typeof item[field] === 'string' && item[field].trim()) {
                cfg[field] = item[field].trim();
            }
        });
        if (!cfg.deviceId && cfg.id && cfg.baseBoard) {
            cfg.deviceId = `${cfg.id}_${cfg.baseBoard}`;
        }
    }
    return configs;
};

const parseCliArgs = argv => {
    const out = {};
    argv.forEach(arg => {
        if (arg.startsWith('--from=')) {
            out.fromDir = arg.slice('--from='.length).trim();
        }
    });
    return out;
};

const main = async () => {
    const args = parseCliArgs(process.argv.slice(2));
    const isLocal = Boolean(args.fromDir);
    const cacheMap = new Map();

    let rawParsed;
    let baseLocation;

    if (isLocal) {
        const localRoot = path.resolve(args.fromDir);
        const boardsJsonPath = fs.statSync(localRoot).isDirectory() ?
            path.join(localRoot, 'boards.json') :
            localRoot;
        baseLocation = path.dirname(boardsJsonPath);
        rawParsed = fs.readJsonSync(boardsJsonPath);
        console.log(`Syncing default board snapshot from local path: ${boardsJsonPath}`);
    } else {
        baseLocation = DEFAULT_BOARDS_URL;
        console.log(`Fetching default board snapshot from: ${DEFAULT_BOARDS_URL}`);
        const res = await requestFreshBuffer(DEFAULT_BOARDS_URL, {preferGitHubApi: true});
        if (res.statusCode !== 200) {
            throw new Error(`Failed to fetch boards.json (HTTP ${res.statusCode})`);
        }
        rawParsed = JSON.parse(res.buffer.toString('utf8'));
    }

    const rawSettings = (rawParsed && !Array.isArray(rawParsed) && rawParsed.settings) || {};
    const visibleDefaultBoards = Array.isArray(rawSettings.visibleDefaultBoards) ?
        rawSettings.visibleDefaultBoards.map(id => String(id).trim()).filter(Boolean) :
        [];
    const allowedUserBaseBoards = Array.isArray(rawSettings.allowedUserBaseBoards) &&
        rawSettings.allowedUserBaseBoards.length > 0 ?
        rawSettings.allowedUserBaseBoards.map(id => String(id).trim()).filter(Boolean) :
        null;

    const rawOverrides = (rawParsed && !Array.isArray(rawParsed) && rawParsed.overrides &&
        typeof rawParsed.overrides === 'object') ?
        rawParsed.overrides :
        {};
    const overrides = {};
    const officialBuyUrls = {};

    for (const deviceId of Object.keys(rawOverrides)) {
        const val = rawOverrides[deviceId];
        if (!val || typeof val !== 'object' || Array.isArray(val)) {
            continue;
        }
        const cloned = Object.assign({}, val);
        await inlineObjectImages(cloned, baseLocation, isLocal, cacheMap);
        if (typeof cloned.buyLink === 'string' && !cloned.buyUrl) {
            cloned.buyUrl = cloned.buyLink.trim();
        }
        if (typeof cloned.buyUrl === 'string' && /^https?:\/\//i.test(cloned.buyUrl.trim())) {
            officialBuyUrls[deviceId] = cloned.buyUrl.trim();
        }
        overrides[deviceId] = cloned;
    }

    const rawBoards = Array.isArray(rawParsed) ?
        rawParsed :
        (rawParsed && Array.isArray(rawParsed.boards) ? rawParsed.boards : []);

    const catalogItems = [];
    const defaultInstalledConfigs = [];

    for (const rawItem of rawBoards) {
        if (!rawItem || typeof rawItem !== 'object') {
            continue;
        }
        const item = Object.assign({}, rawItem);
        await inlineObjectImages(item, baseLocation, isLocal, cacheMap);
        const itemDeviceId = item.deviceId || ((item.id && item.baseBoard) ? `${item.id}_${item.baseBoard}` : '');
        const rawBuy = item.buyUrl || item.buyLink;
        if (itemDeviceId && typeof rawBuy === 'string' && /^https?:\/\//i.test(rawBuy.trim()) &&
            !officialBuyUrls[itemDeviceId]) {
            officialBuyUrls[itemDeviceId] = rawBuy.trim();
        }
        catalogItems.push(item);

        if (item.defaultInstalled) {
            try {
                const configs = await extractConfigsFromSource(item, baseLocation, isLocal, cacheMap);
                configs.forEach(cfg => {
                    defaultInstalledConfigs.push(cfg);
                });
            } catch (err) {
                console.warn(
                    `Warning: failed to download defaultInstalled board "${item.id || item.name}": ${err.message}`
                );
            }
        }
    }

    const snapshot = {
        generatedAt: new Date().toISOString(),
        registryUrl: DEFAULT_BOARDS_URL,
        registryName: (rawParsed && !Array.isArray(rawParsed) && rawParsed.name) ?
            String(rawParsed.name) :
            'MKEBlock Board Config',
        policy: {
            settings: {
                hideDefaultBoards: Boolean(rawSettings.hideDefaultBoards),
                visibleDefaultBoards,
                allowUserCustomBoards: rawSettings.allowUserCustomBoards !== false,
                allowedUserBaseBoards
            },
            overrides
        },
        officialBuyUrls,
        catalogItems,
        defaultInstalledConfigs
    };

    fs.ensureDirSync(path.dirname(OUTPUT_PATH));
    fs.writeJsonSync(OUTPUT_PATH, snapshot, {spaces: 2});
    console.log(
        `Saved ${OUTPUT_PATH} (` +
        `hideDefaultBoards=${snapshot.policy.settings.hideDefaultBoards}, ` +
        `overrides=${Object.keys(snapshot.policy.overrides).length}, ` +
        `catalogItems=${snapshot.catalogItems.length}, ` +
        `defaultInstalledConfigs=${snapshot.defaultInstalledConfigs.length})`
    );
};

main().catch(err => {
    console.error(`Snapshot sync failed: ${err.message}`);
    process.exit(1);
});
