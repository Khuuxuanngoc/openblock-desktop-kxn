import PropTypes from 'prop-types';
import React from 'react';
import OriginalHardwareConsoleComponent from 'openblock-gui/src/components/hardware-console/hardware-console.jsx';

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

const EmptySerialToolbar = () => null;
const SerialMonitorToolbarSlot = createAddonSlotComponent('SerialMonitorToolbar', EmptySerialToolbar);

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

class CustomHardwareConsole extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            toolsConfig: getHardwareToolsConfig(),
            hasSerialSlot: getAddonHostRuntimeState().registeredSlots.includes('SerialMonitorToolbar')
        };
        this.writeSerial = this.writeSerial.bind(this);
        this.setBaudrateQuick = this.setBaudrateQuick.bind(this);
        this.handleQuickBaudClick = this.handleQuickBaudClick.bind(this);
        this.handleSerialButtonClick = this.handleSerialButtonClick.bind(this);
    }

    componentDidMount () {
        this._unsubLayout = subscribeLayoutBridge(snapshot => {
            this.setState({toolsConfig: snapshot.hardwareToolsConfig || {}});
        });
        this._unsubAddon = subscribeAddonHost(runtimeState => {
            this.setState({
                hasSerialSlot: runtimeState.registeredSlots.includes('SerialMonitorToolbar')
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
    }

    writeSerial (data) {
        const {vm, deviceId, peripheralName, onNoPeripheralIsConnected} = this.props;
        if (peripheralName && vm && typeof vm.writeToPeripheral === 'function') {
            vm.writeToPeripheral(deviceId, String(data));
            return true;
        }
        if (typeof onNoPeripheralIsConnected === 'function') {
            onNoPeripheralIsConnected();
        }
        return false;
    }

    setBaudrateQuick (nextBaud) {
        const {vm, deviceId, peripheralName, onSetBaudrate, onNoPeripheralIsConnected} = this.props;
        const parsed = parseInt(nextBaud, 10);
        if (!parsed) {
            return false;
        }
        if (typeof onSetBaudrate === 'function') {
            onSetBaudrate(String(parsed));
        }
        if (peripheralName && vm && typeof vm.setPeripheralBaudrate === 'function') {
            vm.setPeripheralBaudrate(deviceId, parsed);
            return true;
        }
        if (!peripheralName && typeof onNoPeripheralIsConnected === 'function') {
            onNoPeripheralIsConnected();
        }
        return false;
    }

    buildActionContext () {
        return {
            baudrate: this.props.baudrate,
            eol: this.props.eol,
            deviceId: this.props.deviceId,
            peripheralName: this.props.peripheralName,
            vm: this.props.vm,
            writeSerial: this.writeSerial,
            setBaudrate: this.setBaudrateQuick,
            cleanConsole: this.props.onClickClean,
            togglePause: this.props.onClickPause
        };
    }

    handleQuickBaudClick (event) {
        const rateStr = event.currentTarget.dataset.baud;
        if (rateStr) {
            this.setBaudrateQuick(rateStr);
        }
    }

    handleSerialButtonClick (event) {
        const idx = Number(event.currentTarget.dataset.btnIndex);
        const serialButtons = Array.isArray(this.state.toolsConfig.serialButtons) ?
            this.state.toolsConfig.serialButtons :
            [];
        const btn = serialButtons[idx];
        if (btn && typeof btn.onClick === 'function') {
            btn.onClick(this.buildActionContext());
        }
    }

    render () {
        const {toolsConfig, hasSerialSlot} = this.state;
        const locale = (this.props.intl && this.props.intl.locale) || 'en';
        const serialButtons = Array.isArray(toolsConfig.serialButtons) ? toolsConfig.serialButtons : [];
        const quickBaudrates = Array.isArray(toolsConfig.quickBaudrates) ? toolsConfig.quickBaudrates : [];
        const showToolbar = hasSerialSlot || serialButtons.length > 0 || quickBaudrates.length > 0;
        const actionCtx = this.buildActionContext();

        return (
            <div className={styles.consoleShell}>
                {showToolbar ? (
                    <div className={styles.serialToolbarBar}>
                        {quickBaudrates.map(rate => {
                            const rateStr = String(rate);
                            const isActive = String(this.props.baudrate) === rateStr;
                            return (
                                <button
                                    className={isActive ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn}
                                    data-baud={rateStr}
                                    key={`baud_${rateStr}`}
                                    title={`Baud ${rateStr}`}
                                    type="button"
                                    onClick={this.handleQuickBaudClick}
                                >
                                    {rateStr}
                                </button>
                            );
                        })}
                        {serialButtons.map((btn, idx) => (
                            <button
                                className={btn.className || styles.toolBtn}
                                data-btn-index={idx}
                                key={btn.id || `serial_btn_${idx}`}
                                style={btn.style || null}
                                title={resolveToolLabel(btn.title, locale)}
                                type="button"
                                onClick={this.handleSerialButtonClick}
                            >
                                {resolveToolLabel(btn.label || btn.text || btn.id, locale)}
                            </button>
                        ))}
                        <SerialMonitorToolbarSlot {...actionCtx} />
                    </div>
                ) : null}
                <div className={styles.consoleBody}>
                    <OriginalHardwareConsoleComponent {...this.props} />
                </div>
            </div>
        );
    }
}

CustomHardwareConsole.propTypes = {
    baudrate: PropTypes.string,
    deviceId: PropTypes.string,
    eol: PropTypes.string,
    intl: PropTypes.shape({
        locale: PropTypes.string
    }),
    onClickClean: PropTypes.func,
    onClickPause: PropTypes.func,
    onNoPeripheralIsConnected: PropTypes.func,
    onSetBaudrate: PropTypes.func,
    peripheralName: PropTypes.string,
    vm: PropTypes.shape({
        writeToPeripheral: PropTypes.func,
        setPeripheralBaudrate: PropTypes.func
    })
};

export default CustomHardwareConsole;
