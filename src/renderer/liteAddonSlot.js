import {ipcRenderer} from 'electron';
import React from 'react';

/**
 * Wrap standalone lightweight renderer windows (`about`, `loading`) so OTA addons can customize
 * them via `host.registerSlot(slotName, Component)` without pulling heavy VM/Blockly bundles.
 * @param {string} slotName - canonical standalone slot identifier (e.g. `'AboutWindow'`, `'LoadingWindow'`).
 * @param {Function} BuiltInComponent - synchronous built-in React component.
 * @returns {Function} wrapped React component class.
 */
const createLiteAddonSlot = (slotName, BuiltInComponent) => {
    class LiteAddonSlot extends React.Component {
        static getDerivedStateFromError () {
            return {hasError: true, OverrideComponent: null};
        }

        constructor (props) {
            super(props);
            this.state = {
                OverrideComponent: null,
                hasError: false
            };
        }

        componentDidMount () {
            this._mounted = true;
            ipcRenderer.invoke('addons:get-boot-payload').then(payload => {
                if (!this._mounted || !payload || !payload.active || !payload.code) {
                    return;
                }
                const noop = () => {};
                const liteHost = {
                    apiVersion: 2,
                    slotNames: [slotName],
                    libs: {React, ipcRenderer},
                    registerSlot: (name, Comp) => {
                        if (this._mounted && name === slotName && typeof Comp === 'function') {
                            this.setState({OverrideComponent: Comp, hasError: false});
                        }
                    },
                    unregisterSlot: noop,
                    registerCommand: noop,
                    configureUploadBroadcast: noop,
                    resetUploadBroadcast: noop,
                    getScratchBlocks: () => null,
                    patchBlock: noop,
                    patchGenerator: noop,
                    registerBlockPack: noop,
                    registerToolboxModifier: () => noop,
                    refreshBlocksAndCode: noop,
                    resetAllBlockOverrides: noop,
                    getBlockAddonStats: () => ({}),
                    configureMenuBar: noop,
                    configureLayout: noop,
                    configureHardwareTools: noop,
                    getHardwareToolsConfig: () => ({}),
                    injectStyle: noop,
                    removeStyle: noop,
                    resetAllLayoutOverrides: noop,
                    getMenuBarConfig: () => ({}),
                    getLayoutConfig: () => ({}),
                    getLayoutAddonStats: () => ({}),
                    configureBoardPolicy: noop,
                    getBoardPolicy: () => ({}),
                    openCoreManager: () => false,
                    arduinoCore: {},
                    firmware: {},
                    configureRegistries: () => Promise.resolve({ok: false}),
                    getRegistries: () => Promise.resolve({ok: false}),
                    registerBlockContextMenu: () => noop,
                    unregisterBlockContextMenu: noop,
                    clearBlockContextMenus: noop,
                    configureBlockContextCapture: noop,
                    patchTranslations: noop,
                    resetTranslations: noop,
                    configureDefaultProject: noop,
                    onProjectLoaded: () => noop,
                    getSlot: () => null,
                    listCommands: () => [],
                    openExternal: url => ipcRenderer.invoke('app:open-external', url),
                    openDataFolder: target => ipcRenderer.invoke('app:open-data-folder', target),
                    showDialog: opts => ipcRenderer.invoke('app:show-message-box', opts),
                    getSystemInfo: () => ipcRenderer.invoke('app:get-system-summary'),
                    syncAddonNow: () => Promise.resolve({ok: false}),
                    checkAppUpdate: noop
                };
                try {
                    const prevExport = window.__MKEBLOCK_ADDON_EXPORT__;
                    window.__MKEBLOCK_ADDON_EXPORT__ = null;
                    const runner = new Function('MKEBlockAddonHost', payload.code); // eslint-disable-line no-new-func
                    runner(liteHost);
                    const exported = window.__MKEBLOCK_ADDON_EXPORT__;
                    window.__MKEBLOCK_ADDON_EXPORT__ = prevExport;
                    if (typeof exported === 'function') {
                        exported(liteHost);
                    } else if (exported && typeof exported.register === 'function') {
                        exported.register(liteHost);
                    }
                } catch (err) {
                    // Fall back safely to built-in UI on any standalone window evaluation issue.
                }
            })
                .catch(() => {});
        }

        componentWillUnmount () {
            this._mounted = false;
        }

        render () {
            const {OverrideComponent, hasError} = this.state;
            if (!hasError && OverrideComponent) {
                return React.createElement(OverrideComponent, Object.assign({}, this.props, {BuiltInComponent}));
            }
            return React.createElement(BuiltInComponent, this.props);
        }
    }

    return LiteAddonSlot;
};

export default createLiteAddonSlot;
