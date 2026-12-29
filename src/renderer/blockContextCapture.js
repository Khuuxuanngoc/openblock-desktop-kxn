import {ipcRenderer} from 'electron';
import ScratchBlocks from 'openblock-blocks';
import {saveSvgAsPng} from './components/block-export-modal/saveSvgAsPngHook';
import {
    openTutorialDeck,
    pickLocalizedField,
    resolveBlockHelp
} from './onlineTutorialsRuntime';

const customContextMenuEntries = new Map();
const captureMenuConfig = {
    hideBuiltinCapture: false,
    hideBuiltinHelp: false
};

const getCurrentBlockLocale = () => {
    try {
        return String(
            (ScratchBlocks && ScratchBlocks.ScratchMsgs && ScratchBlocks.ScratchMsgs.currentLocale_) ||
            (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('mkeblock.locale')) ||
            'en'
        ).toLowerCase();
    } catch (err) {
        return 'en';
    }
};

const resolveMenuText = (labelDef, block, ctx) => {
    let raw = labelDef;
    if (typeof raw === 'function') {
        raw = raw(block, ctx);
    }
    if (typeof raw === 'string') {
        return raw;
    }
    if (raw && typeof raw === 'object') {
        const locale = getCurrentBlockLocale();
        const shortLoc = locale.split('-')[0];
        return raw[locale] || raw[shortLoc] || raw.en || Object.values(raw)[0] || '';
    }
    return '';
};

/**
 * Register a custom item in the right-click context menu on workspace blocks (used by `myBlockAddon`).
 * @param {string|object} idOrDescriptor - unique menu item ID or full descriptor object.
 * @param {object} [maybeDescriptor] - `{label|text, callback, enabled, visible, order}`.
 * @returns {Function} unregister callback.
 */
const registerBlockContextMenu = (idOrDescriptor, maybeDescriptor) => {
    const descriptor = (typeof idOrDescriptor === 'string') ?
        Object.assign({id: idOrDescriptor}, maybeDescriptor || {}) :
        Object.assign({}, idOrDescriptor || {});
    const cleanId = String(descriptor.id || '').trim();
    if (!cleanId || typeof descriptor.callback !== 'function') {
        return () => {};
    }
    customContextMenuEntries.set(cleanId, Object.assign({}, descriptor, {id: cleanId}));
    return () => {
        customContextMenuEntries.delete(cleanId);
    };
};

/**
 * Remove a registered custom block context menu entry by ID.
 * @param {string} id - registered item ID.
 * @returns {boolean} true if removed.
 */
const unregisterBlockContextMenu = id => customContextMenuEntries.delete(String(id || '').trim());

/**
 * Clear all OTA-registered block context menu entries and restore built-in capture items.
 */
const clearBlockContextMenus = () => {
    customContextMenuEntries.clear();
    captureMenuConfig.hideBuiltinCapture = false;
    captureMenuConfig.hideBuiltinHelp = false;
};

/**
 * Configure built-in block context capture & help visibility (`{hideBuiltinCapture, hideBuiltinHelp}`).
 * @param {object} [config] - context menu config overrides.
 */
const configureBlockContextCapture = (config = {}) => {
    if (config && Object.prototype.hasOwnProperty.call(config, 'hideBuiltinCapture')) {
        captureMenuConfig.hideBuiltinCapture = Boolean(config.hideBuiltinCapture);
    }
    if (config && Object.prototype.hasOwnProperty.call(config, 'hideBuiltinHelp')) {
        captureMenuConfig.hideBuiltinHelp = Boolean(config.hideBuiltinHelp);
    }
};

/**
 * Resolve localized context-menu labels for block capture and tutorial/help actions.
 * @returns {object} localized labels.
 */
const getCaptureMenuLabels = () => {
    const locale = getCurrentBlockLocale();
    if (locale.startsWith('vi')) {
        return {
            blockOnly: 'Capture khối này (chỉ phần thân)',
            fromHereDown: 'Capture từ khối này trở xuống',
            badgeOnly: 'Khối đơn / thân',
            badgeStack: 'Từ khối trở xuống',
            openTutorial: 'Xem hướng dẫn trong App',
            openHelpLink: 'Tài liệu hướng dẫn (Mở link)'
        };
    }
    return {
        blockOnly: 'Capture this block (inner only)',
        fromHereDown: 'Capture from this block down',
        badgeOnly: 'Block (inner only)',
        badgeStack: 'Block stack',
        openTutorial: 'Open Tutorial (In App)',
        openHelpLink: 'Help / Docs (Open Link)'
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
 * Option A (capture selected block + inner body), Option B (capture from selected block down),
 * and any addon-registered custom context menu items.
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
                if (!captureMenuConfig.hideBuiltinCapture) {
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

                const ctx = {
                    block,
                    blockId: block.id,
                    blockType: block.type,
                    workspace: block.workspace,
                    locale: getCurrentBlockLocale()
                };

                if (!captureMenuConfig.hideBuiltinHelp) {
                    const labels = getCaptureMenuLabels();
                    const helpInfo = resolveBlockHelp(block, ctx);
                    if (helpInfo && helpInfo.tutorialId) {
                        const tutLabel = helpInfo.tutorialLabel ?
                            pickLocalizedField(helpInfo.tutorialLabel, ctx.locale) :
                            labels.openTutorial;
                        menuOptions.push({
                            text: tutLabel || labels.openTutorial,
                            enabled: true,
                            callback: () => {
                                openTutorialDeck(helpInfo.tutorialId, helpInfo.tutorialStep);
                            }
                        });
                    }
                    if (helpInfo && helpInfo.helpUrl) {
                        const linkLabel = helpInfo.helpLabel ?
                            pickLocalizedField(helpInfo.helpLabel, ctx.locale) :
                            labels.openHelpLink;
                        menuOptions.push({
                            text: linkLabel || labels.openHelpLink,
                            enabled: true,
                            callback: () => {
                                ipcRenderer.invoke('app:open-external', helpInfo.helpUrl);
                            }
                        });
                    }
                }

                const sortedEntries = Array.from(customContextMenuEntries.values())
                    .sort((a, b) => (Number(a.order) || 100) - (Number(b.order) || 100));

                sortedEntries.forEach(entry => {
                    try {
                        if (typeof entry.visible === 'function' && entry.visible(block, ctx) === false) {
                            return;
                        }
                        if (entry.visible === false) {
                            return;
                        }
                        const label = resolveMenuText(entry.label || entry.text || entry.id, block, ctx);
                        if (!label) {
                            return;
                        }
                        const enabled = typeof entry.enabled === 'function' ?
                            Boolean(entry.enabled(block, ctx)) :
                            entry.enabled !== false;
                        menuOptions.push({
                            text: label,
                            enabled,
                            callback: () => entry.callback(block, ctx)
                        });
                    } catch (err) {
                        // Never break Scratch context menu if an addon entry predicate throws.
                    }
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
    clearBlockContextMenus,
    configureBlockContextCapture,
    patchBlockContextCapture,
    registerBlockContextMenu,
    unregisterBlockContextMenu
};
