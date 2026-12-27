/**
 * Pin menu definitions and notes for ESP32-S3 boards across Arduino C++ and MicroPython:
 *  - Standard ESP32-S3 DevKit: exposes all physical GPIO headers (IO0-IO21, IO35-IO48)
 *    with inline notes for Boot/Strapping, USB D-/D+, OPI PSRAM, and UART0 pins.
 *  - MakerEdu ESP32-S3 Plus / N16R8: hides OPI PSRAM (IO35-IO37) and USB (IO19-IO20)
 *    pins that are not broken out on hardware, while exposing IO45-IO48.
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
    {num: 35, note: 'OPI PSRAM', psram: true},
    {num: 36, note: 'OPI PSRAM', psram: true},
    {num: 37, note: 'OPI PSRAM', psram: true},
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

const formatEsp32S3PinItem = entry => ({
    text: entry.note ? `IO${entry.num} (${entry.note})` : `IO${entry.num}`,
    value: String(entry.num)
});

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

const getEsp32S3DigitalPinMenu = ({hideUsbAndPsram = false} = {}) => ESP32_S3_DEVKIT_DIGITAL_PINS
    .filter(entry => !(hideUsbAndPsram && (entry.usb || entry.psram)))
    .map(formatEsp32S3PinItem);

const getEsp32S3AnalogPinMenu = ({hideUsb = false} = {}) => ESP32_S3_DEVKIT_DIGITAL_PINS
    .filter(entry => ESP32_S3_ANALOG_PIN_NUMS.has(entry.num) && !(hideUsb && entry.usb))
    .map(formatEsp32S3PinItem);

const getEsp32S3TouchPinMenu = () => ESP32_S3_DEVKIT_DIGITAL_PINS
    .filter(entry => ESP32_S3_TOUCH_PIN_NUMS.has(entry.num))
    .map(formatEsp32S3PinItem);

const applyEsp32S3ArduinoPinMenus = (categories, deviceId, deviceConfig = null) => {
    if (!Array.isArray(categories)) {
        return categories;
    }
    const hideUsbAndPsram = isMakerEduN16R8Device(deviceId, deviceConfig);
    const digitalMenu = getEsp32S3DigitalPinMenu({hideUsbAndPsram});
    const analogMenu = getEsp32S3AnalogPinMenu({hideUsb: hideUsbAndPsram});
    const touchMenu = getEsp32S3TouchPinMenu();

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
    isMakerEduN16R8Device
};
