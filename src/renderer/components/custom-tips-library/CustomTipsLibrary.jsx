import {ipcRenderer} from 'electron';
import bindAll from 'lodash.bindall';
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';
import VM from 'openblock-vm';
import {connect} from 'react-redux';
import {FormattedMessage, injectIntl, intlShape} from 'react-intl';

import analytics from 'openblock-gui/src/lib/analytics';
import decksLibraryContent from 'openblock-gui/src/lib/libraries/decks/index.jsx';
import {notScratchDesktop} from 'openblock-gui/src/lib/isScratchDesktop';
import {activateDeck} from 'openblock-gui/src/reducers/cards';
import {closeTipsLibrary} from 'openblock-gui/src/reducers/modals';
import {setProjectTitle} from 'openblock-gui/src/reducers/project-title';

import {createAddonSlotComponent} from '../../addonRuntime';
import DeveloperBadge from '../custom-library-item/DeveloperBadge.jsx';
import {
    loadSampleProjectIntoVm,
    pickLocalizedField,
    registerCustomTutorials,
    registerOnlineTutorials,
    subscribeSampleProjectStatus
} from '../../onlineTutorialsRuntime';
import TutorialBuilderModal from './TutorialBuilderModal.jsx';
import styles from './CustomTipsLibrary.css';

const FILTER_ALL = 'all';
const FILTER_CUSTOM = 'custom';
const FILTER_ONLINE = 'online';
const FILTER_SCRATCH = 'scratch';

class CustomTipsLibrary extends React.PureComponent {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleRefresh',
            'handleRepoSubmit',
            'handleFilterChange',
            'handleSearchChange',
            'handleRepoInputChange',
            'handleToggleRepoInput',
            'handleRemoveRepo',
            'handleImportArchive',
            'handleOpenBuilder',
            'handleEditCustomCardClick',
            'handleCloseBuilder',
            'handleBuilderSaved',
            'handleOpenDeck',
            'handleLoadSample',
            'handleFilterClick',
            'handleCardClick',
            'handleOpenCardClick',
            'handleLoadSampleClick'
        ]);
        this.state = {
            loading: false,
            onlineTutorials: [],
            customTutorials: [],
            builderOpen: false,
            editingTutorialId: '',
            officialCount: 0,
            userRegistries: [],
            repoStatuses: [],
            repoInput: '',
            showRepoInput: false,
            offlineFallback: false,
            error: '',
            filter: FILTER_ALL,
            searchQuery: '',
            sampleStatus: {
                loadingTutorialId: null,
                lastLoadedTutorialId: null,
                error: ''
            }
        };
    }

    componentDidMount () {
        this._unsubscribeSample = subscribeSampleProjectStatus(sampleStatus => {
            this.setState({sampleStatus});
        });
        this.loadCustomTutorials();
        if (this.props.visible) {
            this.loadTutorials(null);
        }
    }

    componentDidUpdate (prevProps) {
        if (!prevProps.visible && this.props.visible) {
            this.loadCustomTutorials();
            this.loadTutorials(null);
        }
    }

    componentWillUnmount () {
        if (this._unsubscribeSample) {
            this._unsubscribeSample();
        }
    }

    async loadCustomTutorials () {
        try {
            const res = await ipcRenderer.invoke('custom-tutorials:list');
            const customList = Array.isArray(res && res.tutorials) ? res.tutorials : [];
            registerCustomTutorials(customList);
            this.setState({customTutorials: customList});
        } catch (err) {
            // Keep existing custom tutorials if listing fails.
        }
    }

    async loadTutorials (registryUrl) {
        this.setState({loading: true, error: ''});
        try {
            const res = await ipcRenderer.invoke('online-tutorials:fetch-registry', registryUrl);
            const tutorials = Array.isArray(res && res.tutorials) ? res.tutorials : [];
            registerOnlineTutorials(tutorials);
            const addedOk = Boolean(registryUrl && res && res.ok);
            this.setState({
                loading: false,
                onlineTutorials: tutorials,
                officialCount: Number(res && res.officialCount) || 0,
                userRegistries: Array.isArray(res && res.userRegistries) ? res.userRegistries : [],
                repoStatuses: Array.isArray(res && res.repoStatuses) ? res.repoStatuses : [],
                repoInput: addedOk ? '' : this.state.repoInput,
                offlineFallback: Boolean(res && res.offlineFallback),
                error: (res && !res.ok && res.error) ? res.error : ''
            });
        } catch (err) {
            this.setState({
                loading: false,
                error: err.message || 'Unable to load tutorials.'
            });
        }
    }

    handleRefresh () {
        this.loadTutorials(null);
    }

    handleRepoSubmit (e) {
        e.preventDefault();
        const url = String(this.state.repoInput || '').trim();
        if (!url) {
            return;
        }
        this.loadTutorials(url);
    }

    async handleRemoveRepo (e) {
        const targetUrl = e && e.currentTarget ? e.currentTarget.getAttribute('data-url') : '';
        if (!targetUrl) {
            return;
        }
        this.setState({loading: true, error: ''});
        try {
            const res = await ipcRenderer.invoke('online-tutorials:remove-registry', targetUrl);
            const tutorials = Array.isArray(res && res.tutorials) ? res.tutorials : [];
            registerOnlineTutorials(tutorials);
            this.setState({
                loading: false,
                onlineTutorials: tutorials,
                officialCount: Number(res && res.officialCount) || 0,
                userRegistries: Array.isArray(res && res.userRegistries) ? res.userRegistries : [],
                repoStatuses: Array.isArray(res && res.repoStatuses) ? res.repoStatuses : [],
                offlineFallback: Boolean(res && res.offlineFallback)
            });
        } catch (err) {
            this.setState({
                loading: false,
                error: err.message || 'Failed to remove repository.'
            });
        }
    }

    handleFilterChange (filter) {
        this.setState({filter});
    }

    handleFilterClick (e) {
        const filter = e && e.currentTarget ? e.currentTarget.getAttribute('data-filter') : FILTER_ALL;
        this.handleFilterChange(filter || FILTER_ALL);
    }

    findRenderedItemById (id) {
        if (!id) {
            return null;
        }
        return this.getCombinedItems().find(entry => entry.id === id) || null;
    }

    handleCardClick (e) {
        const id = e && e.currentTarget ? e.currentTarget.getAttribute('data-id') : '';
        const item = this.findRenderedItemById(id);
        if (item) {
            this.handleOpenDeck(item);
        }
    }

    handleOpenCardClick (e) {
        if (e && typeof e.stopPropagation === 'function') {
            e.stopPropagation();
        }
        const id = e && e.currentTarget ? e.currentTarget.getAttribute('data-id') : '';
        const item = this.findRenderedItemById(id);
        if (item) {
            this.handleOpenDeck(item);
        }
    }

    handleLoadSampleClick (e) {
        const id = e && e.currentTarget ? e.currentTarget.getAttribute('data-id') : '';
        const item = this.findRenderedItemById(id);
        if (item) {
            this.handleLoadSample(e, item);
        }
    }

    handleSearchChange (e) {
        this.setState({searchQuery: e.target.value});
    }

    handleRepoInputChange (e) {
        this.setState({repoInput: e.target.value});
    }

    handleToggleRepoInput () {
        this.setState(prev => ({showRepoInput: !prev.showRepoInput}));
    }

    async handleImportArchive () {
        this.setState({loading: true, error: ''});
        try {
            const res = await ipcRenderer.invoke('custom-tutorials:import-archive');
            if (!res || res.canceled) {
                this.setState({loading: false});
                return;
            }
            if (res.ok) {
                await this.loadCustomTutorials();
                this.setState({
                    loading: false,
                    filter: FILTER_CUSTOM,
                    error: ''
                });
            } else {
                this.setState({
                    loading: false,
                    error: res.error || 'Failed to import .mket / .zip archive.'
                });
            }
        } catch (err) {
            this.setState({
                loading: false,
                error: err.message || 'Unable to import tutorial package.'
            });
        }
    }

    handleOpenBuilder () {
        this.setState({
            builderOpen: true,
            editingTutorialId: ''
        });
    }

    handleEditCustomCardClick (e) {
        if (e && typeof e.stopPropagation === 'function') {
            e.stopPropagation();
        }
        const id = e && e.currentTarget ? e.currentTarget.getAttribute('data-id') : '';
        if (id) {
            this.setState({
                builderOpen: true,
                editingTutorialId: id
            });
        }
    }

    handleCloseBuilder () {
        this.setState({
            builderOpen: false,
            editingTutorialId: ''
        });
    }

    async handleBuilderSaved () {
        await this.loadCustomTutorials();
    }

    handleOpenDeck (item) {
        analytics.event({
            category: 'library',
            action: 'Select How-to',
            label: item.id
        });
        this.props.onActivateDeck(item.id);
        if (this.props.onRequestClose) {
            this.props.onRequestClose();
        }
    }

    async handleLoadSample (e, item) {
        if (e && typeof e.stopPropagation === 'function') {
            e.stopPropagation();
        }
        const projectUrl = item.sampleProjectUrl ||
            (Array.isArray(item.steps) && item.steps.find(s => s.sampleProjectUrl) ?
                item.steps.find(s => s.sampleProjectUrl).sampleProjectUrl :
                '');
        if (!projectUrl) {
            return;
        }
        const title = pickLocalizedField(item.name, this.props.locale) || item.id;
        const res = await loadSampleProjectIntoVm({
            vm: this.props.vm,
            projectUrl,
            tutorialId: item.id,
            tutorialName: title,
            onSetProjectTitle: this.props.onSetProjectTitle
        });
        if (res && res.ok) {
            this.props.onActivateDeck(item.id);
            if (this.props.onRequestClose) {
                this.props.onRequestClose();
            }
        }
    }

    buildScratchItems () {
        return Object.keys(decksLibraryContent)
            .filter(id => {
                if (notScratchDesktop()) {
                    return true;
                }
                const deck = decksLibraryContent[id];
                if (Object.prototype.hasOwnProperty.call(deck, 'requiredProjectId')) {
                    return false;
                }
                if (deck.steps.filter(s => s.title).length === 0) {
                    return false;
                }
                return !deck.hidden;
            })
            .map(id => {
                const deck = decksLibraryContent[id];
                const titleNode = deck.name;
                let textLabel = id;
                if (typeof titleNode === 'string') {
                    textLabel = titleNode;
                } else if (titleNode && titleNode.props && titleNode.props.defaultMessage) {
                    textLabel = this.props.intl.formatMessage(titleNode.props);
                }
                return {
                    id,
                    name: titleNode,
                    searchLabel: textLabel,
                    description: '',
                    img: deck.img,
                    tags: Array.isArray(deck.tags) ? deck.tags : [],
                    steps: Array.isArray(deck.steps) ? deck.steps : [],
                    source: FILTER_SCRATCH,
                    sampleProjectUrl: ''
                };
            });
    }

    getCombinedItems () {
        const locale = this.props.locale;
        const customItems = this.state.customTutorials.map(t => Object.assign({}, t, {
            searchLabel: `${pickLocalizedField(t.name, locale)} ${pickLocalizedField(t.description, locale)}`,
            source: FILTER_CUSTOM,
            isCustom: true
        }));
        const onlineItems = this.state.onlineTutorials.map(t => Object.assign({}, t, {
            searchLabel: `${pickLocalizedField(t.name, locale)} ${pickLocalizedField(t.description, locale)}`,
            source: FILTER_ONLINE
        }));
        const scratchItems = this.buildScratchItems();

        let items;
        if (this.state.filter === FILTER_CUSTOM) {
            items = customItems;
        } else if (this.state.filter === FILTER_ONLINE) {
            items = onlineItems;
        } else if (this.state.filter === FILTER_SCRATCH) {
            items = scratchItems;
        } else {
            items = customItems.concat(onlineItems, scratchItems);
        }

        const q = String(this.state.searchQuery || '')
            .trim()
            .toLowerCase();
        if (!q) {
            return items;
        }
        return items.filter(item => {
            const label = String(item.searchLabel || '').toLowerCase();
            const tags = Array.isArray(item.tags) ? item.tags.join(' ').toLowerCase() : '';
            const device = String(item.deviceId || '').toLowerCase();
            return label.includes(q) || tags.includes(q) || device.includes(q);
        });
    }

    render () {
        if (!this.props.visible) {
            return null;
        }

        const locale = this.props.locale;
        const items = this.getCombinedItems();
        const scratchCount = this.buildScratchItems().length;
        const allCount = this.state.customTutorials.length +
            this.state.onlineTutorials.length +
            scratchCount;
        const {
            loading,
            showRepoInput,
            officialCount,
            userRegistries,
            repoStatuses,
            offlineFallback,
            error,
            sampleStatus,
            builderOpen,
            editingTutorialId,
            customTutorials
        } = this.state;

        return (
            <div className={styles.modalOverlay}>
                <div className={styles.modalContainer}>
                    <div className={styles.header}>
                        <div className={styles.headerLeft}>
                            <h2 className={styles.headerTitle}>
                                <FormattedMessage
                                    defaultMessage="Tutorials & Sample Projects"
                                    description="Heading for Tutorials library modal"
                                    id="gui.tipsLibrary.tutorials"
                                />
                            </h2>
                        </div>
                        <div className={styles.headerActions}>
                            <button
                                className={styles.headerButton}
                                disabled={loading}
                                type="button"
                                onClick={this.handleImportArchive}
                            >
                                Import (.mket / .zip)
                            </button>
                            <button
                                className={styles.headerButton}
                                type="button"
                                onClick={this.handleToggleRepoInput}
                            >
                                {userRegistries.length > 0 ?
                                    `Repo URLs (${userRegistries.length})` :
                                    'Repo URLs'}
                            </button>
                            <button
                                className={styles.headerButton}
                                disabled={loading}
                                type="button"
                                onClick={this.handleRefresh}
                            >
                                {loading ? 'Refreshing...' : 'Refresh'}
                            </button>
                            <button
                                className={styles.createButton}
                                type="button"
                                onClick={this.handleOpenBuilder}
                            >
                                + Create Tutorial
                            </button>
                            <button
                                aria-label="Close"
                                className={styles.closeButton}
                                type="button"
                                onClick={this.props.onRequestClose}
                            >
                                x
                            </button>
                        </div>
                    </div>

                    <div className={styles.toolbar}>
                        <div className={styles.toolbarRow}>
                            <input
                                className={styles.searchInput}
                                placeholder="Search tutorial, board, tag..."
                                type="text"
                                value={this.state.searchQuery}
                                onChange={this.handleSearchChange}
                            />
                            <div className={styles.filterGroup}>
                                <button
                                    className={classNames(
                                        styles.filterPill,
                                        this.state.filter === FILTER_ALL ? styles.filterPillActive : null
                                    )}
                                    data-filter={FILTER_ALL}
                                    type="button"
                                    onClick={this.handleFilterClick}
                                >
                                    All ({allCount})
                                </button>
                                <button
                                    className={classNames(
                                        styles.filterPill,
                                        this.state.filter === FILTER_CUSTOM ? styles.filterPillActive : null
                                    )}
                                    data-filter={FILTER_CUSTOM}
                                    type="button"
                                    onClick={this.handleFilterClick}
                                >
                                    My Tutorials ({customTutorials.length})
                                </button>
                                <button
                                    className={classNames(
                                        styles.filterPill,
                                        this.state.filter === FILTER_ONLINE ? styles.filterPillActive : null
                                    )}
                                    data-filter={FILTER_ONLINE}
                                    type="button"
                                    onClick={this.handleFilterClick}
                                >
                                    Online ({this.state.onlineTutorials.length})
                                </button>
                                <button
                                    className={classNames(
                                        styles.filterPill,
                                        this.state.filter === FILTER_SCRATCH ? styles.filterPillActive : null
                                    )}
                                    data-filter={FILTER_SCRATCH}
                                    type="button"
                                    onClick={this.handleFilterClick}
                                >
                                    Scratch Built-in
                                </button>
                            </div>
                        </div>

                        {showRepoInput ? (
                            <div className={styles.repoManagerBox}>
                                <div className={styles.repoBuiltInRow}>
                                    <span>Built-in: MKE Official Tutorials (running in background)</span>
                                    <span className={styles.alwaysOnBadge}>
                                        Always On ({officialCount})
                                    </span>
                                </div>
                                <form
                                    className={styles.repoInputRow}
                                    onSubmit={this.handleRepoSubmit}
                                >
                                    <input
                                        className={styles.repoInput}
                                        placeholder="Add custom repo: owner/repo, GitHub URL, or .mket/.zip URL"
                                        type="text"
                                        value={this.state.repoInput}
                                        onChange={this.handleRepoInputChange}
                                    />
                                    <button
                                        className={styles.smallButton}
                                        disabled={loading}
                                        type="submit"
                                    >
                                        + Add Repo
                                    </button>
                                </form>
                                {userRegistries.length > 0 ? (
                                    <div className={styles.repoList}>
                                        {userRegistries.map(repo => {
                                            const status = repoStatuses.find(s => s.url === repo.url);
                                            let subText = 'Ready';
                                            if (status) {
                                                if (status.ok) {
                                                    subText = status.offlineFallback ?
                                                        `${status.count} tutorial(s) • Offline cache` :
                                                        `${status.count} tutorial(s)`;
                                                } else {
                                                    subText = status.error || 'Unable to load';
                                                }
                                            }
                                            return (
                                                <div
                                                    className={styles.repoListItem}
                                                    key={repo.url}
                                                >
                                                    <div className={styles.repoItemMeta}>
                                                        <div
                                                            className={styles.repoItemUrl}
                                                            title={repo.url}
                                                        >
                                                            {repo.url}
                                                        </div>
                                                        <div className={styles.repoItemSub}>
                                                            {repo.name && repo.name !== repo.url ?
                                                                `${repo.name} • ${subText}` :
                                                                subText}
                                                        </div>
                                                    </div>
                                                    <button
                                                        className={styles.repoRemoveBtn}
                                                        data-url={repo.url}
                                                        type="button"
                                                        onClick={this.handleRemoveRepo}
                                                    >
                                                        Remove
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <div className={styles.repoEmptyHint}>
                                        No custom repositories added yet. Add as many GitHub or .mket repo URLs
                                        above as you need.
                                    </div>
                                )}
                            </div>
                        ) : null}
                    </div>

                    {offlineFallback ? (
                        <div className={classNames(styles.noticeBanner, styles.noticeInfo)}>
                            Offline mode: displaying cached tutorials &amp; offline `.mkeb` samples.
                        </div>
                    ) : null}

                    {error ? (
                        <div className={classNames(styles.noticeBanner, styles.noticeError)}>
                            {error}
                        </div>
                    ) : null}

                    {sampleStatus.error ? (
                        <div className={classNames(styles.noticeBanner, styles.noticeError)}>
                            Sample project error: {sampleStatus.error}
                        </div>
                    ) : null}

                    <div className={styles.body}>
                        {items.length === 0 ? (
                            <div className={styles.emptyState}>
                                No matching tutorials found.
                            </div>
                        ) : (
                            <div className={styles.grid}>
                                {items.map(item => {
                                    const isCustom = item.source === FILTER_CUSTOM || Boolean(item.isCustom);
                                    const isOnline = item.source === FILTER_ONLINE;
                                    const isLocalized = isCustom || isOnline;
                                    const titleText = isLocalized ?
                                        pickLocalizedField(item.name, locale) :
                                        item.name;
                                    const descText = isLocalized ?
                                        pickLocalizedField(item.description, locale) :
                                        '';
                                    const coverImg = isLocalized ?
                                        pickLocalizedField(item.img, locale) :
                                        item.img;
                                    const hasSample = Boolean(
                                        item.sampleProjectUrl ||
                                        (Array.isArray(item.steps) && item.steps.some(s => s.sampleProjectUrl))
                                    );
                                    const isSampleLoading = sampleStatus.loadingTutorialId === item.id;
                                    let sourceLabel = 'Scratch';
                                    if (isCustom) {
                                        sourceLabel = 'My Tutorial';
                                    } else if (isOnline) {
                                        sourceLabel = 'MakerEDU';
                                    }

                                    return (
                                        <div
                                            className={styles.card}
                                            data-id={item.id}
                                            key={`${item.source}-${item.id}`}
                                            onClick={this.handleCardClick}
                                        >
                                            <div className={styles.cardImageWrap}>
                                                {coverImg ? (
                                                    <img
                                                        alt={typeof titleText === 'string' ? titleText : item.id}
                                                        className={styles.cardImage}
                                                        src={coverImg}
                                                    />
                                                ) : (
                                                    <span className={styles.cardPlaceholder}>MKE</span>
                                                )}
                                                <span className={styles.sourceTag}>
                                                    {sourceLabel}
                                                </span>
                                                <span className={styles.stepsTag}>
                                                    {item.steps.length} steps
                                                </span>
                                            </div>
                                            <div className={styles.cardBody}>
                                                <div className={styles.cardTitle}>
                                                    {titleText}
                                                </div>
                                                {descText ? (
                                                    <div className={styles.cardDescription}>
                                                        {descText}
                                                    </div>
                                                ) : null}
                                                <div className={styles.cardMetaRow}>
                                                    <DeveloperBadge
                                                        item={item}
                                                        kind="tutorial"
                                                        locale={locale}
                                                        placement="top"
                                                        prefixLabel="Author:"
                                                    />
                                                    {item.deviceId ? (
                                                        <span className={styles.metaBadge}>
                                                            {item.deviceId}
                                                        </span>
                                                    ) : null}
                                                    {Array.isArray(item.requiredExtensions) &&
                                                    item.requiredExtensions.length > 0 ?
                                                        item.requiredExtensions.map(extId => {
                                                            const em = this.props.vm &&
                                                                this.props.vm.extensionManager;
                                                            const loaded = Boolean(em && (
                                                                (typeof em.isDeviceExtensionLoaded === 'function' &&
                                                                    em.isDeviceExtensionLoaded(extId)) ||
                                                                (typeof em.isExtensionLoaded === 'function' &&
                                                                    em.isExtensionLoaded(extId))
                                                            ));
                                                            return (
                                                                <span
                                                                    className={classNames(
                                                                        styles.extReqBadge,
                                                                        loaded ? styles.extReqBadgeOk : null
                                                                    )}
                                                                    key={extId}
                                                                    title={loaded ?
                                                                        `Extension "${extId}" is loaded` :
                                                                        `Requires extension "${extId}"`}
                                                                >
                                                                    {`${loaded ? '✓ ' : 'Ext: '}${extId}`}
                                                                </span>
                                                            );
                                                        }) :
                                                        null}
                                                </div>
                                                <div className={styles.cardFooter}>
                                                    <button
                                                        className={styles.openGuideBtn}
                                                        data-id={item.id}
                                                        type="button"
                                                        onClick={this.handleOpenCardClick}
                                                    >
                                                        Open Card
                                                    </button>
                                                    {hasSample ? (
                                                        <button
                                                            className={styles.loadSampleBtn}
                                                            data-id={item.id}
                                                            disabled={isSampleLoading}
                                                            type="button"
                                                            onClick={this.handleLoadSampleClick}
                                                        >
                                                            {isSampleLoading ? 'Loading...' : 'Load .mkeb'}
                                                        </button>
                                                    ) : null}
                                                    {isCustom ? (
                                                        <button
                                                            className={styles.editCardBtn}
                                                            data-id={item.id}
                                                            type="button"
                                                            onClick={this.handleEditCustomCardClick}
                                                        >
                                                            Edit
                                                        </button>
                                                    ) : null}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
                <TutorialBuilderModal
                    customTutorials={customTutorials}
                    defaultDeviceId={this.props.deviceId}
                    deviceLabel={this.props.deviceName}
                    editingTutorialId={editingTutorialId}
                    locale={locale}
                    onlineTutorials={this.state.onlineTutorials}
                    projectTitle={this.props.projectTitle}
                    visible={builderOpen}
                    vm={this.props.vm}
                    onClose={this.handleCloseBuilder}
                    onSaved={this.handleBuilderSaved}
                />
            </div>
        );
    }
}

CustomTipsLibrary.propTypes = {
    deviceId: PropTypes.string,
    deviceName: PropTypes.string,
    intl: intlShape.isRequired,
    locale: PropTypes.string.isRequired,
    onActivateDeck: PropTypes.func.isRequired,
    onRequestClose: PropTypes.func,
    onSetProjectTitle: PropTypes.func.isRequired,
    projectTitle: PropTypes.string,
    visible: PropTypes.bool,
    vm: PropTypes.instanceOf(VM)
};

const mapStateToProps = state => ({
    visible: state.scratchGui.modals.tipsLibrary,
    locale: state.locales.locale,
    vm: state.scratchGui.vm,
    projectTitle: state.scratchGui.projectTitle,
    deviceId: state.scratchGui.device && state.scratchGui.device.deviceId,
    deviceName: state.scratchGui.device && state.scratchGui.device.deviceName
});

const mapDispatchToProps = dispatch => ({
    onActivateDeck: id => dispatch(activateDeck(id)),
    onRequestClose: () => dispatch(closeTipsLibrary()),
    onSetProjectTitle: title => dispatch(setProjectTitle(title))
});

export default createAddonSlotComponent('TipsLibrary', injectIntl(connect(
    mapStateToProps,
    mapDispatchToProps
)(CustomTipsLibrary)));
