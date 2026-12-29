import {ipcRenderer} from 'electron';
import PropTypes from 'prop-types';
import React from 'react';

import {
    attachVmToBlocksBridge,
    getBlockAddonStats,
    getScratchBlocksInstance,
    patchBlock,
    patchGenerator,
    refreshBlocksAndCode,
    registerBlockPack,
    registerToolboxModifier,
    resetAllBlockOverrides
} from './addonBlocksBridge';
import {
    configureHardwareTools,
    configureLayout,
    configureMenuBar,
    getHardwareToolsConfig,
    getLayoutAddonStats,
    getLayoutConfig,
    getMenuBarConfig,
    injectStyle,
    removeStyle,
    resetAllLayoutOverrides
} from './addonLayoutBridge';
import * as extensionBuilderUtils from '../common/extensionBuilder';
import {
    clearBlockContextMenus,
    configureBlockContextCapture,
    registerBlockContextMenu,
    unregisterBlockContextMenu
} from './blockContextCapture';
import {
    clearAddonBlockHelp,
    getBlockHelpRules,
    openTutorialDeck,
    registerBlockHelp,
    unregisterBlockHelp
} from './onlineTutorialsRuntime';
import {
    patchTranslations,
    resetTranslations
} from './customTranslationsBridge';
import {
    configureUploadBroadcast,
    resetUploadBroadcastOverrides
} from './uploadModeBroadcast';
import {
    clearAddonBoardPolicy,
    getCachedBoardPolicy,
    setAddonBoardPolicy
} from './customBoardsRuntime';
import {
    clearAddonExtensionBuilderPolicy,
    getExtensionBuilderPolicy,
    setAddonExtensionBuilderPolicy
} from './customExtensionsRuntime';

const ADDON_SLOT_NAMES = [
    'DeviceLibrary',
    'ExtensionLibrary',
    'ExtensionBuilder',
    'OnlineExtensionManagerModal',
    'BoardManagerModal',
    'CustomBoardModal',
    'AddonManagerModal',
    'ArduinoCoreModal',
    'UpdateModal',
    'TipsLibrary',
    'TutorialBuilderModal',
    'Cards',
    'BlockExportModal',
    'HardwareHeader',
    'HardwarePanel',
    'CodeEditorToolbar',
    'SerialMonitorToolbar',
    'WorkspaceOverlay',
    'MenuBar',
    'MenuBarTail',
    'AppLayout',
    'AboutWindow',
    'LoadingWindow'
];

const slotOverrides = new Map();
const registeredCommands = new Map();
const hostListeners = new Set();
const projectLoadedListeners = new Set();

let defaultProjectHook = null;
let defaultProjectHookApplied = false;
let latestProjectLifecycle = null;
let hostSharedLibs = {};

const hostRuntimeState = {
    initialized: false,
    loadedManifest: null,
    lastError: '',
    registeredSlots: [],
    blockStats: {patchedCount: 0, packCount: 0, modifierCount: 0},
    layoutStats: {styleCount: 0, extraButtonCount: 0, hasMenuBarConfig: false, hasLayoutConfig: false}
};

let hotUpdateListenerRegistered = false;

/**
 * Notify all subscribed UI slots and manager listeners when OTA addons change.
 */
const emitHostChanged = () => {
    hostRuntimeState.registeredSlots = Array.from(slotOverrides.keys());
    hostRuntimeState.blockStats = getBlockAddonStats();
    hostRuntimeState.layoutStats = getLayoutAddonStats();
    const snapshot = Object.assign({}, hostRuntimeState);
    hostListeners.forEach(listener => {
        try {
            listener(snapshot);
        } catch (err) {
            // Keep notifying other subscribers.
        }
    });
};

const setHostLastError = errMessage => {
    hostRuntimeState.lastError = String(errMessage || '');
    emitHostChanged();
};

/**
 * Subscribe to runtime changes in active addon slots/status.
 * @param {Function} listener - callback invoked on addon load/clear/override updates.
 * @returns {Function} unsubscribe function.
 */
const subscribeAddonHost = listener => {
    hostListeners.add(listener);
    return () => hostListeners.delete(listener);
};

/**
 * Return current snapshot of loaded addon runtime state.
 * @returns {object} `{initialized, loadedManifest, lastError, registeredSlots}`.
 */
const getAddonHostRuntimeState = () => Object.assign({}, hostRuntimeState);

/**
 * Register a React component override for one named Addon UI slot.
 * @param {string} slotName - canonical slot name from `ADDON_SLOT_NAMES`.
 * @param {Function} Component - React component class or function.
 */
const registerSlotOverride = (slotName, Component) => {
    if (!slotName || typeof Component !== 'function') {
        return;
    }
    slotOverrides.set(String(slotName), Component);
    emitHostChanged();
};

/**
 * Remove a registered UI slot override.
 * @param {string} slotName - target slot name.
 */
const unregisterSlotOverride = slotName => {
    if (slotOverrides.delete(String(slotName))) {
        emitHostChanged();
    }
};

/**
 * Remove all registered OTA slot overrides and commands, reverting to built-in UI components.
 */
const clearAllSlotOverrides = () => {
    slotOverrides.clear();
    registeredCommands.clear();
    projectLoadedListeners.clear();
    defaultProjectHook = null;
    defaultProjectHookApplied = false;
    resetUploadBroadcastOverrides();
    resetAllBlockOverrides();
    resetAllLayoutOverrides();
    clearBlockContextMenus();
    clearAddonBlockHelp();
    resetTranslations();
    clearAddonBoardPolicy();
    clearAddonExtensionBuilderPolicy();
    hostRuntimeState.loadedManifest = null;
    hostRuntimeState.lastError = '';
    emitHostChanged();
};

const isWorkspaceEmptyOfUserBlocks = vm => {
    if (!vm || !vm.runtime || !Array.isArray(vm.runtime.targets)) {
        return true;
    }
    return vm.runtime.targets.every(target => {
        const blocksObj = (target && target.blocks && target.blocks._blocks) || {};
        return Object.keys(blocksObj).length === 0;
    });
};

const runDefaultProjectHook = async lifecycle => {
    if (!defaultProjectHook || defaultProjectHookApplied || !lifecycle || !lifecycle.vm) {
        return;
    }
    if (lifecycle.hasInitialProject || !isWorkspaceEmptyOfUserBlocks(lifecycle.vm)) {
        return;
    }
    defaultProjectHookApplied = true;
    const vm = lifecycle.vm;
    const hookCfg = defaultProjectHook;
    const loadDevice = async (deviceId, deviceName, deviceType) => {
        if (!deviceId || !vm.extensionManager) {
            return;
        }
        const deviceObj = {
            deviceId,
            name: deviceName || deviceId,
            type: deviceType || 'arduino'
        };
        await vm.extensionManager.loadDeviceURL(deviceObj);
        if (typeof lifecycle.selectDevice === 'function') {
            lifecycle.selectDevice(deviceObj);
        }
    };
    const loadExtension = async extId => {
        if (!extId || !vm.extensionManager) {
            return;
        }
        await vm.extensionManager.loadExtensionURL(extId);
    };
    const loadDeviceExtension = async extId => {
        if (!extId || !vm.extensionManager) {
            return;
        }
        await vm.extensionManager.loadDeviceExtension(extId);
    };

    try {
        if (typeof hookCfg === 'function') {
            await hookCfg({
                vm,
                isInitialEmpty: Boolean(lifecycle.isInitialEmpty),
                loadDevice,
                loadExtension,
                loadDeviceExtension,
                setProjectTitle: lifecycle.setProjectTitle
            });
            return;
        }
        if (hookCfg && typeof hookCfg === 'object') {
            if (hookCfg.projectTitle && typeof lifecycle.setProjectTitle === 'function') {
                lifecycle.setProjectTitle(String(hookCfg.projectTitle));
            }
            if (hookCfg.deviceId) {
                await loadDevice(hookCfg.deviceId, hookCfg.deviceName, hookCfg.deviceType);
            }
            if (Array.isArray(hookCfg.deviceExtensions)) {
                for (const devExtId of hookCfg.deviceExtensions) {
                    await loadDeviceExtension(devExtId);
                }
            }
            if (Array.isArray(hookCfg.extensions)) {
                for (const extId of hookCfg.extensions) {
                    await loadExtension(extId);
                }
            }
            if (typeof hookCfg.onReady === 'function') {
                await hookCfg.onReady({
                    vm,
                    isInitialEmpty: Boolean(lifecycle.isInitialEmpty),
                    loadDevice,
                    loadExtension,
                    loadDeviceExtension,
                    setProjectTitle: lifecycle.setProjectTitle
                });
            }
        }
    } catch (err) {
        // Keep app usable even if an OTA default project hook fails.
    }
};

/**
 * Configure default device / extensions / callback applied when MKEBlock opens into an empty project.
 * @param {object|Function} configOrFn - config `{deviceId, extensions, deviceExtensions, projectTitle, onReady}`
 * or callback function.
 */
const configureDefaultProject = configOrFn => {
    if (!configOrFn || (typeof configOrFn !== 'object' && typeof configOrFn !== 'function')) {
        return;
    }
    defaultProjectHook = configOrFn;
    defaultProjectHookApplied = false;
    if (latestProjectLifecycle) {
        runDefaultProjectHook(latestProjectLifecycle);
    }
};

/**
 * Subscribe to project-loaded lifecycle events in `myBlockAddon`.
 * @param {Function} listener - callback receiving `{vm, hasInitialProject, isInitialEmpty, filePath}`.
 * @returns {Function} unsubscribe callback.
 */
const onProjectLoaded = listener => {
    if (typeof listener !== 'function') {
        return () => {};
    }
    projectLoadedListeners.add(listener);
    return () => projectLoadedListeners.delete(listener);
};

/**
 * Notify `addonRuntime` when initial or user-opened project completes loading in `ScratchDesktopGUIHOC`.
 * @param {object} lifecycle - `{vm, hasInitialProject, isInitialEmpty, filePath, selectDevice, setProjectTitle}`.
 */
const notifyProjectLifecycle = lifecycle => {
    latestProjectLifecycle = Object.assign({}, lifecycle || {});
    if (latestProjectLifecycle.hasInitialProject) {
        defaultProjectHookApplied = true;
    } else {
        runDefaultProjectHook(latestProjectLifecycle);
    }
    projectLoadedListeners.forEach(fn => {
        try {
            fn(latestProjectLifecycle);
        } catch (err) {
            // Keep notifying other subscribers cleanly.
        }
    });
};

/**
 * Look up an active OTA component override for a slot, or null if using built-in code.
 * @param {string} slotName - slot identifier.
 * @returns {?Function} override React component or null.
 */
const getSlotOverride = slotName => slotOverrides.get(String(slotName)) || null;

/**
 * Register a named imperative command exposed by an addon bundle.
 * @param {string} commandId - unique command identifier.
 * @param {object} meta - `{title, run}` command descriptor.
 */
const registerCommand = (commandId, meta) => {
    if (!commandId || !meta || typeof meta.run !== 'function') {
        return;
    }
    registeredCommands.set(String(commandId), meta);
    emitHostChanged();
};

/**
 * Evaluate and activate an addon renderer bundle string inside the controlled Host API context.
 * @param {string} code - verified JavaScript bundle code.
 * @param {object} [manifest] - addon manifest metadata.
 * @returns {Promise<object>} activation status `{ok, error}`.
 */
const executeAddonBundleCode = async (code, manifest = null) => {
    if (!code || typeof code !== 'string') {
        return {ok: false, error: 'Empty addon bundle code.'};
    }

    clearAllSlotOverrides();
    hostRuntimeState.loadedManifest = manifest;
    hostRuntimeState.lastError = '';
    if (typeof window !== 'undefined') {
        window.__MKEBLOCK_ADDON_EXPORT__ = null;
    }

    try {
        const runner = new Function('MKEBlockAddonHost', code); // eslint-disable-line no-new-func
        runner(typeof window === 'undefined' ? null : window.MKEBlockAddonHost);

        if (typeof window !== 'undefined' && window.__MKEBLOCK_ADDON_EXPORT__) {
            const exported = window.__MKEBLOCK_ADDON_EXPORT__;
            let registerFn = null;
            if (typeof exported === 'function') {
                registerFn = exported;
            } else if (exported && typeof exported.register === 'function') {
                registerFn = exported.register;
            }
            if (registerFn) {
                registerFn(window.MKEBlockAddonHost);
            }
        }

        emitHostChanged();
        await ipcRenderer.invoke('addons:confirm-healthy');
        return {ok: true};
    } catch (err) {
        clearAllSlotOverrides();
        hostRuntimeState.lastError = err.message || 'Addon execution error.';
        emitHostChanged();
        return {
            ok: false,
            error: hostRuntimeState.lastError
        };
    }
};

/**
 * Initialize `window.MKEBlockAddonHost` once during renderer startup and load active OTA bundle if any.
 * Automatically rolls back on startup failure so broken OTA code never bricks the desktop app.
 * @param {object} libs - shared host libraries (`{React, PropTypes, connect, VM, ipcRenderer, ...}`).
 * @returns {Promise<object>} boot result.
 */
const initAddonHost = async (libs = {}) => {
    if (typeof window !== 'undefined') {
        hostSharedLibs = Object.assign({}, hostSharedLibs, libs);
        const mergedLibs = Object.assign({
            React,
            PropTypes,
            ipcRenderer,
            extensionBuilder: extensionBuilderUtils
        }, hostSharedLibs);
        mergedLibs.electronCompat = {ipcRenderer: mergedLibs.ipcRenderer};
        mergedLibs.reactReduxCompat = {connect: mergedLibs.connect};
        mergedLibs.reactIntlCompat = {
            FormattedMessage: mergedLibs.FormattedMessage,
            defineMessages: mergedLibs.defineMessages
        };
        if (mergedLibs.vm) {
            attachVmToBlocksBridge(mergedLibs.vm);
        }
        window.MKEBlockAddonHost = {
            apiVersion: 2,
            libs: mergedLibs,
            slotNames: ADDON_SLOT_NAMES.slice(),
            registerSlot: registerSlotOverride,
            unregisterSlot: unregisterSlotOverride,
            registerCommand,
            configureUploadBroadcast,
            resetUploadBroadcast: resetUploadBroadcastOverrides,
            getScratchBlocks: getScratchBlocksInstance,
            patchBlock: (blockType, patch) => {
                patchBlock(blockType, patch);
                emitHostChanged();
            },
            patchGenerator: (targetLang, patch) => {
                patchGenerator(targetLang, patch);
                emitHostChanged();
            },
            registerBlockPack: pack => {
                registerBlockPack(pack);
                emitHostChanged();
            },
            registerToolboxModifier: fn => {
                const unsub = registerToolboxModifier(fn);
                emitHostChanged();
                return () => {
                    unsub();
                    emitHostChanged();
                };
            },
            refreshBlocksAndCode,
            resetAllBlockOverrides: () => {
                resetAllBlockOverrides();
                emitHostChanged();
            },
            getBlockAddonStats,
            configureMenuBar: config => {
                configureMenuBar(config);
                emitHostChanged();
            },
            configureLayout: config => {
                configureLayout(config);
                emitHostChanged();
            },
            configureHardwareTools: config => {
                configureHardwareTools(config);
                emitHostChanged();
            },
            getHardwareToolsConfig,
            injectStyle: (id, cssText) => {
                const ok = injectStyle(id, cssText);
                emitHostChanged();
                return ok;
            },
            removeStyle: id => {
                const ok = removeStyle(id);
                emitHostChanged();
                return ok;
            },
            resetAllLayoutOverrides: () => {
                resetAllLayoutOverrides();
                emitHostChanged();
            },
            getMenuBarConfig,
            getLayoutConfig,
            getLayoutAddonStats,
            configureBoardPolicy: policy => {
                setAddonBoardPolicy(policy);
                emitHostChanged();
            },
            getBoardPolicy: getCachedBoardPolicy,
            configureExtensionBuilder: policy => {
                setAddonExtensionBuilderPolicy(policy);
                emitHostChanged();
            },
            getExtensionBuilderConfig: getExtensionBuilderPolicy,
            configureRegistries: config => ipcRenderer.invoke('addons:configure-registries', config || {}),
            getRegistries: () => ipcRenderer.invoke('addons:get-registries'),
            registerBlockContextMenu: (idOrDesc, maybeDesc) => registerBlockContextMenu(idOrDesc, maybeDesc),
            unregisterBlockContextMenu: id => unregisterBlockContextMenu(id),
            clearBlockContextMenus,
            configureBlockContextCapture,
            registerBlockHelp: (ruleOrMap, maybeMeta) => registerBlockHelp(ruleOrMap, maybeMeta),
            unregisterBlockHelp: id => unregisterBlockHelp(id),
            clearBlockHelpOverrides: clearAddonBlockHelp,
            getBlockHelpRules,
            openTutorial: (tutorialId, stepIndex = 0) => openTutorialDeck(tutorialId, stepIndex),
            patchTranslations: (localeOrMap, entries) => {
                const applied = patchTranslations(localeOrMap, entries);
                emitHostChanged();
                return applied;
            },
            resetTranslations: () => {
                resetTranslations();
                emitHostChanged();
            },
            configureDefaultProject,
            onProjectLoaded,
            openCoreManager: () => {
                if (typeof hostSharedLibs.openCoreManager === 'function') {
                    hostSharedLibs.openCoreManager();
                    return true;
                }
                return false;
            },
            firmware: {
                listPorts: () => ipcRenderer.invoke('firmware:list-ports'),
                download: options => ipcRenderer.invoke('firmware:download', options || {}),
                flash: options => ipcRenderer.invoke('firmware:flash', options || {}),
                abort: () => ipcRenderer.invoke('firmware:abort'),
                onProgress: listener => {
                    if (typeof listener !== 'function') {
                        return () => {};
                    }
                    const handler = (event, payload) => listener(payload);
                    ipcRenderer.on('firmware:progress', handler);
                    return () => ipcRenderer.removeListener('firmware:progress', handler);
                }
            },
            arduinoCore: {
                getStatus: () => ipcRenderer.invoke('arduino-core:get-status'),
                addUrl: url => ipcRenderer.invoke('arduino-core:add-url', url),
                removeUrl: url => ipcRenderer.invoke('arduino-core:remove-url', url),
                updateIndex: () => ipcRenderer.invoke('arduino-core:update-index'),
                search: (query, autoUpdate = false) =>
                    ipcRenderer.invoke('arduino-core:search', query, autoUpdate),
                listBoards: filter => ipcRenderer.invoke('arduino-core:list-boards', filter),
                boardDetails: fqbn => ipcRenderer.invoke('arduino-core:board-details', fqbn),
                install: coreId => ipcRenderer.invoke('arduino-core:install', coreId),
                uninstall: coreId => ipcRenderer.invoke('arduino-core:uninstall', coreId),
                onProgress: listener => {
                    if (typeof listener !== 'function') {
                        return () => {};
                    }
                    const handler = (event, payload) => listener(payload);
                    ipcRenderer.on('arduino-core:progress', handler);
                    return () => ipcRenderer.removeListener('arduino-core:progress', handler);
                }
            },
            getSlot: getSlotOverride,
            listCommands: () => Array.from(registeredCommands.keys()),
            openExternal: url => ipcRenderer.invoke('app:open-external', url),
            openDataFolder: (target = 'userData') => ipcRenderer.invoke('app:open-data-folder', target),
            showDialog: options => ipcRenderer.invoke('app:show-message-box', options),
            getSystemInfo: () => ipcRenderer.invoke('app:get-system-summary'),
            syncAddonNow: () => ipcRenderer.invoke('addons:sync-silent'),
            checkAppUpdate: () => ipcRenderer.send('reqeustCheckUpdate')
        };
    }

    if (hostRuntimeState.initialized) {
        return {ok: true, alreadyInitialized: true};
    }
    hostRuntimeState.initialized = true;

    if (!hotUpdateListenerRegistered && ipcRenderer && typeof ipcRenderer.on === 'function') {
        hotUpdateListenerRegistered = true;
        ipcRenderer.on('addons:hot-updated', (event, payload) => {
            if (payload && payload.code) {
                executeAddonBundleCode(payload.code, payload.manifest || null);
            }
        });
    }

    try {
        const payload = await ipcRenderer.invoke('addons:get-boot-payload');
        if (payload && payload.active && payload.code) {
            const execRes = await executeAddonBundleCode(payload.code, payload.manifest || null);
            if (!execRes.ok) {
                await ipcRenderer.invoke('addons:rollback', execRes.error || 'Runtime boot failure');
                return {ok: false, rolledBack: true, error: execRes.error};
            }
            return {ok: true, active: true, manifest: payload.manifest};
        }
        if (payload && payload.rolledBack) {
            setHostLastError('Previous OTA addon caused repeated startup failures and was rolled back.');
        }
        return {ok: true, active: false};
    } catch (err) {
        const errMsg = err.message || 'Addon boot initialization failed.';
        hostRuntimeState.lastError = errMsg;
        emitHostChanged();
        return {ok: false, error: errMsg};
    }
};

/**
 * Wrap a built-in component so any OTA override registered for `slotName` swaps in dynamically,
 * with a built-in React ErrorBoundary falling back safely to `FallbackComponent` if an override throws.
 * @param {string} slotName - canonical slot key.
 * @param {Function} FallbackComponent - built-in component shipped inside the app.
 * @returns {Function} wrapped React component.
 */
const createAddonSlotComponent = (slotName, FallbackComponent) => {
    class AddonSlotBoundary extends React.Component {
        static getDerivedStateFromError () {
            return {hasOverrideError: true};
        }

        constructor (props) {
            super(props);
            this.state = {
                overrideComponent: getSlotOverride(slotName),
                hasOverrideError: false
            };
        }

        componentDidMount () {
            this._unsubscribe = subscribeAddonHost(() => {
                const nextOverride = getSlotOverride(slotName);
                this.setState(prev => ({
                    overrideComponent: nextOverride,
                    hasOverrideError: nextOverride === prev.overrideComponent ? prev.hasOverrideError : false
                }));
            });
        }

        componentDidCatch (error) {
            hostRuntimeState.lastError = `Slot "${slotName}" override failed: ${error.message}`;
            emitHostChanged();
        }

        componentWillUnmount () {
            if (this._unsubscribe) {
                this._unsubscribe();
            }
        }

        render () {
            const Override = (!this.state.hasOverrideError && this.state.overrideComponent) ?
                this.state.overrideComponent :
                null;
            if (Override) {
                return React.createElement(Override, this.props);
            }
            return React.createElement(FallbackComponent, this.props);
        }
    }

    AddonSlotBoundary.displayName = `AddonSlot(${slotName})`;
    return AddonSlotBoundary;
};

export {
    ADDON_SLOT_NAMES,
    clearAllSlotOverrides,
    configureDefaultProject,
    createAddonSlotComponent,
    executeAddonBundleCode,
    getAddonHostRuntimeState,
    getSlotOverride,
    initAddonHost,
    notifyProjectLifecycle,
    onProjectLoaded,
    registerCommand,
    registerSlotOverride,
    subscribeAddonHost,
    unregisterSlotOverride
};
