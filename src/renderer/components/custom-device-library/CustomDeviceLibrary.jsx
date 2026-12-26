import {ipcRenderer} from 'electron';
import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';
import VM from 'openblock-vm';
import {connect} from 'react-redux';
import {compose} from 'redux';
import {defineMessages, injectIntl, intlShape} from 'react-intl';

import analytics from 'openblock-gui/src/lib/analytics';
import {setDeviceData} from 'openblock-gui/src/reducers/device-data';
import {makeDeviceLibrary} from 'openblock-gui/src/lib/libraries/devices/index.jsx';

import LibraryComponent from 'openblock-gui/src/components/library/library.jsx';
import deviceIcon from 'openblock-gui/src/components/action-menu/icon--sprite.svg';

import {createAddonSlotComponent} from '../../addonRuntime';
import {
    applyPolicyToDeviceLibraryList,
    getCachedBoardPolicy,
    subscribeBoardPolicy,
    syncOnlineBoardPolicy
} from '../../customBoardsRuntime';
import {registerCardBuyUrls} from '../custom-library-item/cardLinksRegistry';
import BoardManagerModal from './BoardManagerModal.jsx';
import CustomBoardModal from './CustomBoardModal.jsx';
import styles from './CustomDeviceLibrary.css';

const messages = defineMessages({
    deviceTitle: {
        defaultMessage: 'Choose an Device',
        description: 'Heading for the device library',
        id: 'gui.deviceLibrary.chooseADevice'
    },
    arduinoTag: {
        defaultMessage: 'Arduino',
        description: 'Arduino tag to filter all arduino devices.',
        id: 'gui.deviceLibrary.arduinoTag'
    },
    microPythonTag: {
        defaultMessage: 'MicroPython',
        description: 'Micro python tag to filter all micro python devices.',
        id: 'gui.deviceLibrary.microPythonTag'
    },
    kitTag: {
        defaultMessage: 'Kit',
        description: 'Kit tag to filter all kit devices.',
        id: 'gui.deviceLibrary.kitTag'
    },
    customTag: {
        defaultMessage: 'Custom',
        description: 'Custom tag to filter custom boards.',
        id: 'gui.deviceLibrary.customTag'
    }
});

const ARDUINO_TAG = {tag: 'Arduino', intlLabel: messages.arduinoTag};
const MICROPYTHON_TAG = {tag: 'MicroPython', intlLabel: messages.microPythonTag};
const KIT_TAG = {tag: 'Kit', intlLabel: messages.kitTag};
const CUSTOM_TAG = {tag: 'Custom', intlLabel: messages.customTag};
const tagListPrefix = [ARDUINO_TAG, MICROPYTHON_TAG, KIT_TAG, CUSTOM_TAG];

class DeviceLibrary extends React.PureComponent {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleItemSelect',
            'handleOpenCustomBoardModal',
            'handleCloseCustomBoardModal',
            'handleOpenBoardManagerModal',
            'handleCloseBoardManagerModal',
            'handleImportConfig',
            'handleKeyDown',
            'handleRefreshDeviceList',
            'requestLoadDevice',
            'handleCoreProgressEvent',
            'handleCloseCoreInstallModal',
            'handleRetryCoreInstall'
        ]);
        this.state = {
            customBoardModalOpen: false,
            boardManagerModalOpen: false,
            boardPolicy: getCachedBoardPolicy(),
            coreInstallState: null
        };
    }

    componentDidMount () {
        window.addEventListener('keydown', this.handleKeyDown);
        ipcRenderer.on('arduino-core:progress', this.handleCoreProgressEvent);
        this._unsubBoardPolicy = subscribeBoardPolicy(nextPolicy => {
            this.setState({boardPolicy: nextPolicy});
            this.handleRefreshDeviceList();
        });
        this.handleRefreshDeviceList();
        syncOnlineBoardPolicy().then(res => {
            if (res && res.policy) {
                this.setState({boardPolicy: getCachedBoardPolicy()});
                this.handleRefreshDeviceList();
            }
        });
    }

    componentWillUnmount () {
        window.removeEventListener('keydown', this.handleKeyDown);
        ipcRenderer.removeListener('arduino-core:progress', this.handleCoreProgressEvent);
        if (this._unsubBoardPolicy) {
            this._unsubBoardPolicy();
        }
    }

    handleKeyDown (event) {
        const isModifierMatch = (event.ctrlKey || event.metaKey) && event.shiftKey && event.altKey;
        if (isModifierMatch && event.code === 'KeyB') {
            event.preventDefault();
            event.stopPropagation();
            if (!this.state.boardManagerModalOpen) {
                this.handleOpenBoardManagerModal();
            }
        } else if (isModifierMatch && event.code === 'KeyD') {
            event.preventDefault();
            event.stopPropagation();
            if (!this.state.customBoardModalOpen) {
                this.handleOpenCustomBoardModal();
            }
        }
    }

    handleRefreshDeviceList () {
        return this.props.vm.extensionManager.getDeviceList().then(data => {
            const policy = getCachedBoardPolicy();
            this.setState({boardPolicy: policy});
            this.props.onSetDeviceData(applyPolicyToDeviceLibraryList(makeDeviceLibrary(data), policy));
        })
            .catch(() => {
                this.props.onSetDeviceData(applyPolicyToDeviceLibraryList(makeDeviceLibrary(), getCachedBoardPolicy()));
            });
    }

    requestLoadDevice (device) {
        const id = device.deviceId;
        const deviceExtensions = device.deviceExtensions;

        if (id && !device.disabled) {
            if (this.props.vm.extensionManager.isDeviceLoaded(id)) {
                this.props.onDeviceSelected(id);
            } else {
                this.props.vm.extensionManager.loadDeviceURL(device).then(() => {
                    this.props.vm.extensionManager.getDeviceExtensionsList().then(() => {
                        this.props.vm.installDeviceExtensions(Object.assign([], deviceExtensions));
                    });
                    this.props.onDeviceSelected(id);
                    analytics.event({
                        category: 'devices',
                        action: 'select device',
                        label: id
                    });
                })
                    .catch(err =>
                        console.error(err) // eslint-disable-line no-console
                    );
            }
        }
    }

    handleCoreProgressEvent (event, payload) {
        if (!payload || !payload.line || !this.state.coreInstallState || !this.state.coreInstallState.busy) {
            return;
        }
        this.setState(prev => ({
            coreInstallState: prev.coreInstallState ? Object.assign({}, prev.coreInstallState, {
                logs: prev.coreInstallState.logs.concat(payload.line).slice(-60)
            }) : null
        }));
    }

    handleCloseCoreInstallModal () {
        this.setState({coreInstallState: null});
    }

    async handleRetryCoreInstall () {
        const current = this.state.coreInstallState;
        if (current && current.device) {
            await this.handleItemSelect(current.device);
        }
    }

    async handleItemSelect (item) {
        if (item && !item.disabled && item.type !== 'microPython' && (item.fqbn || item.coreId)) {
            try {
                const checkRes = await ipcRenderer.invoke(
                    'arduino-core:check-fqbn',
                    item.fqbn || '',
                    item.coreId || ''
                );
                if (checkRes && checkRes.required && !checkRes.installed) {
                    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                        this.setState({
                            coreInstallState: {
                                busy: false,
                                device: item,
                                deviceName: item.name || item.deviceId,
                                coreId: checkRes.coreId || item.coreId || '',
                                logs: [],
                                error: 'Không có kết nối mạng. Vui lòng kiểm tra mạng Internet rồi thử lại.'
                            }
                        });
                        return;
                    }
                    if (!item.corePackageUrl) {
                        this.setState({
                            coreInstallState: {
                                busy: false,
                                device: item,
                                deviceName: item.name || item.deviceId,
                                coreId: checkRes.coreId || item.coreId || '',
                                logs: [],
                                error: `Board "${item.name || item.deviceId}" yêu cầu bộ biên dịch (${checkRes.coreId || 'Core'}) chưa được cài đặt trên máy.` // eslint-disable-line max-len
                            }
                        });
                        return;
                    }
                    this.setState({
                        coreInstallState: {
                            busy: true,
                            device: item,
                            deviceName: item.name || item.deviceId,
                            coreId: checkRes.coreId || item.coreId || '',
                            logs: [`Đang tải & cài đặt Core ${checkRes.coreId || item.coreId}...`],
                            error: ''
                        }
                    });
                    const ensureRes = await ipcRenderer.invoke('arduino-core:ensure-board-core', {
                        fqbn: item.fqbn || '',
                        coreId: item.coreId || '',
                        corePackageUrl: item.corePackageUrl || '',
                        name: item.name || item.deviceId
                    });
                    if (!ensureRes || !ensureRes.ok) {
                        this.setState(prev => ({
                            coreInstallState: prev.coreInstallState ? Object.assign({}, prev.coreInstallState, {
                                busy: false,
                                error: (ensureRes && ensureRes.error) || 'Không thể cài đặt Core cho board này.'
                            }) : null
                        }));
                        return;
                    }
                    this.setState({coreInstallState: null});
                }
            } catch (err) {
                this.setState({
                    coreInstallState: {
                        busy: false,
                        device: item,
                        deviceName: (item && item.name) || 'Board',
                        coreId: (item && item.coreId) || '',
                        logs: [],
                        error: err.message || 'Lỗi kiểm tra Core cho board.'
                    }
                });
                return;
            }
        }
        this.requestLoadDevice(item);
        this.props.onRequestClose();
    }

    handleOpenCustomBoardModal () {
        this.setState({customBoardModalOpen: true});
    }

    handleCloseCustomBoardModal () {
        this.setState({customBoardModalOpen: false});
    }

    handleOpenBoardManagerModal () {
        this.setState({boardManagerModalOpen: true});
    }

    handleCloseBoardManagerModal () {
        this.setState({boardManagerModalOpen: false});
    }

    async handleImportConfig () {
        const result = await ipcRenderer.invoke('custom-boards:import-file');
        if (result && result.ok) {
            await this.handleRefreshDeviceList();
        }
    }

    render () {
        const deviceLibraryThumbnailData = this.props.deviceData.map(device => ({
            rawURL: device.iconURL || deviceIcon,
            ...device
        }));
        registerCardBuyUrls('device', deviceLibraryThumbnailData, this.props.locale);

        return (
            <React.Fragment>
                <LibraryComponent
                    filterable
                    data={deviceLibraryThumbnailData}
                    id="deviceLibrary"
                    tags={tagListPrefix}
                    title={this.props.intl.formatMessage(messages.deviceTitle)}
                    onItemSelected={this.handleItemSelect}
                    onRequestClose={this.props.onRequestClose}
                />
                {this.state.customBoardModalOpen ? (
                    <CustomBoardModal
                        onBoardsChanged={this.handleRefreshDeviceList}
                        onRequestClose={this.handleCloseCustomBoardModal}
                    />
                ) : null}
                {this.state.boardManagerModalOpen ? (
                    <BoardManagerModal
                        locale={this.props.locale}
                        onBoardsChanged={this.handleRefreshDeviceList}
                        onImportConfig={this.handleImportConfig}
                        onOpenCustomBoardModal={this.handleOpenCustomBoardModal}
                        onRequestClose={this.handleCloseBoardManagerModal}
                    />
                ) : null}
                {this.state.coreInstallState ? (
                    <div className={styles.coreInstallBackdrop}>
                        <div className={styles.coreInstallCard}>
                            <h3 className={styles.coreInstallTitle}>
                                {this.state.coreInstallState.busy ?
                                    `Đang cài đặt Core cho ${this.state.coreInstallState.deviceName}...` :
                                    `Cài đặt Core: ${this.state.coreInstallState.deviceName}`}
                            </h3>
                            <div className={styles.coreInstallStatus}>
                                {this.state.coreInstallState.busy ?
                                    'Vui lòng chờ trong khi ứng dụng tải và cài đặt bộ biên dịch cần thiết.' :
                                    `Core yêu cầu: ${this.state.coreInstallState.coreId || 'N/A'}`}
                            </div>
                            {this.state.coreInstallState.error ? (
                                <div className={styles.coreInstallError}>
                                    {this.state.coreInstallState.error}
                                </div>
                            ) : null}
                            {this.state.coreInstallState.logs && this.state.coreInstallState.logs.length > 0 ? (
                                <pre className={styles.coreInstallLogs}>
                                    {this.state.coreInstallState.logs.join('\n')}
                                </pre>
                            ) : null}
                            {this.state.coreInstallState.busy ? null : (
                                <div className={styles.coreInstallActions}>
                                    <button
                                        className={styles.coreInstallBtn}
                                        type="button"
                                        onClick={this.handleCloseCoreInstallModal}
                                    >
                                        Đóng
                                    </button>
                                    {this.state.coreInstallState.device &&
                                        this.state.coreInstallState.device.corePackageUrl ? (
                                            <button
                                                className={`${styles.coreInstallBtn} ${styles.coreInstallBtnPrimary}`}
                                                type="button"
                                                onClick={this.handleRetryCoreInstall}
                                            >
                                                Thử lại
                                            </button>
                                        ) : null}
                                </div>
                            )}
                        </div>
                    </div>
                ) : null}
            </React.Fragment>
        );
    }
}

DeviceLibrary.propTypes = {
    deviceData: PropTypes.instanceOf(Array).isRequired,
    intl: intlShape.isRequired,
    locale: PropTypes.string,
    onDeviceSelected: PropTypes.func,
    onRequestClose: PropTypes.func,
    onSetDeviceData: PropTypes.func.isRequired,
    vm: PropTypes.instanceOf(VM).isRequired // eslint-disable-line react/no-unused-prop-types
};

const mapStateToProps = state => ({
    deviceData: state.scratchGui.deviceData.deviceData,
    locale: state.locales.locale
});

const mapDispatchToProps = dispatch => ({
    onSetDeviceData: data => dispatch(setDeviceData(data))
});

export default createAddonSlotComponent('DeviceLibrary', compose(
    injectIntl,
    connect(
        mapStateToProps,
        mapDispatchToProps
    )
)(DeviceLibrary));
