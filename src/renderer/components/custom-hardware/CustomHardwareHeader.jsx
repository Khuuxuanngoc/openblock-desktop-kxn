import PropTypes from 'prop-types';
import React from 'react';
import OriginalHardwareHeaderComponent from 'openblock-gui/src/components/hardware-header/hardware-header.jsx';

import {
    getHardwareToolsConfig,
    subscribeLayoutBridge
} from '../../addonLayoutBridge';
import {createAddonSlotComponent} from '../../addonRuntime';
import styles from './CustomHardware.css';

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

class BuiltInHardwareHeaderWrapper extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            toolsConfig: getHardwareToolsConfig()
        };
        this.handleHeaderButtonClick = this.handleHeaderButtonClick.bind(this);
    }

    componentDidMount () {
        this._unsubLayout = subscribeLayoutBridge(snapshot => {
            this.setState({toolsConfig: snapshot.hardwareToolsConfig || {}});
        });
    }

    componentWillUnmount () {
        if (this._unsubLayout) {
            this._unsubLayout();
        }
    }

    handleHeaderButtonClick (event) {
        const idx = Number(event.currentTarget.dataset.btnIndex);
        const headerButtons = Array.isArray(this.state.toolsConfig.headerButtons) ?
            this.state.toolsConfig.headerButtons :
            [];
        const btn = headerButtons[idx];
        if (btn && typeof btn.onClick === 'function') {
            btn.onClick({onUpload: this.props.onUpload});
        }
    }

    render () {
        const headerButtons = Array.isArray(this.state.toolsConfig.headerButtons) ?
            this.state.toolsConfig.headerButtons :
            [];
        const locale = (this.props.intl && this.props.intl.locale) || 'en';
        if (headerButtons.length === 0) {
            return <OriginalHardwareHeaderComponent {...this.props} />;
        }
        return (
            <React.Fragment>
                <OriginalHardwareHeaderComponent {...this.props} />
                <div className={styles.headerExtraBar}>
                    {headerButtons.map((btn, idx) => (
                        <button
                            className={btn.className || styles.toolBtn}
                            data-btn-index={idx}
                            key={btn.id || `hdr_btn_${idx}`}
                            style={btn.style || null}
                            title={resolveToolLabel(btn.title, locale)}
                            type="button"
                            onClick={this.handleHeaderButtonClick}
                        >
                            {resolveToolLabel(btn.label || btn.text || btn.id, locale)}
                        </button>
                    ))}
                </div>
            </React.Fragment>
        );
    }
}

BuiltInHardwareHeaderWrapper.propTypes = {
    intl: PropTypes.shape({
        locale: PropTypes.string
    }),
    onUpload: PropTypes.func
};

export default createAddonSlotComponent('HardwareHeader', BuiltInHardwareHeaderWrapper);
