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
 * Intercept MenuBar's `saveSvgAsPng.saveSvgAsPng(...)` call to open MKEBlock's unified
 * Export & Web Embed modal (supporting PNG, Vector SVG for PDF, and Interactive HTML Web Embed).
 * Falls back to immediate PNG download if no modal subscriber is mounted.
 * @param {SVGElement} element - target Blockly SVG element.
 * @param {string} fileName - suggested filename from MenuBar.
 * @param {object} options - bounding-box and scale options computed by MenuBar.
 * @returns {Promise} resolution promise once handled.
 */
const saveSvgAsPngOverride = (element, fileName, options) => {
    if (exportRequestListeners.size > 0) {
        exportRequestListeners.forEach(listener => {
            try {
                listener({element, fileName, options});
            } catch (err) {
                // Keep notifying other subscribers if any.
            }
        });
        return Promise.resolve();
    }
    return realSaveSvgAsPng.saveSvgAsPng(element, fileName, options);
};

module.exports = Object.assign({}, realSaveSvgAsPng, {
    default: Object.assign({}, realSaveSvgAsPng.default || realSaveSvgAsPng, {
        saveSvgAsPng: saveSvgAsPngOverride
    }),
    saveSvgAsPng: saveSvgAsPngOverride,
    subscribeBlockExportRequests
});
