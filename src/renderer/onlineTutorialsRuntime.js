import {ipcRenderer} from 'electron';
import JSZip from 'jszip';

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

        // Pre-validate required device extensions BEFORE calling vm.loadProject() so a missing
        // extension never leaves the workspace half-loaded in a broken Stage/target state.
        try {
            const sampleZip = await JSZip.loadAsync(arrayBuffer);
            const projJsonFile = sampleZip.file('project.json');
            if (projJsonFile) {
                const projJson = JSON.parse(await projJsonFile.async('string'));
                const neededDeviceExts = Array.isArray(projJson && projJson.deviceExtensions) ?
                    projJson.deviceExtensions.filter(Boolean) :
                    [];
                if (neededDeviceExts.length > 0 && vm.extensionManager &&
                    typeof vm.extensionManager.getDeviceExtensionsList === 'function') {
                    const available = await vm.extensionManager.getDeviceExtensionsList();
                    const availableSet = new Set(
                        (Array.isArray(available) ? available : [])
                            .map(item => item && item.extensionId)
                            .filter(Boolean)
                    );
                    const missing = neededDeviceExts.filter(extId =>
                        !availableSet.has(extId) &&
                        !(typeof vm.extensionManager.isDeviceExtensionLoaded === 'function' &&
                            vm.extensionManager.isDeviceExtensionLoaded(extId))
                    );
                    if (missing.length > 0) {
                        const errorMsg = `Missing required extension(s): ${missing.join(', ')}. ` +
                            'Please import/enable the extension in "+ Extensions" first.';
                        SAMPLE_CARD_STATUS.loadingTutorialId = null;
                        SAMPLE_CARD_STATUS.error = errorMsg;
                        emitSampleState();
                        return {ok: false, error: errorMsg};
                    }
                }
            }
        } catch (precheckErr) {
            // Non-zip / malformed project will be reported cleanly by vm.loadProject below.
        }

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
        const errorMsg = (err && err.message) ?
            err.message :
            (typeof err === 'string' && err.trim() ? err : 'Unable to load sample project file.');
        SAMPLE_CARD_STATUS.loadingTutorialId = null;
        SAMPLE_CARD_STATUS.error = errorMsg;
        emitSampleState();
        return {ok: false, error: errorMsg};
    }
};

let deckOpenerFn = null;
let ensureLoadedPromise = null;

const SEQUENCE_TUTORIAL_ID = 'sequence-multitasking-mke01a2';

const BUILTIN_BLOCK_HELP_RULES = [
    {
        id: 'builtin-sequence-intro',
        opcodes: ['event_mkeSequence', 'event_mkeSeqStep'],
        tutorialId: SEQUENCE_TUTORIAL_ID,
        tutorialStep: 0
    },
    {
        id: 'builtin-sequence-until',
        opcodes: ['event_mkeSeqWaitUntil', 'event_mkeSeqStepUntil'],
        tutorialId: SEQUENCE_TUTORIAL_ID,
        tutorialStep: 2
    },
    {
        id: 'builtin-sequence-enter-next',
        opcodes: ['event_mkeOnEnterState', 'event_mkeSeqNextStep'],
        tutorialId: SEQUENCE_TUTORIAL_ID,
        tutorialStep: 3
    },
    {
        id: 'builtin-sequence-control',
        opcodes: ['event_mkeControlSeq'],
        tutorialId: SEQUENCE_TUTORIAL_ID,
        tutorialStep: 4
    }
];

const addonHelpRules = new Map();
const extensionHelpRules = new Map();
let addonRuleSeq = 0;

/**
 * Register the UI callback used to open an in-app tutorial deck (and optionally jump to a step).
 * @param {Function} openerFn - `(deckId, stepIndex) => void`.
 */
const registerDeckOpener = openerFn => {
    deckOpenerFn = typeof openerFn === 'function' ? openerFn : null;
};

/**
 * Ensure online/bundled & custom tutorial catalogs are loaded in memory before activating a deck by ID.
 * @param {string} [targetDeckId] - optional deck ID to check for early hit.
 * @returns {Promise<void>} resolves when catalogs are populated.
 */
const ensureTutorialCatalogsLoaded = async targetDeckId => {
    if (targetDeckId && (onlineDecksMap[targetDeckId] || customDecksMap[targetDeckId])) {
        return;
    }
    if (ensureLoadedPromise) {
        await ensureLoadedPromise;
        return;
    }
    ensureLoadedPromise = (async () => {
        try {
            const [customRes, onlineRes] = await Promise.all([
                ipcRenderer.invoke('custom-tutorials:list').catch(() => null),
                ipcRenderer.invoke('online-tutorials:fetch-registry', null).catch(() => null)
            ]);
            if (customRes && Array.isArray(customRes.tutorials)) {
                registerCustomTutorials(customRes.tutorials);
            }
            if (onlineRes && Array.isArray(onlineRes.tutorials)) {
                registerOnlineTutorials(onlineRes.tutorials);
            }
        } finally {
            ensureLoadedPromise = null;
        }
    })();
    await ensureLoadedPromise;
};

/**
 * Open an in-app tutorial card by ID (loading catalogs first if needed) and navigate to `stepIndex`.
 * @param {string} tutorialId - tutorial deck ID.
 * @param {number} [stepIndex] - 0-based initial step index.
 * @returns {Promise<boolean>} true if deck opener ran.
 */
const openTutorialDeck = async (tutorialId, stepIndex = 0) => {
    const cleanId = String(tutorialId || '').trim();
    if (cleanId) {
        await ensureTutorialCatalogsLoaded(cleanId);
    }
    if (typeof deckOpenerFn === 'function') {
        deckOpenerFn(cleanId, Math.max(0, Number(stepIndex) || 0));
        return true;
    }
    return false;
};

/**
 * Normalize one block-help rule descriptor or `{ [opcode]: info }` map and add it to OTA overrides.
 * Supports:
 * - `registerBlockHelp({opcode, opcodes, prefix, match, tutorialId, tutorialStep, helpUrl, docUrl, hidden})`
 * - `registerBlockHelp('my_opcode', {tutorialId, helpUrl})`
 * - `registerBlockHelp({opcode_a: {...}, opcode_b: {...}})`
 * @param {string|object} ruleOrMap - opcode, single rule object, or opcode -> meta map.
 * @param {object} [maybeMeta] - descriptor when first arg is an opcode string.
 * @returns {Function} unregister callback.
 */
const registerBlockHelp = (ruleOrMap, maybeMeta) => {
    if (!ruleOrMap) {
        return () => {};
    }
    if (typeof ruleOrMap === 'string') {
        const opcode = ruleOrMap.trim();
        if (!opcode || !maybeMeta || typeof maybeMeta !== 'object') {
            return () => {};
        }
        return registerBlockHelp(Object.assign({}, maybeMeta, {
            id: maybeMeta.id || `opcode:${opcode}`,
            opcode
        }));
    }
    if (
        typeof ruleOrMap === 'object' &&
        !Array.isArray(ruleOrMap) &&
        !ruleOrMap.opcode &&
        !ruleOrMap.opcodes &&
        !ruleOrMap.prefix &&
        typeof ruleOrMap.match !== 'function' &&
        !ruleOrMap.id
    ) {
        const unsubs = Object.keys(ruleOrMap).map(opKey => registerBlockHelp(opKey, ruleOrMap[opKey]));
        return () => unsubs.forEach(fn => fn());
    }
    const cleanId = String(ruleOrMap.id || ruleOrMap.opcode || `help_rule_${++addonRuleSeq}`).trim();
    const record = Object.assign({}, ruleOrMap, {
        id: cleanId,
        _order: ++addonRuleSeq
    });
    addonHelpRules.set(cleanId, record);
    return () => {
        addonHelpRules.delete(cleanId);
    };
};

/**
 * Remove a registered OTA block-help rule by ID.
 * @param {string} ruleId - rule identifier.
 * @returns {boolean} true if removed.
 */
const unregisterBlockHelp = ruleId => addonHelpRules.delete(String(ruleId || '').trim());

/**
 * Clear all OTA-registered block-help overrides while preserving built-in MKE and extension defaults.
 */
const clearAddonBlockHelp = () => {
    addonHelpRules.clear();
};

/**
 * Register a block-help rule originating from an installed custom/builder extension.
 * Extension rules have lower precedence than `myBlockAddon` OTA rules and built-in rules,
 * and survive `clearAddonBlockHelp()` reloads.
 * @param {object} rule - `{id, opcode, opcodes, prefix, match, tutorialId, tutorialStep, helpUrl, helpLabel}`.
 */
const registerExtensionBlockHelp = rule => {
    if (!rule || typeof rule !== 'object') {
        return;
    }
    const cleanId = String(rule.id || rule.opcode || rule.prefix || `ext_${addonRuleSeq++}`).trim();
    const record = Object.assign({}, rule, {
        id: cleanId,
        _order: ++addonRuleSeq
    });
    extensionHelpRules.set(cleanId, record);
};

/**
 * Clear all extension-registered block-help rules (e.g. before re-syncing custom extensions).
 */
const clearExtensionBlockHelp = () => {
    extensionHelpRules.clear();
};

/**
 * Inspect currently active block-help rules (OTA overrides, built-in rules, then extension rules).
 * @returns {Array.<object>} rule snapshot.
 */
const getBlockHelpRules = () => Array.from(addonHelpRules.values())
    .concat(BUILTIN_BLOCK_HELP_RULES)
    .concat(Array.from(extensionHelpRules.values()));

const doesRuleMatchBlock = (rule, block, ctx) => {
    if (!rule || !block) {
        return false;
    }
    const opcode = String(block.type || '');
    if (typeof rule.match === 'function') {
        try {
            return Boolean(rule.match(block, ctx));
        } catch (err) {
            return false;
        }
    }
    if (rule.opcode && opcode === String(rule.opcode)) {
        return true;
    }
    if (Array.isArray(rule.opcodes) && rule.opcodes.includes(opcode)) {
        return true;
    }
    if (rule.prefix && opcode.startsWith(String(rule.prefix))) {
        return true;
    }
    return false;
};

const isSafeExternalDocUrl = rawUrl => /^https?:\/\//i.test(String(rawUrl || '').trim());

/**
 * Resolve in-app tutorial & external documentation metadata for a right-clicked workspace block.
 * Priority: `myBlockAddon` overrides -> built-in MKE defaults -> `block.helpUrl` property.
 * @param {object} block - `Blockly.BlockSvg` instance.
 * @param {object} [ctx] - context payload (`{block, blockId, blockType, workspace, locale}`).
 * @returns {{tutorialId: string, tutorialStep: number, helpUrl: string, tutorialLabel: *, helpLabel: *}} info.
 */
const resolveBlockHelp = (block, ctx = {}) => {
    const orderedAddon = Array.from(addonHelpRules.values()).sort((a, b) => {
        const pDiff = (Number(b.priority) || 0) - (Number(a.priority) || 0);
        return pDiff === 0 ? ((b._order || 0) - (a._order || 0)) : pDiff;
    });
    const orderedExt = Array.from(extensionHelpRules.values()).sort((a, b) => {
        const pDiff = (Number(b.priority) || 0) - (Number(a.priority) || 0);
        return pDiff === 0 ? ((b._order || 0) - (a._order || 0)) : pDiff;
    });

    let matched = orderedAddon.find(rule => doesRuleMatchBlock(rule, block, ctx)) || null;
    if (!matched) {
        matched = BUILTIN_BLOCK_HELP_RULES.find(rule => doesRuleMatchBlock(rule, block, ctx)) || null;
    }
    if (!matched) {
        matched = orderedExt.find(rule => doesRuleMatchBlock(rule, block, ctx)) || null;
    }

    if (matched && matched.hidden) {
        return {tutorialId: '', tutorialStep: 0, helpUrl: '', tutorialLabel: null, helpLabel: null};
    }

    let rawBlockHelpUrl = '';
    if (block) {
        try {
            const candidate = typeof block.helpUrl === 'function' ? block.helpUrl() : block.helpUrl;
            if (isSafeExternalDocUrl(candidate)) {
                rawBlockHelpUrl = String(candidate).trim();
            }
        } catch (err) {
            // Ignore custom helpUrl getter errors.
        }
    }

    const explicitHelpUrl = matched ? (matched.helpUrl || matched.docUrl || '') : '';
    const finalHelpUrl = isSafeExternalDocUrl(explicitHelpUrl) ?
        String(explicitHelpUrl).trim() :
        rawBlockHelpUrl;

    return {
        tutorialId: matched && matched.tutorialId ? String(matched.tutorialId).trim() : '',
        tutorialStep: matched && Number.isFinite(Number(matched.tutorialStep)) ?
            Math.max(0, Number(matched.tutorialStep)) :
            0,
        helpUrl: finalHelpUrl,
        tutorialLabel: matched && matched.tutorialLabel ? matched.tutorialLabel : null,
        helpLabel: matched && (matched.helpLabel || matched.docLabel) ?
            (matched.helpLabel || matched.docLabel) :
            null
    };
};

export {
    arrayBufferToBase64,
    base64ToArrayBuffer,
    clearAddonBlockHelp,
    clearExtensionBlockHelp,
    getBlockHelpRules,
    getMergedDeckContent,
    loadSampleProjectIntoVm,
    openTutorialDeck,
    pickLocalizedField,
    registerBlockHelp,
    registerCustomTutorials,
    registerDeckOpener,
    registerExtensionBlockHelp,
    registerOnlineTutorials,
    resolveBlockHelp,
    subscribeOnlineTutorials,
    subscribeSampleProjectStatus,
    unregisterBlockHelp
};
