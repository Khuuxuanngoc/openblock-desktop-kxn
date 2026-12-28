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
    arduinoNano: {
        baseBoard: 'arduinoNano',
        label: 'Arduino Nano (ATmega328)',
        defaultBaudRate: '57600',
        programMode: ['realtime', 'upload'],
        fqbn: 'arduino:avr:nano:cpu=atmega328old',
        firmware: 'arduinoUnoUltra.hex',
        pnpidList: [
            'USB\\VID_1A86&PID_7523',
            'USB\\VID_0403&PID_6001'
        ]
    },
    arduinoMega2560: {
        baseBoard: 'arduinoMega2560',
        label: 'Arduino Mega 2560',
        defaultBaudRate: '57600',
        programMode: ['realtime', 'upload'],
        fqbn: 'arduino:avr:mega:cpu=atmega2560',
        firmware: 'arduinoMega2560.hex',
        pnpidList: [
            'USB\\VID_2341&PID_0010',
            'USB\\VID_2341&PID_0042',
            'USB\\VID_2A03&PID_0010',
            'USB\\VID_2A03&PID_0042',
            'USB\\VID_2341&PID_0210',
            'USB\\VID_2341&PID_0242',
            'USB\\VID_1A86&PID_7523'
        ]
    },
    arduinoUnoR4Minima: {
        baseBoard: 'arduinoUnoR4Minima',
        label: 'Arduino Uno R4 Minima',
        defaultBaudRate: '9600',
        programMode: ['upload'],
        fqbn: 'arduino:renesas_uno:minima',
        pnpidList: [
            'USB\\VID_2341&PID_0069',
            'USB\\VID_2341&PID_0369'
        ]
    },
    arduinoUnoR4Wifi: {
        baseBoard: 'arduinoUnoR4Wifi',
        label: 'Arduino Uno R4 WiFi',
        defaultBaudRate: '9600',
        programMode: ['upload'],
        fqbn: 'arduino:renesas_uno:unor4wifi',
        pnpidList: [
            'USB\\VID_2341&PID_1002',
            'USB\\VID_2341&PID_006D'
        ]
    },
    arduinoEsp8266NodeMCU: {
        baseBoard: 'arduinoEsp8266NodeMCU',
        deviceExtensionsCompatible: 'arduinoEsp8266',
        label: 'ESP8266 (NodeMCU / Generic)',
        defaultBaudRate: '76800',
        programMode: ['upload'],
        fqbn: {
            darwin: 'esp8266:esp8266:generic:baud=460800',
            linux: 'esp8266:esp8266:generic:baud=460800',
            win32: 'esp8266:esp8266:generic:baud=921600'
        },
        pnpidList: [
            'USB\\VID_1A86&PID_7523',
            'USB\\VID_10C4&PID_EA60',
            'USB\\VID_0403&PID_6001'
        ]
    },
    arduinoEsp32: {
        baseBoard: 'arduinoEsp32',
        label: 'ESP32 (Espressif)',
        defaultBaudRate: '115200',
        programMode: ['upload'],
        fqbn: {
            darwin: 'esp32:esp32:esp32:JTAGAdapter=default,PSRAM=disabled,PartitionScheme=default,' +
                'CPUFreq=240,FlashMode=qio,FlashFreq=80,FlashSize=4M,UploadSpeed=460800,' +
                'LoopCore=1,EventsCore=1,DebugLevel=none,EraseFlash=none,ZigbeeMode=default',
            linux: 'esp32:esp32:esp32:JTAGAdapter=default,PSRAM=disabled,PartitionScheme=default,' +
                'CPUFreq=240,FlashMode=qio,FlashFreq=80,FlashSize=4M,UploadSpeed=460800,' +
                'LoopCore=1,EventsCore=1,DebugLevel=none,EraseFlash=none,ZigbeeMode=default',
            win32: 'esp32:esp32:esp32:JTAGAdapter=default,PSRAM=disabled,PartitionScheme=default,' +
                'CPUFreq=240,FlashMode=qio,FlashFreq=80,FlashSize=4M,UploadSpeed=921600,' +
                'LoopCore=1,EventsCore=1,DebugLevel=none,EraseFlash=none,ZigbeeMode=default'
        },
        pnpidList: [
            'USB\\VID_1A86&PID_7523',
            'USB\\VID_1A86&PID_55D4',
            'USB\\VID_10C4&PID_EA60'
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
    },
    arduinoRaspberryPiPico: {
        baseBoard: 'arduinoRaspberryPiPico',
        label: 'Raspberry Pi Pico (RP2040)',
        defaultBaudRate: '9600',
        programMode: ['upload'],
        postUploadDelay: 3000,
        serialConfig: {
            baudRate: 115200,
            dataBits: 8,
            stopBits: 1,
            dtr: true,
            rts: false
        },
        fqbn: 'rp2040:rp2040:rpipico:flash=2097152_0,freq=133,opt=Small,profile=Disabled,' +
            'rtti=Disabled,stackprotect=Disabled,exceptions=Disabled,dbgport=Disabled,' +
            'dbglvl=None,usbstack=picosdk,ipbtstack=ipv4only,uploadmethod=default',
        pnpidList: [
            'USB\\VID_2E8A&PID_000A',
            'USB\\VID_2E8A&PID_010A',
            'USB\\VID_2E8A&PID_400A',
            'USB\\VID_2E8A&PID_410A',
            'USB\\VID_2E8A&PID_800A',
            'USB\\VID_2E8A&PID_810A',
            'USB\\VID_2E8A&PID_C00A',
            'USB\\VID_2E8A&PID_C10A'
        ]
    },
    arduinoRaspberryPiPicoW: {
        baseBoard: 'arduinoRaspberryPiPicoW',
        label: 'Raspberry Pi Pico W',
        defaultBaudRate: '9600',
        programMode: ['upload'],
        postUploadDelay: 3000,
        serialConfig: {
            baudRate: 115200,
            dataBits: 8,
            stopBits: 1,
            dtr: true,
            rts: false
        },
        fqbn: 'rp2040:rp2040:rpipicow:flash=2097152_0,freq=133,opt=Small,profile=Disabled,' +
            'rtti=Disabled,stackprotect=Disabled,exceptions=Disabled,dbgport=Disabled,' +
            'dbglvl=None,usbstack=picosdk,wificountry=worldwide,ipbtstack=ipv4only,uploadmethod=default',
        pnpidList: [
            'USB\\VID_2E8A&PID_F00A',
            'USB\\VID_2E8A&PID_F10A'
        ]
    },
    arduinoRaspberryPiPico2: {
        baseBoard: 'arduinoRaspberryPiPico2',
        label: 'Raspberry Pi Pico 2',
        defaultBaudRate: '9600',
        programMode: ['upload'],
        postUploadDelay: 3000,
        serialConfig: {
            baudRate: 115200,
            dataBits: 8,
            stopBits: 1,
            dtr: true,
            rts: false
        },
        fqbn: 'rp2040:rp2040:rpipico2:flash=4194304_0,arch=arm,freq=150,opt=Small,profile=Disabled,' +
            'rtti=Disabled,stackprotect=Disabled,exceptions=Disabled,dbgport=Disabled,' +
            'dbglvl=None,usbstack=picosdk,ipbtstack=ipv4only,uploadmethod=default',
        pnpidList: [
            'USB\\VID_2E8A&PID_000F',
            'USB\\VID_2E8A&PID_010F',
            'USB\\VID_2E8A&PID_400F',
            'USB\\VID_2E8A&PID_410F',
            'USB\\VID_2E8A&PID_800F',
            'USB\\VID_2E8A&PID_810F',
            'USB\\VID_2E8A&PID_C00F',
            'USB\\VID_2E8A&PID_C10F'
        ]
    },
    arduinoRaspberryPiPico2W: {
        baseBoard: 'arduinoRaspberryPiPico2W',
        label: 'Raspberry Pi Pico 2 W',
        defaultBaudRate: '9600',
        programMode: ['upload'],
        postUploadDelay: 3000,
        serialConfig: {
            baudRate: 115200,
            dataBits: 8,
            stopBits: 1,
            dtr: true,
            rts: false
        },
        fqbn: 'rp2040:rp2040:rpipico2w:flash=4194304_0,arch=arm,freq=150,opt=Small,profile=Disabled,' +
            'rtti=Disabled,stackprotect=Disabled,exceptions=Disabled,dbgport=Disabled,' +
            'dbglvl=None,usbstack=picosdk,ipbtstack=ipv4only,uploadmethod=default',
        pnpidList: [
            'USB\\VID_2E8A&PID_F00F',
            'USB\\VID_2E8A&PID_F10F'
        ]
    },
    microbit: {
        baseBoard: 'microbit',
        label: 'BBC micro:bit',
        defaultBaudRate: '115200',
        programMode: ['upload'],
        programLanguage: ['block', 'microPython'],
        tags: ['microPython'],
        pnpidList: [
            'USB\\VID_0D28&PID_0204'
        ]
    },
    microbitV2: {
        baseBoard: 'microbitV2',
        label: 'BBC micro:bit V2',
        defaultBaudRate: '115200',
        programMode: ['upload'],
        programLanguage: ['block', 'microPython'],
        tags: ['microPython'],
        pnpidList: [
            'USB\\VID_0D28&PID_0204'
        ]
    },
    microPython: {
        baseBoard: 'microPython',
        deviceExtensionsCompatible: 'microPython',
        type: 'microPython',
        label: 'MicroPython (Generic Board)',
        defaultBaudRate: '115200',
        programMode: ['upload'],
        programLanguage: ['block', 'microPython'],
        tags: ['microPython'],
        serialConfig: {
            baudRate: 115200,
            dataBits: 8,
            stopBits: 1,
            rts: false,
            dtr: false
        },
        pnpidList: [
            'USB\\VID_1A86&PID_7523',
            'USB\\VID_1A86&PID_55D3',
            'USB\\VID_1A86&PID_55D4',
            'USB\\VID_10C4&PID_EA60',
            'USB\\VID_303A&PID_1001'
        ]
    },
    microPythonEsp32: {
        baseBoard: 'microPythonEsp32',
        deviceExtensionsCompatible: 'microPython',
        type: 'microPython',
        chip: 'esp32',
        flashAddress: '0x1000',
        label: 'ESP32 (MicroPython)',
        defaultBaudRate: '115200',
        programMode: ['upload'],
        programLanguage: ['block', 'microPython'],
        tags: ['microPython'],
        serialConfig: {
            baudRate: 115200,
            dataBits: 8,
            stopBits: 1,
            rts: false,
            dtr: false
        },
        pnpidList: [
            'USB\\VID_1A86&PID_7523',
            'USB\\VID_1A86&PID_55D4',
            'USB\\VID_10C4&PID_EA60'
        ]
    },
    microPythonEsp32S3: {
        baseBoard: 'microPythonEsp32S3',
        deviceExtensionsCompatible: 'microPython',
        type: 'microPython',
        chip: 'esp32s3',
        flashAddress: '0x0',
        label: 'ESP32-S3 (MicroPython)',
        defaultBaudRate: '115200',
        programMode: ['upload'],
        programLanguage: ['block', 'microPython'],
        tags: ['microPython'],
        serialConfig: {
            baudRate: 115200,
            dataBits: 8,
            stopBits: 1,
            rts: false,
            dtr: false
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
        (Array.isArray(baseTemplate.tags) ? baseTemplate.tags.slice() : ['arduino']);
    if (!tags.includes('custom')) {
        tags.push('custom');
    }

    const deviceType = rawConfig.type || baseTemplate.type ||
        (baseBoard.startsWith('microPython') ? 'microPython' : (baseBoard.startsWith('microbit') ? 'microbit' : null));

    const iconURL = meta.iconDataURL || rawConfig.iconURL ||
        (typeof rawConfig.icon === 'string' && rawConfig.icon.startsWith('data:') ? rawConfig.icon : null);

    const normalized = {
        id: prefix,
        deviceId: deviceId,
        baseBoard: baseBoard,
        deviceExtensionsCompatible: rawConfig.deviceExtensionsCompatible ||
            baseTemplate.deviceExtensionsCompatible ||
            baseBoard,
        name: name,
        version: rawConfig.version ? String(rawConfig.version).trim() : '1.0.0',
        manufactor: rawConfig.manufactor ? String(rawConfig.manufactor).trim() : 'User',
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

    if (deviceType) {
        normalized.type = deviceType;
    }
    if (fqbn) {
        normalized.fqbn = typeof fqbn === 'object' ? Object.assign({}, fqbn) : fqbn;
    }
    if (typeof rawConfig.corePackageUrl === 'string' && rawConfig.corePackageUrl.trim()) {
        normalized.corePackageUrl = rawConfig.corePackageUrl.trim();
    }
    if (typeof rawConfig.coreId === 'string' && rawConfig.coreId.trim()) {
        normalized.coreId = rawConfig.coreId.trim();
    }
    if (esp32S3Options) {
        normalized.esp32S3Options = esp32S3Options;
    }
    if (rawConfig.firmware || baseTemplate.firmware) {
        normalized.firmware = rawConfig.firmware || baseTemplate.firmware;
    }
    if (
        rawConfig.developerOrigin === 'official' ||
        rawConfig.developerOrigin === 'user' ||
        rawConfig.developerOrigin === 'third-party'
    ) {
        normalized.developerOrigin = rawConfig.developerOrigin;
    }
    if (typeof rawConfig.sourceRegistryUrl === 'string' && rawConfig.sourceRegistryUrl.trim()) {
        normalized.sourceRegistryUrl = rawConfig.sourceRegistryUrl.trim();
    }
    if (typeof rawConfig.firmwareUrl === 'string' && rawConfig.firmwareUrl.trim()) {
        normalized.firmwareUrl = rawConfig.firmwareUrl.trim();
    }
    if (rawConfig.chip || baseTemplate.chip) {
        normalized.chip = String(rawConfig.chip || baseTemplate.chip).trim();
    }
    if (rawConfig.flashAddress || baseTemplate.flashAddress) {
        normalized.flashAddress = String(rawConfig.flashAddress || baseTemplate.flashAddress).trim();
    }
    if (rawConfig.flashBaud || baseTemplate.flashBaud) {
        normalized.flashBaud = String(rawConfig.flashBaud || baseTemplate.flashBaud).trim();
    }
    if (Object.prototype.hasOwnProperty.call(rawConfig, 'eraseFlash')) {
        normalized.eraseFlash = Boolean(rawConfig.eraseFlash);
    }
    if (rawConfig.obmpyOptions && typeof rawConfig.obmpyOptions === 'object') {
        normalized.obmpyOptions = Object.assign({}, rawConfig.obmpyOptions);
    }
    if (rawConfig.postUploadDelay || baseTemplate.postUploadDelay) {
        normalized.postUploadDelay = rawConfig.postUploadDelay || baseTemplate.postUploadDelay;
    }
    if (rawConfig.serialConfig || baseTemplate.serialConfig) {
        normalized.serialConfig = Object.assign({}, baseTemplate.serialConfig || {}, rawConfig.serialConfig || {});
    }
    if (Array.isArray(rawConfig.programLanguage) || Array.isArray(baseTemplate.programLanguage)) {
        normalized.programLanguage = (rawConfig.programLanguage || baseTemplate.programLanguage).slice();
    }
    if (Array.isArray(rawConfig.deviceExtensions)) {
        normalized.deviceExtensions = rawConfig.deviceExtensions.map(item => String(item).trim()).filter(Boolean);
    }
    if (typeof rawConfig.learnMore === 'string') {
        normalized.learnMore = rawConfig.learnMore.trim();
    } else if (!meta.isBuiltIn) {
        normalized.learnMore = '';
    }
    if (typeof rawConfig.helpLink === 'string') {
        normalized.helpLink = rawConfig.helpLink.trim();
    } else if (!meta.isBuiltIn) {
        normalized.helpLink = '';
    }
    const rawBuyUrl = typeof rawConfig.buyUrl === 'string' ? rawConfig.buyUrl : rawConfig.buyLink;
    if (typeof rawBuyUrl === 'string' && rawBuyUrl.trim()) {
        normalized.buyUrl = rawBuyUrl.trim();
    }
    if (iconURL) {
        normalized.iconURL = iconURL;
    }
    if (typeof rawConfig.connectionIconURL === 'string' && rawConfig.connectionIconURL.trim()) {
        normalized.connectionIconURL = rawConfig.connectionIconURL.trim();
    }
    if (typeof rawConfig.connectionSmallIconURL === 'string' && rawConfig.connectionSmallIconURL.trim()) {
        normalized.connectionSmallIconURL = rawConfig.connectionSmallIconURL.trim();
    }
    if (Object.prototype.hasOwnProperty.call(rawConfig, 'hideUsbPins')) {
        normalized.hideUsbPins = Boolean(rawConfig.hideUsbPins);
    }
    if (Object.prototype.hasOwnProperty.call(rawConfig, 'hidePsramPins')) {
        normalized.hidePsramPins = Boolean(rawConfig.hidePsramPins);
    }
    if (typeof rawConfig.pinProfile === 'string' && rawConfig.pinProfile.trim()) {
        normalized.pinProfile = rawConfig.pinProfile.trim();
    }
    if (Array.isArray(rawConfig.hiddenPins)) {
        normalized.hiddenPins = rawConfig.hiddenPins.map(n => Number(n)).filter(Number.isFinite);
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
        version: normalized.version || '1.0.0',
        baseBoard: normalized.baseBoard,
        manufactor: normalized.manufactor,
        description: normalized.description,
        defaultBaudRate: normalized.defaultBaudRate,
        programMode: normalized.programMode,
        pnpidList: normalized.pnpidList
    };

    if (normalized.type) {
        out.type = normalized.type;
    }
    if (normalized.deviceExtensionsCompatible && normalized.deviceExtensionsCompatible !== normalized.baseBoard) {
        out.deviceExtensionsCompatible = normalized.deviceExtensionsCompatible;
    }
    if (normalized.esp32S3Options) {
        out.esp32S3Options = normalized.esp32S3Options;
    }
    if (normalized.fqbn) {
        out.fqbn = normalized.fqbn;
    }
    if (normalized.corePackageUrl) {
        out.corePackageUrl = normalized.corePackageUrl;
    }
    if (normalized.coreId) {
        out.coreId = normalized.coreId;
    }
    if (normalized.firmware) {
        out.firmware = normalized.firmware;
    }
    if (normalized.developerOrigin) {
        out.developerOrigin = normalized.developerOrigin;
    }
    if (normalized.sourceRegistryUrl) {
        out.sourceRegistryUrl = normalized.sourceRegistryUrl;
    }
    if (normalized.firmwareUrl) {
        out.firmwareUrl = normalized.firmwareUrl;
    }
    if (normalized.chip) {
        out.chip = normalized.chip;
    }
    if (normalized.flashAddress) {
        out.flashAddress = normalized.flashAddress;
    }
    if (normalized.flashBaud) {
        out.flashBaud = normalized.flashBaud;
    }
    if (normalized.eraseFlash) {
        out.eraseFlash = normalized.eraseFlash;
    }
    if (normalized.obmpyOptions) {
        out.obmpyOptions = normalized.obmpyOptions;
    }
    if (Object.prototype.hasOwnProperty.call(normalized, 'hideUsbPins')) {
        out.hideUsbPins = Boolean(normalized.hideUsbPins);
    }
    if (Object.prototype.hasOwnProperty.call(normalized, 'hidePsramPins')) {
        out.hidePsramPins = Boolean(normalized.hidePsramPins);
    }
    if (normalized.pinProfile) {
        out.pinProfile = normalized.pinProfile;
    }
    if (Array.isArray(normalized.hiddenPins)) {
        out.hiddenPins = normalized.hiddenPins.slice();
    }
    if (normalized.postUploadDelay) {
        out.postUploadDelay = normalized.postUploadDelay;
    }
    if (normalized.serialConfig) {
        out.serialConfig = normalized.serialConfig;
    }
    if (normalized.programLanguage) {
        out.programLanguage = normalized.programLanguage;
    }
    if (normalized.deviceExtensions) {
        out.deviceExtensions = normalized.deviceExtensions;
    }
    if (normalized.tags) {
        out.tags = normalized.tags;
    }
    if (normalized.learnMore) {
        out.learnMore = normalized.learnMore;
    }
    if (normalized.helpLink) {
        out.helpLink = normalized.helpLink;
    }
    if (normalized.buyUrl) {
        out.buyUrl = normalized.buyUrl;
    }
    if (normalized.iconURL && normalized.iconURL.startsWith('data:')) {
        out.icon = normalized.iconURL;
    } else if (normalized.iconURL && /^https?:\/\//i.test(normalized.iconURL)) {
        out.iconURL = normalized.iconURL;
    }
    if (
        normalized.connectionIconURL &&
        (normalized.connectionIconURL.startsWith('data:') || /^https?:\/\//i.test(normalized.connectionIconURL))
    ) {
        out.connectionIconURL = normalized.connectionIconURL;
    }
    if (
        normalized.connectionSmallIconURL &&
        (normalized.connectionSmallIconURL.startsWith('data:') ||
            /^https?:\/\//i.test(normalized.connectionSmallIconURL))
    ) {
        out.connectionSmallIconURL = normalized.connectionSmallIconURL;
    }

    return out;
};

/**
 * Apply remote override fields onto an existing device descriptor cleanly.
 * @param {object} board - target board object.
 * @param {object} override - override fields from `boards.json`.
 * @returns {object} merged board descriptor.
 */
const applyBoardOverride = (board, override) => {
    if (!board || !override || typeof override !== 'object') {
        return board;
    }
    const merged = Object.assign({}, board, override);
    if (override.esp32S3Options && typeof override.esp32S3Options === 'object') {
        merged.esp32S3Options = Object.assign({}, board.esp32S3Options || {}, override.esp32S3Options);
        if (!override.fqbn) {
            merged.fqbn = buildEsp32S3Fqbn(merged.esp32S3Options);
        }
    }
    if (override.serialConfig && typeof override.serialConfig === 'object') {
        merged.serialConfig = Object.assign({}, board.serialConfig || {}, override.serialConfig);
    }
    if (Array.isArray(override.pnpidList)) {
        merged.pnpidList = override.pnpidList.map(item => String(item).trim()).filter(Boolean);
    }
    if (Array.isArray(override.deviceExtensions)) {
        merged.deviceExtensions = override.deviceExtensions.map(item => String(item).trim()).filter(Boolean);
    }
    if (override.iconURL) {
        merged.iconURL = override.iconURL;
    }
    if (override.connectionIconURL) {
        merged.connectionIconURL = override.connectionIconURL;
    }
    if (override.connectionSmallIconURL) {
        merged.connectionSmallIconURL = override.connectionSmallIconURL;
    }
    ['learnMore', 'helpLink', 'corePackageUrl', 'coreId', 'firmwareUrl', 'chip', 'flashAddress', 'flashBaud', 'type']
        .forEach(field => {
            if (typeof override[field] === 'string') {
                merged[field] = override[field].trim();
            }
        });
    if (Object.prototype.hasOwnProperty.call(override, 'eraseFlash')) {
        merged.eraseFlash = Boolean(override.eraseFlash);
    }
    if (override.obmpyOptions && typeof override.obmpyOptions === 'object') {
        merged.obmpyOptions = Object.assign({}, board.obmpyOptions || {}, override.obmpyOptions);
    }
    const rawOverrideBuy = typeof override.buyUrl === 'string' ? override.buyUrl : override.buyLink;
    if (typeof rawOverrideBuy === 'string') {
        merged.buyUrl = rawOverrideBuy.trim();
    }
    return merged;
};

module.exports = {
    BASE_BOARDS,
    ESP32_S3_FLASH_SIZES,
    ESP32_S3_PSRAM_MODES,
    ESP32_S3_PARTITION_SCHEMES,
    ESP32_S3_USB_MODES,
    ESP32_S3_CDC_ON_BOOT,
    applyBoardOverride,
    buildEsp32S3Fqbn,
    normalizeCustomBoardConfig,
    sanitizeBoardPrefix,
    toSerializableBoardConfig
};
