const translationPatchesByLocale = new Map();
const translationListeners = new Set();

let baseMessagesByLocale = null;
let applyLocalesDispatch = null;
let activeLocaleGetter = () => 'en';

const emitTranslationsChanged = () => {
    translationListeners.forEach(listener => {
        try {
            listener();
        } catch (err) {
            // Keep notifying other subscribers cleanly.
        }
    });
};

/**
 * Subscribe to runtime `host.patchTranslations` updates.
 * @param {Function} listener - callback invoked when translations change or reset.
 * @returns {Function} unsubscribe callback.
 */
const subscribeTranslations = listener => {
    if (typeof listener !== 'function') {
        return () => {};
    }
    translationListeners.add(listener);
    return () => translationListeners.delete(listener);
};

const applyPatchedLocalesToStore = () => {
    if (!baseMessagesByLocale || typeof applyLocalesDispatch !== 'function') {
        return;
    }
    const nextByLocale = {};
    const wildcardPatch = translationPatchesByLocale.get('*') || {};
    const allLocaleKeys = new Set([
        ...Object.keys(baseMessagesByLocale),
        ...Array.from(translationPatchesByLocale.keys()).filter(k => k !== '*')
    ]);

    allLocaleKeys.forEach(loc => {
        const baseDict = baseMessagesByLocale[loc] || baseMessagesByLocale.en || {};
        const exactPatch = translationPatchesByLocale.get(loc) || {};
        nextByLocale[loc] = Object.assign({}, baseDict, wildcardPatch, exactPatch);
    });

    applyLocalesDispatch(nextByLocale);
    emitTranslationsChanged();
};

/**
 * Capture Redux `locales.messagesByLocale` baseline and `setLocales` dispatcher on GUI startup.
 * @param {object} config - `{messagesByLocale, setLocales, getLocale}`.
 */
const initTranslationsBridge = (config = {}) => {
    if (config.messagesByLocale && typeof config.messagesByLocale === 'object' && !baseMessagesByLocale) {
        const snapshot = {};
        Object.keys(config.messagesByLocale).forEach(loc => {
            snapshot[loc] = Object.assign({}, config.messagesByLocale[loc] || {});
        });
        baseMessagesByLocale = snapshot;
    }
    if (typeof config.setLocales === 'function') {
        applyLocalesDispatch = config.setLocales;
    }
    if (typeof config.getLocale === 'function') {
        activeLocaleGetter = config.getLocale;
    }
    if (translationPatchesByLocale.size > 0) {
        applyPatchedLocalesToStore();
    }
};

/**
 * Patch `react-intl` translations dynamically from `myBlockAddon`.
 * Supports `patchTranslations('vi', {'id': 'text'})` or `patchTranslations({vi: {...}, en: {...}, '*': {...}})`.
 * @param {string|object} localeOrMap - target locale key (or `'*'` for all locales) or map of locale -> entries.
 * @param {object} [entries] - message dictionary when first arg is a locale key string.
 * @returns {boolean} true if any entries were applied.
 */
const patchTranslations = (localeOrMap, entries) => {
    let changed = false;
    const mergeLocaleDict = (locKey, dict) => {
        const cleanLoc = String(locKey || '').trim();
        if (!cleanLoc || !dict || typeof dict !== 'object') {
            return;
        }
        const existing = translationPatchesByLocale.get(cleanLoc) || {};
        const next = Object.assign({}, existing);
        Object.keys(dict).forEach(msgId => {
            if (typeof dict[msgId] === 'string') {
                next[msgId] = dict[msgId];
                changed = true;
            }
        });
        translationPatchesByLocale.set(cleanLoc, next);
    };

    if (typeof localeOrMap === 'string') {
        mergeLocaleDict(localeOrMap, entries);
    } else if (localeOrMap && typeof localeOrMap === 'object') {
        Object.keys(localeOrMap).forEach(locKey => {
            mergeLocaleDict(locKey, localeOrMap[locKey]);
        });
    }

    if (changed) {
        applyPatchedLocalesToStore();
    }
    return changed;
};

/**
 * Return merged translation overrides for a specific locale (or active locale if omitted).
 * @param {string} [locale] - locale code.
 * @returns {object} dictionary of patched message IDs.
 */
const getTranslationOverrides = locale => {
    const loc = String(locale || activeLocaleGetter() || 'en');
    const shortLoc = loc.split('-')[0];
    const wildcardPatch = translationPatchesByLocale.get('*') || {};
    const shortPatch = shortLoc === loc ? {} : (translationPatchesByLocale.get(shortLoc) || {});
    const exactPatch = translationPatchesByLocale.get(loc) || {};
    return Object.assign({}, wildcardPatch, shortPatch, exactPatch);
};

/**
 * Reset all OTA translation overrides cleanly back to built-in dictionaries.
 */
const resetTranslations = () => {
    if (translationPatchesByLocale.size === 0) {
        return;
    }
    translationPatchesByLocale.clear();
    if (baseMessagesByLocale && typeof applyLocalesDispatch === 'function') {
        const restored = {};
        Object.keys(baseMessagesByLocale).forEach(loc => {
            restored[loc] = Object.assign({}, baseMessagesByLocale[loc]);
        });
        applyLocalesDispatch(restored);
    }
    emitTranslationsChanged();
};

export {
    getTranslationOverrides,
    initTranslationsBridge,
    patchTranslations,
    resetTranslations,
    subscribeTranslations
};
