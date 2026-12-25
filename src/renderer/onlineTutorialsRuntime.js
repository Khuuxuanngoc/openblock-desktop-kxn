import {ipcRenderer} from 'electron';

const onlineDecksMap = {};
const customDecksMap = {};
const deckListeners = new Set();

const SAMPLE_CARD_STATUS = {
    loadingTutorialId: null,
    lastLoadedTutorialId: null,
    error: ''
};
const sampleListeners = new Set();

/**
 * Notify all subscribed tutorial deck consumers that available online tutorials changed.
 */
const emitDecksChanged = () => {
    deckListeners.forEach(listener => {
        try {
            listener(onlineDecksMap);
        } catch (err) {
            // Keep notifying remaining listeners.
        }
    });
};

/**
 * Notify all subscribed sample loader consumers about `.ob` load state changes.
 */
const emitSampleState = () => {
    const snapshot = Object.assign({}, SAMPLE_CARD_STATUS);
    sampleListeners.forEach(listener => {
        try {
            listener(snapshot);
        } catch (err) {
            // Keep notifying remaining listeners.
        }
    });
};

/**
 * Subscribe to updates of loaded online tutorial decks.
 * @param {Function} listener - callback invoked on change.
 * @returns {Function} unsubscribe function.
 */
const subscribeOnlineTutorials = listener => {
    deckListeners.add(listener);
    return () => deckListeners.delete(listener);
};

/**
 * Subscribe to `.ob` sample project loading status changes.
 * @param {Function} listener - callback receiving status snapshot.
 * @returns {Function} unsubscribe function.
 */
const subscribeSampleProjectStatus = listener => {
    sampleListeners.add(listener);
    return () => sampleListeners.delete(listener);
};

/**
 * Pick a localized string from either a plain string or `{vi, en, ...}` map based on active UI locale.
 * @param {string|object|null} value - string or localized dictionary.
 * @param {string} [locale] - active locale string (e.g. 'vi', 'en', 'zh-cn').
 * @returns {string} resolved text string.
 */
const pickLocalizedField = (value, locale = 'en') => {
    if (typeof value === 'string') {
        return value;
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        const normalized = String(locale || 'en').toLowerCase();
        const shortCode = normalized.split(/[-_]/)[0];
        if (typeof value[normalized] === 'string' && value[normalized]) {
            return value[normalized];
        }
        if (typeof value[shortCode] === 'string' && value[shortCode]) {
            return value[shortCode];
        }
        if (typeof value.vi === 'string' && normalized.startsWith('vi')) {
            return value.vi;
        }
        if (typeof value.en === 'string' && value.en) {
            return value.en;
        }
        const first = Object.values(value).find(v => typeof v === 'string' && v);
        return first || '';
    }
    return '';
};

const arrayBufferToBase64 = arrayBuffer => {
    const bytes = new Uint8Array(arrayBuffer);
    const chunkSize = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunkSize) {
        const sub = bytes.subarray(i, i + chunkSize);
        binary += String.fromCharCode.apply(null, sub);
    }
    return window.btoa(binary);
};

/**
 * Decode a base64 string into an ArrayBuffer suitable for `vm.loadProject`.
 * @param {string} base64 - base64-encoded binary content.
 * @returns {ArrayBuffer} decoded byte buffer.
 */
const base64ToArrayBuffer = base64 => {
    const binary = window.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
};

/**
 * Register normalized online tutorials into the shared deck map used by CustomCards.
 * @param {Array.<object>} tutorials - normalized tutorial manifests from main process.
 */
const registerOnlineTutorials = tutorials => {
    if (!Array.isArray(tutorials)) {
        return;
    }
    tutorials.forEach(item => {
        if (item && item.id) {
            onlineDecksMap[item.id] = item;
        }
    });
    emitDecksChanged();
};

/**
 * Replace the local custom tutorials map so created, edited, and deleted `.mket` tutorials stay in sync.
 * @param {Array.<object>} tutorials - custom tutorial manifests from main process.
 */
const registerCustomTutorials = tutorials => {
    Object.keys(customDecksMap).forEach(key => {
        delete customDecksMap[key];
    });
    if (Array.isArray(tutorials)) {
        tutorials.forEach(item => {
            if (item && item.id) {
                customDecksMap[item.id] = item;
            }
        });
    }
    emitDecksChanged();
};

/**
 * Return a merged map of built-in Scratch decks plus online and custom `.mket` tutorial decks.
 * @param {object} baseContent - `state.scratchGui.cards.content`.
 * @returns {object} combined dictionary keyed by deck ID.
 */
const getMergedDeckContent = baseContent => Object.assign(
    {},
    baseContent || {},
    onlineDecksMap,
    customDecksMap
);

/**
 * Download (or load offline cache) a `.ob` sample project and open it inside the active OpenBlock VM.
 * @param {object} params - `{vm, projectUrl, tutorialId, tutorialName, onSetProjectTitle}`.
 * @returns {Promise<object>} load status `{ok, error, fromCache}`.
 */
const loadSampleProjectIntoVm = async ({vm, projectUrl, tutorialId, tutorialName, onSetProjectTitle}) => {
    if (!vm || typeof vm.loadProject !== 'function') {
        return {ok: false, error: 'VM is not ready.'};
    }
    if (!projectUrl) {
        return {ok: false, error: 'Tutorial has no sample project URL (.mkeb / .ob).'};
    }

    SAMPLE_CARD_STATUS.loadingTutorialId = tutorialId || 'sample';
    SAMPLE_CARD_STATUS.error = '';
    emitSampleState();

    try {
        const res = await ipcRenderer.invoke('online-tutorials:load-project', projectUrl, tutorialId);
        if (!res || !res.ok || !res.base64) {
            const errorMsg = (res && res.error) || 'Failed to load sample project.';
            SAMPLE_CARD_STATUS.loadingTutorialId = null;
            SAMPLE_CARD_STATUS.error = errorMsg;
            emitSampleState();
            return {ok: false, error: errorMsg};
        }

        const arrayBuffer = base64ToArrayBuffer(res.base64);
        await vm.loadProject(arrayBuffer);

        if (typeof onSetProjectTitle === 'function') {
            onSetProjectTitle(res.title || tutorialName || 'MKEBlock Tutorial');
        }

        SAMPLE_CARD_STATUS.loadingTutorialId = null;
        SAMPLE_CARD_STATUS.lastLoadedTutorialId = tutorialId || 'sample';
        SAMPLE_CARD_STATUS.error = '';
        emitSampleState();

        return {
            ok: true,
            fromCache: Boolean(res.fromCache)
        };
    } catch (err) {
        const errorMsg = err.message || 'Unable to load sample project file.';
        SAMPLE_CARD_STATUS.loadingTutorialId = null;
        SAMPLE_CARD_STATUS.error = errorMsg;
        emitSampleState();
        return {ok: false, error: errorMsg};
    }
};

export {
    arrayBufferToBase64,
    base64ToArrayBuffer,
    getMergedDeckContent,
    loadSampleProjectIntoVm,
    pickLocalizedField,
    registerCustomTutorials,
    registerOnlineTutorials,
    subscribeOnlineTutorials,
    subscribeSampleProjectStatus
};
