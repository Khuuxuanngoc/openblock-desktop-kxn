import {ipcRenderer, clipboard} from 'electron';
import {dialog} from '@electron/remote';
import * as remote from '@electron/remote/renderer';
import bindAll from 'lodash.bindall';
import omit from 'lodash.omit';
import PropTypes from 'prop-types';
import React from 'react';
import {connect} from 'react-redux';
import GUIComponent from 'openblock-gui/src/components/gui/gui.jsx';
import {FormattedMessage} from 'react-intl';
import {productName} from '../../package.json';

import {
    LoadingStates,
    onFetchedProjectData,
    onLoadedProject,
    defaultProjectId,
    requestNewProject,
    requestProjectUpload,
    setProjectId
} from 'openblock-gui/src/reducers/project-state';
import {
    openLoadingProject,
    closeLoadingProject,
    openTipsLibrary,
    openUpdateModal
} from 'openblock-gui/src/reducers/modals';
import {
    activateDeck,
    nextStep as nextCardStep
} from 'openblock-gui/src/reducers/cards';
import {setUpdate} from 'openblock-gui/src/reducers/update';
import {setDeviceData} from 'openblock-gui/src/reducers/device-data';
import {setDeviceId, setDeviceName, setDeviceType} from 'openblock-gui/src/reducers/device';
import {setLocales} from 'openblock-gui/src/reducers/locales';
import {setProjectTitle} from 'openblock-gui/src/reducers/project-title';
import {
    setCodeEditorValue,
    toggleLock as toggleCodeEditorLock
} from 'openblock-gui/src/reducers/code';

import analytics, {initialAnalytics} from 'openblock-gui/src/lib/analytics';
import MessageBoxType from 'openblock-gui/src/lib/message-box.js';
import {makeDeviceLibrary} from 'openblock-gui/src//lib/libraries/devices/index.jsx';

import ElectronStorageHelper from '../common/ElectronStorageHelper';

import {
    applyPolicyToDeviceLibraryList,
    patchVmExtensionManager
} from './customBoardsRuntime';
import {patchVmCustomExtensions} from './customExtensionsRuntime';
import {patchVmUploadModeBroadcast} from './uploadModeBroadcast';
import {patchVmStateMachineExtension} from './stateMachineExtension';
import {
    getActiveDeviceDefaultBaud,
    patchVmUploadSpriteRuntime
} from './uploadSpriteRuntime';
import showPrivacyPolicy from './showPrivacyPolicy';
import {
    applyRestoredCodeState,
    extractUnlockedCodeFromProjectArchive
} from './projectCodeArchive';
import {getActiveProjectFile, setActiveProjectFile} from './projectFileBridge';
import {patchBlockContextCapture} from './blockContextCapture';
import {patchVmBuiltinBugfixes} from './vmBugfixes';
import {notifyProjectLifecycle} from './addonRuntime';
import {registerDeckOpener} from './onlineTutorialsRuntime';
import {initTranslationsBridge} from './customTranslationsBridge';
import menuLogo from '../icon/MKEBlockMenuLogo.svg';

/**
 * Higher-order component to add desktop logic to the GUI.
 * @param {Component} WrappedComponent - a GUI-like component to wrap.
 * @returns {Component} - a component similar to GUI with desktop-specific logic added.
 */
const ScratchDesktopGUIHOC = function (WrappedComponent) {
    class ScratchDesktopGUIComponent extends React.Component {
        constructor (props) {
            super(props);
            bindAll(this, [
                'handleDesktopProjectLoaded',
                'handleProjectTelemetryEvent',
                'handleSetTitleFromSave',
                'handleShowMessageBox',
                'handleStorageInit',
                'handleUpdateProjectTitle'
            ]);
            this._hasInitialProjectFile = false;
            patchVmBuiltinBugfixes(this.props.vm);
            patchBlockContextCapture();
            patchVmExtensionManager(this.props.vm);
            patchVmCustomExtensions(this.props.vm, () => this.props.locale);
            patchVmUploadModeBroadcast(this.props.vm, () => this.props.locale, getActiveDeviceDefaultBaud);
            patchVmStateMachineExtension(this.props.vm, () => this.props.locale);
            patchVmUploadSpriteRuntime(this.props.vm);
            this.props.onLoadingStarted();
            ipcRenderer.invoke('get-initial-project-data').then(async initialProjectData => {
                const hasInitialProject = initialProjectData && (initialProjectData.length > 0);
                this._hasInitialProjectFile = Boolean(hasInitialProject);
                this.props.onHasInitialProject(hasInitialProject, this.props.loadingState);
                if (!hasInitialProject) {
                    this.props.onLoadingCompleted();
                    ipcRenderer.send('loading-completed');
                    return;
                }
                // Update device list
                await this.props.vm.extensionManager.getDeviceList().then(data => {
                    this.props.onSetDeviceData(applyPolicyToDeviceLibraryList(makeDeviceLibrary(data)));
                })
                    .catch(() => {
                        this.props.onSetDeviceData(applyPolicyToDeviceLibraryList(makeDeviceLibrary()));
                    });
                const savedCodeMeta = await extractUnlockedCodeFromProjectArchive(initialProjectData)
                    .catch(() => null);
                this.props.vm.loadProject(initialProjectData).then(
                    () => {
                        this.props.onLoadingCompleted();
                        ipcRenderer.send('loading-completed');
                        this.props.onLoadedProject(this.props.loadingState, true);
                        applyRestoredCodeState({
                            getIsCodeEditorLocked: () => this.props.isCodeEditorLocked,
                            setCodeEditorValue: this.props.onSetCodeEditorValue,
                            toggleCodeEditorLock: this.props.onToggleCodeEditorLock
                        }, savedCodeMeta);
                        ipcRenderer.invoke('project-file:get-initial-meta').then(meta => {
                            if (meta && meta.filePath) {
                                setActiveProjectFile(meta);
                                if (meta.title) {
                                    this.handleUpdateProjectTitle(meta.title);
                                }
                            }
                        })
                            .catch(() => {});
                    },
                    e => {
                        this.props.onLoadingCompleted();
                        ipcRenderer.send('loading-completed');
                        this.props.onLoadedProject(this.props.loadingState, false);
                        dialog.showMessageBox(remote.getCurrentWindow(), {
                            type: 'error',
                            title: 'Failed to load project',
                            message: 'Invalid or corrupt project file.',
                            detail: e.message
                        });

                        // this effectively sets the default project ID
                        // TODO: maybe setting the default project ID should be implicit in `requestNewProject`
                        this.props.onHasInitialProject(false, this.props.loadingState);

                        // restart as if we didn't have an initial project to load
                        this.props.onRequestNewProject();
                    }
                );
            });
            ipcRenderer.send('set-locale', this.props.locale);
        }
        componentDidMount () {
            // replace navigator.clipboard.readText to Electron's clipboard.readText
            navigator.clipboard.readText = () => Promise.resolve(clipboard.readText());

            ipcRenderer.on('setTitleFromSave', this.handleSetTitleFromSave);
            ipcRenderer.on('setUpdate', (event, args) => {
                this.props.onSetUpdate(args);
            });
            ipcRenderer.on('setUserId', (event, args) => {
                initialAnalytics(args);
                // Register "base" page view
                analytics.send({hitType: 'pageview', page: '/community/electron'});
            });
            ipcRenderer.on('setPlatform', (event, args) => {
                this.platform = args;
            });
            try {
                window.localStorage.setItem('mkeblock.locale', this.props.locale);
            } catch (err) {
                // Ignore storage quota issues.
            }
            registerDeckOpener(this.props.onOpenTutorialDeck);
            initTranslationsBridge({
                messagesByLocale: this.props.messagesByLocale,
                setLocales: this.props.onSetLocales,
                getLocale: () => this.props.locale
            });
        }
        componentDidUpdate (prevProps) {
            if (prevProps.locale !== this.props.locale && this.props.locale) {
                ipcRenderer.send('set-locale', this.props.locale);
                try {
                    window.localStorage.setItem('mkeblock.locale', this.props.locale);
                } catch (err) {
                    // Ignore storage quota issues.
                }
            }
        }
        componentWillUnmount () {
            ipcRenderer.removeListener('setTitleFromSave', this.handleSetTitleFromSave);
        }
        handleDesktopProjectLoaded () {
            const activeFile = getActiveProjectFile();
            notifyProjectLifecycle({
                vm: this.props.vm,
                hasInitialProject: this._hasInitialProjectFile || Boolean(activeFile && activeFile.filePath),
                isInitialEmpty: !this._hasInitialProjectFile && !(activeFile && activeFile.filePath),
                filePath: (activeFile && activeFile.filePath) || '',
                selectDevice: this.props.onSelectDefaultDevice,
                setProjectTitle: nextTitle => {
                    this.props.onSetReduxProjectTitle(nextTitle);
                    this.handleUpdateProjectTitle(nextTitle);
                }
            });
        }
        handleClickAbout () {
            ipcRenderer.send('open-about-window');
        }
        handleClickLicense () {
            ipcRenderer.send('open-license-window');
        }
        handleClickCheckUpdate () {
            ipcRenderer.send('reqeustCheckUpdate');
        }
        handleClickUpdate () {
            ipcRenderer.send('reqeustUpdate');
        }
        handleAbortUpdate () {
            ipcRenderer.send('abortUpdate');
        }
        handleClickClearCache () {
            ipcRenderer.send('clearCache');
        }
        handleClickInstallDriver () {
            ipcRenderer.send('installDriver');
        }
        handleProjectTelemetryEvent (event, metadata) {
            ipcRenderer.send(event, metadata);
        }
        handleSetTitleFromSave (event, args) {
            this.handleUpdateProjectTitle(args.title);
        }
        handleStorageInit (storageInstance) {
            storageInstance.addHelper(new ElectronStorageHelper(storageInstance));
        }
        handleUpdateProjectTitle (newTitle) {
            this.setState({projectTitle: newTitle});
        }
        handleShowMessageBox (type, message) {
            /**
             * To avoid the electron bug: the input-box lose focus after call alert or confirm on windows platform.
             * https://github.com/electron/electron/issues/19977
            */
            if (this.platform === 'win32') {
                let options;
                if (type === MessageBoxType.confirm) {
                    options = {
                        type: 'warning',
                        title: productName,
                        buttons: ['Ok', 'Cancel'],
                        message: message
                    };
                } else if (type === MessageBoxType.alert) {
                    options = {
                        type: 'error',
                        title: productName,
                        message: message
                    };
                }
                const result = dialog.showMessageBoxSync(remote.getCurrentWindow(), options);
                if (result === 0) {
                    return true;
                }
                return false;
            }
            if (type === 'confirm') {
                return confirm(message); // eslint-disable-line no-alert
            }
            return alert(message); // eslint-disable-line no-alert
        }
        render () {
            const childProps = omit(this.props, Object.keys(ScratchDesktopGUIComponent.propTypes));

            return (<WrappedComponent
                canEditTitle
                canModifyCloudData={false}
                canSave={false}
                isScratchDesktop
                logo={menuLogo}
                onClickAbout={[
                    {
                        id: 'about',
                        title: (<FormattedMessage
                            defaultMessage="About"
                            description="Menu bar item for about"
                            id="gui.desktopMenuBar.about"
                        />),
                        onClick: () => this.handleClickAbout()
                    },
                    {
                        id: 'license',
                        title: (<FormattedMessage
                            defaultMessage="License"
                            description="Menu bar item for license"
                            id="gui.desktopMenuBar.license"
                        />),
                        onClick: () => this.handleClickLicense()
                    },
                    {
                        id: 'privacyPolicy',
                        title: (<FormattedMessage
                            defaultMessage="Privacy policy"
                            description="Menu bar item for privacy policy"
                            id="gui.menuBar.privacyPolicy"
                        />),
                        onClick: () => showPrivacyPolicy()
                    }
                ]}
                onClickLogo={this.handleClickLogo}
                onClickCheckUpdate={this.handleClickCheckUpdate}
                onClickUpdate={this.handleClickUpdate}
                onAbortUpdate={this.handleAbortUpdate}
                onClickInstallDriver={this.handleClickInstallDriver}
                onClickClearCache={this.handleClickClearCache}
                onProjectLoaded={this.handleDesktopProjectLoaded}
                onProjectTelemetryEvent={this.handleProjectTelemetryEvent}
                onShowMessageBox={this.handleShowMessageBox}
                onShowPrivacyPolicy={showPrivacyPolicy}
                onStorageInit={this.handleStorageInit}
                onUpdateProjectTitle={this.handleUpdateProjectTitle}

                // allow passed-in props to override any of the above
                {...childProps}
            />);
        }
    }

    ScratchDesktopGUIComponent.propTypes = {
        isCodeEditorLocked: PropTypes.bool,
        loadingState: PropTypes.oneOf(LoadingStates),
        locale: PropTypes.string.isRequired,
        messagesByLocale: PropTypes.shape({}),
        onFetchedInitialProjectData: PropTypes.func,
        onHasInitialProject: PropTypes.func,
        onLoadedProject: PropTypes.func,
        onLoadingCompleted: PropTypes.func,
        onLoadingStarted: PropTypes.func,
        onOpenTutorialDeck: PropTypes.func,
        onRequestNewProject: PropTypes.func,
        onSelectDefaultDevice: PropTypes.func,
        onSetCodeEditorValue: PropTypes.func,
        onSetDeviceData: PropTypes.func.isRequired,
        onSetLocales: PropTypes.func,
        onSetReduxProjectTitle: PropTypes.func,
        onSetUpdate: PropTypes.func,
        onToggleCodeEditorLock: PropTypes.func,
        // using PropTypes.instanceOf(VM) here will cause prop type warnings due to VM mismatch
        vm: GUIComponent.WrappedComponent.propTypes.vm
    };
    const mapStateToProps = state => {
        const loadingState = state.scratchGui.projectState.loadingState;
        return {
            isCodeEditorLocked: state.scratchGui && state.scratchGui.code ?
                state.scratchGui.code.isCodeEditorLocked !== false :
                true,
            loadingState: loadingState,
            locale: state.locales.locale,
            messagesByLocale: state.locales.messagesByLocale,
            vm: state.scratchGui.vm
        };
    };
    const mapDispatchToProps = dispatch => ({
        onLoadingStarted: () => dispatch(openLoadingProject()),
        onLoadingCompleted: () => dispatch(closeLoadingProject()),
        onOpenTutorialDeck: (deckId, stepIndex = 0) => {
            if (!deckId) {
                dispatch(openTipsLibrary());
                return;
            }
            dispatch(activateDeck(deckId));
            const targetStep = Math.max(0, Number(stepIndex) || 0);
            for (let i = 0; i < targetStep; i++) {
                dispatch(nextCardStep());
            }
        },
        onHasInitialProject: (hasInitialProject, loadingState) => {
            if (hasInitialProject) {
                // emulate sb-file-uploader
                return dispatch(requestProjectUpload(loadingState));
            }

            // `createProject()` might seem more appropriate but it's not a valid state transition here
            // setting the default project ID is a valid transition from NOT_LOADED and acts like "create new"
            return dispatch(setProjectId(defaultProjectId));
        },
        onFetchedInitialProjectData: (projectData, loadingState) =>
            dispatch(onFetchedProjectData(projectData, loadingState)),
        onLoadedProject: (loadingState, loadSuccess) => {
            const canSaveToServer = false;
            return dispatch(onLoadedProject(loadingState, canSaveToServer, loadSuccess));
        },
        onRequestNewProject: () => dispatch(requestNewProject(false)),
        onSelectDefaultDevice: device => {
            if (!device || !device.deviceId) {
                return;
            }
            dispatch(setDeviceId(device.deviceId));
            dispatch(setDeviceName(device.name || device.deviceId));
            dispatch(setDeviceType(device.type || 'arduino'));
        },
        onSetDeviceData: data => dispatch(setDeviceData(data)),
        onSetCodeEditorValue: val => dispatch(setCodeEditorValue(val)),
        onSetLocales: localesMessages => dispatch(setLocales(localesMessages)),
        onSetReduxProjectTitle: title => dispatch(setProjectTitle(title)),
        onSetUpdate: arg => {
            dispatch(setUpdate(arg));
            dispatch(openUpdateModal());
        },
        onToggleCodeEditorLock: () => dispatch(toggleCodeEditorLock())
    });

    return connect(mapStateToProps, mapDispatchToProps)(ScratchDesktopGUIComponent);
};

export default ScratchDesktopGUIHOC;
