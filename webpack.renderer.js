const path = require('path');

const CopyWebpackPlugin = require('copy-webpack-plugin');
const webpack = require('webpack');

const makeConfig = require('./webpack.makeConfig.js');

// Fixed the issue that when using link to local gui package in node16, an error message appears saying that the
// blocks vm package in gui cannot be found.
const getModulePath = moduleName => {
    try {
        return path.dirname(require.resolve(`${moduleName}/package.json`));
    } catch (e) {
        try {
            const openblockGuiPath = path.dirname(require.resolve('openblock-gui/package.json'));
            return path.resolve(openblockGuiPath, 'node_modules', moduleName);
        } catch (err) {
            throw new Error(`Module ${moduleName} could not be resolved. Ensure it is installed or linked properly.`);
        }
    }
};

module.exports = defaultConfig =>
    makeConfig(
        defaultConfig,
        {
            name: 'renderer',
            useReact: true,
            disableDefaultRulesForExtensions: ['js', 'jsx', 'css', 'svg', 'png', 'wav', 'gif', 'jpg', 'ttf'],
            babelPaths: [
                path.resolve(__dirname, 'src', 'common'),
                path.resolve(__dirname, 'src', 'renderer'),
                /node_modules[\\/]+scratch-[^\\/]+[\\/]+src/,
                /node_modules[\\/]+openblock-[^\\/]+[\\/]+src/,
                /node_modules[\\/]+pify/,
                /node_modules[\\/]+@vernier[\\/]+godirect/
            ],
            plugins: [
                new CopyWebpackPlugin([{
                    from: path.join(getModulePath('openblock-blocks'), 'media'),
                    to: 'static/blocks-media'
                }]),
                new CopyWebpackPlugin([{
                    from: 'extension-worker.{js,js.map}',
                    context: path.join(getModulePath('openblock-vm'), 'dist', 'web')
                }]),
                new CopyWebpackPlugin([{
                    from: path.join(getModulePath('openblock-gui'), 'src', 'lib', 'libraries', '*.json'),
                    to: 'static/libraries',
                    flatten: true
                }]),
                new webpack.NormalModuleReplacementPlugin(
                    /device-library\.jsx$/,
                    resource => {
                        const isOpenblockGuiContainers = resource.context &&
                            /[\\/]openblock-gui[\\/]src[\\/]containers$/.test(resource.context);
                        const isExplicitRequest = resource.request &&
                            resource.request.indexOf('openblock-gui') !== -1;
                        if (isOpenblockGuiContainers || isExplicitRequest) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'components',
                                'custom-device-library',
                                'CustomDeviceLibrary.jsx'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /extension-library\.jsx$/,
                    resource => {
                        const isOpenblockGuiContainers = resource.context &&
                            /[\\/]openblock-gui[\\/]src[\\/]containers$/.test(resource.context);
                        const isExplicitRequest = resource.request &&
                            resource.request.indexOf('openblock-gui') !== -1;
                        if (isOpenblockGuiContainers || isExplicitRequest) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'components',
                                'custom-extension-library',
                                'CustomExtensionLibrary.jsx'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /library-item\.jsx$/,
                    resource => {
                        const isOpenblockGuiContainers = resource.context &&
                            /[\\/]openblock-gui[\\/]src[\\/]containers$/.test(resource.context);
                        if (isOpenblockGuiContainers) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'components',
                                'custom-library-item',
                                'CustomLibraryItem.jsx'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /openblock-logo\.svg$/,
                    resource => {
                        const isMenuBar = resource.context &&
                            /[\\/]openblock-gui[\\/]src[\\/]components[\\/]menu-bar$/.test(resource.context);
                        if (isMenuBar) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'icon',
                                'MKEBlockMenuLogo.svg'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /openblock-logo-small\.svg$/,
                    resource => {
                        const isMenuBar = resource.context &&
                            /[\\/]openblock-gui[\\/]src[\\/]components[\\/]menu-bar$/.test(resource.context);
                        if (isMenuBar) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'icon',
                                'MKEBlockMenuLogoSmall.svg'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /targets(\.js)?$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isOpenblockGui = /[\\/]openblock-gui[\\/]src([\\/]|$)/.test(ctx);
                        const isOpenblockGuiReducers = /[\\/]openblock-gui[\\/]src[\\/]reducers$/.test(ctx);
                        if ((resource.request === '../reducers/targets' && isOpenblockGui) ||
                            (resource.request === './targets' && isOpenblockGuiReducers)) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'reducers',
                                'customTargetsReducer.js'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /gui\.jsx$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isGuiContainers = /[\\/]openblock-gui[\\/]src[\\/]containers$/.test(ctx);
                        const isGuiIndex = /[\\/]openblock-gui[\\/]src$/.test(ctx);
                        if (resource.request === '../components/gui/gui.jsx' && isGuiContainers) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'components',
                                'upload-sprite',
                                'UploadSpriteGUI.jsx'
                            );
                        } else if (resource.request === './containers/gui.jsx' && isGuiIndex) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'components',
                                'upload-sprite',
                                'UploadSpriteGUIContainer.jsx'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /blocks\.jsx$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isGuiComponents = /[\\/]openblock-gui[\\/]src[\\/]components[\\/]gui$/.test(ctx);
                        if (resource.request === '../../containers/blocks.jsx' && isGuiComponents) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'components',
                                'upload-sprite',
                                'UploadSpriteBlocks.jsx'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /tips-library\.jsx$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isGuiComponents = /[\\/]openblock-gui[\\/]src[\\/]components[\\/]gui$/.test(ctx);
                        if (resource.request === '../../containers/tips-library.jsx' && isGuiComponents) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'components',
                                'custom-tips-library',
                                'CustomTipsLibrary.jsx'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /cards\.jsx$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isGuiComponents = /[\\/]openblock-gui[\\/]src[\\/]components[\\/]gui$/.test(ctx);
                        if (resource.request === '../../containers/cards.jsx' && isGuiComponents) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'components',
                                'custom-cards',
                                'CustomCards.jsx'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /^openblock-save-svg-as-png$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isMenuBar = /[\\/]openblock-gui[\\/]src[\\/]components[\\/]menu-bar$/.test(ctx);
                        if (isMenuBar) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'components',
                                'block-export-modal',
                                'saveSvgAsPngHook.js'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /make-toolbox-xml(\.js)?$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isGuiContainers = /[\\/]openblock-gui[\\/]src[\\/]containers$/.test(ctx);
                        if (isGuiContainers) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'addonToolboxHook.js'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /menu-bar\.jsx$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isGuiComponents = /[\\/]openblock-gui[\\/]src[\\/]components[\\/]gui$/.test(ctx);
                        if (isGuiComponents && resource.request === '../menu-bar/menu-bar.jsx') {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'components',
                                'custom-menu-bar',
                                'CustomMenuBar.jsx'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /titled-hoc\.jsx$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isGuiContainers = /[\\/]openblock-gui[\\/]src[\\/]containers$/.test(ctx);
                        if (isGuiContainers && resource.request === '../lib/titled-hoc.jsx') {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'customTitledHoc.jsx'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /sb-file-uploader-hoc\.jsx$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isGuiContainers = /[\\/]openblock-gui[\\/]src[\\/]containers$/.test(ctx);
                        if (isGuiContainers && resource.request === '../lib/sb-file-uploader-hoc.jsx') {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'CustomSBFileUploaderHOC.jsx'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /sb3-downloader\.jsx$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isMenuBar = /[\\/]openblock-gui[\\/]src[\\/]components[\\/]menu-bar$/.test(ctx);
                        if (isMenuBar && resource.request === '../../containers/sb3-downloader.jsx') {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'CustomSB3Downloader.jsx'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /update-modal\.jsx$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isGuiContainers = /[\\/]openblock-gui[\\/]src[\\/]containers$/.test(ctx);
                        if (isGuiContainers && resource.request === '../components/update-modal/update-modal.jsx') {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'components',
                                'custom-update-modal',
                                'CustomUpdateModal.jsx'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /hardware\.jsx$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isGuiContainers = /[\\/]openblock-gui[\\/]src[\\/]containers$/.test(ctx);
                        if (isGuiContainers && resource.request === '../components/hardware/hardware.jsx') {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'components',
                                'custom-hardware',
                                'CustomHardware.jsx'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /hardware-console\.jsx$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isGuiContainers = /[\\/]openblock-gui[\\/]src[\\/]containers$/.test(ctx);
                        if (isGuiContainers &&
                            resource.request === '../components/hardware-console/hardware-console.jsx') {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'components',
                                'custom-hardware',
                                'CustomHardwareConsole.jsx'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /hardware-header\.jsx$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isGuiContainers = /[\\/]openblock-gui[\\/]src[\\/]containers$/.test(ctx);
                        if (isGuiContainers &&
                            resource.request === '../components/hardware-header/hardware-header.jsx') {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'components',
                                'custom-hardware',
                                'CustomHardwareHeader.jsx'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /libraries[\\/]devices[\\/]index\.jsx$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isAppCaller = /[\\/]openblock-gui[\\/]src([\\/]|$)/.test(ctx) ||
                            /[\\/]src[\\/]renderer([\\/]|$)/.test(ctx);
                        if (isAppCaller) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'components',
                                'custom-device-library',
                                'CustomDeviceData.jsx'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /^openblock-l10n$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isOpenblockGui = /[\\/]openblock-gui[\\/]src([\\/]|$)/.test(ctx);
                        if (isOpenblockGui) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'customLocales.js'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /^openblock-l10n[\\/]locales[\\/]editor-msgs$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isOpenblockGui = /[\\/]openblock-gui[\\/]src([\\/]|$)/.test(ctx);
                        if (isOpenblockGui) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'customEditorMsgs.js'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /detect-locale(\.js)?$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isGuiLib = /[\\/]openblock-gui[\\/]src[\\/]lib$/.test(ctx);
                        if (isGuiLib) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'customDetectLocale.js'
                            );
                        }
                    }
                ),
                new webpack.NormalModuleReplacementPlugin(
                    /default-project(\.js)?$/,
                    resource => {
                        const ctx = resource.context || '';
                        const isGuiLib = /[\\/]openblock-gui[\\/]src[\\/]lib$/.test(ctx);
                        if (isGuiLib) {
                            resource.request = path.resolve(
                                __dirname,
                                'src',
                                'renderer',
                                'customDefaultProject.js'
                            );
                        }
                    }
                )
            ]
        }
    );
