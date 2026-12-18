import {ipcRenderer} from 'electron';
import queryString from 'query-string';

const LOCALE_STORAGE_KEY = 'mkeblock.locale';

/**
 * Determine initial application locale:
 * 1. Explicit URL query parameter (`?locale=` or `?lang=`) if supported.
 * 2. Last user-selected locale persisted in ElectronStore / localStorage.
 * 3. Default `'en'` for fresh installs (never overrides with OS language automatically).
 * @param {Array.<string>} supportedLocales - supported locale codes.
 * @returns {string} resolved initial locale code.
 */
const detectLocale = supportedLocales => {
    const allowed = Array.isArray(supportedLocales) ? supportedLocales : ['en'];
    let locale = 'en';

    try {
        const persisted = ipcRenderer.sendSync('get-saved-locale');
        if (typeof persisted === 'string' && allowed.includes(persisted.toLowerCase())) {
            locale = persisted.toLowerCase();
        }
    } catch (err) {
        try {
            const localSaved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
            if (typeof localSaved === 'string' && allowed.includes(localSaved.toLowerCase())) {
                locale = localSaved.toLowerCase();
            }
        } catch (storageErr) {
            // Keep default 'en'.
        }
    }

    const queryParams = queryString.parse(location.search);
    const potentialLocales = [].concat(queryParams.locale, queryParams.lang).filter(Boolean);
    if (!potentialLocales.length) {
        return locale;
    }

    const urlLocale = String(potentialLocales[0]).toLowerCase();
    if (allowed.includes(urlLocale)) {
        return urlLocale;
    }

    return locale;
};

export {
    LOCALE_STORAGE_KEY,
    detectLocale
};
