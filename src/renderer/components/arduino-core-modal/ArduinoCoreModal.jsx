import {ipcRenderer} from 'electron';
import bindAll from 'lodash.bindall';
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';

import {createAddonSlotComponent} from '../../addonRuntime';
import styles from './ArduinoCoreModal.css';

class ArduinoCoreModal extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleUrlInputChange',
            'handleSearchInputChange',
            'handleAddUrl',
            'handleRemoveUrl',
            'handleUpdateIndex',
            'handleSearchCores',
            'handleInstallCore',
            'handleUninstallCore',
            'handleViewBoards',
            'handleInspectBoardOptions',
            'handleOptionSelectChange',
            'handleCopyFqbn',
            'handleProgressEvent'
        ]);
        this.state = {
            loading: false,
            urlInput: '',
            searchInput: '',
            status: null,
            searchResults: [],
            boards: [],
            boardsFilterLabel: '',
            selectedBoardDetails: null,
            selectedOptionValues: {},
            logs: [],
            message: '',
            error: ''
        };
    }

    componentDidMount () {
        ipcRenderer.on('arduino-core:progress', this.handleProgressEvent);
        if (this.props.visible) {
            this.refreshStatus();
        }
    }

    componentDidUpdate (prevProps) {
        if (!prevProps.visible && this.props.visible) {
            this.refreshStatus();
        }
    }

    componentWillUnmount () {
        ipcRenderer.removeListener('arduino-core:progress', this.handleProgressEvent);
    }

    handleProgressEvent (event, payload) {
        if (!payload || !payload.line) {
            return;
        }
        const prefix = payload.action ? `[${payload.action}] ` : '';
        this.setState(prev => ({
            logs: prev.logs.concat(`${prefix}${payload.line}`).slice(-120)
        }));
    }

    async refreshStatus () {
        this.setState({loading: true, error: ''});
        try {
            const status = await ipcRenderer.invoke('arduino-core:get-status');
            this.setState({
                loading: false,
                status,
                error: status && status.ok === false ? (status.error || 'Failed to read core status.') : ''
            });
        } catch (err) {
            this.setState({
                loading: false,
                error: err.message || 'Unable to query arduino-cli status.'
            });
        }
    }

    handleUrlInputChange (e) {
        this.setState({urlInput: e.target.value});
    }

    handleSearchInputChange (e) {
        this.setState({searchInput: e.target.value});
    }

    async handleAddUrl () {
        const raw = String(this.state.urlInput || '').trim();
        if (!raw) {
            return;
        }
        this.setState({loading: true, error: '', message: ''});
        try {
            const addRes = await ipcRenderer.invoke('arduino-core:add-url', raw);
            if (!addRes || !addRes.ok) {
                this.setState({
                    loading: false,
                    error: (addRes && addRes.error) || 'Failed to add Board Manager URL.'
                });
                return;
            }
            const idxRes = await ipcRenderer.invoke('arduino-core:update-index');
            const searchRes = await ipcRenderer.invoke('arduino-core:search', this.state.searchInput, false);
            await this.refreshStatus();
            this.setState({
                loading: false,
                urlInput: '',
                searchResults: (searchRes && searchRes.ok && Array.isArray(searchRes.cores)) ?
                    searchRes.cores :
                    this.state.searchResults,
                message: idxRes && idxRes.ok ?
                    `Added URL & updated package index (${addRes.url}).` :
                    `Added URL (${addRes.url}), index update warning: ${idxRes && idxRes.error}`,
                error: idxRes && !idxRes.ok ? (idxRes.error || '') : ''
            });
        } catch (err) {
            this.setState({
                loading: false,
                error: err.message || 'Failed to add URL & update index.'
            });
        }
    }

    async handleRemoveUrl (e) {
        const url = e.currentTarget.getAttribute('data-url');
        if (!url) {
            return;
        }
        this.setState({loading: true, error: '', message: ''});
        try {
            const res = await ipcRenderer.invoke('arduino-core:remove-url', url);
            await this.refreshStatus();
            this.setState({
                loading: false,
                message: res && res.ok ? `Removed URL: ${url}` : '',
                error: res && !res.ok ? (res.error || 'Failed to remove URL.') : ''
            });
        } catch (err) {
            this.setState({loading: false, error: err.message});
        }
    }

    async handleUpdateIndex () {
        this.setState({loading: true, error: '', message: ''});
        try {
            const res = await ipcRenderer.invoke('arduino-core:update-index');
            const searchRes = await ipcRenderer.invoke('arduino-core:search', this.state.searchInput, false);
            await this.refreshStatus();
            this.setState({
                loading: false,
                searchResults: (searchRes && searchRes.ok && Array.isArray(searchRes.cores)) ?
                    searchRes.cores :
                    this.state.searchResults,
                message: res && res.ok ? 'Updated Board Manager package index.' : '',
                error: res && !res.ok ? (res.error || 'Update index failed.') : ''
            });
        } catch (err) {
            this.setState({loading: false, error: err.message});
        }
    }

    async handleSearchCores () {
        this.setState({loading: true, error: '', message: ''});
        try {
            const res = await ipcRenderer.invoke('arduino-core:search', this.state.searchInput, false);
            this.setState({
                loading: false,
                searchResults: (res && res.ok && Array.isArray(res.cores)) ? res.cores : [],
                message: res && res.ok ?
                    `Found ${(res.cores && res.cores.length) || 0} core(s) in current package index.` :
                    '',
                error: res && !res.ok ? (res.error || 'Search cores failed.') : ''
            });
        } catch (err) {
            this.setState({loading: false, error: err.message});
        }
    }

    async handleInstallCore (e) {
        const coreId = e.currentTarget.getAttribute('data-core-id');
        if (!coreId) {
            return;
        }
        this.setState({loading: true, error: '', message: `Installing ${coreId}...`});
        try {
            const res = await ipcRenderer.invoke('arduino-core:install', coreId);
            await this.refreshStatus();
            this.setState({
                loading: false,
                boards: (res && Array.isArray(res.boards)) ? res.boards : this.state.boards,
                boardsFilterLabel: coreId,
                message: res && res.ok ?
                    `Installed core "${coreId}" successfully (${(res.boards && res.boards.length) || 0} board(s)).` :
                    '',
                error: res && !res.ok ? (res.error || `Failed to install ${coreId}.`) : ''
            });
        } catch (err) {
            this.setState({loading: false, error: err.message});
        }
    }

    async handleUninstallCore (e) {
        const coreId = e.currentTarget.getAttribute('data-core-id');
        if (!coreId) {
            return;
        }
        this.setState({loading: true, error: '', message: ''});
        try {
            const res = await ipcRenderer.invoke('arduino-core:uninstall', coreId);
            await this.refreshStatus();
            this.setState({
                loading: false,
                boards: [],
                boardsFilterLabel: '',
                message: res && res.ok ? `Uninstalled core "${coreId}".` : '',
                error: res && !res.ok ? (res.error || `Failed to uninstall ${coreId}.`) : ''
            });
        } catch (err) {
            this.setState({loading: false, error: err.message});
        }
    }

    async handleViewBoards (e) {
        const coreId = e.currentTarget.getAttribute('data-core-id') || '';
        this.setState({loading: true, error: '', selectedBoardDetails: null});
        try {
            const res = await ipcRenderer.invoke('arduino-core:list-boards', coreId);
            this.setState({
                loading: false,
                boards: (res && res.ok && Array.isArray(res.boards)) ? res.boards : [],
                boardsFilterLabel: coreId || 'All installed 3rd-party cores',
                error: res && !res.ok ? (res.error || 'Failed to list boards.') : ''
            });
        } catch (err) {
            this.setState({loading: false, error: err.message});
        }
    }

    async handleInspectBoardOptions (e) {
        const fqbn = e.currentTarget.getAttribute('data-fqbn') || '';
        if (!fqbn) {
            return;
        }
        this.setState({loading: true, error: ''});
        try {
            const res = await ipcRenderer.invoke('arduino-core:board-details', fqbn);
            if (!res || !res.ok) {
                this.setState({
                    loading: false,
                    error: (res && res.error) || 'Unable to inspect board options.'
                });
                return;
            }
            const defaults = {};
            (res.configOptions || []).forEach(opt => {
                const picked = opt.values.find(v => v.selected) || opt.values[0];
                if (picked) {
                    defaults[opt.option] = picked.value;
                }
            });
            this.setState({
                loading: false,
                selectedBoardDetails: res,
                selectedOptionValues: defaults
            });
        } catch (err) {
            this.setState({loading: false, error: err.message});
        }
    }

    handleOptionSelectChange (e) {
        const optKey = e.currentTarget.getAttribute('data-option-key');
        const val = e.target.value;
        if (!optKey) {
            return;
        }
        this.setState(prev => ({
            selectedOptionValues: Object.assign({}, prev.selectedOptionValues, {[optKey]: val})
        }));
    }

    buildComposedFqbn () {
        const details = this.state.selectedBoardDetails;
        if (!details) {
            return '';
        }
        const pairs = (details.configOptions || [])
            .map(opt => {
                const val = this.state.selectedOptionValues[opt.option];
                return val ? `${opt.option}=${val}` : '';
            })
            .filter(Boolean);
        return pairs.length > 0 ? `${details.baseFqbn}:${pairs.join(',')}` : details.baseFqbn;
    }

    handleCopyFqbn (e) {
        const fqbn = e.currentTarget.getAttribute('data-fqbn');
        if (fqbn && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(fqbn);
            this.setState({message: `Copied FQBN: ${fqbn}`});
        }
    }

    render () {
        if (!this.props.visible) {
            return null;
        }

        const {
            boards,
            boardsFilterLabel,
            error,
            loading,
            logs,
            message,
            searchInput,
            searchResults,
            selectedBoardDetails,
            selectedOptionValues,
            status,
            urlInput
        } = this.state;
        const composedFqbn = this.buildComposedFqbn();

        const additionalUrls = (status && Array.isArray(status.additionalUrls)) ? status.additionalUrls : [];
        const installedCores = (status && Array.isArray(status.installedCores)) ? status.installedCores : [];
        const installedIds = new Set(installedCores.map(c => c.id));

        return (
            <div className={styles.modalOverlay}>
                <div className={styles.modalContainer}>
                    <div className={styles.header}>
                        <div className={styles.headerLeft}>
                            <h2 className={styles.headerTitle}>
                                MKEBlock Arduino Core Manager (3rd-Party Packages)
                            </h2>
                            <span className={styles.badge}>
                                Ctrl+Shift+Alt+C
                            </span>
                        </div>
                        <button
                            aria-label="Close core manager"
                            className={styles.closeBtn}
                            type="button"
                            onClick={this.props.onClose}
                        >
                            x
                        </button>
                    </div>

                    <div className={styles.body}>
                        {message ? (
                            <div className={classNames(styles.banner, styles.bannerOk)}>
                                {message}
                            </div>
                        ) : null}

                        {error ? (
                            <div className={classNames(styles.banner, styles.bannerErr)}>
                                {error}
                            </div>
                        ) : null}

                        <div className={styles.card}>
                            <div className={styles.cardTitle}>
                                <span>Environment Status (Writable userData Storage)</span>
                            </div>
                            <div className={styles.metaGrid}>
                                <div className={styles.metaItem}>
                                    <div className={styles.metaLabel}>Arduino CLI</div>
                                    <div className={styles.metaValue}>
                                        {status && status.cliAvailable ?
                                            `v${status.cliVersion || 'ready'}` :
                                            'Not found (run npm run fetch:tools)'}
                                    </div>
                                </div>
                                <div className={styles.metaItem}>
                                    <div className={styles.metaLabel}>3rd-Party Cores Storage</div>
                                    <div className={styles.metaValue}>
                                        {(status && status.coresRootDir) || '...'}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className={styles.card}>
                            <div className={styles.cardTitle}>
                                <span>Additional Boards Manager URLs</span>
                                <button
                                    className={styles.secondaryBtn}
                                    disabled={loading}
                                    type="button"
                                    onClick={this.handleUpdateIndex}
                                >
                                    Refresh Index
                                </button>
                            </div>
                            <div className={styles.row}>
                                <input
                                    className={styles.input}
                                    placeholder="https://.../package_xxx_index.json"
                                    type="text"
                                    value={urlInput}
                                    onChange={this.handleUrlInputChange}
                                />
                                <button
                                    className={styles.blueBtn}
                                    disabled={loading}
                                    type="button"
                                    onClick={this.handleAddUrl}
                                >
                                    {loading ? 'Working...' : 'Add URL & Update Index'}
                                </button>
                            </div>
                            {additionalUrls.length > 0 ? (
                                <div className={styles.urlList}>
                                    {additionalUrls.map(url => (
                                        <div
                                            className={styles.urlChip}
                                            key={url}
                                        >
                                            <span>{url}</span>
                                            <button
                                                className={styles.dangerBtn}
                                                data-url={url}
                                                disabled={loading}
                                                type="button"
                                                onClick={this.handleRemoveUrl}
                                            >
                                                Remove
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className={styles.coreMeta}>
                                    No additional URLs configured yet. Paste a package_*_index.json URL above.
                                </div>
                            )}
                        </div>

                        <div className={styles.card}>
                            <div className={styles.cardTitle}>
                                <span>Installed 3rd-Party Cores ({installedCores.length})</span>
                                <button
                                    className={styles.secondaryBtn}
                                    disabled={loading}
                                    type="button"
                                    onClick={this.handleViewBoards}
                                >
                                    List All Installed FQBNs
                                </button>
                            </div>
                            {installedCores.length > 0 ? installedCores.map(core => (
                                <div
                                    className={styles.coreRow}
                                    key={core.id}
                                >
                                    <div className={styles.coreInfo}>
                                        <div className={styles.coreName}>
                                            {core.name} ({core.id} @ {core.installed})
                                        </div>
                                        <div className={styles.coreMeta}>
                                            Maintainer: {core.maintainer || 'N/A'}
                                            {core.boards && core.boards.length > 0 ?
                                                ` — Boards: ${core.boards.join(', ')}` :
                                                ''}
                                        </div>
                                    </div>
                                    <div className={styles.row}>
                                        <button
                                            className={styles.secondaryBtn}
                                            data-core-id={core.id}
                                            disabled={loading}
                                            type="button"
                                            onClick={this.handleViewBoards}
                                        >
                                            View FQBNs
                                        </button>
                                        <button
                                            className={styles.dangerBtn}
                                            data-core-id={core.id}
                                            disabled={loading}
                                            type="button"
                                            onClick={this.handleUninstallCore}
                                        >
                                            Uninstall
                                        </button>
                                    </div>
                                </div>
                            )) : (
                                <div className={styles.coreMeta}>
                                    No 3rd-party cores installed in userData yet.
                                </div>
                            )}
                        </div>

                        <div className={styles.card}>
                            <div className={styles.cardTitle}>
                                <span>Search & Install Cores</span>
                            </div>
                            <div className={styles.row}>
                                <input
                                    className={styles.input}
                                    placeholder="Filter core name or ID (e.g. PY32) or leave empty for all"
                                    type="text"
                                    value={searchInput}
                                    onChange={this.handleSearchInputChange}
                                />
                                <button
                                    className={styles.blueBtn}
                                    disabled={loading}
                                    type="button"
                                    onClick={this.handleSearchCores}
                                >
                                    Search Cores
                                </button>
                            </div>
                            {searchResults.map(core => (
                                <div
                                    className={styles.coreRow}
                                    key={`${core.id}-${core.latest}`}
                                >
                                    <div className={styles.coreInfo}>
                                        <div className={styles.coreName}>
                                            {core.name} ({core.id} — latest {core.latest})
                                        </div>
                                        <div className={styles.coreMeta}>
                                            {core.boards && core.boards.length > 0 ?
                                                `Boards: ${core.boards.join(', ')}` :
                                                core.maintainer || core.id}
                                        </div>
                                    </div>
                                    <button
                                        className={styles.primaryBtn}
                                        data-core-id={core.id}
                                        disabled={loading}
                                        type="button"
                                        onClick={this.handleInstallCore}
                                    >
                                        {installedIds.has(core.id) ? 'Reinstall / Update' : 'Install'}
                                    </button>
                                </div>
                            ))}
                        </div>

                        {boards.length > 0 ? (
                            <div className={styles.card}>
                                <div className={styles.cardTitle}>
                                    <span>Available Boards / FQBN ({boardsFilterLabel})</span>
                                </div>
                                {boards.map(board => (
                                    <div
                                        className={styles.coreRow}
                                        key={board.fqbn}
                                    >
                                        <div className={styles.coreInfo}>
                                            <div className={styles.coreName}>{board.name}</div>
                                            <div className={styles.coreMeta}>{board.fqbn}</div>
                                        </div>
                                        <div className={styles.row}>
                                            <button
                                                className={styles.secondaryBtn}
                                                data-fqbn={board.fqbn}
                                                disabled={loading}
                                                type="button"
                                                onClick={this.handleInspectBoardOptions}
                                            >
                                                Options / Full FQBN
                                            </button>
                                            <button
                                                className={styles.secondaryBtn}
                                                data-fqbn={board.fqbn}
                                                type="button"
                                                onClick={this.handleCopyFqbn}
                                            >
                                                Copy Base FQBN
                                            </button>
                                        </div>
                                    </div>
                                ))}
                                {selectedBoardDetails ? (
                                    <div className={styles.card}>
                                        <div className={styles.cardTitle}>
                                            <span>
                                                Board Options: {selectedBoardDetails.name}
                                            </span>
                                            <button
                                                className={styles.primaryBtn}
                                                data-fqbn={composedFqbn}
                                                type="button"
                                                onClick={this.handleCopyFqbn}
                                            >
                                                Copy Full FQBN
                                            </button>
                                        </div>
                                        <div className={styles.urlChip}>
                                            <span>{composedFqbn}</span>
                                        </div>
                                        {(selectedBoardDetails.configOptions || []).map(opt => (
                                            <div
                                                className={styles.row}
                                                key={opt.option}
                                            >
                                                <span className={styles.coreMeta}>{opt.label}:</span>
                                                <select
                                                    className={styles.input}
                                                    data-option-key={opt.option}
                                                    value={selectedOptionValues[opt.option] || ''}
                                                    onChange={this.handleOptionSelectChange}
                                                >
                                                    {opt.values.map(v => (
                                                        <option
                                                            key={v.value}
                                                            value={v.value}
                                                        >
                                                            {v.label} ({v.value})
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                        ))}
                                    </div>
                                ) : null}
                            </div>
                        ) : null}

                        {logs.length > 0 ? (
                            <pre className={styles.logBox}>{logs.join('\n')}</pre>
                        ) : null}
                    </div>
                </div>
            </div>
        );
    }
}

ArduinoCoreModal.propTypes = {
    onClose: PropTypes.func.isRequired,
    visible: PropTypes.bool
};

export default createAddonSlotComponent('ArduinoCoreModal', ArduinoCoreModal);
