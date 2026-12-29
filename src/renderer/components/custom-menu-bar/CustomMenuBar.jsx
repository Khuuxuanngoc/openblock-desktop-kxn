import {ipcRenderer} from 'electron';
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';
import {connect} from 'react-redux';

import OriginalMenuBar from 'openblock-gui/src/components/menu-bar/menu-bar.jsx';
import ProjectTitleInput from 'openblock-gui/src/components/menu-bar/project-title-input.jsx';
import {setCodeEditorValue, toggleLock as toggleCodeEditorLock} from 'openblock-gui/src/reducers/code';
import {openDeviceLibrary} from 'openblock-gui/src/reducers/modals';
import {LoadingState, LoadingStates} from 'openblock-gui/src/reducers/project-state';
import {getScratchBlocksInstance} from '../../addonBlocksBridge';
import CustomSB3Downloader from '../../CustomSB3Downloader.jsx';
import {deviceTargetHasBlocks} from '../../uploadSpriteRuntime';
import {
    getMenuBarConfig,
    subscribeLayoutBridge
} from '../../addonLayoutBridge';
import {
    createAddonSlotComponent,
    getAddonHostRuntimeState,
    subscribeAddonHost
} from '../../addonRuntime';
import {
    getActiveProjectFile,
    subscribeActiveProjectFile,
    subscribeSaveNotice,
    triggerDirectSaveProject,
    triggerSaveAsProject
} from '../../projectFileBridge';
import styles from './CustomMenuBar.css';

const EmptyTail = () => null;
const MenuBarTailSlot = createAddonSlotComponent('MenuBarTail', EmptyTail);

const resolveLocalizedLabel = (value, locale = 'en') => {
    if (typeof value === 'string') {
        return value;
    }
    if (value && typeof value === 'object' && !React.isValidElement(value)) {
        const cleanLocale = String(locale || 'en').toLowerCase();
        const shortLocale = cleanLocale.split('-')[0];
        return value[locale] || value[cleanLocale] || value[shortLocale] || value.en || Object.values(value)[0] || '';
    }
    return '';
};

const ITEM_MATCHERS = {
    language: '[class*="language-icon"], [class*="languageIcon"]',
    wiki: '[class*="wiki-icon"], [class*="wikiIcon"]',
    tutorials: '[class*="help-icon"], [class*="helpIcon"]',
    screenshot: 'img[alt="Screenshot"]',
    uploadFirmware: 'img[alt="UploadFirmware"]',
    programMode: '[class*="program-mode-group"], [class*="programModeGroup"]',
    settings: '[class*="setting-icon"], [class*="settingIcon"]',
    save: '[class*="save-icon"], [class*="saveIcon"]',
    device: '[class*="device-icon"], [class*="deviceIcon"]',
    connection: '[class*="connected-icon"], [class*="unconnected-icon"], [class*="connectedIcon"], [class*="unconnectedIcon"]', // eslint-disable-line max-len
    edit: '[class*="edit-menu"], [class*="editMenu"]',
    file: '[class*="file-icon"], [class*="fileIcon"]'
};

/**
 * Find direct menuBarItem ancestor for a child element inside OriginalMenuBar.
 * @param {Element} el - matched child DOM node.
 * @returns {Element} enclosing menuBarItem container or null.
 */
const findMenuBarItemContainer = el => {
    if (!el || typeof el.closest !== 'function') {
        return null;
    }
    return el.closest('[class*="menu-bar-item"], [class*="menuBarItem"]') || el;
};

class BuiltInMenuBarWrapper extends React.Component {
    constructor (props) {
        super(props);
        this._shellRef = React.createRef();
        this.state = {
            menuBarConfig: getMenuBarConfig(),
            hasTailSlot: getAddonHostRuntimeState().registeredSlots.includes('MenuBarTail'),
            activeProjectFilePath: getActiveProjectFile().filePath || '',
            saveNotice: null,
            isCollapsedTitleMissing: false
        };
        this.handleShellClickCapture = this.handleShellClickCapture.bind(this);
        this.handleShellMouseUpCapture = this.handleShellMouseUpCapture.bind(this);
    }

    componentDidMount () {
        this._unsubLayout = subscribeLayoutBridge(snapshot => {
            this.setState({menuBarConfig: snapshot.menuBarConfig || {}});
        });
        this._unsubAddon = subscribeAddonHost(runtimeState => {
            this.setState({
                hasTailSlot: runtimeState.registeredSlots.includes('MenuBarTail')
            });
        });
        this._unsubProjectFile = subscribeActiveProjectFile(info => {
            this.setState({
                activeProjectFilePath: (info && info.filePath) || ''
            });
        });
        this._unsubSaveNotice = subscribeSaveNotice(notice => {
            this.setState({saveNotice: notice || null});
        });
        if (typeof MutationObserver !== 'undefined' && this._shellRef.current) {
            this._menuObserver = new MutationObserver(() => {
                this.checkTitleVisibility();
            });
            this._menuObserver.observe(this._shellRef.current, {childList: true, subtree: true});
        }
        this.syncDomOverrides();
        this.checkTitleVisibility();
    }

    componentDidUpdate (prevProps) {
        this.syncDomOverrides();
        this.checkTitleVisibility();
        if (prevProps && this.props.loadingState !== prevProps.loadingState &&
            (this.props.loadingState === LoadingState.FETCHING_NEW_DEFAULT ||
                this.props.loadingState === LoadingState.LOADING_VM_NEW_DEFAULT)) {
            if (!this.props.isCodeEditorLocked && typeof this.props.onToggleCodeEditorLock === 'function') {
                this.props.onToggleCodeEditorLock();
            }
            if (typeof this.props.onResetCodeEditorValue === 'function') {
                this.props.onResetCodeEditorValue();
            }
            const sb = getScratchBlocksInstance();
            if (sb && sb.Events && typeof sb.Events.disabled_ === 'number' && sb.Events.disabled_ > 0) {
                sb.Events.disabled_ = 0;
            }
        }
    }

    componentWillUnmount () {
        if (this._unsubLayout) {
            this._unsubLayout();
        }
        if (this._unsubAddon) {
            this._unsubAddon();
        }
        if (this._unsubProjectFile) {
            this._unsubProjectFile();
        }
        if (this._unsubSaveNotice) {
            this._unsubSaveNotice();
        }
        if (this._menuObserver) {
            this._menuObserver.disconnect();
            this._menuObserver = null;
        }
    }

    checkTitleVisibility () {
        const root = this._shellRef.current;
        if (!root) {
            return;
        }
        const cfg = this.state.menuBarConfig || {};
        const allowTitleEdit = typeof cfg.canEditTitle === 'boolean' ?
            cfg.canEditTitle :
            this.props.canEditTitle !== false;
        const hasInlineTitle = Boolean(
            root.querySelector('[class*="file-menu"] [class*="title-field"], [class*="fileMenu"] [class*="titleField"]')
        );
        const nextMissing = Boolean(allowTitleEdit && !hasInlineTitle);
        if (nextMissing !== this.state.isCollapsedTitleMissing) {
            this.setState({isCollapsedTitleMissing: nextMissing});
        }
    }

    syncDomOverrides () {
        const root = this._shellRef.current;
        if (!root) {
            return;
        }

        // First restore anything hidden by a previous addon config.
        const prevHidden = root.querySelectorAll('[data-mke-addon-hidden="true"]');
        prevHidden.forEach(node => {
            node.style.display = node.getAttribute('data-mke-orig-display') || '';
            node.removeAttribute('data-mke-addon-hidden');
            node.removeAttribute('data-mke-orig-display');
        });

        const cfg = this.state.menuBarConfig || {};
        const configuredHide = Array.isArray(cfg.hideItems) ?
            cfg.hideItems.map(item => String(item).trim()) :
            [];
        const hideSet = new Set(configuredHide);
        if (cfg.showUploadFirmware !== true) {
            hideSet.add('uploadFirmware');
        }
        if (cfg.showProgramMode !== true) {
            hideSet.add('programMode');
        }

        let newlyHiddenCount = 0;
        const hideNode = node => {
            if (node && !node.hasAttribute('data-mke-addon-hidden')) {
                node.setAttribute('data-mke-orig-display', node.style.display || '');
                node.setAttribute('data-mke-addon-hidden', 'true');
                node.style.display = 'none';
                newlyHiddenCount += 1;
            }
        };

        const hideBothModeControls = hideSet.has('uploadFirmware') && hideSet.has('programMode');
        hideSet.forEach(key => {
            const selector = ITEM_MATCHERS[key];
            if (!selector) {
                return;
            }
            const targets = root.querySelectorAll(selector);
            targets.forEach(match => {
                const container = findMenuBarItemContainer(match);
                hideNode(container);
                if (container && container.previousElementSibling &&
                    /divider/i.test(String(container.previousElementSibling.className || ''))) {
                    // Keep the divider right after Screenshot when both Upload Firmware & Program Mode are hidden.
                    if (!(key === 'uploadFirmware' && hideBothModeControls)) {
                        hideNode(container.previousElementSibling);
                    }
                }
            });
        });

        if (newlyHiddenCount > 0 && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            window.dispatchEvent(new Event('resize'));
        }
    }

    handleShellMouseUpCapture (event) {
        if (event.button !== 0) {
            return;
        }
        const hitItem = event.target && typeof event.target.closest === 'function' ?
            event.target.closest('[class*="menu-bar-item"], [class*="menuBarItem"]') :
            null;
        if (hitItem && hitItem.querySelector('[class*="device-icon"], [class*="deviceIcon"]')) {
            // In MKEBlock, Sprite blocks live separately from the hidden `__mkeblock_device__` target.
            // Allow choosing/switching a board whenever no board is selected yet or the board itself has no blocks.
            if (!this.props.deviceId || !deviceTargetHasBlocks(this.props.vm)) {
                event.preventDefault();
                event.stopPropagation();
                if (typeof this.props.onOpenDeviceLibrary === 'function') {
                    this.props.onOpenDeviceLibrary();
                }
            }
        }
    }

    handleShellClickCapture (event) {
        const cfg = this.state.menuBarConfig;
        const hitItem = event.target && typeof event.target.closest === 'function' ?
            event.target.closest('[class*="menu-bar-item"], [class*="menuBarItem"]') :
            null;
        if (hitItem && hitItem.querySelector('[class*="wiki-icon"], [class*="wikiIcon"]')) {
            event.preventDefault();
            event.stopPropagation();
            if (cfg && typeof cfg.onClickWiki === 'function') {
                cfg.onClickWiki(event);
            } else {
                const wikiUrl = (cfg && cfg.wikiUrl) ? cfg.wikiUrl : 'https://makeredu.vn/';
                ipcRenderer.invoke('app:open-external', wikiUrl).catch(() => {
                    window.open(wikiUrl, '_blank');
                });
            }
        }
    }

    renderExtraButton (btn, index) {
        if (!btn || typeof btn !== 'object') {
            return null;
        }
        const key = btn.id || `mke-btn-${index}`;
        const btnStyle = {};
        if (btn.backgroundColor) {
            btnStyle.backgroundColor = btn.backgroundColor;
        }
        if (btn.textColor) {
            btnStyle.color = btn.textColor;
        }
        return (
            <button
                className={styles.extraButton}
                key={key}
                style={btnStyle}
                title={btn.title || btn.label || ''}
                type="button"
                onClick={typeof btn.onClick === 'function' ? btn.onClick : null}
            >
                {btn.iconUrl ? (
                    <img
                        alt=""
                        className={styles.extraButtonIcon}
                        draggable={false}
                        src={btn.iconUrl}
                    />
                ) : null}
                {btn.label ? <span>{btn.label}</span> : null}
            </button>
        );
    }

    render () {
        const cfg = this.state.menuBarConfig || {};
        const extraButtons = Array.isArray(cfg.extraButtons) ? cfg.extraButtons : [];
        const overriddenProps = Object.assign({}, this.props, {
            className: classNames(this.props.className, styles.menuBarMain)
        });

        if (cfg.logoUrl) {
            overriddenProps.logo = cfg.logoUrl;
        }
        if (typeof cfg.canChangeLanguage === 'boolean') {
            overriddenProps.canChangeLanguage = cfg.canChangeLanguage;
        }
        if (typeof cfg.canManageFiles === 'boolean') {
            overriddenProps.canManageFiles = cfg.canManageFiles;
        }
        if (typeof cfg.canEditTitle === 'boolean') {
            overriddenProps.canEditTitle = cfg.canEditTitle;
        }
        if (typeof cfg.onClickLogo === 'function') {
            overriddenProps.onClickLogo = cfg.onClickLogo;
        }
        if (this.state.activeProjectFilePath) {
            overriddenProps.canCreateCopy = true;
            overriddenProps.onClickSaveAsCopy = triggerSaveAsProject;
        }
        overriddenProps.onClickSave = triggerDirectSaveProject;

        if (Array.isArray(this.props.onClickAbout)) {
            const settingsMenuCfg = (cfg.settingsMenu && typeof cfg.settingsMenu === 'object') ?
                cfg.settingsMenu :
                {};
            const hideSet = new Set(
                Array.isArray(settingsMenuCfg.hideItems) ?
                    settingsMenuCfg.hideItems.map(k => String(k).trim()) :
                    []
            );
            const baseItems = this.props.onClickAbout.filter(item => {
                if (!item) {
                    return false;
                }
                return !item.id || !hideSet.has(String(item.id));
            });

            const locale = this.props.addonLocale || 'en';
            const rawExtraItems = Array.isArray(settingsMenuCfg.extraItems) ?
                settingsMenuCfg.extraItems :
                [];
            const normalizedExtras = rawExtraItems
                .filter(item => item && typeof item === 'object' && !item.hidden)
                .map((item, idx) => {
                    const text = resolveLocalizedLabel(item.title || item.label, locale) ||
                        `Menu Item ${idx + 1}`;
                    return {
                        id: item.id || `mke-setting-${idx}`,
                        title: text,
                        position: item.position === 'bottom' ? 'bottom' : 'top',
                        onClick: () => {
                            if (typeof item.onClick === 'function') {
                                try {
                                    const res = item.onClick();
                                    if (res && typeof res.catch === 'function') {
                                        res.catch(err => {
                                            console.error('[MKEBlock SettingsMenu]', err);
                                        });
                                    }
                                } catch (err) {
                                    console.error('[MKEBlock SettingsMenu]', err);
                                }
                            }
                        }
                    };
                });

            const topExtras = normalizedExtras.filter(item => item.position !== 'bottom');
            const bottomExtras = normalizedExtras.filter(item => item.position === 'bottom');
            overriddenProps.onClickAbout = [...topExtras, ...baseItems, ...bottomExtras];
        }

        const shellStyle = {};
        if (cfg.backgroundColor) {
            shellStyle.backgroundColor = cfg.backgroundColor;
        }
        if (cfg.textColor) {
            shellStyle.color = cfg.textColor;
        }
        if (cfg.height) {
            shellStyle.height = cfg.height;
        }

        const hideProgramMode = cfg.showProgramMode !== true;

        return (
            <div
                className={styles.menuBarShell}
                data-mke-hide-program-mode={hideProgramMode ? 'true' : 'false'}
                data-mke-menubar-host="true"
                ref={this._shellRef}
                style={shellStyle}
                onClickCapture={this.handleShellClickCapture}
                onMouseUpCapture={this.handleShellMouseUpCapture}
            >
                <OriginalMenuBar {...overriddenProps} />
                {(this.state.isCollapsedTitleMissing ||
                    this.state.saveNotice ||
                    this.state.hasTailSlot ||
                    extraButtons.length > 0) ? (
                        <div className={styles.tailActions}>
                            {this.state.isCollapsedTitleMissing ? (
                                <div className={styles.fallbackTitleBox}>
                                    <ProjectTitleInput className={styles.fallbackTitleInput} />
                                    <CustomSB3Downloader>
                                        {(className, downloadProjectCallback) => (
                                            <button
                                                className={styles.fallbackSaveBtn}
                                                title="Save project (.mkeb)"
                                                type="button"
                                                onClick={downloadProjectCallback}
                                            >
                                                Save
                                            </button>
                                        )}
                                    </CustomSB3Downloader>
                                </div>
                            ) : null}
                            {this.state.saveNotice && this.state.saveNotice.text ? (
                                <span
                                    className={styles.saveNoticeBadge}
                                    title={this.state.activeProjectFilePath || this.state.saveNotice.text}
                                >
                                    {this.state.saveNotice.text}
                                </span>
                            ) : null}
                            {extraButtons.map((btn, idx) => this.renderExtraButton(btn, idx))}
                            <MenuBarTailSlot {...this.props} />
                        </div>
                    ) : null}
            </div>
        );
    }
}

BuiltInMenuBarWrapper.propTypes = {
    addonLocale: PropTypes.string,
    canEditTitle: PropTypes.bool,
    className: PropTypes.string,
    deviceId: PropTypes.string,
    isCodeEditorLocked: PropTypes.bool,
    loadingState: PropTypes.oneOf(LoadingStates),
    logo: PropTypes.string,
    onClickAbout: PropTypes.oneOfType([
        PropTypes.func,
        PropTypes.arrayOf(PropTypes.object)
    ]),
    onOpenDeviceLibrary: PropTypes.func,
    onResetCodeEditorValue: PropTypes.func,
    onToggleCodeEditorLock: PropTypes.func,
    vm: PropTypes.shape({})
};

const ConnectedBuiltInMenuBar = connect(
    state => ({
        addonLocale: (state && state.locales && state.locales.locale) ? state.locales.locale : 'en',
        deviceId: state && state.scratchGui && state.scratchGui.device ? state.scratchGui.device.deviceId : null,
        isCodeEditorLocked: state && state.scratchGui && state.scratchGui.code ?
            state.scratchGui.code.isCodeEditorLocked !== false :
            true,
        loadingState: state && state.scratchGui && state.scratchGui.projectState ?
            state.scratchGui.projectState.loadingState :
            null,
        vm: state && state.scratchGui ? state.scratchGui.vm : null
    }),
    dispatch => ({
        onOpenDeviceLibrary: () => dispatch(openDeviceLibrary()),
        onResetCodeEditorValue: () => dispatch(setCodeEditorValue('// Monaco editor')),
        onToggleCodeEditorLock: () => dispatch(toggleCodeEditorLock())
    })
)(BuiltInMenuBarWrapper);

const MenuBarAddonSlot = createAddonSlotComponent('MenuBar', ConnectedBuiltInMenuBar);

/**
 * Drop-in MenuBar wrapper giving `MenuBar` OTA slot direct access to `BuiltInMenuBar`.
 * @param {object} props - MenuBar props forwarded from GUI.
 * @returns {React.Element} MenuBar or OTA override element.
 */
const CustomMenuBar = props => (
    <MenuBarAddonSlot
        {...props}
        BuiltInMenuBar={ConnectedBuiltInMenuBar}
    />
);

export default CustomMenuBar;
