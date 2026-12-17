const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');

const REMOTE_ASSET_BASES = [
    'https://raw.githubusercontent.com/Khuuxuanngoc/openblock-assets/main/assets',
    'https://raw.githubusercontent.com/Khuuxuanngoc/openblock-assets/master/assets',
    'https://cdn.assets.scratch.mit.edu/internalapi/asset'
];

const readFileAsync = filePath => new Promise((resolve, reject) => {
    fs.readFile(filePath, (err, data) => {
        if (err) {
            reject(err);
        } else {
            resolve(data);
        }
    });
});

const resolveDefaultCacheDir = () => {
    try {
        // Available in Electron renderer when @electron/remote is initialized.
        const remote = require('@electron/remote');
        if (remote && remote.app && typeof remote.app.getPath === 'function') {
            return path.join(remote.app.getPath('userData'), 'assets-cache');
        }
    } catch (err) {
        // Fallback when running outside Electron renderer (e.g. unit tests).
    }
    return path.join(os.tmpdir(), 'mkeblock-assets-cache');
};

const resolveDefaultStaticDirs = () => {
    const dirs = [];
    if (typeof __static !== 'undefined' && __static) {
        dirs.push(path.resolve(__static, 'assets'));
    }
    const cwdAssets = path.resolve(process.cwd(), 'static', 'assets');
    if (!dirs.includes(cwdAssets)) {
        dirs.push(cwdAssets);
    }
    return dirs;
};

const downloadUrlBuffer = (targetUrl, redirectLeft = 3, timeoutMs = 6000) => new Promise((resolve, reject) => {
    const client = targetUrl.startsWith('http://') ? http : https;
    let settled = false;
    const done = (err, buf) => {
        if (!settled) {
            settled = true;
            if (err) {
                reject(err);
            } else {
                resolve(buf);
            }
        }
    };

    const req = client.get(targetUrl, res => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers && res.headers.location && redirectLeft > 0) {
            res.resume();
            const nextUrl = new URL(res.headers.location, targetUrl).toString();
            downloadUrlBuffer(nextUrl, redirectLeft - 1, timeoutMs).then(
                buf => done(null, buf),
                err => done(err)
            );
            return;
        }
        if (status < 200 || status >= 300) {
            res.resume();
            done(new Error(`HTTP ${status} fetching asset`));
            return;
        }
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
        res.on('error', err => done(err));
    });

    req.setTimeout(timeoutMs, () => {
        req.destroy(new Error(`Timed out fetching asset: ${targetUrl}`));
    });
    req.on('error', err => done(err));
});

const fetchRemoteAssetBuffer = async fileName => {
    for (let i = 0; i < REMOTE_ASSET_BASES.length; i++) {
        const base = REMOTE_ASSET_BASES[i];
        const url = base.includes('scratch.mit.edu') ?
            `${base}/${fileName}/get/` :
            `${base}/${fileName}`;
        try {
            const buf = await downloadUrlBuffer(url);
            if (buf && buf.length > 0) {
                return buf;
            }
        } catch (err) {
            // Try next mirror cleanly.
        }
    }
    throw new Error(`Unable to load asset ${fileName} locally or remotely.`);
};

/**
 * Allow the storage module to load files bundled in the Electron application,
 * falling back cleanly to `userData/assets-cache` and remote asset mirrors when local `static/assets` is absent.
 */
class ElectronStorageHelper {
    constructor (storageInstance, options = {}) {
        this.parent = storageInstance;
        this.staticDirs = Array.isArray(options.staticDirs) ? options.staticDirs : resolveDefaultStaticDirs();
        this.cacheDir = options.cacheDir || resolveDefaultCacheDir();
        this.fetchRemote = typeof options.fetchRemote === 'function' ? options.fetchRemote : fetchRemoteAssetBuffer;
        this.inFlight = new Map();
    }

    /**
     * Read from bundled `static/assets`, then persistent `assets-cache`, or download & cache on demand.
     * @param {string} fileName - `<assetId>.<dataFormat>`.
     * @returns {Promise<Buffer>} resolved asset bytes.
     */
    async resolveAssetBytes (fileName) {
        for (let i = 0; i < this.staticDirs.length; i++) {
            const candidate = path.resolve(this.staticDirs[i], fileName);
            try {
                return await readFileAsync(candidate);
            } catch (err) {
                // Try next directory.
            }
        }

        const cachedPath = path.resolve(this.cacheDir, fileName);
        try {
            return await readFileAsync(cachedPath);
        } catch (err) {
            // Cache miss; fetch remotely below.
        }

        if (this.inFlight.has(fileName)) {
            return this.inFlight.get(fileName);
        }

        const promise = (async () => {
            try {
                const buf = await this.fetchRemote(fileName);
                try {
                    await fs.promises.mkdir(this.cacheDir, {recursive: true});
                    await fs.promises.writeFile(cachedPath, buf);
                } catch (writeErr) {
                    // Cache persistence failure should not block rendering.
                }
                return buf;
            } finally {
                this.inFlight.delete(fileName);
            }
        })();

        this.inFlight.set(fileName, promise);
        return promise;
    }

    /**
     * Fetch an asset but don't process dependencies.
     * @param {AssetType} assetType - The type of asset to fetch.
     * @param {string} assetId - The ID of the asset to fetch: a project ID, MD5, etc.
     * @param {DataFormat} dataFormat - The file format / file extension of the asset to fetch: PNG, JPG, etc.
     * @return {Promise.<Asset>} A promise for the contents of the asset.
     */
    load (assetType, assetId, dataFormat) {
        const cleanId = path.basename(String(assetId || ''));
        const cleanExt = path.basename(String(dataFormat || ''));
        const fileName = `${cleanId}.${cleanExt}`;

        return this.resolveAssetBytes(fileName).then(
            data => new this.parent.Asset(assetType, cleanId, cleanExt, data)
        );
    }
}

module.exports = ElectronStorageHelper;
