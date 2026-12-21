const {
    EXTENSION_TAGS,
    sanitizeExtensionId,
    toMsgPrefix
} = require('./customExtensions');

const BUILDER_LOCALES = ['en', 'vi', 'zh-cn'];

const BLOCK_SHAPES = [
    {value: 'statement', label: 'Command (Statement)'},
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
    {value: 'image', label: 'Image'}
];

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
        if (lower.includes('text') || lower.includes('str') || lower.includes('msg')) {
            return {
                name: name,
                type: 'string',
                defaultValue: 'hello',
                options: []
            };
        }
        if (lower.includes('icon') || lower.includes('img')) {
            return {
                name: name,
                type: 'image',
                defaultValue: '',
                imageDataUri: '',
                size: 20,
                options: []
            };
        }
        if (lower.includes('bool') || lower.includes('flag')) {
            return {
                name: name,
                type: 'boolean',
                defaultValue: 'true',
                options: []
            };
        }
        return {
            name: name,
            type: 'number',
            defaultValue: '2',
            options: []
        };
    });
};

/**
 * Create a default visual extension builder project with one starter category and block.
 * @returns {object} default builder project state.
 */
const createDefaultBuilderProject = () => ({
    schemaVersion: 1,
    meta: {
        name: 'My Hardware',
        extensionId: 'myHardware',
        version: '0.0.1',
        author: 'Maker',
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
});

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

/**
 * Convert a C++ template with `{paramName}` placeholders into a JS template literal expression.
 * @param {string} templateText - C++ code template.
 * @param {Map.<string, string>} paramVarMap - mapping from paramName to JS variable name.
 * @returns {string} JS backtick template literal expression.
 */
const compileCppTemplateToJsExpr = (templateText, paramVarMap) => {
    const raw = String(templateText || '');
    let out = '';
    let lastIndex = 0;
    const regex = /\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g;
    let match = regex.exec(raw);

    const escapeSegment = seg => seg
        .replace(/\\/g, '\\\\')
        .replace(/`/g, '\\`')
        .replace(/\$\{/g, '\\${');

    while (match) {
        out += escapeSegment(raw.slice(lastIndex, match.index));
        const paramName = match[1];
        if (paramVarMap.has(paramName)) {
            out += `\${${paramVarMap.get(paramName)}}`;
        } else {
            out += match[0];
        }
        lastIndex = match.index + match[0].length;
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
 * Compile a visual Extension Builder project into the 5 OpenBlock extension JS files.
 * @param {object} project - builder project state.
 * @param {object} [options] - extra build flags (e.g. hasLibrary).
 * @returns {{indexJs: string, blocksJs: string, generatorJs: string, toolboxJs: string, translationsJs: string}}
 * compiled OpenBlock extension source files.
 */
const compileBuilderProject = (project, options = {}) => {
    const meta = (project && project.meta) || {};
    const extensionId = sanitizeExtensionId(meta.extensionId, meta.name || 'customExtension');
    const prefix = toMsgPrefix(extensionId);
    const name = String(meta.name || extensionId).trim() || extensionId;
    const version = String(meta.version || '0.0.1').trim() || '0.0.1';
    const author = String(meta.author || 'Custom Author').trim();
    const description = String(meta.description || `${name} extension.`).trim();
    const learnMore = String(meta.learnMore || '').trim();
    const helpLink = String(meta.helpLink || '').trim();
    const buyUrl = String(meta.buyUrl || meta.buyLink || '').trim();
    const tag = EXTENSION_TAGS.includes(meta.tag) ? meta.tag : 'other';
    const supportDevice = Array.isArray(meta.supportDevice) && meta.supportDevice.length > 0 ?
        meta.supportDevice :
        ['arduinoUno'];
    const iconRelPath = meta.iconRelPath || '';
    const hasLibrary = Boolean(options.hasLibrary);

    const categories = Array.isArray(project && project.categories) ? project.categories : [];
    const customTranslations = (project && project.translations) || {};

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
        `    tags: ['${tag}']${(learnMore || helpLink || buyUrl) ? ',' : ''}`,
        learnMore ? `    learnMore: '${escapeSingleQuote(learnMore)}'${(helpLink || buyUrl) ? ',' : ''}` : null,
        helpLink ? `    helpLink: '${escapeSingleQuote(helpLink)}'${buyUrl ? ',' : ''}` : null,
        buyUrl ? `    buyUrl: '${escapeSingleQuote(buyUrl)}'` : null,
        `});`,
        ``,
        `module.exports = ${extensionId};`,
        ``
    ].filter(line => line !== null);

    const blocksLines = [`function registerBlocks (Blockly) {`];
    const generatorLines = [`function registerGenerators (Blockly) {`];
    const needsJsHashHelper = categories.some(cat =>
        (Array.isArray(cat.blocks) ? cat.blocks : []).some(blk => {
            const modes = blk && blk.codeModes;
            return modes && (modes.declare === 'js' || modes.setup === 'js' || modes.loop === 'js' ||
                (blk.shape === 'hat' && modes.code === 'js'));
        })
    );
    if (needsJsHashHelper) {
        generatorLines.push(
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
            const rawBlockId = sanitizeIdentifier(blk.id, `block_${catIdx + 1}_${blkIdx + 1}`);
            let opcode = `${extensionId}_${rawBlockId}`;
            let suffix = 2;
            while (usedOpcodes.has(opcode)) {
                opcode = `${extensionId}_${rawBlockId}_${suffix++}`;
            }
            usedOpcodes.add(opcode);

            const blkMsgKey = `${prefix}_${opcode.slice(extensionId.length + 1).toUpperCase()}`;

            if (blk.shape === 'label') {
                const labelText = blk.content || 'Section';
                enMessages[blkMsgKey] = labelText;
                toolboxBlockXmls.push(`    <label text="${escapeXmlAttr(labelText)}"/>`);
                return;
            }

            const params = syncParamsWithContent(blk.content, blk.params || []);
            const message0 = contentToBlocklyMessage(blk.content || opcode, params);
            enMessages[blkMsgKey] = message0;

            Object.keys(customTranslations).forEach(loc => {
                const locBlk = customTranslations[loc] &&
                    customTranslations[loc].blocks &&
                    customTranslations[loc].blocks[blk.id];
                const translatedContent = locBlk && locBlk.content && locBlk.content.trim() ?
                    contentToBlocklyMessage(locBlk.content, params) :
                    message0;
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
                return [
                    `                {`,
                    `                    type: 'input_value',`,
                    `                    name: '${escapeSingleQuote(param.name)}'`,
                    `                }`
                ].join('\n');
            });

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
                params.length > 0 ? `                args0: [\n${argsLines.join(',\n')}\n                ],` : null,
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
            const codeParams = params.filter(p => p.type !== 'image');
            codeParams.forEach(p => {
                paramVarMap.set(p.name, `arg_${sanitizeIdentifier(p.name, 'val')}`);
            });

            const codeModes = (blk.codeModes && typeof blk.codeModes === 'object') ? blk.codeModes : {};
            const declareTrimmed = blk.declare ? blk.declare.trim() : '';
            const setupTrimmed = blk.setup ? blk.setup.trim() : '';
            const loopTrimmed = blk.loop ? blk.loop.trim() : '';
            const codeRaw = (blk.code || '').trim();
            const isReporter = blk.shape === 'number' || blk.shape === 'string' || blk.shape === 'boolean';
            const isHat = blk.shape === 'hat';

            const usesAnyJs = Boolean(
                (declareTrimmed && codeModes.declare === 'js') ||
                (setupTrimmed && codeModes.setup === 'js') ||
                (loopTrimmed && codeModes.loop === 'js') ||
                (codeRaw && codeModes.code === 'js')
            );

            const jsParamNames = codeParams.map(p => p.name);
            const argsEntries = codeParams.map(p =>
                `'${escapeSingleQuote(p.name)}': ${paramVarMap.get(p.name)}`
            );
            if (isHat) {
                argsEntries.push(`'callback': fnName`);
            }
            const argsObjectLine = usesAnyJs ?
                `        const args = {${argsEntries.join(', ')}};` :
                null;

            const buildDynamicKeySuffix = templateStr => {
                const used = Array.from(paramVarMap.keys()).filter(pName =>
                    new RegExp(`\\{${pName}\\}`).test(templateStr || '')
                );
                if (used.length === 0) {
                    return `''`;
                }
                return `\`_${used.map(pName => `\${${paramVarMap.get(pName)}}`).join('_')}\``;
            };

            const emitForGeneratorTarget = (targetNs, isPythonTarget) => {
                const pad = isPythonTarget ? '            ' : '        ';
                const paramExtractLines = codeParams.map(param => {
                    const varName = paramVarMap.get(param.name);
                    if (param.type === 'dropdown') {
                        return `${pad}const ${varName} = this.getFieldValue('${escapeSingleQuote(param.name)}');`;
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
                const includeLines = (Array.isArray(blk.includes) ? blk.includes : [])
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
                        return [
                            `${pad}const __js_${keyPrefix} = ${jsExpr};`,
                            `${pad}if (__js_${keyPrefix} && String(__js_${keyPrefix}).trim()) {`,
                            `${pad}    const __txt_${keyPrefix} = String(__js_${keyPrefix}).trim();`,
                            `${pad}    ${targetNs}.${targetMapProp}['${extensionId}_${keyPrefix}_' + ` +
                            `__mkeHash(__txt_${keyPrefix})] = __txt_${keyPrefix};`,
                            `${pad}}`
                        ];
                    }
                    return [
                        `${pad}${targetNs}.${targetMapProp}['${extensionId}_${keyPrefix}_${shortHash(trimmed)}' + ` +
                        `${buildDynamicKeySuffix(trimmed)}] = ` +
                        `${compileCppTemplateToJsExpr(trimmed, extraVarMap)};`
                    ];
                };

                const declProp = isPythonTarget ? 'customFunctions_' : 'definitions_';
                const declareLines = buildSectionEmitLines(declareTrimmed, codeModes.declare, declProp, 'def');
                const argsLine = argsObjectLine ? (isPythonTarget ? `    ${argsObjectLine}` : argsObjectLine) : null;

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
                                    `/^if\\b|:/.test(__evtTxt) ? __evtTxt : ` +
                                    `\`if \${__evtTxt}:\\n\${${targetNs}.INDENT}\${fnName}()\`;` :
                                    `${pad}    ${targetNs}.loops_['${extensionId}_evt_' + fnName] = ` +
                                    `/[;{}]/.test(__evtTxt) ? __evtTxt : \`if (\${__evtTxt}) { \${fnName}(); }\`;`,
                                `${pad}}`
                            ];
                        } else {
                            const codeWithoutTokens = codeRaw.replace(/\{[a-zA-Z_][a-zA-Z0-9_]*\}/g, '');
                            const hasStatements = isPythonTarget ?
                                /^(?:if\b|while\b|for\b|def\b)/.test(codeWithoutTokens.trim()) ||
                                    codeWithoutTokens.includes(':') :
                                /[;{}]/.test(codeWithoutTokens);
                            const hasCallbackToken = /\{callback\}/i.test(codeRaw);
                            const dynamicKey = buildDynamicKeySuffix(codeRaw || loopTrimmed);
                            const loopKeyExpr = `'${extensionId}_evt_' + fnName + ${dynamicKey}`;
                            if (hasCallbackToken || hasStatements) {
                                const compiledExpr = compileCppTemplateToJsExpr(codeRaw, hatVarMap);
                                hatPollLines = [
                                    `${pad}${targetNs}.loops_[${loopKeyExpr}] = ${compiledExpr};`
                                ];
                            } else {
                                const wrappedExpr = isPythonTarget ?
                                    compileCppTemplateToJsExpr(
                                        `if ${codeRaw}:\n    {callback}()`,
                                        hatVarMap
                                    ) :
                                    compileCppTemplateToJsExpr(
                                        `if (${codeRaw}) { {callback}(); }`,
                                        hatVarMap
                                    );
                                hatPollLines = [
                                    `${pad}${targetNs}.loops_[${loopKeyExpr}] = ${wrappedExpr};`
                                ];
                            }
                        }
                    } else if (!loopTrimmed) {
                        hatPollLines = [
                            `${pad}${targetNs}.loops_['${extensionId}_evt_' + fnName] = \`\${fnName}();\`;`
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
                        const expr = codeRaw ? compileCppTemplateToJsExpr(codeRaw, paramVarMap) : `'0'`;
                        returnLines = [`${pad}return [${expr}, ${targetNs}.ORDER_ATOMIC];`];
                    } else {
                        returnLines = [
                            codeRaw ?
                                `${pad}return ${compileCppTemplateToJsExpr(`${codeRaw}\n`, paramVarMap)};` :
                                `${pad}return '';`
                        ];
                    }

                    bodyLines = [
                        ...paramExtractLines,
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

            const isPurePythonTarget = supportDevice.every(d => /^(?:microPython|microbit)/i.test(d));
            if (isPurePythonTarget) {
                emitForGeneratorTarget('Blockly.Python', true);
            } else {
                emitForGeneratorTarget('Blockly.Arduino', false);
            }

            // Build Toolbox XML for this block
            const valueShadowXmls = params
                .filter(p => p.type === 'number' || p.type === 'string')
                .map(p => {
                    if (p.type === 'string') {
                        return [
                            `        <value name="${escapeXmlAttr(p.name)}">`,
                            `            <shadow type="text">`,
                            `                <field name="TEXT">${escapeXmlAttr(p.defaultValue || '')}</field>`,
                            `            </shadow>`,
                            `        </value>`
                        ].join('\n');
                    }
                    return [
                        `        <value name="${escapeXmlAttr(p.name)}">`,
                        `            <shadow type="math_number">`,
                        `                <field name="NUM">${escapeXmlAttr(p.defaultValue || '0')}</field>`,
                        `            </shadow>`,
                        `        </value>`
                    ].join('\n');
                });

            if (valueShadowXmls.length > 0) {
                toolboxBlockXmls.push(
                    `    <block type="${opcode}" id="${opcode}">`,
                    ...valueShadowXmls,
                    `    </block>`
                );
            } else {
                toolboxBlockXmls.push(`    <block type="${opcode}" id="${opcode}"/>`);
            }
        });

        toolboxCategoryStrings.push([
            `<category name="%{BKY_${catMsgKey}}" id="${prefix}_${catKey.toUpperCase()}" ` +
            `colour="${catColor}" secondaryColour="${catSecondary}">`,
            ...toolboxBlockXmls,
            `</category>`
        ].join('\n'));
    });

    blocksLines.push(`    return Blockly;`, `}`, ``, `exports = registerBlocks;`, ``);
    generatorLines.push(`    return Blockly;`, `}`, ``, `exports = registerGenerators;`, ``);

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
        generatorJs: generatorLines.filter(line => line !== null).join('\n'),
        toolboxJs: toolboxJs,
        translationsJs: translationsLines.join('\n')
    };
};

module.exports = {
    BLOCK_SHAPES,
    BUILDER_LOCALES,
    CATEGORY_COLORS,
    PARAM_TYPES,
    compileBuilderProject,
    contentToBlocklyMessage,
    createDefaultBuilderProject,
    darkenHexColor,
    extractParamNamesFromContent,
    normalizeHexColor,
    syncParamsWithContent
};
