import {ipcRenderer} from 'electron';
import bindAll from 'lodash.bindall';
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';
import VM from 'openblock-vm';

import {append4ByteHexSuffix, createTimestamp4ByteHex} from '../../../common/hexId';
import {sanitizeTutorialId} from '../../../common/tutorialPackage';
import {createAddonSlotComponent} from '../../addonRuntime';
import {captureWorkspaceVisual} from '../../blockExportUtils';
import {arrayBufferToBase64, pickLocalizedField} from '../../onlineTutorialsRuntime';
import BlockCapturePickerModal from './BlockCapturePickerModal.jsx';
import GifMakerModal from './GifMakerModal.jsx';
import styles from './TutorialBuilderModal.css';

const DEVICE_OPTIONS = [
    {value: '', label: 'Any / Sprite Only'},
    {value: 'arduinoUno', label: 'Arduino Uno'},
    {value: 'arduinoNano', label: 'Arduino Nano'},
    {value: 'arduinoMega2560', label: 'Arduino Mega 2560'},
    {value: 'arduinoEsp32', label: 'ESP32 (Arduino C++)'},
    {value: 'arduinoEsp32S3', label: 'ESP32-S3 (Arduino C++)'},
    {value: 'microPythonEsp32S3', label: 'ESP32-S3 (MicroPython)'},
    {value: 'microPythonEsp32', label: 'ESP32 (MicroPython)'},
    {value: 'microPythonRp2040', label: 'Raspberry Pi Pico / RP2040'},
    {value: 'microbitV2', label: 'micro:bit V2'},
    {value: 'microbit', label: 'micro:bit'}
];

const createEmptyStep = index => ({
    title: {
        vi: `Bước ${index + 1}`,
        en: `Step ${index + 1}`
    },
    description: {
        vi: '',
        en: ''
    },
    code: '',
    codeLanguage: 'cpp',
    imageDataUri: '',
    localizedImages: null,
    gifProject: null,
    localizedGifProjects: null,
    sampleProject: null,
    deckIds: []
});

const createBlankDraft = (defaultDeviceId = '') => ({
    id: append4ByteHexSuffix('my-first-tutorial', '-'),
    name: {
        vi: 'Bài hướng dẫn mới',
        en: 'New Tutorial'
    },
    description: {
        vi: 'Hướng dẫn từng bước thực hành cùng MKEBlock.',
        en: 'Step-by-step hands-on guide with MKEBlock.'
    },
    author: 'User',
    version: '1.0.0',
    deviceId: defaultDeviceId || '',
    tagsText: 'mke, tutorial',
    requiredExtensionsText: '',
    imageDataUri: '',
    localizedImages: null,
    gifProject: null,
    localizedGifProjects: null,
    sampleProject: null,
    steps: [createEmptyStep(0)]
});

const hasLocalizedImageMap = item => Boolean(
    item && item.localizedImages && Object.keys(item.localizedImages).length > 0
);

const deriveInitialImageLang = (item, fallbackLang = 'vi') => (
    hasLocalizedImageMap(item) ? (fallbackLang === 'en' ? 'en' : 'vi') : 'all'
);

const resolveItemImageState = (item, langMode = 'all') => {
    const safe = item || {};
    const locImgs = safe.localizedImages || null;
    const locGifs = safe.localizedGifProjects || null;
    if (langMode === 'vi' || langMode === 'en') {
        const dataUri = (locImgs && locImgs[langMode]) || '';
        const gifProject = (locGifs && locGifs[langMode]) || null;
        return {
            isLocalized: true,
            activeLang: langMode,
            dataUri,
            gifProject,
            viUri: (locImgs && locImgs.vi) || '',
            enUri: (locImgs && locImgs.en) || ''
        };
    }
    return {
        isLocalized: false,
        activeLang: 'all',
        dataUri: safe.imageDataUri || '',
        gifProject: safe.gifProject || null,
        viUri: '',
        enUri: ''
    };
};

const resolvePreviewImageForLang = (item, lang = 'en') => {
    if (!item) {
        return '';
    }
    if (item.localizedImages && typeof item.localizedImages === 'object') {
        const normalized = String(lang || 'en').toLowerCase();
        const shortCode = normalized.split(/[-_]/)[0];
        if (item.localizedImages[normalized]) {
            return item.localizedImages[normalized];
        }
        if (item.localizedImages[shortCode]) {
            return item.localizedImages[shortCode];
        }
        if (normalized.startsWith('vi') && item.localizedImages.vi) {
            return item.localizedImages.vi;
        }
        if (item.localizedImages.en) {
            return item.localizedImages.en;
        }
        const first = Object.values(item.localizedImages).find(Boolean);
        if (first) {
            return first;
        }
    }
    return item.imageDataUri || '';
};

const buildStepImageBadge = step => {
    if (!step) {
        return '';
    }
    const isBilingual = Boolean(
        step.localizedImages &&
        step.localizedImages.vi &&
        step.localizedImages.en
    );
    const anyUri = step.imageDataUri ||
        (step.localizedImages && (step.localizedImages.vi || step.localizedImages.en)) ||
        '';
    if (!anyUri) {
        return '';
    }
    const isGif = Boolean(
        step.gifProject ||
        (step.localizedGifProjects && (step.localizedGifProjects.vi || step.localizedGifProjects.en)) ||
        anyUri.startsWith('data:image/gif')
    );
    const base = isGif ? 'GIF' : 'IMG';
    return isBilingual ? `${base} VI/EN` : base;
};

/**
 * Resolve the currently visible Blockly block canvas (Board or Sprite mode) for PNG screenshot capture.
 * @returns {?SVGElement} active `.blocklyBlockCanvas` element or null.
 */
const findActiveWorkspaceCanvas = () => {
    try {
        const host = typeof window === 'undefined' ? null : window.MKEBlockAddonHost;
        const ScratchBlocks = host && typeof host.getScratchBlocks === 'function' ? host.getScratchBlocks() : null;
        const mainWs = ScratchBlocks && typeof ScratchBlocks.getMainWorkspace === 'function' ?
            ScratchBlocks.getMainWorkspace() :
            null;
        const wsCanvas = mainWs && typeof mainWs.getCanvas === 'function' ? mainWs.getCanvas() : null;
        if (wsCanvas && typeof wsCanvas.getBBox === 'function') {
            const box = wsCanvas.getBBox();
            if (box && box.width > 0 && box.height > 0) {
                return wsCanvas;
            }
        }
    } catch (err) {
        // Fallback to DOM query below.
    }
    if (typeof document !== 'undefined') {
        const canvases = Array.from(document.querySelectorAll('svg.blocklySvg g.blocklyBlockCanvas'));
        for (let i = 0; i < canvases.length; i++) {
            try {
                const box = canvases[i].getBBox();
                if (box && box.width > 0 && box.height > 0) {
                    return canvases[i];
                }
            } catch (err) {
                // Skip non-rendered canvas.
            }
        }
    }
    return null;
};

class TutorialBuilderModal extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleNewTutorial',
            'handleToggleInfo',
            'handleToggleDrawer',
            'handleImportArchive',
            'handleExportMket',
            'handleSaveAndApply',
            'handleMetadataChange',
            'handleGenerateNewId',
            'handleLocalizedMetaChange',
            'handlePickCoverImage',
            'handleCaptureCoverBlocks',
            'handleOpenCoverBlockPicker',
            'handleOpenCoverGifMaker',
            'handleClearCoverImage',
            'handleUseOpenProjectDefault',
            'handleBrowseProjectDefault',
            'handleClearDefaultProject',
            'handleDetectRequiredExtensions',
            'handleSelectStep',
            'handleAddStep',
            'handleMoveStepUp',
            'handleMoveStepDown',
            'handleDuplicateStep',
            'handleDeleteStep',
            'handleStepLocalizedChange',
            'handleStepFieldChange',
            'handleStepDeckIdsTextChange',
            'handleToggleStepDeckId',
            'handlePickStepImage',
            'handleCaptureStepBlocks',
            'handleOpenStepBlockPicker',
            'handleOpenStepGifMaker',
            'handleClearStepImage',
            'handleBlockPickerApply',
            'handleBlockPickerClose',
            'handleGifMakerApply',
            'handleGifMakerClose',
            'handleOpenCoverReuseGif',
            'handleOpenStepReuseGif',
            'handleSwitchImageMode',
            'handleCloseReuseGif',
            'handleApplyReusedGif',
            'handleEditReusedGif',
            'handleUseOpenProjectStep',
            'handleBrowseProjectStep',
            'handleClearStepProject',
            'handlePreviewPrev',
            'handlePreviewNext',
            'handlePreviewLangVi',
            'handlePreviewLangEn',
            'handleEditSavedTutorial',
            'handleExportSavedTutorial',
            'handleDeleteSavedTutorial'
        ]);
        const initLang = /^vi/i.test(props.locale || '') ? 'vi' : 'en';
        this.state = {
            draft: createBlankDraft(props.defaultDeviceId),
            loadedTutorialId: props.editingTutorialId || '',
            idManuallyEdited: false,
            selectedStepIndex: 0,
            showInfo: true,
            showSavedDrawer: false,
            blockPickerTarget: '',
            blockPickerLang: 'all',
            gifMakerTarget: '',
            gifMakerLang: 'all',
            reuseGifTarget: '',
            reuseGifLang: 'all',
            reuseLibraryGifs: [],
            reuseDraftOverride: null,
            coverImageLang: 'all',
            stepImageLang: 'all',
            previewLang: initLang,
            busy: false,
            statusMessage: '',
            statusType: 'info'
        };
    }

    componentDidMount () {
        if (this.props.visible && this.props.initialDraft) {
            this.applyExternalDraft(this.props.initialDraft);
        } else if (this.props.visible && this.props.editingTutorialId) {
            this.loadTutorialIntoEditor(this.props.editingTutorialId);
        }
    }

    componentDidUpdate (prevProps) {
        if (this.props.visible && !prevProps.visible) {
            if (this.props.initialDraft) {
                this.applyExternalDraft(this.props.initialDraft);
            } else if (this.props.editingTutorialId) {
                this.loadTutorialIntoEditor(this.props.editingTutorialId);
            } else if (this.state.loadedTutorialId) {
                this.handleNewTutorial();
            }
        } else if (
            this.props.visible &&
            this.props.initialDraft &&
            this.props.initialDraft !== prevProps.initialDraft
        ) {
            this.applyExternalDraft(this.props.initialDraft);
        } else if (
            this.props.visible &&
            !this.props.initialDraft &&
            this.props.editingTutorialId &&
            this.props.editingTutorialId !== prevProps.editingTutorialId
        ) {
            this.loadTutorialIntoEditor(this.props.editingTutorialId);
        }
    }

    applyExternalDraft (t) {
        if (!t || typeof t !== 'object') {
            return;
        }
        const steps = Array.isArray(t.steps) && t.steps.length > 0 ?
            t.steps.map((s, idx) => Object.assign(createEmptyStep(idx), s)) :
            [createEmptyStep(0)];
        const fallbackLang = /^vi/i.test(this.props.locale || '') ? 'vi' : 'en';
        const nextCover = {
            imageDataUri: t.imageDataUri || t.img || '',
            localizedImages: t.localizedImages || null,
            gifProject: t.gifProject || null,
            localizedGifProjects: t.localizedGifProjects || null
        };
        this.setState({
            draft: Object.assign({
                id: t.id || 'custom-tutorial',
                name: t.name || {vi: '', en: ''},
                description: t.description || {vi: '', en: ''},
                author: t.author || 'User',
                version: t.version || '1.0.0',
                deviceId: t.deviceId || '',
                tagsText: Array.isArray(t.tags) ? t.tags.join(', ') : (t.tagsText || ''),
                requiredExtensionsText: Array.isArray(t.requiredExtensions) ?
                    t.requiredExtensions.join(', ') :
                    (t.requiredExtensionsText || ''),
                sampleProject: t.sampleProject || null,
                steps
            }, nextCover),
            coverImageLang: deriveInitialImageLang(nextCover, fallbackLang),
            stepImageLang: deriveInitialImageLang(steps[0], fallbackLang),
            idManuallyEdited: true,
            loadedTutorialId: t.id || '',
            selectedStepIndex: 0,
            showInfo: false,
            showSavedDrawer: false,
            busy: false,
            statusMessage: 'Loaded starter tutorial draft from Extension Builder. Customize and click Save!',
            statusType: 'info'
        });
    }

    setStatus (message, type = 'info') {
        this.setState({
            statusMessage: message,
            statusType: type
        });
    }

    buildPayloadFromDraft (draft) {
        const d = draft || this.state.draft;
        return {
            id: sanitizeTutorialId(d.id || d.name.en || d.name.vi),
            name: d.name,
            description: d.description,
            author: d.author,
            version: d.version,
            deviceId: d.deviceId,
            tags: String(d.tagsText || '')
                .split(',')
                .map(t => t.trim())
                .filter(Boolean),
            requiredExtensions: String(d.requiredExtensionsText || '')
                .split(/[\s,]+/)
                .map(e => e.trim())
                .filter(Boolean),
            imageDataUri: d.imageDataUri || '',
            localizedImages: d.localizedImages || null,
            gifProject: d.gifProject || null,
            localizedGifProjects: d.localizedGifProjects || null,
            sampleProject: d.sampleProject || null,
            steps: (d.steps || []).map(step => ({
                title: step.title,
                description: step.description,
                code: step.code || '',
                codeLanguage: step.codeLanguage || 'cpp',
                blockOpcode: step.blockOpcode || '',
                imageDataUri: step.imageDataUri || '',
                localizedImages: step.localizedImages || null,
                gifProject: step.gifProject || null,
                localizedGifProjects: step.localizedGifProjects || null,
                sampleProject: step.sampleProject || null,
                deckIds: Array.isArray(step.deckIds) ? step.deckIds : []
            }))
        };
    }

    async loadTutorialIntoEditor (tutorialId) {
        this.setState({busy: true});
        try {
            const res = await ipcRenderer.invoke('custom-tutorials:get-sources', tutorialId);
            if (!res || !res.ok || !res.tutorial) {
                this.setStatus((res && res.error) || 'Failed to load tutorial.', 'error');
                this.setState({busy: false});
                return;
            }
            const t = res.tutorial;
            const steps = Array.isArray(t.steps) && t.steps.length > 0 ? t.steps : [createEmptyStep(0)];
            const fallbackLang = /^vi/i.test(this.props.locale || '') ? 'vi' : 'en';
            const nextCover = {
                imageDataUri: t.imageDataUri || '',
                localizedImages: t.localizedImages || null,
                gifProject: t.gifProject || null,
                localizedGifProjects: t.localizedGifProjects || null
            };
            this.setState({
                draft: Object.assign({
                    id: t.id || 'custom-tutorial',
                    name: t.name || {vi: '', en: ''},
                    description: t.description || {vi: '', en: ''},
                    author: t.author || 'User',
                    version: t.version || '1.0.0',
                    deviceId: t.deviceId || '',
                    tagsText: Array.isArray(t.tags) ? t.tags.join(', ') : '',
                    requiredExtensionsText: Array.isArray(t.requiredExtensions) ?
                        t.requiredExtensions.join(', ') :
                        '',
                    sampleProject: t.sampleProject || null,
                    steps
                }, nextCover),
                coverImageLang: deriveInitialImageLang(nextCover, fallbackLang),
                stepImageLang: deriveInitialImageLang(steps[0], fallbackLang),
                idManuallyEdited: true,
                loadedTutorialId: t.id || tutorialId,
                selectedStepIndex: 0,
                showInfo: false,
                showSavedDrawer: false,
                busy: false
            });
            this.setStatus(`Loaded "${pickLocalizedField(t.name, this.props.locale) || t.id}" for editing.`, 'info');
        } catch (err) {
            this.setStatus(err.message || 'Unable to load tutorial sources.', 'error');
            this.setState({busy: false});
        }
    }

    async captureOpenWorkspaceProject () {
        const vm = this.props.vm;
        if (!vm || typeof vm.saveProjectSb3 !== 'function') {
            this.setStatus('Workspace VM is not ready to export the current project.', 'error');
            return null;
        }
        try {
            const blob = await vm.saveProjectSb3();
            const arrayBuffer = await blob.arrayBuffer();
            const base64 = arrayBufferToBase64(arrayBuffer);
            const rawTitle = (this.props.projectTitle || this.state.draft.id || 'project').trim();
            const safeStem = sanitizeTutorialId(rawTitle) || 'project';
            return {
                fileName: `${safeStem}.mkeb`,
                base64
            };
        } catch (err) {
            this.setStatus(err.message || 'Failed to read current open project from workspace.', 'error');
            return null;
        }
    }

    async captureBlocksPngDataUri () {
        const canvas = findActiveWorkspaceCanvas();
        if (!canvas) {
            this.setStatus('No visible blocks found in the active workspace to capture.', 'error');
            return '';
        }
        try {
            const captured = await captureWorkspaceVisual(canvas, {});
            return (captured && captured.pngDataUri) || '';
        } catch (err) {
            this.setStatus(err.message || 'Failed to capture blocks from workspace.', 'error');
            return '';
        }
    }

    handleNewTutorial () {
        this.setState({
            draft: createBlankDraft(this.props.defaultDeviceId),
            loadedTutorialId: '',
            idManuallyEdited: false,
            coverImageLang: 'all',
            stepImageLang: 'all',
            selectedStepIndex: 0,
            showInfo: true,
            showSavedDrawer: false
        });
        this.setStatus('Started a new blank tutorial draft.', 'info');
    }

    handleToggleInfo () {
        this.setState(prev => ({showInfo: !prev.showInfo}));
    }

    handleToggleDrawer () {
        this.setState(prev => ({showSavedDrawer: !prev.showSavedDrawer}));
    }

    async handleImportArchive () {
        this.setState({busy: true});
        try {
            const res = await ipcRenderer.invoke('custom-tutorials:import-archive');
            if (!res || res.canceled) {
                this.setState({busy: false});
                return;
            }
            if (!res.ok) {
                this.setStatus(res.error || 'Import failed.', 'error');
                this.setState({busy: false});
                return;
            }
            if (typeof this.props.onSaved === 'function') {
                await this.props.onSaved(res);
            }
            if (res.firstId) {
                await this.loadTutorialIntoEditor(res.firstId);
            } else {
                this.setState({busy: false});
            }
            this.setStatus(`Imported ${res.importedCount || 1} tutorial(s) cleanly.`, 'success');
        } catch (err) {
            this.setStatus(err.message || 'Import archive failed.', 'error');
            this.setState({busy: false});
        }
    }

    async handleExportMket () {
        const payload = this.buildPayloadFromDraft();
        this.setState({busy: true});
        try {
            const res = await ipcRenderer.invoke('custom-tutorials:export-archive', payload);
            if (!res || res.canceled) {
                this.setState({busy: false});
                return;
            }
            if (res.ok) {
                this.setStatus(`Exported tutorial package to ${res.filePath}`, 'success');
            } else {
                this.setStatus(res.error || 'Export failed.', 'error');
            }
        } catch (err) {
            this.setStatus(err.message || 'Export error.', 'error');
        }
        this.setState({busy: false});
    }

    async handleSaveAndApply () {
        const payload = this.buildPayloadFromDraft();
        this.setState({busy: true});
        try {
            const res = await ipcRenderer.invoke('custom-tutorials:save', payload);
            if (!res || !res.ok) {
                this.setStatus((res && res.error) || 'Failed to save tutorial.', 'error');
                this.setState({busy: false});
                return;
            }
            this.setState(prev => ({
                draft: Object.assign({}, prev.draft, {id: res.id}),
                loadedTutorialId: res.id,
                idManuallyEdited: true,
                busy: false
            }));
            this.setStatus(`Saved "${res.id}" to My Tutorials!`, 'success');
            if (typeof this.props.onSaved === 'function') {
                await this.props.onSaved(res);
            }
        } catch (err) {
            this.setStatus(err.message || 'Save error.', 'error');
            this.setState({busy: false});
        }
    }

    handleMetadataChange (event) {
        const field = event.currentTarget.dataset.field;
        const value = event.currentTarget.value;
        if (!field) {
            return;
        }
        this.setState(prev => ({
            draft: Object.assign({}, prev.draft, {[field]: value}),
            idManuallyEdited: field === 'id' ? true : prev.idManuallyEdited
        }));
    }

    handleGenerateNewId () {
        this.setState(prev => {
            const baseSlug = sanitizeTutorialId(prev.draft.id || prev.draft.name.en || prev.draft.name.vi);
            const nextId = append4ByteHexSuffix(baseSlug, '-');
            return {
                draft: Object.assign({}, prev.draft, {id: nextId}),
                idManuallyEdited: true
            };
        });
        this.setStatus('Generated unique 4-byte hex timestamp Tutorial ID.', 'info');
    }

    handleLocalizedMetaChange (event) {
        const field = event.currentTarget.dataset.field;
        const lang = event.currentTarget.dataset.lang;
        const value = event.currentTarget.value;
        if (!field || !lang) {
            return;
        }
        this.setState(prev => {
            const updatedObj = Object.assign({}, prev.draft[field], {[lang]: value});
            const nextDraft = Object.assign({}, prev.draft, {[field]: updatedObj});
            if (field === 'name' && !prev.idManuallyEdited && !prev.loadedTutorialId) {
                const hexMatch = /-([0-9a-f]{8})$/i.exec(String(prev.draft.id || ''));
                const hex = hexMatch ? hexMatch[1].toLowerCase() : createTimestamp4ByteHex();
                const baseSlug = sanitizeTutorialId(updatedObj.en || updatedObj.vi || 'custom-tutorial')
                    .replace(/-[0-9a-f]{8}$/i, '') || 'custom-tutorial';
                nextDraft.id = `${baseSlug}-${hex}`;
            }
            return {draft: nextDraft};
        });
    }

    updateImageSlot (targetKind, langMode, dataUri, gifProject = null) {
        const applyPatch = item => {
            const safeItem = item || {};
            if (langMode === 'vi' || langMode === 'en') {
                const nextLocImgs = Object.assign({}, safeItem.localizedImages || {});
                if (dataUri) {
                    nextLocImgs[langMode] = dataUri;
                } else {
                    delete nextLocImgs[langMode];
                }
                const hasImgs = Object.keys(nextLocImgs).length > 0;

                const nextLocGifs = Object.assign({}, safeItem.localizedGifProjects || {});
                if (gifProject) {
                    nextLocGifs[langMode] = gifProject;
                } else {
                    delete nextLocGifs[langMode];
                }
                const hasGifs = Object.keys(nextLocGifs).length > 0;

                const fallbackImg = hasImgs ?
                    (nextLocImgs.en || nextLocImgs.vi || Object.values(nextLocImgs)[0] || '') :
                    '';
                const fallbackGif = hasGifs ?
                    (nextLocGifs.en || nextLocGifs.vi || Object.values(nextLocGifs)[0] || null) :
                    null;

                return Object.assign({}, safeItem, {
                    localizedImages: hasImgs ? nextLocImgs : null,
                    imageDataUri: fallbackImg,
                    localizedGifProjects: hasGifs ? nextLocGifs : null,
                    gifProject: fallbackGif
                });
            }
            return Object.assign({}, safeItem, {
                imageDataUri: dataUri || '',
                localizedImages: null,
                gifProject: gifProject || null,
                localizedGifProjects: null
            });
        };

        this.setState(prev => {
            if (targetKind === 'cover') {
                return {draft: applyPatch(prev.draft)};
            }
            const idx = prev.selectedStepIndex;
            const steps = prev.draft.steps.slice();
            steps[idx] = applyPatch(steps[idx] || createEmptyStep(idx));
            return {draft: Object.assign({}, prev.draft, {steps})};
        });
    }

    handleSwitchImageMode (event) {
        const targetKind = event.currentTarget.dataset.target;
        const nextMode = event.currentTarget.dataset.mode;
        if (!targetKind || !nextMode) {
            return;
        }
        const cloneGif = proj => (proj ? JSON.parse(JSON.stringify(proj)) : null);
        this.setState(prev => {
            const isCover = targetKind === 'cover';
            const currentMode = isCover ? prev.coverImageLang : prev.stepImageLang;
            if (currentMode === nextMode) {
                return null;
            }
            const idx = prev.selectedStepIndex;
            const item = isCover ? prev.draft : (prev.draft.steps[idx] || createEmptyStep(idx));
            let nextItem = item;

            if ((nextMode === 'vi' || nextMode === 'en') && currentMode === 'all') {
                // Entering separate VI/EN mode: seed both slots from shared image if not localized yet.
                if (!hasLocalizedImageMap(item) && item.imageDataUri) {
                    const seededImgs = {vi: item.imageDataUri, en: item.imageDataUri};
                    const seededGifs = item.gifProject ?
                        {vi: cloneGif(item.gifProject), en: cloneGif(item.gifProject)} :
                        null;
                    nextItem = Object.assign({}, item, {
                        localizedImages: seededImgs,
                        localizedGifProjects: seededGifs
                    });
                }
            } else if (nextMode === 'all' && (currentMode === 'vi' || currentMode === 'en')) {
                const stateInfo = resolveItemImageState(item, currentMode);
                const chosenUri = stateInfo.dataUri || item.imageDataUri || stateInfo.viUri || stateInfo.enUri || '';
                const chosenGif = stateInfo.gifProject || item.gifProject || null;
                nextItem = Object.assign({}, item, {
                    imageDataUri: chosenUri,
                    localizedImages: null,
                    gifProject: cloneGif(chosenGif),
                    localizedGifProjects: null
                });
            }

            if (isCover) {
                return {
                    draft: nextItem,
                    coverImageLang: nextMode
                };
            }
            const steps = prev.draft.steps.slice();
            steps[idx] = nextItem;
            return {
                draft: Object.assign({}, prev.draft, {steps}),
                stepImageLang: nextMode
            };
        });
    }

    async handlePickCoverImage () {
        const targetLang = this.state.coverImageLang;
        const res = await ipcRenderer.invoke('custom-tutorials:pick-image');
        if (res && res.ok && res.dataUri) {
            this.updateImageSlot('cover', targetLang, res.dataUri, null);
            this.setStatus(
                targetLang === 'all' ?
                    'Updated cover image.' :
                    `Updated cover image (${targetLang.toUpperCase()}).`,
                'info'
            );
        } else if (res && res.error) {
            this.setStatus(res.error, 'error');
        }
    }

    async handleCaptureCoverBlocks () {
        const targetLang = this.state.coverImageLang;
        const pngDataUri = await this.captureBlocksPngDataUri();
        if (pngDataUri) {
            this.updateImageSlot('cover', targetLang, pngDataUri, null);
            this.setStatus(
                targetLang === 'all' ?
                    'Captured workspace blocks as cover image.' :
                    `Captured workspace blocks as cover image (${targetLang.toUpperCase()}).`,
                'success'
            );
        }
    }

    handleOpenCoverBlockPicker () {
        this.setState(prev => ({
            blockPickerTarget: 'cover',
            blockPickerLang: prev.coverImageLang
        }));
    }

    handleOpenCoverGifMaker () {
        this.setState(prev => ({
            gifMakerTarget: 'cover',
            gifMakerLang: prev.coverImageLang,
            reuseDraftOverride: null
        }));
    }

    handleOpenCoverReuseGif () {
        this.openReuseGifPicker('cover', this.state.coverImageLang);
    }

    handleClearCoverImage () {
        this.updateImageSlot('cover', this.state.coverImageLang, '', null);
    }

    async handleUseOpenProjectDefault () {
        const proj = await this.captureOpenWorkspaceProject();
        if (proj) {
            this.setState(prev => ({
                draft: Object.assign({}, prev.draft, {sampleProject: proj})
            }));
            this.setStatus(`Attached currently open workspace as "${proj.fileName}".`, 'success');
        }
    }

    async handleBrowseProjectDefault () {
        const res = await ipcRenderer.invoke('custom-tutorials:pick-project');
        if (res && res.ok && res.project) {
            this.setState(prev => ({
                draft: Object.assign({}, prev.draft, {sampleProject: res.project})
            }));
            this.setStatus(`Attached sample project "${res.project.fileName}".`, 'success');
        } else if (res && res.error) {
            this.setStatus(res.error, 'error');
        }
    }

    handleClearDefaultProject () {
        this.setState(prev => ({
            draft: Object.assign({}, prev.draft, {sampleProject: null})
        }));
    }

    async handleDetectRequiredExtensions () {
        const {draft} = this.state;
        const detected = [];
        const pushUnique = extId => {
            const clean = String(extId || '').trim();
            if (clean && !detected.some(x => x.toLowerCase() === clean.toLowerCase())) {
                detected.push(clean);
            }
        };

        const sampleProj = draft.sampleProject ||
            (Array.isArray(draft.steps) && draft.steps.find(s => s && s.sampleProject) &&
                draft.steps.find(s => s && s.sampleProject).sampleProject) ||
            null;
        if (sampleProj && sampleProj.base64) {
            try {
                const res = await ipcRenderer.invoke('custom-tutorials:detect-project-extensions', sampleProj);
                if (res && res.ok && Array.isArray(res.extensions)) {
                    res.extensions.forEach(pushUnique);
                }
            } catch (err) {
                // Continue with workspace inspection fallback.
            }
        }

        const vm = this.props.vm;
        if (vm && vm.runtime) {
            if (typeof vm.runtime.getLoadedDeviceExtension === 'function') {
                (vm.runtime.getLoadedDeviceExtension() || []).forEach(pushUnique);
            }
            if (typeof vm.runtime.getLoadedScratchExtension === 'function') {
                (vm.runtime.getLoadedScratchExtension() || []).forEach(pushUnique);
            }
        }

        if (detected.length === 0) {
            this.setStatus('No non-core extensions detected in attached .mkeb or workspace.', 'info');
            return;
        }

        const merged = Array.from(new Set(
            String(draft.requiredExtensionsText || '')
                .split(/[\s,]+/)
                .map(s => s.trim())
                .filter(Boolean)
                .concat(detected)
        ));
        this.setState(prev => ({
            draft: Object.assign({}, prev.draft, {requiredExtensionsText: merged.join(', ')})
        }));
        this.setStatus(`Detected required extension(s): ${detected.join(', ')}`, 'success');
    }

    handleSelectStep (event) {
        const idx = parseInt(event.currentTarget.dataset.index, 10);
        if (!Number.isNaN(idx)) {
            this.setState(prev => {
                const targetStep = prev.draft.steps[idx];
                const fallbackLang = prev.stepImageLang === 'en' || prev.stepImageLang === 'vi' ?
                    prev.stepImageLang :
                    (/^vi/i.test(this.props.locale || '') ? 'vi' : 'en');
                return {
                    selectedStepIndex: idx,
                    stepImageLang: deriveInitialImageLang(targetStep, fallbackLang)
                };
            });
        }
    }

    handleAddStep () {
        this.setState(prev => {
            const nextSteps = prev.draft.steps.concat([createEmptyStep(prev.draft.steps.length)]);
            return {
                draft: Object.assign({}, prev.draft, {steps: nextSteps}),
                selectedStepIndex: nextSteps.length - 1,
                stepImageLang: 'all'
            };
        });
    }

    handleMoveStepUp (event) {
        event.stopPropagation();
        const idx = parseInt(event.currentTarget.dataset.index, 10);
        if (Number.isNaN(idx) || idx <= 0) {
            return;
        }
        this.setState(prev => {
            const steps = prev.draft.steps.slice();
            const moved = steps[idx];
            steps[idx] = steps[idx - 1];
            steps[idx - 1] = moved;
            return {
                draft: Object.assign({}, prev.draft, {steps}),
                selectedStepIndex: idx - 1
            };
        });
    }

    handleMoveStepDown (event) {
        event.stopPropagation();
        const idx = parseInt(event.currentTarget.dataset.index, 10);
        this.setState(prev => {
            if (Number.isNaN(idx) || idx >= prev.draft.steps.length - 1) {
                return null;
            }
            const steps = prev.draft.steps.slice();
            const moved = steps[idx];
            steps[idx] = steps[idx + 1];
            steps[idx + 1] = moved;
            return {
                draft: Object.assign({}, prev.draft, {steps}),
                selectedStepIndex: idx + 1
            };
        });
    }

    handleDuplicateStep (event) {
        event.stopPropagation();
        const idx = parseInt(event.currentTarget.dataset.index, 10);
        if (Number.isNaN(idx)) {
            return;
        }
        this.setState(prev => {
            const target = prev.draft.steps[idx];
            if (!target) {
                return null;
            }
            const cloned = JSON.parse(JSON.stringify(target));
            cloned.title = {
                vi: `${cloned.title.vi || 'Bước'} (bản sao)`,
                en: `${cloned.title.en || 'Step'} (Copy)`
            };
            const steps = prev.draft.steps.slice();
            steps.splice(idx + 1, 0, cloned);
            return {
                draft: Object.assign({}, prev.draft, {steps}),
                selectedStepIndex: idx + 1
            };
        });
    }

    handleDeleteStep (event) {
        event.stopPropagation();
        const idx = parseInt(event.currentTarget.dataset.index, 10);
        this.setState(prev => {
            if (Number.isNaN(idx) || prev.draft.steps.length <= 1) {
                return null;
            }
            const steps = prev.draft.steps.filter((_, i) => i !== idx);
            const nextSelected = Math.min(prev.selectedStepIndex, steps.length - 1);
            return {
                draft: Object.assign({}, prev.draft, {steps}),
                selectedStepIndex: nextSelected
            };
        });
    }

    handleStepLocalizedChange (event) {
        const field = event.currentTarget.dataset.field;
        const lang = event.currentTarget.dataset.lang;
        const value = event.currentTarget.value;
        if (!field || !lang) {
            return;
        }
        this.setState(prev => {
            const idx = prev.selectedStepIndex;
            const steps = prev.draft.steps.slice();
            const current = steps[idx] || createEmptyStep(idx);
            steps[idx] = Object.assign({}, current, {
                [field]: Object.assign({}, current[field], {[lang]: value})
            });
            return {draft: Object.assign({}, prev.draft, {steps})};
        });
    }

    handleStepFieldChange (event) {
        const field = event.currentTarget.dataset.field;
        const value = event.currentTarget.value;
        if (!field) {
            return;
        }
        this.setState(prev => {
            const idx = prev.selectedStepIndex;
            const steps = prev.draft.steps.slice();
            const current = steps[idx] || createEmptyStep(idx);
            steps[idx] = Object.assign({}, current, {[field]: value});
            return {draft: Object.assign({}, prev.draft, {steps})};
        });
    }

    async handlePickStepImage () {
        const targetLang = this.state.stepImageLang;
        const res = await ipcRenderer.invoke('custom-tutorials:pick-image');
        if (res && res.ok && res.dataUri) {
            this.updateImageSlot('step', targetLang, res.dataUri, null);
            this.setStatus(
                targetLang === 'all' ?
                    'Updated step illustration image.' :
                    `Updated step illustration image (${targetLang.toUpperCase()}).`,
                'info'
            );
        } else if (res && res.error) {
            this.setStatus(res.error, 'error');
        }
    }

    async handleCaptureStepBlocks () {
        const targetLang = this.state.stepImageLang;
        const pngDataUri = await this.captureBlocksPngDataUri();
        if (pngDataUri) {
            this.updateImageSlot('step', targetLang, pngDataUri, null);
            this.setStatus(
                targetLang === 'all' ?
                    'Captured workspace blocks into current step.' :
                    `Captured workspace blocks into current step (${targetLang.toUpperCase()}).`,
                'success'
            );
        }
    }

    handleOpenStepBlockPicker () {
        this.setState(prev => ({
            blockPickerTarget: 'step',
            blockPickerLang: prev.stepImageLang
        }));
    }

    handleOpenStepGifMaker () {
        this.setState(prev => ({
            gifMakerTarget: 'step',
            gifMakerLang: prev.stepImageLang,
            reuseDraftOverride: null
        }));
    }

    handleOpenStepReuseGif () {
        this.openReuseGifPicker('step', this.state.stepImageLang);
    }

    async openReuseGifPicker (target, langMode = 'all') {
        this.setState({reuseGifTarget: target, reuseGifLang: langMode});
        try {
            const res = await ipcRenderer.invoke('custom-gifs:list');
            if (res && res.ok && Array.isArray(res.gifs)) {
                this.setState({reuseLibraryGifs: res.gifs});
            }
        } catch (err) {
            // Keep existing list on error.
        }
    }

    handleCloseReuseGif () {
        this.setState({reuseGifTarget: ''});
    }

    collectTutorialGifSources () {
        const {draft} = this.state;
        const results = [];
        const pushGifCandidate = (key, label, uri, proj) => {
            const isGif = Boolean(
                (proj && proj.frames && proj.frames.length > 0) ||
                (uri && uri.startsWith('data:image/gif'))
            );
            if (isGif && uri) {
                results.push({
                    key,
                    label,
                    gifDataUri: uri,
                    gifProject: proj || null
                });
            }
        };

        if (hasLocalizedImageMap(draft)) {
            ['vi', 'en'].forEach(lang => {
                const uri = draft.localizedImages && draft.localizedImages[lang];
                const proj = draft.localizedGifProjects && draft.localizedGifProjects[lang];
                pushGifCandidate(`cover-${lang}`, `Cover (${lang.toUpperCase()})`, uri, proj);
            });
        } else {
            pushGifCandidate('cover', 'Cover Image', draft.imageDataUri, draft.gifProject);
        }

        const steps = Array.isArray(draft.steps) ? draft.steps : [];
        steps.forEach((step, idx) => {
            const titleLabel = pickLocalizedField(step.title, this.props.locale) || `Step ${idx + 1}`;
            if (hasLocalizedImageMap(step)) {
                ['vi', 'en'].forEach(lang => {
                    const uri = step.localizedImages && step.localizedImages[lang];
                    const proj = step.localizedGifProjects && step.localizedGifProjects[lang];
                    pushGifCandidate(
                        `step-${idx}-${lang}`,
                        `Step ${idx + 1} (${lang.toUpperCase()}): ${titleLabel}`,
                        uri,
                        proj
                    );
                });
            } else {
                pushGifCandidate(
                    `step-${idx}`,
                    `Step ${idx + 1}: ${titleLabel}`,
                    step.imageDataUri,
                    step.gifProject
                );
            }
        });
        return results;
    }

    findReuseGifEntry (kind, key) {
        if (kind === 'tutorial') {
            return this.collectTutorialGifSources().find(item => item.key === key) || null;
        }
        return this.state.reuseLibraryGifs.find(item => item.id === key) || null;
    }

    handleApplyReusedGif (event) {
        const kind = event.currentTarget.dataset.kind;
        const key = event.currentTarget.dataset.key;
        const entry = this.findReuseGifEntry(kind, key);
        if (!entry || !entry.gifDataUri) {
            return;
        }
        const clonedProject = entry.gifProject ? JSON.parse(JSON.stringify(entry.gifProject)) : null;
        const targetKind = this.state.reuseGifTarget === 'cover' ? 'cover' : 'step';
        const targetLang = this.state.reuseGifLang || 'all';
        this.updateImageSlot(targetKind, targetLang, entry.gifDataUri, clonedProject);
        this.setState({reuseGifTarget: ''});
        this.setStatus(
            `Reused GIF "${entry.label || entry.name}" in ${targetKind === 'cover' ? 'Cover Image' : 'current step'}.`,
            'success'
        );
    }

    handleEditReusedGif (event) {
        const kind = event.currentTarget.dataset.kind;
        const key = event.currentTarget.dataset.key;
        const entry = this.findReuseGifEntry(kind, key);
        if (!entry) {
            return;
        }
        const clonedProject = entry.gifProject ? JSON.parse(JSON.stringify(entry.gifProject)) : null;
        this.setState(prev => ({
            gifMakerTarget: prev.reuseGifTarget || 'step',
            gifMakerLang: prev.reuseGifLang || 'all',
            reuseGifTarget: '',
            reuseDraftOverride: {
                gifDataUri: entry.gifDataUri,
                gifProject: clonedProject
            }
        }));
    }

    handleGifMakerClose () {
        this.setState({gifMakerTarget: '', reuseDraftOverride: null});
    }

    handleGifMakerApply (gifDataUri, meta) {
        if (!gifDataUri) {
            this.setState({gifMakerTarget: '', reuseDraftOverride: null});
            return;
        }
        const gifProject = (meta && meta.gifProject) || null;
        const kb = meta && meta.sizeBytes ? `${Math.round(meta.sizeBytes / 1024)} KB` : 'GIF';
        const framesLabel = meta && meta.frameCount ? `${meta.frameCount} frames, ` : '';
        const targetKind = this.state.gifMakerTarget === 'cover' ? 'cover' : 'step';
        const targetLang = this.state.gifMakerLang || 'all';
        this.updateImageSlot(targetKind, targetLang, gifDataUri, gifProject);
        this.setState({gifMakerTarget: '', reuseDraftOverride: null});
        const scopeSuffix = targetLang === 'all' ? '' : ` [${targetLang.toUpperCase()}]`;
        this.setStatus(
            `Generated animated ${targetKind === 'cover' ? 'cover' : 'step'} GIF${scopeSuffix} (${framesLabel}${kb}).`,
            'success'
        );
    }

    handleBlockPickerClose () {
        this.setState({blockPickerTarget: ''});
    }

    handleBlockPickerApply (pngDataUri) {
        if (!pngDataUri) {
            this.setState({blockPickerTarget: ''});
            return;
        }
        const targetKind = this.state.blockPickerTarget === 'cover' ? 'cover' : 'step';
        const targetLang = this.state.blockPickerLang || 'all';
        this.updateImageSlot(targetKind, targetLang, pngDataUri, null);
        this.setState({blockPickerTarget: ''});
        const scopeSuffix = targetLang === 'all' ? '' : ` (${targetLang.toUpperCase()})`;
        const targetLabel = targetKind === 'cover' ? 'cover image' : 'step image';
        this.setStatus(
            `Applied selected workspace blocks as ${targetLabel}${scopeSuffix}.`,
            'success'
        );
    }

    handleStepDeckIdsTextChange (event) {
        const raw = event.currentTarget.value;
        const deckIds = String(raw || '')
            .split(',')
            .map(s => s.trim())
            .filter(Boolean);
        this.setState(prev => {
            const idx = prev.selectedStepIndex;
            const steps = prev.draft.steps.slice();
            const current = steps[idx] || createEmptyStep(idx);
            steps[idx] = Object.assign({}, current, {deckIds});
            return {draft: Object.assign({}, prev.draft, {steps})};
        });
    }

    handleToggleStepDeckId (event) {
        const targetId = event.currentTarget.dataset.id;
        if (!targetId) {
            return;
        }
        this.setState(prev => {
            const idx = prev.selectedStepIndex;
            const steps = prev.draft.steps.slice();
            const current = steps[idx] || createEmptyStep(idx);
            const existing = Array.isArray(current.deckIds) ? current.deckIds : [];
            const exists = existing.includes(targetId);
            const nextDeckIds = exists ?
                existing.filter(item => item !== targetId) :
                existing.concat([targetId]);
            steps[idx] = Object.assign({}, current, {deckIds: nextDeckIds});
            return {draft: Object.assign({}, prev.draft, {steps})};
        });
    }

    handleClearStepImage () {
        this.updateImageSlot('step', this.state.stepImageLang, '', null);
    }

    async handleUseOpenProjectStep () {
        const proj = await this.captureOpenWorkspaceProject();
        if (proj) {
            this.setState(prev => {
                const idx = prev.selectedStepIndex;
                const steps = prev.draft.steps.slice();
                steps[idx] = Object.assign({}, steps[idx], {sampleProject: proj});
                return {draft: Object.assign({}, prev.draft, {steps})};
            });
            this.setStatus(`Attached "${proj.fileName}" to step ${this.state.selectedStepIndex + 1}.`, 'success');
        }
    }

    async handleBrowseProjectStep () {
        const res = await ipcRenderer.invoke('custom-tutorials:pick-project');
        if (res && res.ok && res.project) {
            this.setState(prev => {
                const idx = prev.selectedStepIndex;
                const steps = prev.draft.steps.slice();
                steps[idx] = Object.assign({}, steps[idx], {sampleProject: res.project});
                return {draft: Object.assign({}, prev.draft, {steps})};
            });
            this.setStatus(
                `Attached "${res.project.fileName}" to step ${this.state.selectedStepIndex + 1}.`,
                'success'
            );
        } else if (res && res.error) {
            this.setStatus(res.error, 'error');
        }
    }

    handleClearStepProject () {
        this.setState(prev => {
            const idx = prev.selectedStepIndex;
            const steps = prev.draft.steps.slice();
            steps[idx] = Object.assign({}, steps[idx], {sampleProject: null});
            return {draft: Object.assign({}, prev.draft, {steps})};
        });
    }

    handlePreviewPrev () {
        this.setState(prev => ({
            selectedStepIndex: Math.max(0, prev.selectedStepIndex - 1)
        }));
    }

    handlePreviewNext () {
        this.setState(prev => ({
            selectedStepIndex: Math.min(prev.draft.steps.length - 1, prev.selectedStepIndex + 1)
        }));
    }

    handlePreviewLangVi () {
        this.setState({previewLang: 'vi'});
    }

    handlePreviewLangEn () {
        this.setState({previewLang: 'en'});
    }

    handleEditSavedTutorial (event) {
        const id = event.currentTarget.dataset.id;
        if (id) {
            this.loadTutorialIntoEditor(id);
        }
    }

    async handleExportSavedTutorial (event) {
        const id = event.currentTarget.dataset.id;
        if (!id) {
            return;
        }
        const res = await ipcRenderer.invoke('custom-tutorials:get-sources', id);
        if (!res || !res.ok || !res.tutorial) {
            this.setStatus((res && res.error) || 'Failed to read saved tutorial.', 'error');
            return;
        }
        const expRes = await ipcRenderer.invoke('custom-tutorials:export-archive', res.tutorial);
        if (expRes && expRes.ok) {
            this.setStatus(`Exported ${expRes.filePath}`, 'success');
        } else if (expRes && !expRes.canceled) {
            this.setStatus(expRes.error || 'Export failed.', 'error');
        }
    }

    async handleDeleteSavedTutorial (event) {
        const id = event.currentTarget.dataset.id;
        if (!id) {
            return;
        }
        const res = await ipcRenderer.invoke('custom-tutorials:delete', id);
        if (res && res.ok) {
            this.setState(prev => ({
                loadedTutorialId: prev.loadedTutorialId === id ? '' : prev.loadedTutorialId
            }));
            this.setStatus(`Deleted tutorial "${id}".`, 'info');
            if (typeof this.props.onSaved === 'function') {
                await this.props.onSaved(res);
            }
        }
    }

    renderSavedDrawer () {
        const {customTutorials} = this.props;
        return (
            <div className={styles.drawerSection}>
                <div className={styles.drawerHeader}>
                    <h4 className={styles.drawerTitle}>
                        My Saved Tutorials ({customTutorials.length})
                    </h4>
                    <button
                        className={styles.smallBtn}
                        type="button"
                        onClick={this.handleToggleDrawer}
                    >
                        Close
                    </button>
                </div>
                {customTutorials.length === 0 ? (
                    <div className={styles.savedItemSub}>
                        No custom tutorials saved yet. Click Save &amp; Apply or Import (.mket / .zip).
                    </div>
                ) : (
                    <div className={styles.savedList}>
                        {customTutorials.map(item => (
                            <div
                                className={styles.savedItem}
                                key={item.id}
                            >
                                <div className={styles.savedItemMain}>
                                    <div className={styles.savedItemName}>
                                        {pickLocalizedField(item.name, this.props.locale) || item.id}
                                    </div>
                                    <div className={styles.savedItemSub}>
                                        ID: {item.id} &bull; {Array.isArray(item.steps) ? item.steps.length : 0} pages
                                    </div>
                                </div>
                                <div className={styles.savedItemActions}>
                                    <button
                                        className={styles.smallBtn}
                                        data-id={item.id}
                                        type="button"
                                        onClick={this.handleEditSavedTutorial}
                                    >
                                        Edit
                                    </button>
                                    <button
                                        className={classNames(styles.smallBtn, styles.smallBtnPrimary)}
                                        data-id={item.id}
                                        type="button"
                                        onClick={this.handleExportSavedTutorial}
                                    >
                                        Export .mket
                                    </button>
                                    <button
                                        className={classNames(styles.smallBtn, styles.smallBtnDanger)}
                                        data-id={item.id}
                                        type="button"
                                        onClick={this.handleDeleteSavedTutorial}
                                    >
                                        Delete
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        );
    }

    renderImageLangControls (targetKind, currentMode, imgState) {
        const viStatus = imgState.viUri ? 'VI ✓' : 'VI —';
        const enStatus = imgState.enUri ? 'EN ✓' : 'EN —';
        return (
            <div className={styles.imageHeaderControls}>
                {currentMode === 'all' ? null : (
                    <span
                        className={styles.langBadgeSub}
                        title="Status of separate Vietnamese & English images (empty side falls back automatically)"
                    >
                        {viStatus} &bull; {enStatus}
                    </span>
                )}
                <div
                    className={styles.langToggle}
                    title="Shared = 1 image for both languages; VI / EN = separate images per language"
                >
                    <button
                        className={classNames(
                            styles.langBtn,
                            currentMode === 'all' ? styles.langBtnActive : null
                        )}
                        data-mode="all"
                        data-target={targetKind}
                        title="Use one shared image for both Vietnamese and English"
                        type="button"
                        onClick={this.handleSwitchImageMode}
                    >
                        All
                    </button>
                    <button
                        className={classNames(
                            styles.langBtn,
                            currentMode === 'vi' ? styles.langBtnActive : null
                        )}
                        data-mode="vi"
                        data-target={targetKind}
                        title="Edit Vietnamese illustration image (Tiếng Việt)"
                        type="button"
                        onClick={this.handleSwitchImageMode}
                    >
                        VI
                    </button>
                    <button
                        className={classNames(
                            styles.langBtn,
                            currentMode === 'en' ? styles.langBtnActive : null
                        )}
                        data-mode="en"
                        data-target={targetKind}
                        title="Edit English illustration image"
                        type="button"
                        onClick={this.handleSwitchImageMode}
                    >
                        EN
                    </button>
                </div>
            </div>
        );
    }

    renderInfoPanel () {
        const {draft, loadedTutorialId, coverImageLang} = this.state;
        const {customTutorials, onlineTutorials, editingTutorialId, projectTitle} = this.props;
        const coverImgState = resolveItemImageState(draft, coverImageLang);
        const currentSlug = sanitizeTutorialId(draft.id);
        const ownerId = loadedTutorialId || editingTutorialId || '';
        const allKnown = (customTutorials || []).concat(onlineTutorials || []);
        const hasIdCollision = Boolean(currentSlug) &&
            currentSlug !== ownerId &&
            allKnown.some(item => item && item.id === currentSlug);
        return (
            <div className={styles.infoPanel}>
                <div className={styles.infoGrid}>
                    <div className={styles.fieldGroup}>
                        <label className={styles.fieldLabel}>Title (Vietnamese)</label>
                        <input
                            className={styles.input}
                            data-field="name"
                            data-lang="vi"
                            placeholder="VD: Bài 1 - Nháy đèn LED"
                            type="text"
                            value={draft.name.vi || ''}
                            onChange={this.handleLocalizedMetaChange}
                        />
                    </div>
                    <div className={styles.fieldGroup}>
                        <label className={styles.fieldLabel}>Title (English)</label>
                        <input
                            className={styles.input}
                            data-field="name"
                            data-lang="en"
                            placeholder="e.g. Lesson 1: Blink LED"
                            type="text"
                            value={draft.name.en || ''}
                            onChange={this.handleLocalizedMetaChange}
                        />
                    </div>
                    <div className={styles.fieldGroup}>
                        <label className={styles.fieldLabel}>Tutorial ID (filename / slug)</label>
                        <div className={styles.idInputRow}>
                            <input
                                className={styles.input}
                                data-field="id"
                                placeholder="mke-blink-led"
                                type="text"
                                value={draft.id || ''}
                                onChange={this.handleMetadataChange}
                            />
                            <button
                                className={classNames(styles.smallBtn, styles.smallBtnPrimary)}
                                title="Append a 4-byte hex timestamp suffix to guarantee a unique ID"
                                type="button"
                                onClick={this.handleGenerateNewId}
                            >
                                New ID
                            </button>
                        </div>
                        {hasIdCollision ? (
                            <span className={styles.idWarnText}>
                                ID &quot;{currentSlug}&quot; already exists — click New ID to avoid overwriting.
                            </span>
                        ) : null}
                    </div>

                    <div className={styles.fieldGroup}>
                        <label className={styles.fieldLabel}>Description (Vietnamese)</label>
                        <input
                            className={styles.input}
                            data-field="description"
                            data-lang="vi"
                            type="text"
                            value={draft.description.vi || ''}
                            onChange={this.handleLocalizedMetaChange}
                        />
                    </div>
                    <div className={styles.fieldGroup}>
                        <label className={styles.fieldLabel}>Description (English)</label>
                        <input
                            className={styles.input}
                            data-field="description"
                            data-lang="en"
                            type="text"
                            value={draft.description.en || ''}
                            onChange={this.handleLocalizedMetaChange}
                        />
                    </div>
                    <div className={styles.fieldGroup}>
                        <label className={styles.fieldLabel}>Target Board (deviceId)</label>
                        <select
                            className={styles.select}
                            data-field="deviceId"
                            value={draft.deviceId || ''}
                            onChange={this.handleMetadataChange}
                        >
                            {DEVICE_OPTIONS.map(opt => (
                                <option
                                    key={opt.value || 'any'}
                                    value={opt.value}
                                >
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className={styles.fieldGroup}>
                        <label className={styles.fieldLabel}>Author &amp; Version</label>
                        <div className={styles.twoColFields}>
                            <input
                                className={styles.input}
                                data-field="author"
                                placeholder="User"
                                type="text"
                                value={draft.author || ''}
                                onChange={this.handleMetadataChange}
                            />
                            <input
                                className={styles.input}
                                data-field="version"
                                placeholder="1.0.0"
                                type="text"
                                value={draft.version || ''}
                                onChange={this.handleMetadataChange}
                            />
                        </div>
                    </div>
                    <div className={styles.fieldGroup}>
                        <label className={styles.fieldLabel}>Tags (comma-separated)</label>
                        <input
                            className={styles.input}
                            data-field="tagsText"
                            placeholder="arduino, led, beginner"
                            type="text"
                            value={draft.tagsText || ''}
                            onChange={this.handleMetadataChange}
                        />
                    </div>
                    <div className={styles.fieldGroup}>
                        <div className={styles.imageHeaderRow}>
                            <label className={styles.fieldLabel}>
                                Cover Image{coverImageLang === 'all' ? '' : ` (${coverImageLang.toUpperCase()})`}
                            </label>
                            {this.renderImageLangControls('cover', coverImageLang, coverImgState)}
                        </div>
                        <div className={styles.assetRow}>
                            {coverImgState.dataUri ? (
                                <img
                                    alt="cover"
                                    className={styles.thumbMini}
                                    src={coverImgState.dataUri}
                                />
                            ) : null}
                            <button
                                className={styles.smallBtn}
                                type="button"
                                onClick={this.handlePickCoverImage}
                            >
                                + Image
                            </button>
                            <button
                                className={classNames(styles.smallBtn, styles.smallBtnPrimary)}
                                title="Capture all blocks from open workspace as cover image"
                                type="button"
                                onClick={this.handleCaptureCoverBlocks}
                            >
                                Capture All
                            </button>
                            <button
                                className={classNames(styles.smallBtn, styles.smallBtnPrimary)}
                                title="Pick specific blocks from open workspace"
                                type="button"
                                onClick={this.handleOpenCoverBlockPicker}
                            >
                                Select Blocks...
                            </button>
                            <button
                                className={classNames(styles.smallBtn, styles.smallBtnPurple)}
                                title="Combine multiple PNG/JPG images or workspace captures into an animated GIF"
                                type="button"
                                onClick={this.handleOpenCoverGifMaker}
                            >
                                {coverImgState.gifProject &&
                                    coverImgState.gifProject.frames &&
                                    coverImgState.gifProject.frames.length > 0 ?
                                    'Edit GIF...' :
                                    'Create GIF...'}
                            </button>
                            <button
                                className={styles.smallBtn}
                                title="Reuse a GIF already created in another step or My GIF Library"
                                type="button"
                                onClick={this.handleOpenCoverReuseGif}
                            >
                                Reuse GIF...
                            </button>
                            {coverImgState.dataUri ? (
                                <button
                                    className={classNames(styles.smallBtn, styles.smallBtnDanger)}
                                    type="button"
                                    onClick={this.handleClearCoverImage}
                                >
                                    Clear
                                </button>
                            ) : null}
                        </div>
                    </div>
                </div>

                <div
                    className={styles.fieldGroup}
                    style={{marginTop: '10px'}}
                >
                    <label className={styles.fieldLabel}>
                        Required Extensions (comma-separated extension IDs)
                    </label>
                    <div className={styles.assetRow}>
                        <input
                            className={styles.input}
                            data-field="requiredExtensionsText"
                            placeholder="e.g. mySensor, mkeStateMachine"
                            type="text"
                            value={draft.requiredExtensionsText || ''}
                            onChange={this.handleMetaFieldChange}
                        />
                        <button
                            className={styles.smallBtn}
                            title="Detect extension IDs from attached .mkeb file or open workspace"
                            type="button"
                            onClick={this.handleDetectRequiredExtensions}
                        >
                            Detect from .mkeb
                        </button>
                    </div>
                </div>

                <div
                    className={styles.fieldGroup}
                    style={{marginTop: '10px'}}
                >
                    <label className={styles.fieldLabel}>
                        Default Sample Project (.mkeb / .ob)
                    </label>
                    <div className={styles.assetRow}>
                        <button
                            className={classNames(styles.smallBtn, styles.smallBtnGreen)}
                            title={projectTitle ? `Snapshot "${projectTitle}" from active workspace` : ''}
                            type="button"
                            onClick={this.handleUseOpenProjectDefault}
                        >
                            Use Open Workspace (.mkeb)
                        </button>
                        <button
                            className={classNames(styles.smallBtn, styles.smallBtnPrimary)}
                            type="button"
                            onClick={this.handleBrowseProjectDefault}
                        >
                            Browse .mkeb / .ob...
                        </button>
                        {draft.sampleProject ? (
                            <React.Fragment>
                                <span
                                    className={styles.projectChip}
                                    title={draft.sampleProject.fileName}
                                >
                                    {draft.sampleProject.fileName}
                                </span>
                                <button
                                    className={classNames(styles.smallBtn, styles.smallBtnDanger)}
                                    type="button"
                                    onClick={this.handleClearDefaultProject}
                                >
                                    Remove
                                </button>
                            </React.Fragment>
                        ) : (
                            <span className={styles.savedItemSub}>
                                No default sample project attached yet.
                            </span>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    renderReuseGifModal () {
        if (!this.state.reuseGifTarget) {
            return null;
        }
        const tutorialSources = this.collectTutorialGifSources();
        const libraryGifs = Array.isArray(this.state.reuseLibraryGifs) ? this.state.reuseLibraryGifs : [];
        const targetLabel = this.state.reuseGifTarget === 'cover' ?
            'Cover Image' :
            `Step ${this.state.selectedStepIndex + 1}`;

        return (
            <div className={styles.reuseOverlay}>
                <div className={styles.reuseDialog}>
                    <div className={styles.reuseHeader}>
                        <span>Reuse Animated GIF for {targetLabel}</span>
                        <button
                            className={styles.closeBtn}
                            type="button"
                            onClick={this.handleCloseReuseGif}
                        >
                            &times;
                        </button>
                    </div>
                    <div className={styles.reuseBody}>
                        <div className={styles.reuseSectionTitle}>
                            GIFs in This Tutorial ({tutorialSources.length})
                        </div>
                        {tutorialSources.length === 0 ? (
                            <div className={styles.savedItemSub}>
                                No GIFs created in Cover or other Steps yet.
                            </div>
                        ) : (
                            <div className={styles.reuseGrid}>
                                {tutorialSources.map(item => (
                                    <div
                                        className={styles.reuseCard}
                                        key={item.key}
                                    >
                                        <img
                                            alt={item.label}
                                            className={styles.reuseThumb}
                                            src={item.gifDataUri}
                                        />
                                        <div className={styles.reuseCardBody}>
                                            <div
                                                className={styles.reuseCardTitle}
                                                title={item.label}
                                            >
                                                {item.label}
                                            </div>
                                            <div className={styles.reuseCardActions}>
                                                <button
                                                    className={classNames(styles.smallBtn, styles.smallBtnGreen)}
                                                    data-key={item.key}
                                                    data-kind="tutorial"
                                                    type="button"
                                                    onClick={this.handleApplyReusedGif}
                                                >
                                                    Use As-Is
                                                </button>
                                                <button
                                                    className={classNames(styles.smallBtn, styles.smallBtnPurple)}
                                                    data-key={item.key}
                                                    data-kind="tutorial"
                                                    type="button"
                                                    onClick={this.handleEditReusedGif}
                                                >
                                                    Edit Copy...
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}

                        <div className={styles.reuseSectionTitle}>
                            My Saved GIF Library ({libraryGifs.length})
                        </div>
                        {libraryGifs.length === 0 ? (
                            <div className={styles.savedItemSub}>
                                Open Create GIF and click &quot;Save to My GIFs&quot; to reuse templates across
                                tutorials.
                            </div>
                        ) : (
                            <div className={styles.reuseGrid}>
                                {libraryGifs.map(item => (
                                    <div
                                        className={styles.reuseCard}
                                        key={item.id}
                                    >
                                        <img
                                            alt={item.name}
                                            className={styles.reuseThumb}
                                            src={item.gifDataUri}
                                        />
                                        <div className={styles.reuseCardBody}>
                                            <div
                                                className={styles.reuseCardTitle}
                                                title={item.name}
                                            >
                                                {item.name}
                                            </div>
                                            <div className={styles.reuseCardActions}>
                                                <button
                                                    className={classNames(styles.smallBtn, styles.smallBtnGreen)}
                                                    data-key={item.id}
                                                    data-kind="library"
                                                    type="button"
                                                    onClick={this.handleApplyReusedGif}
                                                >
                                                    Use As-Is
                                                </button>
                                                <button
                                                    className={classNames(styles.smallBtn, styles.smallBtnPurple)}
                                                    data-key={item.id}
                                                    data-kind="library"
                                                    type="button"
                                                    onClick={this.handleEditReusedGif}
                                                >
                                                    Edit Copy...
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    render () {
        if (!this.props.visible) {
            return null;
        }

        const {
            draft,
            selectedStepIndex,
            showInfo,
            showSavedDrawer,
            blockPickerTarget,
            gifMakerTarget,
            gifMakerLang,
            reuseDraftOverride,
            stepImageLang,
            previewLang,
            busy,
            statusMessage,
            statusType
        } = this.state;
        const {customTutorials, onlineTutorials, locale} = this.props;
        const steps = draft.steps && draft.steps.length > 0 ? draft.steps : [createEmptyStep(0)];
        const safeIndex = Math.max(0, Math.min(selectedStepIndex, steps.length - 1));
        const activeStep = steps[safeIndex] || createEmptyStep(safeIndex);
        const stepImgState = resolveItemImageState(activeStep, stepImageLang);
        const activeGifSourceState = resolveItemImageState(
            gifMakerTarget === 'cover' ? draft : activeStep,
            gifMakerLang
        );

        const availableLinkMap = new Map();
        (customTutorials || []).concat(onlineTutorials || []).forEach(item => {
            if (item && item.id && item.id !== draft.id && !availableLinkMap.has(item.id)) {
                availableLinkMap.set(item.id, item);
            }
        });
        const availableLinks = Array.from(availableLinkMap.values());
        const activeDeckIds = Array.isArray(activeStep.deckIds) ? activeStep.deckIds : [];

        const previewTitle = pickLocalizedField(activeStep.title, previewLang) ||
            pickLocalizedField(draft.name, previewLang) ||
            draft.id;
        const previewDesc = pickLocalizedField(activeStep.description, previewLang);
        const previewImg = resolvePreviewImageForLang(activeStep, previewLang) ||
            resolvePreviewImageForLang(draft, previewLang);
        const effectiveSample = activeStep.sampleProject || draft.sampleProject;
        const previewCode = activeStep.code || '';
        const previewCodeLang = (activeStep.codeLanguage || 'cpp').toUpperCase();

        const headerLessonTitle = pickLocalizedField(draft.name, locale) || draft.id || 'Tutorial Builder';

        return (
            <div className={styles.overlay}>
                <div className={styles.modal}>
                    <div className={styles.topBar}>
                        <div className={styles.topBarLeft}>
                            <h3 className={styles.titleBadge}>Tutorial Builder (.mket)</h3>
                            <span
                                className={styles.subMeta}
                                title={headerLessonTitle}
                            >
                                {headerLessonTitle} ({steps.length} pages)
                            </span>
                            <button
                                className={classNames(styles.topBtn, showInfo ? styles.topBtnActive : null)}
                                type="button"
                                onClick={this.handleToggleInfo}
                            >
                                {showInfo ? 'Hide Info' : 'Edit Info'}
                            </button>
                        </div>
                        <div className={styles.topActions}>
                            <button
                                className={styles.topBtn}
                                type="button"
                                onClick={this.handleNewTutorial}
                            >
                                + New
                            </button>
                            <button
                                className={classNames(styles.topBtn, showSavedDrawer ? styles.topBtnActive : null)}
                                type="button"
                                onClick={this.handleToggleDrawer}
                            >
                                My Tutorials ({customTutorials.length})
                            </button>
                            <button
                                className={styles.topBtn}
                                type="button"
                                onClick={this.handleImportArchive}
                            >
                                Import (.mket / .zip)
                            </button>
                            <button
                                className={styles.topBtn}
                                disabled={busy}
                                type="button"
                                onClick={this.handleExportMket}
                            >
                                Export .mket
                            </button>
                            <button
                                className={styles.saveApplyBtn}
                                disabled={busy}
                                type="button"
                                onClick={this.handleSaveAndApply}
                            >
                                {busy ? 'Working...' : 'Save & Apply'}
                            </button>
                            <button
                                className={styles.closeBtn}
                                type="button"
                                onClick={this.props.onClose}
                            >
                                &times;
                            </button>
                        </div>
                    </div>

                    {statusMessage ? (
                        <div
                            className={classNames(
                                styles.statusBar,
                                statusType === 'success' ? styles.statusSuccess : null,
                                statusType === 'error' ? styles.statusError : null,
                                statusType === 'info' ? styles.statusInfo : null
                            )}
                        >
                            <span>{statusMessage}</span>
                        </div>
                    ) : null}

                    {showSavedDrawer ? this.renderSavedDrawer() : null}
                    {showInfo ? this.renderInfoPanel() : null}

                    <div className={styles.workspace}>
                        <div className={styles.pagesCol}>
                            <div className={styles.colHeader}>
                                <span>Pages ({steps.length})</span>
                            </div>
                            <div className={styles.pagesList}>
                                {steps.map((step, idx) => {
                                    const stepLabel = pickLocalizedField(step.title, locale) ||
                                        `Page ${idx + 1}`;
                                    return (
                                        <div
                                            className={classNames(
                                                styles.pageItem,
                                                idx === safeIndex ? styles.pageItemActive : null
                                            )}
                                            data-index={idx}
                                            key={`page-${idx}`}
                                            onClick={this.handleSelectStep}
                                        >
                                            <div
                                                className={styles.pageItemTitle}
                                                title={stepLabel}
                                            >
                                                {idx + 1}. {stepLabel}
                                            </div>
                                            <div className={styles.pageItemMeta}>
                                                <div className={styles.pageBadges}>
                                                    {buildStepImageBadge(step) ? (
                                                        <span className={styles.miniBadge}>
                                                            {buildStepImageBadge(step)}
                                                        </span>
                                                    ) : null}
                                                    {step.code ? (
                                                        <span className={styles.miniBadge}>CODE</span>
                                                    ) : null}
                                                    {step.sampleProject ? (
                                                        <span className={styles.miniBadge}>.mkeb</span>
                                                    ) : null}
                                                    {Array.isArray(step.deckIds) && step.deckIds.length > 0 ? (
                                                        <span className={styles.miniBadge}>LINK</span>
                                                    ) : null}
                                                </div>
                                                <div className={styles.pageControls}>
                                                    <button
                                                        className={styles.iconAction}
                                                        data-index={idx}
                                                        disabled={idx === 0}
                                                        title="Move Up"
                                                        type="button"
                                                        onClick={this.handleMoveStepUp}
                                                    >
                                                        &uarr;
                                                    </button>
                                                    <button
                                                        className={styles.iconAction}
                                                        data-index={idx}
                                                        disabled={idx === steps.length - 1}
                                                        title="Move Down"
                                                        type="button"
                                                        onClick={this.handleMoveStepDown}
                                                    >
                                                        &darr;
                                                    </button>
                                                    <button
                                                        className={styles.iconAction}
                                                        data-index={idx}
                                                        title="Duplicate Page"
                                                        type="button"
                                                        onClick={this.handleDuplicateStep}
                                                    >
                                                        &#x2398;
                                                    </button>
                                                    <button
                                                        className={styles.iconAction}
                                                        data-index={idx}
                                                        disabled={steps.length <= 1}
                                                        title="Delete Page"
                                                        type="button"
                                                        onClick={this.handleDeleteStep}
                                                    >
                                                        &times;
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                            <div className={styles.pagesFooter}>
                                <button
                                    className={styles.addPageBtn}
                                    type="button"
                                    onClick={this.handleAddStep}
                                >
                                    + Add Page
                                </button>
                            </div>
                        </div>

                        <div className={styles.editorCol}>
                            <div className={styles.twoColFields}>
                                <div className={styles.fieldGroup}>
                                    <label className={styles.fieldLabel}>
                                        Step {safeIndex + 1} Title (Vietnamese)
                                    </label>
                                    <input
                                        className={styles.input}
                                        data-field="title"
                                        data-lang="vi"
                                        type="text"
                                        value={(activeStep.title && activeStep.title.vi) || ''}
                                        onChange={this.handleStepLocalizedChange}
                                    />
                                </div>
                                <div className={styles.fieldGroup}>
                                    <label className={styles.fieldLabel}>
                                        Step {safeIndex + 1} Title (English)
                                    </label>
                                    <input
                                        className={styles.input}
                                        data-field="title"
                                        data-lang="en"
                                        type="text"
                                        value={(activeStep.title && activeStep.title.en) || ''}
                                        onChange={this.handleStepLocalizedChange}
                                    />
                                </div>
                            </div>

                            <div className={styles.twoColFields}>
                                <div className={styles.fieldGroup}>
                                    <label className={styles.fieldLabel}>Instruction (Vietnamese)</label>
                                    <textarea
                                        className={styles.textarea}
                                        data-field="description"
                                        data-lang="vi"
                                        rows={3}
                                        value={(activeStep.description && activeStep.description.vi) || ''}
                                        onChange={this.handleStepLocalizedChange}
                                    />
                                </div>
                                <div className={styles.fieldGroup}>
                                    <label className={styles.fieldLabel}>Instruction (English)</label>
                                    <textarea
                                        className={styles.textarea}
                                        data-field="description"
                                        data-lang="en"
                                        rows={3}
                                        value={(activeStep.description && activeStep.description.en) || ''}
                                        onChange={this.handleStepLocalizedChange}
                                    />
                                </div>
                            </div>

                            <div className={styles.fieldGroup}>
                                <div className={styles.imageHeaderRow}>
                                    <label className={styles.fieldLabel}>
                                        Step Illustration Image
                                        {stepImageLang === 'all' ? '' : ` (${stepImageLang.toUpperCase()})`}
                                    </label>
                                    {this.renderImageLangControls('step', stepImageLang, stepImgState)}
                                </div>
                                <div className={styles.assetRow}>
                                    <button
                                        className={styles.smallBtn}
                                        type="button"
                                        onClick={this.handlePickStepImage}
                                    >
                                        + Choose Image
                                    </button>
                                    <button
                                        className={classNames(styles.smallBtn, styles.smallBtnPrimary)}
                                        type="button"
                                        onClick={this.handleCaptureStepBlocks}
                                    >
                                        Capture All Blocks
                                    </button>
                                    <button
                                        className={classNames(styles.smallBtn, styles.smallBtnPrimary)}
                                        type="button"
                                        onClick={this.handleOpenStepBlockPicker}
                                    >
                                        Select Blocks...
                                    </button>
                                    <button
                                        className={classNames(styles.smallBtn, styles.smallBtnPurple)}
                                        title="Create animated GIF from images or block captures"
                                        type="button"
                                        onClick={this.handleOpenStepGifMaker}
                                    >
                                        {stepImgState.gifProject &&
                                            stepImgState.gifProject.frames &&
                                            stepImgState.gifProject.frames.length > 0 ?
                                            'Edit GIF...' :
                                            'Create GIF...'}
                                    </button>
                                    <button
                                        className={styles.smallBtn}
                                        title="Reuse a GIF already created in Cover, another step, or My GIF Library"
                                        type="button"
                                        onClick={this.handleOpenStepReuseGif}
                                    >
                                        Reuse GIF...
                                    </button>
                                    {stepImgState.dataUri ? (
                                        <button
                                            className={classNames(styles.smallBtn, styles.smallBtnDanger)}
                                            type="button"
                                            onClick={this.handleClearStepImage}
                                        >
                                            Clear Image
                                        </button>
                                    ) : null}
                                </div>
                                {stepImgState.dataUri ? (
                                    <div className={styles.previewImageBox}>
                                        <img
                                            alt={`Step ${safeIndex + 1}`}
                                            src={stepImgState.dataUri}
                                        />
                                    </div>
                                ) : null}
                            </div>

                            <div className={styles.fieldGroup}>
                                <div className={styles.previewHeaderRow}>
                                    <label className={styles.fieldLabel}>Code Snippet (Optional)</label>
                                    <select
                                        className={styles.select}
                                        data-field="codeLanguage"
                                        style={{width: '150px'}}
                                        value={activeStep.codeLanguage || 'cpp'}
                                        onChange={this.handleStepFieldChange}
                                    >
                                        <option value="cpp">Arduino C++</option>
                                        <option value="python">MicroPython</option>
                                        <option value="javascript">JavaScript</option>
                                        <option value="text">Plain Text</option>
                                    </select>
                                </div>
                                <textarea
                                    className={classNames(styles.textarea, styles.codeTextarea)}
                                    data-field="code"
                                    placeholder="// Optional code snippet displayed with Copy button..."
                                    rows={4}
                                    value={activeStep.code || ''}
                                    onChange={this.handleStepFieldChange}
                                />
                            </div>

                            <div className={styles.fieldGroup}>
                                <label className={styles.fieldLabel}>
                                    Step-Specific Sample Project (.mkeb Override)
                                </label>
                                <div className={styles.assetRow}>
                                    <button
                                        className={classNames(styles.smallBtn, styles.smallBtnGreen)}
                                        type="button"
                                        onClick={this.handleUseOpenProjectStep}
                                    >
                                        Use Open Workspace (.mkeb)
                                    </button>
                                    <button
                                        className={classNames(styles.smallBtn, styles.smallBtnPrimary)}
                                        type="button"
                                        onClick={this.handleBrowseProjectStep}
                                    >
                                        Browse .mkeb / .ob...
                                    </button>
                                    {activeStep.sampleProject ? (
                                        <React.Fragment>
                                            <span className={styles.projectChip}>
                                                {activeStep.sampleProject.fileName}
                                            </span>
                                            <button
                                                className={classNames(styles.smallBtn, styles.smallBtnDanger)}
                                                type="button"
                                                onClick={this.handleClearStepProject}
                                            >
                                                Clear
                                            </button>
                                        </React.Fragment>
                                    ) : (
                                        <span className={styles.savedItemSub}>
                                            {draft.sampleProject ?
                                                `Inheriting default: ${draft.sampleProject.fileName}` :
                                                'Optional — attach a different .mkeb just for this page'}
                                        </span>
                                    )}
                                </div>
                            </div>

                            <div className={styles.fieldGroup}>
                                <label className={styles.fieldLabel}>
                                    Next / Related Tutorials (deckIds &mdash; shown as clickable cards on this page)
                                </label>
                                <div className={styles.linkedBox}>
                                    {availableLinks.length > 0 ? (
                                        <div className={styles.linkedChipsGrid}>
                                            {availableLinks.map(linkItem => {
                                                const isPicked = activeDeckIds.includes(linkItem.id);
                                                const linkTitle = pickLocalizedField(linkItem.name, locale) ||
                                                    linkItem.id;
                                                return (
                                                    <button
                                                        className={classNames(
                                                            styles.linkedChip,
                                                            isPicked ? styles.linkedChipSelected : null
                                                        )}
                                                        data-id={linkItem.id}
                                                        key={linkItem.id}
                                                        title={`${linkTitle} (${linkItem.id})`}
                                                        type="button"
                                                        onClick={this.handleToggleStepDeckId}
                                                    >
                                                        {isPicked ? '✓ ' : '+ '}{linkTitle}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    ) : null}
                                    <input
                                        className={styles.input}
                                        placeholder="Linked tutorial IDs (comma-separated, e.g. lesson-2, motor-demo)"
                                        type="text"
                                        value={activeDeckIds.join(', ')}
                                        onChange={this.handleStepDeckIdsTextChange}
                                    />
                                </div>
                            </div>
                        </div>

                        <div className={styles.previewCol}>
                            <div className={styles.previewHeaderRow}>
                                <span>Live Student Card Preview</span>
                                <div className={styles.langToggle}>
                                    <button
                                        className={classNames(
                                            styles.langBtn,
                                            previewLang === 'vi' ? styles.langBtnActive : null
                                        )}
                                        type="button"
                                        onClick={this.handlePreviewLangVi}
                                    >
                                        VI
                                    </button>
                                    <button
                                        className={classNames(
                                            styles.langBtn,
                                            previewLang === 'en' ? styles.langBtnActive : null
                                        )}
                                        type="button"
                                        onClick={this.handlePreviewLangEn}
                                    >
                                        EN
                                    </button>
                                </div>
                            </div>

                            <div className={styles.liveCard}>
                                <div className={styles.liveCardBar}>
                                    <div className={styles.liveCardBarLeft}>
                                        <span className={styles.liveCardPill}>All</span>
                                        <span className={styles.liveCardPill}>
                                            {safeIndex + 1} / {steps.length}
                                        </span>
                                    </div>
                                    {effectiveSample ? (
                                        <span className={styles.liveSampleTag}>
                                            Load Sample (.mkeb)
                                        </span>
                                    ) : null}
                                </div>
                                <div className={styles.liveCardBody}>
                                    <h4 className={styles.liveCardTitle}>{previewTitle}</h4>
                                    {previewImg ? (
                                        <div className={styles.liveCardImg}>
                                            <img
                                                alt={previewTitle}
                                                src={previewImg}
                                            />
                                        </div>
                                    ) : null}
                                    {previewDesc ? (
                                        <p className={styles.liveCardDesc}>{previewDesc}</p>
                                    ) : null}
                                    {previewCode ? (
                                        <div className={styles.liveCardCodeWrap}>
                                            <div className={styles.liveCardCodeHead}>
                                                {previewCodeLang} &bull; Copy
                                            </div>
                                            <pre className={styles.liveCardCodePre}>{previewCode}</pre>
                                        </div>
                                    ) : null}
                                    {activeDeckIds.length > 0 ? (
                                        <div className={styles.liveLinksRow}>
                                            {activeDeckIds.map(linkId => {
                                                const linked = availableLinkMap.get(linkId);
                                                const linkedLabel = linked ?
                                                    (pickLocalizedField(linked.name, previewLang) || linkId) :
                                                    linkId;
                                                return (
                                                    <div
                                                        className={styles.liveLinkCard}
                                                        key={linkId}
                                                    >
                                                        {linked && linked.img ? (
                                                            <img
                                                                alt={linkedLabel}
                                                                className={styles.liveLinkThumb}
                                                                src={linked.img}
                                                            />
                                                        ) : null}
                                                        <span className={styles.liveLinkTitle}>
                                                            {linkedLabel}
                                                        </span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : null}
                                </div>
                                <div className={styles.liveCardNav}>
                                    <button
                                        className={styles.smallBtn}
                                        disabled={safeIndex <= 0}
                                        type="button"
                                        onClick={this.handlePreviewPrev}
                                    >
                                        Prev
                                    </button>
                                    <div className={styles.stepDots}>
                                        {steps.map((_, idx) => (
                                            <span
                                                className={classNames(
                                                    styles.stepDot,
                                                    idx === safeIndex ? styles.stepDotActive : null
                                                )}
                                                key={`dot-${idx}`}
                                            />
                                        ))}
                                    </div>
                                    <button
                                        className={classNames(styles.smallBtn, styles.smallBtnPrimary)}
                                        disabled={safeIndex >= steps.length - 1}
                                        type="button"
                                        onClick={this.handlePreviewNext}
                                    >
                                        Next
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <BlockCapturePickerModal
                    deviceLabel={this.props.deviceLabel || this.props.defaultDeviceId}
                    visible={Boolean(blockPickerTarget)}
                    vm={this.props.vm}
                    onApply={this.handleBlockPickerApply}
                    onClose={this.handleBlockPickerClose}
                />
                <GifMakerModal
                    defaultTitle={
                        gifMakerTarget === 'cover' ?
                            (pickLocalizedField(draft.name, locale) || draft.id) :
                            (pickLocalizedField(activeStep.title, locale) || draft.id)
                    }
                    deviceLabel={this.props.deviceLabel || this.props.defaultDeviceId}
                    initialGifProject={
                        reuseDraftOverride ?
                            reuseDraftOverride.gifProject :
                            activeGifSourceState.gifProject
                    }
                    initialImageDataUri={
                        reuseDraftOverride ?
                            reuseDraftOverride.gifDataUri :
                            activeGifSourceState.dataUri
                    }
                    tutorialGifSources={this.collectTutorialGifSources()}
                    visible={Boolean(gifMakerTarget)}
                    vm={this.props.vm}
                    onApply={this.handleGifMakerApply}
                    onClose={this.handleGifMakerClose}
                />
                {this.renderReuseGifModal()}
            </div>
        );
    }
}

TutorialBuilderModal.propTypes = {
    customTutorials: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string
    })),
    defaultDeviceId: PropTypes.string,
    deviceLabel: PropTypes.string,
    editingTutorialId: PropTypes.string,
    initialDraft: PropTypes.shape({
        id: PropTypes.string
    }),
    locale: PropTypes.string,
    onClose: PropTypes.func.isRequired,
    onSaved: PropTypes.func,
    onlineTutorials: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string
    })),
    projectTitle: PropTypes.string,
    visible: PropTypes.bool,
    vm: PropTypes.instanceOf(VM)
};

TutorialBuilderModal.defaultProps = {
    customTutorials: [],
    defaultDeviceId: '',
    deviceLabel: '',
    editingTutorialId: '',
    locale: 'en',
    onlineTutorials: [],
    projectTitle: '',
    visible: false
};

export default createAddonSlotComponent('TutorialBuilderModal', TutorialBuilderModal);
