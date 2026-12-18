const realSaveSvgAsPng = require('openblock-save-svg-as-png');

const exportRequestListeners = new Set();

/**
 * Subscribe the renderer's BlockExportModal controller to MenuBar Screenshot/Export triggers.
 * @param {Function} listener - callback invoked with `{element, fileName, options}`.
 * @returns {Function} unsubscribe callback.
 */
const subscribeBlockExportRequests = listener => {
    exportRequestListeners.add(listener);
    return () => exportRequestListeners.delete(listener);
};

/**
 * Resolve the active Blockly workspace block canvas (covering both Board and Sprite modes).
 * @param {SVGElement} fallbackEl - canvas node passed from MenuBar.
 * @returns {SVGElement} resolved Blockly `.blocklyBlockCanvas` element.
 */
const resolveActiveBlockCanvas = fallbackEl => {
    try {
        const host = typeof window === 'undefined' ? null : window.MKEBlockAddonHost;
        const ScratchBlocks = host && typeof host.getScratchBlocks === 'function' ? host.getScratchBlocks() : null;
        const mainWs = ScratchBlocks && typeof ScratchBlocks.getMainWorkspace === 'function' ?
            ScratchBlocks.getMainWorkspace() :
            null;
        const wsCanvas = mainWs && typeof mainWs.getCanvas === 'function' ? mainWs.getCanvas() : null;
        if (wsCanvas && typeof wsCanvas.getBBox === 'function') {
            const box = wsCanvas.getBBox();
            if (box && box.width > 0 && box.height > 0) {
                return wsCanvas;
            }
        }
    } catch (err) {
        // Fallback to selector element passed by MenuBar.
    }
    return fallbackEl;
};

/**
 * Intercept MenuBar's `saveSvgAsPng.saveSvgAsPng(...)` call to open MKEBlock's unified
 * Export & Web Embed modal (supporting PNG, Vector SVG for PDF, and Interactive HTML Web Embed).
 * Falls back to immediate PNG download if no modal subscriber is mounted.
 * @param {SVGElement} element - target Blockly SVG element.
 * @param {string} fileName - suggested filename from MenuBar.
 * @param {object} options - bounding-box and scale options computed by MenuBar.
 * @returns {Promise} resolution promise once handled.
 */
const saveSvgAsPngOverride = (element, fileName, options) => {
    const isSingleBlock = Boolean(options && options.isSingleBlockCapture);
    const activeElement = isSingleBlock ? element : resolveActiveBlockCanvas(element);
    if (exportRequestListeners.size > 0) {
        exportRequestListeners.forEach(listener => {
            try {
                listener({element: activeElement, fileName, options});
            } catch (err) {
                // Keep notifying other subscribers if any.
            }
        });
        return Promise.resolve();
    }
    return realSaveSvgAsPng.saveSvgAsPng(activeElement, fileName, options);
};

module.exports = Object.assign({}, realSaveSvgAsPng, {
    default: Object.assign({}, realSaveSvgAsPng.default || realSaveSvgAsPng, {
        saveSvgAsPng: saveSvgAsPngOverride
    }),
    saveSvgAsPng: saveSvgAsPngOverride,
    subscribeBlockExportRequests
});
