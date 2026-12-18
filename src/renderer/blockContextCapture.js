import ScratchBlocks from 'openblock-blocks';
import {saveSvgAsPng} from './components/block-export-modal/saveSvgAsPngHook';

/**
 * Resolve localized context-menu labels for single-block capture options.
 * @returns {{blockOnly: string, fromHereDown: string, badgeOnly: string, badgeStack: string}} localized labels.
 */
const getCaptureMenuLabels = () => {
    let locale = 'en';
    try {
        locale = String(
            (ScratchBlocks && ScratchBlocks.ScratchMsgs && ScratchBlocks.ScratchMsgs.currentLocale_) ||
            (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('mkeblock.locale')) ||
            'en'
        ).toLowerCase();
    } catch (err) {
        locale = 'en';
    }
    if (locale.startsWith('vi')) {
        return {
            blockOnly: 'Capture khối này (chỉ phần thân)',
            fromHereDown: 'Capture từ khối này trở xuống',
            badgeOnly: 'Khối đơn / thân',
            badgeStack: 'Từ khối trở xuống'
        };
    }
    return {
        blockOnly: 'Capture this block (inner only)',
        fromHereDown: 'Capture from this block down',
        badgeOnly: 'Block (inner only)',
        badgeStack: 'Block stack'
    };
};

/**
 * Trigger the unified BlockExportModal for a single right-clicked Blockly block.
 * @param {object} block - `Blockly.BlockSvg` instance.
 * @param {{includeNext: boolean, nextBlockId: ?string}} mode - Option A (inner only) or Option B (from here down).
 */
const triggerBlockCapture = (block, {includeNext, nextBlockId}) => {
    if (!block || typeof block.getSvgRoot !== 'function') {
        return;
    }
    const svgRoot = block.getSvgRoot();
    if (!svgRoot) {
        return;
    }
    const labels = getCaptureMenuLabels();
    const safeType = String(block.type || 'block')
        .replace(/[^a-z0-9_-]+/gi, '-')
        .replace(/^-+|-+$/g, '') || 'block';
    const fileName = `mkeblock-${safeType}-${includeNext ? 'stack' : 'only'}.svg`;
    const excludeBlockIds = (!includeNext && nextBlockId) ? [nextBlockId] : [];

    saveSvgAsPng(svgRoot, fileName, {
        isSingleBlockCapture: true,
        excludeBlockIds,
        captureLabel: includeNext ? labels.badgeStack : labels.badgeOnly
    });
};

/**
 * Patch `ScratchBlocks.BlockSvg.prototype.showContextMenu_` idempotently to add
 * Option A (capture selected block + inner body) and Option B (capture from selected block down).
 */
const patchBlockContextCapture = () => {
    const proto = ScratchBlocks && ScratchBlocks.BlockSvg && ScratchBlocks.BlockSvg.prototype;
    if (!proto || typeof proto.showContextMenu_ !== 'function' || proto.__mkeCaptureMenuPatched) {
        return;
    }

    const origShowContextMenu = proto.showContextMenu_;

    proto.showContextMenu_ = function (e) {
        const block = this;
        if (!block || block.isInFlyout || block.isShadow_) {
            return origShowContextMenu.call(this, e);
        }

        const hadOwnCustomMenu = Object.prototype.hasOwnProperty.call(block, 'customContextMenu');
        const prevCustomMenu = block.customContextMenu;
        let injected = false;

        block.customContextMenu = function (menuOptions) {
            if (typeof prevCustomMenu === 'function') {
                prevCustomMenu.call(this, menuOptions);
            }
            if (!injected && Array.isArray(menuOptions)) {
                injected = true;
                const labels = getCaptureMenuLabels();
                const nextBlock = typeof block.getNextBlock === 'function' ? block.getNextBlock() : null;
                menuOptions.push({
                    text: labels.blockOnly,
                    enabled: true,
                    callback: () => triggerBlockCapture(block, {
                        includeNext: false,
                        nextBlockId: nextBlock ? nextBlock.id : null
                    })
                });
                menuOptions.push({
                    text: labels.fromHereDown,
                    enabled: true,
                    callback: () => triggerBlockCapture(block, {
                        includeNext: true,
                        nextBlockId: null
                    })
                });
            }
        };

        try {
            return origShowContextMenu.call(this, e);
        } finally {
            if (hadOwnCustomMenu) {
                block.customContextMenu = prevCustomMenu;
            } else {
                delete block.customContextMenu;
            }
        }
    };

    proto.__mkeCaptureMenuPatched = true;
};

export {
    patchBlockContextCapture
};
