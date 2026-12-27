import formatMessage from 'format-message';
import ArgumentType from 'openblock-vm/src/extension-support/argument-type';
import BlockType from 'openblock-vm/src/extension-support/block-type';
import CommonPeripheral from 'openblock-vm/src/devices/common/common-peripheral';
import {
    getEsp32S3AnalogPinMenu,
    getEsp32S3DigitalPinMenu,
    isEsp32S3Device,
    isMakerEduN16R8Device
} from './esp32S3PinMenus';

const DEFAULT_PNPID_LIST = [
    'USB\\VID_1A86&PID_7523',
    'USB\\VID_1A86&PID_55D3',
    'USB\\VID_1A86&PID_55D4',
    'USB\\VID_10C4&PID_EA60',
    'USB\\VID_303A&PID_1001'
];

const DEFAULT_SERIAL_CONFIG = {
    baudRate: 115200,
    dataBits: 8,
    stopBits: 1,
    rts: false,
    dtr: false
};

const buildEsp32PinMenu = (deviceConfig = {}, originalDeviceId = '') => {
    if (isEsp32S3Device(originalDeviceId, deviceConfig)) {
        const hideUsbAndPsram = isMakerEduN16R8Device(originalDeviceId, deviceConfig);
        return getEsp32S3DigitalPinMenu({hideUsbAndPsram});
    }
    const pins = [
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
        17, 18, 19, 20, 21, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 47, 48
    ];
    return pins.map(pin => ({
        text: `IO${pin}`,
        value: String(pin)
    }));
};

const buildEsp32AnalogPinMenu = (deviceConfig = {}, originalDeviceId = '') => {
    if (isEsp32S3Device(originalDeviceId, deviceConfig)) {
        const hideUsb = isMakerEduN16R8Device(originalDeviceId, deviceConfig);
        return getEsp32S3AnalogPinMenu({hideUsb});
    }
    return buildEsp32PinMenu(deviceConfig, originalDeviceId);
};

class MicroPythonPeripheral extends CommonPeripheral {
    constructor (runtime, deviceId, originalDeviceId, deviceConfig = {}) {
        const pnpids = Array.isArray(deviceConfig.pnpidList) && deviceConfig.pnpidList.length > 0 ?
            deviceConfig.pnpidList.slice() :
            DEFAULT_PNPID_LIST.slice();
        const serialCfg = Object.assign({}, DEFAULT_SERIAL_CONFIG, deviceConfig.serialConfig || {});
        const deviceOpt = {
            type: 'microPython',
            library: [],
            chip: deviceConfig.chip || 'auto',
            flashAddress: deviceConfig.flashAddress || null,
            flashBaud: deviceConfig.flashBaud || null,
            eraseFlash: Boolean(deviceConfig.eraseFlash),
            firmwareUrl: deviceConfig.firmwareUrl || '',
            obmpyOptions: deviceConfig.obmpyOptions || null
        };
        super(runtime, deviceId, originalDeviceId, pnpids, serialCfg, deviceOpt);
    }
}

/**
 * Built-in VM device descriptor for generic MicroPython boards (ESP32, ESP32-S3, RP2040, etc.).
 */
class OpenBlockMicroPythonDevice {
    constructor (runtime, originalDeviceId, deviceConfig = {}) {
        this.runtime = runtime;
        this.originalDeviceId = originalDeviceId;
        this.deviceConfig = deviceConfig;
        this._realDeviceId = runtime.analysisRealDeviceId(originalDeviceId);
        this._peripheral = new MicroPythonPeripheral(
            this.runtime,
            this._realDeviceId,
            originalDeviceId,
            deviceConfig
        );
    }

    get DEVICE_ID () {
        return this._realDeviceId || 'microPython';
    }

    getInfo () {
        const pinMenu = buildEsp32PinMenu(this.deviceConfig, this.originalDeviceId);
        const analogMenu = buildEsp32AnalogPinMenu(this.deviceConfig, this.originalDeviceId);
        const levelMenu = [
            {
                text: formatMessage({
                    id: 'microPython.level.high',
                    default: 'HIGH (1)',
                    description: 'Digital high level'
                }),
                value: '1'
            },
            {
                text: formatMessage({
                    id: 'microPython.level.low',
                    default: 'LOW (0)',
                    description: 'Digital low level'
                }),
                value: '0'
            }
        ];

        return [
            {
                id: 'pins',
                name: formatMessage({
                    id: 'microPython.category.pins',
                    default: 'Pins',
                    description: 'MicroPython GPIO pins category'
                }),
                color1: '#4C97FF',
                color2: '#3373CC',
                color3: '#2E5EA8',
                blocks: [
                    {
                        opcode: 'setDigitalOutput',
                        blockType: BlockType.COMMAND,
                        text: formatMessage({
                            id: 'microPython.pins.setDigitalOutput',
                            default: 'set GPIO [PIN] output [LEVEL]',
                            description: 'Set MicroPython GPIO output level'
                        }),
                        arguments: {
                            PIN: {type: ArgumentType.STRING, menu: 'pins', defaultValue: '2'},
                            LEVEL: {type: ArgumentType.STRING, menu: 'level', defaultValue: '1'}
                        }
                    },
                    {
                        opcode: 'setPwmOutput',
                        blockType: BlockType.COMMAND,
                        text: formatMessage({
                            id: 'microPython.pins.setPwmOutput',
                            default: 'set PWM GPIO [PIN] duty [OUT]',
                            description: 'Set MicroPython PWM duty cycle'
                        }),
                        arguments: {
                            PIN: {type: ArgumentType.STRING, menu: 'pins', defaultValue: '2'},
                            OUT: {type: ArgumentType.UINT10_NUMBER, defaultValue: '512'}
                        }
                    },
                    {
                        opcode: 'readDigitalPin',
                        blockType: BlockType.BOOLEAN,
                        text: formatMessage({
                            id: 'microPython.pins.readDigitalPin',
                            default: 'read digital GPIO [PIN]',
                            description: 'Read MicroPython digital input pin'
                        }),
                        arguments: {
                            PIN: {type: ArgumentType.STRING, menu: 'pins', defaultValue: '2'}
                        }
                    },
                    {
                        opcode: 'readAnalogPin',
                        blockType: BlockType.REPORTER,
                        text: formatMessage({
                            id: 'microPython.pins.readAnalogPin',
                            default: 'read analog GPIO [PIN]',
                            description: 'Read MicroPython ADC analog pin'
                        }),
                        arguments: {
                            PIN: {type: ArgumentType.STRING, menu: 'analogPins', defaultValue: '1'}
                        }
                    }
                ],
                menus: {
                    pins: {items: pinMenu},
                    analogPins: {items: analogMenu},
                    level: {items: levelMenu}
                }
            },
            {
                id: 'serial',
                name: formatMessage({
                    id: 'microPython.category.console',
                    default: 'REPL / Time',
                    description: 'MicroPython REPL and timing category'
                }),
                color1: '#0FBD8C',
                color2: '#0DA57A',
                color3: '#0B8E69',
                blocks: [
                    {
                        opcode: 'printLine',
                        blockType: BlockType.COMMAND,
                        text: formatMessage({
                            id: 'microPython.serial.printLine',
                            default: 'print [VALUE]',
                            description: 'Print value to MicroPython serial console'
                        }),
                        arguments: {
                            VALUE: {type: ArgumentType.STRING, defaultValue: 'Hello MKEBlock'}
                        }
                    },
                    {
                        opcode: 'sleepMs',
                        blockType: BlockType.COMMAND,
                        text: formatMessage({
                            id: 'microPython.time.sleepMs',
                            default: 'sleep [MS] ms',
                            description: 'Delay milliseconds in MicroPython'
                        }),
                        arguments: {
                            MS: {type: ArgumentType.UINT16_NUMBER, defaultValue: '500'}
                        }
                    }
                ]
            }
        ];
    }
}

/**
 * Register MicroPython generators on `Blockly.Python` idempotently:
 *  - `event_whenmicropythonbegin` (missing in upstream openblock-blocks)
 *  - `control_wait` / `control_forever` aware of standard `microPython` (`time.sleep`) vs `microbit` (`sleep(ms)`)
 *  - `pins_*` and `serial_*` generators for `OpenBlockMicroPythonDevice`
 * @param {object} Blockly - `openblock-blocks` singleton.
 * @param {Function} getDevice - returns currently selected VM device descriptor (`{deviceId, type}`).
 */
const registerMicroPythonPythonGenerators = (Blockly, getDevice = () => null) => {
    if (!Blockly || !Blockly.Python || Blockly.Python.__mkeMicroPythonPatched) {
        return;
    }
    const Py = Blockly.Python;
    Py.__mkeMicroPythonPatched = true;

    const isStandardMicroPython = () => {
        const dev = typeof getDevice === 'function' ? getDevice() : null;
        return Boolean(dev && dev.type === 'microPython');
    };

    if (!Py.event_whenmicropythonbegin) {
        Py.event_whenmicropythonbegin = block => {
            const nextBlock = block && block.nextConnection && block.nextConnection.targetBlock();
            if (!nextBlock) {
                return 'pass\n';
            }
            return '';
        };
    }

    const origWait = Py.control_wait;
    Py.control_wait = function (block) {
        if (!isStandardMicroPython()) {
            return origWait ? origWait.call(this, block) : '';
        }
        Py.imports_.time = 'import time';
        const arg0 = Py.valueToCode(block, 'DURATION', Py.ORDER_NONE) || '1';
        return `time.sleep(float(${arg0}))\n`;
    };

    const origForever = Py.control_forever;
    Py.control_forever = function (block) {
        if (!isStandardMicroPython()) {
            return origForever ? origForever.call(this, block) : '';
        }
        let branch = Py.statementToCode(block, 'SUBSTACK');
        branch = Py.addLoopTrap(branch, block.id);
        if (block && typeof block.getRootBlock === 'function' &&
            block.getRootBlock().type === 'event_whenmicropythonbegin') {
            Py.firstLoop = false;
            branch += `${Py.INDENT}repeat()\n`;
        }
        if (!branch) {
            branch = `${Py.INDENT}pass\n`;
        }
        return `while True:\n${branch}`;
    };

    const origScrub = Py.scrub_;
    if (typeof origScrub === 'function') {
        Py.scrub_ = function (block, code) {
            const top = block && typeof block.getTopStackBlock === 'function' ?
                block.getTopStackBlock() :
                null;
            if (!isStandardMicroPython() || !block || block.getSurroundParent() !== null ||
                block.previousConnection === null || !top || top.type !== 'event_whenmicropythonbegin') {
                return origScrub.call(this, block, code);
            }
            if (code === null || !Py.check_(block)) {
                return '';
            }
            const inputValueType = typeof Blockly.INPUT_VALUE === 'undefined' ? 1 : Blockly.INPUT_VALUE;
            let commentCode = '';
            if (!block.outputConnection || !block.outputConnection.targetConnection) {
                const comment = typeof block.getCommentText === 'function' ? block.getCommentText() : '';
                if (comment) {
                    commentCode += `${Py.prefixLines(comment, '# ')}\n`;
                }
                const inputs = Array.isArray(block.inputList) ? block.inputList : [];
                for (let x = 0; x < inputs.length; x++) {
                    if (inputs[x].type === inputValueType) {
                        const childBlock = inputs[x].connection && inputs[x].connection.targetBlock();
                        if (childBlock) {
                            const nestedComment = Py.allNestedComments(childBlock);
                            if (nestedComment) {
                                commentCode += Py.prefixLines(nestedComment, '# ');
                            }
                        }
                    }
                }
            }
            const nextBlock = block.nextConnection && block.nextConnection.targetBlock();
            const nextCode = Py.blockToCode(nextBlock);
            return commentCode + code + nextCode;
        };
    }

    const origFinish = Py.finish;
    if (typeof origFinish === 'function') {
        Py.finish = function (code) {
            const out = origFinish.call(this, code);
            if (!isStandardMicroPython()) {
                return out;
            }
            return String(out || '').replace(/^# generated by OpenBlock\b/m, '# generated by MKEBlock (MicroPython)');
        };
    }

    const readDropdownOrInput = (block, name, fallback) => {
        const fieldVal = block && typeof block.getFieldValue === 'function' ? block.getFieldValue(name) : null;
        if (fieldVal !== null && typeof fieldVal !== 'undefined' && fieldVal !== '') {
            return String(fieldVal);
        }
        return Py.valueToCode(block, name, Py.ORDER_NONE) || fallback;
    };

    const blockGenerators = {
        pins_setDigitalOutput: block => {
            Py.imports_.machine_pin = 'from machine import Pin';
            const pin = readDropdownOrInput(block, 'PIN', '2');
            const level = readDropdownOrInput(block, 'LEVEL', '1');
            return `Pin(${pin}, Pin.OUT).value(${level})\n`;
        },
        pins_setPwmOutput: block => {
            Py.imports_.machine_pin = 'from machine import Pin';
            Py.imports_.machine_pwm = 'from machine import PWM';
            const pin = readDropdownOrInput(block, 'PIN', '2');
            const out = Py.valueToCode(block, 'OUT', Py.ORDER_NONE) || '512';
            return `PWM(Pin(${pin})).duty(int(${out}))\n`;
        },
        pins_readDigitalPin: block => {
            Py.imports_.machine_pin = 'from machine import Pin';
            const pin = readDropdownOrInput(block, 'PIN', '2');
            return [`bool(Pin(${pin}, Pin.IN).value())`, Py.ORDER_FUNCTION_CALL];
        },
        pins_readAnalogPin: block => {
            Py.imports_.machine_pin = 'from machine import Pin';
            Py.imports_.machine_adc = 'from machine import ADC';
            const pin = readDropdownOrInput(block, 'PIN', '1');
            return [`ADC(Pin(${pin})).read()`, Py.ORDER_FUNCTION_CALL];
        },
        serial_printLine: block => {
            const val = Py.valueToCode(block, 'VALUE', Py.ORDER_NONE) || '""';
            return `print(${val})\n`;
        },
        serial_sleepMs: block => {
            Py.imports_.time = 'import time';
            const ms = Py.valueToCode(block, 'MS', Py.ORDER_NONE) || '500';
            return `time.sleep_ms(int(${ms}))\n`;
        }
    };

    // VM prefixes device extension category IDs with `<deviceType>_` (e.g. `microPython_serial_printLine`).
    Object.keys(blockGenerators).forEach(shortOpcode => {
        const fn = blockGenerators[shortOpcode];
        Py[`microPython_${shortOpcode}`] = fn;
        Py[shortOpcode] = fn;
    });
    Py.time_sleepMs = Py.microPython_serial_sleepMs;
};

export {
    OpenBlockMicroPythonDevice,
    registerMicroPythonPythonGenerators
};
