import {ipcRenderer} from 'electron';
import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';
import VM from 'openblock-vm';
import {compose} from 'redux';
import {connect} from 'react-redux';
import {defineMessages, FormattedMessage, injectIntl, intlShape} from 'react-intl';

import analytics from 'openblock-gui/src/lib/analytics';
import extensionLibraryContent from 'openblock-gui/src/lib/libraries/extensions/index.jsx';
import LibraryComponent from 'openblock-gui/src/components/library/library.jsx';
import extensionIcon from 'openblock-gui/src/components/action-menu/icon--sprite.svg';

import {createAddonSlotComponent} from '../../addonRuntime';
import {registerCustomTutorials} from '../../onlineTutorialsRuntime';
import {
    registerCardBuyUrls,
    registerCardTutorialCloser
} from '../custom-library-item/cardLinksRegistry';
import {
    isSpriteExtensionBuilderEnabled,
    subscribeExtensionBuilderPolicy,
    toggleSpriteExtensionBuilderInternal
} from '../../customExtensionsRuntime';
import {
    getWorkspaceScope,
    subscribeWorkspaceScope
} from '../../uploadSpriteRuntime';
import CustomExtensionModal from './CustomExtensionModal.jsx';
import OnlineExtensionManagerModal from './OnlineExtensionManagerModal.jsx';
import styles from './CustomExtensionLibrary.css';

const messages = defineMessages({
    extensionTitle: {
        defaultMessage: 'Choose an Extension',
        description: 'Heading for the extension library',
        id: 'gui.extensionLibrary.chooseAnExtension'
    },
    extensionUrl: {
        defaultMessage: 'Enter the URL of the extension',
        description: 'Prompt for unoffical extension url',
        id: 'gui.extensionLibrary.extensionUrl'
    },
    shieldTag: {
        id: 'gui.library.shieldTag',
        defaultMessage: 'Shield',
        description: 'Shield tag to filter all shield libraries.'
    },
    actuatorTag: {
        id: 'gui.library.actuatorTag',
        defaultMessage: 'Actuator',
        description: 'Actuator tag to filter all actuator libraries.'
    },
    sensorTag: {
        id: 'gui.library.sensorTag',
        defaultMessage: 'Sensor',
        description: 'Sensor tag to filter all sensor libraries.'
    },
    displayTag: {
        id: 'gui.library.displayTag',
        defaultMessage: 'Display',
        description: 'Display tag to filter all display libraries.'
    },
    communicationTag: {
        id: 'gui.library.communicationTag',
        defaultMessage: 'Communication',
        description: 'Communication tag to filter all communication libraries.'
    },
    otherTag: {
        id: 'gui.library.otherTag',
        defaultMessage: 'Other',
        description: 'Other tag to filter all other libraries.'
    },
    customTag: {
        id: 'gui.extensionLibrary.customTag',
        defaultMessage: 'Custom',
        description: 'Custom tag to filter imported or user-created extensions.'
    }
});

const SHIELD_TAG = {tag: 'shield', intlLabel: messages.shieldTag};
const ACTUATOR_TAG = {tag: 'actuator', intlLabel: messages.actuatorTag};
const SENSOR_TAG = {tag: 'sensor', intlLabel: messages.sensorTag};
const DISPLAY_TAG = {tag: 'display', intlLabel: messages.displayTag};
const COMMUNICATION_TAG = {tag: 'communication', intlLabel: messages.communicationTag};
const OTHER_TAG = {tag: 'other', intlLabel: messages.otherTag};
const CUSTOM_TAG = {tag: 'custom', intlLabel: messages.customTag};
const tagListPrefix = [SHIELD_TAG, ACTUATOR_TAG, SENSOR_TAG, DISPLAY_TAG, COMMUNICATION_TAG, OTHER_TAG, CUSTOM_TAG];

class ExtensionLibrary extends React.PureComponent {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleUpdateScratchExtensions',
            'handleUpdateDeviceExtensions',
            'handleItemSelect',
            'handleImportExtension',
            'handleOpenCreateModal',
            'handleCloseCreateModal',
            'handleOpenOnlineModal',
            'handleCloseOnlineModal',
            'handleBeforeDeleteExtension',
            'handleDismissNotice',
            'handleScopeChange',
            'handleExtensionsChanged',
            'handleKeyDown',
            'isShowingScratchExtensions'
        ]);
        this.state = {
            scratchExtensions: [],
            deviceExtensions: [],
            createModalOpen: false,
            onlineModalOpen: false,
            statusNotice: null,
            workspaceScope: getWorkspaceScope(),
            allowSpriteBuilder: isSpriteExtensionBuilderEnabled()
        };
    }

    componentDidMount () {
        this._unsubscribeScope = subscribeWorkspaceScope(this.handleScopeChange);
        this._unsubBuilderPolicy = subscribeExtensionBuilderPolicy(policy => {
            this.setState({allowSpriteBuilder: Boolean(policy && policy.allowSpriteBuilder)});
        });
        window.addEventListener('keydown', this.handleKeyDown);
        if (this.isShowingScratchExtensions()) {
            this.handleUpdateScratchExtensions();
        } else {
            this.handleUpdateDeviceExtensions();
        }
    }

    componentWillUnmount () {
        window.removeEventListener('keydown', this.handleKeyDown);
        registerCardTutorialCloser(null);
        if (this._unsubscribeScope) {
            this._unsubscribeScope();
        }
        if (this._unsubBuilderPolicy) {
            this._unsubBuilderPolicy();
        }
    }

    handleKeyDown (event) {
        const isModifierMatch = (event.ctrlKey || event.metaKey) && event.shiftKey && event.altKey;
        if (isModifierMatch && event.code === 'KeyS') {
            event.preventDefault();
            event.stopPropagation();
            const enabled = toggleSpriteExtensionBuilderInternal();
            this.setState({
                allowSpriteBuilder: enabled,
                statusNotice: {
                    type: 'success',
                    text: enabled ?
                        'MKE Internal: Đã bật Extension Builder cho Sprite (JavaScript).' :
                        'MKE Internal: Đã ẩn Extension Builder cho Sprite.'
                }
            });
        }
    }

    async handleExtensionsChanged () {
        await Promise.all([
            this.handleUpdateScratchExtensions(),
            this.handleUpdateDeviceExtensions()
        ]);
    }

    handleScopeChange (workspaceScope) {
        this.setState({workspaceScope}, () => {
            if (this.isShowingScratchExtensions()) {
                this.handleUpdateScratchExtensions();
            } else {
                this.handleUpdateDeviceExtensions();
            }
        });
    }

    isShowingScratchExtensions () {
        return Boolean(
            this.props.isRealtimeMode ||
            !this.props.deviceId ||
            this.state.workspaceScope === 'stage'
        );
    }

    handleUpdateScratchExtensions () {
        return this.props.vm.extensionManager.getExtensionsList(Object.assign([], extensionLibraryContent))
            .then(data => {
                if (data) {
                    this.setState({scratchExtensions: data});
                }
            });
    }

    handleUpdateDeviceExtensions () {
        return this.props.vm.extensionManager.getDeviceExtensionsList()
            .then(data => {
                if (data) {
                    this.setState({deviceExtensions: data});
                }
            });
    }

    isExtensionCompatibleWithCurrentDevice (extension) {
        if (!extension || !extension.supportDevice) {
            return true;
        }
        const device = this.props.deviceData.find(dev => dev.deviceId === this.props.deviceId);
        return extension.supportDevice.includes(this.props.deviceId) ||
            Boolean(device && extension.supportDevice.includes(device.deviceExtensionsCompatible)) ||
            extension.supportDevice.includes('*');
    }

    handleItemSelect (item) {
        const id = item.extensionId;

        if (this.isShowingScratchExtensions()) {
            let url = item.extensionURL ? item.extensionURL : id;
            if (!item.disabled && !id) {
                // eslint-disable-next-line no-alert
                url = prompt(this.props.intl.formatMessage(messages.extensionUrl));
            }
            if (id && !item.disabled) {
                if (this.props.vm.extensionManager.isExtensionLoaded(url)) {
                    this.props.vm.extensionManager.unloadExtension(url);
                    this.handleUpdateScratchExtensions();
                } else {
                    this.props.vm.extensionManager.loadExtensionURL(url).then(() => {
                        this.handleUpdateScratchExtensions();
                        analytics.event({
                            category: 'extensions',
                            action: 'select extension',
                            label: id
                        });
                    })
                        .catch(err => {
                            this.setState({
                                statusNotice: {
                                    type: 'error',
                                    text: `Failed to load extension "${item.name || id}": ${err.message || err}`
                                }
                            });
                        });
                }
            }
        } else if (id && !item.disabled) {
            if (this.props.vm.extensionManager.isDeviceExtensionLoaded(id)) {
                this.props.vm.extensionManager.unloadDeviceExtension(id);
                this.handleUpdateDeviceExtensions();
            } else {
                this.props.vm.extensionManager.loadDeviceExtension(id).then(() => {
                    this.handleUpdateDeviceExtensions();
                    analytics.event({
                        category: 'extensions',
                        action: 'select device extension',
                        label: id
                    });
                })
                    .catch(err => {
                        console.error(err); // eslint-disable-line no-console
                        this.setState({
                            statusNotice: {
                                type: 'error',
                                text: `Failed to load extension "${item.name || id}": ${err.message || err}`
                            }
                        });
                    });
            }
        }
    }

    async handleImportExtension () {
        this.setState({statusNotice: null});
        const result = await ipcRenderer.invoke('custom-extensions:import-file', this.props.locale);
        if (!result || result.canceled) {
            return;
        }
        if (!result.ok) {
            this.setState({
                statusNotice: {
                    type: 'error',
                    text: result.error || 'Failed to import extension.'
                }
            });
            return;
        }

        await this.handleExtensionsChanged();

        const importedTuts = Array.isArray(result.importedTutorials) ? result.importedTutorials : [];
        if (importedTuts.length > 0) {
            try {
                const tutListRes = await ipcRenderer.invoke('custom-tutorials:list');
                if (tutListRes && tutListRes.ok && Array.isArray(tutListRes.tutorials)) {
                    registerCustomTutorials(tutListRes.tutorials);
                }
            } catch (err) {
                // Ignore refresh error; disk state is already updated.
            }
        }

        const imported = Array.isArray(result.imported) ? result.imported : [];
        const names = imported.map(ext => `${ext.name} (${ext.extensionId})`).join(', ');
        const tutNames = importedTuts.map(t => t.id).join(', ');
        const hasDeviceImport = imported.some(ext => !ext || ext.target !== 'sprite');
        let detail = '';
        if (this.isShowingScratchExtensions() && hasDeviceImport) {
            detail = ' Switch to the Device tab in Upload mode and select a supported board ' +
                'to use this device extension.';
        } else if (!this.isShowingScratchExtensions() &&
            imported.length > 0 &&
            imported.some(ext => ext && ext.target !== 'sprite') &&
            !imported.some(ext => this.isExtensionCompatibleWithCurrentDevice(ext))) {
            const supported = Array.from(new Set(
                imported.reduce((acc, ext) => acc.concat(ext.supportDevice || []), [])
            )).join(', ');
            detail = ` Note: current board is not in supportDevice (${supported}).` +
                ' Select a supported board or edit supported devices in "+ Create Extension".';
        }

        this.setState({
            statusNotice: {
                type: 'success',
                text: `Imported ${names}${tutNames ? ` + tutorial (${tutNames})` : ''}.${detail}`
            }
        });
    }

    handleOpenCreateModal () {
        this.setState({createModalOpen: true, statusNotice: null});
    }

    handleCloseCreateModal () {
        this.setState({createModalOpen: false});
    }

    handleOpenOnlineModal () {
        this.setState({onlineModalOpen: true, statusNotice: null});
    }

    handleCloseOnlineModal () {
        this.setState({onlineModalOpen: false});
    }

    handleBeforeDeleteExtension (extensionId) {
        if (this.props.vm.extensionManager.isDeviceExtensionLoaded(extensionId)) {
            this.props.vm.extensionManager.unloadDeviceExtension(extensionId);
        }
        if (this.props.vm.extensionManager.isExtensionLoaded(extensionId)) {
            this.props.vm.extensionManager.unloadExtension(extensionId);
        }
    }

    handleDismissNotice () {
        this.setState({statusNotice: null});
    }

    render () {
        let extensionLibraryThumbnailData = [];
        const device = this.props.deviceData.find(dev => dev.deviceId === this.props.deviceId);
        const realDevId = (this.props.deviceId && this.props.deviceId.indexOf('_') !== -1) ?
            this.props.deviceId.split('_')[1] :
            this.props.deviceId;
        const showingScratch = this.isShowingScratchExtensions();
        const filterAndSort = extensions => extensions.filter(extension => {
            if (!showingScratch && extension.supportDevice) {
                return extension.supportDevice.includes(this.props.deviceId) ||
                    (realDevId && extension.supportDevice.includes(realDevId)) ||
                    Boolean(device && extension.supportDevice.includes(device.deviceExtensionsCompatible)) ||
                    extension.supportDevice.includes('*');
            }
            return true;
        })
            .map(extension => ({
                rawURL: extension.iconURL || extensionIcon,
                ...extension
            }))
            .sort((a, b) => {
                if ((b.isLoaded !== true) && (a.isLoaded === true)) return -1;
                return 1;
            });

        if (showingScratch) {
            extensionLibraryThumbnailData = filterAndSort(this.state.scratchExtensions);
        } else {
            extensionLibraryThumbnailData = filterAndSort(this.state.deviceExtensions);
        }
        registerCardBuyUrls('extension', extensionLibraryThumbnailData, this.props.locale);
        registerCardTutorialCloser(this.props.onRequestClose);

        const {statusNotice} = this.state;

        return (
            <React.Fragment>
                <LibraryComponent
                    autoClose={false}
                    data={extensionLibraryThumbnailData}
                    filterable
                    id="extensionLibrary"
                    isUnloadble
                    tags={showingScratch ? [COMMUNICATION_TAG, CUSTOM_TAG] : tagListPrefix}
                    title={this.props.intl.formatMessage(messages.extensionTitle)}
                    visible={this.props.visible}
                    onItemSelected={this.handleItemSelect}
                    onRequestClose={this.props.onRequestClose}
                />
                <div className={styles.headerActions}>
                    <button
                        className={styles.actionButton}
                        title="Browse GitHub Extension Registry or Install from URL"
                        type="button"
                        onClick={this.handleOpenOnlineModal}
                    >
                        <FormattedMessage
                            defaultMessage="Online Manager"
                            description="Button to open the online extension manager modal"
                            id="gui.extensionLibrary.onlineExtensionManager"
                        />
                    </button>
                    <button
                        className={styles.actionButton}
                        title="Import .zip, .mext, or index.js"
                        type="button"
                        onClick={this.handleImportExtension}
                    >
                        <FormattedMessage
                            defaultMessage="Import Extension"
                            description="Button to import an OpenBlock or mBlock extension (.zip / .mext)"
                            id="gui.extensionLibrary.importCustomExtension"
                        />
                    </button>
                    <button
                        className={`${styles.actionButton} ${styles.actionButtonPrimary}`}
                        type="button"
                        onClick={this.handleOpenCreateModal}
                    >
                        <FormattedMessage
                            defaultMessage="+ Create Extension"
                            description="Button to open the create or manage custom extension modal"
                            id="gui.extensionLibrary.createCustomExtension"
                        />
                    </button>
                </div>
                {statusNotice ? (
                    <div
                        className={`${styles.statusBanner} ${
                            statusNotice.type === 'error' ? styles.statusBannerError : styles.statusBannerSuccess
                        }`}
                    >
                        <span>{statusNotice.text}</span>
                        <button
                            aria-label="Close"
                            className={styles.statusBannerClose}
                            type="button"
                            onClick={this.handleDismissNotice}
                        >
                            ×
                        </button>
                    </div>
                ) : null}
                {this.state.createModalOpen ? (
                    <CustomExtensionModal
                        defaultPreset={showingScratch && this.state.allowSpriteBuilder ? 'sprite' : 'arduino'}
                        locale={this.props.locale}
                        vm={this.props.vm}
                        onBeforeDeleteExtension={this.handleBeforeDeleteExtension}
                        onExtensionsChanged={this.handleExtensionsChanged}
                        onRequestClose={this.handleCloseCreateModal}
                    />
                ) : null}
                {this.state.onlineModalOpen ? (
                    <OnlineExtensionManagerModal
                        locale={this.props.locale}
                        onBeforeDeleteExtension={this.handleBeforeDeleteExtension}
                        onExtensionsChanged={this.handleExtensionsChanged}
                        onRequestClose={this.handleCloseOnlineModal}
                    />
                ) : null}
            </React.Fragment>
        );
    }
}

ExtensionLibrary.propTypes = {
    deviceData: PropTypes.instanceOf(Array).isRequired,
    deviceId: PropTypes.string,
    intl: intlShape.isRequired,
    isRealtimeMode: PropTypes.bool,
    locale: PropTypes.string,
    onRequestClose: PropTypes.func,
    visible: PropTypes.bool,
    vm: PropTypes.instanceOf(VM).isRequired // eslint-disable-line react/no-unused-prop-types
};

const mapStateToProps = state => ({
    deviceData: state.scratchGui.deviceData.deviceData,
    deviceId: state.scratchGui.device.deviceId,
    isRealtimeMode: state.scratchGui.programMode.isRealtimeMode,
    locale: state.locales.locale
});

export default createAddonSlotComponent('ExtensionLibrary', compose(
    injectIntl,
    connect(
        mapStateToProps
    )
)(ExtensionLibrary));
