import {ipcRenderer} from 'electron';
import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';
import {connect} from 'react-redux';

import {projectTitleInitialState, setProjectTitle} from 'openblock-gui/src/reducers/project-title';
import {attachUnlockedCodeToProjectArchive} from './projectCodeArchive';
import {
    getActiveProjectFile,
    notifySaveSuccess,
    registerDirectSaveHandler,
    registerSaveAsHandler,
    setActiveProjectFile
} from './projectFileBridge';

/**
 * Desktop-aware replacement for `openblock-gui`'s `SB3Downloader`.
 * - Defaults Save dialog to `Documents/MKEBlock` when saving a new project.
 * - Overwrites directly (and renames on disk if project title was changed) when a `.ob` file is already open.
 */
class CustomSB3Downloader extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'downloadProject',
            'downloadProjectAsCopy'
        ]);
    }
    componentDidMount () {
        registerSaveAsHandler(this.downloadProjectAsCopy);
        registerDirectSaveHandler(this.downloadProject);
    }
    componentWillUnmount () {
        registerSaveAsHandler(null);
        registerDirectSaveHandler(null);
    }
    async saveWithOptions (forceSaveAs) {
        const contentBlob = await this.props.saveProjectSb3();
        const arrayBuffer = await contentBlob.arrayBuffer();
        const payloadBytes = await attachUnlockedCodeToProjectArchive(arrayBuffer, {
            isCodeEditorLocked: this.props.isCodeEditorLocked,
            codeEditorValue: this.props.codeEditorValue
        });
        const activeFile = getActiveProjectFile();

        const res = await ipcRenderer.invoke('project-file:save', {
            currentFilePath: activeFile.filePath || '',
            projectTitle: this.props.rawProjectTitle || projectTitleInitialState || 'MKEBlock Project',
            data: payloadBytes,
            forceSaveAs: Boolean(forceSaveAs)
        });

        if (res && res.ok) {
            setActiveProjectFile({
                filePath: res.filePath,
                title: res.title
            });
            if (res.title && res.title !== this.props.rawProjectTitle) {
                this.props.onSetProjectTitle(res.title);
            }
            if (res.savedDirect) {
                notifySaveSuccess({
                    fileName: res.fileName,
                    renamedFrom: res.renamedFrom || ''
                });
            }
            if (this.props.onSaveFinished) {
                this.props.onSaveFinished();
            }
        }
    }
    downloadProject () {
        return this.saveWithOptions(false);
    }
    downloadProjectAsCopy () {
        return this.saveWithOptions(true);
    }
    render () {
        const {children} = this.props;
        return children(
            this.props.className,
            this.downloadProject
        );
    }
}

CustomSB3Downloader.propTypes = {
    children: PropTypes.func,
    className: PropTypes.string,
    codeEditorValue: PropTypes.string,
    isCodeEditorLocked: PropTypes.bool,
    onSaveFinished: PropTypes.func,
    onSetProjectTitle: PropTypes.func.isRequired,
    rawProjectTitle: PropTypes.string,
    saveProjectSb3: PropTypes.func.isRequired
};

CustomSB3Downloader.defaultProps = {
    className: '',
    codeEditorValue: '',
    isCodeEditorLocked: true
};

const mapStateToProps = state => ({
    codeEditorValue: state.scratchGui && state.scratchGui.code ? state.scratchGui.code.codeEditorValue : '',
    isCodeEditorLocked: state.scratchGui && state.scratchGui.code ?
        state.scratchGui.code.isCodeEditorLocked !== false :
        true,
    saveProjectSb3: state.scratchGui.vm.saveProjectSb3.bind(state.scratchGui.vm),
    rawProjectTitle: state.scratchGui.projectTitle
});

const mapDispatchToProps = dispatch => ({
    onSetProjectTitle: title => dispatch(setProjectTitle(title))
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(CustomSB3Downloader);
