/**
 * Built-in `State Machine` (`mkeStateMachine`) extension for both Device Upload Mode
 * (Arduino / MicroPython / micro:bit) and Sprite Mode.
 *
 * Uses the canonical `event_mkeStateMachine` / `event_mkeWhenState` / ... opcodes registered by
 * `nonBlockingStateBlocks.js` so existing projects and `myBlockAddon` OTA patches work seamlessly.
 */

import {
    STATE_MESSAGES_EN,
    STATE_MESSAGES_VI,
    getStateMachineBlocksXml
} from './nonBlockingStateBlocks';
import {registerNonBlockingTimerBlocks} from './nonBlockingTimerBlocks';

const STATE_MACHINE_EXTENSION_ID = 'mkeStateMachine';

const STATE_MACHINE_ICON_SVG = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
    '<rect width="64" height="64" rx="12" fill="#FFAB19"/>',
    '<circle cx="18" cy="20" r="8" fill="#FFFFFF"/>',
    '<circle cx="46" cy="20" r="8" fill="#FFFFFF"/>',
    '<circle cx="32" cy="46" r="8" fill="#FFFFFF"/>',
    '<path d="M26 20h10M43 27l-7 12M21 27l7 12" fill="none" stroke="#FFF3D6" ',
    'stroke-width="3.5" stroke-linecap="round"/>',
    '</svg>'
].join('');

const STATE_MACHINE_ICON_URI =
    `data:image/svg+xml;base64,${Buffer.from(STATE_MACHINE_ICON_SVG, 'utf8').toString('base64')}`;

const getLocalizedCopy = locale => {
    const isVi = String(locale || '').toLowerCase()
        .startsWith('vi');
    if (isVi) {
        return {
            name: 'Máy trạng thái',
            description: 'Tạo máy trạng thái non-blocking dạng switch/case với hẹn giờ chuyển bước tự động.'
        };
    }
    return {
        name: 'State Machine',
        description: 'Build flat non-blocking switch/case state machines with automatic step timers & transitions.'
    };
};

const buildDeviceStateMachineToolboxXML = () => [
    `<category name="%{BKY_MKE_STATE_MACHINE_CATEGORY}" id="${STATE_MACHINE_EXTENSION_ID}" `,
    'colour="#FFAB19" secondaryColour="#EC9C13">',
    '\n',
    getStateMachineBlocksXml(),
    '\n</category>'
].join('');

const createDeviceExtensionRegister = vm => ({
    defineMessages: Blockly => {
        if (Blockly && Blockly.ScratchMsgs && Blockly.ScratchMsgs.locales) {
            Blockly.ScratchMsgs.locales.en = Object.assign(
                {},
                STATE_MESSAGES_EN,
                Blockly.ScratchMsgs.locales.en || {}
            );
            Blockly.ScratchMsgs.locales.vi = Object.assign(
                {},
                STATE_MESSAGES_VI,
                Blockly.ScratchMsgs.locales.vi || {}
            );
        }
        return Blockly;
    },
    defineBlocks: Blockly => {
        registerNonBlockingTimerBlocks(Blockly, vm);
        return Blockly;
    },
    defineGenerators: Blockly => {
        registerNonBlockingTimerBlocks(Blockly, vm);
        return Blockly;
    }
});

class StateMachineExtension {
    constructor (runtime, getLocale = () => 'en') {
        this.runtime = runtime;
        this._getLocale = getLocale;
    }

    getInfo () {
        const copy = getLocalizedCopy(this._getLocale());
        return {
            id: STATE_MACHINE_EXTENSION_ID,
            name: copy.name,
            color1: '#FFAB19',
            color2: '#EC9C13',
            color3: '#CF8B17',
            menuIconURI: STATE_MACHINE_ICON_URI,
            blockIconURI: STATE_MACHINE_ICON_URI,
            blocks: []
        };
    }
}

/**
 * Patch `vm.extensionManager` to expose the built-in `State Machine` extension in both
 * the Device Extension Library and Sprite Extension Library.
 * @param {object} vm - OpenBlock VM instance.
 * @param {Function} [getLocale] - active locale getter.
 */
const patchVmStateMachineExtension = (vm, getLocale = () => 'en') => {
    if (!vm || !vm.extensionManager || vm.extensionManager.__stateMachineExtPatched) {
        return;
    }
    const extManager = vm.extensionManager;
    extManager.__stateMachineExtPatched = true;
    const deviceRegister = createDeviceExtensionRegister(vm);

    const origGetExtensionsList = extManager.getExtensionsList.bind(extManager);
    extManager.getExtensionsList = function (extensions = []) {
        const copy = getLocalizedCopy(getLocale());
        const baseList = Array.isArray(extensions) ? extensions.slice() : [];
        const withoutDup = baseList.filter(ext => ext && ext.extensionId !== STATE_MACHINE_EXTENSION_ID);
        withoutDup.unshift({
            name: copy.name,
            extensionId: STATE_MACHINE_EXTENSION_ID,
            iconURL: STATE_MACHINE_ICON_URI,
            insetIconURL: STATE_MACHINE_ICON_URI,
            description: copy.description,
            featured: true
        });
        return origGetExtensionsList(withoutDup);
    };

    const origLoadExtensionURL = extManager.loadExtensionURL.bind(extManager);
    extManager.loadExtensionURL = function (extensionURL) {
        if (extensionURL === STATE_MACHINE_EXTENSION_ID) {
            if (extManager.isExtensionLoaded(STATE_MACHINE_EXTENSION_ID)) {
                return Promise.resolve();
            }
            const instance = new StateMachineExtension(vm.runtime, getLocale);
            const serviceName = extManager._registerInternalExtension(instance);
            extManager._loadedExtensions.set(STATE_MACHINE_EXTENSION_ID, serviceName);
            vm.runtime.addScratchExtension(STATE_MACHINE_EXTENSION_ID);
            return Promise.resolve();
        }
        return origLoadExtensionURL(extensionURL);
    };

    const origGetDeviceExtensionsList = extManager.getDeviceExtensionsList.bind(extManager);
    extManager.getDeviceExtensionsList = function () {
        return origGetDeviceExtensionsList().then(list => {
            const copy = getLocalizedCopy(getLocale());
            const items = Array.isArray(list) ? list.slice() : [];
            const isLoaded = vm.runtime.isDeviceExtensionLoaded(STATE_MACHINE_EXTENSION_ID);
            const meta = {
                name: copy.name,
                extensionId: STATE_MACHINE_EXTENSION_ID,
                author: 'MakerEduVN',
                version: '1.0.0',
                iconURL: STATE_MACHINE_ICON_URI,
                description: copy.description,
                featured: true,
                tags: ['other'],
                supportDevice: ['*'],
                isLoaded
            };
            const filtered = items.filter(item => item && item.extensionId !== STATE_MACHINE_EXTENSION_ID);
            filtered.unshift(meta);
            extManager._deviceExtensionsList = filtered;
            return filtered;
        });
    };

    const origLoadDeviceExtension = extManager.loadDeviceExtension.bind(extManager);
    extManager.loadDeviceExtension = function (deviceExtensionId) {
        if (deviceExtensionId === STATE_MACHINE_EXTENSION_ID) {
            vm.runtime.addDeviceExtension(STATE_MACHINE_EXTENSION_ID, buildDeviceStateMachineToolboxXML(), null);
            vm.runtime.emit(vm.runtime.constructor.DEVICE_EXTENSION_ADDED, deviceRegister);
            return Promise.resolve();
        }
        return origLoadDeviceExtension(deviceExtensionId);
    };
};

export {
    STATE_MACHINE_EXTENSION_ID,
    STATE_MACHINE_ICON_URI,
    StateMachineExtension,
    buildDeviceStateMachineToolboxXML,
    patchVmStateMachineExtension
};
