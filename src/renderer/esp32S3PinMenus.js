/**
 * Pin menu definitions and notes for ESP32-S3 boards across Arduino C++ and MicroPython:
 *  - Standard ESP32-S3 DevKit: exposes physical GPIO headers (IO0-IO21, IO35-IO48)
 *    and automatically adapts IO35-IO37 notes based on `esp32S3Options.psram`:
 *      * `opi` (e.g. N16R8): marks IO35-IO37 as `(OPI PSRAM)` (or hides them if configured)
 *      * `disabled` / `qspi` (e.g. N4 / N8 / N16 DevKit): exposes IO35-IO37 as free GPIOs
 *  - MakerEdu ESP32-S3 Plus / N16R8 (or custom boards with `hideUsbPins` / `hidePsramPins`):
 *    hides IO19-IO20 (USB) and IO35-IO37 (OPI PSRAM), while exposing IO45-IO48.
 */

const ESP32_S3_DEVKIT_DIGITAL_PINS = [
    {num: 0, note: 'Boot/Strap'},
    {num: 1},
    {num: 2},
    {num: 3, note: 'Strap'},
    {num: 4},
    {num: 5},
    {num: 6},
    {num: 7},
    {num: 8},
    {num: 9},
    {num: 10},
    {num: 11},
    {num: 12},
    {num: 13},
    {num: 14},
    {num: 15},
    {num: 16},
    {num: 17},
    {num: 18},
    {num: 19, note: 'USB D-', usb: true},
    {num: 20, note: 'USB D+', usb: true},
    {num: 21},
    {num: 35, opiPsramNote: 'OPI PSRAM', psram: true},
    {num: 36, opiPsramNote: 'OPI PSRAM', psram: true},
    {num: 37, opiPsramNote: 'OPI PSRAM', psram: true},
    {num: 38},
    {num: 39},
    {num: 40},
    {num: 41},
    {num: 42},
    {num: 43, note: 'UART0 TX'},
    {num: 44, note: 'UART0 RX'},
    {num: 45, note: 'Strap'},
    {num: 46, note: 'Strap'},
    {num: 47},
    {num: 48}
];

const ESP32_S3_ANALOG_PIN_NUMS = new Set([
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    11, 12, 13, 14, 15, 16, 17, 18, 19, 20
]);

const ESP32_S3_TOUCH_PIN_NUMS = new Set([
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    11, 12, 13, 14
]);

const isMakerEduN16R8Device = (deviceId = '', deviceConfig = null) => {
    const idStr = String(deviceId || '').trim();
    const cfgId = deviceConfig && deviceConfig.id ? String(deviceConfig.id).trim() : '';
    const profile = deviceConfig && deviceConfig.pinProfile ? String(deviceConfig.pinProfile).trim() : '';
    return profile === 'makeredu_n16r8' ||
        idStr.startsWith('makerEduEsp32S3Plus') ||
        idStr.startsWith('makerEduEsp32S3MP') ||
        cfgId === 'makerEduEsp32S3Plus' ||
        cfgId === 'makerEduEsp32S3MP';
};

const isEsp32S3Device = (deviceId = '', deviceConfig = null) => {
    const idStr = String(deviceId || '').toLowerCase();
    const chip = deviceConfig && deviceConfig.chip ? String(deviceConfig.chip).toLowerCase() : '';
    const base = deviceConfig && deviceConfig.baseBoard ? String(deviceConfig.baseBoard).toLowerCase() : '';
    return chip === 'esp32s3' ||
        base.includes('esp32s3') ||
        idStr.includes('esp32s3');
};

const resolveEsp32S3PinOptions = (deviceId = '', deviceConfig = null) => {
    const isMakerEduN16R8 = isMakerEduN16R8Device(deviceId, deviceConfig);
    const psramMode = deviceConfig && deviceConfig.esp32S3Options && deviceConfig.esp32S3Options.psram ?
        String(deviceConfig.esp32S3Options.psram)
            .trim()
            .toLowerCase() :
        'opi';
    const hasOpiPsram = isMakerEduN16R8 || psramMode === 'opi';
    const hideUsb = Boolean(
        isMakerEduN16R8 || (deviceConfig && deviceConfig.hideUsbPins === true)
    );
    const hidePsram = Boolean(
        isMakerEduN16R8 || (deviceConfig && deviceConfig.hidePsramPins === true)
    );
    const hiddenSet = new Set(
        Array.isArray(deviceConfig && deviceConfig.hiddenPins) ?
            deviceConfig.hiddenPins.map(n => Number(n)).filter(Number.isFinite) :
            []
    );
    return {
        hideUsb,
        hidePsram,
        hasOpiPsram,
        hiddenSet
    };
};

const formatEsp32S3PinItem = (entry, {hasOpiPsram = true} = {}) => {
    const note = entry.note || (hasOpiPsram ? entry.opiPsramNote : '');
    return {
        text: note ? `IO${entry.num} (${note})` : `IO${entry.num}`,
        value: String(entry.num)
    };
};

const getEsp32S3DigitalPinMenu = ({
    hideUsbAndPsram = false,
    hideUsb = hideUsbAndPsram,
    hidePsram = hideUsbAndPsram,
    hasOpiPsram = true,
    hiddenSet = null
} = {}) => ESP32_S3_DEVKIT_DIGITAL_PINS
    .filter(entry => !(hideUsb && entry.usb) &&
        !(hidePsram && entry.psram) &&
        !(hiddenSet && hiddenSet.has(entry.num)))
    .map(entry => formatEsp32S3PinItem(entry, {hasOpiPsram}));

const getEsp32S3AnalogPinMenu = ({
    hideUsb = false,
    hiddenSet = null
} = {}) => ESP32_S3_DEVKIT_DIGITAL_PINS
    .filter(entry => ESP32_S3_ANALOG_PIN_NUMS.has(entry.num) &&
        !(hideUsb && entry.usb) &&
        !(hiddenSet && hiddenSet.has(entry.num)))
    .map(entry => formatEsp32S3PinItem(entry));

const getEsp32S3TouchPinMenu = ({hiddenSet = null} = {}) => ESP32_S3_DEVKIT_DIGITAL_PINS
    .filter(entry => ESP32_S3_TOUCH_PIN_NUMS.has(entry.num) && !(hiddenSet && hiddenSet.has(entry.num)))
    .map(entry => formatEsp32S3PinItem(entry));

const applyEsp32S3ArduinoPinMenus = (categories, deviceId, deviceConfig = null) => {
    if (!Array.isArray(categories)) {
        return categories;
    }
    const opts = resolveEsp32S3PinOptions(deviceId, deviceConfig);
    const digitalMenu = getEsp32S3DigitalPinMenu(opts);
    const analogMenu = getEsp32S3AnalogPinMenu(opts);
    const touchMenu = getEsp32S3TouchPinMenu(opts);

    return categories.map(cat => {
        if (!cat || cat.id !== 'pins' || !cat.menus) {
            return cat;
        }
        const nextMenus = Object.assign({}, cat.menus);
        if (nextMenus.pins) {
            nextMenus.pins = Object.assign({}, nextMenus.pins, {items: digitalMenu});
        }
        if (nextMenus.analogPins) {
            nextMenus.analogPins = Object.assign({}, nextMenus.analogPins, {items: analogMenu});
        }
        if (nextMenus.touchPins) {
            nextMenus.touchPins = Object.assign({}, nextMenus.touchPins, {items: touchMenu});
        }
        return Object.assign({}, cat, {menus: nextMenus});
    });
};

export {
    ESP32_S3_DEVKIT_DIGITAL_PINS,
    applyEsp32S3ArduinoPinMenus,
    getEsp32S3AnalogPinMenu,
    getEsp32S3DigitalPinMenu,
    getEsp32S3TouchPinMenu,
    isEsp32S3Device,
    isMakerEduN16R8Device,
    resolveEsp32S3PinOptions
};
