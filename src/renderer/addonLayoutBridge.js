const injectedStyles = new Map();
const layoutListeners = new Set();

let menuBarConfig = {};
let layoutConfig = {};
let hardwareToolsConfig = {};

const LAYOUT_STYLE_ID = '__mke_layout_config__';
const MENUBAR_STYLE_ID = '__mke_menubar_theme__';

/**
 * Notify all subscribed MenuBar / Layout listeners whenever Phase 2 overrides change.
 */
const emitLayoutChanged = () => {
    const snapshot = {
        menuBarConfig: Object.assign({}, menuBarConfig),
        layoutConfig: Object.assign({}, layoutConfig),
        hardwareToolsConfig: Object.assign({}, hardwareToolsConfig),
        styleCount: injectedStyles.size
    };
    layoutListeners.forEach(listener => {
        try {
            listener(snapshot);
        } catch (err) {
            // Keep notifying other subscribers cleanly.
        }
    });
};

/**
 * Subscribe to declarative MenuBar & Layout configuration changes.
 * @param {Function} listener - callback receiving `{menuBarConfig, layoutConfig, styleCount}`.
 * @returns {Function} unsubscribe function.
 */
const subscribeLayoutBridge = listener => {
    if (typeof listener !== 'function') {
        return () => {};
    }
    layoutListeners.add(listener);
    return () => layoutListeners.delete(listener);
};

/**
 * Mount or update a scoped `<style>` tag inside `document.head` so OTA addons can customize CSS cleanly.
 * Automatically removed on `removeStyle(id)` or `resetAllLayoutOverrides()`.
 * @param {string} id - unique style identifier.
 * @param {string} cssText - raw CSS stylesheet string.
 * @returns {boolean} true if registered.
 */
const injectStyle = (id, cssText) => {
    const cleanId = String(id || '').trim();
    const css = String(cssText || '');
    if (!cleanId) {
        return false;
    }
    injectedStyles.set(cleanId, css);
    if (typeof document !== 'undefined' && document.head) {
        let styleEl = document.head.querySelector(`style[data-mke-addon-style-id="${cleanId}"]`);
        if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.setAttribute('data-mke-addon-style-id', cleanId);
            document.head.appendChild(styleEl);
        }
        styleEl.textContent = css;
    }
    emitLayoutChanged();
    return true;
};

/**
 * Remove a previously injected OTA `<style>` tag cleanly.
 * @param {string} id - unique style identifier.
 * @returns {boolean} true if removed.
 */
const removeStyle = id => {
    const cleanId = String(id || '').trim();
    const existed = injectedStyles.delete(cleanId);
    if (typeof document !== 'undefined' && document.head && cleanId) {
        const styleEl = document.head.querySelector(`style[data-mke-addon-style-id="${cleanId}"]`);
        if (styleEl && styleEl.parentNode) {
            styleEl.parentNode.removeChild(styleEl);
        }
    }
    if (existed) {
        emitLayoutChanged();
    }
    return existed;
};

/**
 * Configure declarative overrides for the top MenuBar (`backgroundColor`, `textColor`, `height`,
 * `logoUrl`, `hideItems`, `extraButtons`, `onClickLogo`, `onClickWiki`, `canChangeLanguage`, etc.).
 * @param {object} config - MenuBar override options.
 */
const configureMenuBar = (config = {}) => {
    if (!config || typeof config !== 'object') {
        return;
    }
    menuBarConfig = Object.assign({}, config);

    const rules = [];
    if (config.backgroundColor || config.textColor || config.height) {
        const bgDecl = config.backgroundColor ? `background-color: ${config.backgroundColor} !important;` : '';
        const txtDecl = config.textColor ? `color: ${config.textColor} !important;` : '';
        const hDecl = config.height ?
            `height: ${config.height} !important; min-height: ${config.height} !important;` :
            '';
        rules.push(`[data-mke-menubar-host="true"] { ${bgDecl} ${txtDecl} ${hDecl} }`);
        rules.push(`[data-mke-menubar-host="true"] > div:first-child { ${bgDecl} ${txtDecl} ${hDecl} }`);
    }
    if (config.hideLogo) {
        rules.push('[data-mke-menubar-host="true"] img[alt="OpenBlock"], [data-mke-menubar-host="true"] img[alt="Scratch"] { display: none !important; }'); // eslint-disable-line max-len
    }
    const hideSettings = config.settingsMenu && Array.isArray(config.settingsMenu.hideItems) ?
        config.settingsMenu.hideItems.map(item => String(item).trim()) :
        [];
    const builtInSettingIndices = {
        checkUpdate: 1,
        clearCache: 2,
        installDriver: 3
    };
    hideSettings.forEach(key => {
        const nth = builtInSettingIndices[key];
        if (nth) {
            rules.push(`[data-mke-menubar-host="true"] [class*="setting-icon"] ~ [class*="menu-bar-menu"] ul > li:nth-child(${nth}) { display: none !important; }`); // eslint-disable-line max-len
            rules.push(`[data-mke-menubar-host="true"] [class*="settingIcon"] ~ [class*="menuBarMenu"] ul > li:nth-child(${nth}) { display: none !important; }`); // eslint-disable-line max-len
        }
    });
    if (rules.length > 0) {
        injectStyle(MENUBAR_STYLE_ID, rules.join('\n'));
    } else {
        removeStyle(MENUBAR_STYLE_ID);
    }
    emitLayoutChanged();
};

/**
 * Configure global layout overrides (`cssText`, `workspaceBg`, `toolboxBg`, `hideStage`, `hideHardware`).
 * @param {object} config - global layout override options.
 */
const configureLayout = (config = {}) => {
    if (!config || typeof config !== 'object') {
        return;
    }
    layoutConfig = Object.assign({}, config);

    const rules = [];
    if (config.workspaceBg) {
        rules.push(`.blocklySvg { background-color: ${config.workspaceBg} !important; }`);
    }
    if (config.toolboxBg) {
        rules.push(`.blocklyToolboxDiv, .blocklyFlyoutBackground { fill: ${config.toolboxBg} !important; background-color: ${config.toolboxBg} !important; }`); // eslint-disable-line max-len
    }
    if (config.cssText) {
        rules.push(String(config.cssText));
    }

    if (rules.length > 0) {
        injectStyle(LAYOUT_STYLE_ID, rules.join('\n'));
    } else {
        removeStyle(LAYOUT_STYLE_ID);
    }
    emitLayoutChanged();
};

/**
 * Return current active MenuBar configuration object.
 * @returns {object} shallow copy of active MenuBar config.
 */
const getMenuBarConfig = () => Object.assign({}, menuBarConfig);

/**
 * Return current active Layout configuration object.
 * @returns {object} shallow copy of active Layout config.
 */
const getLayoutConfig = () => Object.assign({}, layoutConfig);

/**
 * Configure declarative toolbars & quick action buttons on the Hardware Code Editor,
 * Serial Monitor, and Hardware Header (`{codeButtons, serialButtons, headerButtons, quickBaudrates, showCopyCode}`).
 * @param {object} [config] - hardware tools configuration.
 */
const configureHardwareTools = (config = {}) => {
    if (!config || typeof config !== 'object') {
        return;
    }
    hardwareToolsConfig = Object.assign({}, config);
    emitLayoutChanged();
};

/**
 * Return current active Hardware Tools configuration object.
 * @returns {object} shallow copy of hardware tools config.
 */
const getHardwareToolsConfig = () => Object.assign({}, hardwareToolsConfig);

/**
 * Return count summary of active Phase 2 layout & MenuBar overrides for diagnostics.
 * @returns {{styleCount: number, extraButtonCount: number, hasMenuBarConfig: boolean, hasLayoutConfig: boolean}} stats.
 */
const getLayoutAddonStats = () => ({
    styleCount: injectedStyles.size,
    extraButtonCount: Array.isArray(menuBarConfig.extraButtons) ? menuBarConfig.extraButtons.length : 0,
    hardwareButtonCount: (
        (Array.isArray(hardwareToolsConfig.codeButtons) ? hardwareToolsConfig.codeButtons.length : 0) +
        (Array.isArray(hardwareToolsConfig.serialButtons) ? hardwareToolsConfig.serialButtons.length : 0) +
        (Array.isArray(hardwareToolsConfig.headerButtons) ? hardwareToolsConfig.headerButtons.length : 0)
    ),
    settingsItemCount: (menuBarConfig.settingsMenu && Array.isArray(menuBarConfig.settingsMenu.extraItems)) ?
        menuBarConfig.settingsMenu.extraItems.length :
        0,
    hasMenuBarConfig: Object.keys(menuBarConfig).length > 0,
    hasLayoutConfig: Object.keys(layoutConfig).length > 0 || Object.keys(hardwareToolsConfig).length > 0
});

/**
 * Remove all injected stylesheets and restore MenuBar & Layout configs to built-in defaults.
 */
const resetAllLayoutOverrides = () => {
    Array.from(injectedStyles.keys()).forEach(id => {
        if (typeof document !== 'undefined' && document.head) {
            const styleEl = document.head.querySelector(`style[data-mke-addon-style-id="${id}"]`);
            if (styleEl && styleEl.parentNode) {
                styleEl.parentNode.removeChild(styleEl);
            }
        }
    });
    injectedStyles.clear();
    menuBarConfig = {};
    layoutConfig = {};
    hardwareToolsConfig = {};
    emitLayoutChanged();
};

export {
    configureHardwareTools,
    configureLayout,
    configureMenuBar,
    getHardwareToolsConfig,
    getLayoutAddonStats,
    getLayoutConfig,
    getMenuBarConfig,
    injectStyle,
    removeStyle,
    resetAllLayoutOverrides,
    subscribeLayoutBridge
};
