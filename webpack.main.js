const path = require('path');

const makeConfig = require('./webpack.makeConfig.js');

module.exports = defaultConfig => {
    const config = makeConfig(
        defaultConfig,
        {
            name: 'main',
            useReact: false,
            disableDefaultRulesForExtensions: ['js'],
            babelPaths: [
                path.resolve(__dirname, 'src', 'main')
            ]
        }
    );
    // Keep serialport and its native bindings (@serialport/bindings-cpp / node-gyp-build) external
    // so packaged app.asar resolves prebuilds from node_modules instead of bundling __dirname as app root.
    const existingExternals = Array.isArray(config.externals) ?
        config.externals :
        (config.externals ? [config.externals] : []);
    config.externals = existingExternals.concat([
        'serialport',
        /^@serialport(?:\/|$)/,
        'node-gyp-build'
    ]);
    return config;
};
