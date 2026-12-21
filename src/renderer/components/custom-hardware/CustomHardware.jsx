import {clipboard} from 'electron';
import PropTypes from 'prop-types';
import React from 'react';
import OriginalHardwareComponent from 'openblock-gui/src/components/hardware/hardware.jsx';

import {
    getHardwareToolsConfig,
    subscribeLayoutBridge
} from '../../addonLayoutBridge';
import {
    createAddonSlotComponent,
    getAddonHostRuntimeState,
    subscribeAddonHost
} from '../../addonRuntime';
import styles from './CustomHardware.css';

const EmptyCodeToolbar = () => null;
const CodeEditorToolbarSlot = createAddonSlotComponent('CodeEditorToolbar', EmptyCodeToolbar);

const resolveToolLabel = (val, locale = 'en') => {
    if (typeof val === 'string') {
        return val;
    }
    if (val && typeof val === 'object' && !React.isValidElement(val)) {
        const clean = String(locale || 'en').toLowerCase();
        const shortLoc = clean.split('-')[0];
        return val[locale] || val[clean] || val[shortLoc] || val.en || Object.values(val)[0] || '';
    }
    return '';
};

class BuiltInHardwareWrapper extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            toolsConfig: getHardwareToolsConfig(),
            hasCodeSlot: getAddonHostRuntimeState().registeredSlots.includes('CodeEditorToolbar'),
            copiedJustNow: false
        };
        this.handleCopyCode = this.handleCopyCode.bind(this);
        this.handleCodeButtonClick = this.handleCodeButtonClick.bind(this);
    }

    componentDidMount () {
        this._unsubLayout = subscribeLayoutBridge(snapshot => {
            this.setState({toolsConfig: snapshot.hardwareToolsConfig || {}});
        });
        this._unsubAddon = subscribeAddonHost(runtimeState => {
            this.setState({
                hasCodeSlot: runtimeState.registeredSlots.includes('CodeEditorToolbar')
            });
        });
    }

    componentWillUnmount () {
        if (this._unsubLayout) {
            this._unsubLayout();
        }
        if (this._unsubAddon) {
            this._unsubAddon();
        }
        if (this._copyTimer) {
            clearTimeout(this._copyTimer);
        }
    }

    handleCopyCode () {
        const text = String(this.props.codeEditorValue || '');
        try {
            if (clipboard && typeof clipboard.writeText === 'function') {
                clipboard.writeText(text);
            } else if (navigator && navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text);
            }
            this.setState({copiedJustNow: true});
            if (this._copyTimer) {
                clearTimeout(this._copyTimer);
            }
            this._copyTimer = setTimeout(() => this.setState({copiedJustNow: false}), 1500);
        } catch (err) {
            // Ignore clipboard errors.
        }
    }

    buildActionContext () {
        return {
            code: this.props.codeEditorValue || '',
            language: this.props.codeEditorLanguage || 'cpp',
            isLocked: Boolean(this.props.isCodeEditorLocked),
            copyCode: this.handleCopyCode
        };
    }

    handleCodeButtonClick (event) {
        const idx = Number(event.currentTarget.dataset.btnIndex);
        const codeButtons = Array.isArray(this.state.toolsConfig.codeButtons) ?
            this.state.toolsConfig.codeButtons :
            [];
        const btn = codeButtons[idx];
        if (btn && typeof btn.onClick === 'function') {
            btn.onClick(this.buildActionContext());
        }
    }

    render () {
        const {toolsConfig, hasCodeSlot, copiedJustNow} = this.state;
        const locale = (typeof window !== 'undefined' && window.localStorage &&
            window.localStorage.getItem('mkeblock.locale')) || 'en';
        const codeButtons = Array.isArray(toolsConfig.codeButtons) ? toolsConfig.codeButtons : [];
        const showCopyBtn = Boolean(toolsConfig.showCopyCode);
        const showOverlay = hasCodeSlot || showCopyBtn || codeButtons.length > 0;
        const actionCtx = this.buildActionContext();

        return (
            <div className={styles.hardwareShell}>
                <OriginalHardwareComponent {...this.props} />
                {showOverlay ? (
                    <div className={styles.codeToolbarOverlay}>
                        {showCopyBtn ? (
                            <button
                                className={copiedJustNow ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn}
                                title={locale.startsWith('vi') ? 'Sao chép mã' : 'Copy code'}
                                type="button"
                                onClick={this.handleCopyCode}
                            >
                                {copiedJustNow ?
                                    (locale.startsWith('vi') ? 'Đã chép' : 'Copied') :
                                    'Copy'}
                            </button>
                        ) : null}
                        {codeButtons.map((btn, idx) => (
                            <button
                                className={btn.className || styles.toolBtn}
                                data-btn-index={idx}
                                key={btn.id || `code_btn_${idx}`}
                                style={btn.style || null}
                                title={resolveToolLabel(btn.title, locale)}
                                type="button"
                                onClick={this.handleCodeButtonClick}
                            >
                                {resolveToolLabel(btn.label || btn.text || btn.id, locale)}
                            </button>
                        ))}
                        <CodeEditorToolbarSlot {...actionCtx} />
                    </div>
                ) : null}
            </div>
        );
    }
}

BuiltInHardwareWrapper.propTypes = {
    codeEditorLanguage: PropTypes.string,
    codeEditorValue: PropTypes.string,
    isCodeEditorLocked: PropTypes.bool
};

export default createAddonSlotComponent('HardwarePanel', BuiltInHardwareWrapper);
