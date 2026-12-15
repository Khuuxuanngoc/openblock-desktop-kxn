import bindAll from 'lodash.bindall';
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';
import VM from 'openblock-vm';
import {connect} from 'react-redux';
import {FormattedMessage} from 'react-intl';

import OriginalGUIComponent from 'openblock-gui/src/components/gui/gui.jsx';
import {STAGE_SIZE_MODES} from 'openblock-gui/src/lib/layout-constants';
import {setStageSize} from 'openblock-gui/src/reducers/stage-size';

import {
    getWorkspaceScope,
    setWorkspaceScope,
    subscribeWorkspaceScope
} from '../../uploadSpriteRuntime';
import styles from './UploadSpriteGUI.css';

class UploadSpriteGUI extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleScopeChange',
            'handleSelectDeviceScope',
            'handleSelectStageScope'
        ]);
        this.state = {
            workspaceScope: getWorkspaceScope()
        };
    }

    componentDidMount () {
        this._unsubscribeScope = subscribeWorkspaceScope(this.handleScopeChange);
    }

    componentWillUnmount () {
        if (this._unsubscribeScope) {
            this._unsubscribeScope();
        }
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
                <OriginalGUIComponent
                    {...guiProps}
                    isPlayerOnly={isPlayerOnly}
                    stageSizeMode={stageSizeMode}
                />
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
                            onClick={this.handleSelectDeviceScope}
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
                            onClick={this.handleSelectStageScope}
                        >
                            <FormattedMessage
                                defaultMessage="Sprites"
                                description="Switch to Stage and Sprites workspace in Upload mode"
                                id="gui.uploadSprite.spritesTab"
                            />
                        </button>
                    </div>
                ) : null}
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
