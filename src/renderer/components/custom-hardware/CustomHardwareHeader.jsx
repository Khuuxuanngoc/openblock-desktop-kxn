import {ipcRenderer} from 'electron';
import PropTypes from 'prop-types';
import React from 'react';
import {connect} from 'react-redux';
import OriginalHardwareHeaderComponent from 'openblock-gui/src/components/hardware-header/hardware-header.jsx';
import {STAGE_DISPLAY_SIZES} from 'openblock-gui/src/lib/layout-constants';
import {getStageDimensions} from 'openblock-gui/src/lib/screen-utils';

import {
    getHardwareToolsConfig,
    subscribeLayoutBridge
} from '../../addonLayoutBridge';
import {createAddonSlotComponent} from '../../addonRuntime';
import {
    getAllCustomBoards,
    subscribeBoardPolicy
} from '../../customBoardsRuntime';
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

const resolveActiveMicroPythonBoard = (deviceId, vm) => {
    const cleanId = String(deviceId || '').trim();
    const rtDevice = vm && vm.runtime && typeof vm.runtime.getDevice === 'function' ?
        vm.runtime.getDevice() :
        null;
    const rtId = rtDevice && rtDevice.deviceId ? String(rtDevice.deviceId).trim() : '';
    const customBoards = getAllCustomBoards();
    const board = customBoards.find(item => (cleanId && item.deviceId === cleanId) || (rtId && item.deviceId === rtId));
    const isMicroPython = Boolean(
        (board && board.type === 'microPython') ||
        (rtDevice && rtDevice.type === 'microPython')
    );
    const hasFirmware = Boolean(
        board &&
        (board.firmwareUrl || (Array.isArray(board.files) && board.files.length > 0))
    );
    return {
        isMicroPython,
        hasFirmware,
        board: board || null
    };
};

class BuiltInHardwareHeaderWrapper extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            toolsConfig: getHardwareToolsConfig(),
            policyTick: 0
        };
        this._confirmingFlash = false;
        this.handleHeaderButtonClick = this.handleHeaderButtonClick.bind(this);
        this.handleFlashFirmwareClick = this.handleFlashFirmwareClick.bind(this);
        this.handleSmartUpload = this.handleSmartUpload.bind(this);
    }

    componentDidMount () {
        this._unsubLayout = subscribeLayoutBridge(snapshot => {
            this.setState({toolsConfig: snapshot.hardwareToolsConfig || {}});
        });
        this._unsubBoardPolicy = subscribeBoardPolicy(() => {
            this.setState(prev => ({policyTick: prev.policyTick + 1}));
        });
    }

    componentWillUnmount () {
        if (this._unsubLayout) {
            this._unsubLayout();
        }
        if (this._unsubBoardPolicy) {
            this._unsubBoardPolicy();
        }
    }

    handleHeaderButtonClick (event) {
        const idx = Number(event.currentTarget.dataset.btnIndex);
        const headerButtons = Array.isArray(this.state.toolsConfig.headerButtons) ?
            this.state.toolsConfig.headerButtons :
            [];
        const btn = headerButtons[idx];
        if (btn && typeof btn.onClick === 'function') {
            btn.onClick({onUpload: this.handleSmartUpload});
        }
    }

    handleSmartUpload () {
        const {
            codeEditorValue,
            deviceId,
            isCodeEditorLocked,
            onNoPeripheralIsConnected,
            onOpenUploadProgress,
            onUpload,
            peripheralName,
            vm
        } = this.props;
        if (!peripheralName) {
            if (typeof onNoPeripheralIsConnected === 'function') {
                onNoPeripheralIsConnected();
            } else if (typeof onUpload === 'function') {
                onUpload();
            }
            return;
        }
        const blocklyBlockCanvas = typeof document === 'undefined' ?
            null :
            document.querySelector('.blocklyWorkspace .blocklyBlockCanvas');
        const hasBlocks = Boolean(blocklyBlockCanvas && blocklyBlockCanvas.childNodes.length > 0);
        const hasManualCode = !isCodeEditorLocked && String(codeEditorValue || '').trim().length > 0;
        if (hasBlocks || !hasManualCode || !vm || typeof vm.uploadToPeripheral !== 'function') {
            if (typeof onUpload === 'function') {
                onUpload();
            }
            return;
        }
        vm.uploadToPeripheral(deviceId, codeEditorValue);
        if (typeof onOpenUploadProgress === 'function') {
            onOpenUploadProgress();
        }
    }

    async handleFlashFirmwareClick () {
        if (this._confirmingFlash) {
            return;
        }
        const {
            deviceId,
            intl,
            onNoPeripheralIsConnected,
            onOpenUploadProgress,
            peripheralName,
            vm
        } = this.props;
        if (!peripheralName) {
            if (typeof onNoPeripheralIsConnected === 'function') {
                onNoPeripheralIsConnected();
            }
            return;
        }
        const {board} = resolveActiveMicroPythonBoard(deviceId, vm);
        if (!board || !vm || typeof vm.uploadFirmwareToPeripheral !== 'function') {
            return;
        }
        const locale = String((intl && intl.locale) || 'en').toLowerCase();
        const isVi = locale.startsWith('vi');
        const boardName = board.name || board.id || deviceId;
        const fwSource = board.firmwareUrl ||
            (Array.isArray(board.files) && board.files.map(f => f.url || f.filePath).filter(Boolean)
                .join(', ')) ||
            'Custom binary';
        const detailLines = [
            `Chip: ${board.chip || 'auto'}  |  Address: ${board.flashAddress || '0x0'}`,
            `Firmware: ${fwSource}`,
            isVi ?
                'Lưu ý: Quá trình này sẽ ghi đè firmware trên mạch (dữ liệu/code cũ có thể bị xóa).' :
                'Note: This overwrites existing firmware and files on the board.'
        ];

        this._confirmingFlash = true;
        try {
            const res = await ipcRenderer.invoke('app:show-message-box', {
                type: 'question',
                title: isVi ? 'Cài Firmware MicroPython' : 'Flash MicroPython Firmware',
                message: isVi ?
                    `Nạp firmware MicroPython cho "${boardName}" (${peripheralName})?` :
                    `Flash MicroPython firmware to "${boardName}" (${peripheralName})?`,
                detail: detailLines.join('\n'),
                buttons: isVi ? ['Nạp Firmware', 'Hủy'] : ['Flash Firmware', 'Cancel'],
                defaultId: 0
            });
            if (!res || !res.ok || res.response !== 0) {
                return;
            }
            vm.uploadFirmwareToPeripheral(deviceId);
            if (typeof onOpenUploadProgress === 'function') {
                onOpenUploadProgress();
            }
        } catch (err) {
            // Ignore user cancel or IPC errors gracefully.
        } finally {
            this._confirmingFlash = false;
        }
    }

    render () {
        const headerButtons = Array.isArray(this.state.toolsConfig.headerButtons) ?
            this.state.toolsConfig.headerButtons :
            [];
        const locale = (this.props.intl && this.props.intl.locale) || 'en';
        const isVi = String(locale).toLowerCase()
            .startsWith('vi');
        const {isMicroPython, hasFirmware, board} = resolveActiveMicroPythonBoard(
            this.props.deviceId,
            this.props.vm
        );
        const showFlashBtn = Boolean(isMicroPython && hasFirmware);
        const effectiveStageSize = this.props.stageSize === STAGE_DISPLAY_SIZES.hide ?
            STAGE_DISPLAY_SIZES.small :
            (this.props.stageSize || STAGE_DISPLAY_SIZES.small);
        const stageDimensions = getStageDimensions(effectiveStageSize, null);
        const extraBarStyle = {
            right: `${stageDimensions.width + 18}px`
        };

        const {
            codeEditorValue: _codeEditorValue,
            isCodeEditorLocked: _isCodeEditorLocked,
            onUpload: _onUpload,
            ...headerProps
        } = this.props;

        if (!showFlashBtn && headerButtons.length === 0) {
            return (
                <OriginalHardwareHeaderComponent
                    {...headerProps}
                    onUpload={this.handleSmartUpload}
                />
            );
        }
        return (
            <React.Fragment>
                <OriginalHardwareHeaderComponent
                    {...headerProps}
                    onUpload={this.handleSmartUpload}
                />
                <div
                    className={styles.headerExtraBar}
                    style={extraBarStyle}
                >
                    {showFlashBtn ? (
                        <button
                            className={styles.flashFirmwareBtn}
                            title={board && board.firmwareUrl ?
                                `${isVi ? 'Cài firmware từ' : 'Flash firmware from'}: ${board.firmwareUrl}` :
                                (isVi ? 'Cài Firmware MicroPython' : 'Flash MicroPython Firmware')}
                            type="button"
                            onClick={this.handleFlashFirmwareClick}
                        >
                            {isVi ? 'Cài MicroPython' : 'Flash Firmware'}
                        </button>
                    ) : null}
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
    codeEditorValue: PropTypes.string,
    deviceId: PropTypes.string,
    intl: PropTypes.shape({
        locale: PropTypes.string
    }),
    isCodeEditorLocked: PropTypes.bool,
    onNoPeripheralIsConnected: PropTypes.func,
    onOpenUploadProgress: PropTypes.func,
    onUpload: PropTypes.func,
    peripheralName: PropTypes.string,
    stageSize: PropTypes.string,
    vm: PropTypes.shape({
        runtime: PropTypes.shape({
            getDevice: PropTypes.func
        }),
        uploadFirmwareToPeripheral: PropTypes.func,
        uploadToPeripheral: PropTypes.func
    })
};

const mapStateToProps = state => ({
    codeEditorValue: state.scratchGui && state.scratchGui.code ? state.scratchGui.code.codeEditorValue : '',
    isCodeEditorLocked: state.scratchGui && state.scratchGui.code ?
        state.scratchGui.code.isCodeEditorLocked !== false :
        true
});

export default createAddonSlotComponent(
    'HardwareHeader',
    connect(mapStateToProps)(BuiltInHardwareHeaderWrapper)
);
