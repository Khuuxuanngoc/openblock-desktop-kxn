const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Terser = require('terser');
const webpack = require('webpack');

const parseCliArgs = argv => {
    const out = {};
    argv.slice(2).forEach(arg => {
        const match = /^--([^=]+)=(.*)$/.exec(arg);
        if (match) {
            out[match[1]] = match[2];
        }
    });
    return out;
};

/**
 * Compile a standalone MKEBlock UI Addon entry into an OTA-ready JS bundle + SHA-256 manifest.
 * @param {object} [options] - `{entry, outDir, version, minAppVersion, name, addonId, notes}`.
 * @returns {Promise<{bundlePath: string, manifestPath: string, sha256: string}>} build artifacts.
 */
const buildAddonBundle = (options = {}) => new Promise((resolve, reject) => {
    const rootDir = path.resolve(__dirname, '..');
    const entryPath = path.resolve(
        rootDir,
        options.entry || path.join('doc', 'addon-starter-template', 'src', 'index.js')
    );
    const outDir = path.resolve(rootDir, options.outDir || 'dist-addon');
    const bundleFilename = options.bundleFilename || 'mkeblock-addons-renderer.js';
    const existingManifestPath = path.join(outDir, 'addon-manifest.json');
    let pkgVersion = '2.6.3';
    try {
        const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
        if (pkg && pkg.version) {
            pkgVersion = String(pkg.version);
        }
    } catch (err) {
        // Keep fallback pkgVersion if package.json cannot be parsed.
    }

    let fallbackManifestVersion = '1.0.0';
    let existingMinAppVersion = '';
    let existingMaxAppVersion = '';
    if (fs.existsSync(existingManifestPath)) {
        try {
            const existingManifest = JSON.parse(fs.readFileSync(existingManifestPath, 'utf8'));
            if (existingManifest && existingManifest.version && !options.version) {
                fallbackManifestVersion = String(existingManifest.version);
            }
            if (existingManifest && existingManifest.minAppVersion) {
                existingMinAppVersion = String(existingManifest.minAppVersion);
            }
            if (existingManifest && existingManifest.maxAppVersion) {
                existingMaxAppVersion = String(existingManifest.maxAppVersion);
            }
        } catch (err) {
            // Keep default 1.0.0 if existing manifest cannot be parsed.
        }
    }
    const addonVersion = options.version || fallbackManifestVersion;
    const minAppVersion = options.minAppVersion || existingMinAppVersion || pkgVersion;
    const maxAppVersion = options.maxAppVersion ||
        (existingMaxAppVersion && existingMaxAppVersion !== '2.99.99' ? existingMaxAppVersion : pkgVersion);
    const shouldMinify = options.minify === true ||
        String(options.minify).toLowerCase() === 'true' ||
        options.release === true ||
        String(options.release).toLowerCase() === 'true';

    if (!fs.existsSync(entryPath)) {
        reject(new Error(`Addon entry file not found: ${entryPath}`));
        return;
    }

    fs.mkdirSync(outDir, {recursive: true});

    const compiler = webpack({
        mode: 'production',
        entry: entryPath,
        devtool: false,
        optimization: {
            minimize: false
        },
        output: {
            path: outDir,
            filename: bundleFilename,
            hashFunction: 'sha256',
            library: '__MKEBLOCK_ADDON_EXPORT__',
            libraryTarget: 'window'
        },
        externals: {
            'react': {window: ['MKEBlockAddonHost', 'libs', 'React']},
            'prop-types': {window: ['MKEBlockAddonHost', 'libs', 'PropTypes']},
            'react-redux': {window: ['MKEBlockAddonHost', 'libs', 'reactReduxCompat']},
            'react-intl': {window: ['MKEBlockAddonHost', 'libs', 'reactIntlCompat']},
            'openblock-vm': {window: ['MKEBlockAddonHost', 'libs', 'VM']},
            'electron': {window: ['MKEBlockAddonHost', 'libs', 'electronCompat']}
        },
        module: {
            rules: [
                {
                    test: /\.jsx?$/,
                    exclude: /node_modules/,
                    use: {
                        loader: 'babel-loader',
                        options: {
                            babelrc: false,
                            presets: [
                                ['@babel/preset-env', {targets: {chrome: '94'}}],
                                '@babel/preset-react'
                            ]
                        }
                    }
                },
                {
                    test: /\.css$/,
                    use: ['style-loader', 'css-loader']
                }
            ]
        },
        resolve: {
            extensions: ['.js', '.jsx', '.json']
        }
    });

    compiler.run(async (err, stats) => {
        if (err) {
            reject(err);
            return;
        }
        if (stats && stats.hasErrors()) {
            const msg = stats.toString({errors: true, colors: false});
            reject(new Error(`Addon webpack build failed:\n${msg}`));
            return;
        }

        const bundlePath = path.join(outDir, bundleFilename);
        if (shouldMinify) {
            try {
                const rawCode = fs.readFileSync(bundlePath, 'utf8');
                const minRes = await Promise.resolve(Terser.minify(rawCode, {
                    compress: true,
                    mangle: true,
                    output: {comments: false}
                }));
                if (minRes && minRes.error) {
                    reject(minRes.error);
                    return;
                }
                if (minRes && typeof minRes.code === 'string') {
                    fs.writeFileSync(bundlePath, minRes.code, 'utf8');
                }
            } catch (minErr) {
                reject(minErr);
                return;
            }
        }
        const bundleBuffer = fs.readFileSync(bundlePath);
        const sha256 = crypto
            .createHash('sha256')
            .update(bundleBuffer)
            .digest('hex');

        const manifest = {
            name: options.name || 'myBlock Addons',
            addonId: options.addonId || 'myblock-addon',
            version: addonVersion,
            minAppVersion,
            maxAppVersion,
            rendererBundleUrl: bundleFilename,
            sha256,
            notes: options.notes || 'Built via MKEBlock Addon Builder'
        };

        const manifestPath = path.join(outDir, 'addon-manifest.json');
        fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

        resolve({bundlePath, manifestPath, sha256, manifest});
    });
});

if (require.main === module) {
    const cli = parseCliArgs(process.argv);
    buildAddonBundle(cli)
        .then(res => {
            console.log(`Built addon bundle: ${res.bundlePath}`); // eslint-disable-line no-console
            console.log(`Generated manifest: ${res.manifestPath}`); // eslint-disable-line no-console
            console.log(`SHA-256: ${res.sha256}`); // eslint-disable-line no-console
        })
        .catch(err => {
            console.error(err); // eslint-disable-line no-console
            process.exit(1);
        });
}

module.exports = {buildAddonBundle};
