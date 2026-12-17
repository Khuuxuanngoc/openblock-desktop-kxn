import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';

import OriginalMenuBar from 'openblock-gui/src/components/menu-bar/menu-bar.jsx';
import {
    getMenuBarConfig,
    subscribeLayoutBridge
} from '../../addonLayoutBridge';
import {
    createAddonSlotComponent,
    getAddonHostRuntimeState,
    subscribeAddonHost
} from '../../addonRuntime';
import styles from './CustomMenuBar.css';

const EmptyTail = () => null;
const MenuBarTailSlot = createAddonSlotComponent('MenuBarTail', EmptyTail);

const ITEM_MATCHERS = {
    language: '[class*="languageIcon"]',
    wiki: '[class*="wikiIcon"]',
    tutorials: '[class*="helpIcon"]',
    screenshot: 'img[alt="Screenshot"]',
    uploadFirmware: 'img[alt="UploadFirmware"]',
    programMode: '[class*="programModeGroup"]',
    settings: '[class*="settingIcon"]',
    save: '[class*="saveIcon"]',
    device: '[class*="deviceIcon"]',
    connection: '[class*="connectedIcon"], [class*="unconnectedIcon"]',
    edit: '[class*="editMenu"]',
    file: '[class*="fileIcon"]'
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
    return el.closest('[class*="menuBarItem"]') || el;
};

class BuiltInMenuBarWrapper extends React.Component {
    constructor (props) {
        super(props);
        this._shellRef = React.createRef();
        this.state = {
            menuBarConfig: getMenuBarConfig(),
            hasTailSlot: getAddonHostRuntimeState().registeredSlots.includes('MenuBarTail')
        };
        this.handleShellClickCapture = this.handleShellClickCapture.bind(this);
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
        this.syncDomOverrides();
    }

    componentDidUpdate () {
        this.syncDomOverrides();
    }

    componentWillUnmount () {
        if (this._unsubLayout) {
            this._unsubLayout();
        }
        if (this._unsubAddon) {
            this._unsubAddon();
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

        const hideList = Array.isArray(this.state.menuBarConfig.hideItems) ?
            this.state.menuBarConfig.hideItems.map(item => String(item).trim()) :
            [];

        hideList.forEach(key => {
            const selector = ITEM_MATCHERS[key];
            if (!selector) {
                return;
            }
            const targets = root.querySelectorAll(selector);
            targets.forEach(match => {
                const container = findMenuBarItemContainer(match);
                if (container && !container.hasAttribute('data-mke-addon-hidden')) {
                    container.setAttribute('data-mke-orig-display', container.style.display || '');
                    container.setAttribute('data-mke-addon-hidden', 'true');
                    container.style.display = 'none';
                }
            });
        });
    }

    handleShellClickCapture (event) {
        const cfg = this.state.menuBarConfig;
        if (cfg && typeof cfg.onClickWiki === 'function') {
            const wikiHit = event.target && typeof event.target.closest === 'function' ?
                event.target.closest('[class*="menuBarItem"]') :
                null;
            if (wikiHit && wikiHit.querySelector('[class*="wikiIcon"]')) {
                event.preventDefault();
                event.stopPropagation();
                cfg.onClickWiki(event);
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

        return (
            <div
                className={styles.menuBarShell}
                data-mke-menubar-host="true"
                ref={this._shellRef}
                style={shellStyle}
                onClickCapture={this.handleShellClickCapture}
            >
                <OriginalMenuBar {...overriddenProps} />
                {(this.state.hasTailSlot || extraButtons.length > 0) ? (
                    <div className={styles.tailActions}>
                        {extraButtons.map((btn, idx) => this.renderExtraButton(btn, idx))}
                        <MenuBarTailSlot {...this.props} />
                    </div>
                ) : null}
            </div>
        );
    }
}

BuiltInMenuBarWrapper.propTypes = {
    className: PropTypes.string,
    logo: PropTypes.string
};

const MenuBarAddonSlot = createAddonSlotComponent('MenuBar', BuiltInMenuBarWrapper);

/**
 * Drop-in MenuBar wrapper giving `MenuBar` OTA slot direct access to `BuiltInMenuBar`.
 * @param {object} props - MenuBar props forwarded from GUI.
 * @returns {React.Element} MenuBar or OTA override element.
 */
const CustomMenuBar = props => (
    <MenuBarAddonSlot
        {...props}
        BuiltInMenuBar={BuiltInMenuBarWrapper}
    />
);

export default CustomMenuBar;
