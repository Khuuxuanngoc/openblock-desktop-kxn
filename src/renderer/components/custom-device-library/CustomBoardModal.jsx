import {ipcRenderer} from 'electron';
import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';
import {FormattedMessage} from 'react-intl';

import Modal from 'openblock-gui/src/containers/modal.jsx';

import {createAddonSlotComponent} from '../../addonRuntime';
import {
    appendHexSuffix,
    createTimestampHex
} from '../../../common/hexId';
import {
    BASE_BOARDS,
    ESP32_S3_CDC_ON_BOOT,
    ESP32_S3_FLASH_SIZES,
    ESP32_S3_PARTITION_SCHEMES,
    ESP32_S3_PSRAM_MODES,
    ESP32_S3_USB_MODES,
    buildEsp32S3Fqbn,
    sanitizeBoardPrefix,
    toSerializableBoardConfig
} from '../../../common/customBoards';
import {
    BUILTIN_CUSTOM_BOARDS,
    getCachedBoardPolicy,
    getCachedUserCustomBoardsInfo
} from '../../customBoardsRuntime';

import styles from './CustomBoardModal.css';

const ICON_LIMITS = {
    iconDataUri: {maxWidth: 600, maxHeight: 400},
    connectionIconDataUri: {maxWidth: 108, maxHeight: 87},
    connectionSmallIconDataUri: {maxWidth: 40, maxHeight: 40}
};

const getAllowedBaseBoardList = policy => {
    const allBoards = Object.values(BASE_BOARDS);
    const allowed = policy && policy.settings && policy.settings.allowedUserBaseBoards;
    if (Array.isArray(allowed) && allowed.length > 0) {
        const filtered = allBoards.filter(item => allowed.includes(item.baseBoard));
        if (filtered.length > 0) {
            return filtered;
        }
    }
    return allBoards;
};

const createInitialFormState = (baseBoard = 'arduinoEsp32S3') => {
    const template = BASE_BOARDS[baseBoard] || BASE_BOARDS.arduinoUno;
    const esp32S3Opts = template.esp32S3Options || BASE_BOARDS.arduinoEsp32S3.esp32S3Options;
    return {
        baseBoard: baseBoard,
        name: '',
        id: '',
        idSuffix: createTimestampHex(),
        idManuallyEdited: false,
        manufactor: 'Custom',
        description: '',
        defaultBaudRate: template.defaultBaudRate,
        supportUpload: true,
        supportRealtime: template.programMode.includes('realtime'),
        pnpidText: template.pnpidList.join('\n'),
        fqbnOverride: '',
        coreId: '',
        corePackageUrl: '',
        firmware: template.firmware || '',
        learnMore: '',
        helpLink: '',
        iconDataUri: '',
        connectionIconDataUri: '',
        connectionSmallIconDataUri: '',
        reuseBoardIconForConnection: true,
        flashSize: esp32S3Opts.flashSize,
        psram: esp32S3Opts.psram,
        partitionScheme: esp32S3Opts.partitionScheme,
        usbMode: esp32S3Opts.usbMode,
        cdcOnBoot: esp32S3Opts.cdcOnBoot,
        uploadSpeed: (esp32S3Opts.uploadSpeed && esp32S3Opts.uploadSpeed.win32) || '921600'
    };
};

class CustomBoardModal extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleBaseBoardChange',
            'handleNameChange',
            'handleIdChange',
            'handleFieldChange',
            'handleCheckboxChange',
            'handlePickIcon',
            'handleClearIcon',
            'handleCopyBoardIcon',
            'handleImportJson',
            'handleExportJson',
            'handleOpenFolder',
            'handleResetForm',
            'handleSave',
            'handleEditSavedBoard',
            'handleExportSavedBoard',
            'handleDeleteSavedBoard'
        ]);
        const cached = getCachedUserCustomBoardsInfo();
        const policy = cached.policy || getCachedBoardPolicy();
        const allowedBases = getAllowedBaseBoardList(policy);
        const defaultBase = allowedBases.some(b => b.baseBoard === 'arduinoEsp32S3') ?
            'arduinoEsp32S3' :
            allowedBases[0].baseBoard;
        this.state = {
            form: createInitialFormState(defaultBase),
            userBoards: cached.boards,
            configDir: cached.configDir,
            policy: policy,
            errorMessage: null,
            successMessage: null,
            isSaving: false
        };
    }

    componentDidMount () {
        this.loadUserBoards();
    }

    async loadUserBoards () {
        const result = await ipcRenderer.invoke('custom-boards:list');
        const nextPolicy = (result && result.policy) || this.state.policy;
        const allowedBases = getAllowedBaseBoardList(nextPolicy);
        this.setState(prev => {
            const currentAllowed = allowedBases.some(b => b.baseBoard === prev.form.baseBoard);
            const nextForm = currentAllowed ? prev.form : createInitialFormState(allowedBases[0].baseBoard);
            return {
                userBoards: (result && result.boards) || [],
                configDir: (result && result.configDir) || '',
                policy: nextPolicy,
                form: nextForm
            };
        });
    }

    buildRawConfigFromForm (form) {
        const prefix = sanitizeBoardPrefix(form.id, form.name || 'customBoard');
        const template = BASE_BOARDS[form.baseBoard] || BASE_BOARDS.arduinoUno;
        const programMode = [];
        if (form.supportUpload) {
            programMode.push('upload');
        }
        if (template.programMode && template.programMode.includes('realtime') && form.supportRealtime) {
            programMode.push('realtime');
        }
        if (programMode.length === 0) {
            programMode.push('upload');
        }

        const pnpidList = form.pnpidText
            .split(/[\r\n,]+/)
            .map(item => item.trim())
            .filter(Boolean);

        const rawConfig = {
            id: prefix,
            name: form.name.trim(),
            baseBoard: form.baseBoard,
            manufactor: form.manufactor.trim() || 'Custom',
            description: form.description.trim(),
            defaultBaudRate: form.defaultBaudRate.trim() || BASE_BOARDS[form.baseBoard].defaultBaudRate,
            programMode: programMode,
            pnpidList: pnpidList,
            learnMore: (form.learnMore || '').trim(),
            helpLink: (form.helpLink || '').trim()
        };

        if (form.baseBoard === 'arduinoEsp32S3') {
            rawConfig.esp32S3Options = {
                flashSize: form.flashSize,
                psram: form.psram,
                partitionScheme: form.partitionScheme,
                flashMode: 'qio',
                usbMode: form.usbMode,
                cdcOnBoot: form.cdcOnBoot,
                cpuFreq: '240',
                uploadSpeed: {
                    win32: form.uploadSpeed,
                    darwin: form.uploadSpeed === '921600' ? '460800' : form.uploadSpeed,
                    linux: form.uploadSpeed === '921600' ? '460800' : form.uploadSpeed
                }
            };
        } else if (form.firmware.trim()) {
            rawConfig.firmware = form.firmware.trim();
        }

        if (form.fqbnOverride.trim()) {
            rawConfig.fqbn = form.fqbnOverride.trim();
        }
        if (form.coreId && form.coreId.trim()) {
            rawConfig.coreId = form.coreId.trim();
        }
        if (form.corePackageUrl && form.corePackageUrl.trim()) {
            rawConfig.corePackageUrl = form.corePackageUrl.trim();
        }

        if (form.iconDataUri) {
            rawConfig.icon = form.iconDataUri;
        }
        if (form.connectionIconDataUri) {
            rawConfig.connectionIconURL = form.connectionIconDataUri;
        } else if (form.reuseBoardIconForConnection && form.iconDataUri) {
            rawConfig.connectionIconURL = form.iconDataUri;
        }
        if (form.connectionSmallIconDataUri) {
            rawConfig.connectionSmallIconURL = form.connectionSmallIconDataUri;
        } else if (form.reuseBoardIconForConnection && form.iconDataUri) {
            rawConfig.connectionSmallIconURL = form.iconDataUri;
        }

        return rawConfig;
    }

    getComputedFqbnPreview () {
        const {form} = this.state;
        if (form.fqbnOverride.trim()) {
            return form.fqbnOverride.trim();
        }
        if (form.baseBoard === 'arduinoEsp32S3') {
            return buildEsp32S3Fqbn({
                flashSize: form.flashSize,
                psram: form.psram,
                partitionScheme: form.partitionScheme,
                usbMode: form.usbMode,
                cdcOnBoot: form.cdcOnBoot,
                uploadSpeed: form.uploadSpeed
            }).win32;
        }
        const template = BASE_BOARDS[form.baseBoard] || BASE_BOARDS.arduinoUno;
        if (!template.fqbn) {
            return 'Built-in flasher (no FQBN needed)';
        }
        if (typeof template.fqbn === 'object') {
            return template.fqbn.win32 || template.fqbn.linux || template.fqbn.darwin || '';
        }
        return template.fqbn;
    }

    handleBaseBoardChange (e) {
        const nextBase = e.target.value;
        const nextTemplate = BASE_BOARDS[nextBase] || BASE_BOARDS.arduinoUno;
        this.setState(prevState => ({
            errorMessage: null,
            form: Object.assign({}, prevState.form, {
                baseBoard: nextBase,
                defaultBaudRate: nextTemplate.defaultBaudRate,
                supportRealtime: nextTemplate.programMode.includes('realtime'),
                supportUpload: true,
                pnpidText: nextTemplate.pnpidList.join('\n'),
                firmware: nextTemplate.firmware || '',
                fqbnOverride: ''
            })
        }));
    }

    handleNameChange (e) {
        const nextName = e.target.value;
        this.setState(prevState => {
            const nextForm = Object.assign({}, prevState.form, {name: nextName});
            if (!prevState.form.idManuallyEdited) {
                const rawPrefix = nextName ? sanitizeBoardPrefix(nextName, '') : '';
                const suffix = prevState.form.idSuffix || createTimestampHex();
                nextForm.idSuffix = suffix;
                nextForm.id = rawPrefix ? appendHexSuffix(rawPrefix, suffix, '-') : '';
            }
            return {form: nextForm, errorMessage: null};
        });
    }

    handleIdChange (e) {
        const nextId = e.target.value.replace(/[^a-zA-Z0-9-]/g, '');
        this.setState(prevState => ({
            errorMessage: null,
            form: Object.assign({}, prevState.form, {
                id: nextId,
                idManuallyEdited: nextId.length > 0
            })
        }));
    }

    handleFieldChange (e) {
        const {name, value} = e.target;
        this.setState(prevState => ({
            errorMessage: null,
            form: Object.assign({}, prevState.form, {[name]: value})
        }));
    }

    async handleCheckboxChange (e) {
        const {name, checked} = e.target;
        this.setState(prevState => ({
            errorMessage: null,
            form: Object.assign({}, prevState.form, {[name]: checked})
        }));
        if (name === 'reuseBoardIconForConnection' && checked && this.state.form.iconDataUri) {
            await this.syncConnectionIconsFromBoardIcon(this.state.form.iconDataUri);
        }
    }

    async syncConnectionIconsFromBoardIcon (boardIconUri) {
        if (!boardIconUri) {
            return;
        }
        const [connRes, smallRes] = await Promise.all([
            ipcRenderer.invoke('custom-boards:resize-icon', boardIconUri, ICON_LIMITS.connectionIconDataUri),
            ipcRenderer.invoke('custom-boards:resize-icon', boardIconUri, ICON_LIMITS.connectionSmallIconDataUri)
        ]);
        this.setState(prevState => ({
            form: Object.assign({}, prevState.form, {
                connectionIconDataUri: (connRes && connRes.ok && connRes.dataUri) || boardIconUri,
                connectionSmallIconDataUri: (smallRes && smallRes.ok && smallRes.dataUri) || boardIconUri
            })
        }));
    }

    async handleCopyBoardIcon (e) {
        const targetField = e && e.currentTarget && e.currentTarget.getAttribute('data-field');
        const boardIconUri = this.state.form.iconDataUri;
        if (!targetField || !boardIconUri) {
            return;
        }
        const res = await ipcRenderer.invoke(
            'custom-boards:resize-icon',
            boardIconUri,
            ICON_LIMITS[targetField] || {}
        );
        if (res && res.ok && res.dataUri) {
            this.setState(prevState => ({
                errorMessage: null,
                form: Object.assign({}, prevState.form, {[targetField]: res.dataUri})
            }));
        }
    }

    async handlePickIcon (e) {
        const targetField = (e && e.currentTarget && e.currentTarget.getAttribute('data-field')) || 'iconDataUri';
        const result = await ipcRenderer.invoke('custom-boards:pick-icon', ICON_LIMITS[targetField] || {});
        if (result && result.ok && result.dataUri) {
            const shouldReuse = targetField === 'iconDataUri' && this.state.form.reuseBoardIconForConnection;
            this.setState(prevState => ({
                errorMessage: null,
                form: Object.assign({}, prevState.form, {[targetField]: result.dataUri})
            }));
            if (shouldReuse) {
                await this.syncConnectionIconsFromBoardIcon(result.dataUri);
            }
        } else if (result && result.error) {
            this.setState({errorMessage: result.error});
        }
    }

    handleClearIcon (e) {
        const targetField = (e && e.currentTarget && e.currentTarget.getAttribute('data-field')) || 'iconDataUri';
        this.setState(prevState => {
            const patch = {[targetField]: ''};
            if (targetField === 'iconDataUri' && prevState.form.reuseBoardIconForConnection) {
                patch.connectionIconDataUri = '';
                patch.connectionSmallIconDataUri = '';
            }
            return {
                form: Object.assign({}, prevState.form, patch)
            };
        });
    }

    async handleImportJson () {
        this.setState({errorMessage: null, successMessage: null});
        const result = await ipcRenderer.invoke('custom-boards:import-file');
        if (!result || result.canceled) {
            return;
        }
        if (!result.ok) {
            this.setState({errorMessage: result.error || 'Failed to import board config.'});
            return;
        }
        const count = (result.imported && result.imported.length) || 0;
        this.setState({
            userBoards: result.boards || [],
            configDir: result.configDir || this.state.configDir,
            successMessage: `Imported ${count} board config(s) successfully.`
        });
        if (this.props.onBoardsChanged) {
            await this.props.onBoardsChanged();
        }
    }

    async handleExportJson () {
        const {form} = this.state;
        if (!form.name.trim()) {
            this.setState({errorMessage: 'Please enter a Board Name before exporting config.'});
            return;
        }
        try {
            const rawConfig = this.buildRawConfigFromForm(form);
            const serializable = toSerializableBoardConfig(rawConfig);
            const result = await ipcRenderer.invoke('custom-boards:export-file', serializable);
            if (result && result.ok) {
                this.setState({
                    errorMessage: null,
                    successMessage: `Exported config to ${result.filePath}`
                });
            } else if (result && result.error) {
                this.setState({errorMessage: result.error});
            }
        } catch (err) {
            this.setState({errorMessage: err.message});
        }
    }

    async handleOpenFolder () {
        const result = await ipcRenderer.invoke('custom-boards:open-folder');
        if (result && result.configDir) {
            this.setState({configDir: result.configDir});
        }
    }

    handleResetForm () {
        this.setState({
            form: createInitialFormState(this.state.form.baseBoard),
            errorMessage: null,
            successMessage: null
        });
    }

    async handleSave (e) {
        e.preventDefault();
        const {form} = this.state;
        if (!form.name.trim()) {
            this.setState({errorMessage: 'Board Name is required.'});
            return;
        }
        this.setState({isSaving: true, errorMessage: null, successMessage: null});
        try {
            const rawConfig = this.buildRawConfigFromForm(form);
            const result = await ipcRenderer.invoke('custom-boards:save', rawConfig);
            if (!result || !result.ok) {
                this.setState({
                    isSaving: false,
                    errorMessage: (result && result.error) || 'Failed to save custom board.'
                });
                return;
            }
            this.setState({
                isSaving: false,
                userBoards: result.boards || [],
                configDir: result.configDir || this.state.configDir,
                successMessage: `Saved "${result.board.name}" (${result.board.deviceId}).`,
                form: createInitialFormState(form.baseBoard)
            });
            if (this.props.onBoardsChanged) {
                await this.props.onBoardsChanged();
            }
        } catch (err) {
            this.setState({isSaving: false, errorMessage: err.message});
        }
    }

    populateFormFromBoard (board) {
        const baseBoard = board.baseBoard || 'arduinoUno';
        const template = BASE_BOARDS[baseBoard] || BASE_BOARDS.arduinoUno;
        const espOpts = Object.assign(
            {},
            BASE_BOARDS.arduinoEsp32S3.esp32S3Options,
            board.esp32S3Options || {}
        );
        const rawFqbn = typeof board.fqbn === 'string' ? board.fqbn : '';
        const iconUri = board.iconURL && (board.iconURL.startsWith('data:') || /^https?:\/\//i.test(board.iconURL)) ?
            board.iconURL :
            '';
        const connUri = board.connectionIconURL || '';
        const connSmallUri = board.connectionSmallIconURL || '';
        const matchesMainIcon = Boolean(
            (!connUri && !connSmallUri) ||
            (iconUri && connUri === iconUri && connSmallUri === iconUri)
        );
        this.setState({
            errorMessage: null,
            successMessage: null,
            form: {
                baseBoard: baseBoard,
                name: board.name || '',
                id: board.id || '',
                idSuffix: createTimestampHex(),
                idManuallyEdited: true,
                manufactor: board.manufactor || 'Custom',
                description: board.description || '',
                defaultBaudRate: board.defaultBaudRate || template.defaultBaudRate,
                supportUpload: !Array.isArray(board.programMode) || board.programMode.includes('upload'),
                supportRealtime: Array.isArray(board.programMode) && board.programMode.includes('realtime'),
                pnpidText: Array.isArray(board.pnpidList) ? board.pnpidList.join('\n') : '',
                fqbnOverride: rawFqbn,
                coreId: board.coreId || '',
                corePackageUrl: board.corePackageUrl || '',
                firmware: board.firmware || template.firmware || '',
                learnMore: board.learnMore || '',
                helpLink: board.helpLink || '',
                iconDataUri: iconUri,
                connectionIconDataUri: connUri,
                connectionSmallIconDataUri: connSmallUri,
                reuseBoardIconForConnection: matchesMainIcon,
                flashSize: espOpts.flashSize,
                psram: espOpts.psram,
                partitionScheme: espOpts.partitionScheme,
                usbMode: espOpts.usbMode,
                cdcOnBoot: espOpts.cdcOnBoot,
                uploadSpeed: (espOpts.uploadSpeed && espOpts.uploadSpeed.win32) ||
                    (typeof espOpts.uploadSpeed === 'string' ? espOpts.uploadSpeed : '921600')
            }
        });
    }

    handleEditSavedBoard (e) {
        const deviceId = e.currentTarget.getAttribute('data-device-id');
        const target = this.state.userBoards.find(item => item.deviceId === deviceId);
        if (target) {
            this.populateFormFromBoard(target);
        }
    }

    async handleExportSavedBoard (e) {
        const deviceId = e.currentTarget.getAttribute('data-device-id');
        const allSaved = BUILTIN_CUSTOM_BOARDS.concat(this.state.userBoards);
        const target = allSaved.find(item => item.deviceId === deviceId);
        if (!target) {
            return;
        }
        const serializable = toSerializableBoardConfig(target);
        const result = await ipcRenderer.invoke('custom-boards:export-file', serializable);
        if (result && result.ok) {
            this.setState({
                errorMessage: null,
                successMessage: `Exported "${target.name}" config to ${result.filePath}`
            });
        }
    }

    async handleDeleteSavedBoard (e) {
        const deviceId = e.currentTarget.getAttribute('data-device-id');
        const result = await ipcRenderer.invoke('custom-boards:delete', deviceId);
        if (result && result.ok) {
            this.setState({
                userBoards: result.boards || [],
                successMessage: `Removed custom board "${deviceId}".`
            });
            if (this.props.onBoardsChanged) {
                await this.props.onBoardsChanged();
            }
        } else if (result && result.error) {
            this.setState({errorMessage: result.error});
        }
    }

    render () {
        const {form, userBoards, configDir, policy, errorMessage, successMessage, isSaving} = this.state;
        const previewPrefix = sanitizeBoardPrefix(form.id, form.name || 'customBoard');
        const previewDeviceId = `${previewPrefix}_${form.baseBoard}`;
        const computedFqbn = this.getComputedFqbnPreview();
        const allowedBaseBoards = getAllowedBaseBoardList(policy);
        const activeTemplate = BASE_BOARDS[form.baseBoard] || BASE_BOARDS.arduinoUno;
        const supportsRealtime = Boolean(activeTemplate.programMode && activeTemplate.programMode.includes('realtime'));

        return (
            <Modal
                className={styles.modalContent}
                contentLabel={
                    <FormattedMessage
                        defaultMessage="Add Custom Board"
                        description="Title for add custom board modal"
                        id="gui.customBoardModal.title"
                    />
                }
                id="customBoardModal"
                onRequestClose={this.props.onRequestClose}
            >
                <div className={styles.body}>
                    <div className={styles.toolbar}>
                        <button
                            className={styles.button}
                            type="button"
                            onClick={this.handleImportJson}
                        >
                            Import (.zip / .json)
                        </button>
                        <button
                            className={styles.button}
                            type="button"
                            onClick={this.handleExportJson}
                        >
                            Export (.zip / .json)
                        </button>
                        <button
                            className={styles.button}
                            type="button"
                            onClick={this.handleOpenFolder}
                        >
                            Open Config Folder
                        </button>
                        <div className={styles.toolbarSpacer} />
                        <button
                            className={styles.button}
                            type="button"
                            onClick={this.handleResetForm}
                        >
                            Reset Form
                        </button>
                    </div>

                    {configDir ? (
                        <div
                            className={styles.hint}
                            style={{marginBottom: '0.75rem'}}
                        >
                            Config folder: <code>{configDir}</code>
                        </div>
                    ) : null}

                    {errorMessage ? (
                        <div className={styles.noticeError}>{errorMessage}</div>
                    ) : null}

                    {successMessage ? (
                        <div className={styles.noticeSuccess}>{successMessage}</div>
                    ) : null}

                    <form onSubmit={this.handleSave}>
                        <div className={styles.formGrid}>
                            <div className={styles.field}>
                                <label className={styles.label}>Base Board</label>
                                <select
                                    className={styles.select}
                                    name="baseBoard"
                                    value={form.baseBoard}
                                    onChange={this.handleBaseBoardChange}
                                >
                                    {allowedBaseBoards.map(item => (
                                        <option
                                            key={item.baseBoard}
                                            value={item.baseBoard}
                                        >
                                            {item.label}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className={styles.field}>
                                <label className={styles.label}>Board Name *</label>
                                <input
                                    className={styles.input}
                                    name="name"
                                    placeholder="e.g. MakerEdu Uno V2"
                                    type="text"
                                    value={form.name}
                                    onChange={this.handleNameChange}
                                />
                            </div>

                            <div className={styles.field}>
                                <label className={styles.label}>Board ID</label>
                                <input
                                    className={styles.input}
                                    name="id"
                                    placeholder="e.g. makerEduUnoV2"
                                    type="text"
                                    value={form.id}
                                    onChange={this.handleIdChange}
                                />
                                <span className={styles.hint}>
                                    Device ID: <code>{previewDeviceId}</code>
                                </span>
                            </div>

                            <div className={styles.field}>
                                <label className={styles.label}>Manufacturer</label>
                                <input
                                    className={styles.input}
                                    name="manufactor"
                                    placeholder="e.g. MakerEdu"
                                    type="text"
                                    value={form.manufactor}
                                    onChange={this.handleFieldChange}
                                />
                            </div>

                            <div className={`${styles.field} ${styles.fieldFull}`}>
                                <label className={styles.label}>Description</label>
                                <input
                                    className={styles.input}
                                    name="description"
                                    placeholder="Short description shown in the device library"
                                    type="text"
                                    value={form.description}
                                    onChange={this.handleFieldChange}
                                />
                            </div>

                            <div className={styles.field}>
                                <label className={styles.label}>Default Baud Rate</label>
                                <input
                                    className={styles.input}
                                    name="defaultBaudRate"
                                    type="text"
                                    value={form.defaultBaudRate}
                                    onChange={this.handleFieldChange}
                                />
                            </div>

                            <div className={styles.field}>
                                <label className={styles.label}>Program Mode</label>
                                <div className={styles.checkboxRow}>
                                    <label className={styles.checkboxLabel}>
                                        <input
                                            checked={form.supportUpload}
                                            name="supportUpload"
                                            type="checkbox"
                                            onChange={this.handleCheckboxChange}
                                        />
                                        Upload
                                    </label>
                                    {supportsRealtime ? (
                                        <label className={styles.checkboxLabel}>
                                            <input
                                                checked={form.supportRealtime}
                                                name="supportRealtime"
                                                type="checkbox"
                                                onChange={this.handleCheckboxChange}
                                            />
                                            Realtime (Firmata)
                                        </label>
                                    ) : null}
                                </div>
                            </div>

                            <div className={`${styles.field} ${styles.fieldFull}`}>
                                <label className={styles.label}>Board Icon (Optional)</label>
                                <div className={styles.iconPickerRow}>
                                    {form.iconDataUri ? (
                                        <img
                                            alt="Board preview"
                                            className={styles.iconPreview}
                                            src={form.iconDataUri}
                                        />
                                    ) : (
                                        <div className={styles.iconPlaceholder}>Base Icon</div>
                                    )}
                                    <button
                                        className={styles.button}
                                        data-field="iconDataUri"
                                        type="button"
                                        onClick={this.handlePickIcon}
                                    >
                                        Choose Image (SVG / PNG)
                                    </button>
                                    {form.iconDataUri ? (
                                        <button
                                            className={styles.button}
                                            data-field="iconDataUri"
                                            type="button"
                                            onClick={this.handleClearIcon}
                                        >
                                            Use Base Icon
                                        </button>
                                    ) : null}
                                </div>
                                <div
                                    className={styles.checkboxRow}
                                    style={{marginTop: '0.5rem'}}
                                >
                                    <label className={styles.checkboxLabel}>
                                        <input
                                            checked={form.reuseBoardIconForConnection}
                                            name="reuseBoardIconForConnection"
                                            type="checkbox"
                                            onChange={this.handleCheckboxChange}
                                        />
                                        Also use Board Icon for USB Connection &amp; Upload header
                                    </label>
                                </div>
                                {form.reuseBoardIconForConnection ? null : (
                                    <div
                                        className={styles.formGrid}
                                        style={{marginTop: '0.5rem'}}
                                    >
                                        <div className={styles.field}>
                                            <label className={styles.label}>Connection Icon (108×87)</label>
                                            <div className={styles.iconPickerRow}>
                                                {form.connectionIconDataUri ? (
                                                    <img
                                                        alt="Connection preview"
                                                        className={styles.iconPreview}
                                                        src={form.connectionIconDataUri}
                                                    />
                                                ) : (
                                                    <div className={styles.iconPlaceholder}>Default</div>
                                                )}
                                                <button
                                                    className={styles.button}
                                                    data-field="connectionIconDataUri"
                                                    type="button"
                                                    onClick={this.handlePickIcon}
                                                >
                                                    Choose Image
                                                </button>
                                                {form.iconDataUri ? (
                                                    <button
                                                        className={styles.button}
                                                        data-field="connectionIconDataUri"
                                                        title="Auto-scale from Board Icon (max 108x87)"
                                                        type="button"
                                                        onClick={this.handleCopyBoardIcon}
                                                    >
                                                        From Board Icon
                                                    </button>
                                                ) : null}
                                                {form.connectionIconDataUri ? (
                                                    <button
                                                        className={styles.button}
                                                        data-field="connectionIconDataUri"
                                                        type="button"
                                                        onClick={this.handleClearIcon}
                                                    >
                                                        Clear
                                                    </button>
                                                ) : null}
                                            </div>
                                        </div>
                                        <div className={styles.field}>
                                            <label className={styles.label}>Upload / Small Icon (40×40)</label>
                                            <div className={styles.iconPickerRow}>
                                                {form.connectionSmallIconDataUri ? (
                                                    <img
                                                        alt="Small icon preview"
                                                        className={styles.iconPreview}
                                                        src={form.connectionSmallIconDataUri}
                                                    />
                                                ) : (
                                                    <div className={styles.iconPlaceholder}>Default</div>
                                                )}
                                                <button
                                                    className={styles.button}
                                                    data-field="connectionSmallIconDataUri"
                                                    type="button"
                                                    onClick={this.handlePickIcon}
                                                >
                                                    Choose Image
                                                </button>
                                                {form.iconDataUri ? (
                                                    <button
                                                        className={styles.button}
                                                        data-field="connectionSmallIconDataUri"
                                                        title="Auto-scale from Board Icon (max 40x40)"
                                                        type="button"
                                                        onClick={this.handleCopyBoardIcon}
                                                    >
                                                        From Board Icon
                                                    </button>
                                                ) : null}
                                                {form.connectionSmallIconDataUri ? (
                                                    <button
                                                        className={styles.button}
                                                        data-field="connectionSmallIconDataUri"
                                                        type="button"
                                                        onClick={this.handleClearIcon}
                                                    >
                                                        Clear
                                                    </button>
                                                ) : null}
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {form.baseBoard === 'arduinoEsp32S3' ? (
                                <div className={styles.sectionBox}>
                                    <h4 className={styles.sectionTitle}>
                                        ESP32-S3 Hardware Config (N16R8 Defaults)
                                    </h4>
                                    <div className={styles.formGrid}>
                                        <div className={styles.field}>
                                            <label className={styles.label}>Flash Size</label>
                                            <select
                                                className={styles.select}
                                                name="flashSize"
                                                value={form.flashSize}
                                                onChange={this.handleFieldChange}
                                            >
                                                {ESP32_S3_FLASH_SIZES.map(opt => (
                                                    <option
                                                        key={opt.value}
                                                        value={opt.value}
                                                    >
                                                        {opt.label}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>

                                        <div className={styles.field}>
                                            <label className={styles.label}>PSRAM</label>
                                            <select
                                                className={styles.select}
                                                name="psram"
                                                value={form.psram}
                                                onChange={this.handleFieldChange}
                                            >
                                                {ESP32_S3_PSRAM_MODES.map(opt => (
                                                    <option
                                                        key={opt.value}
                                                        value={opt.value}
                                                    >
                                                        {opt.label}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>

                                        <div className={styles.field}>
                                            <label className={styles.label}>Partition Scheme</label>
                                            <select
                                                className={styles.select}
                                                name="partitionScheme"
                                                value={form.partitionScheme}
                                                onChange={this.handleFieldChange}
                                            >
                                                {ESP32_S3_PARTITION_SCHEMES.map(opt => (
                                                    <option
                                                        key={opt.value}
                                                        value={opt.value}
                                                    >
                                                        {opt.label}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>

                                        <div className={styles.field}>
                                            <label className={styles.label}>Upload Speed</label>
                                            <select
                                                className={styles.select}
                                                name="uploadSpeed"
                                                value={form.uploadSpeed}
                                                onChange={this.handleFieldChange}
                                            >
                                                <option value="921600">921600</option>
                                                <option value="460800">460800</option>
                                                <option value="115200">115200</option>
                                            </select>
                                        </div>

                                        <div className={styles.field}>
                                            <label className={styles.label}>USB Mode</label>
                                            <select
                                                className={styles.select}
                                                name="usbMode"
                                                value={form.usbMode}
                                                onChange={this.handleFieldChange}
                                            >
                                                {ESP32_S3_USB_MODES.map(opt => (
                                                    <option
                                                        key={opt.value}
                                                        value={opt.value}
                                                    >
                                                        {opt.label}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>

                                        <div className={styles.field}>
                                            <label className={styles.label}>USB CDC On Boot</label>
                                            <select
                                                className={styles.select}
                                                name="cdcOnBoot"
                                                value={form.cdcOnBoot}
                                                onChange={this.handleFieldChange}
                                            >
                                                {ESP32_S3_CDC_ON_BOOT.map(opt => (
                                                    <option
                                                        key={opt.value}
                                                        value={opt.value}
                                                    >
                                                        {opt.label}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>
                                </div>
                            ) : null}

                            <div className={`${styles.field} ${styles.fieldFull}`}>
                                <label className={styles.label}>USB PNP IDs (VID/PID, one per line)</label>
                                <textarea
                                    className={styles.textarea}
                                    name="pnpidText"
                                    value={form.pnpidText}
                                    onChange={this.handleFieldChange}
                                />
                            </div>

                            <div className={`${styles.field} ${styles.fieldFull}`}>
                                <label className={styles.label}>Custom FQBN Override (Optional)</label>
                                <input
                                    className={styles.input}
                                    name="fqbnOverride"
                                    placeholder={computedFqbn}
                                    type="text"
                                    value={form.fqbnOverride}
                                    onChange={this.handleFieldChange}
                                />
                                <span className={styles.hint}>
                                    Active FQBN: <code>{computedFqbn}</code>
                                </span>
                            </div>

                            <div className={styles.field}>
                                <label className={styles.label}>3rd-Party Core ID (Optional)</label>
                                <input
                                    className={styles.input}
                                    name="coreId"
                                    placeholder="PY32Duino:PY32"
                                    type="text"
                                    value={form.coreId}
                                    onChange={this.handleFieldChange}
                                />
                            </div>

                            <div className={styles.field}>
                                <label className={styles.label}>Core Package Index URL (Optional)</label>
                                <input
                                    className={styles.input}
                                    name="corePackageUrl"
                                    placeholder="https://.../package_xxx_index.json"
                                    type="text"
                                    value={form.corePackageUrl}
                                    onChange={this.handleFieldChange}
                                />
                            </div>

                            <div className={styles.field}>
                                <label className={styles.label}>Learn More URL (Optional)</label>
                                <input
                                    className={styles.input}
                                    name="learnMore"
                                    placeholder="https://makeredu.vn/docs/board-pinout"
                                    type="text"
                                    value={form.learnMore}
                                    onChange={this.handleFieldChange}
                                />
                            </div>

                            <div className={styles.field}>
                                <label className={styles.label}>Help URL (Optional - Driver / Upload Fix)</label>
                                <input
                                    className={styles.input}
                                    name="helpLink"
                                    placeholder="https://makeredu.vn/docs/board-help"
                                    type="text"
                                    value={form.helpLink}
                                    onChange={this.handleFieldChange}
                                />
                            </div>
                        </div>

                        <div className={styles.footer}>
                            <button
                                className={styles.button}
                                type="button"
                                onClick={this.props.onRequestClose}
                            >
                                Close
                            </button>
                            <button
                                className={`${styles.button} ${styles.buttonPrimary}`}
                                disabled={isSaving}
                                type="submit"
                            >
                                {isSaving ? 'Saving...' : 'Save Custom Board'}
                            </button>
                        </div>
                    </form>

                    <div className={styles.savedListSection}>
                        <h4 className={styles.savedListTitle}>Configured Custom Boards</h4>
                        <div className={styles.savedList}>
                            {BUILTIN_CUSTOM_BOARDS.map(board => (
                                <div
                                    className={styles.savedItem}
                                    key={board.deviceId}
                                >
                                    <div className={styles.savedItemInfo}>
                                        <span className={styles.savedItemName}>
                                            {board.name} (Built-in)
                                        </span>
                                        <span className={styles.savedItemMeta}>
                                            {board.deviceId} • Base: {board.baseBoard}
                                        </span>
                                    </div>
                                    <div className={styles.savedItemActions}>
                                        <button
                                            className={`${styles.button} ${styles.buttonSmall}`}
                                            data-device-id={board.deviceId}
                                            type="button"
                                            onClick={this.handleExportSavedBoard}
                                        >
                                            Export (.zip)
                                        </button>
                                    </div>
                                </div>
                            ))}
                            {userBoards.map(board => (
                                <div
                                    className={styles.savedItem}
                                    key={board.deviceId}
                                >
                                    <div className={styles.savedItemInfo}>
                                        <span className={styles.savedItemName}>{board.name}</span>
                                        <span className={styles.savedItemMeta}>
                                            {board.deviceId} • Base: {board.baseBoard}
                                        </span>
                                    </div>
                                    <div className={styles.savedItemActions}>
                                        <button
                                            className={`${styles.button} ${styles.buttonSmall}`}
                                            data-device-id={board.deviceId}
                                            type="button"
                                            onClick={this.handleEditSavedBoard}
                                        >
                                            Edit
                                        </button>
                                        <button
                                            className={`${styles.button} ${styles.buttonSmall}`}
                                            data-device-id={board.deviceId}
                                            type="button"
                                            onClick={this.handleExportSavedBoard}
                                        >
                                            Export (.zip)
                                        </button>
                                        <button
                                            className={`${styles.button} ${styles.buttonDanger} ${styles.buttonSmall}`}
                                            data-device-id={board.deviceId}
                                            type="button"
                                            onClick={this.handleDeleteSavedBoard}
                                        >
                                            Delete
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </Modal>
        );
    }
}

CustomBoardModal.propTypes = {
    onBoardsChanged: PropTypes.func,
    onRequestClose: PropTypes.func.isRequired
};

export default createAddonSlotComponent('CustomBoardModal', CustomBoardModal);
