import {ipcRenderer} from 'electron';
import bindAll from 'lodash.bindall';
import React from 'react';
import PropTypes from 'prop-types';
import {defineMessages, intlShape, injectIntl} from 'react-intl';
import {connect} from 'react-redux';
import log from 'openblock-gui/src/lib/log';
import sharedMessages from 'openblock-gui/src/lib/shared-messages';
import MessageBoxType from 'openblock-gui/src/lib/message-box.js';

import {
    LoadingStates,
    getIsLoadingUpload,
    getIsShowingWithoutId,
    onLoadedProject,
    requestProjectUpload
} from 'openblock-gui/src/reducers/project-state';
import {setProjectTitle} from 'openblock-gui/src/reducers/project-title';
import {
    openLoadingProject,
    closeLoadingProject
} from 'openblock-gui/src/reducers/modals';
import {closeFileMenu} from 'openblock-gui/src/reducers/menus';
import {setActiveProjectFile} from './projectFileBridge';

const messages = defineMessages({
    loadError: {
        id: 'gui.projectLoader.loadError',
        defaultMessage: 'The project file that was selected failed to load.',
        description: 'An error that displays when a local project file fails to load.'
    }
});

/**
 * Desktop-aware replacement for `openblock-gui`'s `SBFileUploaderHOC`.
 * Opens native Electron dialog defaulting to `Documents/MKEBlock` and records the loaded
 * file path so subsequent saves can overwrite or rename directly.
 * @param {React.Component} WrappedComponent - GUI component to wrap.
 * @returns {React.Component} wrapped component.
 */
const CustomSBFileUploaderHOC = function (WrappedComponent) {
    class SBFileUploaderComponent extends React.Component {
        constructor (props) {
            super(props);
            bindAll(this, [
                'handleFinishedLoadingUpload',
                'handleStartSelectingFileUpload'
            ]);
            this._pendingLoadedFile = null;
        }
        componentDidUpdate (prevProps) {
            if (this.props.isLoadingUpload && !prevProps.isLoadingUpload) {
                this.handleFinishedLoadingUpload();
            }
        }
        componentWillUnmount () {
            this._pendingLoadedFile = null;
        }
        async handleStartSelectingFileUpload () {
            const {
                intl,
                isShowingWithoutId,
                loadingState,
                projectChanged,
                userOwnsProject
            } = this.props;

            let uploadAllowed = true;
            if (userOwnsProject || (projectChanged && isShowingWithoutId)) {
                uploadAllowed = this.props.onShowMessageBox(
                    MessageBoxType.confirm,
                    intl.formatMessage(sharedMessages.replaceProjectWarning)
                );
            }
            if (!uploadAllowed) {
                this.props.closeFileMenu();
                return;
            }

            try {
                const picked = await ipcRenderer.invoke('project-file:pick-open');
                if (!picked || picked.canceled || !picked.ok || !picked.data) {
                    this.props.closeFileMenu();
                    return;
                }
                this._pendingLoadedFile = picked;
                this.props.requestProjectUpload(loadingState);
                this.props.closeFileMenu();
            } catch (err) {
                this.props.closeFileMenu();
                this.props.onShowMessageBox(
                    MessageBoxType.alert,
                    `${intl.formatMessage(messages.loadError)}\n${err.message}`
                );
            }
        }
        handleFinishedLoadingUpload () {
            const picked = this._pendingLoadedFile;
            this._pendingLoadedFile = null;

            if (!picked || !picked.data) {
                this.props.cancelFileUpload(this.props.loadingState);
                return;
            }

            this.props.onLoadingStarted();
            let loadingSuccess = false;
            const rawData = picked.data instanceof Uint8Array ? picked.data : new Uint8Array(picked.data);
            const arrayBuffer = rawData.buffer.slice(rawData.byteOffset, rawData.byteOffset + rawData.byteLength);

            this.props.vm.loadProject(arrayBuffer)
                .then(() => {
                    const cleanTitle = String(picked.title || '').substring(0, 100);
                    if (cleanTitle) {
                        this.props.onSetProjectTitle(cleanTitle);
                    }
                    setActiveProjectFile({
                        filePath: picked.filePath,
                        title: cleanTitle
                    });
                    loadingSuccess = true;
                })
                .catch(error => {
                    log.warn(error);
                    this.props.onShowMessageBox(
                        MessageBoxType.alert,
                        `${this.props.intl.formatMessage(messages.loadError)}\n${error}`
                    );
                })
                .then(() => {
                    this.props.onLoadingFinished(this.props.loadingState, loadingSuccess);
                    if (loadingSuccess && typeof window !== 'undefined') {
                        setTimeout(() => {
                            window.dispatchEvent(new Event('resize'));
                        }, 150);
                    }
                });
        }
        render () {
            const {
                /* eslint-disable no-unused-vars */
                cancelFileUpload,
                closeFileMenu: closeFileMenuProp,
                isLoadingUpload,
                isShowingWithoutId,
                loadingState,
                onLoadingFinished,
                onLoadingStarted,
                onSetProjectTitle,
                projectChanged,
                requestProjectUpload: requestProjectUploadProp,
                userOwnsProject,
                /* eslint-enable no-unused-vars */
                ...componentProps
            } = this.props;
            return (
                <WrappedComponent
                    onStartSelectingFileUpload={this.handleStartSelectingFileUpload}
                    {...componentProps}
                />
            );
        }
    }

    SBFileUploaderComponent.propTypes = {
        canSave: PropTypes.bool,
        cancelFileUpload: PropTypes.func,
        closeFileMenu: PropTypes.func,
        intl: intlShape.isRequired,
        isLoadingUpload: PropTypes.bool,
        isShowingWithoutId: PropTypes.bool,
        loadingState: PropTypes.oneOf(LoadingStates),
        onLoadingFinished: PropTypes.func,
        onLoadingStarted: PropTypes.func,
        onSetProjectTitle: PropTypes.func,
        onShowMessageBox: PropTypes.func.isRequired,
        projectChanged: PropTypes.bool,
        requestProjectUpload: PropTypes.func,
        userOwnsProject: PropTypes.bool,
        vm: PropTypes.shape({
            loadProject: PropTypes.func
        })
    };

    const mapStateToProps = (state, ownProps) => {
        const loadingState = state.scratchGui.projectState.loadingState;
        const user = state.session && state.session.session && state.session.session.user;
        return {
            isLoadingUpload: getIsLoadingUpload(loadingState),
            isShowingWithoutId: getIsShowingWithoutId(loadingState),
            loadingState: loadingState,
            projectChanged: state.scratchGui.projectChanged,
            userOwnsProject: ownProps.authorUsername && user &&
                (ownProps.authorUsername === user.username),
            vm: state.scratchGui.vm
        };
    };

    const mapDispatchToProps = (dispatch, ownProps) => ({
        cancelFileUpload: loadingState => dispatch(onLoadedProject(loadingState, false, false)),
        closeFileMenu: () => dispatch(closeFileMenu()),
        onLoadingFinished: (loadingState, success) => {
            dispatch(onLoadedProject(loadingState, ownProps.canSave, success));
            dispatch(closeLoadingProject());
            dispatch(closeFileMenu());
        },
        onLoadingStarted: () => dispatch(openLoadingProject()),
        onSetProjectTitle: title => dispatch(setProjectTitle(title)),
        requestProjectUpload: loadingState => dispatch(requestProjectUpload(loadingState))
    });

    const mergeProps = (stateProps, dispatchProps, ownProps) => Object.assign(
        {}, stateProps, dispatchProps, ownProps
    );

    return injectIntl(connect(
        mapStateToProps,
        mapDispatchToProps,
        mergeProps
    )(SBFileUploaderComponent));
};

export default CustomSBFileUploaderHOC;
