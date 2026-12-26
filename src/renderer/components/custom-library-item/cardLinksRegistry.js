import {resolveDeveloperAttribution} from '../../../common/developerAttribution';

const deviceBuyUrls = new Map();
const extensionBuyUrls = new Map();
const deviceDeveloperMeta = new Map();
const extensionDeveloperMeta = new Map();

/**
 * Register external `buyUrl` and developer attribution metadata for devices or extensions so
 * LibraryItem cards render Buy links and mBlock5-style Author tooltips even when upstream
 * `LibraryComponent` omits custom props.
 * @param {'device'|'extension'} kind - item category.
 * @param {Array.<object>} items - device or extension descriptors.
 * @param {string} [locale] - active UI locale.
 */
const registerCardBuyUrls = (kind, items, locale = 'en') => {
    const targetBuyMap = kind === 'device' ? deviceBuyUrls : extensionBuyUrls;
    const targetDevMap = kind === 'device' ? deviceDeveloperMeta : extensionDeveloperMeta;
    targetBuyMap.clear();
    targetDevMap.clear();
    if (!Array.isArray(items)) {
        return;
    }
    items.forEach(item => {
        if (!item || typeof item !== 'object') {
            return;
        }
        const key = kind === 'device' ? item.deviceId : item.extensionId;
        if (!key) {
            return;
        }
        const buyUrl = String(item.buyUrl || item.buyLink || '').trim();
        if (buyUrl) {
            targetBuyMap.set(key, buyUrl);
        }
        targetDevMap.set(key, resolveDeveloperAttribution(item, kind, locale));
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

/**
 * Look up resolved developer attribution metadata (`origin`, `displayAuthor`, `tooltipText`) for a card.
 * @param {?string} deviceId - device identifier if rendering a device card.
 * @param {?string} extensionId - extension identifier if rendering an extension card.
 * @returns {?{origin: string, displayAuthor: string, tooltipText: string}} resolved metadata or null.
 */
const getCardDeveloperMeta = (deviceId, extensionId) => {
    if (deviceId && deviceDeveloperMeta.has(deviceId)) {
        return deviceDeveloperMeta.get(deviceId);
    }
    if (extensionId && extensionDeveloperMeta.has(extensionId)) {
        return extensionDeveloperMeta.get(extensionId);
    }
    return null;
};

export {
    getCardBuyUrl,
    getCardDeveloperMeta,
    registerCardBuyUrls
};
