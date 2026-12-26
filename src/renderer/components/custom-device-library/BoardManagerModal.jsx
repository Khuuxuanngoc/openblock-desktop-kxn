import {ipcRenderer} from 'electron';
import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';

import Modal from 'openblock-gui/src/containers/modal.jsx';
import deviceIcon from 'openblock-gui/src/components/action-menu/icon--sprite.svg';

import {createAddonSlotComponent} from '../../addonRuntime';
import CardExternalLinks from '../custom-library-item/CardExternalLinks.jsx';
import DeveloperBadge from '../custom-library-item/DeveloperBadge.jsx';
import styles from '../custom-extension-library/OnlineExtensionManagerModal.css';

class BoardManagerModal extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleLoadRegistry',
            'handleRegistryChange',
            'handleRefreshClick',
            'handleRemoveRegistry',
            'handleSearchChange',
            'handleUrlInputChange',
            'handleInstallOrLoadUrl',
            'handleCardVersionChange',
            'handleInstallCardClick',
            'handleUninstallCardClick',
            'handleCopyTemplate',
            'handleDismissNotice',
            'handleIconError'
        ]);

        this.state = {
            registries: [],
            activeRegistryUrl: '',
            registryName: '',
            boards: [],
            policy: null,
            selectedVersionById: {},
            loadingRegistry: true,
            notInitialized: false,
            repoUrl: null,
            sampleBoardsJson: '',
            urlInput: '',
            searchQuery: '',
            busyId: null,
            busyUrlSubmit: false,
            notice: null
        };
    }

    componentDidMount () {
        this.initManager();
    }

    async initManager () {
        const cfgRes = await ipcRenderer.invoke('online-boards:get-config');
        const config = (cfgRes && cfgRes.config) || {registries: [], activeRegistryUrl: ''};
        this.setState({
            registries: config.registries || [],
            activeRegistryUrl: config.activeRegistryUrl || '',
            policy: config.policy || null
        });
        await this.handleLoadRegistry(config.activeRegistryUrl);
    }

    async handleLoadRegistry (targetUrl) {
        this.setState({
            loadingRegistry: true,
            notInitialized: false,
            notice: null
        });

        const res = await ipcRenderer.invoke('online-boards:fetch-registry', targetUrl);
        const config = (res && res.config) || {};

        if (!res || !res.ok) {
            this.setState({
                loadingRegistry: false,
                registries: config.registries || this.state.registries,
                activeRegistryUrl: config.activeRegistryUrl || targetUrl || this.state.activeRegistryUrl,
                registryName: (res && res.registryName) || '',
                boards: [],
                policy: (res && res.policy) || this.state.policy,
                notInitialized: Boolean(res && res.notInitialized),
                repoUrl: (res && res.repoUrl) || null,
                sampleBoardsJson: (res && res.sampleBoardsJson) || '',
                notice: (res && res.notInitialized) ? null : {
                    type: 'error',
                    text: (res && res.error) || 'Failed to load online boards registry.'
                }
            });
            return;
        }

        this.setState({
            loadingRegistry: false,
            registries: config.registries || this.state.registries,
            activeRegistryUrl: res.registryUrl || config.activeRegistryUrl || targetUrl,
            registryName: res.registryName || '',
            boards: Array.isArray(res.boards) ? res.boards : [],
            policy: res.policy || config.policy || this.state.policy,
            notInitialized: false,
            repoUrl: null,
            sampleBoardsJson: res.sampleBoardsJson || '',
            notice: res.offline ? {
                type: 'info',
                text: `Offline mode — showing cached board list (${
                    Array.isArray(res.boards) ? res.boards.length : 0
                } board(s)).`
            } : null
        });

        if (typeof this.props.onBoardsChanged === 'function') {
            await this.props.onBoardsChanged();
        }
    }

    handleRegistryChange (event) {
        const nextUrl = event.target.value;
        this.setState({activeRegistryUrl: nextUrl});
        this.handleLoadRegistry(nextUrl);
    }

    handleRefreshClick () {
        this.handleLoadRegistry(this.state.activeRegistryUrl);
    }

    async handleRemoveRegistry () {
        const res = await ipcRenderer.invoke('online-boards:remove-registry', this.state.activeRegistryUrl);
        const config = (res && res.config) || {};
        this.setState({
            registries: config.registries || [],
            activeRegistryUrl: config.activeRegistryUrl || ''
        });
        await this.handleLoadRegistry(config.activeRegistryUrl);
    }

    handleSearchChange (event) {
        this.setState({searchQuery: event.target.value});
    }

    handleUrlInputChange (event) {
        this.setState({urlInput: event.target.value});
    }

    async handleInstallOrLoadUrl (event) {
        event.preventDefault();
        const rawUrl = this.state.urlInput.trim();
        if (!rawUrl) {
            this.setState({
                notice: {
                    type: 'error',
                    text: 'Please enter a GitHub repo (e.g. owner/board-repo), ' +
                        'boards.json URL, or board .json / .zip URL.'
                }
            });
            return;
        }

        this.setState({busyUrlSubmit: true, notice: null});
        const res = await ipcRenderer.invoke('online-boards:install-url', rawUrl);
        this.setState({busyUrlSubmit: false});

        if (!res || !res.ok) {
            this.setState({
                notice: {
                    type: 'error',
                    text: (res && res.error) || 'Failed to install or load board from URL.'
                }
            });
            return;
        }

        if (res.action === 'loaded_registry') {
            const config = res.config || {};
            this.setState({
                registries: config.registries || this.state.registries,
                activeRegistryUrl: res.registryUrl || config.activeRegistryUrl,
                registryName: res.registryName || '',
                boards: Array.isArray(res.boards) ? res.boards : [],
                policy: res.policy || this.state.policy,
                notInitialized: false,
                urlInput: '',
                notice: {
                    type: 'success',
                    text: `Loaded boards registry "${res.registryName || res.registryUrl}" ` +
                        `(${(res.boards || []).length} board(s)).`
                }
            });
            if (typeof this.props.onBoardsChanged === 'function') {
                await this.props.onBoardsChanged();
            }
            return;
        }

        if (typeof this.props.onBoardsChanged === 'function') {
            await this.props.onBoardsChanged();
        }
        await this.handleLoadRegistry(this.state.activeRegistryUrl);

        const imported = Array.isArray(res.imported) ? res.imported : [];
        const names = imported.map(item => `${item.name} (${item.deviceId})`).join(', ');
        this.setState({
            urlInput: '',
            notice: {
                type: 'success',
                text: `Installed ${names || 'board'} from URL.`
            }
        });
    }

    getSelectedVersionEntry (item) {
        const versions = Array.isArray(item.versions) && item.versions.length > 0 ?
            item.versions :
            [{
                version: item.version,
                downloadUrl: item.downloadUrl,
                inlineConfig: item.inlineConfig || null,
                notes: '',
                cmpToInstalled: item.isInstalled ? 0 : 1
            }];
        const chosenVer = this.state.selectedVersionById[item.deviceId];
        return versions.find(v => v.version === chosenVer) || versions[0];
    }

    handleCardVersionChange (event) {
        const deviceId = event.currentTarget.dataset.deviceId;
        const nextVersion = event.target.value;
        this.setState(prev => ({
            selectedVersionById: Object.assign({}, prev.selectedVersionById, {
                [deviceId]: nextVersion
            })
        }));
    }

    async handleInstallCardClick (event) {
        const deviceId = event.currentTarget.dataset.deviceId;
        const entry = this.state.boards.find(item => item.deviceId === deviceId);
        if (!entry) {
            return;
        }
        const targetVer = this.getSelectedVersionEntry(entry);

        this.setState({busyId: deviceId, notice: null});
        const res = await ipcRenderer.invoke('online-boards:install-entry', {
            downloadUrl: targetVer.downloadUrl || entry.downloadUrl,
            inlineConfig: targetVer.inlineConfig || entry.inlineConfig || null,
            iconURL: entry.iconURL || '',
            connectionIconURL: entry.connectionIconURL || '',
            connectionSmallIconURL: entry.connectionSmallIconURL || '',
            learnMore: entry.learnMore || '',
            helpLink: entry.helpLink || '',
            buyUrl: entry.buyUrl || '',
            registryUrl: this.state.activeRegistryUrl
        });

        this.setState({busyId: null});
        if (!res || !res.ok) {
            this.setState({
                notice: {
                    type: 'error',
                    text: (res && res.error) || `Failed to install "${entry.name}".`
                }
            });
            return;
        }

        if (res.registry && res.registry.ok) {
            this.setState({
                boards: res.registry.boards || this.state.boards,
                policy: res.registry.policy || this.state.policy
            });
        } else {
            await this.handleLoadRegistry(this.state.activeRegistryUrl);
        }

        if (typeof this.props.onBoardsChanged === 'function') {
            await this.props.onBoardsChanged();
        }

        // Phase 4: Auto-check & install 3rd-party Arduino Core if board declares corePackageUrl
        const installedBoard = res.board || (targetVer && targetVer.inlineConfig) || entry;
        const targetFqbn = (installedBoard && installedBoard.fqbn) || entry.fqbn || '';
        const targetCoreUrl = (installedBoard && installedBoard.corePackageUrl) || entry.corePackageUrl || '';
        const targetCoreId = (installedBoard && installedBoard.coreId) || entry.coreId || '';

        if (targetFqbn || targetCoreId) {
            const checkRes = await ipcRenderer.invoke('arduino-core:check-fqbn', targetFqbn, targetCoreId);
            if (checkRes && checkRes.required && !checkRes.installed && targetCoreUrl) {
                if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                    this.setState({
                        notice: {
                            type: 'error',
                            text: `Đã cài board "${entry.name}", nhưng không có mạng để tải Core. Vui lòng kiểm tra kết nối mạng.` // eslint-disable-line max-len
                        }
                    });
                    return;
                }
                this.setState({
                    busyId: deviceId,
                    notice: {
                        type: 'info',
                        text: `Đang cài đặt bộ biên dịch (Core ${checkRes.coreId || targetCoreId}) cho "${entry.name}"...` // eslint-disable-line max-len
                    }
                });
                const coreRes = await ipcRenderer.invoke('arduino-core:ensure-board-core', {
                    fqbn: targetFqbn,
                    coreId: targetCoreId,
                    corePackageUrl: targetCoreUrl,
                    name: entry.name
                });
                this.setState({busyId: null});
                if (!coreRes || !coreRes.ok) {
                    this.setState({
                        notice: {
                            type: 'error',
                            text: (coreRes && coreRes.error) ||
                                `Đã cài "${entry.name}", nhưng lỗi cài đặt Core.`
                        }
                    });
                    return;
                }
            }
        }

        this.setState({
            notice: {
                type: 'success',
                text: `Installed "${entry.name}" (v${targetVer.version}) successfully.`
            }
        });
    }

    async handleUninstallCardClick (event) {
        const deviceId = event.currentTarget.dataset.deviceId;
        const entry = this.state.boards.find(item => item.deviceId === deviceId);

        this.setState({busyId: deviceId, notice: null});
        const res = await ipcRenderer.invoke('custom-boards:delete', deviceId);
        this.setState({busyId: null});

        if (!res || !res.ok) {
            this.setState({
                notice: {
                    type: 'error',
                    text: (res && res.error) || `Failed to uninstall "${deviceId}".`
                }
            });
            return;
        }

        if (typeof this.props.onBoardsChanged === 'function') {
            await this.props.onBoardsChanged();
        }
        await this.handleLoadRegistry(this.state.activeRegistryUrl);

        this.setState({
            notice: {
                type: 'success',
                text: `Uninstalled "${(entry && entry.name) || deviceId}".`
            }
        });
    }

    handleCopyTemplate () {
        if (!this.state.sampleBoardsJson || !navigator.clipboard) {
            return;
        }
        navigator.clipboard.writeText(this.state.sampleBoardsJson)
            .then(() => {
                this.setState({
                    notice: {
                        type: 'success',
                        text: 'Copied sample boards.json to clipboard.'
                    }
                });
            })
            .catch(() => {});
    }

    handleDismissNotice () {
        this.setState({notice: null});
    }

    handleIconError (event) {
        event.currentTarget.src = deviceIcon;
    }

    renderVersionSelector (item) {
        if (!Array.isArray(item.versions) || item.versions.length <= 1) {
            const onlyVer = item.versions && item.versions[0];
            if (onlyVer && onlyVer.notes) {
                return (
                    <div className={styles.versionNotes}>{onlyVer.notes}</div>
                );
            }
            return null;
        }
        const selectedVer = this.getSelectedVersionEntry(item);
        return (
            <div>
                <div className={styles.versionRow}>
                    <span className={styles.toolbarLabel}>Version:</span>
                    <select
                        className={styles.versionSelect}
                        data-device-id={item.deviceId}
                        value={selectedVer.version}
                        onChange={this.handleCardVersionChange}
                    >
                        {item.versions.map((ver, vIdx) => (
                            <option
                                key={ver.version}
                                value={ver.version}
                            >
                                {`v${ver.version}${vIdx === 0 ? ' (latest)' : ''}${
                                    ver.version === item.installedVersion ? ' [installed]' : ''
                                }`}
                            </option>
                        ))}
                    </select>
                </div>
                {selectedVer.notes ? (
                    <div className={styles.versionNotes}>
                        {selectedVer.notes}
                    </div>
                ) : null}
            </div>
        );
    }

    renderActionButtons (item) {
        const isBusy = this.state.busyId === item.deviceId;
        const targetVer = this.getSelectedVersionEntry(item);
        const versionsCount = Array.isArray(item.versions) ? item.versions.length : 1;
        const verSuffix = versionsCount > 1 ? ` v${targetVer.version}` : '';

        if (!item.isInstalled) {
            return (
                <button
                    className={`${styles.btn} ${styles.btnPrimary}`}
                    data-device-id={item.deviceId}
                    disabled={Boolean(this.state.busyId)}
                    type="button"
                    onClick={this.handleInstallCardClick}
                >
                    {isBusy ? 'Installing...' : `Install${verSuffix}`}
                </button>
            );
        }

        const cmp = typeof targetVer.cmpToInstalled === 'number' ? targetVer.cmpToInstalled : 0;
        let btnClass = styles.btn;
        let actionLabel = `Reinstall${verSuffix}`;
        if (cmp > 0) {
            btnClass = `${styles.btn} ${styles.btnUpdate}`;
            actionLabel = `Update (v${item.installedVersion} -> v${targetVer.version})`;
        } else if (cmp < 0) {
            btnClass = `${styles.btn} ${styles.btnRollback}`;
            actionLabel = `Rollback -> v${targetVer.version}`;
        }

        return (
            <React.Fragment>
                <button
                    className={btnClass}
                    data-device-id={item.deviceId}
                    disabled={Boolean(this.state.busyId)}
                    type="button"
                    onClick={this.handleInstallCardClick}
                >
                    {isBusy ? 'Installing...' : actionLabel}
                </button>
                <button
                    className={`${styles.btn} ${styles.btnDanger}`}
                    data-device-id={item.deviceId}
                    disabled={Boolean(this.state.busyId)}
                    type="button"
                    onClick={this.handleUninstallCardClick}
                >
                    Uninstall
                </button>
            </React.Fragment>
        );
    }

    renderBody () {
        const {
            loadingRegistry,
            notInitialized,
            repoUrl,
            sampleBoardsJson,
            boards,
            searchQuery
        } = this.state;

        if (loadingRegistry) {
            return (
                <div className={styles.emptyState}>
                    Loading online board list and settings from GitHub...
                </div>
            );
        }

        if (notInitialized) {
            return (
                <div className={styles.emptyState}>
                    <h4 className={styles.emptyTitle}>
                        Repository does not have a boards.json file yet
                    </h4>
                    <p>
                        {`Add a file named boards.json to ${
                            /khuuxuanngoc/i.test(repoUrl || '') ?
                                'Built-in MKE Board Repository' :
                                (repoUrl || 'your GitHub repository')
                        } to configure board hiding, base-board restrictions, parameter overrides, ` +
                            'and downloadable boards, then click Retry.'}
                    </p>
                    <div className={styles.toolbarGroup}>
                        <button
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            type="button"
                            onClick={this.handleCopyTemplate}
                        >
                            Copy boards.json Template
                        </button>
                        <button
                            className={styles.btn}
                            type="button"
                            onClick={this.handleRefreshClick}
                        >
                            Retry
                        </button>
                    </div>
                    {sampleBoardsJson ? (
                        <pre className={styles.codeSample}>{sampleBoardsJson}</pre>
                    ) : null}
                </div>
            );
        }

        const q = searchQuery.trim().toLowerCase();
        const filtered = q ? boards.filter(item =>
            item.name.toLowerCase().includes(q) ||
            item.deviceId.toLowerCase().includes(q) ||
            item.description.toLowerCase().includes(q) ||
            item.baseBoard.toLowerCase().includes(q)
        ) : boards;

        if (filtered.length === 0) {
            return (
                <div className={styles.emptyState}>
                    No boards matched your filter in this boards.json registry (settings/overrides still apply).
                </div>
            );
        }

        return (
            <div className={styles.cardsGrid}>
                {filtered.map(item => (
                    <div
                        className={styles.card}
                        key={item.deviceId}
                    >
                        <div>
                            <div className={styles.cardHeader}>
                                <img
                                    alt={item.name}
                                    className={styles.cardIcon}
                                    src={item.iconURL || deviceIcon}
                                    onError={this.handleIconError}
                                />
                                <div className={styles.cardTitleWrap}>
                                    <div className={styles.cardTitle}>{item.name}</div>
                                    <div className={styles.cardMeta}>
                                        <span>{item.deviceId}</span>
                                        <span className={styles.badge}>{`v${item.version}`}</span>
                                        {item.isInstalled ? (
                                            <span className={`${styles.badge} ${styles.badgeInstalled}`}>
                                                {item.hasUpdate ?
                                                    `Installed v${item.installedVersion}` :
                                                    'Installed'}
                                            </span>
                                        ) : null}
                                    </div>
                                </div>
                            </div>
                            {item.description ? (
                                <p className={styles.cardDesc}>{item.description}</p>
                            ) : null}
                            <div className={styles.cardDevices}>
                                <DeveloperBadge
                                    item={item}
                                    kind="device"
                                    locale={this.props.locale}
                                    placement="bottom"
                                    prefixLabel="Author:"
                                    showOriginTag
                                />
                            </div>
                            <div className={styles.cardDevices}>
                                {`Base: ${item.baseBoard || 'custom'} • Manufacturer: ${item.manufactor}`}
                            </div>
                            <CardExternalLinks
                                buyUrl={item.buyUrl}
                                helpLink={item.helpLink}
                                learnMore={item.learnMore}
                            />
                            {this.renderVersionSelector(item)}
                        </div>
                        <div className={styles.cardActions}>
                            {this.renderActionButtons(item)}
                        </div>
                    </div>
                ))}
            </div>
        );
    }

    render () {
        const {
            registries,
            activeRegistryUrl,
            policy,
            urlInput,
            searchQuery,
            busyUrlSubmit,
            notice
        } = this.state;

        const currentRegistry = registries.find(item => item.url === activeRegistryUrl);
        const canRemoveRegistry = Boolean(currentRegistry && !currentRegistry.isDefault);
        const settings = (policy && policy.settings) || {};
        const overridesCount = policy && policy.overrides ? Object.keys(policy.overrides).length : 0;
        let noticeVariantClass = styles.noticeSuccess;
        if (notice && notice.type === 'error') {
            noticeVariantClass = styles.noticeError;
        } else if (notice && notice.type === 'info') {
            noticeVariantClass = styles.noticeInfo;
        }

        return (
            <Modal
                className={styles.modalContent}
                contentLabel="Online Board Manager"
                id="onlineBoardManagerModal"
                onRequestClose={this.props.onRequestClose}
            >
                <div className={styles.managerShell}>
                    <div className={styles.urlSection}>
                        <form
                            className={styles.urlForm}
                            onSubmit={this.handleInstallOrLoadUrl}
                        >
                            <input
                                className={styles.urlInput}
                                placeholder={'GitHub repo (owner/board-repo), ' +
                                    'boards.json, or board .json/.zip URL'}
                                type="text"
                                value={urlInput}
                                onChange={this.handleUrlInputChange}
                            />
                            <button
                                className={`${styles.btn} ${styles.btnTall} ${styles.btnPrimary}`}
                                disabled={busyUrlSubmit}
                                type="submit"
                            >
                                {busyUrlSubmit ? 'Loading...' : 'Install / Load URL'}
                            </button>
                        </form>
                        <div className={styles.urlHint}>
                            {`Policy active: Default boards ${
                                settings.hideDefaultBoards ? 'Hidden (MKE only)' : 'Visible'
                            } • User custom ${
                                settings.allowUserCustomBoards === false ? 'Locked' : 'Allowed'
                            } • Overrides: ${overridesCount}`}
                        </div>
                    </div>

                    <div className={styles.toolbar}>
                        <div className={styles.toolbarGroup}>
                            <span className={styles.toolbarLabel}>Registry:</span>
                            <select
                                className={styles.registrySelect}
                                value={activeRegistryUrl}
                                onChange={this.handleRegistryChange}
                            >
                                {registries.map(reg => (
                                    <option
                                        key={reg.url}
                                        value={reg.url}
                                    >
                                        {reg.name}
                                    </option>
                                ))}
                            </select>
                            <button
                                className={styles.btn}
                                type="button"
                                onClick={this.handleRefreshClick}
                            >
                                Refresh
                            </button>
                            {canRemoveRegistry ? (
                                <button
                                    className={`${styles.btn} ${styles.btnDanger}`}
                                    type="button"
                                    onClick={this.handleRemoveRegistry}
                                >
                                    Remove
                                </button>
                            ) : null}
                        </div>
                        <div className={styles.toolbarGroup}>
                            <input
                                className={styles.searchInput}
                                placeholder="Search online boards..."
                                type="text"
                                value={searchQuery}
                                onChange={this.handleSearchChange}
                            />
                            {this.props.onImportConfig ? (
                                <button
                                    className={styles.btn}
                                    type="button"
                                    onClick={this.props.onImportConfig}
                                >
                                    Import Config
                                </button>
                            ) : null}
                            {this.props.onOpenCustomBoardModal ? (
                                <button
                                    className={`${styles.btn} ${styles.btnPrimary}`}
                                    type="button"
                                    onClick={this.props.onOpenCustomBoardModal}
                                >
                                    + Add Custom Board
                                </button>
                            ) : null}
                        </div>
                    </div>

                    {notice ? (
                        <div className={`${styles.notice} ${noticeVariantClass}`}>
                            <span>{notice.text}</span>
                            <button
                                aria-label="Close"
                                className={styles.noticeClose}
                                type="button"
                                onClick={this.handleDismissNotice}
                            >
                                ×
                            </button>
                        </div>
                    ) : null}

                    <div className={styles.bodyScroll}>
                        {this.renderBody()}
                    </div>
                </div>
            </Modal>
        );
    }
}

BoardManagerModal.propTypes = {
    locale: PropTypes.string,
    onBoardsChanged: PropTypes.func,
    onImportConfig: PropTypes.func,
    onOpenCustomBoardModal: PropTypes.func,
    onRequestClose: PropTypes.func.isRequired
};

export default createAddonSlotComponent('BoardManagerModal', BoardManagerModal);
