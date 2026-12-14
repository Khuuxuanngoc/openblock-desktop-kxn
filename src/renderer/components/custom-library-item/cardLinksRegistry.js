const deviceBuyUrls = new Map();
const extensionBuyUrls = new Map();

/**
 * Register external `buyUrl` values for devices or extensions so library cards can display Buy links
 * even when upstream `LibraryComponent` omits custom props.
 * @param {'device'|'extension'} kind - item category.
 * @param {Array.<object>} items - device or extension descriptors.
 */
const registerCardBuyUrls = (kind, items) => {
    const targetMap = kind === 'device' ? deviceBuyUrls : extensionBuyUrls;
    targetMap.clear();
    if (!Array.isArray(items)) {
        return;
    }
    items.forEach(item => {
        if (!item || typeof item !== 'object') {
            return;
        }
        const key = kind === 'device' ? item.deviceId : item.extensionId;
        const buyUrl = String(item.buyUrl || item.buyLink || '').trim();
        if (key && buyUrl) {
            targetMap.set(key, buyUrl);
        }
    });
};

/**
 * Look up the registered `buyUrl` for a rendered LibraryItem card.
 * @param {?string} deviceId - device identifier if rendering a device card.
 * @param {?string} extensionId - extension identifier if rendering an extension card.
 * @returns {string} buy URL or empty string.
 */
const getCardBuyUrl = (deviceId, extensionId) => {
    if (deviceId && deviceBuyUrls.has(deviceId)) {
        return deviceBuyUrls.get(deviceId);
    }
    if (extensionId && extensionBuyUrls.has(extensionId)) {
        return extensionBuyUrls.get(extensionId);
    }
    return '';
};

export {
    getCardBuyUrl,
    registerCardBuyUrls
};
