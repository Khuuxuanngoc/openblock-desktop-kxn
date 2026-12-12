const BASE_BOARDS = {
    arduinoUno: {
        baseBoard: 'arduinoUno',
        label: 'Arduino Uno (ATmega328P)',
        defaultBaudRate: '9600',
        programMode: ['realtime', 'upload'],
        fqbn: 'arduino:avr:uno',
        firmware: 'arduinoUno.hex',
        pnpidList: [
            'USB\\VID_2341&PID_0043',
            'USB\\VID_2341&PID_0001',
            'USB\\VID_2A03&PID_0043',
            'USB\\VID_2341&PID_0243',
            'USB\\VID_1A86&PID_7523'
        ]
    },
    arduinoEsp32S3: {
        baseBoard: 'arduinoEsp32S3',
        label: 'ESP32-S3 (Espressif)',
        defaultBaudRate: '115200',
        programMode: ['upload'],
        esp32S3Options: {
            flashSize: '16M',
            psram: 'opi',
            partitionScheme: 'app3M_fat9M_16MB',
            flashMode: 'qio',
            usbMode: 'hwcdc',
            cdcOnBoot: 'default',
            cpuFreq: '240',
            jtagAdapter: 'default',
            uploadSpeed: {
                win32: '921600',
                darwin: '460800',
                linux: '460800'
            }
        },
        pnpidList: [
            'USB\\VID_1A86&PID_7523',
            'USB\\VID_1A86&PID_55D3',
            'USB\\VID_1A86&PID_55D4',
            'USB\\VID_10C4&PID_EA60',
            'USB\\VID_303A&PID_1001'
        ]
    }
};

const ESP32_S3_FLASH_SIZES = [
    {value: '4M', label: '4MB (32Mb)'},
    {value: '8M', label: '8MB (64Mb)'},
    {value: '16M', label: '16MB (128Mb) - N16'},
    {value: '32M', label: '32MB (256Mb)'}
];

const ESP32_S3_PSRAM_MODES = [
    {value: 'disabled', label: 'Disabled'},
    {value: 'qspi', label: 'QSPI PSRAM'},
    {value: 'opi', label: 'OPI PSRAM (8MB) - R8'}
];

const ESP32_S3_PARTITION_SCHEMES = [
    {value: 'app3M_fat9M_16MB', label: '16M Flash (3MB APP / 9.9MB FATFS)'},
    {value: 'default', label: 'Default 4MB with SPIFFS (1.2MB APP / 1.5MB SPIFFS)'},
    {value: 'default_8MB', label: '8M Flash (3MB APP / 4.5MB SPIFFS)'},
    {value: 'huge_app', label: 'Huge APP (3MB No OTA / 1MB SPIFFS)'},
    {value: 'fatflash', label: '16M Flash (6.5MB APP / 3.6MB SPIFFS)'}
];

const ESP32_S3_USB_MODES = [
    {value: 'hwcdc', label: 'Hardware CDC and JTAG'},
    {value: 'default', label: 'USB-OTG (TinyUSB)'}
];

const ESP32_S3_CDC_ON_BOOT = [
    {value: 'default', label: 'Disabled'},
    {value: 'cdc', label: 'Enabled'}
];

/**
 * Sanitize a custom board prefix so `<prefix>_<baseBoard>` always splits cleanly on `_`.
 * @param {string} rawId - raw id or name input.
 * @param {string} fallback - fallback string if rawId yields nothing.
 * @returns {string} sanitized alphanumeric prefix.
 */
const sanitizeBoardPrefix = (rawId, fallback = 'customBoard') => {
    const source = (rawId && String(rawId).trim()) || String(fallback || 'customBoard');
    const cleaned = source.replace(/[^a-zA-Z0-9-]/g, '');
    return cleaned || 'customBoard';
};

/**
 * Build platform-specific ESP32-S3 FQBN strings from option values.
 * @param {object} options - ESP32-S3 option overrides.
 * @returns {{win32: string, darwin: string, linux: string}} platform FQBN map.
 */
const buildEsp32S3Fqbn = (options = {}) => {
    const defaults = BASE_BOARDS.arduinoEsp32S3.esp32S3Options;
    const merged = Object.assign({}, defaults, options);
    const buildForPlatform = platform => {
        const speed = typeof merged.uploadSpeed === 'object' ?
            (merged.uploadSpeed[platform] || '460800') :
            (merged.uploadSpeed || (platform === 'win32' ? '921600' : '460800'));
        return [
            'esp32:esp32:esp32s3:',
            `JTAGAdapter=${merged.jtagAdapter || 'default'}`,
            `,PSRAM=${merged.psram || 'opi'}`,
            `,FlashMode=${merged.flashMode || 'qio'}`,
            `,FlashSize=${merged.flashSize || '16M'}`,
            ',LoopCore=1',
            ',EventsCore=1',
            `,USBMode=${merged.usbMode || 'hwcdc'}`,
            `,CDCOnBoot=${merged.cdcOnBoot || 'default'}`,
            ',MSCOnBoot=default',
            ',DFUOnBoot=default',
            ',UploadMode=default',
            `,PartitionScheme=${merged.partitionScheme || 'app3M_fat9M_16MB'}`,
            `,CPUFreq=${merged.cpuFreq || '240'}`,
            `,UploadSpeed=${speed}`,
            ',DebugLevel=none',
            ',EraseFlash=none',
            ',ZigbeeMode=default'
        ].join('');
    };

    return {
        darwin: buildForPlatform('darwin'),
        linux: buildForPlatform('linux'),
        win32: buildForPlatform('win32')
    };
};

/**
 * Resolve baseBoard and prefix from a raw board config object.
 * @param {object} rawConfig - raw config JSON.
 * @returns {{baseBoard: string, prefix: string, deviceId: string}} resolved identifiers.
 */
const resolveBoardIdentifiers = rawConfig => {
    let baseBoard = rawConfig.baseBoard;
    let rawPrefix = rawConfig.id;

    if (rawConfig.deviceId && typeof rawConfig.deviceId === 'string' && rawConfig.deviceId.indexOf('_') !== -1) {
        const parts = rawConfig.deviceId.split('_');
        if (!rawPrefix) {
            rawPrefix = parts[0];
        }
        if (!baseBoard) {
            baseBoard = parts[1];
        }
    }

    if (!baseBoard) {
        throw new Error('Missing "baseBoard" (expected "arduinoUno" or "arduinoEsp32S3").');
    }

    const prefix = sanitizeBoardPrefix(rawPrefix, rawConfig.name);
    const deviceId = `${prefix}_${baseBoard}`;
    return {baseBoard, prefix, deviceId};
};

/**
 * Normalize and validate a custom board config into an OpenBlock device descriptor.
 * @param {object} rawConfig - raw JSON config object.
 * @param {object} [meta] - additional metadata (e.g. isBuiltIn, iconDataURL).
 * @returns {object} normalized device config.
 */
const normalizeCustomBoardConfig = (rawConfig, meta = {}) => {
    if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
        throw new Error('Board configuration must be a JSON object.');
    }

    const name = rawConfig.name ? String(rawConfig.name).trim() : '';
    if (!name) {
        throw new Error('Board "name" is required.');
    }

    const {baseBoard, prefix, deviceId} = resolveBoardIdentifiers(rawConfig);
    const baseTemplate = BASE_BOARDS[baseBoard] || {};

    let pnpidList = [];
    if (Array.isArray(rawConfig.pnpidList)) {
        pnpidList = rawConfig.pnpidList
            .map(item => String(item).trim())
            .filter(Boolean);
    } else if (typeof rawConfig.pnpidList === 'string') {
        pnpidList = rawConfig.pnpidList
            .split(/[\r\n,]+/)
            .map(item => item.trim())
            .filter(Boolean);
    } else if (baseTemplate.pnpidList) {
        pnpidList = baseTemplate.pnpidList.slice();
    }

    let esp32S3Options = null;
    if (baseBoard === 'arduinoEsp32S3') {
        esp32S3Options = Object.assign(
            {},
            BASE_BOARDS.arduinoEsp32S3.esp32S3Options,
            rawConfig.esp32S3Options || {}
        );
    }

    let fqbn = rawConfig.fqbn || null;
    if (!fqbn) {
        if (baseBoard === 'arduinoEsp32S3') {
            fqbn = buildEsp32S3Fqbn(esp32S3Options);
        } else if (baseTemplate.fqbn) {
            fqbn = baseTemplate.fqbn;
        }
    }

    let programMode = Array.isArray(rawConfig.programMode) && rawConfig.programMode.length > 0 ?
        rawConfig.programMode.slice() :
        (baseTemplate.programMode ? baseTemplate.programMode.slice() : ['upload']);
    if (baseBoard === 'arduinoEsp32S3') {
        programMode = programMode.filter(mode => mode === 'upload');
        if (programMode.length === 0) {
            programMode = ['upload'];
        }
    }

    const tags = Array.isArray(rawConfig.tags) && rawConfig.tags.length > 0 ?
        rawConfig.tags.slice() :
        ['arduino'];
    if (!tags.includes('custom')) {
        tags.push('custom');
    }

    const iconURL = meta.iconDataURL || rawConfig.iconURL ||
        (typeof rawConfig.icon === 'string' && rawConfig.icon.startsWith('data:') ? rawConfig.icon : null);

    const normalized = {
        id: prefix,
        deviceId: deviceId,
        baseBoard: baseBoard,
        deviceExtensionsCompatible: rawConfig.deviceExtensionsCompatible || baseBoard,
        name: name,
        manufactor: rawConfig.manufactor ? String(rawConfig.manufactor).trim() : 'Custom',
        description: rawConfig.description ?
            String(rawConfig.description).trim() :
            `Custom board based on ${baseTemplate.label || baseBoard}.`,
        defaultBaudRate: String(rawConfig.defaultBaudRate || baseTemplate.defaultBaudRate || '9600'),
        programMode: programMode,
        pnpidList: pnpidList,
        tags: tags,
        featured: true,
        disabled: false,
        isCustomBoard: true,
        isBuiltInCustom: Boolean(meta.isBuiltIn)
    };

    if (fqbn) {
        normalized.fqbn = fqbn;
    }
    if (esp32S3Options) {
        normalized.esp32S3Options = esp32S3Options;
    }
    if (rawConfig.firmware || baseTemplate.firmware) {
        normalized.firmware = rawConfig.firmware || baseTemplate.firmware;
    }
    if (rawConfig.postUploadDelay) {
        normalized.postUploadDelay = rawConfig.postUploadDelay;
    }
    if (rawConfig.serialConfig) {
        normalized.serialConfig = rawConfig.serialConfig;
    }
    if (rawConfig.learnMore) {
        normalized.learnMore = String(rawConfig.learnMore).trim();
    }
    if (rawConfig.helpLink) {
        normalized.helpLink = String(rawConfig.helpLink).trim();
    }
    if (iconURL) {
        normalized.iconURL = iconURL;
    }
    if (rawConfig.icon && typeof rawConfig.icon === 'string' && !rawConfig.icon.startsWith('data:')) {
        normalized.icon = rawConfig.icon;
    }

    return normalized;
};

/**
 * Create a clean, serializable config JSON object suitable for saving to disk or exporting.
 * @param {object} board - normalized or raw board object.
 * @returns {object} clean JSON-serializable config object.
 */
const toSerializableBoardConfig = board => {
    const normalized = normalizeCustomBoardConfig(board);
    const out = {
        id: normalized.id,
        name: normalized.name,
        baseBoard: normalized.baseBoard,
        manufactor: normalized.manufactor,
        description: normalized.description,
        defaultBaudRate: normalized.defaultBaudRate,
        programMode: normalized.programMode,
        pnpidList: normalized.pnpidList
    };

    if (normalized.esp32S3Options) {
        out.esp32S3Options = normalized.esp32S3Options;
    }
    if (normalized.fqbn) {
        out.fqbn = normalized.fqbn;
    }
    if (normalized.firmware) {
        out.firmware = normalized.firmware;
    }
    if (normalized.postUploadDelay) {
        out.postUploadDelay = normalized.postUploadDelay;
    }
    if (normalized.serialConfig) {
        out.serialConfig = normalized.serialConfig;
    }
    if (normalized.learnMore) {
        out.learnMore = normalized.learnMore;
    }
    if (normalized.helpLink) {
        out.helpLink = normalized.helpLink;
    }
    if (normalized.iconURL && normalized.iconURL.startsWith('data:')) {
        out.icon = normalized.iconURL;
    }

    return out;
};

module.exports = {
    BASE_BOARDS,
    ESP32_S3_FLASH_SIZES,
    ESP32_S3_PSRAM_MODES,
    ESP32_S3_PARTITION_SCHEMES,
    ESP32_S3_USB_MODES,
    ESP32_S3_CDC_ON_BOOT,
    buildEsp32S3Fqbn,
    normalizeCustomBoardConfig,
    sanitizeBoardPrefix,
    toSerializableBoardConfig
};
