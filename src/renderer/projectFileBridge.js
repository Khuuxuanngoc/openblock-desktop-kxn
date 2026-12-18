const fileListeners = new Set();
const saveNoticeListeners = new Set();

let activeProjectFile = {
    filePath: '',
    title: ''
};

let saveAsHandler = null;
let directSaveHandler = null;
let lastSaveNotice = null;
let saveNoticeTimer = null;

const emitProjectFileChanged = () => {
    const snapshot = Object.assign({}, activeProjectFile);
    fileListeners.forEach(listener => {
        try {
            listener(snapshot);
        } catch (err) {
            // Keep notifying other subscribers cleanly.
        }
    });
};

const emitSaveNotice = notice => {
    lastSaveNotice = notice;
    saveNoticeListeners.forEach(listener => {
        try {
            listener(notice);
        } catch (err) {
            // Keep notifying other subscribers cleanly.
        }
    });
};

/**
 * Return currently tracked `.ob` file path and base title.
 * @returns {{filePath: string, title: string}} active project file info.
 */
const getActiveProjectFile = () => Object.assign({}, activeProjectFile);

/**
 * Record the disk file path and base title of the currently open project.
 * @param {object} info - `{filePath, title}`.
 */
const setActiveProjectFile = (info = {}) => {
    activeProjectFile = {
        filePath: String(info.filePath || '').trim(),
        title: String(info.title || '').trim()
    };
    emitProjectFileChanged();
};

/**
 * Clear tracked disk file path (e.g. when starting a new blank project).
 */
const clearActiveProjectFile = () => {
    if (!activeProjectFile.filePath && !activeProjectFile.title) {
        return;
    }
    activeProjectFile = {filePath: '', title: ''};
    emitProjectFileChanged();
};

/**
 * Subscribe to active project file changes.
 * @param {Function} listener - callback receiving `{filePath, title}`.
 * @returns {Function} unsubscribe function.
 */
const subscribeActiveProjectFile = listener => {
    if (typeof listener !== 'function') {
        return () => {};
    }
    fileListeners.add(listener);
    return () => fileListeners.delete(listener);
};

/**
 * Register callback for triggering Save As dialog on demand.
 * @param {Function|null} handler - save-as trigger callback.
 */
const registerSaveAsHandler = handler => {
    saveAsHandler = typeof handler === 'function' ? handler : null;
};

/**
 * Trigger a Save As dialog using the active SB3Downloader handler.
 */
const triggerSaveAsProject = () => {
    if (typeof saveAsHandler === 'function') {
        saveAsHandler();
    }
};

/**
 * Register callback for triggering direct save (`Ctrl+S` / Save button).
 * @param {Function|null} handler - direct save callback.
 */
const registerDirectSaveHandler = handler => {
    directSaveHandler = typeof handler === 'function' ? handler : null;
};

/**
 * Trigger direct project save using the active SB3Downloader handler.
 */
const triggerDirectSaveProject = () => {
    if (typeof directSaveHandler === 'function') {
        directSaveHandler();
    }
};

/**
 * Emit transient visual feedback whenever a direct `.ob` save/rename completes.
 * @param {object} info - `{fileName, renamedFrom, savedDirect}`.
 */
const notifySaveSuccess = (info = {}) => {
    if (saveNoticeTimer) {
        clearTimeout(saveNoticeTimer);
        saveNoticeTimer = null;
    }
    emitSaveNotice({
        text: info.renamedFrom ? `Renamed & Saved: ${info.fileName}` : `Saved: ${info.fileName}`,
        timestamp: Date.now()
    });
    saveNoticeTimer = setTimeout(() => {
        saveNoticeTimer = null;
        emitSaveNotice(null);
    }, 2800);
};

/**
 * Subscribe to transient project save status notices.
 * @param {Function} listener - callback receiving `{text, timestamp} | null`.
 * @returns {Function} unsubscribe function.
 */
const subscribeSaveNotice = listener => {
    if (typeof listener !== 'function') {
        return () => {};
    }
    saveNoticeListeners.add(listener);
    if (lastSaveNotice) {
        listener(lastSaveNotice);
    }
    return () => saveNoticeListeners.delete(listener);
};

export {
    clearActiveProjectFile,
    getActiveProjectFile,
    notifySaveSuccess,
    registerDirectSaveHandler,
    registerSaveAsHandler,
    setActiveProjectFile,
    subscribeActiveProjectFile,
    subscribeSaveNotice,
    triggerDirectSaveProject,
    triggerSaveAsProject
};
