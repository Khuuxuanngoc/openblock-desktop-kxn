import {ipcRenderer} from 'electron';

let cachedUserCustomExtensions = [];
let cachedExtensionsDir = '';
let hasLoadedUserExtensions = false;

/**
 * Refresh the cached list of user-installed custom extensions from the main process.
 * @param {string} [locale] - active UI locale.
 * @returns {Promise<{extensions: Array.<object>, extensionsDir: string}>} loaded extensions and dir path.
 */
const refreshUserCustomExtensions = async (locale = 'en') => {
    try {
        const result = await ipcRenderer.invoke('custom-extensions:list', locale);
        cachedUserCustomExtensions = Array.isArray(result && result.extensions) ? result.extensions : [];
        cachedExtensionsDir = (result && result.extensionsDir) || '';
        hasLoadedUserExtensions = true;
    } catch (err) {
        cachedUserCustomExtensions = [];
    }
    return {
        extensions: cachedUserCustomExtensions,
        extensionsDir: cachedExtensionsDir
    };
};

/**
 * Get cached user custom extensions and folder path.
 * @returns {{extensions: Array.<object>, extensionsDir: string}} cached extensions info.
 */
const getCachedUserCustomExtensionsInfo = () => ({
    extensions: cachedUserCustomExtensions.slice(),
    extensionsDir: cachedExtensionsDir
});

/**
 * Merge external extensions (from openblock-resource) with user-imported custom extensions.
 * @param {Array.<object>|undefined} externalExtensions - extensions returned by openblock-resource.
 * @param {Array.<object>} customExtensions - user-installed custom extensions.
 * @param {object} extensionManager - VM extensionManager instance.
 * @returns {Array.<object>} merged extensions list.
 */
const mergeExternalAndCustomExtensions = (externalExtensions, customExtensions, extensionManager) => {
    const customMap = new Map();
    customExtensions.forEach(ext => {
        const cloned = Object.assign({}, ext, {
            isLoaded: extensionManager.isDeviceExtensionLoaded(ext.extensionId)
        });
        customMap.set(ext.extensionId, cloned);
    });

    if (!Array.isArray(externalExtensions) || externalExtensions.length === 0) {
        return Array.from(customMap.values());
    }

    const merged = externalExtensions.map(ext => {
        if (customMap.has(ext.extensionId)) {
            const override = customMap.get(ext.extensionId);
            customMap.delete(ext.extensionId);
            return override;
        }
        return ext;
    });

    return merged.concat(Array.from(customMap.values()));
};

/**
 * Execute an extension JS script string via a temporary Blob script tag so global declarations bind to window.
 * @param {string} code - JavaScript source text.
 * @param {string} label - script label for error reporting.
 * @returns {Promise<void>} resolves when the script finishes executing.
 */
const loadScriptText = (code, label) => new Promise((resolve, reject) => {
    if (!code || !code.trim()) {
        resolve();
        return;
    }

    if (typeof global.exports === 'undefined') {
        global.exports = {};
    }

    const blob = new Blob([code], {type: 'application/javascript'});
    const blobUrl = URL.createObjectURL(blob);
    const script = document.createElement('script');
    script.async = false;
    script.src = blobUrl;

    const cleanup = () => {
        URL.revokeObjectURL(blobUrl);
        if (script.parentNode) {
            script.parentNode.removeChild(script);
        }
    };

    script.onload = () => {
        cleanup();
        resolve();
    };
    script.onerror = () => {
        cleanup();
        reject(new Error(`Failed to execute extension script: ${label}`));
    };

    document.head.appendChild(script);
});

/**
 * Backfill newly registered Blockly extension messages into any active locales that were not defined
 * by the extension's translations.js (e.g. Vietnamese when an extension only ships en/zh/ru).
 * @param {object} Blockly - ScratchBlocks instance.
 * @param {object} beforeLocales - snapshot of Blockly.ScratchMsgs.locales before registration.
 */
const backfillMissingBlockMessages = (Blockly, beforeLocales) => {
    if (!Blockly || !Blockly.ScratchMsgs || !Blockly.ScratchMsgs.locales) {
        return;
    }

    const locales = Blockly.ScratchMsgs.locales;
    const fallbackPool = {};

    const collectNewKeysFromLocale = loc => {
        const currentMap = locales[loc];
        if (!currentMap || typeof currentMap !== 'object') {
            return;
        }
        const prevMap = beforeLocales[loc] || {};
        Object.keys(currentMap).forEach(key => {
            if (!(key in prevMap) && !(key in fallbackPool)) {
                fallbackPool[key] = currentMap[key];
            }
        });
    };

    collectNewKeysFromLocale('en');
    Object.keys(locales).forEach(collectNewKeysFromLocale);

    const newKeys = Object.keys(fallbackPool);
    if (newKeys.length === 0) {
        return;
    }

    Object.keys(locales).forEach(loc => {
        if (!locales[loc] || typeof locales[loc] !== 'object') {
            locales[loc] = {};
        }
        newKeys.forEach(key => {
            if (typeof locales[loc][key] === 'undefined') {
                locales[loc][key] = fallbackPool[key];
            }
        });
    });

    const activeLocale = Blockly.ScratchMsgs.currentLocale_ || 'en';
    const activeMessages = locales[activeLocale] || fallbackPool;
    if (Blockly.Msg) {
        newKeys.forEach(key => {
            if (typeof activeMessages[key] === 'undefined') {
                Blockly.Msg[key] = fallbackPool[key];
            } else {
                Blockly.Msg[key] = activeMessages[key];
            }
        });
    }
};

/**
 * Patch VM ExtensionManager so custom imported/created extensions appear in getDeviceExtensionsList()
 * and load cleanly from `<userData>/custom-extensions` in loadDeviceExtension().
 * @param {object} vm - OpenBlock VM instance.
 * @param {Function} getLocale - callback returning current UI locale.
 */
const patchVmCustomExtensions = (vm, getLocale) => {
    if (!vm || !vm.extensionManager || vm.extensionManager.__customExtensionsPatched) {
        return;
    }

    const extensionManager = vm.extensionManager;
    extensionManager.__customExtensionsPatched = true;

    const origGetDeviceExtensionsList = extensionManager.getDeviceExtensionsList.bind(extensionManager);
    const origLoadDeviceExtension = extensionManager.loadDeviceExtension.bind(extensionManager);

    extensionManager.getDeviceExtensionsList = () => {
        const locale = typeof getLocale === 'function' ? getLocale() : 'en';
        return Promise.all([
            origGetDeviceExtensionsList(),
            refreshUserCustomExtensions(locale)
        ]).then(([externalExtensions]) => {
            const merged = mergeExternalAndCustomExtensions(
                externalExtensions,
                cachedUserCustomExtensions,
                extensionManager
            );
            extensionManager._deviceExtensionsList = merged;
            return merged;
        });
    };

    extensionManager.loadDeviceExtension = async deviceExtensionId => {
        const locale = typeof getLocale === 'function' ? getLocale() : 'en';
        if (!hasLoadedUserExtensions) {
            await refreshUserCustomExtensions(locale);
        }

        const customExt = cachedUserCustomExtensions.find(item => item.extensionId === deviceExtensionId);
        if (customExt) {
            const res = await ipcRenderer.invoke('custom-extensions:get-scripts', deviceExtensionId, locale);
            if (!res || !res.ok || !res.scripts) {
                throw new Error((res && res.error) || `Failed to load custom extension "${deviceExtensionId}".`);
            }

            const {scripts, extension} = res;

            global.registerToolboxs = null;
            global.registerBlocks = null;
            global.registerGenerators = null;
            global.registerBlocksMessages = null;

            await loadScriptText(scripts.toolbox, `${deviceExtensionId}/toolbox.js`);
            await loadScriptText(scripts.blocks, `${deviceExtensionId}/blocks.js`);
            await loadScriptText(scripts.translations, `${deviceExtensionId}/translations.js`);
            await loadScriptText(scripts.generator, `${deviceExtensionId}/generator.js`);

            const getToolboxXML = global.registerToolboxs;
            if (typeof getToolboxXML !== 'function') {
                throw new Error(`Extension "${deviceExtensionId}" toolbox.js did not define registerToolboxs().`);
            }

            extensionManager.runtime.addDeviceExtension(
                deviceExtensionId,
                getToolboxXML(),
                (extension && extension.library) || customExt.library || null
            );

            const rawDefineMessages = global.registerBlocksMessages;
            const defineMessages = typeof rawDefineMessages === 'function' ? Blockly => {
                const beforeLocales = {};
                if (Blockly && Blockly.ScratchMsgs && Blockly.ScratchMsgs.locales) {
                    Object.keys(Blockly.ScratchMsgs.locales).forEach(loc => {
                        beforeLocales[loc] = Object.assign({}, Blockly.ScratchMsgs.locales[loc]);
                    });
                }
                const result = rawDefineMessages(Blockly) || Blockly;
                backfillMissingBlockMessages(result, beforeLocales);
                return result;
            } : null;

            const deviceExtensionsRegister = {
                defineBlocks: global.registerBlocks,
                defineGenerators: global.registerGenerators,
                defineMessages: defineMessages
            };

            extensionManager.runtime.emit(
                extensionManager.runtime.constructor.DEVICE_EXTENSION_ADDED,
                deviceExtensionsRegister
            );
            return;
        }

        return origLoadDeviceExtension(deviceExtensionId);
    };
};

export {
    getCachedUserCustomExtensionsInfo,
    patchVmCustomExtensions,
    refreshUserCustomExtensions
};
