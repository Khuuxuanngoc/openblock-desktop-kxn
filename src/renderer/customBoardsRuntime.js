import {ipcRenderer} from 'electron';

import {normalizeCustomBoardConfig} from '../common/customBoards';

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

let cachedUserCustomBoards = [];
let cachedConfigDir = '';
let hasLoadedUserBoards = false;

/**
 * Refresh the cached list of user-added custom boards from the main process.
 * @returns {Promise<{boards: Array.<object>, configDir: string}>} loaded boards and config path.
 */
const refreshUserCustomBoards = async () => {
    try {
        const result = await ipcRenderer.invoke('custom-boards:list');
        cachedUserCustomBoards = Array.isArray(result && result.boards) ? result.boards : [];
        cachedConfigDir = (result && result.configDir) || '';
        hasLoadedUserBoards = true;
    } catch (err) {
        cachedUserCustomBoards = [];
    }
    return {
        boards: cachedUserCustomBoards,
        configDir: cachedConfigDir
    };
};

/**
 * Get all custom boards (built-in MakerEdu boards + user-added boards).
 * @returns {Array.<object>} combined custom board list.
 */
const getAllCustomBoards = () => {
    const byId = new Map();
    BUILTIN_CUSTOM_BOARDS.forEach(board => {
        byId.set(board.deviceId, board);
    });
    cachedUserCustomBoards.forEach(board => {
        if (!byId.has(board.deviceId)) {
            byId.set(board.deviceId, board);
        }
    });
    return Array.from(byId.values());
};

/**
 * Get cached user custom boards and config directory path.
 * @returns {{boards: Array.<object>, configDir: string}} cached user custom boards info.
 */
const getCachedUserCustomBoardsInfo = () => ({
    boards: cachedUserCustomBoards.slice(),
    configDir: cachedConfigDir
});

/**
 * Merge external devices (from openblock-resource) with custom boards.
 * @param {Array.<object>|undefined} externalDevices - devices returned by openblock-resource.
 * @param {Array.<object>} customBoards - built-in + user custom boards.
 * @returns {Array.<object>|undefined} merged device list.
 */
const mergeExternalAndCustomDevices = (externalDevices, customBoards) => {
    const clonedCustomBoards = customBoards.map(board => Object.assign({}, board));

    if (!Array.isArray(externalDevices) || externalDevices.length === 0) {
        return clonedCustomBoards.length > 0 ? clonedCustomBoards : externalDevices;
    }

    const existingIds = new Set(externalDevices.map(dev => dev.deviceId));
    const additions = clonedCustomBoards.filter(board => !existingIds.has(board.deviceId));
    return externalDevices.concat(additions);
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
 * custom FQBN/PNP/serial configs in loadDeviceURL().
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
    ]).then(([externalDevices]) => mergeExternalAndCustomDevices(externalDevices, getAllCustomBoards()));

    extensionManager.loadDeviceURL = async device => {
        if (!device || device.deviceId === 'null') {
            return origLoadDeviceURL(device);
        }

        if (!hasLoadedUserBoards) {
            await refreshUserCustomBoards();
        }

        const customBoard = getAllCustomBoards().find(item => item.deviceId === device.deviceId);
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

        await origLoadDeviceURL(resolvedDevice);

        if (customBoard || resolvedDevice.fqbn || resolvedDevice.firmware || resolvedDevice.serialConfig) {
            applyCustomPeripheralConfig(vm, resolvedDevice);
        }
    };
};

export {
    BUILTIN_CUSTOM_BOARDS,
    getAllCustomBoards,
    getCachedUserCustomBoardsInfo,
    patchVmExtensionManager,
    refreshUserCustomBoards
};
