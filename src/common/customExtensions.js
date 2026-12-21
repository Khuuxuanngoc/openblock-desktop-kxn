const SUPPORTED_DEVICE_OPTIONS = [
    {id: '*', label: 'All Devices (*)'},
    {id: 'arduinoUno', label: 'Arduino Uno'},
    {id: 'arduinoNano', label: 'Arduino Nano'},
    {id: 'arduinoLeonardo', label: 'Arduino Leonardo'},
    {id: 'arduinoMega2560', label: 'Arduino Mega 2560'},
    {id: 'arduinoUnoR4Minima', label: 'Arduino Uno R4 Minima'},
    {id: 'arduinoUnoR4Wifi', label: 'Arduino Uno R4 WiFi'},
    {id: 'arduinoEsp32', label: 'ESP32'},
    {id: 'arduinoEsp32S3', label: 'ESP32-S3'},
    {id: 'arduinoEsp8266', label: 'ESP8266'},
    {id: 'arduinoEsp8266NodeMCU', label: 'NodeMCU (ESP8266)'},
    {id: 'arduinoRaspberryPiPico', label: 'Raspberry Pi Pico'},
    {id: 'arduinoRaspberryPiPicoW', label: 'Raspberry Pi Pico W'},
    {id: 'microPython', label: 'MicroPython (All)'},
    {id: 'microPythonEsp32S3', label: 'ESP32-S3 (MicroPython)'},
    {id: 'microPythonEsp32', label: 'ESP32 (MicroPython)'},
    {id: 'microbit', label: 'micro:bit'},
    {id: 'microbitV2', label: 'micro:bit V2'}
];

const EXTENSION_TAGS = [
    'actuator',
    'sensor',
    'display',
    'communication',
    'shield',
    'other'
];

/**
 * Sanitize an extension ID so it is safe as a folder name, JS identifier, and OpenBlock extensionId.
 * @param {string} rawId - raw id or name input.
 * @param {string} fallback - fallback identifier if rawId yields nothing.
 * @returns {string} sanitized extensionId.
 */
const sanitizeExtensionId = (rawId, fallback = 'customExtension') => {
    const source = (rawId && String(rawId).trim()) || String(fallback || 'customExtension');
    let cleaned = source.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleaned) {
        cleaned = 'customExtension';
    }
    if (!/^[a-zA-Z]/.test(cleaned)) {
        cleaned = `ext${cleaned}`;
    }
    return cleaned;
};

/**
 * Convert an extension ID into an uppercase Blockly message prefix.
 * @param {string} extensionId - sanitized extension ID.
 * @returns {string} uppercase message prefix.
 */
const toMsgPrefix = extensionId => sanitizeExtensionId(extensionId)
    .replace(/[^a-zA-Z0-9]/g, '_')
    .toUpperCase();

/**
 * Escape a string for safe inclusion inside a single-quoted JS string literal.
 * @param {string} value - raw string value.
 * @returns {string} escaped string content.
 */
const escapeJsSingleQuote = value => String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, '\\\'')
    .replace(/\r?\n/g, '\\n');

/**
 * Generate a complete starter set of OpenBlock extension source files from form fields.
 * @param {object} form - extension metadata form values.
 * @returns {{indexJs: string, blocksJs: string, generatorJs: string, toolboxJs: string, translationsJs: string}}
 * generated files.
 */
const generateExtensionFiles = form => {
    const extensionId = sanitizeExtensionId(form.extensionId, form.name || 'customExtension');
    const name = (form.name && String(form.name).trim()) || extensionId;
    const version = (form.version && String(form.version).trim()) || '0.0.1';
    const author = (form.author && String(form.author).trim()) || 'Custom Author';
    const description = (form.description && String(form.description).trim()) || `${name} custom extension.`;
    const learnMore = (form.learnMore && String(form.learnMore).trim()) || '';
    const helpLink = (form.helpLink && String(form.helpLink).trim()) || '';
    const buyUrl = ((form.buyUrl || form.buyLink) && String(form.buyUrl || form.buyLink).trim()) || '';
    const tag = (form.tag && EXTENSION_TAGS.includes(form.tag)) ? form.tag : 'other';
    const supportDevice = Array.isArray(form.supportDevice) && form.supportDevice.length > 0 ?
        form.supportDevice :
        ['arduinoUno', 'arduinoNano', 'arduinoLeonardo', 'arduinoMega2560'];
    const iconRelPath = form.iconRelPath || '';
    const hasLibrary = Boolean(form.hasLibrary);

    const prefix = toMsgPrefix(extensionId);
    const blockType = `${extensionId}_setPin`;

    const supportDeviceLiteral = supportDevice.map(dev => `'${escapeJsSingleQuote(dev)}'`).join(', ');
    const iconLine = iconRelPath ? `    iconURL: '${escapeJsSingleQuote(iconRelPath)}',\n` : '';
    const libraryLine = hasLibrary ? `    library: 'lib',\n` : '';

    const indexJs = [
        `const ${extensionId} = formatMessage => ({`,
        `    name: formatMessage({`,
        `        id: '${extensionId}.name',`,
        `        default: '${escapeJsSingleQuote(name)}',`,
        `        description: 'Name of ${escapeJsSingleQuote(name)}'`,
        `    }),`,
        `    extensionId: '${extensionId}',`,
        `    version: '${escapeJsSingleQuote(version)}',`,
        `    supportDevice: [${supportDeviceLiteral}],`,
        `    author: '${escapeJsSingleQuote(author)}',`,
        iconLine ? iconLine.slice(0, -1) : null,
        `    description: formatMessage({`,
        `        id: '${extensionId}.description',`,
        `        default: '${escapeJsSingleQuote(description)}',`,
        `        description: 'Description of ${escapeJsSingleQuote(name)}'`,
        `    }),`,
        `    featured: true,`,
        `    blocks: 'blocks.js',`,
        `    generator: 'generator.js',`,
        `    toolbox: 'toolbox.js',`,
        `    translations: 'translations.js',`,
        libraryLine ? libraryLine.slice(0, -1) : null,
        `    official: false,`,
        `    tags: ['${tag}']${(learnMore || helpLink || buyUrl) ? ',' : ''}`,
        learnMore ? `    learnMore: '${escapeJsSingleQuote(learnMore)}'${(helpLink || buyUrl) ? ',' : ''}` : null,
        helpLink ? `    helpLink: '${escapeJsSingleQuote(helpLink)}'${buyUrl ? ',' : ''}` : null,
        buyUrl ? `    buyUrl: '${escapeJsSingleQuote(buyUrl)}'` : null,
        `});`,
        ``,
        `module.exports = ${extensionId};`,
        ``
    ].filter(line => line !== null).join('\n');

    const blocksJs = [
        `function registerBlocks (Blockly) {`,
        `    const color = '#4C97FF';`,
        `    const secondaryColour = '#3373CC';`,
        ``,
        `    Blockly.Blocks.${blockType} = {`,
        `        init: function () {`,
        `            this.jsonInit({`,
        `                message0: Blockly.Msg.${prefix}_SET_PIN,`,
        `                args0: [`,
        `                    {`,
        `                        type: 'input_value',`,
        `                        name: 'pin'`,
        `                    },`,
        `                    {`,
        `                        type: 'field_dropdown',`,
        `                        name: 'state',`,
        `                        options: [`,
        `                            [Blockly.Msg.${prefix}_HIGH, 'HIGH'],`,
        `                            [Blockly.Msg.${prefix}_LOW, 'LOW']`,
        `                        ]`,
        `                    }`,
        `                ],`,
        `                colour: color,`,
        `                secondaryColour: secondaryColour,`,
        `                extensions: ['shape_statement']`,
        `            });`,
        `        }`,
        `    };`,
        ``,
        `    return Blockly;`,
        `}`,
        ``,
        `exports = registerBlocks;`,
        ``
    ].join('\n');

    const generatorJs = [
        `function registerGenerators (Blockly) {`,
        `    Blockly.Arduino.${blockType} = function (block) {`,
        `        const pin = Blockly.Arduino.valueToCode(block, 'pin', Blockly.Arduino.ORDER_ATOMIC) || '2';`,
        `        const state = this.getFieldValue('state');`,
        ``,
        `        Blockly.Arduino.setups_['${extensionId}_init_' + pin] = 'pinMode(' + pin + ', OUTPUT);';`,
        ``,
        `        return 'digitalWrite(' + pin + ', ' + state + ');\\n';`,
        `    };`,
        ``,
        `    return Blockly;`,
        `}`,
        ``,
        `exports = registerGenerators;`,
        ``
    ].join('\n');

    const toolboxJs = [
        `function registerToolboxs () {`,
        `    return \``,
        `<category name="%{BKY_${prefix}_CATEGORY}" id="${prefix}_CATEGORY" ` +
        `colour="#4C97FF" secondaryColour="#3373CC">`,
        `    <block type="${blockType}" id="${blockType}">`,
        `        <value name="pin">`,
        `            <shadow type="math_number">`,
        `                <field name="NUM">2</field>`,
        `            </shadow>`,
        `        </value>`,
        `    </block>`,
        `</category>\`;`,
        `}`,
        ``,
        `exports = registerToolboxs;`,
        ``
    ].join('\n');

    const translationsJs = [
        `function getInterfaceTranslations () {`,
        `    return {`,
        `        'en': {`,
        `            '${extensionId}.name': '${escapeJsSingleQuote(name)}',`,
        `            '${extensionId}.description': '${escapeJsSingleQuote(description)}'`,
        `        },`,
        `        'vi': {`,
        `            '${extensionId}.name': '${escapeJsSingleQuote(name)}',`,
        `            '${extensionId}.description': '${escapeJsSingleQuote(description)}'`,
        `        }`,
        `    };`,
        `}`,
        ``,
        `function registerBlocksMessages (Blockly) {`,
        `    Object.assign(Blockly.ScratchMsgs.locales['en'], {`,
        `        ${prefix}_CATEGORY: '${escapeJsSingleQuote(name)}',`,
        `        ${prefix}_SET_PIN: '${escapeJsSingleQuote(name)} set pin %1 to %2',`,
        `        ${prefix}_HIGH: 'HIGH',`,
        `        ${prefix}_LOW: 'LOW'`,
        `    });`,
        ``,
        `    if (Blockly.ScratchMsgs.locales['vi']) {`,
        `        Object.assign(Blockly.ScratchMsgs.locales['vi'], {`,
        `            ${prefix}_CATEGORY: '${escapeJsSingleQuote(name)}',`,
        `            ${prefix}_SET_PIN: '${escapeJsSingleQuote(name)} đặt chân %1 mức %2',`,
        `            ${prefix}_HIGH: 'CAO',`,
        `            ${prefix}_LOW: 'THẤP'`,
        `        });`,
        `    }`,
        ``,
        `    return Blockly;`,
        `}`,
        ``,
        `if (typeof module !== 'undefined') {`,
        `    module.exports = {getInterfaceTranslations};`,
        `}`,
        `exports = registerBlocksMessages;`,
        ``
    ].join('\n');

    return {
        indexJs,
        blocksJs,
        generatorJs,
        toolboxJs,
        translationsJs
    };
};

module.exports = {
    EXTENSION_TAGS,
    SUPPORTED_DEVICE_OPTIONS,
    generateExtensionFiles,
    sanitizeExtensionId,
    toMsgPrefix
};
