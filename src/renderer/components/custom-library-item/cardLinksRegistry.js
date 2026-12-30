import {resolveDeveloperAttribution} from '../../../common/developerAttribution';
import {openTutorialDeck} from '../../onlineTutorialsRuntime';

const deviceBuyUrls = new Map();
const extensionBuyUrls = new Map();
const deviceDeveloperMeta = new Map();
const extensionDeveloperMeta = new Map();
const deviceTutorialIds = new Map();
const extensionTutorialIds = new Map();

let cardTutorialCloseFn = null;

/**
 * Register a callback (e.g. close Extension Library modal) to run before opening an extension card's tutorial.
 * @param {?Function} closeFn - callback closing the active library modal.
 */
const registerCardTutorialCloser = closeFn => {
    cardTutorialCloseFn = typeof closeFn === 'function' ? closeFn : null;
};

/**
 * Open a tutorial deck from a library card button and close the parent library modal if registered.
 * @param {string} tutorialId - linked tutorial identifier.
 */
const openExtensionCardTutorial = tutorialId => {
    const cleanId = String(tutorialId || '').trim();
    if (!cleanId) {
        return;
    }
    if (cardTutorialCloseFn) {
        try {
            cardTutorialCloseFn();
        } catch (err) {
            // Ignore close failures.
        }
    }
    openTutorialDeck(cleanId, 0);
};

/**
 * Register external `buyUrl`, `tutorialId`, and developer attribution metadata for devices or extensions so
 * LibraryItem cards render Buy/Tutorial links and mBlock5-style Author tooltips even when upstream
 * `LibraryComponent` omits custom props.
 * @param {'device'|'extension'} kind - item category.
 * @param {Array.<object>} items - device or extension descriptors.
 * @param {string} [locale] - active UI locale.
 */
const registerCardBuyUrls = (kind, items, locale = 'en') => {
    const targetBuyMap = kind === 'device' ? deviceBuyUrls : extensionBuyUrls;
    const targetDevMap = kind === 'device' ? deviceDeveloperMeta : extensionDeveloperMeta;
    const targetTutMap = kind === 'device' ? deviceTutorialIds : extensionTutorialIds;
    targetBuyMap.clear();
    targetDevMap.clear();
    targetTutMap.clear();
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
        const tutId = typeof item.tutorialId === 'string' ? item.tutorialId.trim() : '';
        if (tutId) {
            targetTutMap.set(key, tutId);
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
 * Look up the registered `tutorialId` for a rendered LibraryItem card.
 * @param {?string} deviceId - device identifier if rendering a device card.
 * @param {?string} extensionId - extension identifier if rendering an extension card.
 * @returns {string} linked tutorialId or empty string.
 */
const getCardTutorialId = (deviceId, extensionId) => {
    if (deviceId && deviceTutorialIds.has(deviceId)) {
        return deviceTutorialIds.get(deviceId);
    }
    if (extensionId && extensionTutorialIds.has(extensionId)) {
        return extensionTutorialIds.get(extensionId);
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
    getCardTutorialId,
    openExtensionCardTutorial,
    registerCardBuyUrls,
    registerCardTutorialCloser
};
