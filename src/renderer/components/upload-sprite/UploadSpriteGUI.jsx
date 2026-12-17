import {ipcRenderer} from 'electron';
import bindAll from 'lodash.bindall';
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';
import VM from 'openblock-vm';
import {connect} from 'react-redux';
import {defineMessages, FormattedMessage} from 'react-intl';

import OriginalGUIComponent from 'openblock-gui/src/components/gui/gui.jsx';
import {STAGE_SIZE_MODES} from 'openblock-gui/src/lib/layout-constants';
import {setStageSize} from 'openblock-gui/src/reducers/stage-size';

import {
    createAddonSlotComponent,
    initAddonHost
} from '../../addonRuntime';
import {
    getWorkspaceScope,
    setWorkspaceScope,
    subscribeWorkspaceScope
} from '../../uploadSpriteRuntime';
import AddonManagerModal from '../addon-manager-modal/AddonManagerModal.jsx';
import ArduinoCoreModal from '../arduino-core-modal/ArduinoCoreModal.jsx';
import BlockExportModal from '../block-export-modal/BlockExportModal.jsx';
import styles from './UploadSpriteGUI.css';

const EmptyOverlay = () => null;
const WorkspaceOverlaySlot = createAddonSlotComponent('WorkspaceOverlay', EmptyOverlay);

/**
 * Built-in App shell rendered inside `AppLayout` OTA slot so addons can wrap or replace full layout safely.
 * @param {object} props - `{guiProps, showUploadSwitcher, scope, deviceId, deviceName, vm, ...}`.
 * @returns {React.Element} built-in desktop layout.
 */
const BuiltInAppLayout = ({
    guiProps,
    showUploadSwitcher,
    scope,
    deviceId,
    deviceName,
    onSelectDevice,
    onSelectStage,
    vm
}) => (
    <React.Fragment>
        <OriginalGUIComponent {...guiProps} />
        {showUploadSwitcher ? (
            <div
                className={styles.scopeSwitcher}
                role="tablist"
            >
                <button
                    aria-selected={scope === 'device'}
                    className={classNames(
                        styles.scopeButton,
                        scope === 'device' ? styles.scopeButtonActive : null
                    )}
                    role="tab"
                    title={deviceName || deviceId}
                    type="button"
                    onClick={onSelectDevice}
                >
                    {deviceName || (
                        <FormattedMessage
                            defaultMessage="Device"
                            description="Switch to Upload-mode hardware blocks and C++ editor"
                            id="gui.uploadSprite.deviceTab"
                        />
                    )}
                </button>
                <button
                    aria-selected={scope === 'stage'}
                    className={classNames(
                        styles.scopeButton,
                        scope === 'stage' ? styles.scopeButtonActive : null
                    )}
                    role="tab"
                    type="button"
                    onClick={onSelectStage}
                >
                    <FormattedMessage
                        defaultMessage="Sprites"
                        description="Switch to Stage and Sprites workspace in Upload mode"
                        id="gui.uploadSprite.spritesTab"
                    />
                </button>
            </div>
        ) : null}
        <BlockExportModal />
        <WorkspaceOverlaySlot vm={vm} />
    </React.Fragment>
);

BuiltInAppLayout.propTypes = {
    deviceId: PropTypes.string,
    deviceName: PropTypes.string,
    guiProps: PropTypes.shape({}),
    onSelectDevice: PropTypes.func,
    onSelectStage: PropTypes.func,
    scope: PropTypes.string,
    showUploadSwitcher: PropTypes.bool,
    vm: PropTypes.instanceOf(VM)
};

const AppLayoutSlot = createAddonSlotComponent('AppLayout', BuiltInAppLayout);

class UploadSpriteGUI extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleScopeChange',
            'handleSelectDeviceScope',
            'handleSelectStageScope',
            'handleKeyDown',
            'handleCloseAddonManager',
            'handleOpenCoreManager',
            'handleCloseCoreManager'
        ]);
        this.state = {
            workspaceScope: getWorkspaceScope(),
            addonManagerOpen: false,
            coreManagerOpen: false
        };
    }

    componentDidMount () {
        this._unsubscribeScope = subscribeWorkspaceScope(this.handleScopeChange);
        window.addEventListener('keydown', this.handleKeyDown);
        initAddonHost({
            React,
            PropTypes,
            connect,
            VM,
            vm: this.props.vm,
            ipcRenderer,
            FormattedMessage,
            defineMessages,
            openCoreManager: this.handleOpenCoreManager
        });
    }

    componentWillUnmount () {
        window.removeEventListener('keydown', this.handleKeyDown);
        if (this._unsubscribeScope) {
            this._unsubscribeScope();
        }
    }

    handleKeyDown (event) {
        const isModifierMatch = (event.ctrlKey || event.metaKey) && event.shiftKey && event.altKey;
        if (isModifierMatch && event.code === 'KeyA') {
            event.preventDefault();
            event.stopPropagation();
            this.setState(prev => ({addonManagerOpen: !prev.addonManagerOpen}));
        } else if (isModifierMatch && event.code === 'KeyC') {
            event.preventDefault();
            event.stopPropagation();
            this.setState(prev => ({coreManagerOpen: !prev.coreManagerOpen}));
        }
    }

    handleCloseAddonManager () {
        this.setState({addonManagerOpen: false});
    }

    handleOpenCoreManager () {
        this.setState({coreManagerOpen: true});
    }

    handleCloseCoreManager () {
        this.setState({coreManagerOpen: false});
    }

    handleScopeChange (workspaceScope) {
        this.setState({workspaceScope});
    }

    handleSelectDeviceScope () {
        setWorkspaceScope('device', this.props.vm);
    }

    handleSelectStageScope () {
        if (this.props.stageSizeMode === STAGE_SIZE_MODES.hide) {
            this.props.onSetStageLarge();
        }
        setWorkspaceScope('stage', this.props.vm);
    }

    render () {
        const {
            deviceId,
            deviceName,
            hardwareRealtimeMode,
            isPlayerOnly,
            onSetStageLarge, // eslint-disable-line no-unused-vars
            stageSizeMode, // eslint-disable-line no-unused-vars
            ...guiProps
        } = this.props;

        const showUploadSwitcher = Boolean(deviceId && !hardwareRealtimeMode && !isPlayerOnly);
        const scope = this.state.workspaceScope;

        return (
            <div className={styles.guiHost}>
                <AppLayoutSlot
                    BuiltInAppLayout={BuiltInAppLayout}
                    deviceId={deviceId}
                    deviceName={deviceName}
                    guiProps={Object.assign({}, guiProps, {
                        isPlayerOnly,
                        stageSizeMode
                    })}
                    hardwareRealtimeMode={hardwareRealtimeMode}
                    isPlayerOnly={isPlayerOnly}
                    scope={scope}
                    showUploadSwitcher={showUploadSwitcher}
                    stageSizeMode={stageSizeMode}
                    vm={this.props.vm}
                    onSelectDevice={this.handleSelectDeviceScope}
                    onSelectStage={this.handleSelectStageScope}
                />
                <AddonManagerModal
                    visible={this.state.addonManagerOpen}
                    onClose={this.handleCloseAddonManager}
                    onOpenCoreManager={this.handleOpenCoreManager}
                />
                <ArduinoCoreModal
                    visible={this.state.coreManagerOpen}
                    onClose={this.handleCloseCoreManager}
                />
            </div>
        );
    }
}

UploadSpriteGUI.propTypes = {
    deviceId: PropTypes.string,
    deviceName: PropTypes.string,
    hardwareRealtimeMode: PropTypes.bool,
    isPlayerOnly: PropTypes.bool,
    onSetStageLarge: PropTypes.func.isRequired,
    stageSizeMode: PropTypes.string,
    vm: PropTypes.instanceOf(VM)
};

const mapStateToProps = state => ({
    deviceId: state.scratchGui.device.deviceId,
    deviceName: state.scratchGui.device.deviceName,
    hardwareRealtimeMode: state.scratchGui.programMode.isRealtimeMode,
    stageSizeMode: state.scratchGui.stageSize.stageSize
});

const mapDispatchToProps = dispatch => ({
    onSetStageLarge: () => dispatch(setStageSize(STAGE_SIZE_MODES.large))
});

export default connect(mapStateToProps, mapDispatchToProps)(UploadSpriteGUI);
