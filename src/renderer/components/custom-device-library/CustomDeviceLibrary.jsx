import {ipcRenderer} from 'electron';
import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';
import VM from 'openblock-vm';
import {connect} from 'react-redux';
import {compose} from 'redux';
import {defineMessages, FormattedMessage, injectIntl, intlShape} from 'react-intl';

import analytics from 'openblock-gui/src/lib/analytics';
import {setDeviceData} from 'openblock-gui/src/reducers/device-data';
import {makeDeviceLibrary} from 'openblock-gui/src/lib/libraries/devices/index.jsx';

import LibraryComponent from 'openblock-gui/src/components/library/library.jsx';
import deviceIcon from 'openblock-gui/src/components/action-menu/icon--sprite.svg';

import {createAddonSlotComponent} from '../../addonRuntime';
import {
    applyPolicyToDeviceLibraryList,
    getCachedBoardPolicy,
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
            'requestLoadDevice'
        ]);
        this.state = {
            customBoardModalOpen: false,
            boardManagerModalOpen: false,
            boardPolicy: getCachedBoardPolicy()
        };
    }

    componentDidMount () {
        window.addEventListener('keydown', this.handleKeyDown);
        this.handleRefreshDeviceList();
        syncOnlineBoardPolicy().then(res => {
            if (res && res.policy) {
                this.setState({boardPolicy: res.policy});
                this.handleRefreshDeviceList();
            }
        });
    }

    componentWillUnmount () {
        window.removeEventListener('keydown', this.handleKeyDown);
    }

    handleKeyDown (event) {
        const isModifierMatch = (event.ctrlKey || event.metaKey) && event.shiftKey && event.altKey;
        if (isModifierMatch && event.code === 'KeyB') {
            event.preventDefault();
            event.stopPropagation();
            if (!this.state.boardManagerModalOpen) {
                this.handleOpenBoardManagerModal();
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

    handleItemSelect (item) {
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
        registerCardBuyUrls('device', deviceLibraryThumbnailData);
        const policySettings = (this.state.boardPolicy && this.state.boardPolicy.settings) || {};
        const allowUserCustom = policySettings.allowUserCustomBoards !== false;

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
                <div className={styles.headerActions}>
                    {allowUserCustom ? (
                        <React.Fragment>
                            <button
                                className={styles.actionButton}
                                type="button"
                                onClick={this.handleImportConfig}
                            >
                                <FormattedMessage
                                    defaultMessage="Import Config"
                                    description="Button to import a custom board JSON config file"
                                    id="gui.deviceLibrary.importCustomBoardConfig"
                                />
                            </button>
                            <button
                                className={`${styles.actionButton} ${styles.actionButtonPrimary}`}
                                type="button"
                                onClick={this.handleOpenCustomBoardModal}
                            >
                                <FormattedMessage
                                    defaultMessage="+ Add custom board"
                                    description="Button to open the add custom board modal"
                                    id="gui.deviceLibrary.addCustomBoard"
                                />
                            </button>
                        </React.Fragment>
                    ) : null}
                </div>
                {this.state.customBoardModalOpen ? (
                    <CustomBoardModal
                        onBoardsChanged={this.handleRefreshDeviceList}
                        onRequestClose={this.handleCloseCustomBoardModal}
                    />
                ) : null}
                {this.state.boardManagerModalOpen ? (
                    <BoardManagerModal
                        onBoardsChanged={this.handleRefreshDeviceList}
                        onRequestClose={this.handleCloseBoardManagerModal}
                    />
                ) : null}
            </React.Fragment>
        );
    }
}

DeviceLibrary.propTypes = {
    deviceData: PropTypes.instanceOf(Array).isRequired,
    intl: intlShape.isRequired,
    onDeviceSelected: PropTypes.func,
    onRequestClose: PropTypes.func,
    onSetDeviceData: PropTypes.func.isRequired,
    vm: PropTypes.instanceOf(VM).isRequired // eslint-disable-line react/no-unused-prop-types
};

const mapStateToProps = state => ({
    deviceData: state.scratchGui.deviceData.deviceData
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
