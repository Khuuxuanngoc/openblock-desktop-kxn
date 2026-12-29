import {ipcRenderer} from 'electron';

import {
    applyBoardOverride,
    normalizeCustomBoardConfig
} from '../common/customBoards';

import makerEduUnoPlusConfig from '../custom-boards/makerEduUnoPlus.json';
import makerEduUnoPlusIconURL from '../custom-boards/makerEduUnoPlus.svg';
import makerEduEsp32S3PlusConfig from '../custom-boards/makerEduEsp32S3Plus.json';
import makerEduEsp32S3PlusIconURL from '../custom-boards/makerEduEsp32S3Plus.svg';
import makerEduEsp32S3MicroPythonConfig from '../custom-boards/makerEduEsp32S3MicroPython.json';
import {
    OpenBlockMicroPythonDevice,
    registerMicroPythonPythonGenerators
} from './micropythonDeviceExtension';
import {getScratchBlocksInstance} from './addonBlocksBridge';
import {
    applyEsp32S3ArduinoPinMenus,
    getEsp32S3DigitalPinMenu,
    isEsp32S3Device,
    resolveEsp32S3PinOptions
} from './esp32S3PinMenus';

const BUILTIN_CUSTOM_BOARDS = [
    normalizeCustomBoardConfig(makerEduUnoPlusConfig, {
        isBuiltIn: true,
        iconDataURL: makerEduUnoPlusIconURL
    }),
    normalizeCustomBoardConfig(makerEduEsp32S3PlusConfig, {
        isBuiltIn: true,
        iconDataURL: makerEduEsp32S3PlusIconURL
    }),
    normalizeCustomBoardConfig(makerEduEsp32S3MicroPythonConfig, {
        isBuiltIn: true,
        iconDataURL: makerEduEsp32S3PlusIconURL
    })
];

const DEFAULT_POLICY = {
    settings: {
        hideDefaultBoards: false,
        visibleDefaultBoards: [],
        allowUserCustomBoards: false,
        allowedUserBaseBoards: null
    },
    overrides: {}
};

let cachedUserCustomBoards = [];
let cachedConfigDir = '';
let cachedBoardPolicy = DEFAULT_POLICY;
let addonBoardPolicy = null;
let hasLoadedUserBoards = false;
const boardPolicyListeners = new Set();

const getEffectiveBoardPolicy = () => {
    if (!addonBoardPolicy) {
        return cachedBoardPolicy;
    }
    const baseSettings = (cachedBoardPolicy && cachedBoardPolicy.settings) || DEFAULT_POLICY.settings;
    const addonSettings = (addonBoardPolicy && addonBoardPolicy.settings) || {};
    const mergedOverrides = Object.assign(
        {},
        (cachedBoardPolicy && cachedBoardPolicy.overrides) || {},
        (addonBoardPolicy && addonBoardPolicy.overrides) || {}
    );
    const addonBoards = Array.isArray(addonBoardPolicy.addonBoards) ? addonBoardPolicy.addonBoards : [];
    return {
        settings: Object.assign({}, baseSettings, addonSettings),
        overrides: mergedOverrides,
        addonBoards
    };
};

const emitBoardPolicyChanged = () => {
    const effective = getEffectiveBoardPolicy();
    boardPolicyListeners.forEach(fn => {
        try {
            fn(effective);
        } catch (err) {
            // Keep notifying other subscribers cleanly.
        }
    });
};

/**
 * Subscribe to effective board policy updates (for example when `myBlockAddon` configures board visibility).
 * @param {Function} listener - callback receiving merged board policy.
 * @returns {Function} unsubscribe function.
 */
const subscribeBoardPolicy = listener => {
    if (typeof listener !== 'function') {
        return () => {};
    }
    boardPolicyListeners.add(listener);
    return () => boardPolicyListeners.delete(listener);
};

/**
 * Set board visibility & override policy directly from `myBlockAddon`.
 * Automatically cleared on `Reset Built-in Only`.
 * @param {object} rawPolicy - board visibility & override policy options (`settings`, `overrides`, `addonBoards`).
 */
const setAddonBoardPolicy = (rawPolicy = {}) => {
    if (!rawPolicy || typeof rawPolicy !== 'object') {
        return;
    }
    const flatSettings = {};
    ['hideDefaultBoards', 'visibleDefaultBoards', 'allowUserCustomBoards', 'allowedUserBaseBoards']
        .forEach(key => {
            if (Object.prototype.hasOwnProperty.call(rawPolicy, key)) {
                flatSettings[key] = rawPolicy[key];
            }
        });
    const mergedRawSettings = Object.assign({}, flatSettings, rawPolicy.settings || {});
    const normalizedSettings = {};
    if (Object.prototype.hasOwnProperty.call(mergedRawSettings, 'hideDefaultBoards')) {
        normalizedSettings.hideDefaultBoards = Boolean(mergedRawSettings.hideDefaultBoards);
    }
    if (Array.isArray(mergedRawSettings.visibleDefaultBoards)) {
        normalizedSettings.visibleDefaultBoards = mergedRawSettings.visibleDefaultBoards.slice();
    }
    if (Object.prototype.hasOwnProperty.call(mergedRawSettings, 'allowUserCustomBoards')) {
        normalizedSettings.allowUserCustomBoards = mergedRawSettings.allowUserCustomBoards !== false;
    }
    if (Array.isArray(mergedRawSettings.allowedUserBaseBoards)) {
        normalizedSettings.allowedUserBaseBoards = mergedRawSettings.allowedUserBaseBoards.length > 0 ?
            mergedRawSettings.allowedUserBaseBoards.slice() :
            null;
    }

    const addonBoards = Array.isArray(rawPolicy.addonBoards) ?
        rawPolicy.addonBoards.map(raw => {
            try {
                return normalizeCustomBoardConfig(raw, {isBuiltIn: false});
            } catch (err) {
                return null;
            }
        }).filter(Boolean) :
        [];

    addonBoardPolicy = {
        settings: normalizedSettings,
        overrides: Object.assign({}, rawPolicy.overrides || {}),
        addonBoards
    };
    emitBoardPolicyChanged();
};

/**
 * Clear Addon-supplied board policy and restore default `boards.json` policy cleanly.
 */
const clearAddonBoardPolicy = () => {
    if (addonBoardPolicy !== null) {
        addonBoardPolicy = null;
        emitBoardPolicyChanged();
    }
};

/**
 * Normalize a board policy object safely.
 * @param {object} policy - raw policy object.
 * @returns {{settings: object, overrides: object}} normalized policy.
 */
const normalizePolicyObject = policy => {
    const rawSettings = (policy && policy.settings) || {};
    const rawOverrides = (policy && policy.overrides) || {};
    return {
        settings: {
            hideDefaultBoards: Boolean(rawSettings.hideDefaultBoards),
            visibleDefaultBoards: Array.isArray(rawSettings.visibleDefaultBoards) ?
                rawSettings.visibleDefaultBoards.slice() :
                [],
            allowUserCustomBoards: rawSettings.allowUserCustomBoards !== false,
            allowedUserBaseBoards: Array.isArray(rawSettings.allowedUserBaseBoards) &&
                rawSettings.allowedUserBaseBoards.length > 0 ?
                rawSettings.allowedUserBaseBoards.slice() :
                null
        },
        overrides: Object.assign({}, rawOverrides)
    };
};

/**
 * Resolve an override entry matching either full `deviceId` or short `id`.
 * @param {object} board - board descriptor.
 * @param {object} overrides - policy overrides map.
 * @returns {?object} matching override object or null.
 */
const findBoardOverride = (board, overrides) => {
    if (!board || !overrides) {
        return null;
    }
    if (board.deviceId && overrides[board.deviceId]) {
        return overrides[board.deviceId];
    }
    if (board.id && overrides[board.id]) {
        return overrides[board.id];
    }
    return null;
};

/**
 * Refresh the cached list of user-added custom boards and board policy from the main process.
 * @returns {Promise<{boards: Array.<object>, configDir: string, policy: object}>} loaded boards, dir, and policy.
 */
const refreshUserCustomBoards = async () => {
    try {
        const result = await ipcRenderer.invoke('custom-boards:list');
        cachedUserCustomBoards = Array.isArray(result && result.boards) ? result.boards : [];
        cachedConfigDir = (result && result.configDir) || '';
        if (result && result.policy) {
            cachedBoardPolicy = normalizePolicyObject(result.policy);
        }
        hasLoadedUserBoards = true;
    } catch (err) {
        cachedUserCustomBoards = [];
    }
    return {
        boards: cachedUserCustomBoards,
        configDir: cachedConfigDir,
        policy: getEffectiveBoardPolicy()
    };
};

/**
 * Sync board policy (`settings`, `overrides`, `defaultInstalled`) from GitHub `boards.json` without blocking UI.
 * @returns {Promise<{ok: boolean, policy: object, boards: Array.<object>}>} sync result.
 */
const syncOnlineBoardPolicy = async () => {
    try {
        const res = await ipcRenderer.invoke('online-boards:sync-policy');
        if (res && res.policy) {
            cachedBoardPolicy = normalizePolicyObject(res.policy);
        }
        if (res && Array.isArray(res.boards)) {
            cachedUserCustomBoards = res.boards;
            hasLoadedUserBoards = true;
        }
        emitBoardPolicyChanged();
        return res || {ok: false, policy: getEffectiveBoardPolicy(), boards: cachedUserCustomBoards};
    } catch (_) {
        return {ok: false, policy: getEffectiveBoardPolicy(), boards: cachedUserCustomBoards};
    }
};

/**
 * Get all custom boards (built-in MakerEdu boards + user-added/online/addon boards) with policy overrides applied.
 * @param {object} [policy] - optional policy override.
 * @returns {Array.<object>} combined custom board list.
 */
const getAllCustomBoards = (policy = getEffectiveBoardPolicy()) => {
    const overrides = (policy && policy.overrides) || {};
    const addonBoards = (policy && Array.isArray(policy.addonBoards)) ? policy.addonBoards : [];
    const byId = new Map();
    BUILTIN_CUSTOM_BOARDS.forEach(board => {
        byId.set(board.deviceId, applyBoardOverride(board, findBoardOverride(board, overrides)));
    });
    cachedUserCustomBoards.forEach(board => {
        if (!byId.has(board.deviceId)) {
            byId.set(board.deviceId, applyBoardOverride(board, findBoardOverride(board, overrides)));
        }
    });
    addonBoards.forEach(board => {
        if (board && board.deviceId) {
            byId.set(board.deviceId, applyBoardOverride(board, findBoardOverride(board, overrides)));
        }
    });
    return Array.from(byId.values());
};

/**
 * Get cached user custom boards, config directory path, and active board policy.
 * @returns {{boards: Array.<object>, configDir: string, policy: object}} cached info.
 */
const getCachedUserCustomBoardsInfo = () => ({
    boards: cachedUserCustomBoards.slice(),
    configDir: cachedConfigDir,
    policy: getEffectiveBoardPolicy()
});

/**
 * Get active effective board policy (`settings` + `overrides` + `addonBoards`).
 * @returns {{settings: object, overrides: object}} effective policy.
 */
const getCachedBoardPolicy = () => getEffectiveBoardPolicy();

/**
 * Merge external devices (from openblock-resource) with custom boards and enforce `hideDefaultBoards` / `overrides`.
 * @param {Array.<object>|undefined} externalDevices - devices returned by openblock-resource.
 * @param {Array.<object>} customBoards - built-in + user custom boards.
 * @param {object} [policy] - active board policy.
 * @returns {Array.<object>|undefined} merged device list ready for `makeDeviceLibrary()`.
 */
const mergeExternalAndCustomDevices = (externalDevices, customBoards, policy = cachedBoardPolicy) => {
    const settings = (policy && policy.settings) || DEFAULT_POLICY.settings;
    const overrides = (policy && policy.overrides) || {};

    const clonedCustomBoards = customBoards
        .map(board => applyBoardOverride(Object.assign({}, board), findBoardOverride(board, overrides)))
        .filter(board => board.hide !== true);

    if (settings.hideDefaultBoards) {
        const customIds = new Set(clonedCustomBoards.map(board => board.deviceId));
        const visibleDefaults = (settings.visibleDefaultBoards || [])
            .filter(id => id && id !== 'null' && !customIds.has(id))
            .map(id => {
                const baseObj = {deviceId: id};
                const ov = overrides[id];
                return ov ? applyBoardOverride(baseObj, ov) : baseObj;
            });

        const ordered = clonedCustomBoards.concat(visibleDefaults);
        if (ordered.length > 0) {
            ordered[0] = Object.assign({}, ordered[0], {isOrdered: true});
            return ordered;
        }
        return [{deviceId: 'arduinoUno', hide: true, isOrdered: true}];
    }

    if (!Array.isArray(externalDevices) || externalDevices.length === 0) {
        return clonedCustomBoards.length > 0 ? clonedCustomBoards : externalDevices;
    }

    const updatedExternals = externalDevices.map(dev => applyBoardOverride(dev, findBoardOverride(dev, overrides)));
    const existingIds = new Set(updatedExternals.map(dev => dev.deviceId));
    const additions = clonedCustomBoards.filter(board => !existingIds.has(board.deviceId));
    return updatedExternals.concat(additions);
};

/**
 * Post-process `makeDeviceLibrary(data)` result so overrides and `hide` apply cleanly even to built-in device IDs.
 * @param {Array.<object>} renderedList - array returned by `makeDeviceLibrary()`.
 * @param {object} [policy] - active board policy.
 * @returns {Array.<object>} final device library list.
 */
const applyPolicyToDeviceLibraryList = (renderedList, policy = getEffectiveBoardPolicy()) => {
    if (!Array.isArray(renderedList)) {
        return renderedList;
    }
    const settings = (policy && policy.settings) || DEFAULT_POLICY.settings;
    const overrides = (policy && policy.overrides) || {};
    const visibleDefaults = new Set(Array.isArray(settings.visibleDefaultBoards) ? settings.visibleDefaultBoards : []);
    const merged = renderedList.map(dev => {
        const ov = findBoardOverride(dev, overrides);
        const resolved = ov ? applyBoardOverride(dev, ov) : dev;
        if (resolved && Array.isArray(resolved.programMode) && resolved.programMode.includes('upload')) {
            return Object.assign({}, resolved, {defaultProgramMode: 'upload'});
        }
        return resolved;
    });

    if (settings.hideDefaultBoards) {
        return merged.filter(dev =>
            dev &&
            dev.hide !== true &&
            (dev.isCustomBoard || visibleDefaults.has(dev.deviceId))
        );
    }
    return merged.filter(dev => dev && dev.hide !== true);
};

/**
 * Apply custom board hardware/compiler settings to a loaded VM peripheral extension.
 * @param {object} vm - OpenBlock VM instance.
 * @param {object} device - resolved device descriptor.
 */
const applyCustomPeripheralConfig = (vm, device) => {
    if (!vm || !vm.runtime || !device || !device.deviceId) {
        return;
    }
    const realDeviceId = vm.runtime.analysisRealDeviceId(device.deviceId);
    const peripheral = vm.runtime.peripheralExtensions[realDeviceId];
    if (!peripheral) {
        return;
    }

    if (Array.isArray(device.pnpidList) && device.pnpidList.length > 0) {
        peripheral.pnpidList = device.pnpidList.slice();
    }

    const optionKeys = [
        'type', 'fqbn', 'firmware', 'firmwareUrl', 'chip',
        'flashAddress', 'flashBaud', 'eraseFlash', 'obmpyOptions', 'postUploadDelay'
    ];
    if (optionKeys.some(k => Object.prototype.hasOwnProperty.call(device, k) &&
        typeof device[k] !== 'undefined' && device[k] !== null && device[k] !== '')) {
        const nextOpt = Object.assign({}, peripheral.diveceOpt);
        if (device.type) {
            nextOpt.type = device.type;
        }
        if (device.fqbn) {
            nextOpt.fqbn = typeof device.fqbn === 'object' ? Object.assign({}, device.fqbn) : device.fqbn;
        }
        if (device.firmware) {
            nextOpt.firmware = device.firmware;
        }
        if (device.firmwareUrl) {
            nextOpt.firmwareUrl = device.firmwareUrl;
        }
        if (device.chip) {
            nextOpt.chip = device.chip;
        }
        if (device.flashAddress) {
            nextOpt.flashAddress = device.flashAddress;
        }
        if (device.flashBaud) {
            nextOpt.flashBaud = device.flashBaud;
        }
        if (Object.prototype.hasOwnProperty.call(device, 'eraseFlash')) {
            nextOpt.eraseFlash = Boolean(device.eraseFlash);
        }
        if (device.obmpyOptions && typeof device.obmpyOptions === 'object') {
            nextOpt.obmpyOptions = Object.assign({}, device.obmpyOptions);
        }
        if (device.postUploadDelay) {
            nextOpt.postUploadDelay = device.postUploadDelay;
        }
        peripheral.diveceOpt = nextOpt;
    }

    if (device.serialConfig && typeof device.serialConfig === 'object') {
        peripheral.serialConfig = Object.assign({}, peripheral.serialConfig, device.serialConfig);
        if (peripheral.serialConfig.baudRate) {
            vm.runtime.setRealtimeBaudrate(peripheral.serialConfig.baudRate);
        }
    }
};

const DEFAULT_FALLBACK_DIGITAL_PINS = [
    '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13'
].map(pin => [pin, pin]);

/**
 * Guard `ScratchBlocks.Device.getPinOptions(type)` so extensions calling it when switching boards,
 * loading before flyout items exist, or using `microPython_pin_setDigitalOutput` vs
 * `microPython_pins_setDigitalOutput` never throw `Cannot read properties of undefined`.
 * @param {object} ScratchBlocks - Blockly singleton.
 * @param {Function} getActiveDevice - returns currently selected device config or null.
 */
const installSafeDevicePinOptions = (ScratchBlocks, getActiveDevice = () => null) => {
    if (!ScratchBlocks || !ScratchBlocks.Device || typeof ScratchBlocks.Device.getPinOptions !== 'function') {
        return;
    }
    if (ScratchBlocks.Device.__mkeSafePinOptionsPatched) {
        return;
    }
    ScratchBlocks.Device.__mkeSafePinOptionsPatched = true;

    ScratchBlocks.Device.getPinOptions = type => {
        const readFlyoutPins = blockType => {
            try {
                const ws = ScratchBlocks.getMainWorkspace && ScratchBlocks.getMainWorkspace();
                const flyout = ws && typeof ws.getFlyout === 'function' ? ws.getFlyout() : null;
                const items = flyout && typeof flyout.getFlyoutItems === 'function' ?
                    flyout.getFlyoutItems() :
                    null;
                if (!Array.isArray(items)) {
                    return null;
                }
                const target = items.find(blk => blk && blk.type === blockType);
                const field = target && typeof target.getField === 'function' ? target.getField('PIN') : null;
                const opts = field && typeof field.getOptions === 'function' ? field.getOptions() : null;
                return Array.isArray(opts) && opts.length > 0 ? opts : null;
            } catch (err) {
                return null;
            }
        };

        const candidates = [type];
        if (type === 'microPython_pin_setDigitalOutput') {
            candidates.push('microPython_pins_setDigitalOutput', 'arduino_pin_setDigitalOutput');
        } else if (type === 'arduino_pin_setDigitalOutput') {
            candidates.push('microPython_pins_setDigitalOutput', 'microPython_pin_setDigitalOutput');
        }

        for (let i = 0; i < candidates.length; i++) {
            const opts = readFlyoutPins(candidates[i]);
            if (opts) {
                return opts;
            }
        }

        const activeDev = typeof getActiveDevice === 'function' ? getActiveDevice() : null;
        if (activeDev && isEsp32S3Device(activeDev.deviceId, activeDev)) {
            const s3Opts = getEsp32S3DigitalPinMenu(resolveEsp32S3PinOptions(activeDev.deviceId, activeDev))
                .map(entry => [entry.text, entry.value]);
            if (s3Opts.length > 0) {
                return s3Opts;
            }
        }
        return DEFAULT_FALLBACK_DIGITAL_PINS.slice();
    };
};

/**
 * Patch VM ExtensionManager so custom boards appear in getDeviceList() and apply
 * custom FQBN/PNP/serial/override configs in loadDeviceURL().
 * @param {object} vm - OpenBlock VM instance.
 */
const patchVmExtensionManager = vm => {
    if (!vm || !vm.extensionManager || vm.extensionManager.__customBoardsPatched) {
        return;
    }

    const extensionManager = vm.extensionManager;
    extensionManager.__customBoardsPatched = true;
    let activeResolvedDeviceConfig = null;
    installSafeDevicePinOptions(
        getScratchBlocksInstance(),
        () => activeResolvedDeviceConfig ||
            (vm.runtime && typeof vm.runtime.getDevice === 'function' ? vm.runtime.getDevice() : null)
    );
    if (typeof extensionManager._registerInternalExtension === 'function') {
        const origRegisterInternal = extensionManager._registerInternalExtension.bind(extensionManager);
        extensionManager._registerInternalExtension = extensionObject => {
            if (extensionObject &&
                extensionObject.DEVICE_ID === 'arduinoEsp32S3' &&
                typeof extensionObject.getInfo === 'function' &&
                !extensionObject.__mkeS3PinsPatched) {
                const origGetInfo = extensionObject.getInfo.bind(extensionObject);
                extensionObject.__mkeS3PinsPatched = true;
                extensionObject.getInfo = () => {
                    const activeDev = vm.runtime && typeof vm.runtime.getDevice === 'function' ?
                        vm.runtime.getDevice() : null;
                    const devId = activeDev && activeDev.deviceId ? activeDev.deviceId : 'arduinoEsp32S3';
                    return applyEsp32S3ArduinoPinMenus(origGetInfo(), devId, activeResolvedDeviceConfig);
                };
            }
            return origRegisterInternal(extensionObject);
        };
    }
    registerMicroPythonPythonGenerators(
        getScratchBlocksInstance(),
        () => (vm.runtime && vm.runtime.getDevice ? vm.runtime.getDevice() : null)
    );

    const origGetDeviceList = extensionManager.getDeviceList.bind(extensionManager);
    const origLoadDeviceURL = extensionManager.loadDeviceURL.bind(extensionManager);

    extensionManager.getDeviceList = () => Promise.all([
        origGetDeviceList(),
        refreshUserCustomBoards()
    ]).then(([externalDevices]) => {
        const activePolicy = getEffectiveBoardPolicy();
        return mergeExternalAndCustomDevices(
            externalDevices,
            getAllCustomBoards(activePolicy),
            activePolicy
        );
    });

    extensionManager.loadDeviceURL = async device => {
        if (!device || device.deviceId === 'null') {
            return origLoadDeviceURL(device);
        }

        if (!hasLoadedUserBoards) {
            await refreshUserCustomBoards();
        }

        const activePolicy = getEffectiveBoardPolicy();
        const overrides = (activePolicy && activePolicy.overrides) || {};
        const customBoard = getAllCustomBoards(activePolicy).find(item => item.deviceId === device.deviceId);
        let resolvedDevice = device;

        if (customBoard) {
            const pnpidList = (Array.isArray(device.pnpidList) && device.pnpidList.length > 0) ?
                device.pnpidList :
                ((Array.isArray(device.pnpIdList) && device.pnpIdList.length > 0) ?
                    device.pnpIdList :
                    customBoard.pnpidList);

            resolvedDevice = Object.assign({}, customBoard, device, {
                pnpidList: pnpidList
            });
        }

        resolvedDevice = applyBoardOverride(resolvedDevice, findBoardOverride(resolvedDevice, overrides));
        activeResolvedDeviceConfig = resolvedDevice;
        registerMicroPythonPythonGenerators(
            getScratchBlocksInstance(),
            () => (vm.runtime && vm.runtime.getDevice ? vm.runtime.getDevice() : null)
        );

        const realDeviceId = vm.runtime.analysisRealDeviceId(resolvedDevice.deviceId);
        const isGenericMicroPython = resolvedDevice.type === 'microPython' ||
            (typeof realDeviceId === 'string' && realDeviceId.startsWith('microPython'));

        if (isGenericMicroPython) {
            if (extensionManager.isDeviceLoaded(resolvedDevice.deviceId)) {
                return;
            }
            const oldDev = vm.runtime.getDevice();
            if (oldDev && oldDev.deviceId) {
                vm.runtime.disconnectPeripheral(oldDev.deviceId);
            }
            vm.runtime.setDevice({
                deviceId: resolvedDevice.deviceId,
                type: 'microPython',
                pnpIdList: resolvedDevice.pnpidList || []
            });
            vm.runtime.clearMonitor();
            const deviceInstance = new OpenBlockMicroPythonDevice(
                vm.runtime,
                resolvedDevice.deviceId,
                resolvedDevice
            );
            const serviceName = extensionManager._registerInternalExtension(deviceInstance);
            extensionManager._loadedDevice.clear();
            extensionManager._loadedDevice.set(resolvedDevice.deviceId, serviceName);
            extensionManager.clearExtensions();
            extensionManager.clearDeviceExtension();
            applyCustomPeripheralConfig(vm, resolvedDevice);
            return;
        }

        await origLoadDeviceURL(resolvedDevice);

        if (customBoard || findBoardOverride(resolvedDevice, overrides) ||
            resolvedDevice.fqbn || resolvedDevice.firmware || resolvedDevice.firmwareUrl ||
            resolvedDevice.serialConfig) {
            applyCustomPeripheralConfig(vm, resolvedDevice);
        }
    };
};

export {
    BUILTIN_CUSTOM_BOARDS,
    applyPolicyToDeviceLibraryList,
    clearAddonBoardPolicy,
    getAllCustomBoards,
    getCachedBoardPolicy,
    getCachedUserCustomBoardsInfo,
    installSafeDevicePinOptions,
    patchVmExtensionManager,
    refreshUserCustomBoards,
    setAddonBoardPolicy,
    subscribeBoardPolicy,
    syncOnlineBoardPolicy
};
