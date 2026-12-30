import {ipcRenderer} from 'electron';
import formatMessage from 'format-message';
import ArgumentType from 'openblock-vm/src/extension-support/argument-type';
import BlockType from 'openblock-vm/src/extension-support/block-type';
import Cast from 'openblock-vm/src/util/cast';

import {
    clearExtensionBlockHelp,
    registerExtensionBlockHelp
} from './onlineTutorialsRuntime';

const SPRITE_DEV_STORAGE_KEY = 'mke_internal_sprite_builder';

let cachedUserCustomExtensions = [];
let cachedExtensionsDir = '';
let hasLoadedUserExtensions = false;
let addonExtensionBuilderPolicy = {
    allowSpriteBuilder: false
};
const extensionBuilderPolicyListeners = new Set();

const readLocalSpriteBuilderFlag = () => {
    try {
        return typeof window !== 'undefined' &&
            window.localStorage &&
            window.localStorage.getItem(SPRITE_DEV_STORAGE_KEY) === '1';
    } catch (err) {
        return false;
    }
};

const isSpriteExtensionBuilderEnabled = () => Boolean(
    addonExtensionBuilderPolicy.allowSpriteBuilder || readLocalSpriteBuilderFlag()
);

const emitExtensionBuilderPolicyChanged = () => {
    const enabled = isSpriteExtensionBuilderEnabled();
    extensionBuilderPolicyListeners.forEach(fn => {
        try {
            fn({allowSpriteBuilder: enabled});
        } catch (err) {
            // Ignore listener errors.
        }
    });
};

/**
 * Subscribe to Extension Builder policy updates (e.g. internal Sprite Builder toggle).
 * @param {Function} listener - callback receiving `{allowSpriteBuilder: boolean}`.
 * @returns {Function} unsubscribe callback.
 */
const subscribeExtensionBuilderPolicy = listener => {
    if (typeof listener !== 'function') {
        return () => {};
    }
    extensionBuilderPolicyListeners.add(listener);
    return () => extensionBuilderPolicyListeners.delete(listener);
};

/**
 * Configure Extension Builder policies from `myBlockAddon` (e.g. unlock Sprite JS builder internally).
 * @param {object} [policy] - `{allowSpriteBuilder: boolean}`.
 */
const setAddonExtensionBuilderPolicy = (policy = {}) => {
    addonExtensionBuilderPolicy = {
        allowSpriteBuilder: Boolean(policy && policy.allowSpriteBuilder)
    };
    emitExtensionBuilderPolicyChanged();
};

/**
 * Reset `myBlockAddon`-provided Extension Builder policy back to defaults.
 */
const clearAddonExtensionBuilderPolicy = () => {
    if (addonExtensionBuilderPolicy.allowSpriteBuilder) {
        addonExtensionBuilderPolicy = {allowSpriteBuilder: false};
        emitExtensionBuilderPolicyChanged();
    }
};

/**
 * Toggle internal MKE Sprite Extension Builder mode in `localStorage` (dev shortcut `Ctrl+Shift+Alt+S`).
 * @param {boolean} [explicitState] - optional explicit boolean state.
 * @returns {boolean} resulting active state.
 */
const toggleSpriteExtensionBuilderInternal = explicitState => {
    const next = typeof explicitState === 'boolean' ? explicitState : !readLocalSpriteBuilderFlag();
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            if (next) {
                window.localStorage.setItem(SPRITE_DEV_STORAGE_KEY, '1');
            } else {
                window.localStorage.removeItem(SPRITE_DEV_STORAGE_KEY);
            }
        }
    } catch (err) {
        // Ignore storage errors.
    }
    emitExtensionBuilderPolicyChanged();
    return isSpriteExtensionBuilderEnabled();
};

const getExtensionBuilderPolicy = () => ({
    allowSpriteBuilder: isSpriteExtensionBuilderEnabled()
});

/**
 * Synchronize per-extension and per-block Help/Tutorial rules into `onlineTutorialsRuntime`.
 * Per-block `blockHelp` entries take higher priority than extension-wide `tutorialId` prefixes,
 * while `myBlockAddon` OTA rules always take highest precedence.
 * @param {Array.<object>} [extensions] - custom or device extensions metadata list.
 */
const syncExtensionBlockHelpRules = (extensions = []) => {
    clearExtensionBlockHelp();
    if (!Array.isArray(extensions)) {
        return;
    }
    extensions.forEach(ext => {
        if (!ext || !ext.extensionId) {
            return;
        }
        const extId = String(ext.extensionId).trim();
        const defaultTutorialId = typeof ext.tutorialId === 'string' ? ext.tutorialId.trim() : '';
        const defaultHelpUrl = typeof ext.helpLink === 'string' && ext.helpLink.trim() ?
            ext.helpLink.trim() :
            (typeof ext.learnMore === 'string' ? ext.learnMore.trim() : '');
        const blockHelp = ext.blockHelp && typeof ext.blockHelp === 'object' && !Array.isArray(ext.blockHelp) ?
            ext.blockHelp :
            null;

        if (blockHelp) {
            Object.keys(blockHelp).forEach(opcode => {
                const entry = blockHelp[opcode];
                if (!entry || typeof entry !== 'object') {
                    return;
                }
                const tid = typeof entry.tutorialId === 'string' && entry.tutorialId.trim() ?
                    entry.tutorialId.trim() :
                    defaultTutorialId;
                const hUrl = typeof entry.helpUrl === 'string' && entry.helpUrl.trim() ?
                    entry.helpUrl.trim() :
                    defaultHelpUrl;
                if (tid || hUrl) {
                    registerExtensionBlockHelp({
                        id: `ext:${extId}:block:${opcode}`,
                        opcode,
                        tutorialId: tid,
                        tutorialStep: Number.isFinite(Number(entry.tutorialStep)) ?
                            Math.max(0, Math.floor(Number(entry.tutorialStep))) :
                            0,
                        helpUrl: hUrl,
                        priority: 10
                    });
                }
            });
        }

        if (defaultTutorialId || defaultHelpUrl) {
            registerExtensionBlockHelp({
                id: `ext:${extId}:prefix`,
                prefix: `${extId}_`,
                tutorialId: defaultTutorialId,
                tutorialStep: 0,
                helpUrl: defaultHelpUrl,
                priority: 0
            });
        }
    });
};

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
        syncExtensionBlockHelpRules(cachedUserCustomExtensions);
    } catch (err) {
        cachedUserCustomExtensions = [];
        syncExtensionBlockHelpRules([]);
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
        if (!ext || ext.target === 'sprite') {
            return;
        }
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
 * Extract ordered numeric Blockly placeholder signature (e.g. `1,2` from `"addr %1 mode %2"`),
 * or `null` if any token is zero/duplicated.
 * @param {string} message - localized Blockly message0 text.
 * @returns {string|null} canonical comma-joined sorted index list, or `null` when malformed.
 */
const getPlaceholderSignature = message => {
    const tokens = [];
    const seen = new Set();
    const re = /%(\d+)/g;
    let match = re.exec(String(message || ''));
    while (match) {
        const idx = Number(match[1]);
        if (idx <= 0 || seen.has(idx)) {
            return null;
        }
        seen.add(idx);
        tokens.push(idx);
        match = re.exec(String(message || ''));
    }
    tokens.sort((a, b) => a - b);
    return tokens.join(',');
};

/**
 * Backfill newly registered Blockly extension messages into any active locales that were not defined
 * by the extension's translations.js, and sanitize invalid/mismatched locale strings against English
 * so switching locales (e.g. `vi`) cannot crash `Blockly.Block.prototype.interpolate_`.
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
            const val = currentMap[key];
            if (typeof val === 'string' && val.trim() && (!(key in prevMap) || !(key in fallbackPool))) {
                if (!(key in prevMap)) {
                    fallbackPool[key] = val;
                }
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
            const baseStr = String((locales.en && locales.en[key]) || fallbackPool[key] || '');
            const baseSig = getPlaceholderSignature(baseStr);
            const locVal = locales[loc][key];
            const isMissingOrEmpty = typeof locVal !== 'string' || !locVal.trim();
            const isBrokenPlaceholders = !isMissingOrEmpty && baseSig !== null &&
                getPlaceholderSignature(locVal) !== baseSig;
            if (isMissingOrEmpty || isBrokenPlaceholders) {
                locales[loc][key] = baseStr;
            }
        });
    });

    const activeLocale = Blockly.ScratchMsgs.currentLocale_ || 'en';
    const activeMessages = locales[activeLocale] || fallbackPool;
    if (Blockly.Msg) {
        newKeys.forEach(key => {
            const val = activeMessages[key];
            Blockly.Msg[key] = (typeof val === 'string' && val.trim()) ? val : fallbackPool[key];
        });
    }
};

/**
 * Wrap `defineBlocks` so every custom device block's `init()` automatically cleans up and falls back
 * to English messages (or a minimal safe block) if an unexpected locale error throws in `Flyout.show`.
 * @param {Function|null} rawDefineBlocks - extension's `registerBlocks(Blockly)` function.
 * @returns {Function|null} wrapped `defineBlocks` callback.
 */
const wrapDefineBlocksWithLocaleGuard = rawDefineBlocks => {
    if (typeof rawDefineBlocks !== 'function') {
        return rawDefineBlocks;
    }
    return Blockly => {
        const blocksObj = Blockly && Blockly.Blocks;
        const prevInitMap = new Map();
        if (blocksObj) {
            Object.keys(blocksObj).forEach(k => {
                prevInitMap.set(k, blocksObj[k] && blocksObj[k].init);
            });
        }
        const result = rawDefineBlocks(Blockly) || Blockly;
        const updatedBlocksObj = (result && result.Blocks) || blocksObj;
        if (!updatedBlocksObj) {
            return result;
        }
        Object.keys(updatedBlocksObj).forEach(blockType => {
            const def = updatedBlocksObj[blockType];
            if (!def || typeof def.init !== 'function') {
                return;
            }
            if (prevInitMap.get(blockType) === def.init || def.init.__mkeGuarded) {
                return;
            }
            const origInit = def.init;
            const guardedWrapper = {
                init () {
                    try {
                        return origInit.call(this);
                    } catch (err) {
                        // eslint-disable-next-line no-console
                        console.warn(
                            `[MKEBlock] Block "${blockType}" init failed, retrying in English: ${err.message}`
                        );
                        const clearPartialBlock = blockInst => {
                            while (blockInst.inputList && blockInst.inputList.length > 0) {
                                blockInst.removeInput(blockInst.inputList[0].name, true);
                            }
                            if (blockInst.outputConnection && typeof blockInst.setOutput === 'function') {
                                blockInst.setOutput(false);
                            }
                            if (blockInst.previousConnection &&
                                typeof blockInst.setPreviousStatement === 'function') {
                                blockInst.setPreviousStatement(false);
                            }
                            if (blockInst.nextConnection && typeof blockInst.setNextStatement === 'function') {
                                blockInst.setNextStatement(false);
                            }
                        };
                        clearPartialBlock(this);
                        const locales = result && result.ScratchMsgs && result.ScratchMsgs.locales;
                        const savedMsg = result && result.Msg;
                        if (locales && locales.en && savedMsg) {
                            try {
                                result.Msg = Object.assign({}, savedMsg, locales.en);
                                return origInit.call(this);
                            } catch (retryErr) {
                                // eslint-disable-next-line no-console
                                console.error(
                                    `[MKEBlock] Block "${blockType}" English fallback failed: ${retryErr.message}`
                                );
                            } finally {
                                result.Msg = savedMsg;
                            }
                        }
                        clearPartialBlock(this);
                        if (typeof this.appendDummyInput === 'function') {
                            this.appendDummyInput().appendField(blockType);
                        }
                        if (typeof this.setColour === 'function') {
                            this.setColour('#D32F2F');
                        }
                    }
                }
            };
            guardedWrapper.init.__mkeGuarded = true;
            def.init = guardedWrapper.init;
        });
        return result;
    };
};

const buildSpriteExtensionInstance = (extensionId, scripts, runtime, locale) => {
    let interfaceTranslations = {};
    if (scripts && scripts.translations && scripts.translations.trim()) {
        try {
            const transModule = {exports: {}};
            // eslint-disable-next-line no-new-func
            const transFn = new Function('module', 'exports', `${scripts.translations}\nreturn module.exports;`);
            const exported = transFn(transModule, transModule.exports);
            if (exported && typeof exported.getInterfaceTranslations === 'function') {
                interfaceTranslations = exported.getInterfaceTranslations() || {};
            }
        } catch (err) {
            // Fall back to default English strings inside extension.js.
        }
    }

    const localizedMap = interfaceTranslations[locale] || {};
    const enMap = interfaceTranslations.en || {};
    const extFormatMessage = desc => {
        if (!desc || typeof desc !== 'object') {
            return String(desc || '');
        }
        return localizedMap[desc.id] || enMap[desc.id] || desc.default || desc.id || formatMessage(desc);
    };

    const code = (scripts && scripts.extension) || '';
    if (!code.trim()) {
        throw new Error(`Sprite extension "${extensionId}" has an empty extension.js file.`);
    }

    const extModule = {exports: {}};
    const exportsSlot = extModule.exports;
    // eslint-disable-next-line no-new-func
    const runner = new Function(
        'module',
        'exports',
        'BlockType',
        'ArgumentType',
        'Cast',
        'formatMessage',
        `var exports = arguments[1];\n${code}\nreturn {moduleExports: module.exports, localExports: exports};`
    );
    const evalRes = runner(extModule, exportsSlot, BlockType, ArgumentType, Cast, extFormatMessage);
    const exportedTarget = (evalRes && evalRes.moduleExports &&
        (typeof evalRes.moduleExports === 'function' ||
            Object.keys(evalRes.moduleExports).length > 0)) ?
        evalRes.moduleExports :
        (evalRes && evalRes.localExports);

    const deps = {
        BlockType,
        ArgumentType,
        Cast,
        formatMessage: extFormatMessage
    };

    let instance;
    if (typeof exportedTarget === 'function') {
        if (exportedTarget.prototype && typeof exportedTarget.prototype.getInfo === 'function') {
            instance = new exportedTarget(runtime, deps);
        } else {
            instance = exportedTarget(runtime, deps);
        }
    } else if (exportedTarget && typeof exportedTarget === 'object') {
        instance = exportedTarget;
    }

    if (!instance || typeof instance.getInfo !== 'function') {
        throw new Error(`Sprite extension "${extensionId}" extension.js must export an extension factory or class.`);
    }
    if (!instance.EXTENSION_ID) {
        instance.EXTENSION_ID = extensionId;
    }

    const origGetInfo = instance.getInfo.bind(instance);
    const cleanAlphaId = String(extensionId || 'customSpriteExt').replace(/[^a-zA-Z0-9]/g, '') || 'customSpriteExt';
    instance.getInfo = () => {
        const rawInfo = origGetInfo();
        const rawCats = Array.isArray(rawInfo) ? rawInfo : (rawInfo ? [rawInfo] : []);
        return rawCats.map((cat, idx) => {
            const safeCat = Object.assign({}, cat);
            const candidate = String(safeCat.id || `${cleanAlphaId}${idx > 0 ? idx + 1 : ''}`)
                .replace(/[^a-zA-Z0-9]/g, '');
            safeCat.id = candidate || `${cleanAlphaId}${idx + 1}`;
            return safeCat;
        });
    };

    return instance;
};

/**
 * Patch VM ExtensionManager so custom imported/created extensions appear in getDeviceExtensionsList()
 * and Sprite getExtensionsList(), loading cleanly from `<userData>/custom-extensions`.
 * @param {object} vm - OpenBlock VM instance.
 * @param {Function} getLocale - callback returning current UI locale.
 */
const patchVmCustomExtensions = (vm, getLocale) => {
    if (!vm || !vm.extensionManager || vm.extensionManager.__customExtensionsPatched) {
        return;
    }

    const extensionManager = vm.extensionManager;
    extensionManager.__customExtensionsPatched = true;
    refreshUserCustomExtensions(typeof getLocale === 'function' ? getLocale() : 'en');

    const origGetExtensionsList = extensionManager.getExtensionsList.bind(extensionManager);
    extensionManager.getExtensionsList = async (extensions = []) => {
        const locale = typeof getLocale === 'function' ? getLocale() : 'en';
        await refreshUserCustomExtensions(locale);
        const spriteCustomExts = cachedUserCustomExtensions
            .filter(ext => ext && ext.target === 'sprite')
            .map(ext => {
                const entry = Object.assign({}, ext, {
                    isLoaded: extensionManager.isExtensionLoaded(ext.extensionId)
                });
                if (ext.iconURL && !entry.insetIconURL) {
                    entry.insetIconURL = ext.iconURL;
                }
                return entry;
            });

        const baseList = Array.isArray(extensions) ? extensions.slice() : [];
        const customMap = new Map(spriteCustomExts.map(item => [item.extensionId, item]));
        const merged = baseList.map(item => {
            if (item && customMap.has(item.extensionId)) {
                const override = customMap.get(item.extensionId);
                customMap.delete(item.extensionId);
                return override;
            }
            return item;
        }).concat(Array.from(customMap.values()));

        return origGetExtensionsList(merged);
    };

    const origLoadExtensionURL = extensionManager.loadExtensionURL.bind(extensionManager);
    extensionManager.loadExtensionURL = async extensionURL => {
        const locale = typeof getLocale === 'function' ? getLocale() : 'en';
        if (!hasLoadedUserExtensions) {
            await refreshUserCustomExtensions(locale);
        }

        const customSpriteExt = cachedUserCustomExtensions.find(item =>
            item && item.target === 'sprite' && item.extensionId === extensionURL
        );
        if (customSpriteExt) {
            if (extensionManager.isExtensionLoaded(extensionURL)) {
                return;
            }
            const res = await ipcRenderer.invoke('custom-extensions:get-scripts', extensionURL, locale);
            if (!res || !res.ok || !res.scripts) {
                throw new Error((res && res.error) || `Failed to load custom sprite extension "${extensionURL}".`);
            }
            const instance = buildSpriteExtensionInstance(extensionURL, res.scripts, extensionManager.runtime, locale);
            const serviceName = extensionManager._registerInternalExtension(instance);
            extensionManager._loadedExtensions.set(extensionURL, serviceName);
            extensionManager.runtime.addScratchExtension(extensionURL);
            return;
        }

        return origLoadExtensionURL(extensionURL);
    };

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
                defineBlocks: wrapDefineBlocksWithLocaleGuard(global.registerBlocks),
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
    buildSpriteExtensionInstance,
    clearAddonExtensionBuilderPolicy,
    getCachedUserCustomExtensionsInfo,
    getExtensionBuilderPolicy,
    isSpriteExtensionBuilderEnabled,
    patchVmCustomExtensions,
    refreshUserCustomExtensions,
    setAddonExtensionBuilderPolicy,
    subscribeExtensionBuilderPolicy,
    syncExtensionBlockHelpRules,
    toggleSpriteExtensionBuilderInternal
};
