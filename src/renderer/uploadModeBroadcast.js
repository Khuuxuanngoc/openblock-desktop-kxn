const ArgumentType = require('openblock-vm/src/extension-support/argument-type');
const BlockType = require('openblock-vm/src/extension-support/block-type');
const Thread = require('openblock-vm/src/engine/thread');
const execute = require('openblock-vm/src/engine/execute');

const UPLOAD_BROADCAST_EXTENSION_ID = 'uploadModeBroadcast';
const UMB_PREFIX = '@UMB:';

// 24x24 broadcast-to-hardware SVG icon encoded cleanly for cards & block icons
const UPLOAD_BROADCAST_ICON_SVG = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
    '<rect width="64" height="64" rx="12" fill="#4C97FF"/>',
    '<path d="M18 43a20 20 0 0 1 0-22" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round"/>',
    '<path d="M46 21a20 20 0 0 1 0 22" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round"/>',
    '<path d="M24 38a12 12 0 0 1 0-12" fill="none" stroke="#FFE066" stroke-width="4" stroke-linecap="round"/>',
    '<path d="M40 26a12 12 0 0 1 0 12" fill="none" stroke="#FFE066" stroke-width="4" stroke-linecap="round"/>',
    '<circle cx="32" cy="34" r="5" fill="#FFFFFF"/>',
    '<path d="M32 14v12M27 19l5-5 5 5" fill="none" stroke="#FFE066" stroke-width="4" ',
    'stroke-linecap="round" stroke-linejoin="round"/>',
    '</svg>'
].join('');

const UPLOAD_BROADCAST_ICON_URI =
    `data:image/svg+xml;base64,${Buffer.from(UPLOAD_BROADCAST_ICON_SVG, 'utf8').toString('base64')}`;

const uploadBroadcastOverrides = {
    baudrate: null,
    colors: null,
    messages: null,
    runtimeCpp: null,
    generators: null,
    sprite: null
};
let activeVmForUmb = null;

const getEffectiveColors = () => {
    const custom = uploadBroadcastOverrides.colors || {};
    return {
        color1: custom.color1 || '#4C97FF',
        color2: custom.color2 || '#3373CC',
        color3: custom.color3 || '#2E5EA8'
    };
};

/**
 * Sanitize and encode an Upload Mode Broadcast message line ending with `\n`.
 * @param {string} message - message key.
 * @param {*} [value] - optional message value.
 * @param {boolean} [hasValue] - whether a value is included.
 * @returns {string} formatted `@UMB:...` line.
 */
const encodeUmbLine = (message, value = '', hasValue = false) => {
    const cleanKey = String(message === null || typeof message === 'undefined' ? '' : message)
        .replace(/[\r\n]/g, '')
        .replace(/[=]/g, '_')
        .trim();
    if (!hasValue) {
        return `${UMB_PREFIX}${cleanKey}\n`;
    }
    const cleanVal = String(value === null || typeof value === 'undefined' ? '' : value)
        .replace(/[\r\n]/g, '');
    return `${UMB_PREFIX}${cleanKey}=${cleanVal}\n`;
};

/**
 * Parse a single incoming Serial line (`@UMB:<key>` or `@UMB:<key>=<value>`).
 * @param {string} rawLine - raw line without trailing newline.
 * @returns {?{message: string, value: string, hasValue: boolean}} parsed broadcast or null.
 */
const parseUmbLine = rawLine => {
    const cleanLine = String(rawLine || '').replace(/\r$/, '');
    if (!cleanLine.startsWith(UMB_PREFIX)) {
        return null;
    }
    const body = cleanLine.slice(UMB_PREFIX.length);
    const eqIndex = body.indexOf('=');
    if (eqIndex === -1) {
        return {
            message: body.trim(),
            value: '',
            hasValue: false
        };
    }
    return {
        message: body.slice(0, eqIndex).trim(),
        value: body.slice(eqIndex + 1),
        hasValue: true
    };
};

const getLocalizedCopy = locale => {
    const isVi = String(locale || '').toLowerCase()
        .startsWith('vi');
    const custom = uploadBroadcastOverrides.messages || {};
    const customVi = custom.vi || {};
    const customEn = custom.en || {};
    if (isVi) {
        return Object.assign({
            name: 'Phát sóng Chế độ Nạp',
            description: 'Giao tiếp hai chiều dạng key-value giữa mạch phần cứng (Upload Mode) và Sprite qua Serial.',
            sendText: 'gửi tin nhắn chế độ nạp [MESSAGE]',
            sendWithValueText: 'gửi tin nhắn chế độ nạp [MESSAGE] với giá trị [VALUE]',
            whenReceiveText: 'khi nhận tin nhắn chế độ nạp [MESSAGE]',
            valueText: 'giá trị tin nhắn chế độ nạp'
        }, customVi);
    }
    return Object.assign({
        name: 'Upload Mode Broadcast',
        description: 'Bidirectional key-value Serial communication between Upload-mode hardware and Sprites.',
        sendText: 'send upload mode message [MESSAGE]',
        sendWithValueText: 'send upload mode message [MESSAGE] with value [VALUE]',
        whenReceiveText: 'when receiving upload mode message [MESSAGE]',
        valueText: 'upload mode message value'
    }, customEn);
};

const getStaticHatMessage = (blocksContainer, topBlockId) => {
    if (!blocksContainer || typeof blocksContainer.getBlock !== 'function') {
        return null;
    }
    const hatBlock = blocksContainer.getBlock(topBlockId);
    const inputs = hatBlock && hatBlock.inputs;
    const msgInput = inputs && inputs.MESSAGE;
    if (!msgInput || !msgInput.block) {
        return null;
    }
    const inputBlock = blocksContainer.getBlock(msgInput.block);
    const textField = inputBlock && inputBlock.fields && inputBlock.fields.TEXT;
    if (textField && inputBlock.opcode === 'text') {
        return String(textField.value === null || typeof textField.value === 'undefined' ? '' : textField.value)
            .trim();
    }
    return null;
};

/**
 * Scratch/Sprite VM runtime extension for Upload Mode Broadcast (works live without Firmata).
 */
class UploadModeBroadcastExtension {
    /**
     * Construct the Sprite-side Upload Mode Broadcast extension.
     * @param {object} runtime - OpenBlock VM Runtime instance.
     * @param {Function} [getLocale] - optional locale getter.
     */
    constructor (runtime, getLocale = () => 'en') {
        this.runtime = runtime;
        this._getLocale = getLocale;
        this._activeMessage = '';
        this._activeValue = '';
        this._lastValue = '';
        this._valuesByMessage = new Map();
        this._threadValues = new WeakMap();
        this._decoder = typeof TextDecoder === 'undefined' ? null : new TextDecoder('utf-8');
        this._lineBuffer = '';

        this._handlePeripheralData = this._handlePeripheralData.bind(this);
        this._resetSerialBuffer = this._resetSerialBuffer.bind(this);
        this.runtime.on('PERIPHERAL_RECIVE_DATA', this._handlePeripheralData);
        this.runtime.on('PERIPHERAL_DISCONNECTED', this._resetSerialBuffer);
    }

    /**
     * Extension ID required by `ExtensionManager._registerInternalExtension`.
     * @returns {string} extension ID.
     */
    get EXTENSION_ID () {
        return UPLOAD_BROADCAST_EXTENSION_ID;
    }

    /**
     * Reset partial serial line buffer on disconnect.
     */
    _resetSerialBuffer () {
        this._lineBuffer = '';
        if (typeof TextDecoder !== 'undefined') {
            this._decoder = new TextDecoder('utf-8');
        }
    }

    /**
     * Decode incoming serial bytes and dispatch matching Sprite hat blocks for `@UMB:...` lines.
     * @param {Uint8Array|Buffer|string} chunk - incoming serial chunk.
     */
    _handlePeripheralData (chunk) {
        if (!this.runtime || !this.runtime.getLoadedScratchExtension().includes(UPLOAD_BROADCAST_EXTENSION_ID)) {
            return;
        }
        const spriteOv = uploadBroadcastOverrides.sprite;
        if (spriteOv && typeof spriteOv.onPeripheralData === 'function') {
            spriteOv.onPeripheralData(chunk, {
                runtime: this.runtime,
                extension: this,
                parseLine: parseUmbLine,
                encodeLine: encodeUmbLine,
                dispatch: (msg, val) => this._dispatchUmbMessage(msg, val),
                writeLine: line => this._writeUmbLine(line),
                defaultHandler: rawChunk => this._defaultHandlePeripheralData(rawChunk)
            });
            return;
        }
        this._defaultHandlePeripheralData(chunk);
    }

    /**
     * Built-in UTF-8 line-buffered Serial decoder for Upload Mode Broadcast.
     * @param {Uint8Array|Buffer|string} chunk - incoming serial bytes.
     */
    _defaultHandlePeripheralData (chunk) {
        let text = '';
        if (typeof chunk === 'string') {
            text = chunk;
        } else if (this._decoder) {
            text = this._decoder.decode(chunk, {stream: true});
        } else if (chunk && typeof chunk.toString === 'function') {
            text = chunk.toString('utf8');
        }
        if (!text) {
            return;
        }

        const spriteOv = uploadBroadcastOverrides.sprite;
        this._lineBuffer += text;
        let newlineIdx = this._lineBuffer.indexOf('\n');
        while (newlineIdx !== -1) {
            const line = this._lineBuffer.slice(0, newlineIdx);
            this._lineBuffer = this._lineBuffer.slice(newlineIdx + 1);
            const parsed = (spriteOv && typeof spriteOv.parseLine === 'function') ?
                spriteOv.parseLine(line, parseUmbLine) :
                parseUmbLine(line);
            if (parsed && parsed.message) {
                this._dispatchUmbMessage(parsed.message, parsed.value);
            }
            newlineIdx = this._lineBuffer.indexOf('\n');
        }
        if (this._lineBuffer.length > 4096) {
            this._lineBuffer = this._lineBuffer.slice(-1024);
        }
    }

    /**
     * Trigger only `whenReceiveMessage` hats matching `message` so back-to-back broadcasts
     * for different keys (`message` vs `message2`) never kill or overwrite each other's threads.
     * @param {string} message - incoming message key.
     * @param {string} value - incoming message value.
     */
    _dispatchUmbMessage (message, value) {
        this._activeMessage = message;
        this._activeValue = value;
        this._lastValue = value;
        this._valuesByMessage.set(message, value);

        const hatOpcode = `${UPLOAD_BROADCAST_EXTENSION_ID}_whenReceiveMessage`;
        if (typeof this.runtime.allScriptsByOpcodeDo !== 'function' || !this.runtime.sequencer) {
            this.runtime.startHats(hatOpcode);
            return;
        }

        const matches = [];
        this.runtime.allScriptsByOpcodeDo(hatOpcode, (script, target) => {
            const topBlockId = script.blockId;
            const staticExpected = getStaticHatMessage(target && target.blocks, topBlockId);
            if (staticExpected !== null && staticExpected !== message) {
                return;
            }
            matches.push({
                topBlockId,
                target,
                isStaticMatch: staticExpected === message
            });
        });

        matches.forEach(({topBlockId, target, isStaticMatch}) => {
            const existing = this.runtime.threads.find(thread =>
                thread.target === target &&
                thread.topBlock === topBlockId &&
                !thread.stackClick &&
                thread.status !== Thread.STATUS_DONE
            );

            if (isStaticMatch) {
                const thread = existing ?
                    this.runtime._restartThread(existing) :
                    this.runtime._pushThread(topBlockId, target);
                this._threadValues.set(thread, value);
                execute(this.runtime.sequencer, thread);
                thread.goToNextBlock();
                return;
            }

            const probe = this.runtime._pushThread(topBlockId, target);
            execute(this.runtime.sequencer, probe);
            if (probe.status !== Thread.STATUS_DONE) {
                this._threadValues.set(probe, value);
                if (existing) {
                    this.runtime.sequencer.retireThread(existing);
                }
                probe.goToNextBlock();
            }
        });
    }

    /**
     * Write a formatted broadcast line to the currently connected device over Serial.
     * @param {string} line - encoded `@UMB:...` line.
     */
    _writeUmbLine (line) {
        const device = this.runtime && this.runtime.getDevice ? this.runtime.getDevice() : null;
        if (!device || !device.deviceId) {
            return;
        }
        if (this.runtime.getPeripheralIsConnected(device.deviceId)) {
            this.runtime.writeToPeripheral(device.deviceId, line);
        }
    }

    /**
     * Return Scratch extension block metadata array expected by OpenBlock VM.
     * @returns {Array.<object>} VM extension info descriptor list.
     */
    getInfo () {
        const copy = getLocalizedCopy(this._getLocale());
        const palette = getEffectiveColors();
        return [{
            id: UPLOAD_BROADCAST_EXTENSION_ID,
            name: copy.name,
            blockIconURI: UPLOAD_BROADCAST_ICON_URI,
            color1: palette.color1,
            color2: palette.color2,
            color3: palette.color3,
            blocks: [
                {
                    opcode: 'sendMessage',
                    blockType: BlockType.COMMAND,
                    text: copy.sendText,
                    arguments: {
                        MESSAGE: {
                            type: ArgumentType.STRING,
                            defaultValue: 'message'
                        }
                    }
                },
                {
                    opcode: 'sendMessageWithValue',
                    blockType: BlockType.COMMAND,
                    text: copy.sendWithValueText,
                    arguments: {
                        MESSAGE: {
                            type: ArgumentType.STRING,
                            defaultValue: 'message'
                        },
                        VALUE: {
                            type: ArgumentType.STRING,
                            defaultValue: '1'
                        }
                    }
                },
                {
                    opcode: 'whenReceiveMessage',
                    blockType: BlockType.HAT,
                    isEdgeActivated: false,
                    shouldRestartExistingThreads: true,
                    text: copy.whenReceiveText,
                    arguments: {
                        MESSAGE: {
                            type: ArgumentType.STRING,
                            defaultValue: 'message'
                        }
                    }
                },
                {
                    opcode: 'getMessageValue',
                    blockType: BlockType.REPORTER,
                    text: copy.valueText
                }
            ]
        }];
    }

    _buildSpriteContext (args, util) {
        return {
            args,
            util,
            runtime: this.runtime,
            extension: this,
            encodeLine: encodeUmbLine,
            parseLine: parseUmbLine,
            dispatch: (msg, val) => this._dispatchUmbMessage(msg, val),
            writeLine: line => this._writeUmbLine(line),
            activeMessage: this._activeMessage,
            activeValue: this._activeValue,
            lastValue: this._lastValue,
            threadValues: this._threadValues,
            valuesByMessage: this._valuesByMessage
        };
    }

    /**
     * Send an Upload Mode Broadcast message key without value from Sprite to Device.
     * @param {object} args - block arguments `{MESSAGE}`.
     * @param {object} [util] - block utility.
     */
    sendMessage (args, util) {
        const spriteOv = uploadBroadcastOverrides.sprite;
        const doDefault = () => {
            const line = (spriteOv && typeof spriteOv.encodeLine === 'function') ?
                spriteOv.encodeLine(args.MESSAGE, '', false, encodeUmbLine) :
                encodeUmbLine(args.MESSAGE, '', false);
            this._writeUmbLine(line);
        };
        if (spriteOv && typeof spriteOv.sendMessage === 'function') {
            spriteOv.sendMessage(args, Object.assign(this._buildSpriteContext(args, util), {
                defaultHandler: doDefault
            }));
            return;
        }
        doDefault();
    }

    /**
     * Send an Upload Mode Broadcast key-value message from Sprite to Device.
     * @param {object} args - block arguments `{MESSAGE, VALUE}`.
     * @param {object} [util] - block utility.
     */
    sendMessageWithValue (args, util) {
        const spriteOv = uploadBroadcastOverrides.sprite;
        const doDefault = () => {
            const line = (spriteOv && typeof spriteOv.encodeLine === 'function') ?
                spriteOv.encodeLine(args.MESSAGE, args.VALUE, true, encodeUmbLine) :
                encodeUmbLine(args.MESSAGE, args.VALUE, true);
            this._writeUmbLine(line);
        };
        if (spriteOv && typeof spriteOv.sendMessageWithValue === 'function') {
            spriteOv.sendMessageWithValue(args, Object.assign(this._buildSpriteContext(args, util), {
                defaultHandler: doDefault
            }));
            return;
        }
        doDefault();
    }

    /**
     * Hat predicate evaluated when an `@UMB:` packet arrives from Serial.
     * @param {object} args - block arguments `{MESSAGE}`.
     * @param {object} util - block utility containing active `thread`.
     * @returns {boolean} true if incoming key matches `[MESSAGE]`.
     */
    whenReceiveMessage (args, util) {
        const spriteOv = uploadBroadcastOverrides.sprite;
        const doDefault = () => {
            const expected = String(args.MESSAGE === null || typeof args.MESSAGE === 'undefined' ? '' : args.MESSAGE)
                .trim();
            if (!expected || expected !== this._activeMessage) {
                return false;
            }
            if (util && util.thread) {
                this._threadValues.set(util.thread, this._activeValue);
            }
            return true;
        };
        if (spriteOv && typeof spriteOv.whenReceiveMessage === 'function') {
            return Boolean(spriteOv.whenReceiveMessage(args, Object.assign(this._buildSpriteContext(args, util), {
                defaultHandler: doDefault
            })));
        }
        return doDefault();
    }

    /**
     * Report the value received with the current or latest Upload Mode Broadcast message.
     * @param {object} args - unused.
     * @param {object} util - block utility.
     * @returns {string} received message value.
     */
    getMessageValue (args, util) {
        const spriteOv = uploadBroadcastOverrides.sprite;
        const doDefault = () => {
            if (util && util.thread && this._threadValues.has(util.thread)) {
                return this._threadValues.get(util.thread);
            }
            return this._lastValue;
        };
        if (spriteOv && typeof spriteOv.getMessageValue === 'function') {
            return spriteOv.getMessageValue(args, Object.assign(this._buildSpriteContext(args, util), {
                defaultHandler: doDefault
            }));
        }
        return doDefault();
    }
}

const ARDUINO_UMB_RUNTIME_CPP = [
    'String _mkeUmbMsg = "";',
    'String _mkeUmbVal = "";',
    'String _mkeUmbBuf = "";',
    '',
    'void mkeUmbSend(const String& msg) {',
    '  String k = msg;',
    '  k.replace("\\r", "");',
    '  k.replace("\\n", "");',
    '  k.replace("=", "_");',
    '  Serial.print("@UMB:");',
    '  Serial.print(k);',
    '  Serial.print(\'\\n\');',
    '}',
    '',
    'void mkeUmbSend(const String& msg, const String& val) {',
    '  String k = msg;',
    '  k.replace("\\r", "");',
    '  k.replace("\\n", "");',
    '  k.replace("=", "_");',
    '  String v = val;',
    '  v.replace("\\r", "");',
    '  v.replace("\\n", "");',
    '  Serial.print("@UMB:");',
    '  Serial.print(k);',
    '  Serial.print(\'=\');',
    '  Serial.print(v);',
    '  Serial.print(\'\\n\');',
    '}',
    '',
    'void mkeUmbDispatch(const String& msg, const String& val);',
    '',
    'void mkeUmbPoll() {',
    '  while (Serial.available() > 0) {',
    '    char c = (char)Serial.read();',
    '    if (c == \'\\r\') continue;',
    '    if (c == \'\\n\') {',
    '      if (_mkeUmbBuf.startsWith("@UMB:")) {',
    '        String body = _mkeUmbBuf.substring(5);',
    '        int eqIdx = body.indexOf(\'=\');',
    '        if (eqIdx >= 0) {',
    '          _mkeUmbMsg = body.substring(0, eqIdx);',
    '          _mkeUmbVal = body.substring(eqIdx + 1);',
    '        } else {',
    '          _mkeUmbMsg = body;',
    '          _mkeUmbVal = "";',
    '        }',
    '        mkeUmbDispatch(_mkeUmbMsg, _mkeUmbVal);',
    '      }',
    '      _mkeUmbBuf = "";',
    '    } else if (_mkeUmbBuf.length() < 256) {',
    '      _mkeUmbBuf += c;',
    '    }',
    '  }',
    '}'
].join('\n');

const NUMERIC_PARENT_TYPES = new Set([
    'operator_gt',
    'operator_lt',
    'operator_add',
    'operator_subtract',
    'operator_multiply',
    'operator_divide',
    'operator_mod',
    'operator_round',
    'operator_mathop',
    'control_wait',
    'control_repeat',
    'arduino_pin_setPwmOutput',
    'arduino_pin_setServoOutput',
    'arduino_esp32_setPwmOutput',
    'arduino_esp8266_setPwmOutput'
]);

/**
 * Determine whether `uploadModeBroadcast_value` sits inside a numeric C++ expression.
 * @param {object} block - Blockly block instance.
 * @returns {boolean} true if `_mkeUmbVal.toFloat()` should be emitted.
 */
const isNumericCppContext = block => {
    const parent = block && typeof block.getParent === 'function' ? block.getParent() : null;
    if (!parent) {
        return false;
    }
    if (NUMERIC_PARENT_TYPES.has(parent.type)) {
        return true;
    }
    if (parent.type === 'operator_equals') {
        const op1 = parent.getInputTargetBlock && parent.getInputTargetBlock('OPERAND1');
        const op2 = parent.getInputTargetBlock && parent.getInputTargetBlock('OPERAND2');
        const sibling = op1 === block ? op2 : op1;
        if (!sibling) {
            return true;
        }
        if (sibling.type === 'data_variable') {
            return true;
        }
        if (sibling.type === 'text' || sibling.type === 'math_number') {
            const rawText = sibling.getFieldValue ? String(sibling.getFieldValue('TEXT') ||
                sibling.getFieldValue('NUM') || '').trim() : '';
            if (rawText === '' || (Number.isFinite(Number(rawText)) && !Number.isNaN(parseFloat(rawText)))) {
                return true;
            }
        }
    }
    return false;
};

let activeDefaultBaudGetter = () => 115200;

const getDefaultSerialBaud = workspace => {
    if (uploadBroadcastOverrides.baudrate !== null && typeof uploadBroadcastOverrides.baudrate !== 'undefined') {
        const customRaw = typeof uploadBroadcastOverrides.baudrate === 'function' ?
            uploadBroadcastOverrides.baudrate(workspace) :
            uploadBroadcastOverrides.baudrate;
        const customNum = Number(customRaw);
        if (Number.isFinite(customNum) && customNum > 0) {
            return customNum;
        }
    }
    try {
        const blocks = workspace && typeof workspace.getAllBlocks === 'function' ? workspace.getAllBlocks() : [];
        const hasExplicitBegin = blocks.some(b => b.type === 'arduino_serial_serialBegin');
        if (hasExplicitBegin) {
            return null;
        }
    } catch (_) {
        // Ignore workspace inspection issues
    }
    const val = Number(activeDefaultBaudGetter());
    return Number.isFinite(val) && val > 0 ? val : 115200;
};

const ensureArduinoUmbRuntime = (Blockly, block) => {
    Blockly.Arduino.includes_.arduino = '#include <Arduino.h>';
    if (!Blockly.Arduino.definitions_.umb_runtime) {
        Blockly.Arduino.definitions_.umb_runtime =
            uploadBroadcastOverrides.runtimeCpp || ARDUINO_UMB_RUNTIME_CPP;
        Blockly.Arduino._umbHandlers = [];
        Blockly.Arduino.customFunctions_.umb_dispatch =
            'void mkeUmbDispatch(const String& msg, const String& val) {\n  (void)msg;\n  (void)val;\n}\n';
    }
    if (!Blockly.Arduino.setups_.umb_serial && block) {
        const autoBaud = getDefaultSerialBaud(block.workspace);
        if (autoBaud) {
            Blockly.Arduino.setups_.umb_serial = `Serial.begin(${autoBaud});`;
        }
    }
};

const getDeviceToolboxXML = () => {
    const palette = getEffectiveColors();
    return `
<category
    name="%{BKY_UPLOAD_MODE_BROADCAST_CATEGORY}"
    id="uploadModeBroadcast"
    colour="${palette.color1}"
    secondaryColour="${palette.color2}">`;
};

const DEVICE_TOOLBOX_BODY_XML = `
    <block type="uploadModeBroadcast_send" id="uploadModeBroadcast_send">
        <value name="MESSAGE">
            <shadow type="text">
                <field name="TEXT">message</field>
            </shadow>
        </value>
    </block>
    <block type="uploadModeBroadcast_sendWithValue" id="uploadModeBroadcast_sendWithValue">
        <value name="MESSAGE">
            <shadow type="text">
                <field name="TEXT">message</field>
            </shadow>
        </value>
        <value name="VALUE">
            <shadow type="text">
                <field name="TEXT">1</field>
            </shadow>
        </value>
    </block>
    <block type="uploadModeBroadcast_whenReceived" id="uploadModeBroadcast_whenReceived">
        <value name="MESSAGE">
            <shadow type="text">
                <field name="TEXT">message</field>
            </shadow>
        </value>
    </block>
    <block type="uploadModeBroadcast_value" id="uploadModeBroadcast_value"></block>
</category>`;

const buildDeviceToolboxXML = () => `${getDeviceToolboxXML()}${DEVICE_TOOLBOX_BODY_XML}`;

const DEVICE_EXTENSION_REGISTER = {
    defineMessages: Blockly => {
        const customMsgs = uploadBroadcastOverrides.messages || {};
        Object.assign(Blockly.ScratchMsgs.locales.en, {
            UPLOAD_MODE_BROADCAST_CATEGORY: 'Upload Mode Broadcast',
            UPLOAD_MODE_BROADCAST_SEND: 'send upload mode message %1',
            UPLOAD_MODE_BROADCAST_SEND_WITH_VALUE: 'send upload mode message %1 with value %2',
            UPLOAD_MODE_BROADCAST_WHEN_RECEIVED: 'when receiving upload mode message %1',
            UPLOAD_MODE_BROADCAST_VALUE: 'upload mode message value'
        }, customMsgs.deviceEn || {});
        Object.assign(Blockly.ScratchMsgs.locales.vi || (Blockly.ScratchMsgs.locales.vi = {}), {
            UPLOAD_MODE_BROADCAST_CATEGORY: 'Phát sóng Chế độ Nạp',
            UPLOAD_MODE_BROADCAST_SEND: 'gửi tin nhắn chế độ nạp %1',
            UPLOAD_MODE_BROADCAST_SEND_WITH_VALUE: 'gửi tin nhắn chế độ nạp %1 với giá trị %2',
            UPLOAD_MODE_BROADCAST_WHEN_RECEIVED: 'khi nhận tin nhắn chế độ nạp %1',
            UPLOAD_MODE_BROADCAST_VALUE: 'giá trị tin nhắn chế độ nạp'
        }, customMsgs.deviceVi || {});
        return Blockly;
    },
    defineBlocks: Blockly => {
        const palette = getEffectiveColors();
        Blockly.Blocks.uploadModeBroadcast_send = {
            init: function () {
                this.jsonInit({
                    message0: Blockly.Msg.UPLOAD_MODE_BROADCAST_SEND,
                    args0: [{type: 'input_value', name: 'MESSAGE'}],
                    colour: palette.color1,
                    colourSecondary: palette.color2,
                    colourTertiary: palette.color3,
                    extensions: ['shape_statement']
                });
            }
        };
        Blockly.Blocks.uploadModeBroadcast_sendWithValue = {
            init: function () {
                this.jsonInit({
                    message0: Blockly.Msg.UPLOAD_MODE_BROADCAST_SEND_WITH_VALUE,
                    args0: [
                        {type: 'input_value', name: 'MESSAGE'},
                        {type: 'input_value', name: 'VALUE'}
                    ],
                    colour: palette.color1,
                    colourSecondary: palette.color2,
                    colourTertiary: palette.color3,
                    extensions: ['shape_statement']
                });
            }
        };
        Blockly.Blocks.uploadModeBroadcast_whenReceived = {
            init: function () {
                this.jsonInit({
                    message0: Blockly.Msg.UPLOAD_MODE_BROADCAST_WHEN_RECEIVED,
                    args0: [{type: 'input_value', name: 'MESSAGE'}],
                    colour: palette.color1,
                    colourSecondary: palette.color2,
                    colourTertiary: palette.color3,
                    extensions: ['shape_hat']
                });
            }
        };
        Blockly.Blocks.uploadModeBroadcast_value = {
            init: function () {
                this.jsonInit({
                    message0: Blockly.Msg.UPLOAD_MODE_BROADCAST_VALUE,
                    colour: palette.color1,
                    colourSecondary: palette.color2,
                    colourTertiary: palette.color3,
                    extensions: ['output_string']
                });
            }
        };
        return Blockly;
    },
    defineGenerators: Blockly => {
        const gens = uploadBroadcastOverrides.generators || {};
        const customArduino = gens.arduino || {};
        const customPython = gens.python || {};

        Blockly.Arduino.uploadModeBroadcast_send = block => {
            ensureArduinoUmbRuntime(Blockly, block);
            if (typeof customArduino.send === 'function') {
                return customArduino.send(block, Blockly);
            }
            const msg = Blockly.Arduino.valueToCode(block, 'MESSAGE', Blockly.Arduino.ORDER_NONE) || '""';
            return `mkeUmbSend(String(${msg}));\n`;
        };
        Blockly.Arduino.uploadModeBroadcast_sendWithValue = block => {
            ensureArduinoUmbRuntime(Blockly, block);
            if (typeof customArduino.sendWithValue === 'function') {
                return customArduino.sendWithValue(block, Blockly);
            }
            const msg = Blockly.Arduino.valueToCode(block, 'MESSAGE', Blockly.Arduino.ORDER_NONE) || '""';
            const val = Blockly.Arduino.valueToCode(block, 'VALUE', Blockly.Arduino.ORDER_NONE) || '""';
            return `mkeUmbSend(String(${msg}), String(${val}));\n`;
        };
        Blockly.Arduino.uploadModeBroadcast_whenReceived = block => {
            ensureArduinoUmbRuntime(Blockly, block);
            if (typeof customArduino.whenReceived === 'function') {
                return customArduino.whenReceived(block, Blockly);
            }
            const msgExpr = Blockly.Arduino.valueToCode(block, 'MESSAGE', Blockly.Arduino.ORDER_NONE) || '""';
            const nextBlock = block.nextConnection && block.nextConnection.targetBlock();
            const rawBranch = nextBlock ? Blockly.Arduino.blockToCode(nextBlock) : '';
            const branch = Blockly.Arduino.prefixLines(rawBranch, Blockly.Arduino.INDENT);
            const handlers = Blockly.Arduino._umbHandlers || [];
            const fnName = `mkeUmbHandler_${handlers.length}`;
            Blockly.Arduino.customFunctions_[fnName] = `void ${fnName}() {\n${branch}}\n`;
            handlers.push({msgExpr, fnName});
            Blockly.Arduino._umbHandlers = handlers;
            const dispatchBody = handlers
                .map(entry => `  if (msg == String(${entry.msgExpr})) { ${entry.fnName}(); }`)
                .join('\n');
            Blockly.Arduino.customFunctions_.umb_dispatch =
                `void mkeUmbDispatch(const String& msg, const String& val) {\n  (void)val;\n${dispatchBody}\n}\n`;
            Blockly.Arduino.loops_.umb_poll = 'mkeUmbPoll();';
            return null;
        };
        Blockly.Arduino.uploadModeBroadcast_value = block => {
            ensureArduinoUmbRuntime(Blockly, block);
            if (typeof customArduino.value === 'function') {
                return customArduino.value(block, Blockly);
            }
            if (isNumericCppContext(block)) {
                return ['_mkeUmbVal.toFloat()', Blockly.Arduino.ORDER_UNARY_POSTFIX];
            }
            return ['_mkeUmbVal', Blockly.Arduino.ORDER_ATOMIC];
        };

        if (Blockly.Python) {
            Blockly.Python.uploadModeBroadcast_send = block => {
                if (typeof customPython.send === 'function') {
                    return customPython.send(block, Blockly);
                }
                const msg = Blockly.Python.valueToCode(block, 'MESSAGE', Blockly.Python.ORDER_NONE) || '""';
                return `print("@UMB:" + str(${msg}).replace("=", "_"))\n`;
            };
            Blockly.Python.uploadModeBroadcast_sendWithValue = block => {
                if (typeof customPython.sendWithValue === 'function') {
                    return customPython.sendWithValue(block, Blockly);
                }
                const msg = Blockly.Python.valueToCode(block, 'MESSAGE', Blockly.Python.ORDER_NONE) || '""';
                const val = Blockly.Python.valueToCode(block, 'VALUE', Blockly.Python.ORDER_NONE) || '""';
                return `print("@UMB:" + str(${msg}).replace("=", "_") + "=" + str(${val}))\n`;
            };
            Blockly.Python.uploadModeBroadcast_whenReceived = block => {
                if (typeof customPython.whenReceived === 'function') {
                    return customPython.whenReceived(block, Blockly);
                }
                return '# Upload Mode Broadcast receive requires C++\n';
            };
            Blockly.Python.uploadModeBroadcast_value = block => {
                if (typeof customPython.value === 'function') {
                    return customPython.value(block, Blockly);
                }
                return ['""', Blockly.Python.ORDER_ATOMIC];
            };
        }
        return Blockly;
    }
};

const refreshLiveUploadBroadcast = () => {
    const vm = activeVmForUmb;
    if (!vm || !vm.runtime) {
        return;
    }
    if (vm.runtime.isDeviceExtensionLoaded(UPLOAD_BROADCAST_EXTENSION_ID)) {
        vm.runtime.addDeviceExtension(UPLOAD_BROADCAST_EXTENSION_ID, buildDeviceToolboxXML(), null);
        vm.runtime.emit(vm.runtime.constructor.DEVICE_EXTENSION_ADDED, DEVICE_EXTENSION_REGISTER);
    }
    if (vm.extensionManager && typeof vm.extensionManager.refreshBlocks === 'function' &&
        vm.runtime.getLoadedScratchExtension().includes(UPLOAD_BROADCAST_EXTENSION_ID)) {
        vm.extensionManager.refreshBlocks();
    }
    vm.runtime.emit('CODE_NEED_UPDATE');
};

/**
 * Configure live OTA overrides for Upload Mode Broadcast (`baudrate`, `colors`, `messages`,
 * `runtimeCpp`, `generators`) and refresh active Device/Sprite toolboxes and C++ code editor.
 * @param {object} [overrides] - partial override object `{baudrate, colors, messages, runtimeCpp, generators}`.
 */
const configureUploadBroadcast = (overrides = {}) => {
    uploadBroadcastOverrides.baudrate = Object.prototype.hasOwnProperty.call(overrides, 'baudrate') ?
        overrides.baudrate :
        uploadBroadcastOverrides.baudrate;
    uploadBroadcastOverrides.colors = overrides.colors ? Object.assign({}, overrides.colors) : null;
    uploadBroadcastOverrides.messages = overrides.messages ? Object.assign({}, overrides.messages) : null;
    uploadBroadcastOverrides.runtimeCpp = typeof overrides.runtimeCpp === 'string' ?
        overrides.runtimeCpp :
        null;
    uploadBroadcastOverrides.generators = overrides.generators ? Object.assign({}, overrides.generators) : null;
    const rawSprite = overrides.sprite && typeof overrides.sprite === 'object' ?
        Object.assign({}, overrides.sprite) :
        {};
    if (typeof overrides.onSpriteSerialData === 'function' && !rawSprite.onPeripheralData) {
        rawSprite.onPeripheralData = overrides.onSpriteSerialData;
    }
    uploadBroadcastOverrides.sprite = Object.keys(rawSprite).length > 0 ? rawSprite : null;
    refreshLiveUploadBroadcast();
};

/**
 * Reset all Upload Mode Broadcast runtime overrides back to built-in app defaults.
 */
const resetUploadBroadcastOverrides = () => {
    uploadBroadcastOverrides.baudrate = null;
    uploadBroadcastOverrides.colors = null;
    uploadBroadcastOverrides.messages = null;
    uploadBroadcastOverrides.runtimeCpp = null;
    uploadBroadcastOverrides.generators = null;
    uploadBroadcastOverrides.sprite = null;
    refreshLiveUploadBroadcast();
};

/**
 * Patch `vm.extensionManager` to expose the built-in Upload Mode Broadcast extension on BOTH
 * Device (C++/Python Upload) and Sprite (Scratch JS) extension libraries.
 * @param {object} vm - OpenBlock VM instance.
 * @param {Function} [getLocale] - active locale getter.
 * @param {Function} [getDefaultBaud] - optional default Serial baudrate getter for auto `Serial.begin`.
 */
const patchVmUploadModeBroadcast = (vm, getLocale = () => 'en', getDefaultBaud = () => 115200) => {
    activeVmForUmb = vm;
    activeDefaultBaudGetter = typeof getDefaultBaud === 'function' ? getDefaultBaud : () => 115200;
    if (!vm || !vm.extensionManager || vm.extensionManager.__uploadBroadcastPatched) {
        return;
    }
    const extManager = vm.extensionManager;
    extManager.__uploadBroadcastPatched = true;

    const origGetExtensionsList = extManager.getExtensionsList.bind(extManager);
    extManager.getExtensionsList = function (extensions = []) {
        const copy = getLocalizedCopy(getLocale());
        const baseList = Array.isArray(extensions) ? extensions.slice() : [];
        const withoutDup = baseList.filter(ext => ext && ext.extensionId !== UPLOAD_BROADCAST_EXTENSION_ID);
        withoutDup.unshift({
            name: copy.name,
            extensionId: UPLOAD_BROADCAST_EXTENSION_ID,
            iconURL: UPLOAD_BROADCAST_ICON_URI,
            insetIconURL: UPLOAD_BROADCAST_ICON_URI,
            description: copy.description,
            featured: true
        });
        return origGetExtensionsList(withoutDup);
    };

    const origLoadExtensionURL = extManager.loadExtensionURL.bind(extManager);
    extManager.loadExtensionURL = function (extensionURL) {
        if (extensionURL === UPLOAD_BROADCAST_EXTENSION_ID) {
            if (extManager.isExtensionLoaded(UPLOAD_BROADCAST_EXTENSION_ID)) {
                return Promise.resolve();
            }
            const instance = new UploadModeBroadcastExtension(vm.runtime, getLocale);
            const serviceName = extManager._registerInternalExtension(instance);
            extManager._loadedExtensions.set(UPLOAD_BROADCAST_EXTENSION_ID, serviceName);
            vm.runtime.addScratchExtension(UPLOAD_BROADCAST_EXTENSION_ID);
            return Promise.resolve();
        }
        return origLoadExtensionURL(extensionURL);
    };

    const origGetDeviceExtensionsList = extManager.getDeviceExtensionsList.bind(extManager);
    extManager.getDeviceExtensionsList = function () {
        return origGetDeviceExtensionsList().then(list => {
            const copy = getLocalizedCopy(getLocale());
            const items = Array.isArray(list) ? list.slice() : [];
            const isLoaded = vm.runtime.isDeviceExtensionLoaded(UPLOAD_BROADCAST_EXTENSION_ID);
            const meta = {
                name: copy.name,
                extensionId: UPLOAD_BROADCAST_EXTENSION_ID,
                author: 'MakerEduVN',
                version: '1.0.0',
                iconURL: UPLOAD_BROADCAST_ICON_URI,
                description: copy.description,
                featured: true,
                tags: ['communication'],
                supportDevice: ['*'],
                isLoaded
            };
            const filtered = items.filter(item => item && item.extensionId !== UPLOAD_BROADCAST_EXTENSION_ID);
            filtered.unshift(meta);
            extManager._deviceExtensionsList = filtered;
            return filtered;
        });
    };

    const origLoadDeviceExtension = extManager.loadDeviceExtension.bind(extManager);
    extManager.loadDeviceExtension = function (deviceExtensionId) {
        if (deviceExtensionId === UPLOAD_BROADCAST_EXTENSION_ID) {
            vm.runtime.addDeviceExtension(UPLOAD_BROADCAST_EXTENSION_ID, buildDeviceToolboxXML(), null);
            vm.runtime.emit(vm.runtime.constructor.DEVICE_EXTENSION_ADDED, DEVICE_EXTENSION_REGISTER);
            return Promise.resolve();
        }
        return origLoadDeviceExtension(deviceExtensionId);
    };
};

export {
    UPLOAD_BROADCAST_EXTENSION_ID,
    UPLOAD_BROADCAST_ICON_URI,
    UploadModeBroadcastExtension,
    configureUploadBroadcast,
    encodeUmbLine,
    parseUmbLine,
    patchVmUploadModeBroadcast,
    resetUploadBroadcastOverrides
};
