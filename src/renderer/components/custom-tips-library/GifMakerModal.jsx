import {ipcRenderer} from 'electron';
import bindAll from 'lodash.bindall';
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';
import VM from 'openblock-vm';

import {encodeFramesToGifBytes} from '../../../common/gifEncoder';
import {
    buildGifTimeline,
    clampDurationMs,
    normalizeFrameCursor,
    normalizeGifProject,
    resolveInheritedImageIndices
} from '../../../common/gifMotion';
import {captureWorkspaceVisual} from '../../blockExportUtils';
import {arrayBufferToBase64} from '../../onlineTutorialsRuntime';
import BlockCapturePickerModal from './BlockCapturePickerModal.jsx';
import {renderGifFrameOnCanvas} from './gifCanvasRenderer';
import styles from './GifMakerModal.css';

const CURSOR_MODE_OPTIONS = [
    {value: 'none', label: 'None'},
    {value: 'pointer', label: 'Pointer'},
    {value: 'click', label: 'Click Ripple'},
    {value: 'highlight', label: 'Highlight'}
];

const EFFECT_TYPE_OPTIONS = [
    {value: 'move', label: 'Move Cursor'},
    {value: 'click', label: 'Click Ripple'},
    {value: 'highlight', label: 'Highlight'}
];

const ROW_DURATION_OPTIONS = [
    {value: 300, label: '0.3s'},
    {value: 450, label: '0.45s'},
    {value: 600, label: '0.6s'},
    {value: 800, label: '0.8s'},
    {value: 1000, label: '1.0s'},
    {value: 1200, label: '1.2s'},
    {value: 1600, label: '1.6s'},
    {value: 2200, label: '2.2s'},
    {value: 3000, label: '3.0s'}
];

/**
 * Load an Image element from a Data URI to obtain natural pixel dimensions.
 * @param {string} dataUri - base64 image URI.
 * @returns {Promise.<{img: Image, width: number, height: number}>} loaded image descriptor.
 */
const loadImageElement = dataUri => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
        const width = Math.max(1, img.naturalWidth || img.width || 1);
        const height = Math.max(1, img.naturalHeight || img.height || 1);
        resolve({img, width, height});
    };
    img.onerror = () => reject(new Error('Unable to decode selected image.'));
    img.src = dataUri;
});

/**
 * Find an active Blockly block canvas element in the currently displayed workspace.
 * @returns {?SVGElement} `.blocklyBlockCanvas` element or null.
 */
const findActiveBlockCanvas = () => {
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
                // Skip hidden SVG canvas.
            }
        }
    }
    return null;
};

class GifMakerModal extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleAddDiskImages',
            'handleCaptureAllFrame',
            'handleOpenBlockPicker',
            'handleBlockPickerApply',
            'handleBlockPickerClose',
            'handleToggleReuseDrawer',
            'handleApplyReuseSource',
            'handleDeleteSavedGif',
            'handleAddEffectStep',
            'handleSelectFrameRow',
            'handleMoveFrameUp',
            'handleMoveFrameDown',
            'handleDuplicateFrame',
            'handleDeleteFrame',
            'handleClearFrames',
            'handleRowDurationChange',
            'handleStopPropagation',
            'handleDelayChange',
            'handleMaxWidthChange',
            'handleBgModeChange',
            'handleAlignModeChange',
            'handleCursorModeClick',
            'handleEffectTypeClick',
            'handleSmoothToggle',
            'handleTogglePreviewPlay',
            'handleCanvasClick',
            'handleExportGifFile',
            'handleOpenSaveTemplate',
            'handleSaveTemplateNameChange',
            'handleConfirmSaveToLibrary',
            'handleCancelSaveTemplate',
            'handleGenerateGif',
            'handleClose',
            'setPreviewCanvasRef'
        ]);
        this.state = {
            frames: [],
            selectedFrameIndex: 0,
            timelineStepIndex: 0,
            isPlayingPreview: true,
            smoothMotion: true,
            frameDelayMs: 900,
            maxWidth: 680,
            bgMode: 'white',
            alignMode: 'top-center',
            blockPickerOpen: false,
            showReuseDrawer: false,
            savedLibraryGifs: [],
            showSaveTemplateBar: false,
            templateName: '',
            generating: false,
            notice: '',
            error: ''
        };
        this._previewTimer = null;
        this._frameSeq = 1;
        this._previewCanvas = null;
        this._imageCache = new Map();
    }

    componentDidMount () {
        if (this.props.visible) {
            this.initFromProps();
        }
    }

    componentDidUpdate (prevProps, prevState) {
        if (this.props.visible && !prevProps.visible) {
            this.initFromProps();
            return;
        }
        if (!this.props.visible && prevProps.visible) {
            this.stopPreviewTimer();
            return;
        }
        if (!this.props.visible) {
            return;
        }

        if (
            prevState.isPlayingPreview !== this.state.isPlayingPreview ||
            prevState.frames !== this.state.frames ||
            prevState.frameDelayMs !== this.state.frameDelayMs ||
            prevState.smoothMotion !== this.state.smoothMotion
        ) {
            this.scheduleNextPreviewTick();
        }
        this.paintPreviewCanvas();
    }

    componentWillUnmount () {
        this.stopPreviewTimer();
        this._imageCache.clear();
    }

    setPreviewCanvasRef (el) {
        this._previewCanvas = el;
        if (el) {
            this.paintPreviewCanvas();
        }
    }

    stopPreviewTimer () {
        if (this._previewTimer) {
            clearTimeout(this._previewTimer);
            this._previewTimer = null;
        }
    }

    scheduleNextPreviewTick () {
        this.stopPreviewTimer();
        if (!this.props.visible || !this.state.isPlayingPreview || this.state.frames.length === 0) {
            return;
        }
        const timeline = buildGifTimeline(this.state.frames, {
            frameDelayMs: this.state.frameDelayMs,
            smoothMotion: this.state.smoothMotion
        });
        if (timeline.length <= 1) {
            return;
        }
        const safeStep = this.state.timelineStepIndex % timeline.length;
        const current = timeline[safeStep];
        const waitMs = Math.max(40, (current && current.delayMs) || 900);

        this._previewTimer = setTimeout(() => {
            this.setState(prev => {
                const nextTimeline = buildGifTimeline(prev.frames, {
                    frameDelayMs: prev.frameDelayMs,
                    smoothMotion: prev.smoothMotion
                });
                const len = Math.max(1, nextTimeline.length);
                return {timelineStepIndex: (prev.timelineStepIndex + 1) % len};
            }, () => {
                this.scheduleNextPreviewTick();
            });
        }, waitMs);
    }

    async ensureImageCached (dataUri) {
        if (!dataUri) {
            return null;
        }
        if (this._imageCache.has(dataUri)) {
            return this._imageCache.get(dataUri);
        }
        const loaded = await loadImageElement(dataUri);
        this._imageCache.set(dataUri, loaded);
        return loaded;
    }

    async refreshSavedLibrary () {
        try {
            const res = await ipcRenderer.invoke('custom-gifs:list');
            if (res && res.ok && Array.isArray(res.gifs)) {
                this.setState({savedLibraryGifs: res.gifs});
            }
        } catch (err) {
            // Ignore transient read failures.
        }
    }

    async hydrateProjectIntoEditor (rawProject, fallbackUri) {
        const seedFrames = [];
        let nextDelay = 900;
        let nextMaxWidth = 680;
        let nextBgMode = 'white';
        let nextAlignMode = 'top-center';
        let nextSmooth = true;

        const existingProject = normalizeGifProject(rawProject);
        if (existingProject && existingProject.frames.length > 0) {
            nextDelay = existingProject.settings.frameDelayMs;
            nextMaxWidth = existingProject.settings.maxWidth;
            nextBgMode = existingProject.settings.bgMode;
            nextAlignMode = existingProject.settings.alignMode;
            nextSmooth = existingProject.settings.smoothMotion;

            for (let i = 0; i < existingProject.frames.length; i++) {
                const item = existingProject.frames[i];
                if (!item) {
                    continue;
                }
                if (item.type === 'effect') {
                    seedFrames.push({
                        uid: `frame-${this._frameSeq++}`,
                        type: 'effect',
                        effectType: item.effectType,
                        name: item.name,
                        durationMs: clampDurationMs(item.durationMs, 600),
                        cursor: normalizeFrameCursor(item.cursor)
                    });
                    continue;
                }
                if (!item.dataUri) {
                    continue;
                }
                try {
                    const loaded = await this.ensureImageCached(item.dataUri);
                    seedFrames.push({
                        uid: `frame-${this._frameSeq++}`,
                        type: 'image',
                        name: item.name || `Frame ${i + 1}`,
                        dataUri: item.dataUri,
                        width: loaded.width,
                        height: loaded.height,
                        durationMs: clampDurationMs(item.durationMs, nextDelay),
                        cursor: normalizeFrameCursor(item.cursor)
                    });
                } catch (err) {
                    // Skip broken image frame.
                }
            }
        }

        if (seedFrames.length === 0 && fallbackUri &&
            fallbackUri.startsWith('data:image/') && !fallbackUri.startsWith('data:image/gif')) {
            try {
                const loaded = await this.ensureImageCached(fallbackUri);
                seedFrames.push({
                    uid: `frame-${this._frameSeq++}`,
                    type: 'image',
                    name: 'Current image',
                    dataUri: fallbackUri,
                    width: loaded.width,
                    height: loaded.height,
                    durationMs: nextDelay,
                    cursor: {mode: 'none', x: 0.5, y: 0.5}
                });
            } catch (err) {
                // Ignore invalid initial image.
            }
        }

        this.setState({
            frames: seedFrames,
            selectedFrameIndex: 0,
            timelineStepIndex: 0,
            isPlayingPreview: true,
            frameDelayMs: nextDelay,
            maxWidth: nextMaxWidth,
            bgMode: nextBgMode,
            alignMode: nextAlignMode,
            smoothMotion: nextSmooth,
            showReuseDrawer: false,
            showSaveTemplateBar: false,
            templateName: this.props.defaultTitle || '',
            blockPickerOpen: false,
            generating: false,
            notice: '',
            error: ''
        }, () => {
            this.scheduleNextPreviewTick();
            this.paintPreviewCanvas();
        });
    }

    initFromProps () {
        this.hydrateProjectIntoEditor(
            this.props.initialGifProject,
            String(this.props.initialImageDataUri || '').trim()
        );
        this.refreshSavedLibrary();
    }

    async paintPreviewCanvas () {
        const canvas = this._previewCanvas;
        const {
            frames,
            selectedFrameIndex,
            timelineStepIndex,
            isPlayingPreview,
            frameDelayMs,
            smoothMotion,
            bgMode,
            alignMode
        } = this.state;
        if (!canvas || frames.length === 0) {
            return;
        }

        const dims = this.computeOutputDimensions();
        if (!dims.width || !dims.height) {
            return;
        }
        if (canvas.width !== dims.width || canvas.height !== dims.height) {
            canvas.width = dims.width;
            canvas.height = dims.height;
        }

        const inheritedIndices = resolveInheritedImageIndices(frames);
        let targetImageIdx = inheritedIndices[Math.max(0, Math.min(selectedFrameIndex, frames.length - 1))];
        let overlayCursor = null;

        if (isPlayingPreview) {
            const timeline = buildGifTimeline(frames, {frameDelayMs, smoothMotion});
            if (timeline.length > 0) {
                const step = timeline[timelineStepIndex % timeline.length];
                targetImageIdx = Math.max(0, Math.min(step.baseIndex, frames.length - 1));
                overlayCursor = step.cursor;
            }
        } else {
            const safeIdx = Math.max(0, Math.min(selectedFrameIndex, frames.length - 1));
            const activeItem = frames[safeIdx];
            const cur = normalizeFrameCursor(activeItem && activeItem.cursor);
            if (cur.mode !== 'none') {
                overlayCursor = Object.assign({}, cur, {
                    ripplePhase: cur.mode === 'click' ? 0.55 : 0,
                    highlightPulse: cur.mode === 'highlight' ? 0.65 : 0
                });
            }
        }

        const frame = frames[targetImageIdx];
        if (!frame || !frame.dataUri) {
            return;
        }
        try {
            const loaded = await this.ensureImageCached(frame.dataUri);
            const ctx = canvas.getContext('2d');
            if (!ctx || !loaded) {
                return;
            }
            renderGifFrameOnCanvas(ctx, dims.width, dims.height, loaded.img, loaded.width, loaded.height, {
                bgMode,
                alignMode,
                cursor: overlayCursor
            });
        } catch (err) {
            // Ignore transient decode issue during rapid edits.
        }
    }

    async appendImagesList (entries) {
        const added = [];
        for (let i = 0; i < entries.length; i++) {
            const entry = entries[i];
            if (!entry || !entry.dataUri) {
                continue;
            }
            try {
                const loaded = await this.ensureImageCached(entry.dataUri);
                added.push({
                    uid: `frame-${this._frameSeq++}`,
                    type: 'image',
                    name: entry.name || `Frame ${this._frameSeq}`,
                    dataUri: entry.dataUri,
                    width: loaded.width,
                    height: loaded.height,
                    durationMs: this.state.frameDelayMs || 900,
                    cursor: {mode: 'none', x: 0.5, y: 0.5}
                });
            } catch (err) {
                // Skip unreadable image.
            }
        }
        if (added.length > 0) {
            this.setState(prev => ({
                frames: prev.frames.concat(added),
                selectedFrameIndex: prev.frames.length,
                error: '',
                notice: ''
            }));
        }
    }

    async handleAddDiskImages () {
        const res = await ipcRenderer.invoke('custom-tutorials:pick-images');
        if (!res || res.canceled) {
            return;
        }
        if (res.images && res.images.length > 0) {
            await this.appendImagesList(res.images.map(item => ({
                name: item.fileName,
                dataUri: item.dataUri
            })));
        }
        if (res.skipped && res.skipped.length > 0) {
            this.setState({error: `Skipped: ${res.skipped.join('; ')}`});
        } else if (!res.ok && res.error) {
            this.setState({error: res.error});
        }
    }

    async handleCaptureAllFrame () {
        const canvas = findActiveBlockCanvas();
        if (!canvas) {
            this.setState({error: 'No visible blocks found in active workspace.'});
            return;
        }
        try {
            const captured = await captureWorkspaceVisual(canvas, {});
            if (captured && captured.pngDataUri) {
                await this.appendImagesList([{
                    name: `Workspace blocks #${this.state.frames.length + 1}`,
                    dataUri: captured.pngDataUri
                }]);
            }
        } catch (err) {
            this.setState({error: err.message || 'Failed to capture workspace blocks.'});
        }
    }

    handleOpenBlockPicker () {
        this.setState({blockPickerOpen: true, error: '', notice: ''});
    }

    async handleBlockPickerApply (pngDataUri) {
        this.setState({blockPickerOpen: false});
        if (pngDataUri) {
            await this.appendImagesList([{
                name: `Selected blocks #${this.state.frames.length + 1}`,
                dataUri: pngDataUri
            }]);
        }
    }

    handleBlockPickerClose () {
        this.setState({blockPickerOpen: false});
    }

    handleToggleReuseDrawer () {
        this.setState(prev => ({
            showReuseDrawer: !prev.showReuseDrawer
        }), () => {
            if (this.state.showReuseDrawer) {
                this.refreshSavedLibrary();
            }
        });
    }

    async handleApplyReuseSource (event) {
        const sourceKind = event.currentTarget.dataset.kind;
        const sourceKey = event.currentTarget.dataset.key;
        let picked = null;
        if (sourceKind === 'tutorial') {
            const list = Array.isArray(this.props.tutorialGifSources) ? this.props.tutorialGifSources : [];
            picked = list.find(item => item.key === sourceKey) || null;
        } else {
            picked = this.state.savedLibraryGifs.find(item => item.id === sourceKey) || null;
        }
        if (!picked) {
            return;
        }
        if (picked.gifProject) {
            await this.hydrateProjectIntoEditor(picked.gifProject, picked.gifDataUri);
            this.setState({notice: `Loaded "${picked.name || picked.label}" into timeline.`});
            return;
        }
        if (picked.gifDataUri) {
            await this.appendImagesList([{
                name: picked.name || picked.label || 'GIF',
                dataUri: picked.gifDataUri
            }]);
            this.setState({showReuseDrawer: false});
        }
    }

    async handleDeleteSavedGif (event) {
        event.stopPropagation();
        const gifId = event.currentTarget.dataset.id;
        if (!gifId) {
            return;
        }
        await ipcRenderer.invoke('custom-gifs:delete', gifId);
        await this.refreshSavedLibrary();
    }

    handleAddEffectStep (event) {
        const effType = event.currentTarget.dataset.effect || 'click';
        this.stopPreviewTimer();
        this.setState(prev => {
            const hasImage = prev.frames.some(item => item.type !== 'effect');
            if (!hasImage) {
                return {error: 'Add at least 1 Image Slide before adding mouse effects.'};
            }
            const safeIdx = Math.max(0, Math.min(prev.selectedFrameIndex, prev.frames.length - 1));
            const anchor = prev.frames[safeIdx];
            const anchorCursor = normalizeFrameCursor(anchor && anchor.cursor);
            const startX = anchorCursor.mode === 'none' ? 0.5 : anchorCursor.x;
            const startY = anchorCursor.mode === 'none' ? 0.5 : anchorCursor.y;
            const mappedMode = effType === 'move' ? 'pointer' : effType;
            const defaultMs = effType === 'highlight' ? 800 : (effType === 'move' ? 450 : 600);
            const label = effType === 'move' ?
                'Move Cursor' :
                (effType === 'highlight' ? 'Highlight Area' : 'Click Ripple');

            const newStep = {
                uid: `frame-${this._frameSeq++}`,
                type: 'effect',
                effectType: effType,
                name: label,
                durationMs: defaultMs,
                cursor: {mode: mappedMode, x: startX, y: startY}
            };

            const nextFrames = prev.frames.slice();
            nextFrames.splice(safeIdx + 1, 0, newStep);
            return {
                frames: nextFrames,
                selectedFrameIndex: safeIdx + 1,
                isPlayingPreview: false,
                error: '',
                notice: `Added "${label}" step — click preview image to place its target point.`
            };
        });
    }

    handleSelectFrameRow (event) {
        const idx = parseInt(event.currentTarget.dataset.index, 10);
        if (!Number.isNaN(idx)) {
            this.stopPreviewTimer();
            this.setState({
                selectedFrameIndex: idx,
                isPlayingPreview: false
            });
        }
    }

    handleMoveFrameUp (event) {
        event.stopPropagation();
        const idx = parseInt(event.currentTarget.dataset.index, 10);
        if (Number.isNaN(idx) || idx <= 0) {
            return;
        }
        this.setState(prev => {
            const next = prev.frames.slice();
            const moved = next[idx];
            next[idx] = next[idx - 1];
            next[idx - 1] = moved;
            return {frames: next, selectedFrameIndex: idx - 1};
        });
    }

    handleMoveFrameDown (event) {
        event.stopPropagation();
        const idx = parseInt(event.currentTarget.dataset.index, 10);
        this.setState(prev => {
            if (Number.isNaN(idx) || idx >= prev.frames.length - 1) {
                return null;
            }
            const next = prev.frames.slice();
            const moved = next[idx];
            next[idx] = next[idx + 1];
            next[idx + 1] = moved;
            return {frames: next, selectedFrameIndex: idx + 1};
        });
    }

    handleDuplicateFrame (event) {
        event.stopPropagation();
        const idx = parseInt(event.currentTarget.dataset.index, 10);
        this.setState(prev => {
            const src = prev.frames[idx];
            if (!src) {
                return null;
            }
            const copy = Object.assign({}, src, {
                uid: `frame-${this._frameSeq++}`,
                name: `${src.name} (copy)`,
                cursor: Object.assign({}, normalizeFrameCursor(src.cursor))
            });
            const next = prev.frames.slice();
            next.splice(idx + 1, 0, copy);
            return {frames: next, selectedFrameIndex: idx + 1};
        });
    }

    handleDeleteFrame (event) {
        event.stopPropagation();
        const idx = parseInt(event.currentTarget.dataset.index, 10);
        this.setState(prev => {
            const next = prev.frames.filter((_, i) => i !== idx);
            const nextSelected = next.length > 0 ? Math.min(prev.selectedFrameIndex, next.length - 1) : 0;
            return {
                frames: next,
                selectedFrameIndex: nextSelected,
                timelineStepIndex: 0
            };
        });
    }

    handleClearFrames () {
        this.stopPreviewTimer();
        this.setState({
            frames: [],
            selectedFrameIndex: 0,
            timelineStepIndex: 0,
            error: '',
            notice: ''
        });
    }

    handleStopPropagation (event) {
        event.stopPropagation();
    }

    handleRowDurationChange (event) {
        event.stopPropagation();
        const idx = parseInt(event.currentTarget.dataset.index, 10);
        const val = parseInt(event.currentTarget.value, 10);
        if (Number.isNaN(idx) || Number.isNaN(val)) {
            return;
        }
        this.setState(prev => {
            const target = prev.frames[idx];
            if (!target) {
                return null;
            }
            const nextFrames = prev.frames.slice();
            nextFrames[idx] = Object.assign({}, target, {
                durationMs: clampDurationMs(val, 900)
            });
            return {frames: nextFrames};
        });
    }

    handleDelayChange (event) {
        const val = parseInt(event.currentTarget.value, 10);
        if (!Number.isNaN(val)) {
            this.setState({frameDelayMs: val});
        }
    }

    handleMaxWidthChange (event) {
        const val = parseInt(event.currentTarget.value, 10);
        if (!Number.isNaN(val)) {
            this.setState({maxWidth: val});
        }
    }

    handleBgModeChange (event) {
        this.setState({bgMode: event.currentTarget.value});
    }

    handleAlignModeChange (event) {
        this.setState({alignMode: event.currentTarget.value});
    }

    handleCursorModeClick (event) {
        const mode = event.currentTarget.dataset.mode;
        if (!mode) {
            return;
        }
        this.stopPreviewTimer();
        this.setState(prev => {
            const idx = Math.max(0, Math.min(prev.selectedFrameIndex, prev.frames.length - 1));
            const target = prev.frames[idx];
            if (!target) {
                return null;
            }
            const nextFrames = prev.frames.slice();
            const existingCur = normalizeFrameCursor(target.cursor);
            nextFrames[idx] = Object.assign({}, target, {
                cursor: Object.assign({}, existingCur, {mode})
            });
            return {
                frames: nextFrames,
                isPlayingPreview: false
            };
        });
    }

    handleEffectTypeClick (event) {
        const effType = event.currentTarget.dataset.effect;
        if (!effType) {
            return;
        }
        this.stopPreviewTimer();
        this.setState(prev => {
            const idx = Math.max(0, Math.min(prev.selectedFrameIndex, prev.frames.length - 1));
            const target = prev.frames[idx];
            if (!target || target.type !== 'effect') {
                return null;
            }
            const existingCur = normalizeFrameCursor(target.cursor);
            const mappedMode = effType === 'move' ? 'pointer' : effType;
            const nextName = effType === 'move' ?
                'Move Cursor' :
                (effType === 'highlight' ? 'Highlight Area' : 'Click Ripple');
            const nextFrames = prev.frames.slice();
            nextFrames[idx] = Object.assign({}, target, {
                effectType: effType,
                name: nextName,
                cursor: Object.assign({}, existingCur, {mode: mappedMode})
            });
            return {
                frames: nextFrames,
                isPlayingPreview: false
            };
        });
    }

    handleSmoothToggle (event) {
        this.setState({smoothMotion: Boolean(event.currentTarget.checked)});
    }

    handleTogglePreviewPlay () {
        this.setState(prev => ({
            isPlayingPreview: !prev.isPlayingPreview,
            timelineStepIndex: 0
        }));
    }

    handleCanvasClick (event) {
        const canvas = this._previewCanvas;
        if (!canvas || this.state.frames.length === 0) {
            return;
        }
        const rect = canvas.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) {
            return;
        }
        const relX = Math.max(0.02, Math.min(0.98, (event.clientX - rect.left) / rect.width));
        const relY = Math.max(0.02, Math.min(0.98, (event.clientY - rect.top) / rect.height));

        this.stopPreviewTimer();
        this.setState(prev => {
            const idx = Math.max(0, Math.min(prev.selectedFrameIndex, prev.frames.length - 1));
            const target = prev.frames[idx];
            if (!target) {
                return null;
            }
            const existing = normalizeFrameCursor(target.cursor);
            let nextMode = existing.mode;
            if (target.type === 'effect') {
                nextMode = target.effectType === 'move' ? 'pointer' : target.effectType;
            } else if (nextMode === 'none') {
                nextMode = 'pointer';
            }
            const nextFrames = prev.frames.slice();
            nextFrames[idx] = Object.assign({}, target, {
                cursor: {
                    mode: nextMode,
                    x: relX,
                    y: relY
                }
            });
            return {
                frames: nextFrames,
                isPlayingPreview: false
            };
        });
    }

    computeOutputDimensions () {
        const {frames, maxWidth} = this.state;
        const imageItems = frames.filter(f => f && f.type !== 'effect');
        if (imageItems.length === 0) {
            return {width: 0, height: 0};
        }
        let maxNaturalW = 1;
        let maxNaturalH = 1;
        imageItems.forEach(f => {
            if (f.width > maxNaturalW) maxNaturalW = f.width;
            if (f.height > maxNaturalH) maxNaturalH = f.height;
        });
        const widthCap = maxWidth > 0 ? maxWidth : 1200;
        const globalScale = maxNaturalW > widthCap ? (widthCap / maxNaturalW) : 1;
        const outW = Math.max(16, Math.round(maxNaturalW * globalScale));
        const outH = Math.max(16, Math.round(maxNaturalH * globalScale));
        return {width: outW, height: outH};
    }

    async encodeCurrentTimelineToGif () {
        const {frames, frameDelayMs, maxWidth, smoothMotion, bgMode, alignMode} = this.state;
        const hasImages = frames.some(item => item && item.type !== 'effect');
        if (!hasImages) {
            throw new Error('Add at least 1 Image Slide first.');
        }

        const {width, height} = this.computeOutputDimensions();
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', {willReadFrequently: true});

        const timeline = buildGifTimeline(frames, {frameDelayMs, smoothMotion});
        const decodedByIndex = new Map();
        for (let i = 0; i < frames.length; i++) {
            if (frames[i].type !== 'effect' && frames[i].dataUri) {
                decodedByIndex.set(i, await this.ensureImageCached(frames[i].dataUri));
            }
        }

        const encodedFrames = [];
        for (let t = 0; t < timeline.length; t++) {
            const step = timeline[t];
            const loaded = decodedByIndex.get(step.baseIndex);
            if (!loaded) {
                continue;
            }
            renderGifFrameOnCanvas(ctx, width, height, loaded.img, loaded.width, loaded.height, {
                bgMode,
                alignMode,
                cursor: step.cursor
            });
            const imageData = ctx.getImageData(0, 0, width, height);
            encodedFrames.push({
                rgba: imageData.data,
                delayMs: step.delayMs
            });
        }

        const gifBytes = encodeFramesToGifBytes({
            width,
            height,
            frames: encodedFrames,
            transparent: bgMode === 'transparent',
            defaultDelayMs: frameDelayMs
        });
        const gifBase64 = arrayBufferToBase64(gifBytes.buffer);
        const gifDataUri = `data:image/gif;base64,${gifBase64}`;
        const gifProject = normalizeGifProject({
            version: 2,
            settings: {
                frameDelayMs,
                maxWidth,
                bgMode,
                alignMode,
                smoothMotion
            },
            frames
        });

        return {
            gifDataUri,
            width,
            height,
            frameCount: encodedFrames.length,
            sizeBytes: gifBytes.length,
            gifProject
        };
    }

    async handleExportGifFile () {
        if (!this.state.frames.some(item => item && item.type !== 'effect')) {
            return;
        }
        this.setState({generating: true, error: '', notice: ''});
        await new Promise(resolve => setTimeout(resolve, 20));
        try {
            const encoded = await this.encodeCurrentTimelineToGif();
            const res = await ipcRenderer.invoke('custom-tutorials:export-gif-file', {
                name: this.state.templateName || this.props.defaultTitle || 'tutorial-animation',
                gifDataUri: encoded.gifDataUri
            });
            this.setState({generating: false});
            if (res && res.ok && res.filePath) {
                this.setState({notice: `Saved standalone GIF file to ${res.filePath}`});
            } else if (res && res.error) {
                this.setState({error: res.error});
            }
        } catch (err) {
            this.setState({generating: false, error: err.message || 'Failed to export GIF.'});
        }
    }

    handleOpenSaveTemplate () {
        this.setState(prev => ({
            showSaveTemplateBar: !prev.showSaveTemplateBar,
            templateName: prev.templateName || this.props.defaultTitle || `GIF (${prev.frames.length} steps)`
        }));
    }

    handleSaveTemplateNameChange (event) {
        this.setState({templateName: event.currentTarget.value});
    }

    handleCancelSaveTemplate () {
        this.setState({showSaveTemplateBar: false});
    }

    async handleConfirmSaveToLibrary () {
        if (!this.state.frames.some(item => item && item.type !== 'effect')) {
            return;
        }
        this.setState({generating: true, error: '', notice: ''});
        await new Promise(resolve => setTimeout(resolve, 20));
        try {
            const encoded = await this.encodeCurrentTimelineToGif();
            const cleanName = String(this.state.templateName || '').trim() ||
                this.props.defaultTitle ||
                `GIF Animation ${new Date().toLocaleTimeString()}`;
            const res = await ipcRenderer.invoke('custom-gifs:save', {
                name: cleanName,
                width: encoded.width,
                height: encoded.height,
                frameCount: encoded.frameCount,
                gifDataUri: encoded.gifDataUri,
                gifProject: encoded.gifProject
            });
            this.setState({generating: false, showSaveTemplateBar: false});
            if (res && res.ok) {
                await this.refreshSavedLibrary();
                this.setState({notice: `Saved "${cleanName}" to My GIF Library for reuse in any tutorial.`});
            } else {
                this.setState({error: (res && res.error) || 'Failed to save GIF template.'});
            }
        } catch (err) {
            this.setState({generating: false, error: err.message || 'Failed to save GIF template.'});
        }
    }

    async handleGenerateGif () {
        if (!this.state.frames.some(item => item && item.type !== 'effect')) {
            return;
        }
        this.setState({generating: true, error: '', notice: ''});
        await new Promise(resolve => setTimeout(resolve, 20));

        try {
            const encoded = await this.encodeCurrentTimelineToGif();
            this.setState({generating: false});
            if (typeof this.props.onApply === 'function') {
                this.props.onApply(encoded.gifDataUri, {
                    width: encoded.width,
                    height: encoded.height,
                    frameCount: encoded.frameCount,
                    sizeBytes: encoded.sizeBytes,
                    gifProject: encoded.gifProject
                });
            }
        } catch (err) {
            this.setState({
                generating: false,
                error: err.message || 'Failed to encode GIF animation.'
            });
        }
    }

    handleClose () {
        this.stopPreviewTimer();
        if (typeof this.props.onClose === 'function') {
            this.props.onClose();
        }
    }

    renderReuseDrawer () {
        const tutorialSources = Array.isArray(this.props.tutorialGifSources) ?
            this.props.tutorialGifSources :
            [];
        const saved = Array.isArray(this.state.savedLibraryGifs) ? this.state.savedLibraryGifs : [];
        return (
            <div className={styles.reuseDrawer}>
                <div className={styles.reuseSectionTitle}>
                    In This Tutorial ({tutorialSources.length})
                </div>
                {tutorialSources.length === 0 ? (
                    <div className={styles.reuseSub}>No other Cover or Step currently contains a GIF.</div>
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
                                <div className={styles.reuseInfo}>
                                    <div
                                        className={styles.reuseName}
                                        title={item.label}
                                    >
                                        {item.label}
                                    </div>
                                    <div className={styles.reuseSub}>
                                        {item.gifProject ? 'Editable source' : 'GIF image'}
                                    </div>
                                </div>
                                <button
                                    className={styles.cursorModeBtn}
                                    data-key={item.key}
                                    data-kind="tutorial"
                                    type="button"
                                    onClick={this.handleApplyReuseSource}
                                >
                                    Load
                                </button>
                            </div>
                        ))}
                    </div>
                )}

                <div
                    className={styles.reuseSectionTitle}
                    style={{marginTop: '4px'}}
                >
                    My Saved GIF Library ({saved.length})
                </div>
                {saved.length === 0 ? (
                    <div className={styles.reuseSub}>
                        Use &quot;Save to My GIFs&quot; below to save any GIF for reuse across tutorials.
                    </div>
                ) : (
                    <div className={styles.reuseGrid}>
                        {saved.map(item => (
                            <div
                                className={styles.reuseCard}
                                key={item.id}
                            >
                                <img
                                    alt={item.name}
                                    className={styles.reuseThumb}
                                    src={item.gifDataUri}
                                />
                                <div className={styles.reuseInfo}>
                                    <div
                                        className={styles.reuseName}
                                        title={item.name}
                                    >
                                        {item.name}
                                    </div>
                                    <div className={styles.reuseSub}>
                                        {`${item.width} × ${item.height} px`}
                                    </div>
                                </div>
                                <div className={styles.reuseCardActions}>
                                    <button
                                        className={styles.cursorModeBtn}
                                        data-key={item.id}
                                        data-kind="library"
                                        type="button"
                                        onClick={this.handleApplyReuseSource}
                                    >
                                        Load
                                    </button>
                                    <button
                                        className={styles.iconBtn}
                                        data-id={item.id}
                                        title="Delete from Library"
                                        type="button"
                                        onClick={this.handleDeleteSavedGif}
                                    >
                                        &times;
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        );
    }

    render () {
        if (!this.props.visible) {
            return null;
        }

        const {
            frames,
            selectedFrameIndex,
            timelineStepIndex,
            isPlayingPreview,
            smoothMotion,
            frameDelayMs,
            maxWidth,
            bgMode,
            alignMode,
            showReuseDrawer,
            showSaveTemplateBar,
            templateName,
            blockPickerOpen,
            generating,
            notice,
            error
        } = this.state;

        const hasImage = frames.some(f => f && f.type !== 'effect');
        const safeSelectedIdx = frames.length > 0 ? Math.min(selectedFrameIndex, frames.length - 1) : 0;
        const selectedItem = frames[safeSelectedIdx] || null;
        const isSelectedEffect = Boolean(selectedItem && selectedItem.type === 'effect');
        const selectedCursor = normalizeFrameCursor(selectedItem && selectedItem.cursor);
        const dims = this.computeOutputDimensions();
        const timeline = buildGifTimeline(frames, {frameDelayMs, smoothMotion});
        const playingStep = timeline.length > 0 ? timeline[timelineStepIndex % timeline.length] : null;
        const displayedRowIdx = (isPlayingPreview && playingStep) ? playingStep.rowIndex : safeSelectedIdx;
        const inheritedIndices = resolveInheritedImageIndices(frames);
        const totalDurationSec = (
            timeline.reduce((acc, s) => acc + (Number(s.delayMs) || 0), 0) / 1000
        ).toFixed(1);

        let stageBgClass = styles.stageBgWhite;
        if (bgMode === 'soft') {
            stageBgClass = styles.stageBgSoft;
        } else if (bgMode === 'transparent') {
            stageBgClass = styles.stageBgChecker;
        }

        return (
            <div className={styles.overlay}>
                <div className={styles.modal}>
                    <div className={styles.header}>
                        <h3 className={styles.title}>
                            Create Animated GIF (PowerPoint-style Image &amp; Mouse Effect Timeline)
                        </h3>
                        <button
                            className={styles.closeBtn}
                            type="button"
                            onClick={this.handleClose}
                        >
                            &times;
                        </button>
                    </div>

                    <div className={styles.toolbar}>
                        <div className={styles.toolbarLeft}>
                            <button
                                className={classNames(styles.actionBtn, styles.actionBtnPrimary)}
                                type="button"
                                onClick={this.handleAddDiskImages}
                            >
                                + Add Images (PNG / JPG)...
                            </button>
                            <button
                                className={classNames(styles.actionBtn, styles.actionBtnPrimary)}
                                type="button"
                                onClick={this.handleOpenBlockPicker}
                            >
                                + Select Blocks Frame...
                            </button>
                            <button
                                className={styles.actionBtn}
                                type="button"
                                onClick={this.handleCaptureAllFrame}
                            >
                                + Capture Active Blocks
                            </button>
                            <button
                                className={styles.actionBtn}
                                type="button"
                                onClick={this.handleToggleReuseDrawer}
                            >
                                {showReuseDrawer ? 'Hide Saved / Step GIFs' : '+ Reuse / My GIFs...'}
                            </button>
                        </div>
                        {frames.length > 0 ? (
                            <button
                                className={styles.actionBtn}
                                type="button"
                                onClick={this.handleClearFrames}
                            >
                                Clear All
                            </button>
                        ) : null}
                    </div>

                    {showReuseDrawer ? this.renderReuseDrawer() : null}

                    <div className={styles.body}>
                        <div className={styles.framesCol}>
                            <div className={styles.colHead}>
                                <span>Animation Timeline ({frames.length})</span>
                            </div>
                            <div className={styles.effectToolbar}>
                                <span className={styles.effectToolbarLabel}>
                                    Insert Mouse Effect step:
                                </span>
                                <div className={styles.effectAddGroup}>
                                    <button
                                        className={styles.effectAddBtn}
                                        data-effect="move"
                                        disabled={!hasImage}
                                        title="Glide mouse pointer to a target point on the active image"
                                        type="button"
                                        onClick={this.handleAddEffectStep}
                                    >
                                        + Move Cursor
                                    </button>
                                    <button
                                        className={styles.effectAddBtn}
                                        data-effect="click"
                                        disabled={!hasImage}
                                        title="Click ripple burst as its own separate step on the active image"
                                        type="button"
                                        onClick={this.handleAddEffectStep}
                                    >
                                        + Click Ripple
                                    </button>
                                    <button
                                        className={styles.effectAddBtn}
                                        data-effect="highlight"
                                        disabled={!hasImage}
                                        title="Highlight ring pulse step on the active image"
                                        type="button"
                                        onClick={this.handleAddEffectStep}
                                    >
                                        + Highlight
                                    </button>
                                </div>
                            </div>
                            <div className={styles.framesList}>
                                {frames.length === 0 ? (
                                    <div className={styles.emptyMsg}>
                                        Add PNG/JPG images or workspace block captures above, then insert
                                        separate Mouse Effect steps (+ Move Cursor / + Click Ripple) just like
                                        PowerPoint animations.
                                    </div>
                                ) : (
                                    frames.map((frame, idx) => {
                                        const isEffect = frame.type === 'effect';
                                        const cur = normalizeFrameCursor(frame.cursor);
                                        const isHighlighted = idx === displayedRowIdx;
                                        const backingIdx = inheritedIndices[idx];
                                        const rowDuration = clampDurationMs(
                                            frame.durationMs,
                                            isEffect ? 600 : frameDelayMs
                                        );
                                        return (
                                            <div
                                                className={classNames(
                                                    styles.frameRow,
                                                    isEffect ? styles.effectRow : null,
                                                    isHighlighted ? styles.frameRowActive : null
                                                )}
                                                data-index={idx}
                                                key={frame.uid}
                                                onClick={this.handleSelectFrameRow}
                                            >
                                                <div className={styles.frameLeft}>
                                                    <span className={styles.frameIndex}>{idx + 1}</span>
                                                    {isEffect ? (
                                                        <div className={styles.effectIconBox}>
                                                            {frame.effectType === 'move' ?
                                                                'MOVE' :
                                                                (frame.effectType === 'highlight' ? 'RING' : 'CLICK')}
                                                        </div>
                                                    ) : (
                                                        <img
                                                            alt={frame.name}
                                                            className={styles.frameThumb}
                                                            src={frame.dataUri}
                                                        />
                                                    )}
                                                    <div className={styles.frameMeta}>
                                                        <div
                                                            className={styles.frameName}
                                                            title={frame.name}
                                                        >
                                                            {frame.name}
                                                        </div>
                                                        <div className={styles.frameDims}>
                                                            {isEffect ?
                                                                `On Image #${backingIdx + 1}` :
                                                                `${frame.width} × ${frame.height} px`}
                                                            {!isEffect && cur.mode !== 'none' ? (
                                                                <span className={styles.frameBadge}>
                                                                    {cur.mode}
                                                                </span>
                                                            ) : null}
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className={styles.frameControls}>
                                                    <select
                                                        className={styles.rowDurationSelect}
                                                        data-index={idx}
                                                        title="Duration for this step"
                                                        value={rowDuration}
                                                        onChange={this.handleRowDurationChange}
                                                        onClick={this.handleStopPropagation}
                                                    >
                                                        {ROW_DURATION_OPTIONS.map(opt => (
                                                            <option
                                                                key={opt.value}
                                                                value={opt.value}
                                                            >
                                                                {opt.label}
                                                            </option>
                                                        ))}
                                                    </select>
                                                    <button
                                                        className={styles.iconBtn}
                                                        data-index={idx}
                                                        disabled={idx === 0}
                                                        title="Move Up"
                                                        type="button"
                                                        onClick={this.handleMoveFrameUp}
                                                    >
                                                        &uarr;
                                                    </button>
                                                    <button
                                                        className={styles.iconBtn}
                                                        data-index={idx}
                                                        disabled={idx === frames.length - 1}
                                                        title="Move Down"
                                                        type="button"
                                                        onClick={this.handleMoveFrameDown}
                                                    >
                                                        &darr;
                                                    </button>
                                                    <button
                                                        className={styles.iconBtn}
                                                        data-index={idx}
                                                        title="Duplicate Step"
                                                        type="button"
                                                        onClick={this.handleDuplicateFrame}
                                                    >
                                                        &#x2398;
                                                    </button>
                                                    <button
                                                        className={styles.iconBtn}
                                                        data-index={idx}
                                                        title="Remove Step"
                                                        type="button"
                                                        onClick={this.handleDeleteFrame}
                                                    >
                                                        &times;
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </div>

                        <div className={styles.previewCol}>
                            <div className={styles.settingsGrid}>
                                <div className={styles.fieldGroup}>
                                    <label className={styles.fieldLabel}>Default New Slide Time</label>
                                    <select
                                        className={styles.select}
                                        value={frameDelayMs}
                                        onChange={this.handleDelayChange}
                                    >
                                        <option value={450}>Fast (0.45s)</option>
                                        <option value={700}>Medium (0.7s)</option>
                                        <option value={900}>Normal (0.9s)</option>
                                        <option value={1200}>Step Read (1.2s)</option>
                                        <option value={1600}>Slow (1.6s)</option>
                                        <option value={2200}>Very Slow (2.2s)</option>
                                    </select>
                                </div>
                                <div className={styles.fieldGroup}>
                                    <label className={styles.fieldLabel}>Output Max Width</label>
                                    <select
                                        className={styles.select}
                                        value={maxWidth}
                                        onChange={this.handleMaxWidthChange}
                                    >
                                        <option value={680}>680 px (Recommended)</option>
                                        <option value={800}>800 px (Medium)</option>
                                        <option value={1024}>1024 px (High Res)</option>
                                        <option value={0}>Original (up to 1200 px)</option>
                                    </select>
                                </div>
                                <div className={styles.fieldGroup}>
                                    <label className={styles.fieldLabel}>Background</label>
                                    <select
                                        className={styles.select}
                                        value={bgMode}
                                        onChange={this.handleBgModeChange}
                                    >
                                        <option value="white">Solid White</option>
                                        <option value="soft">Soft Light (#F8FAFC)</option>
                                        <option value="transparent">Transparent</option>
                                    </select>
                                </div>
                                <div className={styles.fieldGroup}>
                                    <label className={styles.fieldLabel}>Frame Alignment</label>
                                    <select
                                        className={styles.select}
                                        value={alignMode}
                                        onChange={this.handleAlignModeChange}
                                    >
                                        <option value="top-center">Top-Center (Keep top block still)</option>
                                        <option value="top-left">Top-Left (Aligned left)</option>
                                        <option value="center">Center (Photos / Mixed)</option>
                                    </select>
                                </div>
                            </div>

                            {selectedItem ? (
                                <div className={styles.cursorBar}>
                                    <div className={styles.cursorRow}>
                                        <div className={styles.cursorModeGroup}>
                                            {isSelectedEffect ?
                                                EFFECT_TYPE_OPTIONS.map(opt => (
                                                    <button
                                                        className={classNames(
                                                            styles.cursorModeBtn,
                                                            selectedItem.effectType === opt.value ?
                                                                styles.cursorModeBtnActive :
                                                                null
                                                        )}
                                                        data-effect={opt.value}
                                                        key={opt.value}
                                                        type="button"
                                                        onClick={this.handleEffectTypeClick}
                                                    >
                                                        {opt.label}
                                                    </button>
                                                )) :
                                                CURSOR_MODE_OPTIONS.map(opt => (
                                                    <button
                                                        className={classNames(
                                                            styles.cursorModeBtn,
                                                            selectedCursor.mode === opt.value ?
                                                                styles.cursorModeBtnActive :
                                                                null
                                                        )}
                                                        data-mode={opt.value}
                                                        key={opt.value}
                                                        type="button"
                                                        onClick={this.handleCursorModeClick}
                                                    >
                                                        {opt.label}
                                                    </button>
                                                ))}
                                        </div>
                                        <button
                                            className={classNames(
                                                styles.playToggleBtn,
                                                isPlayingPreview ? styles.playToggleBtnActive : null
                                            )}
                                            type="button"
                                            onClick={this.handleTogglePreviewPlay}
                                        >
                                            {isPlayingPreview ? 'Pause & Place' : 'Play Preview'}
                                        </button>
                                    </div>
                                    <div className={styles.cursorHintRow}>
                                        <span>
                                            {isPlayingPreview ?
                                                `Playing Step #${displayedRowIdx + 1} in live timeline` :
                                                `Click image to set target point for Step #${safeSelectedIdx + 1}`}
                                        </span>
                                        <label className={styles.smoothCheckLabel}>
                                            <input
                                                checked={smoothMotion}
                                                type="checkbox"
                                                onChange={this.handleSmoothToggle}
                                            />
                                            <span>Smooth glide</span>
                                        </label>
                                    </div>
                                </div>
                            ) : null}

                            <div className={classNames(styles.previewStage, stageBgClass)}>
                                {hasImage ? (
                                    <React.Fragment>
                                        <canvas
                                            className={styles.previewCanvas}
                                            ref={this.setPreviewCanvasRef}
                                            title="Click anywhere on preview to position mouse cursor"
                                            onClick={this.handleCanvasClick}
                                        />
                                        <span className={styles.frameCounterPill}>
                                            {isPlayingPreview ?
                                                `Playing Step ${displayedRowIdx + 1} / ${frames.length}` :
                                                `Editing Step ${safeSelectedIdx + 1} / ${frames.length}`}
                                        </span>
                                    </React.Fragment>
                                ) : (
                                    <div className={styles.emptyMsg}>
                                        Live animation preview appears here
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {showSaveTemplateBar ? (
                        <div className={styles.saveTemplateBar}>
                            <span className={styles.effectToolbarLabel}>Library Name:</span>
                            <input
                                className={styles.saveTemplateInput}
                                placeholder="e.g. Select Arduino COM Port"
                                type="text"
                                value={templateName}
                                onChange={this.handleSaveTemplateNameChange}
                            />
                            <button
                                className={styles.applyBtn}
                                disabled={!hasImage || generating}
                                type="button"
                                onClick={this.handleConfirmSaveToLibrary}
                            >
                                Save Template
                            </button>
                            <button
                                className={styles.cancelBtn}
                                type="button"
                                onClick={this.handleCancelSaveTemplate}
                            >
                                Cancel
                            </button>
                        </div>
                    ) : null}

                    {error ? (
                        <div className={styles.statusBar}>{error}</div>
                    ) : null}
                    {!error && notice ? (
                        <div className={styles.infoBarSuccess}>{notice}</div>
                    ) : null}

                    <div className={styles.footer}>
                        <span className={styles.infoText}>
                            {hasImage ?
                                `${dims.width} × ${dims.height} px • ${timeline.length} rendered frames • ` +
                                    `${totalDurationSec}s loop` :
                                'PowerPoint-style timeline: combine images + mouse movement/click steps'}
                        </span>
                        <div className={styles.footerActions}>
                            <button
                                className={styles.secondaryFooterBtn}
                                disabled={!hasImage || generating}
                                title="Save standalone .gif file to disk"
                                type="button"
                                onClick={this.handleExportGifFile}
                            >
                                Export .gif
                            </button>
                            <button
                                className={styles.secondaryFooterBtn}
                                disabled={!hasImage || generating}
                                title="Save editable GIF into My GIF Library for reuse in other tutorials"
                                type="button"
                                onClick={this.handleOpenSaveTemplate}
                            >
                                Save to My GIFs
                            </button>
                            <button
                                className={styles.cancelBtn}
                                type="button"
                                onClick={this.handleClose}
                            >
                                Cancel
                            </button>
                            <button
                                className={styles.applyBtn}
                                disabled={!hasImage || generating}
                                type="button"
                                onClick={this.handleGenerateGif}
                            >
                                {generating ?
                                    'Encoding GIF...' :
                                    (this.props.initialGifProject ? 'Update & Use GIF' : 'Generate & Use GIF')}
                            </button>
                        </div>
                    </div>
                </div>
                <BlockCapturePickerModal
                    deviceLabel={this.props.deviceLabel}
                    visible={blockPickerOpen}
                    vm={this.props.vm}
                    onApply={this.handleBlockPickerApply}
                    onClose={this.handleBlockPickerClose}
                />
            </div>
        );
    }
}

GifMakerModal.propTypes = {
    defaultTitle: PropTypes.string,
    deviceLabel: PropTypes.string,
    initialGifProject: PropTypes.shape({
        frames: PropTypes.arrayOf(PropTypes.shape({
            type: PropTypes.string,
            effectType: PropTypes.string,
            name: PropTypes.string,
            dataUri: PropTypes.string,
            width: PropTypes.number,
            height: PropTypes.number,
            durationMs: PropTypes.number,
            cursor: PropTypes.shape({
                mode: PropTypes.string,
                x: PropTypes.number,
                y: PropTypes.number
            })
        })),
        settings: PropTypes.shape({
            frameDelayMs: PropTypes.number,
            maxWidth: PropTypes.number,
            bgMode: PropTypes.string,
            alignMode: PropTypes.string,
            smoothMotion: PropTypes.bool
        })
    }),
    initialImageDataUri: PropTypes.string,
    onApply: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
    tutorialGifSources: PropTypes.arrayOf(PropTypes.shape({
        key: PropTypes.string,
        label: PropTypes.string,
        gifDataUri: PropTypes.string,
        gifProject: PropTypes.shape({
            frames: PropTypes.arrayOf(PropTypes.shape({
                name: PropTypes.string
            }))
        })
    })),
    visible: PropTypes.bool,
    vm: PropTypes.instanceOf(VM)
};

GifMakerModal.defaultProps = {
    defaultTitle: '',
    deviceLabel: '',
    initialGifProject: null,
    initialImageDataUri: '',
    tutorialGifSources: [],
    visible: false
};

export default GifMakerModal;
