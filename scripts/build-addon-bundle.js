const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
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
    const addonVersion = options.version || '1.0.0';
    const minAppVersion = options.minAppVersion || '2.6.0';
    const maxAppVersion = options.maxAppVersion || '2.99.99';

    if (!fs.existsSync(entryPath)) {
        reject(new Error(`Addon entry file not found: ${entryPath}`));
        return;
    }

    fs.mkdirSync(outDir, {recursive: true});

    const compiler = webpack({
        mode: 'production',
        entry: entryPath,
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

    compiler.run((err, stats) => {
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
