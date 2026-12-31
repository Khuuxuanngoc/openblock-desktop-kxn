const {
    EXTENSION_TAGS,
    sanitizeExtensionId,
    toMsgPrefix
} = require('./customExtensions');

const BUILDER_LOCALES = ['en', 'vi', 'zh-cn'];

const BLOCK_SHAPES = [
    {value: 'statement', label: 'Command (Statement)'},
    {value: 'c_block', label: 'C-Block (Statement Input)'},
    {value: 'hat', label: 'Event (Hat)'},
    {value: 'number', label: 'Number Reporter'},
    {value: 'string', label: 'String Reporter'},
    {value: 'boolean', label: 'Boolean'},
    {value: 'label', label: 'Section Label'}
];

const PARAM_TYPES = [
    {value: 'number', label: 'Number'},
    {value: 'string', label: 'String'},
    {value: 'dropdown', label: 'Dropdown'},
    {value: 'boolean', label: 'Boolean'},
    {value: 'checkbox', label: 'Checkbox (True/False)'},
    {value: 'color', label: 'Color'},
    {value: 'matrix', label: 'Matrix (LED Grid)'},
    {value: 'pin', label: 'Device Pin'},
    {value: 'angle', label: 'Angle (0..360°)'},
    {value: 'note', label: 'Note (Piano MIDI)'},
    {value: 'slider', label: 'Slider (Range)'},
    {value: 'iconmenu', label: 'Icon Menu'},
    {value: 'image', label: 'Image'}
];

const PIN_KIND_META = {
    digital: {
        label: 'Digital Pin',
        opcodes: [
            'arduino_pin_setDigitalOutput',
            'microPython_pin_setDigitalOutput',
            'microbit_pin_setDigitalOutput'
        ],
        fallback: [
            ['0', '0'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'],
            ['6', '6'], ['7', '7'], ['8', '8'], ['9', '9'], ['10', '10'], ['11', '11'],
            ['12', '12'], ['13', '13'], ['A0', 'A0'], ['A1', 'A1'], ['A2', 'A2'],
            ['A3', 'A3'], ['A4', 'A4'], ['A5', 'A5']
        ]
    },
    analog: {
        label: 'Analog Pin',
        opcodes: [
            'arduino_pin_readAnalogPin',
            'microPython_pin_readAnalogPin',
            'microbit_pin_readAnalogPin'
        ],
        fallback: [
            ['A0', 'A0'], ['A1', 'A1'], ['A2', 'A2'], ['A3', 'A3'], ['A4', 'A4'], ['A5', 'A5']
        ]
    },
    pwm: {
        label: 'PWM Pin',
        opcodes: [
            'arduino_pin_setPwmOutput',
            'microPython_pin_setPwmOutput',
            'microbit_pin_setPwmOutput'
        ],
        fallback: [
            ['3', '3'], ['5', '5'], ['6', '6'], ['9', '9'], ['10', '10'], ['11', '11']
        ]
    },
    interrupt: {
        label: 'Interrupt Pin',
        opcodes: [
            'arduino_pin_attachInterrupt',
            'microPython_pin_attachInterrupt'
        ],
        fallback: [
            ['2', '2'], ['3', '3']
        ]
    }
};

/**
 * Clamp a matrix grid dimension (width or height) to a valid integer in `[1..16]`.
 * @param {number|string} rawDim - user-provided dimension.
 * @param {number} [fallback] - fallback dimension when input is invalid.
 * @returns {number} normalized dimension integer.
 */
const normalizeMatrixDimension = (rawDim, fallback = 5) => {
    const n = Math.floor(Number(rawDim));
    if (!Number.isFinite(n) || n < 1) {
        return fallback;
    }
    return Math.min(16, n);
};

/**
 * Normalize a LED matrix bitstring (`'0'`/`'1'`) to exact `width * height` length.
 * @param {string} rawBits - raw matrix value string.
 * @param {number|string} [width] - grid columns.
 * @param {number|string} [height] - grid rows.
 * @returns {string} bitstring of `'0'` and `'1'` with length `width * height`.
 */
const normalizeMatrixBits = (rawBits, width = 5, height = 5) => {
    const w = normalizeMatrixDimension(width, 5);
    const h = normalizeMatrixDimension(height, 5);
    const total = w * h;
    const cleaned = String(rawBits || '').replace(/[^01]/g, '');
    if (cleaned.length >= total) {
        return cleaned.slice(0, total);
    }
    return `${cleaned}${'0'.repeat(total - cleaned.length)}`;
};

/**
 * Resolve dynamic pin metadata descriptor for a given pin category (`digital|analog|pwm|interrupt`).
 * @param {string} [pinKind] - pin kind identifier.
 * @returns {{label: string, opcodes: Array.<string>, fallback: Array.<Array.<string>>}} pin descriptor.
 */
const resolvePinKindMeta = pinKind => PIN_KIND_META[pinKind] || PIN_KIND_META.digital;

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/**
 * Normalize an angle degree value into `[0..360]`.
 * @param {number|string} rawAngle - user-provided angle in degrees.
 * @param {number} [fallback] - fallback angle when input is invalid.
 * @returns {number} normalized angle value in `[0..360]`.
 */
const normalizeAngleValue = (rawAngle, fallback = 90) => {
    const n = Number(rawAngle);
    if (!Number.isFinite(n)) {
        return fallback;
    }
    if (n === 360) {
        return 360;
    }
    const wrapped = ((n % 360) + 360) % 360;
    return Math.round(wrapped * 100) / 100;
};

/**
 * Clamp a MIDI note number to `[0..127]`.
 * @param {number|string} rawNote - user-provided MIDI note value.
 * @param {number} [fallback] - fallback MIDI note (60 = C4).
 * @returns {number} integer MIDI note in `[0..127]`.
 */
const normalizeMidiNote = (rawNote, fallback = 60) => {
    const n = Math.round(Number(rawNote));
    if (!Number.isFinite(n)) {
        return fallback;
    }
    return Math.max(0, Math.min(127, n));
};

/**
 * Convert a MIDI note number (`0..127`) to rounded frequency in Hz (A4 = 69 = 440 Hz).
 * @param {number|string} rawNote - MIDI note number.
 * @param {number} [fallback] - fallback MIDI note.
 * @returns {number} frequency in Hz.
 */
const midiNoteToFreq = (rawNote, fallback = 60) => {
    const midi = normalizeMidiNote(rawNote, fallback);
    return Math.round(440 * Math.pow(2, (midi - 69) / 12));
};

/**
 * Format a MIDI note number into standard musical pitch notation (e.g. `60` -> `'C4'`, `69` -> `'A4'`).
 * @param {number|string} rawNote - MIDI note number.
 * @param {number} [fallback] - fallback MIDI note.
 * @returns {string} musical note label.
 */
const midiNoteToLabel = (rawNote, fallback = 60) => {
    const midi = normalizeMidiNote(rawNote, fallback);
    const name = NOTE_NAMES[midi % 12];
    const octave = Math.floor(midi / 12) - 1;
    return `${name}${octave}`;
};

/**
 * Normalize slider parameter bounds (`min`, `max`, `step`, `defaultValue`).
 * @param {object} [param] - slider parameter config.
 * @returns {{min: number, max: number, step: number, defaultValue: string}} normalized slider bounds.
 */
const normalizeSliderConfig = (param = {}) => {
    const rawMin = Number(param.min);
    const rawMax = Number(param.max);
    const rawStep = Number(param.step);
    let min = Number.isFinite(rawMin) ? rawMin : 0;
    let max = Number.isFinite(rawMax) ? rawMax : 100;
    if (min > max) {
        const tmp = min;
        min = max;
        max = tmp;
    }
    const step = (Number.isFinite(rawStep) && rawStep > 0) ? rawStep : 1;
    const rawVal = Number(param.defaultValue);
    const defNum = Number.isFinite(rawVal) ?
        Math.max(min, Math.min(max, rawVal)) :
        Math.max(min, Math.min(max, Math.round((min + max) / 2)));
    return {
        min: min,
        max: max,
        step: step,
        defaultValue: String(defNum)
    };
};

/**
 * Build a safe identifier suffix for deduplicating slider shadow block types.
 * @param {number} min - slider minimum.
 * @param {number} max - slider maximum.
 * @param {number} step - slider precision/step.
 * @returns {string} identifier-safe key.
 */
const sliderShadowKey = (min, max, step) =>
    `${min}_${max}_${step}`
        .replace(/-/g, 'm')
        .replace(/\./g, 'p')
        .replace(/[^a-zA-Z0-9_]/g, '_');

/**
 * Normalize a checkbox default value into a strict boolean (`true` / `false`).
 * @param {boolean|string|number} rawVal - raw checkbox value (`true`, `'TRUE'`, `'false'`, `'0'`, etc.).
 * @param {boolean} [fallback] - fallback boolean when input is empty/undefined.
 * @returns {boolean} normalized checkbox state.
 */
const normalizeCheckboxValue = (rawVal, fallback = true) => {
    if (typeof rawVal === 'boolean') {
        return rawVal;
    }
    if (typeof rawVal === 'number') {
        return rawVal !== 0;
    }
    const s = String(rawVal === null || typeof rawVal === 'undefined' ? '' : rawVal)
        .trim()
        .toLowerCase();
    if (s === 'true' || s === '1' || s === 'yes' || s === 'on') {
        return true;
    }
    if (s === 'false' || s === '0' || s === 'no' || s === 'off') {
        return false;
    }
    return Boolean(fallback);
};

/**
 * Build a default parameter object for a given parameter type and name.
 * @param {string} name - parameter identifier.
 * @param {string} paramType - one of `PARAM_TYPES` values.
 * @returns {object} default parameter descriptor.
 */
const createDefaultParamConfig = (name, paramType) => {
    if (paramType === 'dropdown') {
        return {
            name: name,
            type: 'dropdown',
            defaultValue: '1',
            options: [
                {label: 'Option 1', value: '1'},
                {label: 'Option 2', value: '0'}
            ]
        };
    }
    if (paramType === 'iconmenu') {
        return {
            name: name,
            type: 'iconmenu',
            defaultValue: '1',
            size: 24,
            options: [
                {label: 'Option 1', value: '1', imageDataUri: ''},
                {label: 'Option 2', value: '2', imageDataUri: ''}
            ]
        };
    }
    if (paramType === 'string') {
        return {name: name, type: 'string', defaultValue: 'hello', options: []};
    }
    if (paramType === 'image') {
        return {name: name, type: 'image', defaultValue: '', imageDataUri: '', size: 20, options: []};
    }
    if (paramType === 'boolean') {
        return {name: name, type: 'boolean', defaultValue: 'true', options: []};
    }
    if (paramType === 'checkbox') {
        return {name: name, type: 'checkbox', defaultValue: 'true', options: []};
    }
    if (paramType === 'color') {
        return {name: name, type: 'color', defaultValue: '#ff0000', options: []};
    }
    if (paramType === 'matrix') {
        return {
            name: name,
            type: 'matrix',
            matrixWidth: 5,
            matrixHeight: 5,
            defaultValue: '0'.repeat(25),
            options: []
        };
    }
    if (paramType === 'pin') {
        return {
            name: name,
            type: 'pin',
            pinKind: 'digital',
            defaultValue: '',
            options: []
        };
    }
    if (paramType === 'angle') {
        return {name: name, type: 'angle', defaultValue: '90', options: []};
    }
    if (paramType === 'note') {
        return {name: name, type: 'note', defaultValue: '60', options: []};
    }
    if (paramType === 'slider') {
        return {
            name: name,
            type: 'slider',
            min: 0,
            max: 100,
            step: 1,
            defaultValue: '50',
            options: []
        };
    }
    return {name: name, type: 'number', defaultValue: '2', options: []};
};

const CATEGORY_COLORS = [
    '#00BFA5',
    '#4C97FF',
    '#A1C057',
    '#FF8C1A',
    '#9966FF',
    '#FF6680',
    '#5CB1D6',
    '#E6A23C'
];

/**
 * Normalize a hex color string to `#RRGGBB`, falling back safely on incomplete input.
 * @param {string} rawHex - user-provided hex color (`#RGB` or `#RRGGBB`).
 * @param {string} [fallback] - fallback `#RRGGBB` color.
 * @returns {string} normalized `#RRGGBB` string.
 */
const normalizeHexColor = (rawHex, fallback = '#00BFA5') => {
    const clean = String(rawHex || '').trim();
    const match6 = /^#?([0-9a-fA-F]{6})$/.exec(clean);
    if (match6) {
        return `#${match6[1].toUpperCase()}`;
    }
    const match3 = /^#?([0-9a-fA-F]{3})$/.exec(clean);
    if (match3) {
        const exp = match3[1]
            .split('')
            .map(ch => ch + ch)
            .join('');
        return `#${exp.toUpperCase()}`;
    }
    return fallback;
};

/**
 * Darken a hex color by a percentage for Blockly secondaryColour.
 * @param {string} hex - hex color string like '#4C97FF'.
 * @param {number} [amount] - darkening factor 0..1.
 * @returns {string} darkened hex color.
 */
const darkenHexColor = (hex, amount = 0.18) => {
    const match = /^#([0-9a-fA-F]{6})$/.exec(normalizeHexColor(hex, '#3373CC'));
    if (!match) {
        return '#3373CC';
    }
    const num = parseInt(match[1], 16);
    const r = Math.max(0, Math.round(((num >> 16) & 255) * (1 - amount)));
    const g = Math.max(0, Math.round(((num >> 8) & 255) * (1 - amount)));
    const b = Math.max(0, Math.round((num & 255) * (1 - amount)));
    const toHex = n => n.toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
};

/**
 * Sanitize an identifier segment for block opcodes or translation keys.
 * @param {string} raw - raw text.
 * @param {string} [fallback] - fallback identifier.
 * @returns {string} safe identifier.
 */
const sanitizeIdentifier = (raw, fallback = 'item') => {
    const cleaned = String(raw || '')
        .trim()
        .replace(/[^a-zA-Z0-9_]/g, '_');
    if (!cleaned) {
        return fallback;
    }
    return /^[a-zA-Z]/.test(cleaned) ? cleaned : `b_${cleaned}`;
};

/**
 * Escape a string for single-quoted JS output.
 * @param {string} value - input string.
 * @returns {string} escaped string.
 */
const escapeSingleQuote = value => String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, '\\\'')
    .replace(/\r?\n/g, '\\n');

/**
 * Escape XML attribute text.
 * @param {string} value - raw text.
 * @returns {string} XML-safe attribute value.
 */
const escapeXmlAttr = value => String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Parse `{paramName}` tokens out of a block content string in order of appearance.
 * @param {string} content - block content template (e.g. `set pin {pin} to {state}`).
 * @returns {Array.<string>} unique parameter names in order.
 */
const extractParamNamesFromContent = content => {
    const seen = new Set();
    const names = [];
    const regex = /\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g;
    let match = regex.exec(String(content || ''));
    while (match) {
        if (!seen.has(match[1])) {
            seen.add(match[1]);
            names.push(match[1]);
        }
        match = regex.exec(String(content || ''));
    }
    return names;
};

/**
 * Synchronize a block's `params` array with the `{param}` placeholders present in `content`.
 * @param {string} content - block content text.
 * @param {Array.<object>} existingParams - current parameter definitions.
 * @returns {Array.<object>} synchronized parameter list.
 */
const syncParamsWithContent = (content, existingParams = []) => {
    const names = extractParamNamesFromContent(content);
    const byName = new Map();
    (existingParams || []).forEach(p => {
        if (p && p.name) {
            byName.set(p.name, p);
        }
    });

    return names.map(name => {
        if (byName.has(name)) {
            return byName.get(name);
        }
        const lower = name.toLowerCase();
        if (lower.includes('state') || lower.includes('mode') || lower.includes('drop') || lower.includes('type')) {
            return {
                name: name,
                type: 'dropdown',
                defaultValue: '1',
                options: [
                    {label: 'ON', value: '1'},
                    {label: 'OFF', value: '0'}
                ]
            };
        }
        if (lower.includes('color') || lower.includes('colour')) {
            return createDefaultParamConfig(name, 'color');
        }
        if (lower.includes('matrix') || lower.includes('grid')) {
            return createDefaultParamConfig(name, 'matrix');
        }
        if (lower === 'pin' || lower.endsWith('_pin') || lower.startsWith('pin_')) {
            return createDefaultParamConfig(name, 'pin');
        }
        if (lower.includes('angle') || lower.includes('deg')) {
            return createDefaultParamConfig(name, 'angle');
        }
        if (lower === 'note' || lower.endsWith('_note') || lower.startsWith('note_') || lower.includes('midi')) {
            return createDefaultParamConfig(name, 'note');
        }
        if (lower.includes('slider')) {
            return createDefaultParamConfig(name, 'slider');
        }
        if (lower.includes('iconmenu') || lower.includes('icon_menu')) {
            return createDefaultParamConfig(name, 'iconmenu');
        }
        if (lower.includes('text') || lower.includes('str') || lower.includes('msg')) {
            return createDefaultParamConfig(name, 'string');
        }
        if (lower.includes('icon') || lower.includes('img')) {
            return createDefaultParamConfig(name, 'image');
        }
        if (lower.includes('check')) {
            return createDefaultParamConfig(name, 'checkbox');
        }
        if (lower.includes('bool') || lower.includes('flag')) {
            return createDefaultParamConfig(name, 'boolean');
        }
        return createDefaultParamConfig(name, 'number');
    });
};

/**
 * Create a default visual extension builder project with one starter category and block.
 * @returns {object} default builder project state.
 */
const EXTENSION_TARGETS = {
    DEVICE: 'device',
    SPRITE: 'sprite'
};

/**
 * Determine whether a supportDevice list targets pure Python/MicroPython hardware.
 * @param {Array.<string>} supportDevice - list of supported device IDs.
 * @returns {boolean} true if every entry is MicroPython or micro:bit.
 */
const isPythonSupportDevices = supportDevice => Array.isArray(supportDevice) &&
    supportDevice.length > 0 &&
    supportDevice.every(d => /^(?:microPython|microbit)/i.test(String(d || '')));

/**
 * Determine whether a device project uses `'arduino'`, `'python'`, or `'dual'` (Hybrid C++ & MicroPython).
 * @param {object} [meta] - project metadata (`{supportDevice, deviceLanguage, extensionTarget}`).
 * @param {Array.<object>} [categories] - optional builder categories to detect dual Python fields on `['*']`.
 * @returns {'arduino'|'python'|'dual'} resolved device generator mode.
 */
const resolveDeviceLanguageMode = (meta = {}, categories = []) => {
    const explicit = String(meta.deviceLanguage || '').toLowerCase();
    if (explicit === 'dual' || explicit === 'hybrid') {
        return 'dual';
    }
    if (explicit === 'python' || explicit === 'micropython') {
        return 'python';
    }
    if (explicit === 'arduino' || explicit === 'cpp') {
        return 'arduino';
    }
    const supportDevice = Array.isArray(meta.supportDevice) ? meta.supportDevice : [];
    const hasPython = supportDevice.some(d => /^(?:microPython|microbit)/i.test(String(d || '')));
    const hasArduino = supportDevice.some(d => {
        const s = String(d || '');
        return Boolean(s) && s !== '*' && !/^(?:microPython|microbit)/i.test(s);
    });
    const hasPyFields = Array.isArray(categories) && categories.some(cat =>
        (Array.isArray(cat.blocks) ? cat.blocks : []).some(blk => Boolean(
            blk && (
                (Array.isArray(blk.pyIncludes) && blk.pyIncludes.length > 0) ||
                (blk.pyDeclare && blk.pyDeclare.trim()) ||
                (blk.pySetup && blk.pySetup.trim()) ||
                (blk.pyCode && blk.pyCode.trim()) ||
                (blk.pyLoop && blk.pyLoop.trim())
            )
        ))
    );
    if ((hasPython && hasArduino) || (supportDevice.includes('*') && hasPyFields)) {
        return 'dual';
    }
    if (isPythonSupportDevices(supportDevice)) {
        return 'python';
    }
    return 'arduino';
};

/**
 * Create a default empty Extension Builder project structure.
 * @param {string} [preset] - starter preset: `'arduino'` (default), `'micropython'`, `'hybrid'`, or `'sprite'`.
 * @returns {object} default builder project object.
 */
const createDefaultBuilderProject = (preset = 'arduino') => {
    const mode = String(preset || 'arduino').toLowerCase();
    if (mode === 'hybrid' || mode === 'dual') {
        return {
            schemaVersion: 1,
            meta: {
                name: 'My Hybrid Device',
                extensionId: 'myHybridDevice',
                extensionTarget: EXTENSION_TARGETS.DEVICE,
                deviceLanguage: 'dual',
                version: '0.0.1',
                author: 'User',
                description: 'Hybrid device extension supporting both Arduino C++ and MicroPython.',
                tag: 'actuator',
                learnMore: '',
                helpLink: '',
                buyUrl: '',
                supportDevice: [
                    'arduinoUno',
                    'arduinoNano',
                    'arduinoMega2560',
                    'arduinoEsp32',
                    'arduinoEsp32S3',
                    'microPython',
                    'microPythonEsp32S3',
                    'microPythonEsp32'
                ],
                iconDataUri: '',
                iconRelPath: ''
            },
            categories: [
                {
                    id: 'cat_io',
                    name: 'Pin Control',
                    color: '#00BFA5',
                    blocks: [
                        {
                            id: 'setPinLevel',
                            shape: 'statement',
                            content: 'set pin {pin} output {level}',
                            params: [
                                {
                                    name: 'pin',
                                    type: 'number',
                                    defaultValue: '2',
                                    options: []
                                },
                                {
                                    name: 'level',
                                    type: 'dropdown',
                                    defaultValue: '1',
                                    options: [
                                        {label: 'HIGH (1)', value: '1'},
                                        {label: 'LOW (0)', value: '0'}
                                    ]
                                }
                            ],
                            includes: [],
                            declare: '',
                            setup: 'pinMode({pin}, OUTPUT);',
                            code: 'digitalWrite({pin}, {level});',
                            loop: '',
                            pyIncludes: ['from machine import Pin'],
                            pyDeclare: '',
                            pySetup: '',
                            pyCode: 'Pin(int({pin}), Pin.OUT).value({level})',
                            pyLoop: ''
                        }
                    ]
                }
            ],
            translations: {
                'vi': {
                    extensionName: '',
                    extensionDescription: '',
                    categories: {},
                    blocks: {}
                },
                'zh-cn': {
                    extensionName: '',
                    extensionDescription: '',
                    categories: {},
                    blocks: {}
                }
            }
        };
    }
    if (mode === 'micropython') {
        return {
            schemaVersion: 1,
            meta: {
                name: 'My MicroPython',
                extensionId: 'myMicroPython',
                extensionTarget: EXTENSION_TARGETS.DEVICE,
                version: '0.0.1',
                author: 'User',
                description: 'Custom MicroPython extension built with Extension Builder.',
                tag: 'actuator',
                learnMore: '',
                helpLink: '',
                buyUrl: '',
                supportDevice: ['microPython', 'microPythonEsp32S3', 'microPythonEsp32'],
                iconDataUri: '',
                iconRelPath: ''
            },
            categories: [
                {
                    id: 'cat_gpio',
                    name: 'GPIO Control',
                    color: '#0FBD8C',
                    blocks: [
                        {
                            id: 'setGpioLevel',
                            shape: 'statement',
                            content: 'set GPIO pin {pin} to {level}',
                            params: [
                                {
                                    name: 'pin',
                                    type: 'number',
                                    defaultValue: '2',
                                    options: []
                                },
                                {
                                    name: 'level',
                                    type: 'dropdown',
                                    defaultValue: '1',
                                    options: [
                                        {label: 'HIGH (1)', value: '1'},
                                        {label: 'LOW (0)', value: '0'}
                                    ]
                                }
                            ],
                            includes: ['from machine import Pin'],
                            declare: '',
                            setup: '',
                            code: 'Pin(int({pin}), Pin.OUT).value({level})',
                            loop: ''
                        }
                    ]
                }
            ],
            translations: {
                'vi': {
                    extensionName: '',
                    extensionDescription: '',
                    categories: {},
                    blocks: {}
                },
                'zh-cn': {
                    extensionName: '',
                    extensionDescription: '',
                    categories: {},
                    blocks: {}
                }
            }
        };
    }

    if (mode === 'sprite') {
        return {
            schemaVersion: 1,
            meta: {
                name: 'My Sprite IoT',
                extensionId: 'mySpriteIot',
                extensionTarget: EXTENSION_TARGETS.SPRITE,
                version: '0.0.1',
                author: 'User',
                description: 'Custom Sprite JavaScript extension (HTTP / IoT / AI).',
                tag: 'communication',
                learnMore: '',
                helpLink: '',
                buyUrl: '',
                supportDevice: [],
                iconDataUri: '',
                iconRelPath: ''
            },
            categories: [
                {
                    id: 'cat_iot',
                    name: 'HTTP / IoT',
                    color: '#0284C7',
                    blocks: [
                        {
                            id: 'httpGetText',
                            shape: 'string',
                            content: 'HTTP GET {url}',
                            params: [
                                {
                                    name: 'url',
                                    type: 'string',
                                    defaultValue: 'https://httpbin.org/uuid',
                                    options: []
                                }
                            ],
                            includes: [],
                            declare: '',
                            setup: '',
                            code: [
                                'const res = await fetch(String(args.url || \'\').trim());',
                                'if (!res.ok) return \'HTTP \' + res.status;',
                                'return await res.text();'
                            ].join('\n'),
                            loop: ''
                        }
                    ]
                }
            ],
            translations: {
                'vi': {
                    extensionName: '',
                    extensionDescription: '',
                    categories: {},
                    blocks: {}
                },
                'zh-cn': {
                    extensionName: '',
                    extensionDescription: '',
                    categories: {},
                    blocks: {}
                }
            }
        };
    }

    return {
        schemaVersion: 1,
        meta: {
            name: 'My Hardware',
            extensionId: 'myHardware',
            extensionTarget: EXTENSION_TARGETS.DEVICE,
            version: '0.0.1',
            author: 'User',
            description: 'Custom hardware extension built with Extension Builder.',
            tag: 'actuator',
            learnMore: '',
            helpLink: '',
            buyUrl: '',
            supportDevice: ['arduinoUno', 'arduinoNano', 'arduinoLeonardo', 'arduinoMega2560'],
            iconDataUri: '',
            iconRelPath: ''
        },
        categories: [
            {
                id: 'cat_led',
                name: 'LED',
                color: '#00BFA5',
                blocks: [
                    {
                        id: 'setLedState',
                        shape: 'statement',
                        content: 'set LED pin {pin} {state}',
                        params: [
                            {
                                name: 'pin',
                                type: 'number',
                                defaultValue: '13',
                                options: []
                            },
                            {
                                name: 'state',
                                type: 'dropdown',
                                defaultValue: 'HIGH',
                                options: [
                                    {label: 'ON', value: 'HIGH'},
                                    {label: 'OFF', value: 'LOW'}
                                ]
                            }
                        ],
                        includes: [],
                        declare: '',
                        setup: 'pinMode({pin}, OUTPUT);',
                        code: 'digitalWrite({pin}, {state});',
                        loop: ''
                    }
                ]
            }
        ],
        translations: {
            'vi': {
                extensionName: '',
                extensionDescription: '',
                categories: {},
                blocks: {}
            },
            'zh-cn': {
                extensionName: '',
                extensionDescription: '',
                categories: {},
                blocks: {}
            }
        }
    };
};

/**
 * Format an include/import entry into a valid C/C++ `#include ...` or Python `import ...` directive.
 * @param {string} rawInclude - header path, directive, or Python module/import statement.
 * @param {boolean} [isPython] - emit Python import statements when true.
 * @returns {string} formatted `#include` or `import` line.
 */
const formatIncludeDirective = (rawInclude, isPython = false) => {
    const trimmed = String(rawInclude || '').trim();
    if (!trimmed) {
        return '';
    }
    if (isPython) {
        if (/^#include\s+/i.test(trimmed)) {
            return '';
        }
        if (/^(?:import|from)\s+/i.test(trimmed)) {
            return trimmed;
        }
        return `import ${trimmed.replace(/\.py$/i, '')}`;
    }
    if (/^#include\s+/i.test(trimmed)) {
        return trimmed;
    }
    if ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
        (trimmed.startsWith('<') && trimmed.endsWith('>'))) {
        return `#include ${trimmed}`;
    }
    return `#include "${trimmed}"`;
};

/**
 * Compute a short deterministic hash string for deduplicating shared C++ declarations/setups.
 * @param {string} text - source text.
 * @returns {string} short alphanumeric hash.
 */
const shortHash = text => {
    let hash = 2166136261;
    const str = String(text || '');
    for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
};

const PARAM_FORMAT_MODIFIERS = {
    matrix: [
        {key: 'bytes', label: 'bytes', desc: 'Row bytes MSB-left (e.g. 0x3C, 0x42, ...)'},
        {key: 'bytes_lsb', label: 'bytes_lsb', desc: 'Row bytes LSB-left / bit-reversed (e.g. 0x3C, ...)'},
        {key: 'cols', label: 'cols', desc: 'Column bytes top-to-bottom (e.g. 0x18, ...)'},
        {key: 'microbit', label: 'microbit', desc: 'micro:bit Image string (e.g. "09090:...")'}
    ],
    color: [
        {key: 'r', label: 'r', desc: 'Red channel (0..255)'},
        {key: 'g', label: 'g', desc: 'Green channel (0..255)'},
        {key: 'b', label: 'b', desc: 'Blue channel (0..255)'},
        {key: 'rgb', label: 'rgb', desc: 'R, G, B tuple (e.g. 255, 51, 170)'},
        {key: 'hex', label: 'hex', desc: '24-bit hex literal (e.g. 0xFF33AA)'},
        {key: 'rgb565', label: 'rgb565', desc: '16-bit RGB565 hex for TFT LCD (e.g. 0xF995)'}
    ],
    note: [
        {key: 'freq', label: 'freq', desc: 'Frequency in Hz (e.g. 60 -> 262 for tone() / PWM)'}
    ]
};

const VALID_MATRIX_MODIFIERS = new Set(PARAM_FORMAT_MODIFIERS.matrix.map(m => m.key));
const VALID_COLOR_MODIFIERS = new Set(PARAM_FORMAT_MODIFIERS.color.map(m => m.key));
const VALID_NOTE_MODIFIERS = new Set(PARAM_FORMAT_MODIFIERS.note.map(m => m.key));

/**
 * Return available template format modifiers for a given parameter type.
 * @param {string} paramType - parameter type (`matrix`, `color`, ...).
 * @returns {Array.<{key: string, label: string, desc: string}>} list of supported modifiers.
 */
const getParamFormatModifiers = paramType => PARAM_FORMAT_MODIFIERS[paramType] || [];

/**
 * Check whether a template string uses any `{PARAM:modifier}` quick-format token.
 * @param {string} text - template code string.
 * @returns {boolean} true if any modifier token is present.
 */
const hasFormatModifierTokens = text => /\{[a-zA-Z_][a-zA-Z0-9_]*:[a-zA-Z0-9_]+\}/.test(String(text || ''));

const toHexPadded = (num, digits) => {
    const hex = Number(num || 0)
        .toString(16)
        .toUpperCase();
    return `0x${hex.padStart(digits, '0')}`;
};

/**
 * Format a Matrix bitstring (`0`/`1`) into byte lists or micro:bit Image string.
 * @param {string} rawBits - raw bitstring.
 * @param {string} modifier - `bytes`, `bytes_lsb`, `cols`, or `microbit`.
 * @param {number|string} [width] - grid columns.
 * @param {number|string} [height] - grid rows.
 * @returns {string} formatted C++/Python expression snippet.
 */
const formatMatrixParamValue = (rawBits, modifier, width = 5, height = 5) => {
    const w = normalizeMatrixDimension(width, 5);
    const h = normalizeMatrixDimension(height, 5);
    const bits = normalizeMatrixBits(rawBits, w, h);
    const mod = String(modifier || '').toLowerCase();

    if (mod === 'microbit') {
        const rows = [];
        for (let r = 0; r < h; r++) {
            rows.push(bits.slice(r * w, (r + 1) * w).replace(/1/g, '9'));
        }
        return JSON.stringify(rows.join(':'));
    }

    if (mod === 'bytes') {
        const out = [];
        for (let r = 0; r < h; r++) {
            const rowStr = bits.slice(r * w, (r + 1) * w);
            if (w <= 8) {
                const v = parseInt(rowStr, 2) || 0;
                out.push(toHexPadded(v, 2));
            } else {
                for (let c = 0; c < w; c += 8) {
                    const chunk = rowStr.slice(c, c + 8).padEnd(8, '0');
                    const v = parseInt(chunk, 2) || 0;
                    out.push(toHexPadded(v, 2));
                }
            }
        }
        return out.join(', ');
    }

    if (mod === 'bytes_lsb') {
        const out = [];
        for (let r = 0; r < h; r++) {
            const rowStr = bits.slice(r * w, (r + 1) * w);
            for (let c = 0; c < w; c += 8) {
                let v = 0;
                const lim = Math.min(8, w - c);
                for (let b = 0; b < lim; b++) {
                    if (rowStr[c + b] === '1') {
                        v |= (1 << b); // eslint-disable-line no-bitwise
                    }
                }
                out.push(toHexPadded(v, 2));
            }
        }
        return out.join(', ');
    }

    if (mod === 'cols') {
        const out = [];
        for (let c = 0; c < w; c++) {
            let colStr = '';
            for (let r = 0; r < h; r++) {
                colStr += bits[(r * w) + c] || '0';
            }
            if (h <= 8) {
                const v = parseInt(colStr, 2) || 0;
                out.push(toHexPadded(v, 2));
            } else {
                for (let r = 0; r < h; r += 8) {
                    const chunk = colStr.slice(r, r + 8).padEnd(8, '0');
                    const v = parseInt(chunk, 2) || 0;
                    out.push(toHexPadded(v, 2));
                }
            }
        }
        return out.join(', ');
    }

    return bits;
};

/**
 * Format a `#RRGGBB` color string into channel numbers, RGB tuple, 24-bit hex, or RGB565.
 * @param {string} rawColor - raw color string (`#ff33aa`, `"#ff33aa"`, etc.).
 * @param {string} modifier - `r`, `g`, `b`, `rgb`, `hex`, or `rgb565`.
 * @returns {string} formatted C++/Python expression snippet.
 */
const formatColorParamValue = (rawColor, modifier) => {
    let hex = String(rawColor || '').replace(/[^0-9a-fA-F]/g, '');
    if (hex.length === 3) {
        hex = hex.split('')
            .map(ch => ch + ch)
            .join('');
    }
    const hex6 = `${hex}000000`.slice(0, 6).toUpperCase();
    const r = parseInt(hex6.slice(0, 2), 16) || 0;
    const g = parseInt(hex6.slice(2, 4), 16) || 0;
    const b = parseInt(hex6.slice(4, 6), 16) || 0;
    const mod = String(modifier || '').toLowerCase();

    if (mod === 'r') {
        return String(r);
    }
    if (mod === 'g') {
        return String(g);
    }
    if (mod === 'b') {
        return String(b);
    }
    if (mod === 'rgb') {
        return `${r}, ${g}, ${b}`;
    }
    if (mod === 'hex') {
        return `0x${hex6}`;
    }
    if (mod === 'rgb565') {
        const val = (((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3)) >>> 0; // eslint-disable-line no-bitwise
        return toHexPadded(val, 4);
    }
    return `#${hex6.toLowerCase()}`;
};

/**
 * Format a MIDI note value or dynamic expression into Hz frequency (`freq` modifier).
 * @param {string|number} rawNote - MIDI note literal (`60`) or dynamic expression (`myNote`).
 * @param {string} modifier - modifier key (`freq`).
 * @param {boolean} [isPython] - emit Python power expression when input is non-literal.
 * @returns {string} formatted frequency literal or expression.
 */
const formatNoteParamValue = (rawNote, modifier, isPython = false) => {
    const s = String(rawNote === null || typeof rawNote === 'undefined' ? '60' : rawNote).trim();
    const mod = String(modifier || '').toLowerCase();
    if (mod === 'freq') {
        const numStr = s.replace(/^['"]|['"]$/g, '');
        if (/^-?\d+(?:\.\d+)?$/.test(numStr)) {
            return String(Math.round(440 * Math.pow(2, (Number(numStr) - 69) / 12)));
        }
        return isPython ?
            `round(440 * (2 ** (((${s}) - 69) / 12)))` :
            `((int)round(440.0 * pow(2.0, ((${s}) - 69.0) / 12.0)))`;
    }
    return s;
};

/**
 * Convert a C++/Python template with `{paramName}` or `{paramName:modifier}` placeholders
 * into a JS template literal expression.
 * @param {string} templateText - C++/Python code template.
 * @param {Map.<string, string>} paramVarMap - mapping from paramName to JS variable name.
 * @param {Map.<string, object>} [paramMetaMap] - optional mapping from paramName to parameter descriptor.
 * @param {{matrix: boolean, color: boolean, note: boolean}} [usedHelpers] - mutable flags tracking runtime helpers.
 * @param {boolean} [isPython] - whether targeting MicroPython generator.
 * @returns {string} JS backtick template literal expression.
 */
const compileCppTemplateToJsExpr = (
    templateText,
    paramVarMap,
    paramMetaMap = null,
    usedHelpers = null,
    isPython = false
) => {
    const raw = String(templateText || '');
    let out = '';
    let lastIndex = 0;
    const regex = /\{([a-zA-Z_][a-zA-Z0-9_]*)(?::([a-zA-Z0-9_]+))?\}/g;
    let match = regex.exec(raw);

    const escapeSegment = seg => seg
        .replace(/\\/g, '\\\\')
        .replace(/`/g, '\\`')
        .replace(/\$\{/g, '\\${');

    while (match) {
        let segBefore = raw.slice(lastIndex, match.index);
        const paramName = match[1];
        const modifier = match[2] ? match[2].toLowerCase() : '';
        let nextLastIndex = match.index + match[0].length;
        if (paramVarMap.has(paramName)) {
            const varExpr = paramVarMap.get(paramName);
            const pMeta = paramMetaMap ? paramMetaMap.get(paramName) : null;
            if (!modifier && pMeta && pMeta.type === '__substack__') {
                if (usedHelpers) {
                    usedHelpers.substack = true;
                }
                const indentNs = isPython ? 'Blockly.Python' : 'Blockly.Arduino';
                const leadMatch = /[ \t]*$/.exec(segBefore);
                const leadWs = leadMatch ? leadMatch[0] : '';
                const lineStartIdx = match.index - leadWs.length;
                const atLineStart = lineStartIdx === 0 || raw.charAt(lineStartIdx - 1) === '\n';
                const afterStr = raw.slice(nextLastIndex);
                const trailMatch = /^[ \t]*(\r?\n|$)/.exec(afterStr);
                if (atLineStart && trailMatch) {
                    segBefore = segBefore.slice(0, segBefore.length - leadWs.length);
                    nextLastIndex += trailMatch[0].length;
                    regex.lastIndex = nextLastIndex;
                    out += escapeSegment(segBefore);
                    out += `\${__mkeFmtSubstack(${varExpr}, '${escapeSingleQuote(leadWs)}', ` +
                        `${indentNs}.INDENT, ${isPython ? 'true' : 'false'})}`;
                } else {
                    out += escapeSegment(segBefore);
                    out += `\${__mkeFmtSubstack(${varExpr}, '', ` +
                        `${indentNs}.INDENT, ${isPython ? 'true' : 'false'}).trim()}`;
                }
            } else if (!modifier) {
                out += escapeSegment(segBefore);
                out += `\${${varExpr}}`;
            } else if (pMeta && pMeta.type === 'matrix' && VALID_MATRIX_MODIFIERS.has(modifier)) {
                out += escapeSegment(segBefore);
                if (usedHelpers) {
                    usedHelpers.matrix = true;
                }
                const matW = normalizeMatrixDimension(pMeta.matrixWidth, 5);
                const matH = normalizeMatrixDimension(pMeta.matrixHeight, 5);
                out += `\${__mkeFmtMatrix(${varExpr}, '${modifier}', ${matW}, ${matH})}`;
            } else if (pMeta && pMeta.type === 'color' && VALID_COLOR_MODIFIERS.has(modifier)) {
                out += escapeSegment(segBefore);
                if (usedHelpers) {
                    usedHelpers.color = true;
                }
                out += `\${__mkeFmtColor(${varExpr}, '${modifier}')}`;
            } else if (pMeta && pMeta.type === 'note' && VALID_NOTE_MODIFIERS.has(modifier)) {
                out += escapeSegment(segBefore);
                if (usedHelpers) {
                    usedHelpers.note = true;
                }
                out += `\${__mkeFmtNote(${varExpr}, '${modifier}', ${isPython ? 'true' : 'false'})}`;
            } else {
                out += escapeSegment(segBefore);
                out += match[0];
            }
        } else {
            out += escapeSegment(segBefore);
            out += match[0];
        }
        lastIndex = nextLastIndex;
        match = regex.exec(raw);
    }
    out += escapeSegment(raw.slice(lastIndex));
    return `\`${out}\``;
};

const RESERVED_JS_SHORTHAND = new Set([
    'args', 'app', 'device', 'block', 'Blockly', 'return', 'var', 'let', 'const', 'function',
    'if', 'else', 'for', 'while', 'switch', 'case', 'default', 'break', 'continue', 'try',
    'catch', 'finally', 'throw', 'new', 'delete', 'typeof', 'void', 'in', 'instanceof',
    'this', 'super', 'class', 'extends', 'export', 'import', 'true', 'false', 'null', 'undefined'
]);

/**
 * Compile a block's per-field JavaScript snippet (either function body or full mBlock-5 arrow/function)
 * into an inline JS expression returning the generated C++ code string.
 * @param {string} rawJs - user-supplied JS code.
 * @param {Array.<string>} paramNames - block parameter names exposed both on `args` and as local aliases.
 * @returns {string} inline JS expression evaluating to the returned value.
 */
const compileJsFieldExpr = (rawJs, paramNames = []) => {
    const trimmed = String(rawJs || '').trim();
    if (!trimmed) {
        return "''";
    }
    const noTrailingSemi = trimmed.replace(/;\s*$/, '');
    const isFuncExpr = /^(?:async\s+)?function\b/.test(noTrailingSemi) ||
        /^(?:\([^)]*\)|[a-zA-Z_$][a-zA-Z0-9_$]*)\s*=>/.test(noTrailingSemi);

    if (isFuncExpr) {
        return `((${noTrailingSemi})(args, null, null, block))`;
    }

    const safeAliases = paramNames
        .filter(name => /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(name) && !RESERVED_JS_SHORTHAND.has(name));
    const aliasLine = safeAliases.length > 0 ?
        `const {${safeAliases.join(', ')}} = args;\n` :
        '';
    const bodyText = (!/\breturn\b/.test(trimmed) && !/[;{}]/.test(trimmed)) ?
        `return (${trimmed});` :
        trimmed;

    const indented = `${aliasLine}${bodyText}`
        .split(/\r?\n/)
        .map(line => `            ${line}`)
        .join('\n');

    return `((args, Blockly, block) => {\n${indented}\n        })(args, Blockly, block)`;
};

/**
 * Convert block content with `{paramName}` placeholders into Blockly `message0` using `%1`, `%2`, ...
 * @param {string} content - block content template.
 * @param {Array.<object>} params - ordered parameter definitions.
 * @returns {string} Blockly message0 text.
 */
const contentToBlocklyMessage = (content, params) => {
    let text = String(content || '');
    params.forEach((param, idx) => {
        const placeholder = new RegExp(`\\{${param.name}\\}`, 'g');
        text = text.replace(placeholder, `%${idx + 1}`);
    });
    return text;
};

/**
 * Inspect numeric `%N` placeholder tokens in a Blockly message string against expected argument count.
 * @param {string} message - converted Blockly message0 string.
 * @param {number} argCount - number of block arguments (`args0.length`).
 * @returns {{ok: boolean, missing: Array.<number>, duplicate: Array.<number>, outOfRange: Array.<number>}}
 * validation summary.
 */
const inspectBlocklyPlaceholders = (message, argCount) => {
    const seen = new Set();
    const duplicate = [];
    const outOfRange = [];
    const re = /%(\d+)/g;
    let match = re.exec(String(message || ''));
    while (match) {
        const idx = Number(match[1]);
        if (idx <= 0 || idx > argCount) {
            outOfRange.push(idx);
        } else if (seen.has(idx)) {
            duplicate.push(idx);
        } else {
            seen.add(idx);
        }
        match = re.exec(String(message || ''));
    }
    const missing = [];
    for (let i = 1; i <= argCount; i++) {
        if (!seen.has(i)) {
            missing.push(i);
        }
    }
    return {
        ok: missing.length === 0 && duplicate.length === 0 && outOfRange.length === 0,
        missing: missing,
        duplicate: duplicate,
        outOfRange: outOfRange
    };
};

/**
 * Validate a translated block content template against the block's canonical parameter list.
 * Empty content is allowed (falls back cleanly to the English source content).
 * @param {string} rawContent - translated block template entered by user.
 * @param {Array.<object>} [params] - ordered parameter definitions from English block content.
 * @returns {{ok: boolean, missingParams: Array.<string>, duplicateParams: Array.<string>, outOfRange: Array.<number>}}
 * structured validation result.
 */
const validateTranslatedBlockContent = (rawContent, params = []) => {
    const trimmed = String(rawContent || '').trim();
    if (!trimmed) {
        return {ok: true, missingParams: [], duplicateParams: [], outOfRange: []};
    }
    const list = Array.isArray(params) ? params : [];
    const converted = contentToBlocklyMessage(trimmed, list);
    const check = inspectBlocklyPlaceholders(converted, list.length);
    return {
        ok: check.ok,
        missingParams: check.missing.map(i => (list[i - 1] && list[i - 1].name) || `%${i}`),
        duplicateParams: check.duplicate.map(i => (list[i - 1] && list[i - 1].name) || `%${i}`),
        outOfRange: check.outOfRange
    };
};

/**
 * Resolve a safe Blockly `message0` string for a non-English locale, falling back to English
 * whenever placeholder indices would violate `Blockly.Block.prototype.interpolate_` invariants.
 * @param {string} rawContent - raw translated template from `translations[loc]`.
 * @param {Array.<object>} params - ordered block parameter definitions.
 * @param {string} fallbackEnMessage - compiled English `message0` string.
 * @returns {string} safe Blockly `message0` string.
 */
const resolveSafeDeviceBlockMessage = (rawContent, params, fallbackEnMessage) => {
    const trimmed = String(rawContent || '').trim();
    if (!trimmed) {
        return fallbackEnMessage;
    }
    const converted = contentToBlocklyMessage(trimmed, params || []);
    const check = inspectBlocklyPlaceholders(converted, (params || []).length);
    return check.ok ? converted : fallbackEnMessage;
};

/**
 * Convert raw Sprite block JS body into a compilable JS function body.
 * Supports full function expressions or concise statements/expressions using `args`, `state`, `util`.
 * @param {string} rawCode - JS snippet or function.
 * @returns {string} normalized JS body text.
 */
const normalizeSpriteJsBody = rawCode => {
    const trimmed = String(rawCode || '').trim();
    if (!trimmed) {
        return '';
    }
    const noTrailingSemi = trimmed.replace(/;\s*$/, '');
    const isFuncExpr = /^(?:async\s+)?function\b/.test(noTrailingSemi) ||
        /^(?:\([^)]*\)|[a-zA-Z_$][a-zA-Z0-9_$]*)\s*=>/.test(noTrailingSemi);
    if (isFuncExpr) {
        return `return (${noTrailingSemi})(args, util, state, runtime);`;
    }
    if (!/\breturn\b/.test(trimmed) && !/[;{}]/.test(trimmed)) {
        return `return (${trimmed});`;
    }
    return trimmed;
};

/**
 * Collect per-block help metadata (`{ [fullOpcode]: {tutorialStep, helpUrl} }`) across categories.
 * @param {Array.<object>} categories - builder categories list.
 * @param {string} extensionId - normalized extension identifier.
 * @returns {object} map of full Blockly opcode to help metadata.
 */
const collectBlockHelpMap = (categories = [], extensionId = '') => {
    const blockHelpMap = {};
    const helpUsedOpcodes = new Set();
    categories.forEach((cat, catIdx) => {
        const blocks = Array.isArray(cat.blocks) ? cat.blocks : [];
        blocks.forEach((blk, blkIdx) => {
            if (!blk || blk.shape === 'label') {
                return;
            }
            const rawBlockId = sanitizeIdentifier(blk.id, `block_${catIdx + 1}_${blkIdx + 1}`);
            let op = rawBlockId;
            let suffix = 2;
            while (helpUsedOpcodes.has(op)) {
                op = `${rawBlockId}_${suffix++}`;
            }
            helpUsedOpcodes.add(op);
            const fullOpcode = `${extensionId}_${op}`;
            const hasStep = typeof blk.tutorialStep !== 'undefined' &&
                blk.tutorialStep !== null &&
                String(blk.tutorialStep).trim() !== '' &&
                Number.isFinite(Number(blk.tutorialStep));
            const parsedStep = hasStep ? Math.max(0, Math.floor(Number(blk.tutorialStep))) : null;
            const blkHelpUrl = String(blk.helpLink || '').trim();
            if (parsedStep !== null || blkHelpUrl) {
                const entry = {};
                if (parsedStep !== null) {
                    entry.tutorialStep = parsedStep;
                }
                if (blkHelpUrl) {
                    entry.helpUrl = blkHelpUrl;
                }
                blockHelpMap[fullOpcode] = entry;
            }
        });
    });
    return blockHelpMap;
};

/**
 * Compile a Sprite (JavaScript VM Runtime) builder project into `index.js`, `extension.js`, and `translations.js`.
 * @param {object} project - builder project with `meta.extensionTarget === 'sprite'`.
 * @param {object} [options] - extra flags (`{hasLibrary}`).
 * @returns {object} compiled source files bundle.
 */
const compileSpriteBuilderProject = (project, options = {}) => {
    const meta = (project && project.meta) || {};
    const extensionId = sanitizeExtensionId(meta.extensionId, meta.name || 'customSpriteExt');
    const name = String(meta.name || extensionId).trim() || extensionId;
    const version = String(meta.version || '0.0.1').trim() || '0.0.1';
    const author = String(meta.author || 'User').trim();
    const description = String(meta.description || `${name} sprite extension.`).trim();
    const learnMore = String(meta.learnMore || '').trim();
    const helpLink = String(meta.helpLink || '').trim();
    const buyUrl = String(meta.buyUrl || meta.buyLink || '').trim();
    const tutorialId = String(meta.tutorialId || '').trim();
    const bundledTutorial = String(options.bundledTutorial || meta.bundledTutorial || '').trim();
    const tag = EXTENSION_TAGS.includes(meta.tag) ? meta.tag : 'other';
    const iconRelPath = meta.iconRelPath || '';
    const hasLibrary = Boolean(options.hasLibrary);

    const categories = Array.isArray(project && project.categories) ? project.categories : [];
    const customTranslations = (project && project.translations) || {};
    const blockHelpMap = collectBlockHelpMap(categories, extensionId);

    const optionalIndexProps = [
        learnMore ? `    learnMore: '${escapeSingleQuote(learnMore)}'` : null,
        helpLink ? `    helpLink: '${escapeSingleQuote(helpLink)}'` : null,
        buyUrl ? `    buyUrl: '${escapeSingleQuote(buyUrl)}'` : null,
        tutorialId ? `    tutorialId: '${escapeSingleQuote(tutorialId)}'` : null,
        bundledTutorial ? `    bundledTutorial: '${escapeSingleQuote(bundledTutorial)}'` : null,
        Object.keys(blockHelpMap).length > 0 ? `    blockHelp: ${JSON.stringify(blockHelpMap)}` : null
    ].filter(Boolean);

    // 1. index.js
    const indexLines = [
        `const ${extensionId} = formatMessage => ({`,
        `    name: formatMessage({`,
        `        id: '${extensionId}.name',`,
        `        default: '${escapeSingleQuote(name)}',`,
        `        description: 'Name of ${escapeSingleQuote(name)}'`,
        `    }),`,
        `    extensionId: '${extensionId}',`,
        `    target: 'sprite',`,
        `    version: '${escapeSingleQuote(version)}',`,
        `    author: '${escapeSingleQuote(author)}',`,
        iconRelPath ? `    iconURL: '${escapeSingleQuote(iconRelPath)}',` : null,
        `    description: formatMessage({`,
        `        id: '${extensionId}.description',`,
        `        default: '${escapeSingleQuote(description)}',`,
        `        description: 'Description of ${escapeSingleQuote(name)}'`,
        `    }),`,
        `    featured: true,`,
        `    main: 'extension.js',`,
        `    translations: 'translations.js',`,
        hasLibrary ? `    library: 'lib',` : null,
        `    official: false,`,
        `    tags: ['${tag}']${optionalIndexProps.length > 0 ? ',' : ''}`,
        optionalIndexProps.length > 0 ? optionalIndexProps.join(',\n') : null,
        `});`,
        ``,
        `module.exports = ${extensionId};`,
        ``
    ].filter(line => line !== null);

    // 2. Build translations + Scratch extension metadata + runtime handlers
    const interfaceTranslations = {
        en: {
            [`${extensionId}.name`]: name,
            [`${extensionId}.description`]: description
        }
    };
    Object.keys(customTranslations).forEach(loc => {
        const t = customTranslations[loc] || {};
        interfaceTranslations[loc] = {
            [`${extensionId}.name`]: (t.extensionName && t.extensionName.trim()) ? t.extensionName : name,
            [`${extensionId}.description`]: (t.extensionDescription && t.extensionDescription.trim()) ?
                t.extensionDescription :
                description
        };
    });

    const primaryCat = categories[0] || {};
    const primaryColor = normalizeHexColor(primaryCat.color, CATEGORY_COLORS[0]);
    const secondaryColor = darkenHexColor(primaryColor);
    const tertiaryColor = darkenHexColor(secondaryColor);

    const blockDescriptors = [];
    const menuDescriptors = {};
    const methodDefs = [];
    const initSnippets = [];
    const usedOpcodes = new Set();

    const toScratchContent = (content, params) => {
        let text = String(content || '');
        let blockIconURI = '';
        params.forEach(param => {
            const placeholder = new RegExp(`\\{${param.name}\\}`, 'g');
            if (param.type === 'image') {
                if (!blockIconURI && param.imageDataUri) {
                    blockIconURI = param.imageDataUri;
                }
                text = text.replace(placeholder, '');
            } else {
                const argKey = sanitizeIdentifier(param.name, 'arg').toUpperCase();
                text = text.replace(placeholder, `[${argKey}]`);
            }
        });
        return {
            text: text.replace(/\s{2,}/g, ' ').trim() || 'block',
            blockIconURI
        };
    };

    categories.forEach((cat, catIdx) => {
        if (catIdx > 0 && blockDescriptors.length > 0) {
            blockDescriptors.push(`'---'`);
        }
        const blocks = Array.isArray(cat.blocks) ? cat.blocks : [];
        blocks.forEach((blk, blkIdx) => {
            if (blk.shape === 'label') {
                if (blockDescriptors.length > 0) {
                    blockDescriptors.push(`'---'`);
                }
                return;
            }
            const rawBlockId = sanitizeIdentifier(blk.id, `block_${catIdx + 1}_${blkIdx + 1}`);
            let opcode = rawBlockId;
            let suffix = 2;
            while (usedOpcodes.has(opcode)) {
                opcode = `${rawBlockId}_${suffix++}`;
            }
            usedOpcodes.add(opcode);

            const params = syncParamsWithContent(blk.content, blk.params || []);
            const {text: enText, blockIconURI} = toScratchContent(blk.content || opcode, params);
            const msgId = `${extensionId}.${opcode}`;

            interfaceTranslations.en[msgId] = enText;
            Object.keys(customTranslations).forEach(loc => {
                const locBlk = customTranslations[loc] &&
                    customTranslations[loc].blocks &&
                    customTranslations[loc].blocks[blk.id];
                const translated = (locBlk && locBlk.content && locBlk.content.trim()) ?
                    toScratchContent(locBlk.content, params).text :
                    enText;
                interfaceTranslations[loc][msgId] = translated;
            });

            const argumentsObj = {};
            const codeParams = params.filter(p => p.type !== 'image');
            codeParams.forEach(param => {
                const argKey = sanitizeIdentifier(param.name, 'arg').toUpperCase();
                if (param.type === 'dropdown' || param.type === 'iconmenu') {
                    const menuName = `${opcode}_${param.name}`;
                    const opts = Array.isArray(param.options) && param.options.length > 0 ?
                        param.options :
                        [{label: 'option', value: '0'}];
                    menuDescriptors[menuName] = {
                        acceptReporters: true,
                        items: opts.map(opt => ({
                            text: String(opt.label || opt.value || ''),
                            value: String(opt.value || '')
                        }))
                    };
                    argumentsObj[argKey] = {
                        type: 'STRING',
                        menu: menuName,
                        defaultValue: String(param.defaultValue || (opts[0] && opts[0].value) || '')
                    };
                } else if (param.type === 'pin') {
                    const menuName = `${opcode}_${param.name}`;
                    const opts = resolvePinKindMeta(param.pinKind).fallback;
                    menuDescriptors[menuName] = {
                        acceptReporters: true,
                        items: opts.map(opt => ({
                            text: String(opt[0]),
                            value: String(opt[1])
                        }))
                    };
                    argumentsObj[argKey] = {
                        type: 'STRING',
                        menu: menuName,
                        defaultValue: String(param.defaultValue || (opts[0] && opts[0][1]) || '0')
                    };
                } else if (param.type === 'color') {
                    argumentsObj[argKey] = {
                        type: 'COLOR',
                        defaultValue: normalizeHexColor(param.defaultValue, '#ff0000')
                    };
                } else if (param.type === 'matrix') {
                    const matW = normalizeMatrixDimension(param.matrixWidth, 5);
                    const matH = normalizeMatrixDimension(param.matrixHeight, 5);
                    argumentsObj[argKey] = {
                        type: 'MATRIX',
                        defaultValue: normalizeMatrixBits(param.defaultValue, matW, matH)
                    };
                } else if (param.type === 'angle') {
                    argumentsObj[argKey] = {
                        type: 'ANGLE',
                        defaultValue: normalizeAngleValue(param.defaultValue, 90)
                    };
                } else if (param.type === 'note') {
                    argumentsObj[argKey] = {
                        type: 'NOTE',
                        defaultValue: normalizeMidiNote(param.defaultValue, 60)
                    };
                } else if (param.type === 'slider') {
                    const sliderCfg = normalizeSliderConfig(param);
                    argumentsObj[argKey] = {
                        type: 'NUMBER',
                        defaultValue: Number(sliderCfg.defaultValue)
                    };
                } else if (param.type === 'boolean' || param.type === 'checkbox') {
                    argumentsObj[argKey] = {
                        type: 'BOOLEAN',
                        defaultValue: normalizeCheckboxValue(param.defaultValue, true)
                    };
                } else if (param.type === 'number') {
                    argumentsObj[argKey] = {
                        type: 'NUMBER',
                        defaultValue: Number.isFinite(Number(param.defaultValue)) ? Number(param.defaultValue) : 0
                    };
                } else {
                    argumentsObj[argKey] = {
                        type: 'STRING',
                        defaultValue: String(param.defaultValue || '')
                    };
                }
            });

            let vmBlockType = 'COMMAND';
            if (blk.shape === 'hat') {
                vmBlockType = 'HAT';
            } else if (blk.shape === 'boolean') {
                vmBlockType = 'BOOLEAN';
            } else if (blk.shape === 'number' || blk.shape === 'string') {
                vmBlockType = 'REPORTER';
            }

            const argEntries = Object.keys(argumentsObj).map(argKey => {
                const def = argumentsObj[argKey];
                const fields = [
                    `type: ArgumentType.${def.type}`,
                    def.menu ? `menu: '${escapeSingleQuote(def.menu)}'` : null,
                    Object.prototype.hasOwnProperty.call(def, 'defaultValue') ?
                        `defaultValue: ${JSON.stringify(def.defaultValue)}` : null
                ].filter(Boolean);
                return `                        ${argKey}: {${fields.join(', ')}}`;
            });

            const descLines = [
                `                {`,
                `                    opcode: '${escapeSingleQuote(opcode)}',`,
                `                    blockType: BlockType.${vmBlockType},`,
                blockIconURI ? `                    blockIconURI: '${escapeSingleQuote(blockIconURI)}',` : null,
                `                    text: formatMessage({`,
                `                        id: '${msgId}',`,
                `                        default: '${escapeSingleQuote(enText)}'`,
                `                    })${argEntries.length > 0 ? ',' : ''}`,
                argEntries.length > 0 ?
                    `                    arguments: {\n${argEntries.join(',\n')}\n                    }` : null,
                `                }`
            ].filter(Boolean);
            blockDescriptors.push(descLines.join('\n'));

            if (blk.declare && blk.declare.trim()) {
                initSnippets.push(blk.declare.trim());
            }

            // Build method implementation
            const bodyRaw = normalizeSpriteJsBody(blk.code);
            const isAsyncMethod = /\bawait\b/.test(bodyRaw) && blk.shape !== 'hat';
            const argAliasLines = codeParams.map(param => {
                const argKey = sanitizeIdentifier(param.name, 'arg').toUpperCase();
                const jsName = sanitizeIdentifier(param.name, 'val');
                let castExpr = `Cast.toString(rawArgs.${argKey})`;
                if (
                    param.type === 'number' ||
                    param.type === 'angle' ||
                    param.type === 'note' ||
                    param.type === 'slider'
                ) {
                    castExpr = `Cast.toNumber(rawArgs.${argKey})`;
                } else if (param.type === 'boolean' || param.type === 'checkbox') {
                    castExpr = `Cast.toBoolean(rawArgs.${argKey})`;
                }
                return [
                    `            const __val_${jsName} = ${castExpr};`,
                    RESERVED_JS_SHORTHAND.has(param.name) ?
                        null :
                        `            const ${param.name} = __val_${jsName};`,
                    `            args['${escapeSingleQuote(param.name)}'] = __val_${jsName};`
                ].filter(Boolean).join('\n');
            });

            const defaultReturn = blk.shape === 'boolean' || blk.shape === 'hat' ?
                'return false;' :
                (blk.shape === 'number' ? 'return 0;' : (blk.shape === 'string' ? "return '';" : ''));
            const userLines = (bodyRaw || defaultReturn)
                .split(/\r?\n/)
                .map(line => `            ${line}`)
                .join('\n');

            methodDefs.push([
                `        ${isAsyncMethod ? 'async ' : ''}${opcode} (rawArgs = {}, util) {`,
                `            const state = this.state;`,
                `            const runtime = this.runtime;`,
                `            const args = Object.assign({}, rawArgs);`,
                ...argAliasLines,
                userLines,
                `        }`
            ].join('\n'));
        });
    });

    const menuEntries = Object.keys(menuDescriptors).map(menuKey =>
        `                    ${menuKey}: ${JSON.stringify(menuDescriptors[menuKey])}`
    );

    const spriteCategoryId = String(extensionId || 'customSpriteExt').replace(/[^a-zA-Z0-9]/g, '') ||
        'customSpriteExt';

    const extensionLines = [
        `function createExtension (runtime, deps) {`,
        `    const d = deps || {};`,
        `    const BlockType = d.BlockType || {`,
        `        COMMAND: 'command',`,
        `        REPORTER: 'reporter',`,
        `        BOOLEAN: 'Boolean',`,
        `        HAT: 'hat'`,
        `    };`,
        `    const ArgumentType = d.ArgumentType || {`,
        `        STRING: 'string',`,
        `        NUMBER: 'number',`,
        `        BOOLEAN: 'Boolean',`,
        `        ANGLE: 'angle',`,
        `        COLOR: 'color',`,
        `        MATRIX: 'matrix',`,
        `        NOTE: 'note'`,
        `    };`,
        `    const Cast = d.Cast || {`,
        `        toString: v => (v === null || typeof v === 'undefined' ? '' : String(v)),`,
        `        toNumber: v => { const n = Number(v); return Number.isFinite(n) ? n : 0; },`,
        `        toBoolean: v => Boolean(v && v !== 'false' && v !== '0')`,
        `    };`,
        `    const formatMessage = d.formatMessage || (m => (m && (m.default || m.id)) || '');`,
        initSnippets.length > 0 ? initSnippets.map(s => `    ${s}`).join('\n') : null,
        ``,
        `    class ${extensionId.charAt(0).toUpperCase() + extensionId.slice(1)}Extension {`,
        `        constructor (rt) {`,
        `            this.runtime = rt || runtime;`,
        `            this.state = {};`,
        `        }`,
        ``,
        `        get EXTENSION_ID () {`,
        `            return '${extensionId}';`,
        `        }`,
        ``,
        `        getInfo () {`,
        `            return [`,
        `                {`,
        `                    id: '${spriteCategoryId}',`,
        `                    name: formatMessage({`,
        `                        id: '${extensionId}.name',`,
        `                        default: '${escapeSingleQuote(name)}'`,
        `                    }),`,
        `                    color1: '${primaryColor}',`,
        `                    color2: '${secondaryColor}',`,
        `                    color3: '${tertiaryColor}',`,
        `                    blocks: [`,
        blockDescriptors.join(',\n'),
        `                    ]${menuEntries.length > 0 ? ',' : ''}`,
        menuEntries.length > 0 ?
            `                    menus: {\n${menuEntries.join(',\n')}\n                    }` :
            null,
        `                }`,
        `            ];`,
        `        }`,
        methodDefs.length > 0 ? `\n${methodDefs.join('\n\n')}` : '',
        `    }`,
        ``,
        `    return new ${extensionId.charAt(0).toUpperCase() + extensionId.slice(1)}Extension(runtime);`,
        `}`,
        ``,
        `if (typeof module !== 'undefined') {`,
        `    module.exports = createExtension;`,
        `}`,
        `exports = createExtension;`,
        ``
    ].filter(line => line !== null);

    const translationsLines = [
        `function getInterfaceTranslations () {`,
        `    return ${JSON.stringify(interfaceTranslations, null, 4)};`,
        `}`,
        ``,
        `function registerBlocksMessages (Blockly) {`,
        `    return Blockly;`,
        `}`,
        ``,
        `if (typeof module !== 'undefined') {`,
        `    module.exports = {getInterfaceTranslations};`,
        `}`,
        `exports = registerBlocksMessages;`,
        ``
    ];

    return {
        target: EXTENSION_TARGETS.SPRITE,
        indexJs: indexLines.join('\n'),
        extensionJs: extensionLines.join('\n'),
        translationsJs: translationsLines.join('\n'),
        blocksJs: '',
        generatorJs: '',
        toolboxJs: ''
    };
};

/**
 * Compile a visual Extension Builder project into OpenBlock extension source files.
 * Dispatches between Sprite JS extensions and Device (Arduino C++ / MicroPython) extensions.
 * @param {object} project - builder project state.
 * @param {object} [options] - extra build flags (e.g. hasLibrary).
 * @returns {object} compiled OpenBlock extension source files.
 */
const compileBuilderProject = (project, options = {}) => {
    const meta = (project && project.meta) || {};
    const targetMode = String(meta.extensionTarget || (project && project.target) || EXTENSION_TARGETS.DEVICE)
        .toLowerCase();
    if (targetMode === EXTENSION_TARGETS.SPRITE) {
        return compileSpriteBuilderProject(project, options);
    }
    const extensionId = sanitizeExtensionId(meta.extensionId, meta.name || 'customExtension');
    const prefix = toMsgPrefix(extensionId);
    const name = String(meta.name || extensionId).trim() || extensionId;
    const version = String(meta.version || '0.0.1').trim() || '0.0.1';
    const author = String(meta.author || 'User').trim();
    const description = String(meta.description || `${name} extension.`).trim();
    const learnMore = String(meta.learnMore || '').trim();
    const helpLink = String(meta.helpLink || '').trim();
    const buyUrl = String(meta.buyUrl || meta.buyLink || '').trim();
    const tutorialId = String(meta.tutorialId || '').trim();
    const bundledTutorial = String(options.bundledTutorial || meta.bundledTutorial || '').trim();
    const tag = EXTENSION_TAGS.includes(meta.tag) ? meta.tag : 'other';
    const supportDevice = Array.isArray(meta.supportDevice) && meta.supportDevice.length > 0 ?
        meta.supportDevice :
        ['arduinoUno'];
    const iconRelPath = meta.iconRelPath || '';
    const hasLibrary = Boolean(options.hasLibrary);

    const categories = Array.isArray(project && project.categories) ? project.categories : [];
    const customTranslations = (project && project.translations) || {};
    const blockHelpMap = collectBlockHelpMap(categories, extensionId);

    const optionalIndexProps = [
        learnMore ? `    learnMore: '${escapeSingleQuote(learnMore)}'` : null,
        helpLink ? `    helpLink: '${escapeSingleQuote(helpLink)}'` : null,
        buyUrl ? `    buyUrl: '${escapeSingleQuote(buyUrl)}'` : null,
        tutorialId ? `    tutorialId: '${escapeSingleQuote(tutorialId)}'` : null,
        bundledTutorial ? `    bundledTutorial: '${escapeSingleQuote(bundledTutorial)}'` : null,
        Object.keys(blockHelpMap).length > 0 ? `    blockHelp: ${JSON.stringify(blockHelpMap)}` : null
    ].filter(Boolean);

    // 1. index.js
    const supportDeviceLiteral = supportDevice.map(dev => `'${escapeSingleQuote(dev)}'`).join(', ');
    const indexLines = [
        `const ${extensionId} = formatMessage => ({`,
        `    name: formatMessage({`,
        `        id: '${extensionId}.name',`,
        `        default: '${escapeSingleQuote(name)}',`,
        `        description: 'Name of ${escapeSingleQuote(name)}'`,
        `    }),`,
        `    extensionId: '${extensionId}',`,
        `    version: '${escapeSingleQuote(version)}',`,
        `    supportDevice: [${supportDeviceLiteral}],`,
        `    author: '${escapeSingleQuote(author)}',`,
        iconRelPath ? `    iconURL: '${escapeSingleQuote(iconRelPath)}',` : null,
        `    description: formatMessage({`,
        `        id: '${extensionId}.description',`,
        `        default: '${escapeSingleQuote(description)}',`,
        `        description: 'Description of ${escapeSingleQuote(name)}'`,
        `    }),`,
        `    featured: true,`,
        `    blocks: 'blocks.js',`,
        `    generator: 'generator.js',`,
        `    toolbox: 'toolbox.js',`,
        `    translations: 'translations.js',`,
        hasLibrary ? `    library: 'lib',` : null,
        `    official: false,`,
        `    tags: ['${tag}']${optionalIndexProps.length > 0 ? ',' : ''}`,
        optionalIndexProps.length > 0 ? optionalIndexProps.join(',\n') : null,
        `});`,
        ``,
        `module.exports = ${extensionId};`,
        ``
    ].filter(line => line !== null);

    const blocksLines = [`function registerBlocks (Blockly) {`];
    const hasPinParams = categories.some(cat =>
        (Array.isArray(cat.blocks) ? cat.blocks : []).some(blk =>
            syncParamsWithContent(blk.content, blk.params || []).some(p => p.type === 'pin')
        )
    );
    if (hasPinParams) {
        blocksLines.push(
            `    const _mkeGetPinOptions = function (types, fallback) {`,
            `        try {`,
            `            if (Blockly && Blockly.Device && typeof Blockly.Device.getPinOptions === 'function') {`,
            `                for (var i = 0; i < types.length; i++) {`,
            `                    try {`,
            `                        var opts = Blockly.Device.getPinOptions(types[i]);`,
            `                        if (Array.isArray(opts) && opts.length > 0) {`,
            `                            return opts;`,
            `                        }`,
            `                    } catch (_err) {}`,
            `                }`,
            `            }`,
            `        } catch (_e) {}`,
            `        return fallback;`,
            `    };`,
            ``
        );
    }
    const usedMatrixShadows = new Map();
    const usedSliderShadows = new Map();
    let hasNoteParams = false;
    const usedFormatHelpers = {matrix: false, color: false, note: false, substack: false};
    const generatorHeaderLines = [`function registerGenerators (Blockly) {`];
    const generatorLines = [];
    const hasJsSections = (modes, blkShape) => Boolean(
        modes && (modes.declare === 'js' || modes.setup === 'js' || modes.loop === 'js' ||
            (blkShape === 'hat' && modes.code === 'js'))
    );
    const needsJsHashHelper = categories.some(cat =>
        (Array.isArray(cat.blocks) ? cat.blocks : []).some(blk =>
            Boolean(blk && (hasJsSections(blk.codeModes, blk.shape) || hasJsSections(blk.pyCodeModes, blk.shape)))
        )
    );
    if (needsJsHashHelper) {
        generatorHeaderLines.push(
            `    const __mkeHash = str => {`,
            `        let h = 2166136261;`,
            `        const s = String(str || '');`,
            `        for (let i = 0; i < s.length; i++) {`,
            `            h ^= s.charCodeAt(i);`,
            `            h = Math.imul(h, 16777619);`,
            `        }`,
            `        return (h >>> 0).toString(36);`,
            `    };`,
            ``
        );
    }
    const toolboxCategoryStrings = [];

    const enMessages = {};
    const extraLocaleMessages = {};
    Object.keys(customTranslations).forEach(loc => {
        extraLocaleMessages[loc] = {};
    });

    const usedOpcodes = new Set();
    const blockCatalogByRef = new Map();
    const blockOpcodeByCatBlk = new Map();

    // Pre-pass: resolve canonical opcodes & synced params for all blocks so Toolbox pre-attached
    // reporters and Toolbox compound presets can reference any block in the same extension.
    categories.forEach((cat, catIdx) => {
        const blocks = Array.isArray(cat.blocks) ? cat.blocks : [];
        blocks.forEach((blk, blkIdx) => {
            const rawBlockId = sanitizeIdentifier(blk.id, `block_${catIdx + 1}_${blkIdx + 1}`);
            let opcode = `${extensionId}_${rawBlockId}`;
            let suffix = 2;
            while (usedOpcodes.has(opcode)) {
                opcode = `${extensionId}_${rawBlockId}_${suffix++}`;
            }
            usedOpcodes.add(opcode);
            const params = blk.shape === 'label' ? [] : syncParamsWithContent(blk.content, blk.params || []);
            const spec = {
                opcode: opcode,
                blk: blk,
                params: params
            };
            blockOpcodeByCatBlk.set(`${catIdx}:${blkIdx}`, spec);
            if (blk.shape !== 'label') {
                if (blk.id && !blockCatalogByRef.has(blk.id)) {
                    blockCatalogByRef.set(blk.id, spec);
                }
                blockCatalogByRef.set(opcode, spec);
            }
        });
    });

    const isReporterShape = shape => shape === 'number' || shape === 'string' || shape === 'boolean';

    const buildBlockXml = (spec, indent = '    ', visited = new Set(), extraInnerXml = []) => {
        const innerIndent = `${indent}    `;
        const childXmls = [];
        spec.params.forEach(p => {
            const canAttach = (p.type === 'number' || p.type === 'string' || p.type === 'boolean') &&
                p.attachedBlockId;
            const attachedSpec = canAttach ? blockCatalogByRef.get(String(p.attachedBlockId)) : null;
            if (attachedSpec && isReporterShape(attachedSpec.blk.shape) && !visited.has(attachedSpec.opcode)) {
                const nextVisited = new Set(visited);
                nextVisited.add(attachedSpec.opcode);
                const nestedXml = buildBlockXml(attachedSpec, `${innerIndent}    `, nextVisited);
                childXmls.push([
                    `${innerIndent}<value name="${escapeXmlAttr(p.name)}">`,
                    nestedXml,
                    `${innerIndent}</value>`
                ].join('\n'));
                return;
            }
            if (p.type === 'string') {
                childXmls.push([
                    `${innerIndent}<value name="${escapeXmlAttr(p.name)}">`,
                    `${innerIndent}    <shadow type="text">`,
                    `${innerIndent}        <field name="TEXT">${escapeXmlAttr(p.defaultValue || '')}</field>`,
                    `${innerIndent}    </shadow>`,
                    `${innerIndent}</value>`
                ].join('\n'));
            } else if (p.type === 'number') {
                childXmls.push([
                    `${innerIndent}<value name="${escapeXmlAttr(p.name)}">`,
                    `${innerIndent}    <shadow type="math_number">`,
                    `${innerIndent}        <field name="NUM">${escapeXmlAttr(p.defaultValue || '0')}</field>`,
                    `${innerIndent}    </shadow>`,
                    `${innerIndent}</value>`
                ].join('\n'));
            } else if (p.type === 'checkbox') {
                const checkedStr = normalizeCheckboxValue(p.defaultValue, true) ? 'TRUE' : 'FALSE';
                childXmls.push(
                    `${innerIndent}<field name="${escapeXmlAttr(p.name)}">${checkedStr}</field>`
                );
            } else if (p.type === 'color') {
                const hex = normalizeHexColor(p.defaultValue, '#ff0000').toLowerCase();
                childXmls.push([
                    `${innerIndent}<value name="${escapeXmlAttr(p.name)}">`,
                    `${innerIndent}    <shadow type="colour_picker">`,
                    `${innerIndent}        <field name="COLOUR">${escapeXmlAttr(hex)}</field>`,
                    `${innerIndent}    </shadow>`,
                    `${innerIndent}</value>`
                ].join('\n'));
            } else if (p.type === 'matrix') {
                const matW = normalizeMatrixDimension(p.matrixWidth, 5);
                const matH = normalizeMatrixDimension(p.matrixHeight, 5);
                const bits = normalizeMatrixBits(p.defaultValue, matW, matH);
                const shadowType = `${extensionId}_matrix_${matW}x${matH}`;
                childXmls.push([
                    `${innerIndent}<value name="${escapeXmlAttr(p.name)}">`,
                    `${innerIndent}    <shadow type="${escapeXmlAttr(shadowType)}">`,
                    `${innerIndent}        <field name="MATRIX">${escapeXmlAttr(bits)}</field>`,
                    `${innerIndent}    </shadow>`,
                    `${innerIndent}</value>`
                ].join('\n'));
            } else if (p.type === 'angle') {
                const ang = String(normalizeAngleValue(p.defaultValue, 90));
                childXmls.push([
                    `${innerIndent}<value name="${escapeXmlAttr(p.name)}">`,
                    `${innerIndent}    <shadow type="math_angle">`,
                    `${innerIndent}        <field name="NUM">${escapeXmlAttr(ang)}</field>`,
                    `${innerIndent}    </shadow>`,
                    `${innerIndent}</value>`
                ].join('\n'));
            } else if (p.type === 'note') {
                const midi = String(normalizeMidiNote(p.defaultValue, 60));
                childXmls.push([
                    `${innerIndent}<value name="${escapeXmlAttr(p.name)}">`,
                    `${innerIndent}    <shadow type="note">`,
                    `${innerIndent}        <field name="NOTE">${escapeXmlAttr(midi)}</field>`,
                    `${innerIndent}    </shadow>`,
                    `${innerIndent}</value>`
                ].join('\n'));
            } else if (p.type === 'slider') {
                const sliderCfg = normalizeSliderConfig(p);
                const shadowType = `${extensionId}_slider_${sliderShadowKey(
                    sliderCfg.min,
                    sliderCfg.max,
                    sliderCfg.step
                )}`;
                childXmls.push([
                    `${innerIndent}<value name="${escapeXmlAttr(p.name)}">`,
                    `${innerIndent}    <shadow type="${escapeXmlAttr(shadowType)}">`,
                    `${innerIndent}        <field name="NUM">${escapeXmlAttr(sliderCfg.defaultValue)}</field>`,
                    `${innerIndent}    </shadow>`,
                    `${innerIndent}</value>`
                ].join('\n'));
            } else if (p.type === 'iconmenu' && p.defaultValue && String(p.defaultValue).trim()) {
                childXmls.push(
                    `${innerIndent}<field name="${escapeXmlAttr(p.name)}">${escapeXmlAttr(p.defaultValue)}</field>`
                );
            } else if (p.type === 'pin' && p.defaultValue && String(p.defaultValue).trim()) {
                childXmls.push(
                    `${innerIndent}<field name="${escapeXmlAttr(p.name)}">${escapeXmlAttr(p.defaultValue)}</field>`
                );
            }
        });

        extraInnerXml.forEach(line => {
            if (line) {
                childXmls.push(line);
            }
        });

        if (childXmls.length > 0) {
            return [
                `${indent}<block type="${spec.opcode}" id="${spec.opcode}">`,
                ...childXmls,
                `${indent}</block>`
            ].join('\n');
        }
        return `${indent}<block type="${spec.opcode}" id="${spec.opcode}"/>`;
    };

    const wrapInControlIfXml = (condSpec, substackInnerXml = '', indent = '    ', nextXml = '') => {
        const visited = new Set([condSpec.opcode]);
        const condXml = buildBlockXml(condSpec, `${indent}        `, visited);
        const lines = [
            `${indent}<block type="control_if" id="control_if">`,
            `${indent}    <value name="CONDITION">`,
            condXml,
            `${indent}    </value>`,
            `${indent}    <statement name="SUBSTACK">`
        ];
        if (substackInnerXml) {
            lines.push(substackInnerXml);
        }
        lines.push(`${indent}    </statement>`);
        if (nextXml) {
            lines.push(`${indent}    <next>`, nextXml, `${indent}    </next>`);
        }
        lines.push(`${indent}</block>`);
        return lines.join('\n');
    };

    const buildCompoundPresetXml = (preset, baseIndent = '    ') => {
        const rawIds = Array.isArray(preset && preset.blocks) ? preset.blocks : [];
        const specs = rawIds
            .map(id => blockCatalogByRef.get(String(id || '')))
            .filter(Boolean);
        if (specs.length === 0) {
            return '';
        }
        const mode = (preset && preset.mode) === 'chain' ? 'chain' : 'nested_if';
        if (mode === 'chain') {
            const buildChainAt = (idx, indent) => {
                const spec = specs[idx];
                const hasNext = idx + 1 < specs.length;
                const nextXml = hasNext ? buildChainAt(idx + 1, `${indent}        `) : '';
                if (spec.blk.shape === 'boolean') {
                    return wrapInControlIfXml(spec, '', indent, nextXml);
                }
                const extra = nextXml ?
                    [`${indent}    <next>\n${nextXml}\n${indent}    </next>`] :
                    [];
                return buildBlockXml(spec, indent, new Set([spec.opcode]), extra);
            };
            return buildChainAt(0, baseIndent);
        }
        // mode === 'nested_if': nest each step inside the previous step's SUBSTACK
        const buildNestedAt = (idx, indent) => {
            const spec = specs[idx];
            const hasInner = idx + 1 < specs.length;
            if (spec.blk.shape === 'boolean') {
                const innerXml = hasInner ? buildNestedAt(idx + 1, `${indent}        `) : '';
                return wrapInControlIfXml(spec, innerXml, indent);
            }
            if (spec.blk.shape === 'c_block') {
                const innerXml = hasInner ? buildNestedAt(idx + 1, `${indent}        `) : '';
                const stmtXml = innerXml ?
                    `${indent}    <statement name="SUBSTACK">\n${innerXml}\n${indent}    </statement>` :
                    `${indent}    <statement name="SUBSTACK">\n${indent}    </statement>`;
                return buildBlockXml(spec, indent, new Set([spec.opcode]), [stmtXml]);
            }
            const nextXml = hasInner ? buildNestedAt(idx + 1, `${indent}        `) : '';
            const extra = nextXml ?
                [`${indent}    <next>\n${nextXml}\n${indent}    </next>`] :
                [];
            return buildBlockXml(spec, indent, new Set([spec.opcode]), extra);
        };
        return buildNestedAt(0, baseIndent);
    };

    categories.forEach((cat, catIdx) => {
        const catKey = sanitizeIdentifier(cat.id || cat.name, `cat${catIdx + 1}`);
        const catMsgKey = `${prefix}_CAT_${catKey.toUpperCase()}`;
        const catColor = normalizeHexColor(cat.color, CATEGORY_COLORS[catIdx % CATEGORY_COLORS.length]);
        const catSecondary = darkenHexColor(catColor);

        enMessages[catMsgKey] = cat.name || `Category ${catIdx + 1}`;
        Object.keys(customTranslations).forEach(loc => {
            const locCatName = customTranslations[loc] &&
                customTranslations[loc].categories &&
                customTranslations[loc].categories[cat.id];
            extraLocaleMessages[loc][catMsgKey] = (locCatName && locCatName.trim()) ?
                locCatName :
                enMessages[catMsgKey];
        });

        const toolboxBlockXmls = [];
        const blocks = Array.isArray(cat.blocks) ? cat.blocks : [];

        blocks.forEach((blk, blkIdx) => {
            const blkSpec = blockOpcodeByCatBlk.get(`${catIdx}:${blkIdx}`);
            const opcode = blkSpec.opcode;

            const blkMsgKey = `${prefix}_${opcode.slice(extensionId.length + 1).toUpperCase()}`;

            if (blk.shape === 'label') {
                const labelText = blk.content || 'Section';
                enMessages[blkMsgKey] = labelText;
                toolboxBlockXmls.push(`    <label text="${escapeXmlAttr(labelText)}"/>`);
                return;
            }

            const params = blkSpec.params;
            const message0 = contentToBlocklyMessage(blk.content || opcode, params);
            enMessages[blkMsgKey] = message0;

            Object.keys(customTranslations).forEach(loc => {
                const locBlk = customTranslations[loc] &&
                    customTranslations[loc].blocks &&
                    customTranslations[loc].blocks[blk.id];
                const translatedContent = resolveSafeDeviceBlockMessage(
                    locBlk && locBlk.content,
                    params,
                    message0
                );
                extraLocaleMessages[loc][blkMsgKey] = translatedContent;
            });

            // Build args0 for Blockly.Blocks[opcode]
            const argsLines = params.map(param => {
                if (param.type === 'dropdown') {
                    const dropdownOptions = Array.isArray(param.options) && param.options.length > 0 ?
                        param.options :
                        [{label: 'option', value: '0'}];
                    const optionEntries = dropdownOptions.map((opt, optIdx) => {
                        const optKey = `${blkMsgKey}_OPT_${sanitizeIdentifier(param.name).toUpperCase()}_${optIdx}`;
                        enMessages[optKey] = opt.label || opt.value || `Option ${optIdx + 1}`;
                        Object.keys(customTranslations).forEach(loc => {
                            const locBlk = customTranslations[loc] &&
                                customTranslations[loc].blocks &&
                                customTranslations[loc].blocks[blk.id];
                            const locOpt = locBlk && locBlk.options && locBlk.options[optKey];
                            extraLocaleMessages[loc][optKey] = (locOpt && locOpt.trim()) ?
                                locOpt :
                                enMessages[optKey];
                        });
                        return `[Blockly.Msg.${optKey}, '${escapeSingleQuote(opt.value)}']`;
                    });
                    return [
                        `                {`,
                        `                    type: 'field_dropdown',`,
                        `                    name: '${escapeSingleQuote(param.name)}',`,
                        `                    options: [`,
                        `                        ${optionEntries.join(',\n                        ')}`,
                        `                    ]`,
                        `                }`
                    ].join('\n');
                }
                if (param.type === 'iconmenu') {
                    const menuOptions = Array.isArray(param.options) && param.options.length > 0 ?
                        param.options :
                        [{label: 'Option 1', value: '1', imageDataUri: ''}];
                    const iconSize = Math.max(16, Math.min(48, Number(param.size) || 24));
                    const optionEntries = menuOptions.map((opt, optIdx) => {
                        const optKey = `${blkMsgKey}_OPT_${sanitizeIdentifier(param.name).toUpperCase()}_${optIdx}`;
                        enMessages[optKey] = opt.label || opt.value || `Option ${optIdx + 1}`;
                        Object.keys(customTranslations).forEach(loc => {
                            const locBlk = customTranslations[loc] &&
                                customTranslations[loc].blocks &&
                                customTranslations[loc].blocks[blk.id];
                            const locOpt = locBlk && locBlk.options && locBlk.options[optKey];
                            extraLocaleMessages[loc][optKey] = (locOpt && locOpt.trim()) ?
                                locOpt :
                                enMessages[optKey];
                        });
                        const uri = String(opt.imageDataUri || '').trim();
                        if (uri) {
                            return `[{src: '${escapeSingleQuote(uri)}', width: ${iconSize}, ` +
                                `height: ${iconSize}, alt: Blockly.Msg.${optKey}}, ` +
                                `'${escapeSingleQuote(opt.value)}']`;
                        }
                        return `[Blockly.Msg.${optKey}, '${escapeSingleQuote(opt.value)}']`;
                    });
                    return [
                        `                {`,
                        `                    type: 'field_dropdown',`,
                        `                    name: '${escapeSingleQuote(param.name)}',`,
                        `                    options: [`,
                        `                        ${optionEntries.join(',\n                        ')}`,
                        `                    ]`,
                        `                }`
                    ].join('\n');
                }
                if (param.type === 'note') {
                    hasNoteParams = true;
                    return [
                        `                {`,
                        `                    type: 'input_value',`,
                        `                    name: '${escapeSingleQuote(param.name)}'`,
                        `                }`
                    ].join('\n');
                }
                if (param.type === 'slider') {
                    const sliderCfg = normalizeSliderConfig(param);
                    const shadowType = `${extensionId}_slider_${sliderShadowKey(
                        sliderCfg.min,
                        sliderCfg.max,
                        sliderCfg.step
                    )}`;
                    if (!usedSliderShadows.has(shadowType)) {
                        usedSliderShadows.set(shadowType, {
                            shadowType: shadowType,
                            min: sliderCfg.min,
                            max: sliderCfg.max,
                            step: sliderCfg.step,
                            defaultValue: sliderCfg.defaultValue
                        });
                    }
                    return [
                        `                {`,
                        `                    type: 'input_value',`,
                        `                    name: '${escapeSingleQuote(param.name)}'`,
                        `                }`
                    ].join('\n');
                }
                if (param.type === 'pin') {
                    const pinMeta = resolvePinKindMeta(param.pinKind);
                    const opcodesJson = JSON.stringify(pinMeta.opcodes);
                    const fallbackJson = JSON.stringify(pinMeta.fallback);
                    return [
                        `                {`,
                        `                    type: 'field_dropdown',`,
                        `                    name: '${escapeSingleQuote(param.name)}',`,
                        `                    options: function () {`,
                        `                        return _mkeGetPinOptions(${opcodesJson}, ${fallbackJson});`,
                        `                    }`,
                        `                }`
                    ].join('\n');
                }
                if (param.type === 'matrix') {
                    const matW = normalizeMatrixDimension(param.matrixWidth, 5);
                    const matH = normalizeMatrixDimension(param.matrixHeight, 5);
                    const shadowType = `${extensionId}_matrix_${matW}x${matH}`;
                    if (!usedMatrixShadows.has(shadowType)) {
                        usedMatrixShadows.set(shadowType, {
                            shadowType: shadowType,
                            width: matW,
                            height: matH,
                            zeros: '0'.repeat(matW * matH)
                        });
                    }
                    return [
                        `                {`,
                        `                    type: 'input_value',`,
                        `                    name: '${escapeSingleQuote(param.name)}'`,
                        `                }`
                    ].join('\n');
                }
                if (param.type === 'image') {
                    const imgSrc = escapeSingleQuote(param.imageDataUri || '');
                    const imgSize = Math.max(12, Math.min(48, Number(param.size) || 20));
                    return [
                        `                {`,
                        `                    type: 'field_image',`,
                        `                    name: '${escapeSingleQuote(param.name)}',`,
                        `                    src: '${imgSrc}',`,
                        `                    width: ${imgSize},`,
                        `                    height: ${imgSize},`,
                        `                    alt: '*'`,
                        `                }`
                    ].join('\n');
                }
                if (param.type === 'boolean') {
                    return [
                        `                {`,
                        `                    type: 'input_value',`,
                        `                    name: '${escapeSingleQuote(param.name)}',`,
                        `                    check: 'Boolean'`,
                        `                }`
                    ].join('\n');
                }
                if (param.type === 'checkbox') {
                    const isChecked = normalizeCheckboxValue(param.defaultValue, true);
                    return [
                        `                {`,
                        `                    type: 'field_checkbox',`,
                        `                    name: '${escapeSingleQuote(param.name)}',`,
                        `                    checked: ${isChecked ? 'true' : 'false'}`,
                        `                }`
                    ].join('\n');
                }
                return [
                    `                {`,
                    `                    type: 'input_value',`,
                    `                    name: '${escapeSingleQuote(param.name)}'`,
                    `                }`
                ].join('\n');
            });

            const isCBlock = blk.shape === 'c_block';
            let shapeExtension = 'shape_statement';
            if (blk.shape === 'hat') {
                shapeExtension = 'shape_hat';
            } else if (blk.shape === 'number') {
                shapeExtension = 'output_number';
            } else if (blk.shape === 'string') {
                shapeExtension = 'output_string';
            } else if (blk.shape === 'boolean') {
                shapeExtension = 'output_boolean';
            }

            blocksLines.push(
                `    Blockly.Blocks['${opcode}'] = {`,
                `        init: function () {`,
                `            this.jsonInit({`,
                `                message0: Blockly.Msg.${blkMsgKey},`,
                isCBlock ? `                message1: '%1',` : null,
                params.length > 0 ? `                args0: [\n${argsLines.join(',\n')}\n                ],` : null,
                isCBlock ? [
                    `                args1: [`,
                    `                    {`,
                    `                        type: 'input_statement',`,
                    `                        name: 'SUBSTACK'`,
                    `                    }`,
                    `                ],`
                ].join('\n') : null,
                `                colour: '${catColor}',`,
                `                secondaryColour: '${catSecondary}',`,
                `                extensions: ['${shapeExtension}']`,
                `            });`,
                `        }`,
                `    };`,
                ``
            );

            // Build Blockly.Arduino[opcode] and/or Blockly.Python[opcode]
            const paramVarMap = new Map();
            const paramMetaMap = new Map();
            const codeParams = params.filter(p => p.type !== 'image');
            codeParams.forEach(p => {
                paramVarMap.set(p.name, `arg_${sanitizeIdentifier(p.name, 'val')}`);
                paramMetaMap.set(p.name, p);
            });
            if (isCBlock) {
                paramVarMap.set('DO', '__substackRaw');
                paramVarMap.set('SUBSTACK', '__substackRaw');
                paramMetaMap.set('DO', {name: 'DO', type: '__substack__'});
                paramMetaMap.set('SUBSTACK', {name: 'SUBSTACK', type: '__substack__'});
            }

            const isReporter = blk.shape === 'number' || blk.shape === 'string' || blk.shape === 'boolean';
            const isHat = blk.shape === 'hat';
            const jsParamNames = codeParams.map(p => p.name);
            if (isCBlock) {
                jsParamNames.push('DO', 'SUBSTACK');
            }
            const argsEntries = codeParams.map(p =>
                `'${escapeSingleQuote(p.name)}': ${paramVarMap.get(p.name)}`
            );
            if (isHat) {
                argsEntries.push(`'callback': fnName`);
            }
            if (isCBlock) {
                argsEntries.push(`'DO': __substackBranch`, `'SUBSTACK': __substackBranch`);
            }

            const buildDynamicKeySuffix = templateStr => {
                const used = Array.from(paramVarMap.keys()).filter(pName =>
                    new RegExp(`\\{${pName}(?::[a-zA-Z0-9_]+)?\\}`).test(templateStr || '')
                );
                if (used.length === 0) {
                    return `''`;
                }
                return `\`_${used.map(pName => `\${${paramVarMap.get(pName)}}`).join('_')}\``;
            };

            const emitForGeneratorTarget = (targetNs, isPythonTarget, langSpec = {}) => {
                const pad = isPythonTarget ? '            ' : '        ';
                const codeModes = (langSpec.codeModes && typeof langSpec.codeModes === 'object') ?
                    langSpec.codeModes :
                    {};
                const declareTrimmed = langSpec.declare ? String(langSpec.declare).trim() : '';
                const setupTrimmed = langSpec.setup ? String(langSpec.setup).trim() : '';
                const loopTrimmed = langSpec.loop ? String(langSpec.loop).trim() : '';
                const codeRaw = langSpec.code ? String(langSpec.code).trim() : '';
                const includesList = Array.isArray(langSpec.includes) ? langSpec.includes : [];

                const usesAnyJs = Boolean(
                    (declareTrimmed && codeModes.declare === 'js') ||
                    (setupTrimmed && codeModes.setup === 'js') ||
                    (loopTrimmed && codeModes.loop === 'js') ||
                    (codeRaw && codeModes.code === 'js')
                );
                const argsLine = usesAnyJs ?
                    `${pad}const args = {${argsEntries.join(', ')}};` :
                    null;

                const paramExtractLines = codeParams.map(param => {
                    const varName = paramVarMap.get(param.name);
                    if (param.type === 'dropdown' || param.type === 'pin' || param.type === 'iconmenu') {
                        return `${pad}const ${varName} = this.getFieldValue('${escapeSingleQuote(param.name)}');`;
                    }
                    if (param.type === 'checkbox') {
                        const boolTrue = isPythonTarget ? 'True' : 'true';
                        const boolFalse = isPythonTarget ? 'False' : 'false';
                        return `${pad}const ${varName} = (block.getFieldValue('${escapeSingleQuote(param.name)}') ` +
                            `=== 'TRUE') ? '${boolTrue}' : '${boolFalse}';`;
                    }
                    if (param.type === 'color') {
                        const colorDef = escapeSingleQuote(normalizeHexColor(param.defaultValue, '#ff0000'));
                        return `${pad}const ${varName} = ${targetNs}.valueToCode(` +
                            `block, '${escapeSingleQuote(param.name)}', ${targetNs}.ORDER_ATOMIC) || '${colorDef}';`;
                    }
                    if (param.type === 'matrix') {
                        const matW = normalizeMatrixDimension(param.matrixWidth, 5);
                        const matH = normalizeMatrixDimension(param.matrixHeight, 5);
                        const matDef = escapeSingleQuote(normalizeMatrixBits(param.defaultValue, matW, matH));
                        return `${pad}const ${varName} = ${targetNs}.valueToCode(` +
                            `block, '${escapeSingleQuote(param.name)}', ${targetNs}.ORDER_ATOMIC) || '${matDef}';`;
                    }
                    if (param.type === 'angle') {
                        const angDef = escapeSingleQuote(String(normalizeAngleValue(param.defaultValue, 90)));
                        return `${pad}const ${varName} = ${targetNs}.valueToCode(` +
                            `block, '${escapeSingleQuote(param.name)}', ${targetNs}.ORDER_ATOMIC) || '${angDef}';`;
                    }
                    if (param.type === 'note') {
                        const noteDef = escapeSingleQuote(String(normalizeMidiNote(param.defaultValue, 60)));
                        return `${pad}const ${varName} = ${targetNs}.valueToCode(` +
                            `block, '${escapeSingleQuote(param.name)}', ${targetNs}.ORDER_ATOMIC) || '${noteDef}';`;
                    }
                    if (param.type === 'slider') {
                        const sliderDef = escapeSingleQuote(normalizeSliderConfig(param).defaultValue);
                        return `${pad}const ${varName} = ${targetNs}.valueToCode(` +
                            `block, '${escapeSingleQuote(param.name)}', ${targetNs}.ORDER_ATOMIC) || '${sliderDef}';`;
                    }
                    if (param.type === 'string') {
                        const def = escapeSingleQuote(param.defaultValue || '');
                        return `${pad}const ${varName} = ${targetNs}.valueToCode(` +
                            `block, '${escapeSingleQuote(param.name)}', ${targetNs}.ORDER_ATOMIC) || '"${def}"';`;
                    }
                    if (param.type === 'boolean') {
                        const boolTrue = isPythonTarget ? 'True' : 'true';
                        const boolFalse = isPythonTarget ? 'False' : 'false';
                        const def = param.defaultValue === 'false' ? boolFalse : boolTrue;
                        return `${pad}const ${varName} = ${targetNs}.valueToCode(` +
                            `block, '${escapeSingleQuote(param.name)}', ${targetNs}.ORDER_ATOMIC) || '${def}';`;
                    }
                    const numDef = escapeSingleQuote(param.defaultValue || '0');
                    return `${pad}const ${varName} = ${targetNs}.valueToCode(` +
                        `block, '${escapeSingleQuote(param.name)}', ${targetNs}.ORDER_ATOMIC) || '${numDef}';`;
                });

                const incMapProp = isPythonTarget ? 'imports_' : 'includes_';
                const includeLines = includesList
                    .map(inc => formatIncludeDirective(inc, isPythonTarget))
                    .filter(Boolean)
                    .map(inc => {
                        const incHash = shortHash(inc);
                        return `${pad}${targetNs}.${incMapProp}['${extensionId}_inc_${incHash}'] = ` +
                            `'${escapeSingleQuote(inc)}';`;
                    });

                const buildSectionEmitLines = (trimmed, mode, targetMapProp, keyPrefix, extraVarMap = paramVarMap) => {
                    if (!trimmed) {
                        return [];
                    }
                    if (mode === 'js') {
                        const jsExpr = compileJsFieldExpr(
                            trimmed,
                            isHat ? jsParamNames.concat(['callback']) : jsParamNames
                        );
                        const valueAssign = (isPythonTarget && targetMapProp === 'loops_') ?
                            `String(__js_${keyPrefix}).trim().replace(/\\r?\\n/g, '\\n' + ${targetNs}.INDENT)` :
                            `__txt_${keyPrefix}`;
                        return [
                            `${pad}const __js_${keyPrefix} = ${jsExpr};`,
                            `${pad}if (__js_${keyPrefix} && String(__js_${keyPrefix}).trim()) {`,
                            `${pad}    const __txt_${keyPrefix} = String(__js_${keyPrefix}).trim();`,
                            `${pad}    ${targetNs}.${targetMapProp}['${extensionId}_${keyPrefix}_' + ` +
                            `__mkeHash(__txt_${keyPrefix})] = ${valueAssign};`,
                            `${pad}}`
                        ];
                    }
                    const compiledTemplateExpr = compileCppTemplateToJsExpr(
                        trimmed,
                        extraVarMap,
                        paramMetaMap,
                        usedFormatHelpers,
                        isPythonTarget
                    );
                    const finalExpr = (isPythonTarget && targetMapProp === 'loops_') ?
                        `String(${compiledTemplateExpr}).replace(/\\r?\\n/g, '\\n' + ${targetNs}.INDENT)` :
                        compiledTemplateExpr;
                    return [
                        `${pad}${targetNs}.${targetMapProp}['${extensionId}_${keyPrefix}_${shortHash(trimmed)}' + ` +
                        `${buildDynamicKeySuffix(trimmed)}] = ${finalExpr};`
                    ];
                };

                const declProp = isPythonTarget ? 'customFunctions_' : 'definitions_';
                const declareLines = buildSectionEmitLines(declareTrimmed, codeModes.declare, declProp, 'def');

                let bodyLines;
                if (isHat) {
                    const fnExpr = `const fnName = '${opcode}_evt_' + ` +
                        `Object.keys(${targetNs}.customFunctions_ || {}).length;`;
                    const branchLines = isPythonTarget ? [
                        `${pad}const nextBlock = block.nextConnection && block.nextConnection.targetBlock();`,
                        `${pad}const rawBranch = nextBlock ? ${targetNs}.blockToCode(nextBlock) : '';`,
                        `${pad}const branch = rawBranch ? ${targetNs}.prefixLines(rawBranch, ${targetNs}.INDENT) : ` +
                            `(${targetNs}.INDENT + 'pass\\n');`,
                        `${pad}${fnExpr}`,
                        `${pad}${targetNs}.customFunctions_[fnName] = \`def \${fnName}():\\n\${branch}\\n\`;`
                    ] : [
                        `${pad}const nextBlock = block.nextConnection && block.nextConnection.targetBlock();`,
                        `${pad}const rawBranch = nextBlock ? ${targetNs}.blockToCode(nextBlock) : '';`,
                        `${pad}const branch = ${targetNs}.prefixLines(rawBranch, ${targetNs}.INDENT);`,
                        `${pad}${fnExpr}`,
                        `${pad}${targetNs}.customFunctions_[fnName] = \`void \${fnName}() {\\n\${branch}}\\n\`;`
                    ];

                    const hatVarMap = new Map(paramVarMap);
                    hatVarMap.set('callback', 'fnName');
                    const hatSetupLines = buildSectionEmitLines(
                        setupTrimmed, codeModes.setup, 'setups_', 'setup', hatVarMap
                    );
                    const hatLoopLines = buildSectionEmitLines(
                        loopTrimmed, codeModes.loop, 'loops_', 'loop', hatVarMap
                    );

                    let hatPollLines = [];
                    if (codeRaw) {
                        if (codeModes.code === 'js') {
                            const jsExpr = compileJsFieldExpr(codeRaw, jsParamNames.concat(['callback']));
                            hatPollLines = [
                                `${pad}const __js_evt = ${jsExpr};`,
                                `${pad}if (__js_evt && String(__js_evt).trim()) {`,
                                `${pad}    const __evtTxt = String(__js_evt).trim();`,
                                isPythonTarget ?
                                    `${pad}    ${targetNs}.loops_['${extensionId}_evt_' + fnName] = ` +
                                    `(/^if\\b|:/.test(__evtTxt) ? __evtTxt : ` +
                                    `\`if \${__evtTxt}:\\n\${fnName}()\`)` +
                                    `.replace(/\\r?\\n/g, '\\n' + ${targetNs}.INDENT);` :
                                    `${pad}    ${targetNs}.loops_['${extensionId}_evt_' + fnName] = ` +
                                    `/[;{}]/.test(__evtTxt) ? __evtTxt : \`if (\${__evtTxt}) { \${fnName}(); }\`;`,
                                `${pad}}`
                            ];
                        } else {
                            const codeWithoutTokens = codeRaw.replace(
                                /\{[a-zA-Z_][a-zA-Z0-9_]*(?::[a-zA-Z0-9_]+)?\}/g,
                                ''
                            );
                            const hasStatements = isPythonTarget ?
                                /^(?:if\b|while\b|for\b|def\b)/.test(codeWithoutTokens.trim()) ||
                                    codeWithoutTokens.includes(':') :
                                /[;{}]/.test(codeWithoutTokens);
                            const hasCallbackToken = /\{callback\}/i.test(codeRaw);
                            const dynamicKey = buildDynamicKeySuffix(codeRaw || loopTrimmed);
                            const loopKeyExpr = `'${extensionId}_evt_' + fnName + ${dynamicKey}`;
                            if (hasCallbackToken || hasStatements) {
                                const compiledExpr = compileCppTemplateToJsExpr(
                                    codeRaw,
                                    hatVarMap,
                                    paramMetaMap,
                                    usedFormatHelpers,
                                    isPythonTarget
                                );
                                hatPollLines = [
                                    `${pad}${targetNs}.loops_[${loopKeyExpr}] = ${isPythonTarget ?
                                        `String(${compiledExpr}).replace(/\\r?\\n/g, '\\n' + ${targetNs}.INDENT)` :
                                        compiledExpr};`
                                ];
                            } else {
                                const wrappedExpr = isPythonTarget ?
                                    compileCppTemplateToJsExpr(
                                        `if ${codeRaw}:\n{callback}()`,
                                        hatVarMap,
                                        paramMetaMap,
                                        usedFormatHelpers,
                                        true
                                    ) :
                                    compileCppTemplateToJsExpr(
                                        `if (${codeRaw}) { {callback}(); }`,
                                        hatVarMap,
                                        paramMetaMap,
                                        usedFormatHelpers,
                                        false
                                    );
                                hatPollLines = [
                                    `${pad}${targetNs}.loops_[${loopKeyExpr}] = ${isPythonTarget ?
                                        `String(${wrappedExpr}).replace(/\\r?\\n/g, '\\n' + ${targetNs}.INDENT)` :
                                        wrappedExpr};`
                                ];
                            }
                        }
                    } else if (!loopTrimmed) {
                        const callTail = isPythonTarget ? '()' : '();';
                        hatPollLines = [
                            `${pad}${targetNs}.loops_['${extensionId}_evt_' + fnName] = \`\${fnName}${callTail}\`;`
                        ];
                    }

                    bodyLines = [
                        ...paramExtractLines,
                        ...includeLines,
                        ...branchLines,
                        argsLine,
                        ...declareLines,
                        ...hatSetupLines,
                        ...hatLoopLines,
                        ...hatPollLines,
                        `${pad}return null;`
                    ].filter(Boolean);
                } else {
                    const setupLines = buildSectionEmitLines(setupTrimmed, codeModes.setup, 'setups_', 'setup');
                    const loopLines = buildSectionEmitLines(loopTrimmed, codeModes.loop, 'loops_', 'loop');

                    let returnLines;
                    if (codeRaw && codeModes.code === 'js') {
                        const jsExpr = compileJsFieldExpr(codeRaw, jsParamNames);
                        if (isReporter) {
                            returnLines = [
                                `${pad}const __js_code = ${jsExpr};`,
                                `${pad}if (Array.isArray(__js_code)) {`,
                                `${pad}    return __js_code;`,
                                `${pad}}`,
                                `${pad}const __repStr = (__js_code === null || typeof __js_code === 'undefined') ? ` +
                                `'0' : String(__js_code);`,
                                `${pad}return [__repStr, ${targetNs}.ORDER_ATOMIC];`
                            ];
                        } else {
                            returnLines = [
                                `${pad}const __js_code = ${jsExpr};`,
                                `${pad}if (__js_code === null || typeof __js_code === 'undefined' || ` +
                                `__js_code === '') {`,
                                `${pad}    return '';`,
                                `${pad}}`,
                                `${pad}const __stmtStr = String(__js_code);`,
                                `${pad}return __stmtStr.endsWith('\\n') ? __stmtStr : \`\${__stmtStr}\\n\`;`
                            ];
                        }
                    } else if (isReporter) {
                        const expr = codeRaw ?
                            compileCppTemplateToJsExpr(
                                codeRaw,
                                paramVarMap,
                                paramMetaMap,
                                usedFormatHelpers,
                                isPythonTarget
                            ) :
                            `'0'`;
                        returnLines = [`${pad}return [${expr}, ${targetNs}.ORDER_ATOMIC];`];
                    } else {
                        returnLines = [
                            codeRaw ?
                                `${pad}return ${compileCppTemplateToJsExpr(
                                    `${codeRaw}\n`,
                                    paramVarMap,
                                    paramMetaMap,
                                    usedFormatHelpers,
                                    isPythonTarget
                                )};` :
                                `${pad}return '';`
                        ];
                    }

                    const substackLines = isCBlock ? [
                        `${pad}const __substackRaw = ${targetNs}.statementToCode(block, 'SUBSTACK') || '';`,
                        usesAnyJs ? (
                            isPythonTarget ?
                                `${pad}const __substackBranch = __substackRaw || (${targetNs}.INDENT + 'pass\\n');` :
                                `${pad}const __substackBranch = __substackRaw;`
                        ) : null
                    ].filter(Boolean) : [];

                    bodyLines = [
                        ...paramExtractLines,
                        ...substackLines,
                        ...includeLines,
                        argsLine,
                        ...declareLines,
                        ...setupLines,
                        ...loopLines,
                        ...returnLines
                    ].filter(Boolean);
                }

                if (isPythonTarget) {
                    generatorLines.push(
                        `    if (Blockly.Python) {`,
                        `        Blockly.Python['${opcode}'] = function (block) {`,
                        ...bodyLines,
                        `        };`,
                        `    }`,
                        ``
                    );
                } else {
                    generatorLines.push(
                        `    Blockly.Arduino['${opcode}'] = function (block) {`,
                        ...bodyLines,
                        `    };`,
                        ``
                    );
                }
            };

            const primarySpec = {
                includes: blk.includes,
                declare: blk.declare,
                setup: blk.setup,
                loop: blk.loop,
                code: blk.code,
                codeModes: blk.codeModes
            };
            const pyDualSpec = {
                includes: blk.pyIncludes,
                declare: blk.pyDeclare,
                setup: blk.pySetup,
                loop: blk.pyLoop,
                code: blk.pyCode,
                codeModes: blk.pyCodeModes
            };

            const langMode = resolveDeviceLanguageMode(meta, categories);
            if (langMode === 'python') {
                emitForGeneratorTarget('Blockly.Python', true, primarySpec);
            } else if (langMode === 'dual') {
                emitForGeneratorTarget('Blockly.Arduino', false, primarySpec);
                emitForGeneratorTarget('Blockly.Python', true, pyDualSpec);
            } else {
                emitForGeneratorTarget('Blockly.Arduino', false, primarySpec);
            }

            // Build Toolbox XML for this block
            if (blk.shape === 'boolean' && blk.wrapInControlIf) {
                toolboxBlockXmls.push(wrapInControlIfXml(blkSpec, '', '    '));
            } else {
                toolboxBlockXmls.push(buildBlockXml(blkSpec, '    ', new Set([blkSpec.opcode])));
            }
        });

        const presets = Array.isArray(cat.toolboxPresets) ? cat.toolboxPresets : [];
        presets.forEach(preset => {
            const presetXml = buildCompoundPresetXml(preset, '    ');
            if (presetXml) {
                toolboxBlockXmls.push(presetXml);
            }
        });

        toolboxCategoryStrings.push([
            `<category name="%{BKY_${catMsgKey}}" id="${prefix}_${catKey.toUpperCase()}" ` +
            `colour="${catColor}" secondaryColour="${catSecondary}">`,
            ...toolboxBlockXmls,
            `</category>`
        ].join('\n'));
    });

    usedMatrixShadows.forEach(matSpec => {
        blocksLines.push(
            `    Blockly.Blocks['${matSpec.shadowType}'] = {`,
            `        init: function () {`,
            `            this.jsonInit({`,
            `                message0: '%1',`,
            `                args0: [{`,
            `                    type: 'field_matrix',`,
            `                    name: 'MATRIX',`,
            `                    width: ${matSpec.width},`,
            `                    height: ${matSpec.height}`,
            `                }],`,
            `                outputShape: Blockly.OUTPUT_SHAPE_ROUND,`,
            `                output: 'String',`,
            `                extensions: ['colours_pen']`,
            `            });`,
            `        }`,
            `    };`,
            ``
        );
        generatorLines.push(
            `    Blockly.Arduino['${matSpec.shadowType}'] = function (block) {`,
            `        const code = block.getFieldValue('MATRIX') || '${matSpec.zeros}';`,
            `        return [code, Blockly.Arduino.ORDER_ATOMIC];`,
            `    };`,
            `    if (Blockly.Python) {`,
            `        Blockly.Python['${matSpec.shadowType}'] = function (block) {`,
            `            const code = block.getFieldValue('MATRIX') || '${matSpec.zeros}';`,
            `            return [code, Blockly.Python.ORDER_ATOMIC];`,
            `        };`,
            `    }`,
            ``
        );
    });

    usedSliderShadows.forEach(sliderSpec => {
        blocksLines.push(
            `    Blockly.Blocks['${sliderSpec.shadowType}'] = {`,
            `        init: function () {`,
            `            this.jsonInit({`,
            `                message0: '%1',`,
            `                args0: [{`,
            `                    type: 'field_slider',`,
            `                    name: 'NUM',`,
            `                    value: '${escapeSingleQuote(sliderSpec.defaultValue)}',`,
            `                    precision: ${sliderSpec.step},`,
            `                    min: '${escapeSingleQuote(String(sliderSpec.min))}',`,
            `                    max: '${escapeSingleQuote(String(sliderSpec.max))}'`,
            `                }],`,
            `                output: 'Number',`,
            `                outputShape: Blockly.OUTPUT_SHAPE_ROUND,`,
            `                colour: Blockly.Colours.textField,`,
            `                colourSecondary: Blockly.Colours.textField,`,
            `                colourTertiary: Blockly.Colours.textField`,
            `            });`,
            `            const sliderField = typeof this.getField === 'function' ? this.getField('NUM') : null;`,
            `            if (sliderField) {`,
            `                sliderField.precision_ = ${sliderSpec.step};`,
            `            }`,
            `        }`,
            `    };`,
            ``
        );
        generatorLines.push(
            `    Blockly.Arduino['${sliderSpec.shadowType}'] = function (block) {`,
            `        const code = block.getFieldValue('NUM') || '${escapeSingleQuote(sliderSpec.defaultValue)}';`,
            `        return [code, Blockly.Arduino.ORDER_ATOMIC];`,
            `    };`,
            `    if (Blockly.Python) {`,
            `        Blockly.Python['${sliderSpec.shadowType}'] = function (block) {`,
            `            const code = block.getFieldValue('NUM') || '${escapeSingleQuote(sliderSpec.defaultValue)}';`,
            `            return [code, Blockly.Python.ORDER_ATOMIC];`,
            `        };`,
            `    }`,
            ``
        );
    });

    if (hasNoteParams) {
        generatorLines.push(
            `    if (!Blockly.Arduino['note']) {`,
            `        Blockly.Arduino['note'] = function (block) {`,
            `            const code = block.getFieldValue('NOTE') || '60';`,
            `            return [code, Blockly.Arduino.ORDER_ATOMIC];`,
            `        };`,
            `    }`,
            `    if (Blockly.Python && !Blockly.Python['note']) {`,
            `        Blockly.Python['note'] = function (block) {`,
            `            const code = block.getFieldValue('NOTE') || '60';`,
            `            return [code, Blockly.Python.ORDER_ATOMIC];`,
            `        };`,
            `    }`,
            ``
        );
    }

    if (usedFormatHelpers.matrix) {
        generatorHeaderLines.push(
            `    const __mkeFmtMatrix = (rawBits, mod, w, h) => {`,
            `        const total = w * h;`,
            `        const clean = String(rawBits || '').replace(/[^01]/g, '');`,
            `        const bits = clean.length >= total ?`,
            `            clean.slice(0, total) :`,
            `            clean + '0'.repeat(total - clean.length);`,
            `        if (mod === 'microbit') {`,
            `            const rows = [];`,
            `            for (let r = 0; r < h; r++) {`,
            `                rows.push(bits.slice(r * w, (r + 1) * w).replace(/1/g, '9'));`,
            `            }`,
            `            return JSON.stringify(rows.join(':'));`,
            `        }`,
            `        const out = [];`,
            `        if (mod === 'bytes') {`,
            `            for (let r = 0; r < h; r++) {`,
            `                const rowStr = bits.slice(r * w, (r + 1) * w);`,
            `                if (w <= 8) {`,
            `                    const v = parseInt(rowStr, 2) || 0;`,
            `                    out.push('0x' + v.toString(16).toUpperCase().padStart(2, '0'));`,
            `                } else {`,
            `                    for (let c = 0; c < w; c += 8) {`,
            `                        const chunk = rowStr.slice(c, c + 8).padEnd(8, '0');`,
            `                        const v = parseInt(chunk, 2) || 0;`,
            `                        out.push('0x' + v.toString(16).toUpperCase().padStart(2, '0'));`,
            `                    }`,
            `                }`,
            `            }`,
            `            return out.join(', ');`,
            `        }`,
            `        if (mod === 'bytes_lsb') {`,
            `            for (let r = 0; r < h; r++) {`,
            `                const rowStr = bits.slice(r * w, (r + 1) * w);`,
            `                for (let c = 0; c < w; c += 8) {`,
            `                    let v = 0;`,
            `                    const lim = Math.min(8, w - c);`,
            `                    for (let b = 0; b < lim; b++) {`,
            `                        if (rowStr[c + b] === '1') v |= (1 << b);`,
            `                    }`,
            `                    out.push('0x' + v.toString(16).toUpperCase().padStart(2, '0'));`,
            `                }`,
            `            }`,
            `            return out.join(', ');`,
            `        }`,
            `        if (mod === 'cols') {`,
            `            for (let c = 0; c < w; c++) {`,
            `                let colStr = '';`,
            `                for (let r = 0; r < h; r++) colStr += bits[r * w + c] || '0';`,
            `                if (h <= 8) {`,
            `                    const v = parseInt(colStr, 2) || 0;`,
            `                    out.push('0x' + v.toString(16).toUpperCase().padStart(2, '0'));`,
            `                } else {`,
            `                    for (let r = 0; r < h; r += 8) {`,
            `                        const chunk = colStr.slice(r, r + 8).padEnd(8, '0');`,
            `                        const v = parseInt(chunk, 2) || 0;`,
            `                        out.push('0x' + v.toString(16).toUpperCase().padStart(2, '0'));`,
            `                    }`,
            `                }`,
            `            }`,
            `            return out.join(', ');`,
            `        }`,
            `        return bits;`,
            `    };`,
            ``
        );
    }
    if (usedFormatHelpers.color) {
        generatorHeaderLines.push(
            `    const __mkeFmtColor = (rawColor, mod) => {`,
            `        let hex = String(rawColor || '').replace(/[^0-9a-fA-F]/g, '');`,
            `        if (hex.length === 3) hex = hex.split('').map(ch => ch + ch).join('');`,
            `        const hex6 = (hex + '000000').slice(0, 6).toUpperCase();`,
            `        const r = parseInt(hex6.slice(0, 2), 16) || 0;`,
            `        const g = parseInt(hex6.slice(2, 4), 16) || 0;`,
            `        const b = parseInt(hex6.slice(4, 6), 16) || 0;`,
            `        if (mod === 'r') return String(r);`,
            `        if (mod === 'g') return String(g);`,
            `        if (mod === 'b') return String(b);`,
            `        if (mod === 'rgb') return r + ', ' + g + ', ' + b;`,
            `        if (mod === 'hex') return '0x' + hex6;`,
            `        if (mod === 'rgb565') {`,
            `            const val = (((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3)) >>> 0;`,
            `            return '0x' + val.toString(16).toUpperCase().padStart(4, '0');`,
            `        }`,
            `        return '#' + hex6.toLowerCase();`,
            `    };`,
            ``
        );
    }

    if (usedFormatHelpers.note) {
        generatorHeaderLines.push(
            `    const __mkeFmtNote = (rawNote, mod, isPy) => {`,
            `        const s = String(rawNote === null || typeof rawNote === 'undefined' ? '60' : rawNote).trim();`,
            `        if (mod === 'freq') {`,
            `            const numStr = s.replace(/^['"]|['"]$/g, '');`,
            `            if (/^-?\\d+(?:\\.\\d+)?$/.test(numStr)) {`,
            `                return String(Math.round(440 * Math.pow(2, (Number(numStr) - 69) / 12)));`,
            `            }`,
            `            return isPy ?`,
            `                ('round(440 * (2 ** (((' + s + ') - 69) / 12)))') :`,
            `                ('((int)round(440.0 * pow(2.0, ((' + s + ') - 69.0) / 12.0)))');`,
            `        }`,
            `        return s;`,
            `    };`,
            ``
        );
    }

    if (usedFormatHelpers.substack) {
        generatorHeaderLines.push(
            `    const __mkeFmtSubstack = (branch, leadWs, indentUnit, isPy) => {`,
            `        const unit = (typeof indentUnit === 'string' && indentUnit.length > 0) ? indentUnit : '  ';`,
            `        const ws = String(leadWs || '');`,
            `        const extra = ws.length > unit.length ? ws.slice(unit.length) : '';`,
            `        const raw = String(branch || '');`,
            `        if (!raw) {`,
            `            return isPy ? (extra + unit + 'pass\\n') : '';`,
            `        }`,
            `        const normalized = raw.endsWith('\\n') ? raw : (raw + '\\n');`,
            `        return extra ? normalized.replace(/^(?!$)/gm, extra) : normalized;`,
            `    };`,
            ``
        );
    }

    blocksLines.push(`    return Blockly;`, `}`, ``, `exports = registerBlocks;`, ``);
    const fullGeneratorLines = generatorHeaderLines.concat(
        generatorLines,
        [`    return Blockly;`, `}`, ``, `exports = registerGenerators;`, ``]
    );

    const toolboxJs = [
        `function registerToolboxs () {`,
        `    return \``,
        toolboxCategoryStrings.join('\n'),
        `\`;`,
        `}`,
        ``,
        `exports = registerToolboxs;`,
        ``
    ].join('\n');

    // 4. translations.js
    const interfaceTranslations = {
        en: {
            [`${extensionId}.name`]: name,
            [`${extensionId}.description`]: description
        }
    };
    Object.keys(customTranslations).forEach(loc => {
        const t = customTranslations[loc] || {};
        interfaceTranslations[loc] = {
            [`${extensionId}.name`]: (t.extensionName && t.extensionName.trim()) ? t.extensionName : name,
            [`${extensionId}.description`]: (t.extensionDescription && t.extensionDescription.trim()) ?
                t.extensionDescription :
                description
        };
    });

    const serializeMsgAssign = (loc, map) => [
        `    Blockly.ScratchMsgs.locales['${escapeSingleQuote(loc)}'] = ` +
            `Blockly.ScratchMsgs.locales['${escapeSingleQuote(loc)}'] || {};`,
        `    Object.assign(Blockly.ScratchMsgs.locales['${escapeSingleQuote(loc)}'], ${JSON.stringify(map, null, 8)});`
    ].join('\n');

    const translationsLines = [
        `function getInterfaceTranslations () {`,
        `    return ${JSON.stringify(interfaceTranslations, null, 4)};`,
        `}`,
        ``,
        `function registerBlocksMessages (Blockly) {`,
        serializeMsgAssign('en', enMessages),
        ...Object.keys(extraLocaleMessages).map(loc => serializeMsgAssign(loc, extraLocaleMessages[loc])),
        `    return Blockly;`,
        `}`,
        ``,
        `if (typeof module !== 'undefined') {`,
        `    module.exports = {getInterfaceTranslations};`,
        `}`,
        `exports = registerBlocksMessages;`,
        ``
    ];

    return {
        indexJs: indexLines.join('\n'),
        blocksJs: blocksLines.filter(line => line !== null).join('\n'),
        generatorJs: fullGeneratorLines.filter(line => line !== null).join('\n'),
        toolboxJs: toolboxJs,
        translationsJs: translationsLines.join('\n')
    };
};

/**
 * Format a human-readable block label from content text by replacing `{paramName}` with defaults/tags.
 * @param {string} content - raw block content template.
 * @param {Array.<object>} params - block parameters list.
 * @returns {string} clean readable label.
 */
const formatStarterBlockTitle = (content, params = []) => {
    const paramMap = new Map((params || []).map(p => [p.name, p]));
    return String(content || '')
        .replace(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g, (m, name) => {
            const p = paramMap.get(name);
            if (!p) {
                return `[${name}]`;
            }
            if (p.type === 'image') {
                return '';
            }
            if ((p.type === 'dropdown' || p.type === 'iconmenu') && Array.isArray(p.options) && p.options.length > 0) {
                return `[${p.options[0].label || p.options[0].value || name}]`;
            }
            if (p.type === 'color') {
                return `[${normalizeHexColor(p.defaultValue, '#ff0000')}]`;
            }
            if (p.type === 'matrix') {
                const matW = normalizeMatrixDimension(p.matrixWidth, 5);
                const matH = normalizeMatrixDimension(p.matrixHeight, 5);
                return `[${matW}x${matH}]`;
            }
            if (p.type === 'angle') {
                return `[${normalizeAngleValue(p.defaultValue, 90)}°]`;
            }
            if (p.type === 'note') {
                return `[${midiNoteToLabel(p.defaultValue, 60)}]`;
            }
            if (p.type === 'slider') {
                return `[${normalizeSliderConfig(p).defaultValue}]`;
            }
            if (p.type === 'pin') {
                return p.defaultValue ? `[pin: ${p.defaultValue}]` : `[pin: ${p.pinKind || 'digital'}]`;
            }
            if (p.type === 'checkbox') {
                return normalizeCheckboxValue(p.defaultValue, true) ? '[☑]' : '[☐]';
            }
            if (typeof p.defaultValue !== 'undefined' && p.defaultValue !== '') {
                return `[${name}: ${p.defaultValue}]`;
            }
            return `[${name}]`;
        })
        .replace(/\s{2,}/g, ' ')
        .trim();
};

/**
 * Substitute default parameter values into a C++/Python snippet for readable starter tutorial code.
 * @param {string} rawCode - block code template.
 * @param {Array.<object>} params - block parameters list.
 * @returns {string} formatted snippet.
 */
const renderStarterBlockSnippet = (rawCode, params = []) => {
    const paramMap = new Map((params || []).map(p => [p.name, p]));
    return String(rawCode || '')
        .replace(/\{([a-zA-Z_][a-zA-Z0-9_]*)(?::([a-zA-Z0-9_]+))?\}/g, (m, name, rawMod) => {
            const p = paramMap.get(name);
            if (!p) {
                return m;
            }
            const modifier = rawMod ? rawMod.toLowerCase() : '';
            if (p.type === 'string') {
                return modifier ? m : JSON.stringify(p.defaultValue || 'text');
            }
            if (p.type === 'dropdown' || p.type === 'iconmenu') {
                if (modifier) {
                    return m;
                }
                return (typeof p.defaultValue !== 'undefined' && p.defaultValue !== '') ?
                    String(p.defaultValue) :
                    ((p.options && p.options[0] && p.options[0].value) || '0');
            }
            if (p.type === 'angle') {
                return modifier ? m : String(normalizeAngleValue(p.defaultValue, 90));
            }
            if (p.type === 'note') {
                const midi = normalizeMidiNote(p.defaultValue, 60);
                if (modifier) {
                    return VALID_NOTE_MODIFIERS.has(modifier) ? formatNoteParamValue(midi, modifier) : m;
                }
                return String(midi);
            }
            if (p.type === 'slider') {
                return modifier ? m : normalizeSliderConfig(p).defaultValue;
            }
            if (p.type === 'color') {
                const hex = normalizeHexColor(p.defaultValue, '#ff0000');
                if (modifier) {
                    return VALID_COLOR_MODIFIERS.has(modifier) ? formatColorParamValue(hex, modifier) : m;
                }
                return hex;
            }
            if (p.type === 'matrix') {
                const matW = normalizeMatrixDimension(p.matrixWidth, 5);
                const matH = normalizeMatrixDimension(p.matrixHeight, 5);
                const bits = normalizeMatrixBits(p.defaultValue, matW, matH);
                if (modifier) {
                    return VALID_MATRIX_MODIFIERS.has(modifier) ?
                        formatMatrixParamValue(bits, modifier, matW, matH) :
                        m;
                }
                return bits;
            }
            if (p.type === 'pin') {
                if (modifier) {
                    return m;
                }
                return (p.defaultValue && String(p.defaultValue).trim()) ||
                    ((resolvePinKindMeta(p.pinKind).fallback[0] || [])[1]) ||
                    '2';
            }
            if (p.type === 'checkbox') {
                return modifier ? m : (normalizeCheckboxValue(p.defaultValue, true) ? 'true' : 'false');
            }
            if (p.type === 'boolean') {
                return modifier ? m : (p.defaultValue || 'true');
            }
            return modifier ? m : (p.defaultValue || '0');
        })
        .trim();
};

/**
 * Generate a ready-to-edit Starter Tutorial draft from an Extension Builder project.
 * Converts extension metadata -> cover, and each non-label block -> 1 tutorial step with code snippet.
 * Preserves existing custom images/GIFs when re-syncing an existing tutorial draft.
 * @param {object} project - builder project object.
 * @param {object} [options] - `{tutorialId, existingTutorial}`.
 * @returns {{tutorial: object, blockStepMap: object}} generated draft & block->step map.
 */
const buildStarterTutorialFromExtension = (project = {}, options = {}) => {
    const meta = (project && project.meta) || {};
    const extensionId = sanitizeExtensionId(meta.extensionId, meta.name || 'customExtension');
    const isSprite = String(meta.extensionTarget || '').toLowerCase() === EXTENSION_TARGETS.SPRITE;
    const categories = Array.isArray(project && project.categories) ? project.categories : [];
    const trans = (project && project.translations) || {};
    const viTrans = trans.vi || {};
    const existing = options.existingTutorial && typeof options.existingTutorial === 'object' ?
        options.existingTutorial :
        null;

    const cleanTutorialId = String(options.tutorialId || meta.tutorialId || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '') ||
        `${extensionId.toLowerCase()}-guide`;

    const langMode = isSprite ? 'javascript' : resolveDeviceLanguageMode(meta, categories);
    const codeLang = langMode === 'python' ? 'python' : (langMode === 'javascript' ? 'javascript' : 'cpp');
    const enExtName = String(meta.name || extensionId).trim() || extensionId;
    const viExtName = (viTrans.extensionName && viTrans.extensionName.trim()) || enExtName;
    const enExtDesc = String(meta.description || `${enExtName} extension guide.`).trim();
    const viExtDesc = (viTrans.extensionDescription && viTrans.extensionDescription.trim()) || enExtDesc;

    const existingSteps = existing && Array.isArray(existing.steps) ? existing.steps : [];
    const usedOpcodes = new Set();
    const steps = [];
    const blockStepMap = {};

    const shapeViMap = {
        statement: 'Khối lệnh',
        c_block: 'Khối chữ C (chứa khối con)',
        hat: 'Khối sự kiện (Hat)',
        number: 'Khối giá trị số',
        string: 'Khối chuỗi chữ',
        boolean: 'Khối điều kiện Đúng/Sai'
    };

    categories.forEach((cat, catIdx) => {
        const blocks = Array.isArray(cat.blocks) ? cat.blocks : [];
        const catEn = String(cat.name || `Category ${catIdx + 1}`).trim();
        const catVi = (viTrans.categories && viTrans.categories[cat.id] && viTrans.categories[cat.id].trim()) ||
            catEn;

        blocks.forEach((blk, blkIdx) => {
            if (!blk || blk.shape === 'label') {
                return;
            }
            const rawBlockId = sanitizeIdentifier(blk.id, `block_${catIdx + 1}_${blkIdx + 1}`);
            let op = rawBlockId;
            let suffix = 2;
            while (usedOpcodes.has(op)) {
                op = `${rawBlockId}_${suffix++}`;
            }
            usedOpcodes.add(op);
            const fullOpcode = `${extensionId}_${op}`;
            const params = syncParamsWithContent(blk.content, blk.params || []);

            const blkTransVi = (viTrans.blocks && viTrans.blocks[blk.id]) || {};
            const titleEn = formatStarterBlockTitle(blk.content || op, params) || op;
            const titleVi = blkTransVi.content && blkTransVi.content.trim() ?
                formatStarterBlockTitle(blkTransVi.content, params) :
                titleEn;

            const paramListStr = params
                .filter(p => p.type !== 'image')
                .map(p => `${p.name} (${p.type})`)
                .join(', ');
            const shapeNameVi = shapeViMap[blk.shape] || 'Khối lệnh';
            const descEn = paramListStr ?
                `Category: ${catEn}. Shape: ${blk.shape || 'statement'}. Inputs: ${paramListStr}.` :
                `Category: ${catEn}. Shape: ${blk.shape || 'statement'}.`;
            const descVi = paramListStr ?
                `Nhóm: ${catVi} (${shapeNameVi}). Tham số: ${paramListStr}.` :
                `Nhóm: ${catVi} (${shapeNameVi}).`;

            const codeParts = [];
            if (isSprite) {
                if (blk.code && String(blk.code).trim()) {
                    codeParts.push(String(blk.code).trim());
                }
            } else {
                const usePy = langMode === 'python';
                const incs = Array.isArray(blk.includes) ? blk.includes : [];
                incs.forEach(inc => {
                    const formattedInc = formatIncludeDirective(inc, usePy);
                    if (formattedInc) {
                        codeParts.push(formattedInc);
                    }
                });
                ['declare', 'setup', 'code', 'loop'].forEach(field => {
                    if (blk[field] && String(blk[field]).trim()) {
                        codeParts.push(renderStarterBlockSnippet(blk[field], params));
                    }
                });
            }

            const stepIdx = steps.length;
            if (blk.id) {
                blockStepMap[blk.id] = stepIdx;
            }
            blockStepMap[fullOpcode] = stepIdx;

            const matchedExisting = existingSteps.find(s => s && s.blockOpcode === fullOpcode) ||
                existingSteps[stepIdx] ||
                null;

            steps.push({
                id: (matchedExisting && matchedExisting.id) || `step-${stepIdx + 1}-${op}`,
                blockOpcode: fullOpcode,
                title: {
                    vi: titleVi,
                    en: titleEn
                },
                description: {
                    vi: descVi,
                    en: descEn
                },
                image: (matchedExisting && matchedExisting.image) || '',
                imageEn: (matchedExisting && matchedExisting.imageEn) || '',
                gifProject: (matchedExisting && matchedExisting.gifProject) || null,
                gifProjectEn: (matchedExisting && matchedExisting.gifProjectEn) || null,
                video: (matchedExisting && matchedExisting.video) || '',
                code: codeParts.join('\n'),
                codeLanguage: codeLang,
                deckIds: (matchedExisting && Array.isArray(matchedExisting.deckIds)) ? matchedExisting.deckIds : []
            });
        });
    });

    const supportDevs = Array.isArray(meta.supportDevice) ?
        meta.supportDevice.filter(d => d && d !== '*') :
        [];
    const primaryTag = EXTENSION_TAGS.includes(meta.tag) ? meta.tag : 'other';

    return {
        tutorial: {
            id: cleanTutorialId,
            name: {
                vi: viExtName,
                en: enExtName
            },
            description: {
                vi: viExtDesc,
                en: enExtDesc
            },
            author: String(meta.author || 'User').trim() || 'User',
            tags: Array.from(new Set([primaryTag, 'extension'].filter(Boolean))),
            deviceId: isSprite ? '' : (supportDevs[0] || ''),
            requiredExtensions: [extensionId],
            img: String(meta.iconDataUri || (existing && existing.img) || '').trim(),
            steps: steps.length > 0 ? steps : [{
                id: 'step-1',
                title: {vi: viExtName, en: enExtName},
                description: {vi: viExtDesc, en: enExtDesc},
                image: '',
                code: '',
                codeLanguage: codeLang,
                deckIds: []
            }]
        },
        blockStepMap
    };
};

module.exports = {
    BLOCK_SHAPES,
    BUILDER_LOCALES,
    CATEGORY_COLORS,
    EXTENSION_TARGETS,
    PARAM_FORMAT_MODIFIERS,
    PARAM_TYPES,
    PIN_KIND_META,
    buildStarterTutorialFromExtension,
    compileBuilderProject,
    contentToBlocklyMessage,
    createDefaultBuilderProject,
    createDefaultParamConfig,
    darkenHexColor,
    extractParamNamesFromContent,
    formatColorParamValue,
    formatMatrixParamValue,
    formatNoteParamValue,
    getParamFormatModifiers,
    hasFormatModifierTokens,
    isPythonSupportDevices,
    midiNoteToFreq,
    midiNoteToLabel,
    normalizeAngleValue,
    normalizeCheckboxValue,
    normalizeHexColor,
    normalizeMatrixBits,
    normalizeMatrixDimension,
    normalizeMidiNote,
    normalizeSliderConfig,
    renderStarterBlockSnippet,
    resolveDeviceLanguageMode,
    resolvePinKindMeta,
    resolveSafeDeviceBlockMessage,
    syncParamsWithContent,
    validateTranslatedBlockContent
};
