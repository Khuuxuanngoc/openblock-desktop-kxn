import saveSvgAsPng from 'openblock-save-svg-as-png';

import {
    buildInteractiveEmbedFragment,
    buildInteractiveEmbedHtmlDocument,
    buildStandaloneSvgDocument,
    sanitizeExportFilename
} from '../common/blockExportFormats';

/**
 * Parse numeric scale factor from `.blocklyBlockCanvas` SVG `transform` attribute.
 * @param {SVGElement} blocklyBlockCanvas - active Blockly canvas group element.
 * @returns {number} resolved zoom scale factor (defaults to 1).
 */
const getCanvasScale = blocklyBlockCanvas => {
    const transform = (blocklyBlockCanvas && blocklyBlockCanvas.getAttribute('transform')) || '';
    const match = transform.match(/scale\(([0-9.+-eE]+)\)/);
    if (match && match[1]) {
        const parsed = parseFloat(match[1]);
        if (Number.isFinite(parsed) && parsed > 0) {
            return parsed;
        }
    }
    return 1;
};

/**
 * Capture the active Blockly workspace blocks as BOTH transparent high-res PNG and crisp vector SVG markup.
 * @param {SVGElement} blocklyBlockCanvas - `.blocklyWorkspace .blocklyBlockCanvas` element.
 * @param {object} [baseOptions] - optional geometry overrides from MenuBar.
 * @returns {Promise<object>} captured `{svgMarkup, svgDataUri, pngDataUri, width, height}`.
 */
const captureWorkspaceVisual = async (blocklyBlockCanvas, baseOptions = {}) => {
    if (!blocklyBlockCanvas || typeof blocklyBlockCanvas.getBBox !== 'function') {
        throw new Error('Blockly workspace canvas is not available.');
    }

    const scale = getCanvasScale(blocklyBlockCanvas);
    const bbox = blocklyBlockCanvas.getBBox();
    const pad = 10;

    const svgOptions = {
        left: Number.isFinite(baseOptions.left) ? baseOptions.left : (bbox.x * scale) - pad,
        top: Number.isFinite(baseOptions.top) ? baseOptions.top : (bbox.y * scale) - pad,
        width: Number.isFinite(baseOptions.width) ? baseOptions.width : (bbox.width * scale) + (pad * 2),
        height: Number.isFinite(baseOptions.height) ? baseOptions.height : (bbox.height * scale) + (pad * 2),
        scale: Number.isFinite(baseOptions.scale) ? baseOptions.scale : (2 / scale),
        encoderOptions: Number.isFinite(baseOptions.encoderOptions) ? baseOptions.encoderOptions : 1
    };

    const prepared = await saveSvgAsPng.prepareSvg(blocklyBlockCanvas, Object.assign({}, svgOptions, {
        responsive: false
    }));
    const svgMarkup = buildStandaloneSvgDocument(prepared.src);
    let svgDataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
    try {
        if (typeof saveSvgAsPng.svgAsDataUri === 'function') {
            svgDataUri = await saveSvgAsPng.svgAsDataUri(blocklyBlockCanvas, svgOptions);
        }
    } catch (err) {
        // Keep utf-8 SVG data URI fallback cleanly.
    }
    const pngDataUri = await saveSvgAsPng.svgAsPngUri(blocklyBlockCanvas, svgOptions);

    return {
        svgMarkup,
        svgDataUri,
        pngDataUri,
        width: Math.round(prepared.width || bbox.width),
        height: Math.round(prepared.height || bbox.height)
    };
};

export {
    buildInteractiveEmbedFragment,
    buildInteractiveEmbedHtmlDocument,
    buildStandaloneSvgDocument,
    captureWorkspaceVisual,
    sanitizeExportFilename
};
