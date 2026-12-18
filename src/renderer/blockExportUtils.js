import {
    buildInteractiveEmbedFragment,
    buildInteractiveEmbedHtmlDocument,
    buildStandaloneSvgDocument,
    sanitizeExportFilename
} from '../common/blockExportFormats';

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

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
 * Collect CSS rules from active stylesheets that apply to elements inside `rootEl`.
 * @param {Element} rootEl - cloned SVG root or canvas element.
 * @returns {string} concatenated CSS text.
 */
const collectMatchingBlocklyCss = rootEl => {
    if (typeof document === 'undefined' || !document.styleSheets) {
        return '';
    }
    const rulesOut = [];
    Array.from(document.styleSheets).forEach(sheet => {
        let cssRules;
        try {
            cssRules = sheet.cssRules;
        } catch (err) {
            return;
        }
        if (!cssRules) {
            return;
        }
        Array.from(cssRules).forEach(rule => {
            if (!rule || typeof rule.style === 'undefined' || !rule.selectorText) {
                return;
            }
            try {
                if (rootEl.querySelector(rule.selectorText)) {
                    rulesOut.push(`${rule.selectorText} { ${rule.style.cssText} }`);
                }
            } catch (err) {
                // Ignore pseudo/unsupported selectors silently.
            }
        });
    });
    return rulesOut.join('\n');
};

/**
 * Rasterize non-PNG `<image>` icons on a cloned SVG subtree without mutating the live workspace DOM.
 * @param {Element} clonedRoot - cloned `<g>` or `<svg>` subtree.
 * @returns {Promise<void>} resolves once all icons are processed.
 */
const inlineClonedImages = clonedRoot => {
    if (typeof document === 'undefined' || typeof Image === 'undefined') {
        return Promise.resolve();
    }
    const images = Array.from(clonedRoot.querySelectorAll('image'));
    return Promise.all(images.map(imageEl => {
        const href = imageEl.getAttributeNS(XLINK_NS, 'href') || imageEl.getAttribute('href') || '';
        if (!href || /^data:image\/(png|jpeg|jpg|webp);/i.test(href)) {
            return Promise.resolve();
        }
        return new Promise(resolve => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                try {
                    const attrW = parseFloat(imageEl.getAttribute('width'));
                    const attrH = parseFloat(imageEl.getAttribute('height'));
                    const w = Math.max(1, Math.round(
                        (Number.isFinite(attrW) && attrW > 0 ? attrW : 0) ||
                        img.naturalWidth ||
                        img.width ||
                        24
                    ));
                    const h = Math.max(1, Math.round(
                        (Number.isFinite(attrH) && attrH > 0 ? attrH : 0) ||
                        img.naturalHeight ||
                        img.height ||
                        24
                    ));
                    const canvas = document.createElement('canvas');
                    canvas.width = w * 2;
                    canvas.height = h * 2;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                    const pngUri = canvas.toDataURL('image/png');
                    imageEl.setAttributeNS(XLINK_NS, 'xlink:href', pngUri);
                    imageEl.setAttribute('href', pngUri);
                } catch (err) {
                    // Preserve original href if canvas tainting occurs.
                }
                resolve();
            };
            img.onerror = () => resolve();
            img.src = href;
        });
    }));
};

/**
 * Encode a UTF-8 SVG document as a base64 `data:image/svg+xml` URI safe for `<img src>` and `<canvas>`.
 * @param {string} svgText - standalone XML `<svg>` string.
 * @returns {string} base64 SVG data URI.
 */
const encodeSvgBase64Uri = svgText => {
    const bytes = encodeURIComponent(String(svgText || '')).replace(
        /%([0-9A-F]{2})/g,
        (match, hex) => String.fromCharCode(parseInt(hex, 16))
    );
    return `data:image/svg+xml;base64,${window.btoa(bytes)}`;
};

/**
 * Render an SVG data URI onto a 2x transparent HTML5 `<canvas>` and return a PNG data URI.
 * @param {string} svgDataUri - SVG data URI.
 * @param {number} width - target CSS pixel width.
 * @param {number} height - target CSS pixel height.
 * @returns {Promise<string>} transparent 2x PNG data URI.
 */
const rasterizeSvgToPngUri = (svgDataUri, width, height) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
        try {
            const scaleFactor = 2;
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(width * scaleFactor));
            canvas.height = Math.max(1, Math.round(height * scaleFactor));
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/png', 1.0));
        } catch (err) {
            reject(err);
        }
    };
    img.onerror = () => reject(new Error('Failed to render workspace blocks SVG into PNG preview.'));
    img.src = svgDataUri;
});

/**
 * Strip transient selection/dragging highlight classes from a cloned SVG subtree.
 * @param {Element} rootEl - cloned SVG group element.
 */
const stripTransientBlockClasses = rootEl => {
    if (!rootEl) {
        return;
    }
    const stripNode = node => {
        if (node && node.classList) {
            node.classList.remove('blocklySelected', 'blocklyDragging');
        }
    };
    stripNode(rootEl);
    if (typeof rootEl.querySelectorAll === 'function') {
        rootEl.querySelectorAll('.blocklySelected, .blocklyDragging').forEach(stripNode);
    }
};

/**
 * Remove excluded Blockly block subtrees (by `data-id`) from a cloned SVG node.
 * Used by single-block capture (Option A) to omit trailing blocks attached below.
 * @param {Element} rootEl - cloned block or canvas SVG group.
 * @param {Array<string>} excludeBlockIds - block IDs whose `<g data-id="...">` subtrees should be removed.
 */
const removeExcludedBlockSubtrees = (rootEl, excludeBlockIds) => {
    if (!rootEl || !Array.isArray(excludeBlockIds) || excludeBlockIds.length === 0) {
        return;
    }
    const excludeSet = new Set(excludeBlockIds.map(id => String(id)));
    const taggedNodes = typeof rootEl.querySelectorAll === 'function' ?
        Array.from(rootEl.querySelectorAll('[data-id]')) :
        [];
    taggedNodes.forEach(node => {
        const nodeId = node.getAttribute('data-id');
        if (nodeId && excludeSet.has(nodeId) && node.parentNode) {
            node.parentNode.removeChild(node);
        }
    });
};

/**
 * Measure the tight local bounding box of an offscreen cloned canvas group using live document CSS.
 * @param {Element} canvasGroup - cloned `.blocklyBlockCanvas` group element.
 * @param {SVGElement} fallbackEl - original live SVG element if offscreen measurement returns empty.
 * @returns {{x: number, y: number, width: number, height: number}} bounding box.
 */
const measureClonedBBox = (canvasGroup, fallbackEl) => {
    if (typeof document !== 'undefined' && document.body && typeof document.createElementNS === 'function') {
        const measureSvg = document.createElementNS(SVG_NS, 'svg');
        measureSvg.setAttribute('class', 'blocklySvg');
        measureSvg.setAttribute(
            'style',
            'position:fixed;left:-99999px;top:-99999px;overflow:visible;visibility:hidden;pointer-events:none;'
        );
        measureSvg.appendChild(canvasGroup);
        try {
            document.body.appendChild(measureSvg);
            const box = canvasGroup.getBBox();
            if (box && box.width > 0 && box.height > 0) {
                return {
                    x: box.x,
                    y: box.y,
                    width: box.width,
                    height: box.height
                };
            }
        } catch (err) {
            // Fall through to live element bounding box.
        } finally {
            if (measureSvg.parentNode) {
                measureSvg.parentNode.removeChild(measureSvg);
            }
            if (canvasGroup.parentNode === measureSvg) {
                measureSvg.removeChild(canvasGroup);
            }
        }
    }
    const fallbackBox = fallbackEl.getBBox();
    return {
        x: fallbackBox.x,
        y: fallbackBox.y,
        width: fallbackBox.width,
        height: fallbackBox.height
    };
};

/**
 * Capture a Blockly workspace canvas OR an individual block subtree (`block.getSvgRoot()`)
 * as BOTH transparent 2x PNG and crisp vector SVG markup.
 * Works identically across Board and Sprite workspaces by normalizing directly from `getBBox()`
 * and cloning `<defs>` + icons without mutating the live Blockly DOM.
 * @param {SVGElement} targetElement - `.blocklyBlockCanvas` or a single block `<g class="blocklyDraggable">`.
 * @param {object} [options] - optional capture configuration (`excludeBlockIds`).
 * @returns {Promise<object>} captured `{svgMarkup, svgDataUri, pngDataUri, width, height}`.
 */
const captureWorkspaceVisual = async (targetElement, options = {}) => {
    if (!targetElement || typeof targetElement.getBBox !== 'function') {
        throw new Error('Blockly workspace canvas is not available.');
    }

    const excludeBlockIds = Array.isArray(options && options.excludeBlockIds) ?
        options.excludeBlockIds.filter(Boolean) :
        [];

    const clonedTarget = targetElement.cloneNode(true);
    stripTransientBlockClasses(clonedTarget);
    removeExcludedBlockSubtrees(clonedTarget, excludeBlockIds);

    const isCanvas = Boolean(clonedTarget.classList && clonedTarget.classList.contains('blocklyBlockCanvas'));
    let canvasGroup;
    if (isCanvas) {
        canvasGroup = clonedTarget;
    } else {
        // Single block `<g>` carries its workspace position in `transform`; clear it and wrap in `.blocklyBlockCanvas`.
        clonedTarget.removeAttribute('transform');
        canvasGroup = document.createElementNS(SVG_NS, 'g');
        canvasGroup.setAttribute('class', 'blocklyBlockCanvas');
        canvasGroup.appendChild(clonedTarget);
    }

    const shouldMeasureOffscreen = !isCanvas || excludeBlockIds.length > 0;
    const bbox = shouldMeasureOffscreen ?
        measureClonedBBox(canvasGroup, targetElement) :
        targetElement.getBBox();

    if (!bbox || bbox.width <= 0 || bbox.height <= 0) {
        throw new Error('Workspace has no visible blocks to capture.');
    }

    const pad = 12;
    const width = Math.ceil(bbox.width + (pad * 2));
    const height = Math.ceil(bbox.height + (pad * 2));

    const xmlDoc = document.implementation.createDocument(SVG_NS, 'svg', null);
    const svgRoot = xmlDoc.documentElement;
    svgRoot.setAttribute('xmlns', SVG_NS);
    svgRoot.setAttribute('xmlns:xlink', XLINK_NS);
    svgRoot.setAttribute('class', 'blocklySvg');
    svgRoot.setAttribute('version', '1.1');
    svgRoot.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svgRoot.setAttribute('width', String(width));
    svgRoot.setAttribute('height', String(height));

    const defsEl = xmlDoc.createElementNS(SVG_NS, 'defs');
    const ownerSvg = targetElement.ownerSVGElement;
    const sourceDefs = ownerSvg ? ownerSvg.querySelector('defs') : null;
    if (sourceDefs) {
        Array.from(sourceDefs.childNodes).forEach(node => {
            defsEl.appendChild(xmlDoc.importNode(node, true));
        });
    }

    // Normalize coordinates straight to (pad, pad) regardless of workspace pan, zoom scale, or block position.
    canvasGroup.setAttribute(
        'transform',
        `translate(${(pad - bbox.x).toFixed(2)}, ${(pad - bbox.y).toFixed(2)})`
    );
    canvasGroup.removeAttribute('style');

    await inlineClonedImages(canvasGroup);

    const importedCanvas = xmlDoc.importNode(canvasGroup, true);
    svgRoot.appendChild(defsEl);
    svgRoot.appendChild(importedCanvas);

    const matchedCss = collectMatchingBlocklyCss(svgRoot);
    if (matchedCss) {
        const styleEl = xmlDoc.createElementNS(SVG_NS, 'style');
        styleEl.setAttribute('type', 'text/css');
        styleEl.appendChild(xmlDoc.createCDATASection(`\n${matchedCss.replace(/\]\]>/g, '')}\n`));
        defsEl.appendChild(styleEl);
    }

    const rawSvg = new XMLSerializer().serializeToString(svgRoot);
    const svgMarkup = buildStandaloneSvgDocument(rawSvg);
    const svgDataUri = encodeSvgBase64Uri(svgMarkup);
    const pngDataUri = await rasterizeSvgToPngUri(svgDataUri, width, height);

    return {
        svgMarkup,
        svgDataUri,
        pngDataUri,
        width,
        height
    };
};

export {
    buildInteractiveEmbedFragment,
    buildInteractiveEmbedHtmlDocument,
    buildStandaloneSvgDocument,
    captureWorkspaceVisual,
    getCanvasScale,
    sanitizeExportFilename
};
