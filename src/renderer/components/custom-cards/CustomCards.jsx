import bindAll from 'lodash.bindall';
import classNames from 'classnames';
import Draggable from 'react-draggable';
import PropTypes from 'prop-types';
import React from 'react';
import VM from 'openblock-vm';
import {connect} from 'react-redux';
import {FormattedMessage} from 'react-intl';

import {
    activateDeck,
    closeCards,
    dragCard,
    endDrag,
    nextStep,
    prevStep,
    shrinkExpandCards,
    startDrag
} from 'openblock-gui/src/reducers/cards';
import {openTipsLibrary} from 'openblock-gui/src/reducers/modals';
import {setProjectTitle} from 'openblock-gui/src/reducers/project-title';
import {loadImageData, translateImage} from 'openblock-gui/src/lib/libraries/decks/translate-image';

import {createAddonSlotComponent} from '../../addonRuntime';
import {
    getMergedDeckContent,
    loadSampleProjectIntoVm,
    pickLocalizedField,
    subscribeOnlineTutorials,
    subscribeSampleProjectStatus
} from '../../onlineTutorialsRuntime';
import styles from './CustomCards.css';

class CustomCards extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleCopyCode',
            'handleCopyCurrentStepCode',
            'handleLoadSample',
            'handleLoadCurrentSample'
        ]);
        this.state = {
            revision: 0,
            copiedCode: false,
            loadedNotice: '',
            sampleStatus: {
                loadingTutorialId: null,
                lastLoadedTutorialId: null,
                error: ''
            }
        };
    }

    componentDidMount () {
        if (this.props.locale !== 'en') {
            loadImageData(this.props.locale);
        }
        this._unsubscribeDecks = subscribeOnlineTutorials(() => {
            this.setState(prev => ({revision: prev.revision + 1}));
        });
        this._unsubscribeSample = subscribeSampleProjectStatus(sampleStatus => {
            this.setState({sampleStatus});
        });
    }

    componentDidUpdate (prevProps) {
        if (this.props.locale !== prevProps.locale) {
            loadImageData(this.props.locale);
        }
    }

    componentWillUnmount () {
        if (this._unsubscribeDecks) {
            this._unsubscribeDecks();
        }
        if (this._unsubscribeSample) {
            this._unsubscribeSample();
        }
    }

    handleCopyCode (codeText) {
        if (!codeText) {
            return;
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(codeText);
        }
        this.setState({copiedCode: true});
        setTimeout(() => {
            this.setState({copiedCode: false});
        }, 1600);
    }

    handleCopyCurrentStepCode (e) {
        const code = e && e.currentTarget ? e.currentTarget.getAttribute('data-code') : '';
        this.handleCopyCode(code || '');
    }

    handleLoadCurrentSample () {
        const activeDeckId = this.props.activeDeckId;
        if (activeDeckId === null) {
            return;
        }
        const mergedContent = getMergedDeckContent(this.props.content);
        const deck = mergedContent[activeDeckId];
        if (!deck || !Array.isArray(deck.steps) || deck.steps.length === 0) {
            return;
        }
        const safeIndex = Math.max(0, Math.min(this.props.step, deck.steps.length - 1));
        this.handleLoadSample(deck, deck.steps[safeIndex]);
    }

    async handleLoadSample (deck, currentStep) {
        const projectUrl = (currentStep && currentStep.sampleProjectUrl) || deck.sampleProjectUrl;
        if (!projectUrl) {
            return;
        }
        const deckTitle = pickLocalizedField(deck.name, this.props.locale) || deck.id;
        this.setState({loadedNotice: ''});
        const res = await loadSampleProjectIntoVm({
            vm: this.props.vm,
            projectUrl,
            tutorialId: deck.id || this.props.activeDeckId,
            tutorialName: deckTitle,
            onSetProjectTitle: this.props.onSetProjectTitle
        });
        if (res && res.ok) {
            this.setState({
                loadedNotice: res.fromCache ?
                    'Loaded sample project from offline cache!' :
                    'Loaded sample .mkeb project into workspace!'
            });
        }
    }

    resolveStepImage (stepData, deck) {
        if (!stepData || !stepData.image) {
            return '';
        }
        if (deck && (deck.source === 'online' || deck.source === 'custom' || deck.isCustom)) {
            return pickLocalizedField(stepData.image, this.props.locale);
        }
        return translateImage(stepData.image, this.props.locale);
    }

    render () {
        const {
            activeDeckId,
            content,
            expanded,
            locale,
            onActivateDeckFactory,
            onCloseCards,
            onDrag,
            onEndDrag,
            onNextStep,
            onPrevStep,
            onShowAll,
            onShrinkExpandCards,
            onStartDrag,
            step
        } = this.props;

        if (activeDeckId === null) {
            return null;
        }

        const mergedContent = getMergedDeckContent(content);
        const deck = mergedContent[activeDeckId];
        if (!deck || !Array.isArray(deck.steps) || deck.steps.length === 0) {
            return null;
        }

        const safeIndex = Math.max(0, Math.min(step, deck.steps.length - 1));
        const currentStep = deck.steps[safeIndex];
        const isOnlineDeck = deck.source === 'online' || deck.source === 'custom' || Boolean(deck.isCustom);
        const deckTitle = isOnlineDeck ?
            pickLocalizedField(deck.name, locale) :
            deck.name;
        const stepTitle = isOnlineDeck ?
            pickLocalizedField(currentStep.title, locale) :
            currentStep.title;
        const stepDesc = isOnlineDeck ?
            pickLocalizedField(currentStep.description, locale) :
            '';
        const deckCoverImg = isOnlineDeck ?
            pickLocalizedField(deck.img, locale) :
            deck.img;
        const stepImage = currentStep.video && !isOnlineDeck ?
            deckCoverImg :
            this.resolveStepImage(currentStep, deck);
        const stepCode = typeof currentStep.code === 'string' ? currentStep.code : '';
        const sampleProjectUrl = currentStep.sampleProjectUrl || deck.sampleProjectUrl || '';
        const isLoadingSample = this.state.sampleStatus.loadingTutorialId === (deck.id || activeDeckId);

        let {x, y} = this.props;
        if (x === 0 && y === 0) {
            x = 28;
            y = Math.max(24, window.innerHeight - 430);
        }

        return (
            <div className={styles.cardContainerOverlay}>
                <Draggable
                    bounds="parent"
                    cancel="button, pre, code, .no-drag"
                    position={{x, y}}
                    onDrag={onDrag}
                    onStart={onStartDrag}
                    onStop={onEndDrag}
                >
                    <div className={styles.cardContainer}>
                        <div className={styles.card}>
                            <div className={styles.headerBar}>
                                <div className={styles.headerLeft}>
                                    <button
                                        className={styles.allBtn}
                                        type="button"
                                        onClick={onShowAll}
                                    >
                                        <FormattedMessage
                                            defaultMessage="Tutorials"
                                            description="Open tutorials modal button"
                                            id="gui.cards.all-tutorials"
                                        />
                                    </button>
                                    <span className={styles.stepCounter}>
                                        {safeIndex + 1} / {deck.steps.length}
                                    </span>
                                </div>
                                <div className={styles.headerActions}>
                                    {sampleProjectUrl ? (
                                        <button
                                            className={styles.sampleActionBtn}
                                            disabled={isLoadingSample}
                                            type="button"
                                            onClick={this.handleLoadCurrentSample}
                                        >
                                            {isLoadingSample ? 'Loading...' : 'Load Sample (.mkeb)'}
                                        </button>
                                    ) : null}
                                    <button
                                        aria-label="Toggle collapse"
                                        className={styles.iconBtn}
                                        type="button"
                                        onClick={onShrinkExpandCards}
                                    >
                                        {expanded ? '-' : '+'}
                                    </button>
                                    <button
                                        aria-label="Close tutorial card"
                                        className={styles.iconBtn}
                                        type="button"
                                        onClick={onCloseCards}
                                    >
                                        x
                                    </button>
                                </div>
                            </div>

                            <div className={expanded ? styles.stepBody : styles.hidden}>
                                <div className={styles.deckSubHeader}>
                                    <span>{deckTitle}</span>
                                    {deck.deviceId ? <span>Board: {deck.deviceId}</span> : null}
                                </div>

                                {Array.isArray(deck.requiredExtensions) && deck.requiredExtensions.length > 0 ? (() => {
                                    const em = this.props.vm && this.props.vm.extensionManager;
                                    const missing = deck.requiredExtensions.filter(extId => !(em && (
                                        (typeof em.isDeviceExtensionLoaded === 'function' &&
                                            em.isDeviceExtensionLoaded(extId)) ||
                                        (typeof em.isExtensionLoaded === 'function' &&
                                            em.isExtensionLoaded(extId))
                                    )));
                                    return missing.length > 0 ? (
                                        <div className={styles.extNoticeBar}>
                                            {`Requires extension: ${missing.join(', ')} (enable in + Extensions)`}
                                        </div>
                                    ) : (
                                        <div className={classNames(styles.extNoticeBar, styles.extNoticeBarOk)}>
                                            {`✓ Extensions ready: ${deck.requiredExtensions.join(', ')}`}
                                        </div>
                                    );
                                })() : null}

                                {this.state.loadedNotice ? (
                                    <div className={classNames(styles.sampleBanner, styles.sampleBannerOk)}>
                                        {this.state.loadedNotice}
                                    </div>
                                ) : null}

                                {this.state.sampleStatus.error ? (
                                    <div className={classNames(styles.sampleBanner, styles.sampleBannerErr)}>
                                        {this.state.sampleStatus.error}
                                    </div>
                                ) : null}

                                <React.Fragment>
                                    {stepTitle ? (
                                        <div className={styles.stepTitle}>
                                            {stepTitle}
                                        </div>
                                    ) : null}

                                    {stepDesc ? (
                                        <div className={styles.stepDescription}>
                                            {stepDesc}
                                        </div>
                                    ) : null}

                                    {stepImage ? (
                                        <div className={styles.stepImageContainer}>
                                            <img
                                                alt={typeof stepTitle === 'string' ? stepTitle : 'Tutorial step'}
                                                className={styles.stepImage}
                                                draggable={false}
                                                key={stepImage}
                                                src={stepImage}
                                            />
                                        </div>
                                    ) : null}

                                    {stepCode ? (
                                        <div className={styles.codeBlockWrap}>
                                            <div className={styles.codeBlockHeader}>
                                                <span>{currentStep.codeLanguage || 'Code'}</span>
                                                <button
                                                    className={styles.copyCodeBtn}
                                                    data-code={stepCode}
                                                    type="button"
                                                    onClick={this.handleCopyCurrentStepCode}
                                                >
                                                    {this.state.copiedCode ? 'Copied!' : 'Copy'}
                                                </button>
                                            </div>
                                            <pre className={styles.codePre}>
                                                <code>{stepCode}</code>
                                            </pre>
                                        </div>
                                    ) : null}

                                    {Array.isArray(currentStep.deckIds) && currentStep.deckIds.length > 0 ? (
                                        <div className={styles.previewsRow}>
                                            {currentStep.deckIds.map(id => {
                                                const subDeck = mergedContent[id];
                                                if (!subDeck) {
                                                    return null;
                                                }
                                                const subTitle = pickLocalizedField(subDeck.name, locale) || id;
                                                const subImg = pickLocalizedField(subDeck.img, locale);
                                                return (
                                                    <div
                                                        className={styles.previewCard}
                                                        key={id}
                                                        onClick={onActivateDeckFactory(id)}
                                                    >
                                                        {subImg ? (
                                                            <img
                                                                alt={subTitle}
                                                                draggable={false}
                                                                src={subImg}
                                                            />
                                                        ) : null}
                                                        <div className={styles.previewCardTitle}>
                                                            {subTitle}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : null}
                                </React.Fragment>
                            </div>

                            {expanded ? (
                                <div className={styles.footerNav}>
                                    <button
                                        className={styles.navBtn}
                                        disabled={safeIndex <= 0}
                                        type="button"
                                        onClick={onPrevStep}
                                    >
                                        Prev
                                    </button>
                                    <div className={styles.stepDots}>
                                        {deck.steps.map((s, idx) => (
                                            <span
                                                className={classNames(
                                                    styles.stepDot,
                                                    idx === safeIndex ? styles.stepDotActive : null
                                                )}
                                                key={`${activeDeckId}-${idx}`}
                                            />
                                        ))}
                                    </div>
                                    <button
                                        className={classNames(styles.navBtn, styles.navBtnPrimary)}
                                        disabled={safeIndex >= deck.steps.length - 1}
                                        type="button"
                                        onClick={onNextStep}
                                    >
                                        Next
                                    </button>
                                </div>
                            ) : null}
                        </div>
                    </div>
                </Draggable>
            </div>
        );
    }
}

CustomCards.propTypes = {
    activeDeckId: PropTypes.string,
    content: PropTypes.shape({}),
    expanded: PropTypes.bool.isRequired,
    locale: PropTypes.string.isRequired,
    onActivateDeckFactory: PropTypes.func.isRequired,
    onCloseCards: PropTypes.func.isRequired,
    onDrag: PropTypes.func,
    onEndDrag: PropTypes.func,
    onNextStep: PropTypes.func.isRequired,
    onPrevStep: PropTypes.func.isRequired,
    onSetProjectTitle: PropTypes.func.isRequired,
    onShowAll: PropTypes.func.isRequired,
    onShrinkExpandCards: PropTypes.func.isRequired,
    onStartDrag: PropTypes.func,
    step: PropTypes.number.isRequired,
    vm: PropTypes.instanceOf(VM),
    x: PropTypes.number,
    y: PropTypes.number
};

const mapStateToProps = state => ({
    activeDeckId: state.scratchGui.cards.activeDeckId,
    content: state.scratchGui.cards.content,
    expanded: state.scratchGui.cards.expanded,
    locale: state.locales.locale,
    step: state.scratchGui.cards.step,
    vm: state.scratchGui.vm,
    x: state.scratchGui.cards.x,
    y: state.scratchGui.cards.y
});

const mapDispatchToProps = dispatch => ({
    onActivateDeckFactory: id => () => dispatch(activateDeck(id)),
    onShowAll: () => {
        dispatch(openTipsLibrary());
        dispatch(closeCards());
    },
    onCloseCards: () => dispatch(closeCards()),
    onShrinkExpandCards: () => dispatch(shrinkExpandCards()),
    onNextStep: () => dispatch(nextStep()),
    onPrevStep: () => dispatch(prevStep()),
    onDrag: (e_, data) => dispatch(dragCard(data.x, data.y)),
    onStartDrag: () => dispatch(startDrag()),
    onEndDrag: () => dispatch(endDrag()),
    onSetProjectTitle: title => dispatch(setProjectTitle(title))
});

export default createAddonSlotComponent('Cards', connect(
    mapStateToProps,
    mapDispatchToProps
)(CustomCards));
