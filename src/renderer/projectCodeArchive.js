import JSZip from 'jszip';

const CODE_ARCHIVE_ENTRY = 'mkeblock-code.json';

/**
 * Attach unlocked manual code-editor contents (`mkeblock-code.json`) inside an `.mkeb`/`.ob` zip archive
 * so custom typed/pasted code survives saving and re-opening the project.
 * Leaves locked (block-generated) projects unchanged.
 * @param {ArrayBuffer|Uint8Array} archiveBuffer - raw SB3/OB zip bytes produced by `vm.saveProjectSb3()`.
 * @param {object} codeState - `{isCodeEditorLocked: boolean, codeEditorValue: string}`.
 * @returns {Promise<Uint8Array>} updated (or original) project archive bytes.
 */
const attachUnlockedCodeToProjectArchive = async (archiveBuffer, codeState = {}) => {
    const rawBytes = archiveBuffer instanceof Uint8Array ? archiveBuffer : new Uint8Array(archiveBuffer);
    if (codeState.isCodeEditorLocked !== false) {
        return rawBytes;
    }
    const zip = await JSZip.loadAsync(rawBytes);
    const payload = {
        version: 1,
        isCodeEditorLocked: false,
        codeEditorValue: String(codeState.codeEditorValue || '')
    };
    zip.file(CODE_ARCHIVE_ENTRY, JSON.stringify(payload, null, 2));
    return zip.generateAsync({
        type: 'uint8array',
        compression: 'DEFLATE'
    });
};

/**
 * Read saved unlocked manual code metadata (`mkeblock-code.json`) from an `.mkeb`/`.ob` archive if present.
 * @param {ArrayBuffer|Uint8Array} archiveData - raw project file bytes.
 * @returns {Promise<?{isCodeEditorLocked: boolean, codeEditorValue: string}>} restored metadata or null.
 */
const extractUnlockedCodeFromProjectArchive = async archiveData => {
    if (!archiveData) {
        return null;
    }
    try {
        const zip = await JSZip.loadAsync(archiveData);
        const entry = zip.file(CODE_ARCHIVE_ENTRY);
        if (!entry) {
            return null;
        }
        const rawText = await entry.async('string');
        const parsed = JSON.parse(rawText);
        if (!parsed || typeof parsed !== 'object' || parsed.isCodeEditorLocked !== false) {
            return null;
        }
        return {
            isCodeEditorLocked: false,
            codeEditorValue: typeof parsed.codeEditorValue === 'string' ? parsed.codeEditorValue : ''
        };
    } catch (err) {
        return null;
    }
};

/**
 * Apply (or clear) restored unlocked code-editor state cleanly after `vm.loadProject()` finishes.
 * Ensures a newly loaded block-only project locks the editor again, while an unlocked custom-code project
 * restores both its unlocked padlock state and exact code text.
 * @param {object} handlers - `{getIsCodeEditorLocked, setCodeEditorValue, toggleCodeEditorLock}`.
 * @param {?{isCodeEditorLocked: boolean, codeEditorValue: string}} savedCodeMeta - parsed archive metadata.
 */
const applyRestoredCodeState = (handlers = {}, savedCodeMeta = null) => {
    const {
        getIsCodeEditorLocked,
        setCodeEditorValue,
        toggleCodeEditorLock
    } = handlers;
    const isCurrentlyLocked = typeof getIsCodeEditorLocked === 'function' ?
        Boolean(getIsCodeEditorLocked()) :
        true;

    if (!savedCodeMeta || savedCodeMeta.isCodeEditorLocked !== false) {
        if (!isCurrentlyLocked && typeof toggleCodeEditorLock === 'function') {
            toggleCodeEditorLock();
        }
        return;
    }

    if (isCurrentlyLocked && typeof toggleCodeEditorLock === 'function') {
        toggleCodeEditorLock();
    }
    if (typeof setCodeEditorValue === 'function') {
        setCodeEditorValue(savedCodeMeta.codeEditorValue);
        const scheduleReapply = typeof requestAnimationFrame === 'function' ?
            requestAnimationFrame :
            fn => setTimeout(fn, 0);
        scheduleReapply(() => {
            setCodeEditorValue(savedCodeMeta.codeEditorValue);
        });
    }
};

export {
    CODE_ARCHIVE_ENTRY,
    applyRestoredCodeState,
    attachUnlockedCodeToProjectArchive,
    extractUnlockedCodeFromProjectArchive
};
