import {ipcRenderer} from 'electron';
import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';
import VM from 'openblock-vm';
import {FormattedMessage} from 'react-intl';

import Modal from 'openblock-gui/src/containers/modal.jsx';
import {createAddonSlotComponent} from '../../addonRuntime';

import {
    EXTENSION_TAGS,
    SUPPORTED_DEVICE_OPTIONS,
    sanitizeExtensionId
} from '../../../common/customExtensions';
import {
    BLOCK_SHAPES,
    CATEGORY_COLORS,
    EXTENSION_TARGETS,
    PARAM_TYPES,
    PIN_KIND_META,
    buildStarterTutorialFromExtension,
    compileBuilderProject,
    createDefaultBuilderProject,
    createDefaultParamConfig,
    getParamFormatModifiers,
    hasFormatModifierTokens,
    isPythonSupportDevices,
    midiNoteToFreq,
    midiNoteToLabel,
    normalizeAngleValue,
    normalizeCheckboxValue,
    normalizeHexColor,
    normalizeMatrixBits,
    normalizeMatrixDimension,
    normalizeMidiNote,
    normalizeSliderConfig,
    renderStarterBlockSnippet,
    resolveDeviceLanguageMode,
    syncParamsWithContent,
    validateTranslatedBlockContent
} from '../../../common/extensionBuilder';
import {
    getCachedUserCustomExtensionsInfo,
    isSpriteExtensionBuilderEnabled,
    subscribeExtensionBuilderPolicy
} from '../../customExtensionsRuntime';
import {
    pickLocalizedField,
    registerCustomTutorials
} from '../../onlineTutorialsRuntime';

import BlockPreview from './BlockPreview.jsx';
import TutorialBuilderModal from '../custom-tips-library/TutorialBuilderModal.jsx';
import {
    appendHexSuffix,
    createTimestampHex
} from '../../../common/hexId';
import CodeEditModal from './CodeEditModal.jsx';
import styles from './CustomExtensionModal.css';

const MAIN_TABS = [
    {key: 'basic', label: 'Basic configuration'},
    {key: 'sources', label: 'Add source file'},
    {key: 'advanced', label: 'Advanced configuration'},
    {key: 'translations', label: 'Translation settings'}
];

const ADVANCED_FILE_TABS = [
    {key: 'blocksJs', label: 'blocks.js'},
    {key: 'generatorJs', label: 'generator.js'},
    {key: 'toolboxJs', label: 'toolbox.js'},
    {key: 'translationsJs', label: 'translations.js'},
    {key: 'indexJs', label: 'index.js'}
];

const SPRITE_ADVANCED_FILE_TABS = [
    {key: 'extensionJs', label: 'extension.js'},
    {key: 'translationsJs', label: 'translations.js'},
    {key: 'indexJs', label: 'index.js'}
];

const TRANS_LOCALES = [
    {code: 'vi', label: 'Tiếng Việt (vi)'},
    {code: 'zh-cn', label: '中文 (zh-cn)'}
];

const cloneProject = project => JSON.parse(JSON.stringify(project));

class CustomExtensionModal extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleMainTabClick',
            'handleToggleInfoDrawer',
            'handleToggleSavedDrawer',
            'handleNewProject',
            'handleTargetModeChange',
            'handleSwitchLangTab',
            'handleMetaFieldChange',
            'handleMetaNameChange',
            'handleMetaIdChange',
            'handleSupportDeviceToggle',
            'handlePickIcon',
            'handleClearIcon',
            'handleSelectCategory',
            'handleAddCategory',
            'handleStartEditCategory',
            'handleStopEditCategory',
            'handleCategoryNameChange',
            'handleCategoryColorClick',
            'handleCategoryColorTextChange',
            'handleMoveCategory',
            'handleDeleteCategory',
            'handleSelectBlock',
            'handleAddBlock',
            'handleDuplicateBlock',
            'handleMoveBlock',
            'handleDeleteBlock',
            'handleBlockFieldChange',
            'handleBlockWrapIfToggle',
            'handleBlockContentChange',
            'handleContentKeyDown',
            'handlePickAtParam',
            'handleInsertParamToken',
            'handleSelectParamTab',
            'handleParamNameChange',
            'handleParamTypeChange',
            'handleParamDefaultChange',
            'handleParamCheckboxToggle',
            'handleParamAttachedBlockChange',
            'handleAddToolboxPreset',
            'handleDeleteToolboxPreset',
            'handleToolboxPresetModeChange',
            'handleToolboxPresetStepChange',
            'handleAddToolboxPresetStep',
            'handleRemoveToolboxPresetStep',
            'handlePickParamImage',
            'handleClearParamImage',
            'handleParamSizeChange',
            'handleMatrixPresetClick',
            'handleMatrixDimChange',
            'handleMatrixCellToggle',
            'handleMatrixFillClear',
            'handlePinKindChange',
            'handleAnglePresetClick',
            'handleNotePresetClick',
            'handleSliderBoundChange',
            'handlePickIconMenuOptionImage',
            'handleClearIconMenuOptionImage',
            'handleAddDropdownOption',
            'handleToggleBatchDropdown',
            'handleBatchDropdownTextChange',
            'handleApplyBatchDropdown',
            'handleDropdownOptionChange',
            'handleRemoveDropdownOption',
            'handleIncludeInputChange',
            'handleIncludeInputKeyDown',
            'handleAddInclude',
            'handleRemoveInclude',
            'handleCppFieldFocus',
            'handleInsertParamIntoCpp',
            'handleInsertSpriteSnippet',
            'handleToggleCppFieldMode',
            'handleOpenCppCodeEditor',
            'handleOpenLibCodeEditor',
            'handleOpenRawCodeEditor',
            'handleCodeModalSave',
            'handleCodeModalCancel',
            'handlePickSourceFiles',
            'handleImportLibFolder',
            'handleCreateLibFile',
            'handleSelectLibFile',
            'handleLibFileContentChange',
            'handleDeleteLibFile',
            'handleAdvancedTabClick',
            'handleRawFileChange',
            'handleSwitchToManualCode',
            'handleSwitchToVisualBuilder',
            'handleSyncMetadataToIndexJs',
            'handleTransLocaleChange',
            'handleTransExtensionFieldChange',
            'handleTransCategoryChange',
            'handleTransBlockContentChange',
            'handleImportZip',
            'handleImportFolder',
            'handleOpenFolder',
            'handleDownloadZip',
            'handleSaveExtension',
            'handleEditSavedExtension',
            'handleExportSavedExtension',
            'handleDeleteSavedExtension',
            'handleBlockTutorialStepChange',
            'handleCreateOrSyncTutorial',
            'handleCloseTutorialBuilder',
            'handleTutorialBuilderSaved',
            'handleToggleIncludeTutorial',
            'handleDismissNotice'
        ]);

        const allowSprite = isSpriteExtensionBuilderEnabled();
        const initialPreset = (props.defaultPreset === 'sprite' && allowSprite) ?
            'sprite' :
            (props.defaultPreset === 'micropython' ? 'micropython' : 'arduino');
        const initialProject = createDefaultBuilderProject(initialPreset);
        const cached = getCachedUserCustomExtensionsInfo();
        const firstCat = initialProject.categories[0];
        const firstBlock = firstCat.blocks[0];

        this.state = {
            mainTab: 'basic',
            infoDrawerOpen: false,
            savedDrawerOpen: false,
            rawCodeMode: false,
            originalExtensionId: null,
            project: initialProject,
            rawFiles: compileBuilderProject(initialProject, {hasLibrary: false}),
            libFiles: [],
            selectedLibIndex: 0,
            selectedCategoryIndex: 0,
            selectedBlockIndex: 0,
            editingCategoryIndex: null,
            selectedParamIndex: 0,
            atMenuOpen: false,
            atCursorPos: null,
            batchDropdownOpen: false,
            batchDropdownText: '',
            includeInput: '',
            focusedCppField: 'code',
            activeLangTab: initialPreset === 'micropython' ? 'python' : 'arduino',
            codeEditorModal: null,
            advancedTab: initialPreset === 'sprite' ? 'extensionJs' : 'blocksJs',
            activeTransLocale: 'vi',
            userExtensions: cached.extensions,
            extensionsDir: cached.extensionsDir,
            allowSpriteBuilder: allowSprite,
            tutorialsList: [],
            tutorialBuilderOpen: false,
            tutorialStarterDraft: null,
            includeTutorialOnExport: true,
            notice: null,
            isSaving: false
        };
        this.firstCategoryId = firstCat.id;
        this.firstBlockId = firstBlock.id;
        this.autoHexSuffix = createTimestampHex();
    }

    componentDidMount () {
        this._unsubBuilderPolicy = subscribeExtensionBuilderPolicy(policy => {
            const enabled = Boolean(policy && policy.allowSpriteBuilder);
            this.setState(prev => {
                const nextState = {
                    allowSpriteBuilder: enabled,
                    notice: {
                        type: enabled ? 'success' : 'info',
                        text: enabled ?
                            'MKE Internal: Sprite (JavaScript) Builder mode is now UNLOCKED.' :
                            'MKE Internal: Sprite (JavaScript) Builder mode hidden.'
                    }
                };
                if (!enabled) {
                    const meta = (prev.project && prev.project.meta) || {};
                    const isCurrentlySprite = String(meta.extensionTarget || '').toLowerCase() ===
                        EXTENSION_TARGETS.SPRITE;
                    if (isCurrentlySprite) {
                        const fresh = createDefaultBuilderProject('arduino');
                        nextState.project = fresh;
                        nextState.rawFiles = compileBuilderProject(fresh, {hasLibrary: false});
                        nextState.originalExtensionId = null;
                        nextState.rawCodeMode = false;
                        nextState.mainTab = 'basic';
                        nextState.advancedTab = 'blocksJs';
                        nextState.activeLangTab = 'arduino';
                        nextState.libFiles = [];
                        nextState.selectedLibIndex = 0;
                        nextState.selectedCategoryIndex = 0;
                        nextState.selectedBlockIndex = 0;
                        nextState.editingCategoryIndex = null;
                        nextState.selectedParamIndex = 0;
                    }
                }
                return nextState;
            });
        });
        this.loadUserExtensions();
        this.loadTutorialsList();
    }

    componentWillUnmount () {
        if (this._unsubBuilderPolicy) {
            this._unsubBuilderPolicy();
        }
    }

    isSpriteProject () {
        const meta = (this.state.project && this.state.project.meta) || {};
        return String(meta.extensionTarget || EXTENSION_TARGETS.DEVICE).toLowerCase() === EXTENSION_TARGETS.SPRITE;
    }

    getDeviceLangMode () {
        if (this.isSpriteProject()) {
            return 'sprite';
        }
        const proj = this.state.project || {};
        return resolveDeviceLanguageMode(proj.meta || {}, proj.categories || []);
    }

    isPythonDeviceProject () {
        return this.getDeviceLangMode() === 'python';
    }

    isDualDeviceProject () {
        return this.getDeviceLangMode() === 'dual';
    }

    isEditingPythonFields () {
        const langMode = this.getDeviceLangMode();
        return langMode === 'python' || (langMode === 'dual' && this.state.activeLangTab === 'python');
    }

    mapBlockFieldKey (logicalKey) {
        const usesPyDual = this.isDualDeviceProject() && this.state.activeLangTab === 'python';
        if (!usesPyDual) {
            return logicalKey;
        }
        const pyKeyMap = {
            includes: 'pyIncludes',
            declare: 'pyDeclare',
            setup: 'pySetup',
            code: 'pyCode',
            loop: 'pyLoop',
            codeModes: 'pyCodeModes'
        };
        return pyKeyMap[logicalKey] || logicalKey;
    }

    handleSwitchLangTab (e) {
        const nextLang = e.currentTarget.getAttribute('data-lang-tab') === 'python' ? 'python' : 'arduino';
        this.setState({activeLangTab: nextLang});
    }

    async loadUserExtensions () {
        const result = await ipcRenderer.invoke('custom-extensions:list', this.props.locale);
        this.setState({
            userExtensions: (result && result.extensions) || [],
            extensionsDir: (result && result.extensionsDir) || ''
        });
    }

    getCurrentCategory () {
        const cats = this.state.project.categories || [];
        return cats[this.state.selectedCategoryIndex] || cats[0] || null;
    }

    getCurrentBlock () {
        const cat = this.getCurrentCategory();
        if (!cat || !Array.isArray(cat.blocks)) {
            return null;
        }
        return cat.blocks[this.state.selectedBlockIndex] || cat.blocks[0] || null;
    }

    updateProject (updater, extraState = {}) {
        this.setState(prevState => {
            const nextProject = cloneProject(prevState.project);
            updater(nextProject);
            const compiled = prevState.rawCodeMode ?
                prevState.rawFiles :
                compileBuilderProject(nextProject, {hasLibrary: prevState.libFiles.length > 0});
            return Object.assign({
                project: nextProject,
                rawFiles: compiled,
                notice: null
            }, extraState);
        });
    }

    handleMainTabClick (e) {
        const key = e.currentTarget.getAttribute('data-tab-key');
        this.setState({mainTab: key});
    }

    handleToggleInfoDrawer () {
        this.setState(prev => ({
            infoDrawerOpen: !prev.infoDrawerOpen,
            savedDrawerOpen: false
        }));
    }

    handleToggleSavedDrawer () {
        this.setState(prev => ({
            savedDrawerOpen: !prev.savedDrawerOpen,
            infoDrawerOpen: false
        }));
    }

    resetToPreset (preset) {
        const normalized = String(preset || 'arduino').toLowerCase();
        const fresh = createDefaultBuilderProject(normalized);
        this.autoHexSuffix = createTimestampHex();
        this.setState({
            mainTab: 'basic',
            rawCodeMode: false,
            originalExtensionId: null,
            project: fresh,
            rawFiles: compileBuilderProject(fresh, {hasLibrary: false}),
            libFiles: [],
            selectedLibIndex: 0,
            selectedCategoryIndex: 0,
            selectedBlockIndex: 0,
            editingCategoryIndex: null,
            selectedParamIndex: 0,
            advancedTab: normalized === 'sprite' ? 'extensionJs' : 'blocksJs',
            activeLangTab: normalized === 'micropython' ? 'python' : 'arduino',
            infoDrawerOpen: true,
            savedDrawerOpen: false,
            notice: {type: 'info', text: `Started a new ${normalized} extension project.`}
        });
    }

    handleNewProject () {
        let preset = 'arduino';
        if (this.isSpriteProject() && this.state.allowSpriteBuilder) {
            preset = 'sprite';
        } else if (this.isDualDeviceProject()) {
            preset = 'hybrid';
        } else if (this.isPythonDeviceProject()) {
            preset = 'micropython';
        }
        this.resetToPreset(preset);
    }

    handleTargetModeChange (e) {
        const mode = e.currentTarget.getAttribute('data-target-mode') || 'arduino';
        this.updateProject(proj => {
            if (mode === 'sprite') {
                proj.meta.extensionTarget = EXTENSION_TARGETS.SPRITE;
                proj.meta.deviceLanguage = 'arduino';
                proj.meta.supportDevice = [];
            } else if (mode === 'dual') {
                proj.meta.extensionTarget = EXTENSION_TARGETS.DEVICE;
                proj.meta.deviceLanguage = 'dual';
                const hasPy = (proj.meta.supportDevice || []).some(d => /^(?:microPython|microbit)/i.test(d));
                const hasAr = (proj.meta.supportDevice || []).some(d =>
                    d !== '*' && !/^(?:microPython|microbit)/i.test(d)
                );
                if (!hasPy || !hasAr) {
                    proj.meta.supportDevice = [
                        'arduinoUno',
                        'arduinoNano',
                        'arduinoMega2560',
                        'arduinoEsp32',
                        'arduinoEsp32S3',
                        'microPython',
                        'microPythonEsp32S3',
                        'microPythonEsp32'
                    ];
                }
            } else if (mode === 'micropython') {
                proj.meta.extensionTarget = EXTENSION_TARGETS.DEVICE;
                proj.meta.deviceLanguage = 'python';
                proj.meta.supportDevice = ['microPython', 'microPythonEsp32S3', 'microPythonEsp32'];
            } else {
                proj.meta.extensionTarget = EXTENSION_TARGETS.DEVICE;
                proj.meta.deviceLanguage = 'arduino';
                if (!Array.isArray(proj.meta.supportDevice) ||
                    proj.meta.supportDevice.length === 0 ||
                    isPythonSupportDevices(proj.meta.supportDevice)) {
                    proj.meta.supportDevice = ['arduinoUno', 'arduinoNano', 'arduinoLeonardo', 'arduinoMega2560'];
                }
            }
        }, {
            advancedTab: mode === 'sprite' ? 'extensionJs' : 'blocksJs',
            activeLangTab: mode === 'micropython' ? 'python' : 'arduino'
        });
    }

    handleMetaNameChange (e) {
        const nextName = e.target.value;
        const hexSuffix = this.autoHexSuffix || createTimestampHex();
        this.updateProject(proj => {
            const rawFromOld = sanitizeExtensionId(proj.meta.name, '');
            const autoFromOld = rawFromOld ? appendHexSuffix(rawFromOld, hexSuffix, '_') : '';
            const shouldAutoSync = !proj.meta.extensionId ||
                proj.meta.extensionId === autoFromOld ||
                proj.meta.extensionId === rawFromOld;
            proj.meta.name = nextName;
            if (shouldAutoSync && !this.state.originalExtensionId) {
                const rawNext = nextName ? sanitizeExtensionId(nextName, 'myExtension') : '';
                proj.meta.extensionId = rawNext ? appendHexSuffix(rawNext, hexSuffix, '_') : '';
            }
        });
    }

    handleMetaIdChange (e) {
        const cleaned = e.target.value.replace(/[^a-zA-Z0-9_-]/g, '');
        this.updateProject(proj => {
            proj.meta.extensionId = cleaned;
        });
    }

    handleMetaFieldChange (e) {
        const {name, value} = e.target;
        this.updateProject(proj => {
            proj.meta[name] = value;
        });
    }

    handleSupportDeviceToggle (e) {
        const deviceId = e.currentTarget.getAttribute('data-device-id');
        const checked = e.currentTarget.checked;
        this.updateProject(proj => {
            let list = (proj.meta.supportDevice || []).slice();
            if (deviceId === '*') {
                list = checked ? ['*'] : ['arduinoUno'];
            } else {
                list = list.filter(id => id !== '*');
                if (checked && !list.includes(deviceId)) {
                    list.push(deviceId);
                } else if (!checked) {
                    list = list.filter(id => id !== deviceId);
                }
                if (list.length === 0) {
                    list = ['arduinoUno'];
                }
            }
            proj.meta.supportDevice = list;
            proj.meta.deviceLanguage = 'auto';
        });
    }

    async handlePickIcon () {
        const result = await ipcRenderer.invoke('custom-extensions:pick-icon');
        if (result && result.ok && result.dataUri) {
            const extMatch = /\.([a-zA-Z0-9]+)$/.exec(result.fileName || '');
            const ext = extMatch ? extMatch[1].toLowerCase() : 'png';
            this.updateProject(proj => {
                const safeId = sanitizeExtensionId(proj.meta.extensionId, proj.meta.name || 'customExtension');
                proj.meta.iconDataUri = result.dataUri;
                proj.meta.iconRelPath = `assets/${safeId}.${ext}`;
            });
        } else if (result && result.error) {
            this.setState({notice: {type: 'error', text: result.error}});
        }
    }

    handleClearIcon () {
        this.updateProject(proj => {
            proj.meta.iconDataUri = '';
            proj.meta.iconRelPath = '';
        });
    }

    handleSelectCategory (e) {
        const index = Number(e.currentTarget.getAttribute('data-cat-index'));
        this.setState({
            selectedCategoryIndex: index,
            selectedBlockIndex: 0,
            selectedParamIndex: 0
        });
    }

    handleAddCategory () {
        this.updateProject(proj => {
            const idx = proj.categories.length + 1;
            const color = CATEGORY_COLORS[(idx - 1) % CATEGORY_COLORS.length];
            proj.categories.push({
                id: `cat_${Date.now().toString(36)}`,
                name: `Category ${idx}`,
                color: color,
                blocks: [
                    {
                        id: `block_${idx}_1`,
                        shape: 'statement',
                        content: 'do action {val}',
                        params: [
                            {name: 'val', type: 'number', defaultValue: '1', options: []}
                        ],
                        includes: [],
                        declare: '',
                        setup: '',
                        code: '',
                        loop: ''
                    }
                ]
            });
        }, {
            selectedCategoryIndex: this.state.project.categories.length,
            selectedBlockIndex: 0,
            selectedParamIndex: 0,
            editingCategoryIndex: this.state.project.categories.length
        });
    }

    handleStartEditCategory (e) {
        e.stopPropagation();
        const index = Number(e.currentTarget.getAttribute('data-cat-index'));
        this.setState(prev => ({
            selectedCategoryIndex: index,
            selectedBlockIndex: 0,
            editingCategoryIndex: prev.editingCategoryIndex === index ? null : index
        }));
    }

    handleStopEditCategory () {
        this.setState({editingCategoryIndex: null});
    }

    handleCategoryNameChange (e) {
        const value = e.target.value;
        const catIdx = this.state.editingCategoryIndex === null ?
            this.state.selectedCategoryIndex :
            this.state.editingCategoryIndex;
        this.updateProject(proj => {
            if (proj.categories[catIdx]) {
                proj.categories[catIdx].name = value;
            }
        });
    }

    handleCategoryColorClick (e) {
        const color = e.currentTarget.getAttribute('data-color');
        const catIdx = this.state.editingCategoryIndex === null ?
            this.state.selectedCategoryIndex :
            this.state.editingCategoryIndex;
        this.updateProject(proj => {
            if (proj.categories[catIdx]) {
                proj.categories[catIdx].color = color;
            }
        });
    }

    handleCategoryColorTextChange (e) {
        const value = e.target.value;
        const catIdx = this.state.editingCategoryIndex === null ?
            this.state.selectedCategoryIndex :
            this.state.editingCategoryIndex;
        this.updateProject(proj => {
            if (proj.categories[catIdx]) {
                proj.categories[catIdx].color = value;
            }
        });
    }

    handleMoveCategory (e) {
        e.stopPropagation();
        const index = Number(e.currentTarget.getAttribute('data-cat-index'));
        const dir = e.currentTarget.getAttribute('data-dir');
        const targetIndex = dir === 'up' ? index - 1 : index + 1;
        const cats = this.state.project.categories || [];
        if (targetIndex < 0 || targetIndex >= cats.length) {
            return;
        }
        const remapIndex = curr => {
            if (curr === index) {
                return targetIndex;
            }
            if (curr === targetIndex) {
                return index;
            }
            return curr;
        };
        this.updateProject(proj => {
            const moved = proj.categories[index];
            proj.categories[index] = proj.categories[targetIndex];
            proj.categories[targetIndex] = moved;
        }, {
            selectedCategoryIndex: remapIndex(this.state.selectedCategoryIndex),
            editingCategoryIndex: this.state.editingCategoryIndex === null ?
                null :
                remapIndex(this.state.editingCategoryIndex)
        });
    }

    handleDeleteCategory (e) {
        e.stopPropagation();
        const index = Number(e.currentTarget.getAttribute('data-cat-index'));
        if (this.state.project.categories.length <= 1) {
            this.setState({notice: {type: 'error', text: 'At least one block category is required.'}});
            return;
        }
        this.updateProject(proj => {
            proj.categories.splice(index, 1);
        }, {
            selectedCategoryIndex: Math.max(0, index - 1),
            selectedBlockIndex: 0,
            editingCategoryIndex: null,
            selectedParamIndex: 0
        });
    }

    handleSelectBlock (e) {
        const index = Number(e.currentTarget.getAttribute('data-blk-index'));
        this.setState({
            selectedBlockIndex: index,
            selectedParamIndex: 0
        });
    }

    handleAddBlock () {
        const cat = this.getCurrentCategory();
        if (!cat) {
            return;
        }
        const nextIdx = (cat.blocks ? cat.blocks.length : 0) + 1;
        this.updateProject(proj => {
            const targetCat = proj.categories[this.state.selectedCategoryIndex];
            if (!targetCat) {
                return;
            }
            const tsSuffix = Date.now()
                .toString(36)
                .slice(-5);
            targetCat.blocks.push({
                id: `block_${tsSuffix}_${nextIdx}`,
                shape: 'statement',
                content: 'run pin {pin}',
                params: [
                    {name: 'pin', type: 'number', defaultValue: '2', options: []}
                ],
                includes: [],
                declare: '',
                setup: '',
                code: '',
                loop: ''
            });
        }, {
            selectedBlockIndex: cat.blocks.length,
            selectedParamIndex: 0
        });
    }

    handleDuplicateBlock (e) {
        e.stopPropagation();
        const index = Number(e.currentTarget.getAttribute('data-blk-index'));
        this.updateProject(proj => {
            const targetCat = proj.categories[this.state.selectedCategoryIndex];
            if (!targetCat || !targetCat.blocks[index]) {
                return;
            }
            const copy = cloneProject(targetCat.blocks[index]);
            copy.id = `${copy.id}_copy`;
            targetCat.blocks.splice(index + 1, 0, copy);
        }, {
            selectedBlockIndex: index + 1,
            selectedParamIndex: 0
        });
    }

    handleMoveBlock (e) {
        e.stopPropagation();
        const index = Number(e.currentTarget.getAttribute('data-blk-index'));
        const dir = e.currentTarget.getAttribute('data-dir');
        const cat = this.getCurrentCategory();
        const blocks = (cat && cat.blocks) || [];
        const targetIndex = dir === 'up' ? index - 1 : index + 1;
        if (targetIndex < 0 || targetIndex >= blocks.length) {
            return;
        }
        let nextSelected = this.state.selectedBlockIndex;
        if (nextSelected === index) {
            nextSelected = targetIndex;
        } else if (nextSelected === targetIndex) {
            nextSelected = index;
        }
        this.updateProject(proj => {
            const targetCat = proj.categories[this.state.selectedCategoryIndex];
            if (!targetCat || !targetCat.blocks[index] || !targetCat.blocks[targetIndex]) {
                return;
            }
            const moved = targetCat.blocks[index];
            targetCat.blocks[index] = targetCat.blocks[targetIndex];
            targetCat.blocks[targetIndex] = moved;
        }, {
            selectedBlockIndex: nextSelected
        });
    }

    handleDeleteBlock (e) {
        e.stopPropagation();
        const index = Number(e.currentTarget.getAttribute('data-blk-index'));
        this.updateProject(proj => {
            const targetCat = proj.categories[this.state.selectedCategoryIndex];
            if (!targetCat) {
                return;
            }
            targetCat.blocks.splice(index, 1);
        }, {
            selectedBlockIndex: Math.max(0, index - 1),
            selectedParamIndex: 0
        });
    }

    handleBlockFieldChange (e) {
        const {name, value} = e.target;
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            if (blk) {
                blk[name] = value;
            }
        });
    }

    handleBlockWrapIfToggle (e) {
        const checked = Boolean(e.target.checked);
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            if (blk) {
                blk.wrapInControlIf = checked;
            }
        });
    }

    handleBlockContentChange (e) {
        const nextContent = e.target.value;
        const cursorPos = typeof e.target.selectionStart === 'number' ?
            e.target.selectionStart :
            nextContent.length;
        const charBefore = cursorPos > 0 ? nextContent.charAt(cursorPos - 1) : '';
        const shouldOpenAt = charBefore === '@';

        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            if (!blk) {
                return;
            }
            blk.content = nextContent;
            blk.params = syncParamsWithContent(nextContent, blk.params);
        }, {
            atMenuOpen: shouldOpenAt,
            atCursorPos: shouldOpenAt ? cursorPos : null
        });
    }

    handleContentKeyDown (e) {
        if (this.state.atMenuOpen && e.key === 'Escape') {
            e.preventDefault();
            this.setState({atMenuOpen: false, atCursorPos: null});
        }
    }

    insertParamIntoCurrentBlock (paramType, replaceAtPos = null) {
        const currBlock = this.getCurrentBlock();
        const nextParamIndex = currBlock && Array.isArray(currBlock.params) ? currBlock.params.length : 0;
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            if (!blk) {
                return;
            }
            const existingNames = new Set((blk.params || []).map(p => p.name));
            const baseMap = {
                dropdown: 'option',
                string: 'text',
                image: 'icon',
                checkbox: 'checked',
                color: 'color',
                matrix: 'matrix',
                pin: 'pin',
                angle: 'angle',
                note: 'note',
                slider: 'slider',
                iconmenu: 'iconMenu'
            };
            const base = baseMap[paramType] || 'val';
            let idx = 1;
            let candidate = base;
            while (existingNames.has(candidate)) {
                candidate = `${base}${++idx}`;
            }

            const token = `{${candidate}}`;
            const rawContent = String(blk.content || '');
            if (typeof replaceAtPos === 'number' && replaceAtPos > 0 && rawContent.charAt(replaceAtPos - 1) === '@') {
                blk.content = rawContent.slice(0, replaceAtPos - 1) + token + rawContent.slice(replaceAtPos);
            } else if (paramType === 'image') {
                // Place block icons at the left edge by default, matching Upload Mode Broadcast styling.
                blk.content = rawContent ? `${token} ${rawContent}` : token;
            } else {
                blk.content = rawContent ? `${rawContent} ${token}` : token;
            }

            const newParam = createDefaultParamConfig(candidate, paramType);
            blk.params = (blk.params || []).concat([newParam]);
            blk.params = syncParamsWithContent(blk.content, blk.params);
        }, {
            selectedParamIndex: nextParamIndex,
            atMenuOpen: false,
            atCursorPos: null
        });
    }

    handlePickAtParam (e) {
        const paramType = e.currentTarget.getAttribute('data-param-type');
        this.insertParamIntoCurrentBlock(paramType, this.state.atCursorPos);
    }

    handleInsertParamToken (e) {
        const paramType = e.currentTarget.getAttribute('data-param-type');
        this.insertParamIntoCurrentBlock(paramType, null);
    }

    handleSelectParamTab (e) {
        const index = Number(e.currentTarget.getAttribute('data-param-index'));
        this.setState({selectedParamIndex: index});
    }

    handleParamNameChange (e) {
        const cleaned = e.target.value.replace(/[^a-zA-Z0-9_]/g, '');
        if (!cleaned) {
            return;
        }
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (!param || param.name === cleaned) {
                return;
            }
            const oldToken = new RegExp(`\\{${param.name}\\}`, 'g');
            const newToken = `{${cleaned}}`;
            blk.content = String(blk.content || '').replace(oldToken, newToken);
            ['declare', 'setup', 'code', 'loop', 'pyDeclare', 'pySetup', 'pyCode', 'pyLoop'].forEach(field => {
                if (typeof blk[field] === 'string') {
                    blk[field] = blk[field].replace(oldToken, newToken);
                }
            });
            param.name = cleaned;
        });
    }

    handleParamTypeChange (e) {
        const nextType = e.target.value;
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (!param) {
                return;
            }
            const defaults = createDefaultParamConfig(param.name, nextType);
            param.type = nextType;
            if (nextType === 'dropdown' && (!Array.isArray(param.options) || param.options.length === 0)) {
                param.options = defaults.options;
                param.defaultValue = defaults.defaultValue;
            } else if (nextType === 'iconmenu') {
                param.size = Math.max(16, Math.min(48, Number(param.size) || defaults.size));
                if (!Array.isArray(param.options) || param.options.length === 0) {
                    param.options = defaults.options;
                } else {
                    param.options = param.options.map(opt => ({
                        label: opt.label || opt.value || 'Option',
                        value: typeof opt.value === 'undefined' ? '' : String(opt.value),
                        imageDataUri: opt.imageDataUri || ''
                    }));
                }
                param.defaultValue = param.defaultValue ||
                    (param.options[0] && param.options[0].value) ||
                    defaults.defaultValue;
            } else if (nextType === 'image') {
                param.imageDataUri = param.imageDataUri || '';
                param.size = Number(param.size) || 20;
                param.defaultValue = '';
            } else if (nextType === 'color') {
                param.defaultValue = normalizeHexColor(param.defaultValue, defaults.defaultValue);
            } else if (nextType === 'matrix') {
                param.matrixWidth = normalizeMatrixDimension(param.matrixWidth, defaults.matrixWidth);
                param.matrixHeight = normalizeMatrixDimension(param.matrixHeight, defaults.matrixHeight);
                param.defaultValue = normalizeMatrixBits(
                    param.defaultValue,
                    param.matrixWidth,
                    param.matrixHeight
                );
            } else if (nextType === 'pin') {
                param.pinKind = param.pinKind && PIN_KIND_META[param.pinKind] ? param.pinKind : 'digital';
                param.defaultValue = '';
            } else if (nextType === 'angle') {
                param.defaultValue = String(normalizeAngleValue(param.defaultValue, 90));
            } else if (nextType === 'note') {
                param.defaultValue = String(normalizeMidiNote(param.defaultValue, 60));
            } else if (nextType === 'checkbox') {
                param.defaultValue = normalizeCheckboxValue(param.defaultValue, true) ? 'true' : 'false';
                param.attachedBlockId = '';
            } else if (nextType === 'slider') {
                const sliderCfg = normalizeSliderConfig(Object.assign({}, defaults, param));
                param.min = sliderCfg.min;
                param.max = sliderCfg.max;
                param.step = sliderCfg.step;
                param.defaultValue = sliderCfg.defaultValue;
                param.attachedBlockId = '';
            } else {
                if (nextType !== 'number' && nextType !== 'string' && nextType !== 'boolean') {
                    param.attachedBlockId = '';
                }
                if (!param.defaultValue) {
                    param.defaultValue = defaults.defaultValue;
                }
            }
        });
    }

    handleParamDefaultChange (e) {
        const value = e.target.value;
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (param) {
                param.defaultValue = value;
            }
        });
    }

    handleParamCheckboxToggle (e) {
        const checked = Boolean(e.target.checked);
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (param) {
                param.defaultValue = checked ? 'true' : 'false';
            }
        });
    }

    handleParamAttachedBlockChange (e) {
        const nextId = e.target.value || '';
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (param) {
                param.attachedBlockId = nextId;
            }
        });
    }

    getAllExtensionBlocks () {
        const cats = (this.state.project && this.state.project.categories) || [];
        const list = [];
        cats.forEach(cat => {
            const catColor = normalizeHexColor(cat && cat.color, '#00BFA5');
            ((cat && cat.blocks) || []).forEach(blk => {
                if (blk && blk.shape !== 'label' && blk.id) {
                    list.push({
                        id: blk.id,
                        content: blk.content || blk.id,
                        shape: blk.shape || 'statement',
                        color: catColor
                    });
                }
            });
        });
        return list;
    }

    handleAddToolboxPreset () {
        const allBlocks = this.getAllExtensionBlocks();
        const boolBlocks = allBlocks.filter(b => b.shape === 'boolean');
        const defaultStep1 = (boolBlocks[0] && boolBlocks[0].id) || (allBlocks[0] && allBlocks[0].id) || '';
        const defaultStep2 = (boolBlocks[1] && boolBlocks[1].id) ||
            (allBlocks[1] && allBlocks[1].id) ||
            defaultStep1;
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            if (!cat) {
                return;
            }
            if (!Array.isArray(cat.toolboxPresets)) {
                cat.toolboxPresets = [];
            }
            const presetSuffix = Date.now()
                .toString(36)
                .slice(-5);
            cat.toolboxPresets.push({
                id: `preset_${presetSuffix}`,
                mode: 'nested_if',
                blocks: defaultStep1 ? (defaultStep2 ? [defaultStep1, defaultStep2] : [defaultStep1]) : []
            });
        });
    }

    handleDeleteToolboxPreset (e) {
        const presetIdx = Number(e.currentTarget.getAttribute('data-preset-index'));
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            if (cat && Array.isArray(cat.toolboxPresets)) {
                cat.toolboxPresets.splice(presetIdx, 1);
            }
        });
    }

    handleToolboxPresetModeChange (e) {
        const presetIdx = Number(e.currentTarget.getAttribute('data-preset-index'));
        const nextMode = e.target.value === 'chain' ? 'chain' : 'nested_if';
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            if (cat && Array.isArray(cat.toolboxPresets) && cat.toolboxPresets[presetIdx]) {
                cat.toolboxPresets[presetIdx].mode = nextMode;
            }
        });
    }

    handleToolboxPresetStepChange (e) {
        const presetIdx = Number(e.currentTarget.getAttribute('data-preset-index'));
        const stepIdx = Number(e.currentTarget.getAttribute('data-step-index'));
        const nextBlockId = e.target.value || '';
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const preset = cat && Array.isArray(cat.toolboxPresets) && cat.toolboxPresets[presetIdx];
            if (preset && Array.isArray(preset.blocks)) {
                preset.blocks[stepIdx] = nextBlockId;
            }
        });
    }

    handleAddToolboxPresetStep (e) {
        const presetIdx = Number(e.currentTarget.getAttribute('data-preset-index'));
        const allBlocks = this.getAllExtensionBlocks();
        const fallbackId = (allBlocks[0] && allBlocks[0].id) || '';
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const preset = cat && Array.isArray(cat.toolboxPresets) && cat.toolboxPresets[presetIdx];
            if (preset) {
                if (!Array.isArray(preset.blocks)) {
                    preset.blocks = [];
                }
                preset.blocks.push(fallbackId);
            }
        });
    }

    handleRemoveToolboxPresetStep (e) {
        const presetIdx = Number(e.currentTarget.getAttribute('data-preset-index'));
        const stepIdx = Number(e.currentTarget.getAttribute('data-step-index'));
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const preset = cat && Array.isArray(cat.toolboxPresets) && cat.toolboxPresets[presetIdx];
            if (preset && Array.isArray(preset.blocks)) {
                preset.blocks.splice(stepIdx, 1);
            }
        });
    }

    handlePickParamImage (e) {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) {
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            const dataUri = typeof reader.result === 'string' ? reader.result : '';
            if (!dataUri) {
                return;
            }
            this.updateProject(proj => {
                const cat = proj.categories[this.state.selectedCategoryIndex];
                const blk = cat && cat.blocks[this.state.selectedBlockIndex];
                const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
                if (param) {
                    param.imageDataUri = dataUri;
                    param.size = Number(param.size) || 20;
                }
            });
        };
        reader.readAsDataURL(file);
    }

    handleClearParamImage () {
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (param) {
                param.imageDataUri = '';
            }
        });
    }

    handleParamSizeChange (e) {
        const nextSize = Math.max(12, Math.min(48, Number(e.target.value) || 20));
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (param) {
                param.size = nextSize;
            }
        });
    }

    handleMatrixPresetClick (e) {
        const raw = e.currentTarget.getAttribute('data-matrix-preset') || '5x5';
        const parts = raw.split('x');
        const nextW = normalizeMatrixDimension(parts[0], 5);
        const nextH = normalizeMatrixDimension(parts[1], 5);
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (param) {
                param.matrixWidth = nextW;
                param.matrixHeight = nextH;
                param.defaultValue = normalizeMatrixBits(param.defaultValue, nextW, nextH);
            }
        });
    }

    handleMatrixDimChange (e) {
        const axis = e.currentTarget.getAttribute('data-matrix-axis');
        const nextVal = normalizeMatrixDimension(e.target.value, 5);
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (param) {
                if (axis === 'width') {
                    param.matrixWidth = nextVal;
                } else {
                    param.matrixHeight = nextVal;
                }
                const w = normalizeMatrixDimension(param.matrixWidth, 5);
                const h = normalizeMatrixDimension(param.matrixHeight, 5);
                param.defaultValue = normalizeMatrixBits(param.defaultValue, w, h);
            }
        });
    }

    handleMatrixCellToggle (e) {
        const cellIdx = Number(e.currentTarget.getAttribute('data-cell-index'));
        if (!Number.isInteger(cellIdx) || cellIdx < 0) {
            return;
        }
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (!param) {
                return;
            }
            const w = normalizeMatrixDimension(param.matrixWidth, 5);
            const h = normalizeMatrixDimension(param.matrixHeight, 5);
            const chars = normalizeMatrixBits(param.defaultValue, w, h).split('');
            if (cellIdx < chars.length) {
                chars[cellIdx] = chars[cellIdx] === '1' ? '0' : '1';
                param.defaultValue = chars.join('');
            }
        });
    }

    handleMatrixFillClear (e) {
        const fillBit = e.currentTarget.getAttribute('data-fill-bit') === '1' ? '1' : '0';
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (!param) {
                return;
            }
            const w = normalizeMatrixDimension(param.matrixWidth, 5);
            const h = normalizeMatrixDimension(param.matrixHeight, 5);
            param.defaultValue = fillBit.repeat(w * h);
        });
    }

    handlePinKindChange (e) {
        const nextKind = e.target.value;
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (param) {
                param.pinKind = PIN_KIND_META[nextKind] ? nextKind : 'digital';
            }
        });
    }

    handleAnglePresetClick (e) {
        const raw = e.currentTarget.getAttribute('data-angle-value');
        const nextVal = String(normalizeAngleValue(raw, 90));
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (param) {
                param.defaultValue = nextVal;
            }
        });
    }

    handleNotePresetClick (e) {
        const raw = e.currentTarget.getAttribute('data-note-value');
        const nextVal = String(normalizeMidiNote(raw, 60));
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (param) {
                param.defaultValue = nextVal;
            }
        });
    }

    handleSliderBoundChange (e) {
        const field = e.currentTarget.getAttribute('data-slider-field');
        const rawVal = e.target.value;
        if (!['min', 'max', 'step'].includes(field)) {
            return;
        }
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (!param) {
                return;
            }
            const parsed = Number(rawVal);
            if (field === 'step') {
                param.step = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
            } else {
                param[field] = Number.isFinite(parsed) ? parsed : 0;
            }
        });
    }

    handlePickIconMenuOptionImage (e) {
        const optIdx = Number(e.currentTarget.getAttribute('data-opt-index'));
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file || !Number.isInteger(optIdx) || optIdx < 0) {
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            const dataUri = typeof reader.result === 'string' ? reader.result : '';
            if (!dataUri) {
                return;
            }
            this.updateProject(proj => {
                const cat = proj.categories[this.state.selectedCategoryIndex];
                const blk = cat && cat.blocks[this.state.selectedBlockIndex];
                const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
                if (param && Array.isArray(param.options) && param.options[optIdx]) {
                    param.options[optIdx].imageDataUri = dataUri;
                }
            });
        };
        reader.readAsDataURL(file);
    }

    handleClearIconMenuOptionImage (e) {
        const optIdx = Number(e.currentTarget.getAttribute('data-opt-index'));
        if (!Number.isInteger(optIdx) || optIdx < 0) {
            return;
        }
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (param && Array.isArray(param.options) && param.options[optIdx]) {
                param.options[optIdx].imageDataUri = '';
            }
        });
    }

    handleAddDropdownOption () {
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (!param) {
                return;
            }
            param.options = param.options || [];
            const nextNum = param.options.length + 1;
            const nextOpt = param.type === 'iconmenu' ?
                {label: `Option ${nextNum}`, value: String(nextNum), imageDataUri: ''} :
                {label: `Option ${nextNum}`, value: String(nextNum)};
            param.options.push(nextOpt);
        });
    }

    handleToggleBatchDropdown () {
        this.setState(prev => ({
            batchDropdownOpen: !prev.batchDropdownOpen,
            batchDropdownText: prev.batchDropdownOpen ? '' : prev.batchDropdownText
        }));
    }

    handleBatchDropdownTextChange (e) {
        this.setState({batchDropdownText: e.target.value});
    }

    handleApplyBatchDropdown () {
        const raw = this.state.batchDropdownText.trim();
        if (!raw) {
            return;
        }
        const entries = raw
            .split(/[,\r\n]+/)
            .map(item => item.trim())
            .filter(Boolean)
            .map(item => {
                const eqIdx = item.indexOf('=');
                if (eqIdx === -1) {
                    return {label: item, value: item};
                }
                const label = item.slice(0, eqIdx).trim();
                const value = item.slice(eqIdx + 1).trim();
                return {
                    label: label || value,
                    value: value || label
                };
            });
        if (entries.length === 0) {
            return;
        }
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (!param) {
                return;
            }
            param.options = entries;
            param.defaultValue = entries[0].value;
        }, {
            batchDropdownOpen: false,
            batchDropdownText: ''
        });
    }

    handleDropdownOptionChange (e) {
        const optIdx = Number(e.currentTarget.getAttribute('data-opt-index'));
        const field = e.currentTarget.getAttribute('data-opt-field');
        const value = e.target.value;
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (param && param.options && param.options[optIdx]) {
                param.options[optIdx][field] = value;
            }
        });
    }

    handleRemoveDropdownOption (e) {
        const optIdx = Number(e.currentTarget.getAttribute('data-opt-index'));
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            const param = blk && blk.params && blk.params[this.state.selectedParamIndex];
            if (param && param.options && param.options.length > 1) {
                param.options.splice(optIdx, 1);
            }
        });
    }

    handleIncludeInputChange (e) {
        this.setState({includeInput: e.target.value});
    }

    handleIncludeInputKeyDown (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            this.handleAddInclude();
        }
    }

    handleAddInclude () {
        const raw = this.state.includeInput.trim();
        if (!raw) {
            return;
        }
        const incProp = this.mapBlockFieldKey('includes');
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            if (!blk) {
                return;
            }
            blk[incProp] = blk[incProp] || [];
            if (!blk[incProp].includes(raw)) {
                blk[incProp].push(raw);
            }
        }, {includeInput: ''});
    }

    handleRemoveInclude (e) {
        const idx = Number(e.currentTarget.getAttribute('data-inc-index'));
        const incProp = this.mapBlockFieldKey('includes');
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            if (blk && Array.isArray(blk[incProp])) {
                blk[incProp].splice(idx, 1);
            }
        });
    }

    handleCppFieldFocus (e) {
        this.setState({focusedCppField: e.currentTarget.name});
    }

    handleInsertParamIntoCpp (e) {
        const paramName = e.currentTarget.getAttribute('data-param-name');
        const paramModifier = e.currentTarget.getAttribute('data-param-modifier') || '';
        const logicalField = this.state.focusedCppField || 'code';
        const actualField = this.mapBlockFieldKey(logicalField);
        const modesProp = this.mapBlockFieldKey('codeModes');
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            if (!blk) {
                return;
            }
            const fieldMode = blk[modesProp] && blk[modesProp][logicalField];
            const useJsToken = this.isSpriteProject() || fieldMode === 'js';
            let token;
            if (useJsToken) {
                token = `args.${paramName}`;
            } else if (paramModifier) {
                token = `{${paramName}:${paramModifier}}`;
            } else {
                token = `{${paramName}}`;
            }
            const currentVal = blk[actualField] || '';
            blk[actualField] = `${currentVal}${token}`;
        });
    }

    handleInsertSpriteSnippet (e) {
        const snippet = e.currentTarget.getAttribute('data-snippet') || '';
        const targetField = this.state.focusedCppField || 'code';
        if (!snippet) {
            return;
        }
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            if (!blk) {
                return;
            }
            const currentVal = blk[targetField] || '';
            blk[targetField] = `${currentVal}${snippet}`;
        });
    }

    handleToggleCppFieldMode (e) {
        const fieldName = e.currentTarget.getAttribute('data-cpp-field');
        const nextMode = e.currentTarget.getAttribute('data-mode') === 'js' ? 'js' : 'text';
        if (!fieldName) {
            return;
        }
        const modesProp = this.mapBlockFieldKey('codeModes');
        this.updateProject(proj => {
            const cat = proj.categories[this.state.selectedCategoryIndex];
            const blk = cat && cat.blocks[this.state.selectedBlockIndex];
            if (!blk) {
                return;
            }
            blk[modesProp] = Object.assign({}, blk[modesProp] || {}, {
                [fieldName]: nextMode
            });
        });
    }

    handleOpenCppCodeEditor (e) {
        const fieldName = e.currentTarget.getAttribute('data-cpp-field');
        const actualField = this.mapBlockFieldKey(fieldName);
        const modesProp = this.mapBlockFieldKey('codeModes');
        const fieldLabel = e.currentTarget.getAttribute('data-cpp-label') || fieldName;
        const cat = this.state.project.categories[this.state.selectedCategoryIndex];
        const blk = cat && cat.blocks[this.state.selectedBlockIndex];
        if (!blk || !fieldName) {
            return;
        }
        const isSprite = this.isSpriteProject();
        const isPython = this.isEditingPythonFields();
        const fieldMode = isSprite ?
            'js' :
            ((blk[modesProp] && blk[modesProp][fieldName] === 'js') ? 'js' : 'text');
        let editorLang = 'cpp';
        if (isSprite || fieldMode === 'js') {
            editorLang = 'javascript';
        } else if (isPython) {
            editorLang = 'python';
        }
        this.setState({
            focusedCppField: fieldName,
            codeEditorModal: {
                kind: 'cppField',
                fieldName: fieldName,
                actualField: actualField,
                modesProp: modesProp,
                subtitle: fieldLabel,
                language: editorLang,
                mode: fieldMode,
                allowModeSwitch: !isSprite,
                value: blk[actualField] || '',
                readOnly: false,
                useBlockParams: true
            }
        });
    }

    handleOpenLibCodeEditor () {
        const activeFile = this.state.libFiles[this.state.selectedLibIndex];
        if (!activeFile) {
            return;
        }
        const lowerPath = String(activeFile.path || '').toLowerCase();
        let lang = 'cpp';
        if (lowerPath.endsWith('.py')) {
            lang = 'python';
        } else if (lowerPath.endsWith('.js')) {
            lang = 'javascript';
        } else if (lowerPath.endsWith('.json')) {
            lang = 'json';
        }
        this.setState({
            codeEditorModal: {
                kind: 'libFile',
                libIndex: this.state.selectedLibIndex,
                subtitle: activeFile.path,
                language: lang,
                value: activeFile.content || '',
                readOnly: false,
                useBlockParams: false
            }
        });
    }

    handleOpenRawCodeEditor () {
        const {advancedTab, rawFiles, rawCodeMode} = this.state;
        const tabList = this.isSpriteProject() ? SPRITE_ADVANCED_FILE_TABS : ADVANCED_FILE_TABS;
        const activeKey = tabList.some(t => t.key === advancedTab) ? advancedTab : tabList[0].key;
        const tabMeta = tabList.find(item => item.key === activeKey);
        this.setState({
            codeEditorModal: {
                kind: 'rawFile',
                tabKey: activeKey,
                subtitle: (tabMeta && tabMeta.label) || activeKey,
                language: 'javascript',
                value: rawFiles[activeKey] || '',
                readOnly: !rawCodeMode,
                useBlockParams: false
            }
        });
    }

    handleCodeModalSave (nextValue, nextMode) {
        const modal = this.state.codeEditorModal;
        if (!modal) {
            return;
        }
        if (modal.kind === 'cppField') {
            this.updateProject(proj => {
                const cat = proj.categories[this.state.selectedCategoryIndex];
                const blk = cat && cat.blocks[this.state.selectedBlockIndex];
                if (blk) {
                    const actualField = modal.actualField || modal.fieldName;
                    const modesProp = modal.modesProp || 'codeModes';
                    blk[actualField] = nextValue;
                    if (nextMode === 'js' || nextMode === 'text') {
                        blk[modesProp] = Object.assign({}, blk[modesProp] || {}, {
                            [modal.fieldName]: nextMode
                        });
                    }
                }
            });
            this.setState({codeEditorModal: null});
            return;
        }
        if (modal.kind === 'libFile') {
            this.setState(prev => ({
                codeEditorModal: null,
                libFiles: prev.libFiles.map((item, idx) => (
                    idx === modal.libIndex ? Object.assign({}, item, {content: nextValue}) : item
                ))
            }));
            return;
        }
        if (modal.kind === 'rawFile') {
            this.setState(prev => ({
                codeEditorModal: null,
                rawCodeMode: true,
                rawFiles: Object.assign({}, prev.rawFiles, {[modal.tabKey]: nextValue})
            }));
        }
    }

    handleCodeModalCancel () {
        this.setState({codeEditorModal: null});
    }

    async handlePickSourceFiles () {
        const result = await ipcRenderer.invoke('custom-extensions:pick-source-files');
        if (!result || result.canceled) {
            return;
        }
        if (!result.ok) {
            this.setState({notice: {type: 'error', text: result.error || 'Failed to read source files.'}});
            return;
        }
        this.setState(prev => {
            const byPath = new Map(prev.libFiles.map(item => [item.path, item]));
            (result.files || []).forEach(f => byPath.set(f.path, f));
            const nextLib = Array.from(byPath.values());
            const nextRaw = prev.rawCodeMode ?
                prev.rawFiles :
                compileBuilderProject(prev.project, {hasLibrary: nextLib.length > 0});
            return {
                libFiles: nextLib,
                selectedLibIndex: Math.max(0, nextLib.length - 1),
                rawFiles: nextRaw,
                notice: {type: 'success', text: `Added ${result.files.length} source file(s) to lib/.`}
            };
        });
    }

    async handleImportLibFolder () {
        const result = await ipcRenderer.invoke('custom-extensions:pick-library-dir');
        if (!result || result.canceled) {
            return;
        }
        if (!result.ok) {
            this.setState({notice: {type: 'error', text: result.error || 'Failed to read library folder.'}});
            return;
        }
        const importedFiles = Array.isArray(result.libFiles) ? result.libFiles : [];
        this.setState(prev => {
            const nextRaw = prev.rawCodeMode ?
                prev.rawFiles :
                compileBuilderProject(prev.project, {hasLibrary: importedFiles.length > 0});
            return {
                libFiles: importedFiles,
                selectedLibIndex: 0,
                rawFiles: nextRaw,
                notice: {
                    type: 'success',
                    text: `Loaded ${importedFiles.length} file(s) from ${result.dirPath}.`
                }
            };
        });
    }

    handleCreateLibFile (e) {
        const requestedKind = e && e.currentTarget && e.currentTarget.getAttribute('data-lib-kind');
        const isPython = requestedKind === 'py' || (!requestedKind && this.isEditingPythonFields());
        const isSprite = this.isSpriteProject();
        this.setState(prev => {
            const nextNum = prev.libFiles.length + 1;
            let newFile;
            if (isPython) {
                newFile = {
                    path: `custom_lib_${nextNum}.py`,
                    content: `# MicroPython library module (imported via: import custom_lib_${nextNum})\n\n` +
                        `def hello():\n    return "MKEBlock MicroPython"\n`
                };
            } else if (isSprite) {
                newFile = {
                    path: `helper_${nextNum}.json`,
                    content: '{\n    "note": "Asset or helper data"\n}\n'
                };
            } else {
                newFile = {
                    path: `custom_lib_${nextNum}.h`,
                    content: `#ifndef CUSTOM_LIB_${nextNum}_H\n` +
                        `#define CUSTOM_LIB_${nextNum}_H\n\n#include <Arduino.h>\n\n#endif\n`
                };
            }
            const nextLib = prev.libFiles.concat([newFile]);
            const nextRaw = prev.rawCodeMode ?
                prev.rawFiles :
                compileBuilderProject(prev.project, {hasLibrary: true});
            return {
                libFiles: nextLib,
                selectedLibIndex: nextLib.length - 1,
                rawFiles: nextRaw
            };
        });
    }

    handleSelectLibFile (e) {
        const index = Number(e.currentTarget.getAttribute('data-lib-index'));
        this.setState({selectedLibIndex: index});
    }

    handleLibFileContentChange (e) {
        const value = e.target.value;
        this.setState(prev => {
            const nextLib = prev.libFiles.map((item, idx) => (
                idx === prev.selectedLibIndex ? Object.assign({}, item, {content: value}) : item
            ));
            return {libFiles: nextLib};
        });
    }

    handleDeleteLibFile (e) {
        e.stopPropagation();
        const index = Number(e.currentTarget.getAttribute('data-lib-index'));
        this.setState(prev => {
            const nextLib = prev.libFiles.filter((item, idx) => idx !== index);
            const nextRaw = prev.rawCodeMode ?
                prev.rawFiles :
                compileBuilderProject(prev.project, {hasLibrary: nextLib.length > 0});
            return {
                libFiles: nextLib,
                selectedLibIndex: Math.max(0, index - 1),
                rawFiles: nextRaw
            };
        });
    }

    handleAdvancedTabClick (e) {
        const key = e.currentTarget.getAttribute('data-adv-key');
        this.setState({advancedTab: key});
    }

    handleRawFileChange (e) {
        const value = e.target.value;
        const tabList = this.isSpriteProject() ? SPRITE_ADVANCED_FILE_TABS : ADVANCED_FILE_TABS;
        this.setState(prev => {
            const activeKey = tabList.some(t => t.key === prev.advancedTab) ? prev.advancedTab : tabList[0].key;
            return {
                rawCodeMode: true,
                rawFiles: Object.assign({}, prev.rawFiles, {[activeKey]: value})
            };
        });
    }

    handleSwitchToManualCode () {
        this.setState({
            rawCodeMode: true,
            notice: {
                type: 'info',
                text: 'Switched to Manual Code mode. Visual builder edits will not overwrite raw JS.'
            }
        });
    }

    handleSwitchToVisualBuilder () {
        this.setState(prev => ({
            rawCodeMode: false,
            mainTab: 'basic',
            rawFiles: compileBuilderProject(prev.project, {hasLibrary: prev.libFiles.length > 0}),
            notice: {
                type: 'info',
                text: 'Switched to Visual Builder mode.'
            }
        }));
    }

    handleSyncMetadataToIndexJs () {
        this.setState(prev => {
            const compiled = compileBuilderProject(prev.project, {hasLibrary: prev.libFiles.length > 0});
            return {
                rawFiles: Object.assign({}, prev.rawFiles, {indexJs: compiled.indexJs}),
                notice: {
                    type: 'success',
                    text: 'Updated index.js from Extension Info without touching blocks/generator/toolbox.'
                }
            };
        });
    }

    handleTransLocaleChange (e) {
        this.setState({activeTransLocale: e.target.value});
    }

    handleTransExtensionFieldChange (e) {
        const field = e.currentTarget.getAttribute('data-trans-field');
        const value = e.target.value;
        const loc = this.state.activeTransLocale;
        this.updateProject(proj => {
            proj.translations = proj.translations || {};
            proj.translations[loc] = proj.translations[loc] || {categories: {}, blocks: {}};
            proj.translations[loc][field] = value;
        });
    }

    handleTransCategoryChange (e) {
        const catId = e.currentTarget.getAttribute('data-cat-id');
        const value = e.target.value;
        const loc = this.state.activeTransLocale;
        this.updateProject(proj => {
            proj.translations = proj.translations || {};
            proj.translations[loc] = proj.translations[loc] || {categories: {}, blocks: {}};
            proj.translations[loc].categories = proj.translations[loc].categories || {};
            proj.translations[loc].categories[catId] = value;
        });
    }

    handleTransBlockContentChange (e) {
        const blkId = e.currentTarget.getAttribute('data-blk-id');
        const value = e.target.value;
        const loc = this.state.activeTransLocale;
        this.updateProject(proj => {
            proj.translations = proj.translations || {};
            proj.translations[loc] = proj.translations[loc] || {categories: {}, blocks: {}};
            proj.translations[loc].blocks = proj.translations[loc].blocks || {};
            proj.translations[loc].blocks[blkId] = Object.assign(
                {},
                proj.translations[loc].blocks[blkId],
                {content: value}
            );
        });
    }

    async handleImportZip () {
        this.setState({notice: null});
        const result = await ipcRenderer.invoke('custom-extensions:import-file', this.props.locale);
        if (!result || result.canceled) {
            return;
        }
        if (!result.ok) {
            this.setState({notice: {type: 'error', text: result.error || 'Failed to import extension.'}});
            return;
        }
        const names = (result.imported || []).map(item => item.name).join(', ');
        const importedTuts = Array.isArray(result.importedTutorials) ? result.importedTutorials : [];
        if (importedTuts.length > 0) {
            await this.loadTutorialsList(true);
        }
        const tutNote = importedTuts.length > 0 ?
            ` + tutorial (${importedTuts.map(t => t.id).join(', ')})` :
            '';
        this.setState({
            userExtensions: result.extensions || [],
            extensionsDir: result.extensionsDir || this.state.extensionsDir,
            notice: {type: 'success', text: `Imported extension(s): ${names}${tutNote}`}
        });
        if (this.props.onExtensionsChanged) {
            await this.props.onExtensionsChanged();
        }
    }

    async handleImportFolder () {
        this.setState({notice: null});
        const result = await ipcRenderer.invoke('custom-extensions:import-folder', this.props.locale);
        if (!result || result.canceled) {
            return;
        }
        if (!result.ok) {
            this.setState({notice: {type: 'error', text: result.error || 'Failed to import extension folder.'}});
            return;
        }
        const names = (result.imported || []).map(item => item.name).join(', ');
        const importedTuts = Array.isArray(result.importedTutorials) ? result.importedTutorials : [];
        if (importedTuts.length > 0) {
            await this.loadTutorialsList(true);
        }
        const tutNote = importedTuts.length > 0 ?
            ` + tutorial (${importedTuts.map(t => t.id).join(', ')})` :
            '';
        this.setState({
            userExtensions: result.extensions || [],
            extensionsDir: result.extensionsDir || this.state.extensionsDir,
            notice: {type: 'success', text: `Imported extension folder: ${names}${tutNote}`}
        });
        if (this.props.onExtensionsChanged) {
            await this.props.onExtensionsChanged();
        }
    }

    async handleOpenFolder () {
        const result = await ipcRenderer.invoke('custom-extensions:open-folder');
        if (result && result.extensionsDir) {
            this.setState({extensionsDir: result.extensionsDir});
        }
    }

    async loadTutorialsList (syncRuntime = false) {
        try {
            const res = await ipcRenderer.invoke('custom-tutorials:list');
            const list = res && res.ok && Array.isArray(res.tutorials) ? res.tutorials : [];
            if (syncRuntime) {
                registerCustomTutorials(list);
            }
            this.setState({tutorialsList: list});
        } catch (err) {
            // Keep existing list on IPC errors.
        }
    }

    handleBlockTutorialStepChange (e) {
        const raw = e.target.value;
        this.updateSelectedBlock(blk => {
            if (raw === '') {
                delete blk.tutorialStep;
            } else {
                const parsed = Number(raw);
                blk.tutorialStep = Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
            }
        });
    }

    handleToggleIncludeTutorial () {
        this.setState(prev => ({includeTutorialOnExport: !prev.includeTutorialOnExport}));
    }

    getOrderedNonLabelBlocks () {
        const flatBlocks = [];
        const cats = (this.state.project && this.state.project.categories) || [];
        cats.forEach(c => {
            (c.blocks || []).forEach(b => {
                if (b && b.shape !== 'label') {
                    flatBlocks.push(b);
                }
            });
        });
        return flatBlocks;
    }

    async handleCreateOrSyncTutorial () {
        const {project} = this.state;
        const meta = (project && project.meta) || {};
        let existingTutorial = null;
        if (meta.tutorialId) {
            try {
                const existingRes = await ipcRenderer.invoke('custom-tutorials:get-sources', meta.tutorialId);
                if (existingRes && existingRes.ok && existingRes.tutorial) {
                    existingTutorial = existingRes.tutorial;
                }
            } catch (err) {
                // Ignore; scaffold a fresh starter draft.
            }
        }
        const {tutorial, blockStepMap} = buildStarterTutorialFromExtension(project, {
            tutorialId: meta.tutorialId || '',
            existingTutorial
        });
        this.updateProject(proj => {
            proj.meta.tutorialId = tutorial.id;
            (proj.categories || []).forEach(cat => {
                (cat.blocks || []).forEach(blk => {
                    if (blk && blk.id && Object.prototype.hasOwnProperty.call(blockStepMap, blk.id)) {
                        blk.tutorialStep = blockStepMap[blk.id];
                    }
                });
            });
        });
        this.setState({
            tutorialStarterDraft: tutorial,
            tutorialBuilderOpen: true,
            infoDrawerOpen: false
        });
    }

    handleCloseTutorialBuilder () {
        this.setState({tutorialBuilderOpen: false});
    }

    async handleTutorialBuilderSaved (savedTutorial) {
        const savedId = savedTutorial && savedTutorial.id ? savedTutorial.id : '';
        await this.loadTutorialsList(true);
        if (savedId) {
            this.updateProject(proj => {
                proj.meta.tutorialId = savedId;
            });
        }
        this.setState({
            tutorialBuilderOpen: false,
            tutorialStarterDraft: null,
            notice: savedId ? {
                type: 'success',
                text: `Tutorial "${savedId}" saved & linked. Click "Save & Apply" to save block-help links.`
            } : null
        });
    }

    buildSavePayload (options = {}) {
        const {project, rawFiles, rawCodeMode, libFiles, originalExtensionId} = this.state;
        const extensionId = sanitizeExtensionId(project.meta.extensionId, project.meta.name || 'customExtension');
        const bundledTutorial = options.bundledTutorial ? String(options.bundledTutorial) : '';
        const files = rawCodeMode ?
            rawFiles :
            compileBuilderProject(project, {
                hasLibrary: libFiles.length > 0,
                bundledTutorial
            });

        return {
            originalExtensionId: originalExtensionId,
            extensionId: extensionId,
            files: files,
            builderProject: rawCodeMode ? null : project,
            libFiles: libFiles,
            iconDataUri: project.meta.iconDataUri || '',
            iconRelPath: project.meta.iconRelPath || ''
        };
    }

    async handleDownloadZip () {
        const meta = (this.state.project && this.state.project.meta) || {};
        const linkedTutorialId = String(meta.tutorialId || '').trim();
        const includeTut = Boolean(this.state.includeTutorialOnExport && linkedTutorialId);
        const payload = this.buildSavePayload({
            bundledTutorial: includeTut ? 'tutorial.mket' : ''
        });
        if (includeTut) {
            payload.includeTutorial = true;
            payload.tutorialId = linkedTutorialId;
        }
        const result = await ipcRenderer.invoke('custom-extensions:export-zip', payload);
        if (result && result.ok) {
            const extra = result.includedTutorial ? ' (with bundled tutorial.mket)' : '';
            this.setState({
                notice: {type: 'success', text: `Exported extension archive${extra} to ${result.filePath}`}
            });
        } else if (result && result.error) {
            this.setState({notice: {type: 'error', text: result.error}});
        }
    }

    async handleSaveExtension () {
        const {meta} = this.state.project;
        if (!String(meta.name || '').trim() && !String(meta.extensionId || '').trim()) {
            this.setState({
                infoDrawerOpen: true,
                notice: {type: 'error', text: 'Extension Name or Extension ID is required.'}
            });
            return;
        }
        this.setState({isSaving: true, notice: null});
        try {
            const payload = this.buildSavePayload();
            const result = await ipcRenderer.invoke('custom-extensions:save', payload, this.props.locale);
            if (!result || !result.ok) {
                this.setState({
                    isSaving: false,
                    notice: {type: 'error', text: (result && result.error) || 'Failed to save extension.'}
                });
                return;
            }
            this.setState({
                isSaving: false,
                originalExtensionId: result.extension.extensionId,
                userExtensions: result.extensions || [],
                extensionsDir: result.extensionsDir || this.state.extensionsDir,
                notice: {
                    type: 'success',
                    text: `Saved "${result.extension.name}" (${result.extension.extensionId}) to library.`
                }
            });
            if (this.props.onExtensionsChanged) {
                await this.props.onExtensionsChanged();
            }
        } catch (err) {
            this.setState({
                isSaving: false,
                notice: {type: 'error', text: err.message}
            });
        }
    }

    async handleEditSavedExtension (e) {
        const extensionId = e.currentTarget.getAttribute('data-extension-id');
        const result = await ipcRenderer.invoke('custom-extensions:get-sources', extensionId, this.props.locale);
        if (!result || !result.ok) {
            this.setState({
                notice: {type: 'error', text: (result && result.error) || `Failed to load "${extensionId}".`}
            });
            return;
        }
        const ext = result.extension;
        const primaryTag = Array.isArray(ext.tags) ?
            (ext.tags.find(t => t !== 'custom' && EXTENSION_TAGS.includes(t)) || 'other') :
            'other';

        const hasBuilder = Boolean(result.builderProject && Array.isArray(result.builderProject.categories));
        const isSprite = ext.target === EXTENSION_TARGETS.SPRITE ||
            Boolean(result.builderProject &&
                result.builderProject.meta &&
                result.builderProject.meta.extensionTarget === EXTENSION_TARGETS.SPRITE);
        const project = hasBuilder ?
            result.builderProject :
            Object.assign(createDefaultBuilderProject(isSprite ? 'sprite' : 'arduino'), {
                meta: {
                    name: ext.name || '',
                    extensionId: ext.extensionId || '',
                    extensionTarget: isSprite ? EXTENSION_TARGETS.SPRITE : EXTENSION_TARGETS.DEVICE,
                    version: ext.version || '0.0.1',
                    author: ext.author || '',
                    description: ext.description || '',
                    tag: primaryTag,
                    learnMore: ext.learnMore || '',
                    helpLink: ext.helpLink || '',
                    tutorialId: ext.tutorialId || '',
                    supportDevice: isSprite ?
                        [] :
                        (Array.isArray(ext.supportDevice) ? ext.supportDevice.slice() : ['*']),
                    iconDataUri: ext.iconURL && ext.iconURL.startsWith('data:') ? ext.iconURL : '',
                    iconRelPath: ext.rawIconRelPath || ''
                }
            });

        this.setState({
            savedDrawerOpen: false,
            infoDrawerOpen: false,
            rawCodeMode: !hasBuilder,
            mainTab: hasBuilder ? 'basic' : 'advanced',
            advancedTab: isSprite ? 'extensionJs' : 'blocksJs',
            originalExtensionId: ext.extensionId,
            project: project,
            rawFiles: result.files,
            libFiles: Array.isArray(result.libFiles) ? result.libFiles : [],
            selectedLibIndex: 0,
            selectedCategoryIndex: 0,
            selectedBlockIndex: 0,
            editingCategoryIndex: null,
            selectedParamIndex: 0,
            notice: {
                type: 'info',
                text: hasBuilder ?
                    `Loaded "${ext.name}" in Visual Builder.` :
                    `Loaded "${ext.name}" in Advanced Code mode (hand-coded extension without builder.json).`
            }
        });
    }

    async handleExportSavedExtension (e) {
        const extensionId = e.currentTarget.getAttribute('data-extension-id');
        const result = await ipcRenderer.invoke('custom-extensions:export-zip', {extensionId});
        if (result && result.ok) {
            this.setState({
                notice: {type: 'success', text: `Exported "${extensionId}" to ${result.filePath}`}
            });
        } else if (result && result.error) {
            this.setState({notice: {type: 'error', text: result.error}});
        }
    }

    async handleDeleteSavedExtension (e) {
        const extensionId = e.currentTarget.getAttribute('data-extension-id');
        if (this.props.onBeforeDeleteExtension) {
            this.props.onBeforeDeleteExtension(extensionId);
        }
        const result = await ipcRenderer.invoke('custom-extensions:delete', extensionId, this.props.locale);
        if (result && result.ok) {
            this.setState({
                userExtensions: result.extensions || [],
                notice: {type: 'success', text: `Removed custom extension "${extensionId}".`}
            });
            if (this.props.onExtensionsChanged) {
                await this.props.onExtensionsChanged();
            }
        } else if (result && result.error) {
            this.setState({notice: {type: 'error', text: result.error}});
        }
    }

    handleDismissNotice () {
        this.setState({notice: null});
    }

    renderInfoDrawer () {
        const {meta} = this.state.project;
        const isSprite = this.isSpriteProject();
        const langMode = this.getDeviceLangMode();
        const showSpriteTargetOption = this.state.allowSpriteBuilder || isSprite;
        return (
            <div className={styles.drawerPanel}>
                <div className={styles.drawerHeader}>
                    <h4 className={styles.drawerTitle}>Extension Metadata &amp; Target</h4>
                    <button
                        className={`${styles.button} ${styles.buttonSmall}`}
                        type="button"
                        onClick={this.handleToggleInfoDrawer}
                    >
                        Done
                    </button>
                </div>
                <div className={styles.formGrid}>
                    <div className={`${styles.field} ${styles.fieldFull}`}>
                        <label className={styles.label}>Target Platform / Runtime</label>
                        <div className={styles.chipBar}>
                            <button
                                className={(!isSprite && langMode === 'arduino') ?
                                    `${styles.button} ${styles.buttonPrimary} ${styles.buttonSmall}` :
                                    `${styles.button} ${styles.buttonSmall}`}
                                data-target-mode="arduino"
                                type="button"
                                onClick={this.handleTargetModeChange}
                            >
                                Device · Arduino (C++)
                            </button>
                            <button
                                className={(!isSprite && langMode === 'python') ?
                                    `${styles.button} ${styles.buttonPrimary} ${styles.buttonSmall}` :
                                    `${styles.button} ${styles.buttonSmall}`}
                                data-target-mode="micropython"
                                type="button"
                                onClick={this.handleTargetModeChange}
                            >
                                Device · MicroPython
                            </button>
                            <button
                                className={(!isSprite && langMode === 'dual') ?
                                    `${styles.button} ${styles.buttonPrimary} ${styles.buttonSmall}` :
                                    `${styles.button} ${styles.buttonSmall}`}
                                data-target-mode="dual"
                                type="button"
                                onClick={this.handleTargetModeChange}
                            >
                                Device · Hybrid (C++ &amp; MicroPython)
                            </button>
                            {showSpriteTargetOption ? (
                                <button
                                    className={isSprite ?
                                        `${styles.button} ${styles.buttonPrimary} ${styles.buttonSmall}` :
                                        `${styles.button} ${styles.buttonSmall}`}
                                    data-target-mode="sprite"
                                    type="button"
                                    onClick={this.handleTargetModeChange}
                                >
                                    Sprite / Stage (JavaScript · MKE Internal)
                                </button>
                            ) : null}
                        </div>
                    </div>
                    <div className={styles.field}>
                        <label className={styles.label}>Extension Name *</label>
                        <input
                            className={styles.input}
                            name="name"
                            type="text"
                            value={meta.name}
                            onChange={this.handleMetaNameChange}
                        />
                    </div>
                    <div className={styles.field}>
                        <label className={styles.label}>Extension ID</label>
                        <input
                            className={styles.input}
                            name="extensionId"
                            type="text"
                            value={meta.extensionId}
                            onChange={this.handleMetaIdChange}
                        />
                    </div>
                    <div className={styles.field}>
                        <label className={styles.label}>Version</label>
                        <input
                            className={styles.input}
                            name="version"
                            type="text"
                            value={meta.version}
                            onChange={this.handleMetaFieldChange}
                        />
                    </div>
                    <div className={styles.field}>
                        <label className={styles.label}>Author</label>
                        <input
                            className={styles.input}
                            name="author"
                            type="text"
                            value={meta.author}
                            onChange={this.handleMetaFieldChange}
                        />
                    </div>
                    <div className={styles.field}>
                        <label className={styles.label}>Category Tag</label>
                        <select
                            className={styles.select}
                            name="tag"
                            value={meta.tag}
                            onChange={this.handleMetaFieldChange}
                        >
                            {EXTENSION_TAGS.map(tag => (
                                <option
                                    key={tag}
                                    value={tag}
                                >
                                    {tag}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className={styles.field}>
                        <label className={styles.label}>Help Link</label>
                        <input
                            className={styles.input}
                            name="helpLink"
                            placeholder="https://makeredu.vn/docs/ext-help"
                            type="text"
                            value={meta.helpLink}
                            onChange={this.handleMetaFieldChange}
                        />
                    </div>
                    <div className={styles.field}>
                        <label className={styles.label}>Linked In-App Tutorial</label>
                        <div className={styles.includeInputRow}>
                            <select
                                className={styles.select}
                                name="tutorialId"
                                value={meta.tutorialId || ''}
                                onChange={this.handleMetaFieldChange}
                            >
                                <option value="">-- None --</option>
                                {(this.state.tutorialsList || []).map(tut => (
                                    <option
                                        key={tut.id}
                                        value={tut.id}
                                    >
                                        {`${pickLocalizedField(tut.name, this.props.locale) || tut.id} (${tut.id})`}
                                    </option>
                                ))}
                                {meta.tutorialId &&
                                    !(this.state.tutorialsList || []).some(t => t.id === meta.tutorialId) ? (
                                        <option value={meta.tutorialId}>{`${meta.tutorialId} (External)`}</option>
                                    ) : null}
                            </select>
                            <button
                                className={styles.button}
                                title="Generate or sync a starter step-by-step tutorial from your blocks"
                                type="button"
                                onClick={this.handleCreateOrSyncTutorial}
                            >
                                + Create / Sync
                            </button>
                        </div>
                    </div>
                    <div className={styles.field}>
                        <label className={styles.label}>Learn More Link (Optional)</label>
                        <input
                            className={styles.input}
                            name="learnMore"
                            placeholder="https://makeredu.vn/docs/ext"
                            type="text"
                            value={meta.learnMore || ''}
                            onChange={this.handleMetaFieldChange}
                        />
                    </div>
                    <div className={`${styles.field} ${styles.fieldFull}`}>
                        <label className={styles.label}>Description</label>
                        <input
                            className={styles.input}
                            name="description"
                            type="text"
                            value={meta.description}
                            onChange={this.handleMetaFieldChange}
                        />
                    </div>
                    <div className={`${styles.field} ${styles.fieldFull}`}>
                        <label className={styles.label}>Extension Icon</label>
                        <div className={styles.includeInputRow}>
                            <button
                                className={styles.button}
                                type="button"
                                onClick={this.handlePickIcon}
                            >
                                Choose Image (PNG / SVG)
                            </button>
                            {meta.iconDataUri ? (
                                <button
                                    className={styles.button}
                                    type="button"
                                    onClick={this.handleClearIcon}
                                >
                                    Clear Icon
                                </button>
                            ) : null}
                        </div>
                    </div>
                    {isSprite ? (
                        <div className={`${styles.field} ${styles.fieldFull}`}>
                            <label className={styles.label}>Runtime Environment</label>
                            <span className={styles.hint}>
                                Sprite / Stage JavaScript VM extension (IoT HTTP/MQTT, AI APIs, Upload Mode
                                Broadcast compatible). Saved to local extensions and shown in Sprite Add Extension.
                            </span>
                        </div>
                    ) : (
                        <div className={`${styles.field} ${styles.fieldFull}`}>
                            <label className={styles.label}>Supported Devices</label>
                            <div className={styles.deviceGrid}>
                                {SUPPORTED_DEVICE_OPTIONS.map(dev => (
                                    <label
                                        className={styles.checkboxLabel}
                                        key={dev.id}
                                    >
                                        <input
                                            checked={(meta.supportDevice || []).includes(dev.id)}
                                            data-device-id={dev.id}
                                            type="checkbox"
                                            onChange={this.handleSupportDeviceToggle}
                                        />
                                        {dev.label}
                                    </label>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        );
    }

    getVisibleUserExtensions () {
        const {userExtensions, allowSpriteBuilder} = this.state;
        if (allowSpriteBuilder) {
            return userExtensions;
        }
        return userExtensions.filter(ext => ext && ext.target !== EXTENSION_TARGETS.SPRITE);
    }

    renderSavedDrawer () {
        const {extensionsDir} = this.state;
        const visibleExtensions = this.getVisibleUserExtensions();
        return (
            <div className={styles.drawerPanel}>
                <div className={styles.drawerHeader}>
                    <h4 className={styles.drawerTitle}>
                        Installed Custom Extensions ({visibleExtensions.length})
                    </h4>
                    <div className={styles.itemActions}>
                        <button
                            className={`${styles.button} ${styles.buttonSmall}`}
                            type="button"
                            onClick={this.handleImportFolder}
                        >
                            Import Folder
                        </button>
                        <button
                            className={`${styles.button} ${styles.buttonSmall}`}
                            type="button"
                            onClick={this.handleOpenFolder}
                        >
                            Open Folder
                        </button>
                        <button
                            className={`${styles.button} ${styles.buttonSmall}`}
                            type="button"
                            onClick={this.handleToggleSavedDrawer}
                        >
                            Close
                        </button>
                    </div>
                </div>
                {extensionsDir ? (
                    <p className={styles.hint}>
                        Directory: <code>{extensionsDir}</code>
                    </p>
                ) : null}
                <div className={styles.savedList}>
                    {visibleExtensions.length === 0 ? (
                        <span className={styles.hint}>
                            No custom extensions installed yet.
                        </span>
                    ) : visibleExtensions.map(ext => (
                        <div
                            className={styles.savedItem}
                            key={ext.extensionId}
                        >
                            <div className={styles.savedItemMain}>
                                {ext.iconURL ? (
                                    <img
                                        alt={ext.name}
                                        className={styles.savedItemThumb}
                                        src={ext.iconURL}
                                    />
                                ) : null}
                                <div className={styles.savedItemInfo}>
                                    <span className={styles.savedItemName}>
                                        {ext.name} (v{ext.version || '0.0.1'})
                                    </span>
                                    <span className={styles.savedItemMeta}>
                                        {ext.target === 'sprite' ?
                                            `ID: ${ext.extensionId} • Target: Sprite (JS)` :
                                            `ID: ${ext.extensionId} • Supports: ` +
                                                `${(ext.supportDevice || ['*']).join(', ')}`}
                                    </span>
                                </div>
                            </div>
                            <div className={styles.savedItemActions}>
                                <button
                                    className={`${styles.button} ${styles.buttonSmall}`}
                                    data-extension-id={ext.extensionId}
                                    type="button"
                                    onClick={this.handleEditSavedExtension}
                                >
                                    Edit
                                </button>
                                <button
                                    className={`${styles.button} ${styles.buttonSmall}`}
                                    data-extension-id={ext.extensionId}
                                    type="button"
                                    onClick={this.handleExportSavedExtension}
                                >
                                    Export .zip
                                </button>
                                <button
                                    className={`${styles.button} ${styles.buttonDanger} ${styles.buttonSmall}`}
                                    data-extension-id={ext.extensionId}
                                    type="button"
                                    onClick={this.handleDeleteSavedExtension}
                                >
                                    Delete
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        );
    }

    renderBasicTab () {
        if (this.state.rawCodeMode) {
            return (
                <div className={styles.columnCard}>
                    <div className={styles.settingsScroll}>
                        <div className={`${styles.noticeStrip} ${styles.noticeInfo}`}>
                            <span>
                                This extension is currently in Manual Code mode (loaded from raw JS files).
                                Use &ldquo;Advanced configuration&rdquo; to edit its JS directly, or switch to
                                Visual Builder to design blocks visually.
                            </span>
                            <button
                                className={`${styles.button} ${styles.buttonPrimary}`}
                                type="button"
                                onClick={this.handleSwitchToVisualBuilder}
                            >
                                Switch to Visual Builder
                            </button>
                        </div>
                    </div>
                </div>
            );
        }

        const categories = this.state.project.categories || [];
        const currentCategory = this.getCurrentCategory();
        const blocks = (currentCategory && currentCategory.blocks) || [];
        const currentBlock = this.getCurrentBlock();
        const params = (currentBlock && currentBlock.params) || [];
        const activeParam = params[this.state.selectedParamIndex] || params[0] || null;
        const activeParamIndex = activeParam ? params.indexOf(activeParam) : 0;

        return (
            <div className={styles.columnsLayout}>
                <div className={styles.columnCard}>
                    <div className={styles.columnHeader}>
                        <span>Block category</span>
                    </div>
                    <div className={styles.columnBody}>
                        {categories.map((cat, idx) => (
                            <React.Fragment key={cat.id || idx}>
                                <div
                                    className={idx === this.state.selectedCategoryIndex ?
                                        `${styles.catItem} ${styles.itemSelected}` :
                                        styles.catItem}
                                    data-cat-index={idx}
                                    onClick={this.handleSelectCategory}
                                >
                                    <div className={styles.catItemMain}>
                                        <span
                                            className={styles.colorDot}
                                            style={{backgroundColor: normalizeHexColor(cat.color, '#00BFA5')}}
                                        />
                                        <span className={styles.itemLabel}>{cat.name || 'Category'}</span>
                                    </div>
                                    <div className={styles.itemActions}>
                                        <button
                                            className={styles.iconBtn}
                                            data-cat-index={idx}
                                            data-dir="up"
                                            disabled={idx === 0}
                                            title="Move category up"
                                            type="button"
                                            onClick={this.handleMoveCategory}
                                        >
                                            ↑
                                        </button>
                                        <button
                                            className={styles.iconBtn}
                                            data-cat-index={idx}
                                            data-dir="down"
                                            disabled={idx === categories.length - 1}
                                            title="Move category down"
                                            type="button"
                                            onClick={this.handleMoveCategory}
                                        >
                                            ↓
                                        </button>
                                        <button
                                            className={styles.iconBtn}
                                            data-cat-index={idx}
                                            title="Edit category"
                                            type="button"
                                            onClick={this.handleStartEditCategory}
                                        >
                                            ✎
                                        </button>
                                        <button
                                            className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                                            data-cat-index={idx}
                                            title="Delete category"
                                            type="button"
                                            onClick={this.handleDeleteCategory}
                                        >
                                            🗑
                                        </button>
                                    </div>
                                </div>
                                {this.state.editingCategoryIndex === idx ? (
                                    <div className={styles.inlineCatEditor}>
                                        <input
                                            className={styles.input}
                                            placeholder="Category name"
                                            type="text"
                                            value={cat.name}
                                            onChange={this.handleCategoryNameChange}
                                        />
                                        <div className={styles.colorPalette}>
                                            {CATEGORY_COLORS.map(colorHex => (
                                                <button
                                                    className={normalizeHexColor(cat.color, '') === colorHex ?
                                                        `${styles.colorSwatch} ${styles.colorSwatchActive}` :
                                                        styles.colorSwatch}
                                                    data-color={colorHex}
                                                    key={colorHex}
                                                    style={{backgroundColor: colorHex}}
                                                    type="button"
                                                    onClick={this.handleCategoryColorClick}
                                                />
                                            ))}
                                        </div>
                                        <div className={styles.customColorRow}>
                                            <input
                                                className={styles.colorPickerInput}
                                                title="Pick custom category color"
                                                type="color"
                                                value={normalizeHexColor(cat.color, '#00BFA5')}
                                                onChange={this.handleCategoryColorTextChange}
                                            />
                                            <input
                                                className={styles.hexColorInput}
                                                maxLength={7}
                                                placeholder="#00BFA5"
                                                title="Custom Hex color (#RRGGBB)"
                                                type="text"
                                                value={cat.color || '#00BFA5'}
                                                onChange={this.handleCategoryColorTextChange}
                                            />
                                        </div>
                                        <button
                                            className={`${styles.button} ${styles.buttonSmall}`}
                                            type="button"
                                            onClick={this.handleStopEditCategory}
                                        >
                                            Done
                                        </button>
                                    </div>
                                ) : null}
                            </React.Fragment>
                        ))}
                    </div>
                    <div className={styles.columnFooter}>
                        <button
                            className={styles.addCircleBtn}
                            title="Add block category"
                            type="button"
                            onClick={this.handleAddCategory}
                        >
                            +
                        </button>
                    </div>
                </div>

                <div className={styles.columnCard}>
                    <div className={styles.columnHeader}>
                        <span>Blocks list</span>
                        <span className={styles.hint}>{blocks.length}</span>
                    </div>
                    <div className={styles.columnBody}>
                        {blocks.length === 0 ? (
                            <span className={styles.hint}>Click + below to add a block.</span>
                        ) : blocks.map((blk, idx) => (
                            <div
                                className={idx === this.state.selectedBlockIndex ?
                                    `${styles.blkItem} ${styles.itemSelected}` :
                                    styles.blkItem}
                                data-blk-index={idx}
                                key={`${blk.id}-${idx}`}
                                onClick={this.handleSelectBlock}
                            >
                                <div className={styles.blkItemMain}>
                                    <span className={styles.blkItemLabel}>
                                        {blk.content || blk.id}
                                    </span>
                                </div>
                                <div className={styles.itemActions}>
                                    <button
                                        className={styles.iconBtn}
                                        data-blk-index={idx}
                                        data-dir="up"
                                        disabled={idx === 0}
                                        title="Move block up"
                                        type="button"
                                        onClick={this.handleMoveBlock}
                                    >
                                        ↑
                                    </button>
                                    <button
                                        className={styles.iconBtn}
                                        data-blk-index={idx}
                                        data-dir="down"
                                        disabled={idx === blocks.length - 1}
                                        title="Move block down"
                                        type="button"
                                        onClick={this.handleMoveBlock}
                                    >
                                        ↓
                                    </button>
                                    <button
                                        className={styles.iconBtn}
                                        data-blk-index={idx}
                                        title="Duplicate block"
                                        type="button"
                                        onClick={this.handleDuplicateBlock}
                                    >
                                        ⧉
                                    </button>
                                    <button
                                        className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                                        data-blk-index={idx}
                                        title="Delete block"
                                        type="button"
                                        onClick={this.handleDeleteBlock}
                                    >
                                        🗑
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                    <div className={styles.columnFooter}>
                        <button
                            className={styles.addCircleBtn}
                            title="Add block"
                            type="button"
                            onClick={this.handleAddBlock}
                        >
                            +
                        </button>
                    </div>
                    {(!this.isSpriteProject() && currentCategory) ? (() => {
                        const presets = Array.isArray(currentCategory.toolboxPresets) ?
                            currentCategory.toolboxPresets :
                            [];
                        const allExtBlocks = this.getAllExtensionBlocks();
                        return (
                            <div className={styles.toolboxPresetBox}>
                                <div className={styles.labelRow}>
                                    <span className={styles.label}>
                                        {`Toolbox Presets (${presets.length})`}
                                    </span>
                                    <button
                                        className={`${styles.button} ${styles.buttonSmall}`}
                                        disabled={allExtBlocks.length === 0}
                                        title="Add compound preset (nested if or block chain)"
                                        type="button"
                                        onClick={this.handleAddToolboxPreset}
                                    >
                                        + Preset
                                    </button>
                                </div>
                                {presets.length === 0 ? (
                                    <span className={styles.hint}>
                                        Ghép lồng 2 khối if hoặc chuỗi khối trong toolbox.js (như MFRC522).
                                    </span>
                                ) : presets.map((preset, presetIdx) => (
                                    <div
                                        className={styles.toolboxPresetCard}
                                        key={preset.id || `preset-${presetIdx}`}
                                    >
                                        <div className={styles.toolboxPresetHeader}>
                                            <select
                                                className={styles.select}
                                                data-preset-index={presetIdx}
                                                value={preset.mode === 'chain' ? 'chain' : 'nested_if'}
                                                onChange={this.handleToolboxPresetModeChange}
                                            >
                                                <option value="nested_if">Nested if / C-block</option>
                                                <option value="chain">Block Chain (&lt;next&gt;)</option>
                                            </select>
                                            <button
                                                className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                                                data-preset-index={presetIdx}
                                                title="Delete preset"
                                                type="button"
                                                onClick={this.handleDeleteToolboxPreset}
                                            >
                                                ×
                                            </button>
                                        </div>
                                        {(preset.blocks || []).map((stepBlockId, stepIdx) => (
                                            <div
                                                className={styles.toolboxPresetStepRow}
                                                key={`p-${presetIdx}-s-${stepIdx}`}
                                            >
                                                <span className={styles.toolboxPresetStepBadge}>
                                                    {preset.mode === 'chain' ? `#${stepIdx + 1}` : `L${stepIdx + 1}`}
                                                </span>
                                                <select
                                                    className={styles.select}
                                                    data-preset-index={presetIdx}
                                                    data-step-index={stepIdx}
                                                    value={stepBlockId || ''}
                                                    onChange={this.handleToolboxPresetStepChange}
                                                >
                                                    <option value="">-- Select block --</option>
                                                    {allExtBlocks.map(b => (
                                                        <option
                                                            key={`opt-${b.id}`}
                                                            value={b.id}
                                                        >
                                                            {`${b.content} (${b.shape})`}
                                                        </option>
                                                    ))}
                                                </select>
                                                <button
                                                    className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                                                    data-preset-index={presetIdx}
                                                    data-step-index={stepIdx}
                                                    title="Remove step"
                                                    type="button"
                                                    onClick={this.handleRemoveToolboxPresetStep}
                                                >
                                                    ×
                                                </button>
                                            </div>
                                        ))}
                                        <button
                                            className={`${styles.button} ${styles.buttonSmall}`}
                                            data-preset-index={presetIdx}
                                            type="button"
                                            onClick={this.handleAddToolboxPresetStep}
                                        >
                                            + Add Step
                                        </button>
                                    </div>
                                ))}
                            </div>
                        );
                    })() : null}
                </div>

                <div className={styles.columnCard}>
                    <div className={styles.columnHeader}>
                        <span>Blocks settings</span>
                    </div>
                    {currentBlock ? (
                        <div className={styles.settingsScroll}>
                            <BlockPreview
                                allBlocks={this.getAllExtensionBlocks()}
                                block={currentBlock}
                                color={currentCategory ? currentCategory.color : '#00BFA5'}
                            />

                            <div className={styles.formGrid}>
                                <div className={styles.field}>
                                    <label className={styles.label}>Block Shape</label>
                                    <select
                                        className={styles.select}
                                        name="shape"
                                        value={currentBlock.shape || 'statement'}
                                        onChange={this.handleBlockFieldChange}
                                    >
                                        {BLOCK_SHAPES.map(shape => (
                                            <option
                                                key={shape.value}
                                                value={shape.value}
                                            >
                                                {shape.label}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div className={styles.field}>
                                    <label className={styles.label}>Block ID (Opcode)</label>
                                    <input
                                        className={styles.input}
                                        name="id"
                                        type="text"
                                        value={currentBlock.id || ''}
                                        onChange={this.handleBlockFieldChange}
                                    />
                                </div>
                            </div>

                            {(!this.isSpriteProject() && currentBlock.shape === 'boolean') ? (
                                <div className={styles.field}>
                                    <label className={styles.checkboxToggleRow}>
                                        <input
                                            checked={Boolean(currentBlock.wrapInControlIf)}
                                            type="checkbox"
                                            onChange={this.handleBlockWrapIfToggle}
                                        />
                                        <span>Wrap in control_if (nếu &lt;...&gt; thì) in Toolbox</span>
                                    </label>
                                    <span className={styles.hint}>
                                        Xuất khối này trong <code>toolbox.js</code> nằm sẵn bên trong khối
                                        {' '}<code>control_if</code> (giống MFRC522).
                                    </span>
                                </div>
                            ) : null}

                            {currentBlock.shape === 'label' ? null : (
                                <div className={styles.formGrid}>
                                    <div className={styles.field}>
                                        <label className={styles.label}>Right-Click Tutorial Step</label>
                                        <select
                                            className={styles.select}
                                            value={(typeof currentBlock.tutorialStep === 'undefined' ||
                                                currentBlock.tutorialStep === null ||
                                                currentBlock.tutorialStep === '') ?
                                                '' :
                                                String(currentBlock.tutorialStep)}
                                            onChange={this.handleBlockTutorialStepChange}
                                        >
                                            <option value="">Extension Default (Step 1)</option>
                                            {this.getOrderedNonLabelBlocks().map((b, sIdx) => {
                                                const snippet = String(b.content || b.id || '').slice(0, 36);
                                                return (
                                                    <option
                                                        key={`step-${b.id || sIdx}-${sIdx}`}
                                                        value={String(sIdx)}
                                                    >
                                                        {`Step ${sIdx + 1}: ${snippet}`}
                                                    </option>
                                                );
                                            })}
                                        </select>
                                    </div>
                                    <div className={styles.field}>
                                        <label className={styles.label}>Block Help URL (Override)</label>
                                        <input
                                            className={styles.input}
                                            name="helpLink"
                                            placeholder="Optional https://... for this block"
                                            type="text"
                                            value={currentBlock.helpLink || ''}
                                            onChange={this.handleBlockFieldChange}
                                        />
                                    </div>
                                </div>
                            )}

                            <div className={`${styles.field} ${styles.contentFieldWrap}`}>
                                <div className={styles.labelRow}>
                                    <label className={styles.label}>Content</label>
                                    {currentBlock.shape === 'label' ? null : (
                                        <div className={styles.chipBar}>
                                            <button
                                                className={styles.chipBtn}
                                                data-param-type="number"
                                                type="button"
                                                onClick={this.handleInsertParamToken}
                                            >
                                                + Number
                                            </button>
                                            <button
                                                className={styles.chipBtn}
                                                data-param-type="string"
                                                type="button"
                                                onClick={this.handleInsertParamToken}
                                            >
                                                + String
                                            </button>
                                            <button
                                                className={styles.chipBtn}
                                                data-param-type="dropdown"
                                                type="button"
                                                onClick={this.handleInsertParamToken}
                                            >
                                                + Dropdown
                                            </button>
                                            <button
                                                className={styles.chipBtn}
                                                data-param-type="boolean"
                                                type="button"
                                                onClick={this.handleInsertParamToken}
                                            >
                                                + Boolean
                                            </button>
                                            <button
                                                className={styles.chipBtn}
                                                data-param-type="checkbox"
                                                type="button"
                                                onClick={this.handleInsertParamToken}
                                            >
                                                + Checkbox
                                            </button>
                                            <button
                                                className={styles.chipBtn}
                                                data-param-type="color"
                                                type="button"
                                                onClick={this.handleInsertParamToken}
                                            >
                                                + Color
                                            </button>
                                            <button
                                                className={styles.chipBtn}
                                                data-param-type="matrix"
                                                type="button"
                                                onClick={this.handleInsertParamToken}
                                            >
                                                + Matrix
                                            </button>
                                            <button
                                                className={styles.chipBtn}
                                                data-param-type="pin"
                                                type="button"
                                                onClick={this.handleInsertParamToken}
                                            >
                                                + Pin
                                            </button>
                                            <button
                                                className={styles.chipBtn}
                                                data-param-type="angle"
                                                type="button"
                                                onClick={this.handleInsertParamToken}
                                            >
                                                + Angle
                                            </button>
                                            <button
                                                className={styles.chipBtn}
                                                data-param-type="note"
                                                type="button"
                                                onClick={this.handleInsertParamToken}
                                            >
                                                + Note
                                            </button>
                                            <button
                                                className={styles.chipBtn}
                                                data-param-type="slider"
                                                type="button"
                                                onClick={this.handleInsertParamToken}
                                            >
                                                + Slider
                                            </button>
                                            <button
                                                className={styles.chipBtn}
                                                data-param-type="iconmenu"
                                                type="button"
                                                onClick={this.handleInsertParamToken}
                                            >
                                                + Icon Menu
                                            </button>
                                            <button
                                                className={styles.chipBtn}
                                                data-param-type="image"
                                                type="button"
                                                onClick={this.handleInsertParamToken}
                                            >
                                                + Icon
                                            </button>
                                        </div>
                                    )}
                                </div>
                                <input
                                    className={styles.input}
                                    name="content"
                                    placeholder="Define block content. Type @ or click + buttons to insert a parameter."
                                    type="text"
                                    value={currentBlock.content || ''}
                                    onChange={this.handleBlockContentChange}
                                    onKeyDown={this.handleContentKeyDown}
                                />
                                {this.state.atMenuOpen && currentBlock.shape !== 'label' ? (
                                    <div className={styles.atMenu}>
                                        <div className={styles.atMenuHeader}>Select Parameter Type</div>
                                        {PARAM_TYPES.map(pt => (
                                            <button
                                                className={styles.atMenuItem}
                                                data-param-type={pt.value}
                                                key={`at-${pt.value}`}
                                                type="button"
                                                onClick={this.handlePickAtParam}
                                            >
                                                <span>{pt.label}</span>
                                                <span className={styles.hint}>{`{${pt.value}}`}</span>
                                            </button>
                                        ))}
                                    </div>
                                ) : null}
                                {currentBlock.shape === 'label' ? null : (
                                    <span className={styles.hint}>
                                        Type <code>@</code> or use <code>{'{paramName}'}</code> to add block parameters.
                                    </span>
                                )}
                            </div>

                            {currentBlock.shape !== 'label' && params.length > 0 && activeParam ? (
                                <div className={styles.paramBox}>
                                    <div className={styles.paramTabs}>
                                        {params.map((p, pIdx) => (
                                            <button
                                                className={pIdx === activeParamIndex ?
                                                    `${styles.paramTab} ${styles.paramTabActive}` :
                                                    styles.paramTab}
                                                data-param-index={pIdx}
                                                key={`${p.name}-${pIdx}`}
                                                type="button"
                                                onClick={this.handleSelectParamTab}
                                            >
                                                {`${p.name} (${p.type})`}
                                            </button>
                                        ))}
                                    </div>
                                    <div className={styles.paramBody}>
                                        <div className={styles.formGrid}>
                                            <div className={styles.field}>
                                                <label className={styles.label}>Parameter name</label>
                                                <input
                                                    className={styles.input}
                                                    type="text"
                                                    value={activeParam.name}
                                                    onChange={this.handleParamNameChange}
                                                />
                                            </div>
                                            <div className={styles.field}>
                                                <label className={styles.label}>Parameter type</label>
                                                <select
                                                    className={styles.select}
                                                    value={activeParam.type}
                                                    onChange={this.handleParamTypeChange}
                                                >
                                                    {PARAM_TYPES.map(pt => (
                                                        <option
                                                            key={pt.value}
                                                            value={pt.value}
                                                        >
                                                            {pt.label}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                        </div>

                                        {activeParam.type === 'dropdown' ? (
                                            <div className={styles.field}>
                                                <div className={styles.labelRow}>
                                                    <label className={styles.label}>
                                                        Dropdown list configuration (Label / Value)
                                                    </label>
                                                    <div className={styles.chipBar}>
                                                        <button
                                                            className={`${styles.button} ${styles.buttonSmall}`}
                                                            type="button"
                                                            onClick={this.handleToggleBatchDropdown}
                                                        >
                                                            Batch Add
                                                        </button>
                                                        <button
                                                            className={`${styles.button} ${styles.buttonSmall}`}
                                                            type="button"
                                                            onClick={this.handleAddDropdownOption}
                                                        >
                                                            + Add Option
                                                        </button>
                                                    </div>
                                                </div>
                                                {this.state.batchDropdownOpen ? (
                                                    <div className={styles.batchBox}>
                                                        <span className={styles.hint}>
                                                            Enter options separated by commas
                                                            {' '}(e.g. <code>(cm)=1, (inch)=0</code> or
                                                            {' '}<code>1, 2, 3</code>):
                                                        </span>
                                                        <div className={styles.includeInputRow}>
                                                            <input
                                                                className={styles.input}
                                                                placeholder="(cm)=1, (inch)=0"
                                                                type="text"
                                                                value={this.state.batchDropdownText}
                                                                onChange={this.handleBatchDropdownTextChange}
                                                            />
                                                            <button
                                                                className={`${styles.button} ${styles.buttonPrimary}`}
                                                                type="button"
                                                                onClick={this.handleApplyBatchDropdown}
                                                            >
                                                                Apply
                                                            </button>
                                                        </div>
                                                    </div>
                                                ) : null}
                                                {(activeParam.options || []).map((opt, optIdx) => (
                                                    <div
                                                        className={styles.dropdownRow}
                                                        key={`opt-${optIdx}`}
                                                    >
                                                        <input
                                                            className={styles.input}
                                                            data-opt-field="label"
                                                            data-opt-index={optIdx}
                                                            placeholder="Label (e.g. cm)"
                                                            type="text"
                                                            value={opt.label}
                                                            onChange={this.handleDropdownOptionChange}
                                                        />
                                                        <input
                                                            className={styles.input}
                                                            data-opt-field="value"
                                                            data-opt-index={optIdx}
                                                            placeholder="Code value (e.g. 1)"
                                                            type="text"
                                                            value={opt.value}
                                                            onChange={this.handleDropdownOptionChange}
                                                        />
                                                        <button
                                                            className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                                                            data-opt-index={optIdx}
                                                            type="button"
                                                            onClick={this.handleRemoveDropdownOption}
                                                        >
                                                            ×
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (activeParam.type === 'image' ? (
                                            <div className={styles.field}>
                                                <label className={styles.label}>Block Icon (PNG / SVG)</label>
                                                <div className={styles.iconParamRow}>
                                                    <div
                                                        className={styles.iconParamThumb}
                                                        style={{
                                                            backgroundColor: normalizeHexColor(
                                                                currentCategory ? currentCategory.color : '#00BFA5',
                                                                '#00BFA5'
                                                            )
                                                        }}
                                                    >
                                                        {activeParam.imageDataUri ? (
                                                            <img
                                                                alt={activeParam.name}
                                                                src={activeParam.imageDataUri}
                                                                style={{
                                                                    width: `${Math.max(14, Math.min(28, Number(activeParam.size) || 20))}px`, // eslint-disable-line max-len
                                                                    height: `${Math.max(14, Math.min(28, Number(activeParam.size) || 20))}px`, // eslint-disable-line max-len
                                                                    objectFit: 'contain'
                                                                }}
                                                            />
                                                        ) : (
                                                            <span style={{color: '#ffffff', fontSize: '0.68rem'}}>
                                                                icon
                                                            </span>
                                                        )}
                                                    </div>
                                                    <label className={styles.iconFileLabel}>
                                                        Choose Icon...
                                                        <input
                                                            accept="image/png,image/jpeg,image/svg+xml,image/gif"
                                                            style={{display: 'none'}}
                                                            type="file"
                                                            onChange={this.handlePickParamImage}
                                                        />
                                                    </label>
                                                    <select
                                                        className={styles.iconSizeSelect}
                                                        title="Icon size inside block"
                                                        value={String(Number(activeParam.size) || 20)}
                                                        onChange={this.handleParamSizeChange}
                                                    >
                                                        <option value="16">16 x 16</option>
                                                        <option value="20">20 x 20</option>
                                                        <option value="24">24 x 24</option>
                                                        <option value="28">28 x 28</option>
                                                    </select>
                                                    {activeParam.imageDataUri ? (
                                                        <button
                                                            className={`${styles.button} ${styles.buttonSmall}`}
                                                            type="button"
                                                            onClick={this.handleClearParamImage}
                                                        >
                                                            Clear
                                                        </button>
                                                    ) : null}
                                                </div>
                                                <span className={styles.hint}>
                                                    Mẹo: Đặt <code>{`{${activeParam.name}}`}</code> ở đầu
                                                    {' '}Content để hiển thị icon bên trái khối.
                                                </span>
                                            </div>
                                        ) : (activeParam.type === 'color' ? (
                                            <div className={styles.field}>
                                                <label className={styles.label}>Default color (#RRGGBB)</label>
                                                <div className={styles.colorPickerRow}>
                                                    <input
                                                        className={styles.colorInputSwatch}
                                                        type="color"
                                                        value={normalizeHexColor(activeParam.defaultValue, '#ff0000')}
                                                        onChange={this.handleParamDefaultChange}
                                                    />
                                                    <input
                                                        className={styles.input}
                                                        placeholder="#ff0000"
                                                        type="text"
                                                        value={activeParam.defaultValue || '#ff0000'}
                                                        onChange={this.handleParamDefaultChange}
                                                    />
                                                </div>
                                                <span className={styles.hint}>
                                                    Code nhận chuỗi màu dạng <code>#ff0000</code>. Ở JS mode có thể
                                                    {' '}đổi sang hex 24-bit bằng{' '}
                                                    <code>{`args.${activeParam.name}.replace('#', '0x')`}</code>.
                                                </span>
                                            </div>
                                        ) : (activeParam.type === 'matrix' ? (() => {
                                            const matW = normalizeMatrixDimension(activeParam.matrixWidth, 5);
                                            const matH = normalizeMatrixDimension(activeParam.matrixHeight, 5);
                                            const bits = normalizeMatrixBits(activeParam.defaultValue, matW, matH);
                                            return (
                                                <div className={styles.field}>
                                                    <div className={styles.labelRow}>
                                                        <label className={styles.label}>
                                                            {`LED Matrix (${matW} × ${matH})`}
                                                        </label>
                                                        <div className={styles.chipBar}>
                                                            {['5x5', '8x8', '8x16', '16x8'].map(preset => (
                                                                <button
                                                                    className={styles.chipBtn}
                                                                    data-matrix-preset={preset}
                                                                    key={preset}
                                                                    type="button"
                                                                    onClick={this.handleMatrixPresetClick}
                                                                >
                                                                    {preset}
                                                                </button>
                                                            ))}
                                                            <button
                                                                className={`${styles.button} ${styles.buttonSmall}`}
                                                                data-fill-bit="1"
                                                                type="button"
                                                                onClick={this.handleMatrixFillClear}
                                                            >
                                                                Fill
                                                            </button>
                                                            <button
                                                                className={`${styles.button} ${styles.buttonSmall}`}
                                                                data-fill-bit="0"
                                                                type="button"
                                                                onClick={this.handleMatrixFillClear}
                                                            >
                                                                Clear
                                                            </button>
                                                        </div>
                                                    </div>
                                                    <div className={styles.formGrid}>
                                                        <div className={styles.field}>
                                                            <label className={styles.label}>Columns (Width)</label>
                                                            <input
                                                                className={styles.input}
                                                                data-matrix-axis="width"
                                                                max="16"
                                                                min="1"
                                                                type="number"
                                                                value={matW}
                                                                onChange={this.handleMatrixDimChange}
                                                            />
                                                        </div>
                                                        <div className={styles.field}>
                                                            <label className={styles.label}>Rows (Height)</label>
                                                            <input
                                                                className={styles.input}
                                                                data-matrix-axis="height"
                                                                max="16"
                                                                min="1"
                                                                type="number"
                                                                value={matH}
                                                                onChange={this.handleMatrixDimChange}
                                                            />
                                                        </div>
                                                    </div>
                                                    <div
                                                        className={styles.matrixEditorGrid}
                                                        style={{
                                                            gridTemplateColumns: `repeat(${matW}, 18px)`
                                                        }}
                                                    >
                                                        {bits.split('').map((bit, cellIdx) => (
                                                            <button
                                                                className={bit === '1' ?
                                                                    `${styles.matrixCell} ${styles.matrixCellOn}` :
                                                                    styles.matrixCell}
                                                                data-cell-index={cellIdx}
                                                                key={`mcell-${cellIdx}`}
                                                                title={`Cell ${cellIdx}`}
                                                                type="button"
                                                                onClick={this.handleMatrixCellToggle}
                                                            />
                                                        ))}
                                                    </div>
                                                    <span className={styles.hint}>
                                                        {`Bits (${bits.length}): `}
                                                        <code>{bits}</code>
                                                    </span>
                                                </div>
                                            );
                                        })() : (activeParam.type === 'pin' ? (
                                            <div className={styles.field}>
                                                <div className={styles.formGrid}>
                                                    <div className={styles.field}>
                                                        <label className={styles.label}>Pin Signal Type</label>
                                                        <select
                                                            className={styles.select}
                                                            value={activeParam.pinKind || 'digital'}
                                                            onChange={this.handlePinKindChange}
                                                        >
                                                            {Object.keys(PIN_KIND_META).map(kind => (
                                                                <option
                                                                    key={kind}
                                                                    value={kind}
                                                                >
                                                                    {PIN_KIND_META[kind].label}
                                                                </option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                    <div className={styles.field}>
                                                        <label className={styles.label}>
                                                            Default pin (optional)
                                                        </label>
                                                        <input
                                                            className={styles.input}
                                                            placeholder="Auto (board first pin)"
                                                            type="text"
                                                            value={activeParam.defaultValue || ''}
                                                            onChange={this.handleParamDefaultChange}
                                                        />
                                                    </div>
                                                </div>
                                                <span className={styles.hint}>
                                                    Tự động lấy danh sách chân theo đúng board đang chọn
                                                    {' '}(Uno, ESP32-S3, MicroPython, micro:bit).
                                                </span>
                                            </div>
                                        ) : (activeParam.type === 'angle' ? (() => {
                                            const angleVal = normalizeAngleValue(activeParam.defaultValue, 90);
                                            return (
                                                <div className={styles.field}>
                                                    <div className={styles.labelRow}>
                                                        <label className={styles.label}>
                                                            {`Default angle (${angleVal}°)`}
                                                        </label>
                                                        <div className={styles.chipBar}>
                                                            {['0', '45', '90', '180', '270', '360'].map(deg => (
                                                                <button
                                                                    className={styles.chipBtn}
                                                                    data-angle-value={deg}
                                                                    key={`ang-${deg}`}
                                                                    type="button"
                                                                    onClick={this.handleAnglePresetClick}
                                                                >
                                                                    {`${deg}°`}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    </div>
                                                    <div className={styles.sliderControlRow}>
                                                        <input
                                                            className={styles.sliderRangeInput}
                                                            max="360"
                                                            min="0"
                                                            step="1"
                                                            type="range"
                                                            value={angleVal}
                                                            onChange={this.handleParamDefaultChange}
                                                        />
                                                        <input
                                                            className={`${styles.input} ${styles.compactNumInput}`}
                                                            max="360"
                                                            min="0"
                                                            step="1"
                                                            type="number"
                                                            value={activeParam.defaultValue === '' ?
                                                                '' :
                                                                angleVal}
                                                            onChange={this.handleParamDefaultChange}
                                                        />
                                                    </div>
                                                    <span className={styles.hint}>
                                                        Dùng <code>math_angle</code> (vòng tròn xoay 0..360°),
                                                        {' '}phù hợp cho Servo, bước góc hoặc hướng di chuyển.
                                                    </span>
                                                </div>
                                            );
                                        })() : (activeParam.type === 'note' ? (() => {
                                            const midiVal = normalizeMidiNote(activeParam.defaultValue, 60);
                                            const noteLabel = midiNoteToLabel(midiVal);
                                            const noteFreq = midiNoteToFreq(midiVal);
                                            const quickNotes = [
                                                {midi: 60, label: 'C4'},
                                                {midi: 62, label: 'D4'},
                                                {midi: 64, label: 'E4'},
                                                {midi: 65, label: 'F4'},
                                                {midi: 67, label: 'G4'},
                                                {midi: 69, label: 'A4'},
                                                {midi: 71, label: 'B4'},
                                                {midi: 72, label: 'C5'}
                                            ];
                                            return (
                                                <div className={styles.field}>
                                                    <div className={styles.labelRow}>
                                                        <label className={styles.label}>
                                                            {`MIDI: ${noteLabel} (${midiVal} · ${noteFreq} Hz)`}
                                                        </label>
                                                    </div>
                                                    <div className={styles.chipBar}>
                                                        {quickNotes.map(n => (
                                                            <button
                                                                className={midiVal === n.midi ?
                                                                    `${styles.chipBtn} ${styles.chipBtnActive}` :
                                                                    styles.chipBtn}
                                                                data-note-value={n.midi}
                                                                key={`note-${n.midi}`}
                                                                type="button"
                                                                onClick={this.handleNotePresetClick}
                                                            >
                                                                {`${n.label} (${n.midi})`}
                                                            </button>
                                                        ))}
                                                    </div>
                                                    <div className={styles.sliderControlRow}>
                                                        <input
                                                            className={styles.sliderRangeInput}
                                                            max="127"
                                                            min="0"
                                                            step="1"
                                                            type="range"
                                                            value={midiVal}
                                                            onChange={this.handleParamDefaultChange}
                                                        />
                                                        <input
                                                            className={`${styles.input} ${styles.compactNumInput}`}
                                                            max="127"
                                                            min="0"
                                                            step="1"
                                                            type="number"
                                                            value={activeParam.defaultValue === '' ?
                                                                '' :
                                                                midiVal}
                                                            onChange={this.handleParamDefaultChange}
                                                        />
                                                    </div>
                                                    <span className={styles.hint}>
                                                        Dùng <code>{`{${activeParam.name}}`}</code> lấy MIDI
                                                        {' '}hoặc <code>{`{${activeParam.name}:freq}`}</code> đổi ra
                                                        {' '}Hz cho Arduino <code>tone()</code> / MicroPython PWM.
                                                    </span>
                                                </div>
                                            );
                                        })() : (activeParam.type === 'slider' ? (() => {
                                            const sliderCfg = normalizeSliderConfig(activeParam);
                                            return (
                                                <div className={styles.field}>
                                                    <div className={styles.sliderBoundsGrid}>
                                                        <div className={styles.field}>
                                                            <label className={styles.label}>Min</label>
                                                            <input
                                                                className={styles.input}
                                                                data-slider-field="min"
                                                                step="any"
                                                                type="number"
                                                                value={typeof activeParam.min === 'undefined' ?
                                                                    sliderCfg.min :
                                                                    activeParam.min}
                                                                onChange={this.handleSliderBoundChange}
                                                            />
                                                        </div>
                                                        <div className={styles.field}>
                                                            <label className={styles.label}>Max</label>
                                                            <input
                                                                className={styles.input}
                                                                data-slider-field="max"
                                                                step="any"
                                                                type="number"
                                                                value={typeof activeParam.max === 'undefined' ?
                                                                    sliderCfg.max :
                                                                    activeParam.max}
                                                                onChange={this.handleSliderBoundChange}
                                                            />
                                                        </div>
                                                        <div className={styles.field}>
                                                            <label className={styles.label}>Step</label>
                                                            <input
                                                                className={styles.input}
                                                                data-slider-field="step"
                                                                min="0.001"
                                                                step="any"
                                                                type="number"
                                                                value={typeof activeParam.step === 'undefined' ?
                                                                    sliderCfg.step :
                                                                    activeParam.step}
                                                                onChange={this.handleSliderBoundChange}
                                                            />
                                                        </div>
                                                        <div className={styles.field}>
                                                            <label className={styles.label}>Default</label>
                                                            <input
                                                                className={styles.input}
                                                                max={sliderCfg.max}
                                                                min={sliderCfg.min}
                                                                step={sliderCfg.step}
                                                                type="number"
                                                                value={activeParam.defaultValue === '' ?
                                                                    '' :
                                                                    sliderCfg.defaultValue}
                                                                onChange={this.handleParamDefaultChange}
                                                            />
                                                        </div>
                                                    </div>
                                                    <div className={styles.sliderControlRow}>
                                                        <span className={styles.hint}>{sliderCfg.min}</span>
                                                        <input
                                                            className={styles.sliderRangeInput}
                                                            max={sliderCfg.max}
                                                            min={sliderCfg.min}
                                                            step={sliderCfg.step}
                                                            type="range"
                                                            value={sliderCfg.defaultValue}
                                                            onChange={this.handleParamDefaultChange}
                                                        />
                                                        <span className={styles.hint}>{sliderCfg.max}</span>
                                                    </div>
                                                    <span className={styles.hint}>
                                                        Sinh shadow block <code>field_slider</code> có thanh trượt
                                                        {' '}từ <code>{sliderCfg.min}</code> đến{' '}
                                                        <code>{sliderCfg.max}</code> (bước {sliderCfg.step}).
                                                    </span>
                                                </div>
                                            );
                                        })() : (activeParam.type === 'iconmenu' ? (
                                            <div className={styles.field}>
                                                <div className={styles.labelRow}>
                                                    <label className={styles.label}>
                                                        Icon Menu options (Image / Label / Value)
                                                    </label>
                                                    <div className={styles.chipBar}>
                                                        <select
                                                            className={styles.iconSizeSelect}
                                                            title="Icon size inside dropdown"
                                                            value={String(Number(activeParam.size) || 24)}
                                                            onChange={this.handleParamSizeChange}
                                                        >
                                                            <option value="16">16 x 16</option>
                                                            <option value="20">20 x 20</option>
                                                            <option value="24">24 x 24</option>
                                                            <option value="32">32 x 32</option>
                                                        </select>
                                                        <button
                                                            className={`${styles.button} ${styles.buttonSmall}`}
                                                            type="button"
                                                            onClick={this.handleAddDropdownOption}
                                                        >
                                                            + Add Option
                                                        </button>
                                                    </div>
                                                </div>
                                                {(activeParam.options || []).map((opt, optIdx) => (
                                                    <div
                                                        className={styles.iconMenuRow}
                                                        key={`iconopt-${optIdx}`}
                                                    >
                                                        <div
                                                            className={styles.iconMenuThumb}
                                                            style={{
                                                                backgroundColor: normalizeHexColor(
                                                                    currentCategory ? currentCategory.color : '#00BFA5',
                                                                    '#00BFA5'
                                                                )
                                                            }}
                                                        >
                                                            {opt.imageDataUri ? (
                                                                <img
                                                                    alt={opt.label || opt.value || 'icon'}
                                                                    src={opt.imageDataUri}
                                                                />
                                                            ) : (
                                                                <span>img</span>
                                                            )}
                                                        </div>
                                                        <label className={styles.iconFileLabel}>
                                                            {opt.imageDataUri ? 'Change' : 'Image...'}
                                                            <input
                                                                accept="image/png,image/jpeg,image/svg+xml,image/gif"
                                                                data-opt-index={optIdx}
                                                                style={{display: 'none'}}
                                                                type="file"
                                                                onChange={this.handlePickIconMenuOptionImage}
                                                            />
                                                        </label>
                                                        {opt.imageDataUri ? (
                                                            <button
                                                                className={styles.iconBtn}
                                                                data-opt-index={optIdx}
                                                                title="Clear icon image"
                                                                type="button"
                                                                onClick={this.handleClearIconMenuOptionImage}
                                                            >
                                                                ⌫
                                                            </button>
                                                        ) : null}
                                                        <input
                                                            className={styles.input}
                                                            data-opt-field="label"
                                                            data-opt-index={optIdx}
                                                            placeholder="Label (e.g. Forward)"
                                                            type="text"
                                                            value={opt.label}
                                                            onChange={this.handleDropdownOptionChange}
                                                        />
                                                        <input
                                                            className={styles.input}
                                                            data-opt-field="value"
                                                            data-opt-index={optIdx}
                                                            placeholder="Code value (e.g. FWD)"
                                                            type="text"
                                                            value={opt.value}
                                                            onChange={this.handleDropdownOptionChange}
                                                        />
                                                        <button
                                                            className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                                                            data-opt-index={optIdx}
                                                            type="button"
                                                            onClick={this.handleRemoveDropdownOption}
                                                        >
                                                            ×
                                                        </button>
                                                    </div>
                                                ))}
                                                <span className={styles.hint}>
                                                    Dropdown hiển thị ảnh trực tiếp trong Blockly
                                                    {' '}(mục chưa gắn ảnh sẽ tự hiển thị nhãn chữ).
                                                </span>
                                            </div>
                                        ) : (activeParam.type === 'checkbox' ? (
                                            <div className={styles.field}>
                                                <label className={styles.checkboxToggleRow}>
                                                    <input
                                                        checked={normalizeCheckboxValue(activeParam.defaultValue, true)}
                                                        type="checkbox"
                                                        onChange={this.handleParamCheckboxToggle}
                                                    />
                                                    <span>
                                                        {normalizeCheckboxValue(activeParam.defaultValue, true) ?
                                                            'Default: Checked (true / True)' :
                                                            'Default: Unchecked (false / False)'}
                                                    </span>
                                                </label>
                                                <span className={styles.hint}>
                                                    Dùng <code>field_checkbox</code>: sinh <code>true</code>/
                                                    <code>false</code> cho Arduino C++ và <code>True</code>/
                                                    <code>False</code> cho MicroPython.
                                                </span>
                                            </div>
                                        ) : (
                                            <div className={styles.field}>
                                                <label className={styles.label}>Default value</label>
                                                <input
                                                    className={styles.input}
                                                    type="text"
                                                    value={activeParam.defaultValue || ''}
                                                    onChange={this.handleParamDefaultChange}
                                                />
                                            </div>
                                        ))))))))))}
                                        {(!this.isSpriteProject() &&
                                            (activeParam.type === 'number' ||
                                                activeParam.type === 'string' ||
                                                activeParam.type === 'boolean')) ? (() => {
                                                const reporterBlocks = this.getAllExtensionBlocks()
                                                    .filter(b =>
                                                        b.id !== currentBlock.id &&
                                                        (b.shape === 'number' ||
                                                            b.shape === 'string' ||
                                                            b.shape === 'boolean')
                                                    );
                                                return (
                                                    <div className={styles.field}>
                                                        <label className={styles.label}>
                                                            Toolbox Pre-attached Reporter (Optional)
                                                        </label>
                                                        <select
                                                            className={styles.select}
                                                            value={activeParam.attachedBlockId || ''}
                                                            onChange={this.handleParamAttachedBlockChange}
                                                        >
                                                            <option value="">None (Default Shadow)</option>
                                                            {reporterBlocks.map(rep => (
                                                                <option
                                                                    key={`att-${rep.id}`}
                                                                    value={rep.id}
                                                                >
                                                                    {`${rep.content} (${rep.shape})`}
                                                                </option>
                                                            ))}
                                                        </select>
                                                        <span className={styles.hint}>
                                                            Gắn sẵn 1 khối Reporter khác vào ô tham số này trong
                                                            {' '}<code>toolbox.js</code>
                                                            {' '}(VD: <code>get card UID</code>).
                                                        </span>
                                                    </div>
                                                );
                                            })() : null}
                                    </div>
                                </div>
                            ) : null}

                            {currentBlock.shape === 'label' ? null : (() => {
                                const isSprite = this.isSpriteProject();
                                const isDual = this.isDualDeviceProject();
                                const isPython = this.isEditingPythonFields();
                                const activeLang = this.state.activeLangTab === 'python' ? 'python' : 'arduino';
                                const incProp = this.mapBlockFieldKey('includes');
                                const modesProp = this.mapBlockFieldKey('codeModes');

                                let sectionHeaderTitle = 'Upload transcode (Arduino C++)';
                                if (isSprite) {
                                    sectionHeaderTitle = 'Sprite JavaScript Runtime (args, util)';
                                } else if (isDual) {
                                    sectionHeaderTitle = isPython ?
                                        'Hybrid Code · MicroPython' :
                                        'Hybrid Code · Arduino (C++)';
                                } else if (isPython) {
                                    sectionHeaderTitle = 'Upload transcode (MicroPython)';
                                }

                                let fieldConfigs;
                                if (isSprite) {
                                    fieldConfigs = [
                                        {
                                            key: 'code',
                                            label: currentBlock.shape === 'hat' ?
                                                'event predicate JS (return true to trigger hat)' :
                                                (currentBlock.shape === 'statement' ?
                                                    'execute JS (sync or async with await)' :
                                                    'reporter JS (return value)'),
                                            placeholder: currentBlock.shape === 'hat' ?
                                                '// Return true/false for edge trigger:\nreturn Boolean(state.ready);' :
                                                (currentBlock.shape === 'statement' ?
                                                    '// e.g. state.lastVal = args.value;\n// await fetch(...);' :
                                                    '// e.g. const res = await fetch(args.url);\n' +
                                                    '// return await res.text();'),
                                            jsPlaceholder: ''
                                        },
                                        {
                                            key: 'declare',
                                            label: 'module helpers (optional JS declarations shared across blocks)',
                                            placeholder: '// Optional helper functions or constants at extension top',
                                            jsPlaceholder: ''
                                        }
                                    ];
                                } else if (isPython) {
                                    fieldConfigs = [
                                        {
                                            key: 'declare',
                                            label: 'functions / globals (module top)',
                                            placeholder: '# e.g. def read_sensor(pin):\n#     return pin',
                                            jsPlaceholder: '// JS: return "def helper_" + args.pin + "():\\n    pass";'
                                        },
                                        {
                                            key: 'setup',
                                            label: 'setup (runs once before loop)',
                                            placeholder: '# e.g. led_{pin} = Pin({pin}, Pin.OUT)',
                                            jsPlaceholder: '// JS: return "Pin(" + args.pin + ", Pin.OUT)";'
                                        },
                                        {
                                            key: 'code',
                                            label: currentBlock.shape === 'hat' ?
                                                'event condition (checked in repeat(), calls attached blocks)' :
                                                (currentBlock.shape === 'c_block' ?
                                                    'code (C-block Python body — use {DO} or {SUBSTACK})' :
                                                    (currentBlock.shape === 'statement' ?
                                                        'code (Python statement body)' :
                                                        'code (Python return expression)')),
                                            placeholder: currentBlock.shape === 'hat' ?
                                                '# e.g. Pin({pin}, Pin.IN).value() == 0 (or {callback})' :
                                                (currentBlock.shape === 'c_block' ?
                                                    '# e.g. for _i in range(int({times})):\n#   {DO}' :
                                                    (currentBlock.shape === 'statement' ?
                                                        '# e.g. Pin({pin}, Pin.OUT).value({level})' :
                                                        '# e.g. ADC(Pin({pin})).read()')),
                                            jsPlaceholder: '// JS: if (Number(args.val) > 0)\n' +
                                                '//   return "Pin(" + args.pin + ", Pin.OUT).value(1)";\n' +
                                                '// return "Pin(" + args.pin + ", Pin.OUT).value(0)";'
                                        },
                                        {
                                            key: 'loop',
                                            label: 'loop (runs repeatedly in repeat())',
                                            placeholder: '# Optional Python code executed inside repeat()',
                                            jsPlaceholder: '// JS: return "sensor_" + args.pin + ".update()";'
                                        }
                                    ];
                                } else {
                                    fieldConfigs = [
                                        {
                                            key: 'declare',
                                            label: 'declare (global definitions)',
                                            placeholder: '// e.g. Servo myServo_{pin};',
                                            jsPlaceholder: '// JS: return "LedController_" + args.pin + ' +
                                                '" ctrl_" + args.pin + ";";'
                                        },
                                        {
                                            key: 'setup',
                                            label: 'setup (runs inside setup())',
                                            placeholder: '// e.g. pinMode({pin}, OUTPUT);',
                                            jsPlaceholder: '// JS: return "pinMode(" + args.pin + ", OUTPUT);";'
                                        },
                                        {
                                            key: 'code',
                                            label: currentBlock.shape === 'hat' ?
                                                'event condition (checked in repeat(), calls attached blocks)' :
                                                (currentBlock.shape === 'c_block' ?
                                                    'code (C-block C++ body — use {DO} or {SUBSTACK})' :
                                                    (currentBlock.shape === 'statement' ?
                                                        'code (statement body)' :
                                                        'code (C++ return expression)')),
                                            placeholder: currentBlock.shape === 'hat' ?
                                                '// e.g. digitalRead({pin}) == LOW (or {callback})' :
                                                (currentBlock.shape === 'c_block' ?
                                                    '// e.g. for (int i = 0; i < {times}; i++) {\n' +
                                                    '//   {DO}\n// }' :
                                                    (currentBlock.shape === 'statement' ?
                                                        '// e.g. digitalWrite({pin}, {state});' :
                                                        '// e.g. analogRead({pin})')),
                                            jsPlaceholder: '// JS: if (Number(args.val) > 0)\n' +
                                                '//   return "LedController_" + args.pin + ".start();";\n' +
                                                '// return "LedController_" + args.pin + ".stop();";'
                                        },
                                        {
                                            key: 'loop',
                                            label: 'loop (runs repeatedly in loop() / repeat())',
                                            placeholder: '// Optional C++ code executed inside loop()',
                                            jsPlaceholder: '// JS: return "LedController_" + args.pin + ".loop();";'
                                        }
                                    ];
                                }

                                return (
                                    <div className={styles.paramBox}>
                                        <div className={styles.columnHeader}>
                                            <div className={styles.chipBar}>
                                                <span>{sectionHeaderTitle}</span>
                                                {isDual ? (
                                                    <div className={styles.fieldModeSwitch}>
                                                        <button
                                                            className={activeLang === 'arduino' ?
                                                                `${styles.fieldModeBtn} ` +
                                                                `${styles.fieldModeBtnActive}` :
                                                                styles.fieldModeBtn}
                                                            data-lang-tab="arduino"
                                                            type="button"
                                                            onClick={this.handleSwitchLangTab}
                                                        >
                                                            Arduino C++
                                                        </button>
                                                        <button
                                                            className={activeLang === 'python' ?
                                                                `${styles.fieldModeBtn} ` +
                                                                `${styles.fieldModeBtnActiveJs}` :
                                                                styles.fieldModeBtn}
                                                            data-lang-tab="python"
                                                            type="button"
                                                            onClick={this.handleSwitchLangTab}
                                                        >
                                                            MicroPython
                                                        </button>
                                                    </div>
                                                ) : null}
                                            </div>
                                            {(params.some(p => p.type !== 'image') ||
                                                (!isSprite &&
                                                    (currentBlock.shape === 'hat' ||
                                                        currentBlock.shape === 'c_block')) ||
                                                isSprite) ? (
                                                    <div className={styles.chipBar}>
                                                        {params.filter(p => p.type !== 'image').map(p => (
                                                            <React.Fragment key={`ins-${p.name}`}>
                                                                <button
                                                                    className={styles.chipBtn}
                                                                    data-param-name={p.name}
                                                                    title={isSprite ?
                                                                        `Insert args.${p.name}` :
                                                                        `Insert {${p.name}}`}
                                                                    type="button"
                                                                    onClick={this.handleInsertParamIntoCpp}
                                                                >
                                                                    {isSprite ? `+ args.${p.name}` : `+ {${p.name}}`}
                                                                </button>
                                                                {isSprite ? null :
                                                                    getParamFormatModifiers(p.type).map(mod => {
                                                                        const sample = renderStarterBlockSnippet(
                                                                            `{${p.name}:${mod.key}}`,
                                                                            params
                                                                        );
                                                                        return (
                                                                            <button
                                                                                className={`${styles.chipBtn} ` +
                                                                                    `${styles.chipBtnFmt}`}
                                                                                data-param-modifier={mod.key}
                                                                                data-param-name={p.name}
                                                                                key={`ins-${p.name}-${mod.key}`}
                                                                                title={`${mod.desc} → ${sample}`}
                                                                                type="button"
                                                                                onClick={this.handleInsertParamIntoCpp}
                                                                            >
                                                                                {`+{${p.name}:${mod.key}}`}
                                                                            </button>
                                                                        );
                                                                    })}
                                                            </React.Fragment>
                                                        ))}
                                                        {(!isSprite && currentBlock.shape === 'hat') ? (
                                                            <button
                                                                className={styles.chipBtn}
                                                                data-param-name="callback"
                                                                key="ins-callback"
                                                                title="Insert event handler function name {callback}"
                                                                type="button"
                                                                onClick={this.handleInsertParamIntoCpp}
                                                            >
                                                                + {'{callback}'}
                                                            </button>
                                                        ) : null}
                                                        {(!isSprite && currentBlock.shape === 'c_block') ? (
                                                            <React.Fragment>
                                                                <button
                                                                    className={styles.chipBtn}
                                                                    data-param-name="DO"
                                                                    key="ins-do"
                                                                    title="Insert C-block inner statement body {DO}"
                                                                    type="button"
                                                                    onClick={this.handleInsertParamIntoCpp}
                                                                >
                                                                    + {'{DO}'}
                                                                </button>
                                                                <button
                                                                    className={styles.chipBtn}
                                                                    data-param-name="SUBSTACK"
                                                                    key="ins-substack"
                                                                    title="Insert C-block inner body {SUBSTACK}"
                                                                    type="button"
                                                                    onClick={this.handleInsertParamIntoCpp}
                                                                >
                                                                    + {'{SUBSTACK}'}
                                                                </button>
                                                            </React.Fragment>
                                                        ) : null}
                                                        {isSprite ? (
                                                            <React.Fragment>
                                                                <button
                                                                    className={styles.chipBtn}
                                                                    data-snippet="state."
                                                                    type="button"
                                                                    onClick={this.handleInsertSpriteSnippet}
                                                                >
                                                                    + state
                                                                </button>
                                                                <button
                                                                    className={styles.chipBtn}
                                                                    data-snippet="await fetch('')"
                                                                    type="button"
                                                                    onClick={this.handleInsertSpriteSnippet}
                                                                >
                                                                    + fetch
                                                                </button>
                                                            </React.Fragment>
                                                        ) : null}
                                                    </div>
                                                ) : null}
                                        </div>
                                        <div className={styles.paramBody}>
                                            {isSprite ? null : (
                                                <div className={styles.field}>
                                                    <label className={styles.label}>
                                                        {isPython ? 'import' : 'include'}
                                                    </label>
                                                    {(currentBlock[incProp] || []).length > 0 ? (
                                                        <div className={styles.includeTags}>
                                                            {(currentBlock[incProp] || []).map((inc, incIdx) => (
                                                                <span
                                                                    className={styles.includeTag}
                                                                    key={`${inc}-${incIdx}`}
                                                                >
                                                                    {inc}
                                                                    <button
                                                                        className={styles.iconBtn}
                                                                        data-inc-index={incIdx}
                                                                        type="button"
                                                                        onClick={this.handleRemoveInclude}
                                                                    >
                                                                        ×
                                                                    </button>
                                                                </span>
                                                            ))}
                                                        </div>
                                                    ) : null}
                                                    <div className={styles.includeInputRow}>
                                                        <input
                                                            className={styles.input}
                                                            placeholder={isPython ?
                                                                'e.g. import time or from machine import Pin' :
                                                                'e.g. "Servo.h" or "MKL-S01/Sensor.h"'}
                                                            type="text"
                                                            value={this.state.includeInput}
                                                            onChange={this.handleIncludeInputChange}
                                                            onKeyDown={this.handleIncludeInputKeyDown}
                                                        />
                                                        <button
                                                            className={styles.button}
                                                            type="button"
                                                            onClick={this.handleAddInclude}
                                                        >
                                                            Add
                                                        </button>
                                                    </div>
                                                </div>
                                            )}

                                            {fieldConfigs.map(fieldCfg => {
                                                const actualField = this.mapBlockFieldKey(fieldCfg.key);
                                                const fieldVal = currentBlock[actualField] || '';
                                                const hasCode = Boolean(fieldVal.trim());
                                                const fieldMode = isSprite ?
                                                    'js' :
                                                    ((currentBlock[modesProp] &&
                                                        currentBlock[modesProp][fieldCfg.key] === 'js') ?
                                                        'js' :
                                                        'text');
                                                const placeholderText = (!isSprite && fieldMode === 'js') ?
                                                    fieldCfg.jsPlaceholder :
                                                    fieldCfg.placeholder;
                                                return (
                                                    <div
                                                        className={styles.field}
                                                        key={fieldCfg.key}
                                                    >
                                                        <div className={styles.labelRow}>
                                                            <label className={styles.label}>{fieldCfg.label}</label>
                                                            {isSprite ? null : (
                                                                <div className={styles.fieldModeSwitch}>
                                                                    <button
                                                                        className={fieldMode === 'text' ?
                                                                            `${styles.fieldModeBtn} ` +
                                                                            `${styles.fieldModeBtnActive}` :
                                                                            styles.fieldModeBtn}
                                                                        data-cpp-field={fieldCfg.key}
                                                                        data-mode="text"
                                                                        type="button"
                                                                        onClick={this.handleToggleCppFieldMode}
                                                                    >
                                                                        Text
                                                                    </button>
                                                                    <button
                                                                        className={fieldMode === 'js' ?
                                                                            `${styles.fieldModeBtn} ` +
                                                                            `${styles.fieldModeBtnActiveJs}` :
                                                                            styles.fieldModeBtn}
                                                                        data-cpp-field={fieldCfg.key}
                                                                        data-mode="js"
                                                                        type="button"
                                                                        onClick={this.handleToggleCppFieldMode}
                                                                    >
                                                                        JS
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>
                                                        <button
                                                            className={styles.codePreviewBox}
                                                            data-cpp-field={fieldCfg.key}
                                                            data-cpp-label={fieldCfg.label}
                                                            type="button"
                                                            onClick={this.handleOpenCppCodeEditor}
                                                        >
                                                            <span
                                                                className={fieldMode === 'js' ?
                                                                    `${styles.codePreviewBadge} ` +
                                                                    `${styles.codePreviewBadgeJs}` :
                                                                    styles.codePreviewBadge}
                                                            >
                                                                {fieldMode === 'js' ?
                                                                    'JS · Edit in VSCode' :
                                                                    `${isPython ? 'Python' : 'Text'} · Edit in VSCode`}
                                                            </span>
                                                            <pre
                                                                className={hasCode ?
                                                                    styles.codePreviewPre :
                                                                    `${styles.codePreviewPre} ` +
                                                                    `${styles.codePreviewPlaceholder}`}
                                                            >
                                                                {hasCode ? fieldVal : placeholderText}
                                                            </pre>
                                                        </button>
                                                        {(!isSprite && fieldMode === 'text' && hasCode &&
                                                            hasFormatModifierTokens(fieldVal)) ? (
                                                                <div className={styles.formatPreviewStrip}>
                                                                    <span className={styles.formatPreviewLabel}>
                                                                        Output:
                                                                    </span>
                                                                    <code className={styles.formatPreviewCode}>
                                                                        {renderStarterBlockSnippet(fieldVal, params)}
                                                                    </code>
                                                                </div>
                                                            ) : null}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })()}
                        </div>
                    ) : (
                        <div className={styles.settingsScroll}>
                            <span className={styles.hint}>Select or add a block to configure it.</span>
                        </div>
                    )}
                </div>
            </div>
        );
    }

    renderSourcesTab () {
        const {libFiles, selectedLibIndex} = this.state;
        const activeFile = libFiles[selectedLibIndex] || null;
        const isSprite = this.isSpriteProject();
        const isDual = this.isDualDeviceProject();
        const isPython = this.isPythonDeviceProject();
        let folderTitle = `Arduino lib/ files (${libFiles.length})`;
        let addBtnLabel = '+ Add .h/.cpp';
        let newBtnLabel = 'New .h File';
        let emptyHint = 'Optional: Add C/C++ `.h` / `.cpp` files here. They will be bundled in `lib/` ' +
            'and passed to `arduino-cli --libraries` when uploading.';
        if (isDual) {
            folderTitle = `Hybrid lib/ (.h/.cpp & .py) (${libFiles.length})`;
            addBtnLabel = '+ Add .h/.cpp/.py';
            emptyHint = 'Hybrid mode: Bundle C/C++ `.h`/`.cpp` AND MicroPython `.py` files together in `lib/`. ' +
                'Arduino CLI builds C++ files while MicroPython uploads `.py` files directly to `/lib/`.';
        } else if (isPython) {
            folderTitle = `MicroPython lib/ files (${libFiles.length})`;
            addBtnLabel = '+ Add .py file';
            newBtnLabel = 'New .py File';
            emptyHint = 'Optional: Add Python `.py` / `.mpy` driver modules here. They will be uploaded ' +
                'to `/lib/` on the MicroPython board automatically when clicking Upload.';
        } else if (isSprite) {
            folderTitle = `Helper / Asset files in lib/ (${libFiles.length})`;
            addBtnLabel = '+ Add source';
            newBtnLabel = 'New JSON File';
            emptyHint = 'Optional: Attach helper `.json` or `.txt` files bundled inside `lib/`.';
        }
        return (
            <div className={styles.sourceLayout}>
                <div className={styles.columnCard}>
                    <div className={styles.columnHeader}>
                        <span>{folderTitle}</span>
                    </div>
                    <div className={styles.columnBody}>
                        <div className={styles.chipBar}>
                            <button
                                className={styles.button}
                                type="button"
                                onClick={this.handlePickSourceFiles}
                            >
                                {addBtnLabel}
                            </button>
                            <button
                                className={styles.button}
                                type="button"
                                onClick={this.handleImportLibFolder}
                            >
                                Import Folder
                            </button>
                            {isDual ? (
                                <React.Fragment>
                                    <button
                                        className={styles.button}
                                        data-lib-kind="h"
                                        type="button"
                                        onClick={this.handleCreateLibFile}
                                    >
                                        New .h
                                    </button>
                                    <button
                                        className={styles.button}
                                        data-lib-kind="py"
                                        type="button"
                                        onClick={this.handleCreateLibFile}
                                    >
                                        New .py
                                    </button>
                                </React.Fragment>
                            ) : (
                                <button
                                    className={styles.button}
                                    type="button"
                                    onClick={this.handleCreateLibFile}
                                >
                                    {newBtnLabel}
                                </button>
                            )}
                        </div>
                        {libFiles.length === 0 ? (
                            <span className={styles.hint}>
                                {emptyHint}
                            </span>
                        ) : libFiles.map((file, idx) => (
                            <div
                                className={idx === selectedLibIndex ?
                                    `${styles.catItem} ${styles.itemSelected}` :
                                    styles.catItem}
                                data-lib-index={idx}
                                key={`${file.path}-${idx}`}
                                onClick={this.handleSelectLibFile}
                            >
                                <span className={styles.itemLabel}>{file.path}</span>
                                <button
                                    className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                                    data-lib-index={idx}
                                    type="button"
                                    onClick={this.handleDeleteLibFile}
                                >
                                    🗑
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
                <div className={styles.columnCard}>
                    <div className={styles.columnHeader}>
                        <span>{activeFile ? activeFile.path : 'No source file selected'}</span>
                        {activeFile ? (
                            <button
                                className={`${styles.button} ${styles.buttonSmall}`}
                                type="button"
                                onClick={this.handleOpenLibCodeEditor}
                            >
                                Open in VSCode
                            </button>
                        ) : null}
                    </div>
                    {activeFile ? (
                        <textarea
                            className={styles.codeEditorFull}
                            spellCheck={false}
                            value={activeFile.content || ''}
                            onChange={this.handleLibFileContentChange}
                        />
                    ) : (
                        <div className={styles.settingsScroll}>
                            <span className={styles.hint}>
                                Select a file on the left or click Add source to attach files.
                            </span>
                        </div>
                    )}
                </div>
            </div>
        );
    }

    renderAdvancedTab () {
        const {rawFiles, advancedTab, rawCodeMode} = this.state;
        const tabList = this.isSpriteProject() ? SPRITE_ADVANCED_FILE_TABS : ADVANCED_FILE_TABS;
        const activeKey = tabList.some(t => t.key === advancedTab) ? advancedTab : tabList[0].key;
        return (
            <div className={styles.columnCard}>
                <div className={styles.columnHeader}>
                    <div className={styles.chipBar}>
                        {tabList.map(tab => (
                            <button
                                className={activeKey === tab.key ?
                                    `${styles.button} ${styles.buttonPrimary} ${styles.buttonSmall}` :
                                    `${styles.button} ${styles.buttonSmall}`}
                                data-adv-key={tab.key}
                                key={tab.key}
                                type="button"
                                onClick={this.handleAdvancedTabClick}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                    <div className={styles.chipBar}>
                        <button
                            className={`${styles.button} ${styles.buttonSmall}`}
                            type="button"
                            onClick={this.handleOpenRawCodeEditor}
                        >
                            Open in VSCode
                        </button>
                        {rawCodeMode ? (
                            <React.Fragment>
                                <button
                                    className={`${styles.button} ${styles.buttonSmall}`}
                                    type="button"
                                    onClick={this.handleSyncMetadataToIndexJs}
                                >
                                    Sync Info → index.js
                                </button>
                                <button
                                    className={`${styles.button} ${styles.buttonSmall}`}
                                    type="button"
                                    onClick={this.handleSwitchToVisualBuilder}
                                >
                                    Reset to Visual Builder
                                </button>
                            </React.Fragment>
                        ) : (
                            <button
                                className={`${styles.button} ${styles.buttonSmall}`}
                                type="button"
                                onClick={this.handleSwitchToManualCode}
                            >
                                Switch to Manual Code Editing
                            </button>
                        )}
                    </div>
                </div>
                <textarea
                    className={styles.codeEditorFull}
                    readOnly={!rawCodeMode}
                    spellCheck={false}
                    value={rawFiles[activeKey] || ''}
                    onChange={this.handleRawFileChange}
                />
            </div>
        );
    }

    renderTranslationsTab () {
        const {project, activeTransLocale} = this.state;
        const locData = (project.translations && project.translations[activeTransLocale]) || {
            categories: {},
            blocks: {}
        };

        return (
            <div className={styles.transTableWrap}>
                <div className={styles.columnHeader}>
                    <span>Translation settings</span>
                    <select
                        className={styles.select}
                        style={{width: '200px'}}
                        value={activeTransLocale}
                        onChange={this.handleTransLocaleChange}
                    >
                        {TRANS_LOCALES.map(loc => (
                            <option
                                key={loc.code}
                                value={loc.code}
                            >
                                {loc.label}
                            </option>
                        ))}
                    </select>
                </div>
                <table className={styles.transTable}>
                    <thead>
                        <tr>
                            <th>Item</th>
                            <th>English (Source)</th>
                            <th>{`Translation (${activeTransLocale})`}</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td>Extension Name</td>
                            <td>{project.meta.name}</td>
                            <td>
                                <input
                                    className={styles.input}
                                    data-trans-field="extensionName"
                                    placeholder={project.meta.name}
                                    type="text"
                                    value={locData.extensionName || ''}
                                    onChange={this.handleTransExtensionFieldChange}
                                />
                            </td>
                        </tr>
                        <tr>
                            <td>Extension Description</td>
                            <td>{project.meta.description}</td>
                            <td>
                                <input
                                    className={styles.input}
                                    data-trans-field="extensionDescription"
                                    placeholder={project.meta.description}
                                    type="text"
                                    value={locData.extensionDescription || ''}
                                    onChange={this.handleTransExtensionFieldChange}
                                />
                            </td>
                        </tr>
                        {(project.categories || []).map(cat => (
                            <React.Fragment key={`tr-cat-${cat.id}`}>
                                <tr>
                                    <td>{`Category: ${cat.name}`}</td>
                                    <td>{cat.name}</td>
                                    <td>
                                        <input
                                            className={styles.input}
                                            data-cat-id={cat.id}
                                            placeholder={cat.name}
                                            type="text"
                                            value={(locData.categories && locData.categories[cat.id]) || ''}
                                            onChange={this.handleTransCategoryChange}
                                        />
                                    </td>
                                </tr>
                                {(cat.blocks || []).filter(b => b.shape !== 'label')
                                    .map(blk => {
                                        const blkTransVal = (locData.blocks &&
                                            locData.blocks[blk.id] &&
                                            locData.blocks[blk.id].content) || '';
                                        const blkParams = syncParamsWithContent(blk.content, blk.params || []);
                                        const transCheck = validateTranslatedBlockContent(blkTransVal, blkParams);
                                        return (
                                            <tr key={`tr-blk-${blk.id}`}>
                                                <td>{`Block: ${blk.id}`}</td>
                                                <td>{blk.content}</td>
                                                <td>
                                                    <input
                                                        className={styles.input}
                                                        data-blk-id={blk.id}
                                                        placeholder={blk.content}
                                                        type="text"
                                                        value={blkTransVal}
                                                        onChange={this.handleTransBlockContentChange}
                                                    />
                                                    {transCheck.ok ? null : (
                                                        <div
                                                            style={{
                                                                color: '#b91c1c',
                                                                fontSize: '11px',
                                                                marginTop: '3px'
                                                            }}
                                                        >
                                                            {`Placeholder mismatch (keep {${
                                                                blkParams.map(p => p.name).join('}, {')
                                                            }})`}
                                                        </div>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                            </React.Fragment>
                        ))}
                    </tbody>
                </table>
            </div>
        );
    }

    render () {
        const {
            mainTab,
            infoDrawerOpen,
            savedDrawerOpen,
            project,
            notice,
            isSaving
        } = this.state;
        const visibleUserExtensions = this.getVisibleUserExtensions();
        const {meta} = project;
        const previewId = sanitizeExtensionId(meta.extensionId, meta.name || 'customExtension');

        let noticeClass = styles.noticeInfo;
        if (notice && notice.type === 'error') {
            noticeClass = styles.noticeError;
        } else if (notice && notice.type === 'success') {
            noticeClass = styles.noticeSuccess;
        }

        return (
            <Modal
                className={styles.modalContent}
                contentLabel={
                    <FormattedMessage
                        defaultMessage="Extension Builder"
                        description="Title for extension builder modal"
                        id="gui.customExtensionModal.title"
                    />
                }
                id="customExtensionModal"
                onRequestClose={this.props.onRequestClose}
            >
                <div className={styles.builderShell}>
                    <div className={styles.topBar}>
                        <div className={styles.topBarLeft}>
                            {meta.iconDataUri ? (
                                <img
                                    alt="Extension icon"
                                    className={styles.topBarIcon}
                                    src={meta.iconDataUri}
                                />
                            ) : (
                                <div className={styles.topBarIconPlaceholder}>EXT</div>
                            )}
                            <div className={styles.topBarTitleGroup}>
                                <span className={styles.topBarTitle}>
                                    {meta.name || 'Untitled Extension'}
                                </span>
                                <span className={styles.topBarId}>
                                    {`(${meta.version || '0.0.1'}) (${previewId})`}
                                </span>
                                {this.isSpriteProject() ? (
                                    <span className={styles.deviceBadge}>Sprite JS (Internal)</span>
                                ) : (
                                    <React.Fragment>
                                        {(meta.supportDevice || []).slice(0, 3)
                                            .map(dev => (
                                                <span
                                                    className={styles.deviceBadge}
                                                    key={dev}
                                                >
                                                    {dev}
                                                </span>
                                            ))}
                                        {(meta.supportDevice || []).length > 3 ? (
                                            <span className={styles.deviceBadge}>
                                                {`+${meta.supportDevice.length - 3}`}
                                            </span>
                                        ) : null}
                                    </React.Fragment>
                                )}
                                <button
                                    className={`${styles.button} ${styles.buttonSmall}`}
                                    type="button"
                                    onClick={this.handleToggleInfoDrawer}
                                >
                                    {infoDrawerOpen ? 'Hide Info' : 'Edit Info'}
                                </button>
                            </div>
                        </div>

                        <div className={styles.topBarActions}>
                            <button
                                className={styles.button}
                                title="Start a new extension project and choose Target Platform"
                                type="button"
                                onClick={this.handleNewProject}
                            >
                                New
                            </button>
                            <button
                                className={styles.button}
                                type="button"
                                onClick={this.handleToggleSavedDrawer}
                            >
                                {`My Extensions (${visibleUserExtensions.length})`}
                            </button>
                            <button
                                className={styles.button}
                                type="button"
                                onClick={this.handleImportZip}
                            >
                                Import (.zip / .mext)
                            </button>
                            <button
                                className={styles.button}
                                type="button"
                                onClick={this.handleDownloadZip}
                            >
                                Download (.zip)
                            </button>
                            {meta.tutorialId ? (
                                <label
                                    className={styles.checkboxLabel}
                                    title="Embed linked tutorial.mket into the exported .zip archive"
                                >
                                    <input
                                        checked={this.state.includeTutorialOnExport}
                                        type="checkbox"
                                        onChange={this.handleToggleIncludeTutorial}
                                    />
                                    + .mket
                                </label>
                            ) : null}
                            <button
                                className={`${styles.button} ${styles.buttonPrimary}`}
                                disabled={isSaving}
                                type="button"
                                onClick={this.handleSaveExtension}
                            >
                                {isSaving ? 'Saving...' : 'Save & Apply'}
                            </button>
                        </div>
                    </div>

                    <div className={styles.mainTabs}>
                        {MAIN_TABS.map(tab => (
                            <button
                                className={mainTab === tab.key ?
                                    `${styles.mainTab} ${styles.mainTabActive}` :
                                    styles.mainTab}
                                data-tab-key={tab.key}
                                key={tab.key}
                                type="button"
                                onClick={this.handleMainTabClick}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>

                    {notice ? (
                        <div className={`${styles.noticeStrip} ${noticeClass}`}>
                            <span>{notice.text}</span>
                            <button
                                className={styles.iconBtn}
                                type="button"
                                onClick={this.handleDismissNotice}
                            >
                                ×
                            </button>
                        </div>
                    ) : null}

                    {infoDrawerOpen ? this.renderInfoDrawer() : null}
                    {savedDrawerOpen ? this.renderSavedDrawer() : null}

                    <div className={styles.workspace}>
                        {mainTab === 'basic' ? this.renderBasicTab() : null}
                        {mainTab === 'sources' ? this.renderSourcesTab() : null}
                        {mainTab === 'advanced' ? this.renderAdvancedTab() : null}
                        {mainTab === 'translations' ? this.renderTranslationsTab() : null}
                    </div>
                    {this.state.codeEditorModal ? (
                        <CodeEditModal
                            allowModeSwitch={Boolean(this.state.codeEditorModal.allowModeSwitch)}
                            key={`${this.state.codeEditorModal.kind}-${this.state.codeEditorModal.subtitle}`}
                            language={this.state.codeEditorModal.language}
                            mode={this.state.codeEditorModal.mode}
                            params={this.state.codeEditorModal.useBlockParams ? (() => {
                                const activeBlk = (
                                    this.state.project.categories[this.state.selectedCategoryIndex] &&
                                    this.state.project.categories[this.state.selectedCategoryIndex]
                                        .blocks[this.state.selectedBlockIndex]
                                ) || null;
                                const baseParams = ((activeBlk && activeBlk.params) || [])
                                    .filter(p => p && p.type !== 'image');
                                return (activeBlk && activeBlk.shape === 'hat') ?
                                    baseParams.concat([{name: 'callback'}]) :
                                    baseParams;
                            })() : []}
                            readOnly={Boolean(this.state.codeEditorModal.readOnly)}
                            subtitle={this.state.codeEditorModal.subtitle}
                            title="Code edit"
                            value={this.state.codeEditorModal.value}
                            onCancel={this.handleCodeModalCancel}
                            onSave={this.handleCodeModalSave}
                        />
                    ) : null}
                    <TutorialBuilderModal
                        customTutorials={this.state.tutorialsList}
                        defaultDeviceId={this.isSpriteProject() ?
                            '' :
                            ((((this.state.project && this.state.project.meta) || {}).supportDevice || [])[0] || '')}
                        initialDraft={this.state.tutorialStarterDraft}
                        locale={this.props.locale}
                        visible={this.state.tutorialBuilderOpen}
                        vm={this.props.vm}
                        onClose={this.handleCloseTutorialBuilder}
                        onSaved={this.handleTutorialBuilderSaved}
                    />
                </div>
            </Modal>
        );
    }
}

CustomExtensionModal.propTypes = {
    defaultPreset: PropTypes.oneOf(['arduino', 'micropython', 'hybrid', 'sprite']),
    locale: PropTypes.string,
    vm: PropTypes.instanceOf(VM),
    onBeforeDeleteExtension: PropTypes.func,
    onExtensionsChanged: PropTypes.func,
    onRequestClose: PropTypes.func.isRequired
};

const ExtensionBuilderSlot = createAddonSlotComponent('ExtensionBuilder', CustomExtensionModal);

/**
 * OTA-overridable Extension Builder host forwarding built-in `CustomExtensionModal` component as fallback.
 * @param {object} props - modal props forwarded from ExtensionLibrary.
 * @returns {React.Element} Extension Builder modal or OTA addon override.
 */
const CustomExtensionModalHost = props => (
    <ExtensionBuilderSlot
        {...props}
        BuiltInExtensionBuilder={CustomExtensionModal}
    />
);

export {
    CustomExtensionModal as BuiltInExtensionBuilder
};

export default CustomExtensionModalHost;
