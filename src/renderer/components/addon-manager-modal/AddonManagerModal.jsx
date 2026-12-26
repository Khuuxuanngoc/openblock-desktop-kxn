import {ipcRenderer} from 'electron';
import bindAll from 'lodash.bindall';
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';

import {
    ADDON_SLOT_NAMES,
    clearAllSlotOverrides,
    createAddonSlotComponent,
    executeAddonBundleCode,
    getAddonHostRuntimeState,
    subscribeAddonHost
} from '../../addonRuntime';
import styles from './AddonManagerModal.css';

const maskInternalRepoText = text => String(text || '')
    .replace(/https?:\/\/[^\s]*khuuxuanngoc[^\s]*/gi, 'MKE Built-in Repository')
    .replace(/khuuxuanngoc\/[^\s"'`]+/gi, 'MKE Built-in Repository');

class AddonManagerModal extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleRepoInputChange',
            'handleCheckUpdates',
            'handleInstallUpdate',
            'handleImportLocal',
            'handleRollback',
            'handleClearAddons',
            'handleToggleEnabled',
            'handleToggleManifest'
        ]);
        this.state = {
            loading: false,
            repoInput: '',
            status: null,
            remoteCheck: null,
            runtimeState: getAddonHostRuntimeState(),
            message: '',
            error: '',
            showManifest: false
        };
    }

    componentDidMount () {
        this._unsubscribe = subscribeAddonHost(runtimeState => {
            this.setState({runtimeState});
        });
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
        if (this._unsubscribe) {
            this._unsubscribe();
        }
    }

    async refreshStatus () {
        this.setState({loading: true, error: ''});
        try {
            const status = await ipcRenderer.invoke('addons:get-status');
            const rawActiveUrl = (status && status.config && status.config.activeRegistryUrl) || '';
            const safeActiveUrl = /khuuxuanngoc/i.test(rawActiveUrl) ? '' : rawActiveUrl;
            this.setState({
                loading: false,
                status,
                repoInput: safeActiveUrl || this.state.repoInput,
                runtimeState: getAddonHostRuntimeState()
            });
        } catch (err) {
            this.setState({
                loading: false,
                error: err.message || 'Unable to load Addon Manager status.'
            });
        }
    }

    handleRepoInputChange (e) {
        this.setState({repoInput: e.target.value});
    }

    handleToggleManifest () {
        this.setState(prev => ({showManifest: !prev.showManifest}));
    }

    async handleCheckUpdates () {
        this.setState({loading: true, error: '', message: ''});
        try {
            const res = await ipcRenderer.invoke('addons:check-updates', this.state.repoInput);
            this.setState({
                loading: false,
                remoteCheck: res,
                error: res && !res.ok && !res.notInitialized ?
                    maskInternalRepoText(res.error || 'Update check failed.') :
                    ''
            });
        } catch (err) {
            this.setState({
                loading: false,
                error: err.message || 'Unable to check addon updates.'
            });
        }
    }

    async handleInstallUpdate () {
        this.setState({loading: true, error: '', message: ''});
        try {
            const res = await ipcRenderer.invoke('addons:install-update', this.state.repoInput);
            if (!res || !res.ok || !res.code) {
                this.setState({
                    loading: false,
                    error: (res && res.error) || 'Failed to install addon update.'
                });
                return;
            }
            const execRes = await executeAddonBundleCode(res.code, res.manifest);
            await this.refreshStatus();
            this.setState({
                message: execRes.ok ?
                    `Activated OTA addon v${res.manifest.version} live!` :
                    `Saved addon v${res.manifest.version}, runtime warning: ${execRes.error}`
            });
        } catch (err) {
            this.setState({
                loading: false,
                error: err.message || 'Failed to apply addon update.'
            });
        }
    }

    async handleImportLocal () {
        this.setState({loading: true, error: '', message: ''});
        try {
            const res = await ipcRenderer.invoke('addons:import-local');
            if (res && res.canceled) {
                this.setState({loading: false});
                return;
            }
            if (!res || !res.ok || !res.code) {
                this.setState({
                    loading: false,
                    error: (res && res.error) || 'Failed to import local addon bundle.'
                });
                return;
            }
            const execRes = await executeAddonBundleCode(res.code, res.manifest);
            await this.refreshStatus();
            this.setState({
                message: execRes.ok ?
                    `Loaded local addon bundle (${res.manifest.version}) live!` :
                    `Loaded with error: ${execRes.error}`
            });
        } catch (err) {
            this.setState({
                loading: false,
                error: err.message || 'Local addon import failed.'
            });
        }
    }

    async handleRollback () {
        this.setState({loading: true, error: '', message: ''});
        try {
            const res = await ipcRenderer.invoke('addons:rollback', 'Manual rollback from Addon Manager');
            const payload = await ipcRenderer.invoke('addons:get-boot-payload');
            if (payload && payload.active && payload.code) {
                await executeAddonBundleCode(payload.code, payload.manifest);
            } else {
                clearAllSlotOverrides();
            }
            await this.refreshStatus();
            this.setState({
                message: res && res.restoredPrevious ?
                    'Rolled back to previous working OTA addon version.' :
                    'Reverted to built-in app features.'
            });
        } catch (err) {
            this.setState({
                loading: false,
                error: err.message || 'Rollback failed.'
            });
        }
    }

    async handleClearAddons () {
        this.setState({loading: true, error: '', message: ''});
        try {
            await ipcRenderer.invoke('addons:clear');
            clearAllSlotOverrides();
            await this.refreshStatus();
            this.setState({message: 'Cleared all OTA addons. Running 100% built-in UI.'});
        } catch (err) {
            this.setState({
                loading: false,
                error: err.message || 'Clear failed.'
            });
        }
    }

    async handleToggleEnabled () {
        const current = this.state.status && this.state.status.config ?
            this.state.status.config.enabled :
            true;
        const nextEnabled = !current;
        await ipcRenderer.invoke('addons:set-enabled', nextEnabled);
        if (nextEnabled) {
            const payload = await ipcRenderer.invoke('addons:get-boot-payload');
            if (payload && payload.active && payload.code) {
                await executeAddonBundleCode(payload.code, payload.manifest);
            }
        } else {
            clearAllSlotOverrides();
        }
        await this.refreshStatus();
        this.setState({
            message: nextEnabled ? 'OTA Addon Loader enabled.' : 'OTA Addon Loader disabled (using built-in UI).'
        });
    }

    render () {
        if (!this.props.visible) {
            return null;
        }

        const {
            error,
            loading,
            message,
            remoteCheck,
            repoInput,
            runtimeState,
            showManifest,
            status
        } = this.state;

        const config = (status && status.config) || {};
        const active = status && status.active;
        const previous = status && status.previous;
        const sampleManifest = (remoteCheck && remoteCheck.sampleManifest) || (status && status.sampleManifest) || '';

        return (
            <div className={styles.modalOverlay}>
                <div className={styles.modalContainer}>
                    <div className={styles.header}>
                        <div className={styles.headerLeft}>
                            <h2 className={styles.headerTitle}>
                                MKEBlock Addon Loader (Hot UI Updates)
                            </h2>
                            <span className={styles.badge}>
                                Ctrl+Shift+Alt+A
                            </span>
                            {this.props.onOpenCoreManager ? (
                                <button
                                    className={styles.secondaryBtn}
                                    type="button"
                                    onClick={this.props.onOpenCoreManager}
                                >
                                    Arduino Core Manager
                                </button>
                            ) : null}
                        </div>
                        <button
                            aria-label="Close addon manager"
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

                        {config.lastRollbackReason ? (
                            <div className={classNames(styles.banner, styles.bannerWarn)}>
                                Rollback Notice: {config.lastRollbackReason}
                            </div>
                        ) : null}

                        {runtimeState.lastError ? (
                            <div className={classNames(styles.banner, styles.bannerErr)}>
                                Runtime Fallback Notice: {runtimeState.lastError}
                            </div>
                        ) : null}

                        <div className={styles.card}>
                            <div className={styles.cardTitle}>
                                <span>Active Status</span>
                                <button
                                    className={styles.secondaryBtn}
                                    type="button"
                                    onClick={this.handleToggleEnabled}
                                >
                                    {config.enabled === false ? 'Enable Loader' : 'Disable Loader'}
                                </button>
                            </div>
                            <div className={styles.metaGrid}>
                                <div className={styles.metaItem}>
                                    <div className={styles.metaLabel}>App Core Version</div>
                                    <div className={styles.metaValue}>
                                        {(status && status.appVersion) || '2.6.3'}
                                    </div>
                                </div>
                                <div className={styles.metaItem}>
                                    <div className={styles.metaLabel}>Loaded UI Addon</div>
                                    <div className={styles.metaValue}>
                                        {active ? `${active.name} (v${active.version})` : 'Built-in Default UI'}
                                    </div>
                                </div>
                                <div className={styles.metaItem}>
                                    <div className={styles.metaLabel}>SHA-256</div>
                                    <div className={styles.metaValue}>
                                        {active && active.sha256 ? `${active.sha256.slice(0, 16)}...` : 'N/A'}
                                    </div>
                                </div>
                                <div className={styles.metaItem}>
                                    <div className={styles.metaLabel}>Rollback Backup</div>
                                    <div className={styles.metaValue}>
                                        {previous ? `v${previous.version}` : 'Built-in Fallback'}
                                    </div>
                                </div>
                            </div>

                            <div className={styles.metaLabel}>UI Override Slots</div>
                            <div className={styles.slotsGrid}>
                                {ADDON_SLOT_NAMES.map(slot => {
                                    const overridden = runtimeState.registeredSlots.includes(slot);
                                    return (
                                        <span
                                            className={classNames(
                                                styles.slotChip,
                                                overridden ? styles.slotChipActive : null
                                            )}
                                            key={slot}
                                        >
                                            {slot}: {overridden ? 'OTA Active' : 'Built-in'}
                                        </span>
                                    );
                                })}
                                <span
                                    className={classNames(
                                        styles.slotChip,
                                        runtimeState.blockStats &&
                                        (runtimeState.blockStats.patchedCount > 0 ||
                                        runtimeState.blockStats.packCount > 0) ?
                                            styles.slotChipActive :
                                            null
                                    )}
                                >
                                    Blocks: {runtimeState.blockStats ? runtimeState.blockStats.patchedCount : 0} patched
                                    {' / '}
                                    {runtimeState.blockStats ? runtimeState.blockStats.packCount : 0} packs
                                </span>
                                <span
                                    className={classNames(
                                        styles.slotChip,
                                        runtimeState.layoutStats &&
                                        (runtimeState.layoutStats.styleCount > 0 ||
                                        runtimeState.layoutStats.extraButtonCount > 0 ||
                                        runtimeState.layoutStats.hasMenuBarConfig ||
                                        runtimeState.layoutStats.hasLayoutConfig) ?
                                            styles.slotChipActive :
                                            null
                                    )}
                                >
                                    Layout: {runtimeState.layoutStats ? runtimeState.layoutStats.styleCount : 0} styles
                                    {' / '}
                                    {runtimeState.layoutStats ? runtimeState.layoutStats.extraButtonCount : 0} btns
                                </span>
                            </div>
                        </div>

                        <div className={styles.card}>
                            <div className={styles.cardTitle}>
                                <span>Remote Addon Repository (GitHub / Local Test)</span>
                            </div>
                            <div className={styles.row}>
                                <input
                                    className={styles.input}
                                    placeholder="Leave blank for MKE built-in addon repo, or enter custom repo / URL"
                                    type="text"
                                    value={repoInput}
                                    onChange={this.handleRepoInputChange}
                                />
                                <button
                                    className={styles.blueBtn}
                                    disabled={loading}
                                    type="button"
                                    onClick={this.handleCheckUpdates}
                                >
                                    {loading ? 'Working...' : 'Check Updates'}
                                </button>
                                <button
                                    className={styles.primaryBtn}
                                    disabled={loading}
                                    type="button"
                                    onClick={this.handleInstallUpdate}
                                >
                                    Install / Update Live
                                </button>
                            </div>

                            <div className={styles.row}>
                                <button
                                    className={styles.secondaryBtn}
                                    disabled={loading}
                                    type="button"
                                    onClick={this.handleImportLocal}
                                >
                                    Test Local (.json / .js)
                                </button>
                                <button
                                    className={styles.secondaryBtn}
                                    disabled={loading}
                                    type="button"
                                    onClick={this.handleRollback}
                                >
                                    Rollback Previous
                                </button>
                                <button
                                    className={styles.dangerBtn}
                                    disabled={loading}
                                    type="button"
                                    onClick={this.handleClearAddons}
                                >
                                    Reset Built-in Only
                                </button>
                                <button
                                    className={styles.secondaryBtn}
                                    type="button"
                                    onClick={this.handleToggleManifest}
                                >
                                    {showManifest ? 'Hide Manifest Spec' : 'Show Manifest Spec'}
                                </button>
                            </div>

                            {remoteCheck && remoteCheck.notInitialized ? (
                                <div className={classNames(styles.banner, styles.bannerWarn)}>
                                    Repo{' '}
                                    <code>
                                        {maskInternalRepoText(repoInput) || 'MKE Built-in Repository'}
                                    </code>{' '}
                                    chưa có file <code>addon-manifest.json</code>.
                                    Dùng script <code>node scripts/build-addon-bundle.js</code> để đóng gói và
                                    tạo file manifest mẫu đưa lên GitHub.
                                </div>
                            ) : null}

                            {remoteCheck && remoteCheck.ok && remoteCheck.manifest ? (
                                <div className={classNames(styles.banner, styles.bannerOk)}>
                                    Found <strong>{remoteCheck.manifest.name}</strong> v
                                    {remoteCheck.manifest.version}{' '}
                                    {remoteCheck.updateAvailable ? '(Update available!)' : '(Up to date)'}
                                    {remoteCheck.manifest.notes ? ` — ${remoteCheck.manifest.notes}` : ''}
                                </div>
                            ) : null}

                            {showManifest && sampleManifest ? (
                                <pre className={styles.preBox}>{sampleManifest}</pre>
                            ) : null}
                        </div>
                    </div>
                </div>
            </div>
        );
    }
}

AddonManagerModal.propTypes = {
    onClose: PropTypes.func.isRequired,
    onOpenCoreManager: PropTypes.func,
    visible: PropTypes.bool
};

export default createAddonSlotComponent('AddonManagerModal', AddonManagerModal);
