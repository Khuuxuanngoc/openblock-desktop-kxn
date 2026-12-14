import {ipcRenderer} from 'electron';

import {
    applyBoardOverride,
    normalizeCustomBoardConfig
} from '../common/customBoards';

import makerEduUnoPlusConfig from '../custom-boards/makerEduUnoPlus.json';
import makerEduUnoPlusIconURL from '../custom-boards/makerEduUnoPlus.svg';
import makerEduEsp32S3PlusConfig from '../custom-boards/makerEduEsp32S3Plus.json';
import makerEduEsp32S3PlusIconURL from '../custom-boards/makerEduEsp32S3Plus.svg';

const BUILTIN_CUSTOM_BOARDS = [
    normalizeCustomBoardConfig(makerEduUnoPlusConfig, {
        isBuiltIn: true,
        iconDataURL: makerEduUnoPlusIconURL
    }),
    normalizeCustomBoardConfig(makerEduEsp32S3PlusConfig, {
        isBuiltIn: true,
        iconDataURL: makerEduEsp32S3PlusIconURL
    })
];

const DEFAULT_POLICY = {
    settings: {
        hideDefaultBoards: false,
        visibleDefaultBoards: [],
        allowUserCustomBoards: true,
        allowedUserBaseBoards: null
    },
    overrides: {}
};

let cachedUserCustomBoards = [];
let cachedConfigDir = '';
let cachedBoardPolicy = DEFAULT_POLICY;
let hasLoadedUserBoards = false;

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
        policy: cachedBoardPolicy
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
        return res || {ok: false, policy: cachedBoardPolicy, boards: cachedUserCustomBoards};
    } catch (_) {
        return {ok: false, policy: cachedBoardPolicy, boards: cachedUserCustomBoards};
    }
};

/**
 * Get all custom boards (built-in MakerEdu boards + user-added/online-installed boards) with policy overrides applied.
 * @param {object} [policy] - optional policy override.
 * @returns {Array.<object>} combined custom board list.
 */
const getAllCustomBoards = (policy = cachedBoardPolicy) => {
    const overrides = (policy && policy.overrides) || {};
    const byId = new Map();
    BUILTIN_CUSTOM_BOARDS.forEach(board => {
        byId.set(board.deviceId, applyBoardOverride(board, findBoardOverride(board, overrides)));
    });
    cachedUserCustomBoards.forEach(board => {
        if (!byId.has(board.deviceId)) {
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
    policy: cachedBoardPolicy
});

/**
 * Get active cached board policy (`settings` + `overrides`).
 * @returns {{settings: object, overrides: object}} cached policy.
 */
const getCachedBoardPolicy = () => cachedBoardPolicy;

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
const applyPolicyToDeviceLibraryList = (renderedList, policy = cachedBoardPolicy) => {
    if (!Array.isArray(renderedList)) {
        return renderedList;
    }
    const overrides = (policy && policy.overrides) || {};
    return renderedList.map(dev => {
        const ov = findBoardOverride(dev, overrides);
        return ov ? applyBoardOverride(dev, ov) : dev;
    });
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

    if (device.fqbn || device.firmware || device.postUploadDelay) {
        const nextOpt = Object.assign({}, peripheral.diveceOpt);
        if (device.fqbn) {
            nextOpt.fqbn = typeof device.fqbn === 'object' ? Object.assign({}, device.fqbn) : device.fqbn;
        }
        if (device.firmware) {
            nextOpt.firmware = device.firmware;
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

    const origGetDeviceList = extensionManager.getDeviceList.bind(extensionManager);
    const origLoadDeviceURL = extensionManager.loadDeviceURL.bind(extensionManager);

    extensionManager.getDeviceList = () => Promise.all([
        origGetDeviceList(),
        refreshUserCustomBoards()
    ]).then(([externalDevices]) => mergeExternalAndCustomDevices(
        externalDevices,
        getAllCustomBoards(cachedBoardPolicy),
        cachedBoardPolicy
    ));

    extensionManager.loadDeviceURL = async device => {
        if (!device || device.deviceId === 'null') {
            return origLoadDeviceURL(device);
        }

        if (!hasLoadedUserBoards) {
            await refreshUserCustomBoards();
        }

        const overrides = (cachedBoardPolicy && cachedBoardPolicy.overrides) || {};
        const customBoard = getAllCustomBoards(cachedBoardPolicy).find(item => item.deviceId === device.deviceId);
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

        await origLoadDeviceURL(resolvedDevice);

        if (customBoard || findBoardOverride(resolvedDevice, overrides) ||
            resolvedDevice.fqbn || resolvedDevice.firmware || resolvedDevice.serialConfig) {
            applyCustomPeripheralConfig(vm, resolvedDevice);
        }
    };
};

export {
    BUILTIN_CUSTOM_BOARDS,
    applyPolicyToDeviceLibraryList,
    getAllCustomBoards,
    getCachedBoardPolicy,
    getCachedUserCustomBoardsInfo,
    patchVmExtensionManager,
    refreshUserCustomBoards,
    syncOnlineBoardPolicy
};
