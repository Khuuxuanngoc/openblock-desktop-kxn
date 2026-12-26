import {ipcRenderer} from 'electron';
import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';

import Modal from 'openblock-gui/src/containers/modal.jsx';
import extensionIcon from 'openblock-gui/src/components/action-menu/icon--sprite.svg';

import {createAddonSlotComponent} from '../../addonRuntime';
import CardExternalLinks from '../custom-library-item/CardExternalLinks.jsx';
import DeveloperBadge from '../custom-library-item/DeveloperBadge.jsx';
import styles from './OnlineExtensionManagerModal.css';

class OnlineExtensionManagerModal extends React.Component {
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
            extensions: [],
            selectedVersionById: {},
            loadingRegistry: true,
            notInitialized: false,
            repoUrl: null,
            sampleRegistryJson: '',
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
        const cfgRes = await ipcRenderer.invoke('online-extensions:get-config');
        const config = (cfgRes && cfgRes.config) || {registries: [], activeRegistryUrl: ''};
        this.setState({
            registries: config.registries || [],
            activeRegistryUrl: config.activeRegistryUrl || ''
        });
        await this.handleLoadRegistry(config.activeRegistryUrl);
    }

    async handleLoadRegistry (targetUrl) {
        this.setState({
            loadingRegistry: true,
            notInitialized: false,
            notice: null
        });

        const res = await ipcRenderer.invoke('online-extensions:fetch-registry', targetUrl, this.props.locale);
        const config = (res && res.config) || {};

        if (!res || !res.ok) {
            this.setState({
                loadingRegistry: false,
                registries: config.registries || this.state.registries,
                activeRegistryUrl: config.activeRegistryUrl || targetUrl || this.state.activeRegistryUrl,
                registryName: (res && res.registryName) || '',
                extensions: [],
                notInitialized: Boolean(res && res.notInitialized),
                repoUrl: (res && res.repoUrl) || null,
                sampleRegistryJson: (res && res.sampleRegistryJson) || '',
                notice: (res && res.notInitialized) ? null : {
                    type: 'error',
                    text: (res && res.error) || 'Failed to load online extension registry.'
                }
            });
            return;
        }

        this.setState({
            loadingRegistry: false,
            registries: config.registries || this.state.registries,
            activeRegistryUrl: res.registryUrl || config.activeRegistryUrl || targetUrl,
            registryName: res.registryName || '',
            extensions: Array.isArray(res.extensions) ? res.extensions : [],
            notInitialized: false,
            repoUrl: null,
            sampleRegistryJson: res.sampleRegistryJson || '',
            notice: res.offline ? {
                type: 'info',
                text: `Offline mode — showing cached extension list (${
                    Array.isArray(res.extensions) ? res.extensions.length : 0
                } item(s)).`
            } : null
        });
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
        const res = await ipcRenderer.invoke('online-extensions:remove-registry', this.state.activeRegistryUrl);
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
                    text: 'Please enter a GitHub repo (e.g. makereduvn/mkeblock-extensions), ' +
                        '.mext / .zip URL, or registry.json URL.'
                }
            });
            return;
        }

        this.setState({busyUrlSubmit: true, notice: null});
        const res = await ipcRenderer.invoke('online-extensions:install-url', rawUrl, this.props.locale);
        this.setState({busyUrlSubmit: false});

        if (!res || !res.ok) {
            this.setState({
                notice: {
                    type: 'error',
                    text: (res && res.error) || 'Failed to install or load from URL.'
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
                extensions: Array.isArray(res.extensions) ? res.extensions : [],
                notInitialized: false,
                urlInput: '',
                notice: {
                    type: 'success',
                    text: `Loaded registry "${res.registryName || res.registryUrl}" ` +
                        `(${(res.extensions || []).length} extension(s)).`
                }
            });
            return;
        }

        if (typeof this.props.onExtensionsChanged === 'function') {
            await this.props.onExtensionsChanged();
        }
        await this.handleLoadRegistry(this.state.activeRegistryUrl);

        const imported = Array.isArray(res.imported) ? res.imported : [];
        const names = imported.map(item => `${item.name} (${item.extensionId})`).join(', ');
        this.setState({
            urlInput: '',
            notice: {
                type: 'success',
                text: `Installed ${names || 'extension'} from URL.`
            }
        });
    }

    getSelectedVersionEntry (item) {
        const versions = Array.isArray(item.versions) && item.versions.length > 0 ?
            item.versions :
            [{
                version: item.version,
                downloadUrl: item.downloadUrl,
                notes: '',
                cmpToInstalled: item.isInstalled ? 0 : 1
            }];
        const chosenVer = this.state.selectedVersionById[item.extensionId];
        return versions.find(v => v.version === chosenVer) || versions[0];
    }

    handleCardVersionChange (event) {
        const extId = event.currentTarget.dataset.extId;
        const nextVersion = event.target.value;
        this.setState(prev => ({
            selectedVersionById: Object.assign({}, prev.selectedVersionById, {
                [extId]: nextVersion
            })
        }));
    }

    async handleInstallCardClick (event) {
        const extId = event.currentTarget.dataset.extId;
        const entry = this.state.extensions.find(item => item.extensionId === extId);
        if (!entry) {
            return;
        }
        const targetVer = this.getSelectedVersionEntry(entry);

        this.setState({busyId: extId, notice: null});
        if (typeof this.props.onBeforeDeleteExtension === 'function') {
            this.props.onBeforeDeleteExtension(extId);
        }

        const res = await ipcRenderer.invoke(
            'online-extensions:install-entry',
            {
                downloadUrl: targetVer.downloadUrl || entry.downloadUrl,
                registryUrl: this.state.activeRegistryUrl
            },
            this.props.locale
        );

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

        if (typeof this.props.onExtensionsChanged === 'function') {
            await this.props.onExtensionsChanged();
        }

        if (res.registry && res.registry.ok) {
            this.setState({
                extensions: res.registry.extensions || this.state.extensions
            });
        } else {
            await this.handleLoadRegistry(this.state.activeRegistryUrl);
        }

        this.setState({
            notice: {
                type: 'success',
                text: `Installed "${entry.name}" (v${targetVer.version}) successfully.`
            }
        });
    }

    async handleUninstallCardClick (event) {
        const extId = event.currentTarget.dataset.extId;
        const entry = this.state.extensions.find(item => item.extensionId === extId);

        this.setState({busyId: extId, notice: null});
        if (typeof this.props.onBeforeDeleteExtension === 'function') {
            this.props.onBeforeDeleteExtension(extId);
        }

        const res = await ipcRenderer.invoke('custom-extensions:delete', extId, this.props.locale);
        this.setState({busyId: null});

        if (!res || !res.ok) {
            this.setState({
                notice: {
                    type: 'error',
                    text: (res && res.error) || `Failed to uninstall "${extId}".`
                }
            });
            return;
        }

        if (typeof this.props.onExtensionsChanged === 'function') {
            await this.props.onExtensionsChanged();
        }
        await this.handleLoadRegistry(this.state.activeRegistryUrl);

        this.setState({
            notice: {
                type: 'success',
                text: `Uninstalled "${(entry && entry.name) || extId}".`
            }
        });
    }

    handleCopyTemplate () {
        if (!this.state.sampleRegistryJson || !navigator.clipboard) {
            return;
        }
        navigator.clipboard.writeText(this.state.sampleRegistryJson)
            .then(() => {
                this.setState({
                    notice: {
                        type: 'success',
                        text: 'Copied sample registry.json to clipboard.'
                    }
                });
            })
            .catch(() => {});
    }

    handleDismissNotice () {
        this.setState({notice: null});
    }

    handleIconError (event) {
        event.currentTarget.src = extensionIcon;
    }

    renderVersionSelector (item) {
        if (!Array.isArray(item.versions) || item.versions.length <= 1) {
            return null;
        }
        const selectedVer = this.getSelectedVersionEntry(item);
        return (
            <div>
                <div className={styles.versionRow}>
                    <span className={styles.toolbarLabel}>Version:</span>
                    <select
                        className={styles.versionSelect}
                        data-ext-id={item.extensionId}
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
        const isBusy = this.state.busyId === item.extensionId;
        const targetVer = this.getSelectedVersionEntry(item);
        const versionsCount = Array.isArray(item.versions) ? item.versions.length : 1;
        const verSuffix = versionsCount > 1 ? ` v${targetVer.version}` : '';

        if (!item.isInstalled) {
            return (
                <button
                    className={`${styles.btn} ${styles.btnPrimary}`}
                    data-ext-id={item.extensionId}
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
                    data-ext-id={item.extensionId}
                    disabled={Boolean(this.state.busyId)}
                    type="button"
                    onClick={this.handleInstallCardClick}
                >
                    {isBusy ? 'Installing...' : actionLabel}
                </button>
                <button
                    className={`${styles.btn} ${styles.btnDanger}`}
                    data-ext-id={item.extensionId}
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
            sampleRegistryJson,
            extensions,
            searchQuery
        } = this.state;

        if (loadingRegistry) {
            return (
                <div className={styles.emptyState}>
                    Loading online extension list from GitHub...
                </div>
            );
        }

        if (notInitialized) {
            return (
                <div className={styles.emptyState}>
                    <h4 className={styles.emptyTitle}>
                        Repository does not have a registry.json file yet
                    </h4>
                    <p>
                        {`Add a file named registry.json (and your .mext / .zip packages) to ${
                            repoUrl || 'your GitHub repository'
                        }, then click Refresh.`}
                    </p>
                    <div className={styles.toolbarGroup}>
                        <button
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            type="button"
                            onClick={this.handleCopyTemplate}
                        >
                            Copy registry.json Template
                        </button>
                        <button
                            className={styles.btn}
                            type="button"
                            onClick={this.handleRefreshClick}
                        >
                            Retry
                        </button>
                    </div>
                    {sampleRegistryJson ? (
                        <pre className={styles.codeSample}>{sampleRegistryJson}</pre>
                    ) : null}
                </div>
            );
        }

        const q = searchQuery.trim().toLowerCase();
        const filtered = q ? extensions.filter(item =>
            item.name.toLowerCase().includes(q) ||
            item.extensionId.toLowerCase().includes(q) ||
            item.description.toLowerCase().includes(q) ||
            item.author.toLowerCase().includes(q)
        ) : extensions;

        if (filtered.length === 0) {
            return (
                <div className={styles.emptyState}>
                    No extensions matched your filter in this registry.
                </div>
            );
        }

        return (
            <div className={styles.cardsGrid}>
                {filtered.map(item => (
                    <div
                        className={styles.card}
                        key={item.extensionId}
                    >
                        <div>
                            <div className={styles.cardHeader}>
                                <img
                                    alt={item.name}
                                    className={styles.cardIcon}
                                    src={item.iconURL || extensionIcon}
                                    onError={this.handleIconError}
                                />
                                <div className={styles.cardTitleWrap}>
                                    <div className={styles.cardTitle}>{item.name}</div>
                                    <div className={styles.cardMeta}>
                                        <span>{item.extensionId}</span>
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
                                    kind="extension"
                                    locale={this.props.locale}
                                    placement="bottom"
                                    prefixLabel="Developers:"
                                    showOriginTag
                                />
                            </div>
                            <div className={styles.cardDevices}>
                                {`Devices: ${(item.supportDevice || ['*']).join(', ')}`}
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
            urlInput,
            searchQuery,
            busyUrlSubmit,
            notice
        } = this.state;

        const currentRegistry = registries.find(item => item.url === activeRegistryUrl);
        const canRemoveRegistry = Boolean(currentRegistry && !currentRegistry.isDefault);
        let noticeVariantClass = styles.noticeSuccess;
        if (notice && notice.type === 'error') {
            noticeVariantClass = styles.noticeError;
        } else if (notice && notice.type === 'info') {
            noticeVariantClass = styles.noticeInfo;
        }

        return (
            <Modal
                className={styles.modalContent}
                contentLabel="Online Extension Manager"
                id="onlineExtensionManagerModal"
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
                                placeholder={'GitHub repo (makereduvn/mkeblock-extensions), ' +
                                    '.mext / .zip URL, or registry.json'}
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
                            Supports GitHub repo URL (like MakeCode), direct .mext / .zip links, or registry.json.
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
                                placeholder="Search online extensions..."
                                type="text"
                                value={searchQuery}
                                onChange={this.handleSearchChange}
                            />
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

OnlineExtensionManagerModal.propTypes = {
    locale: PropTypes.string,
    onBeforeDeleteExtension: PropTypes.func,
    onExtensionsChanged: PropTypes.func,
    onRequestClose: PropTypes.func.isRequired
};

export default createAddonSlotComponent('OnlineExtensionManagerModal', OnlineExtensionManagerModal);
