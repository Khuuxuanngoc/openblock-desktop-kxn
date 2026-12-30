/* eslint-disable max-len */
import {FormattedMessage} from 'react-intl';
import PropTypes from 'prop-types';
import React from 'react';
import classNames from 'classnames';

import Box from 'openblock-gui/src/components/box/box.jsx';
import PlayButton from 'openblock-gui/src/containers/play-button.jsx';
import ScratchImage from 'openblock-gui/src/components/scratch-image/scratch-image.jsx';
import styles from 'openblock-gui/src/components/library-item/library-item.css';

import bluetoothIconURL from 'openblock-gui/src/components/library-item/bluetooth.svg';
import serialportIconURL from 'openblock-gui/src/components/library-item/serialport.svg';
import internetConnectionIconURL from 'openblock-gui/src/components/library-item/internet-connection.svg';

import prgramModeRealtimeIconURL from 'openblock-gui/src/components/library-item/program-mode-realtime.svg';
import prgramModeUploadIconURL from 'openblock-gui/src/components/library-item/program-mode-upload.svg';

import programLanguageBlockIconURL from 'openblock-gui/src/components/library-item/program-language-block.svg';
import programLanguageCIconURL from 'openblock-gui/src/components/library-item/program-language-c.svg';
import programLanguageCppIconURL from 'openblock-gui/src/components/library-item/program-language-cpp.svg';
import programLanguagePythonIconURL from 'openblock-gui/src/components/library-item/program-language-python.svg';
import programLanguageMicroPythonIconURL from 'openblock-gui/src/components/library-item/program-language-microPython.svg';

import {resolveDeveloperAttribution} from '../../../common/developerAttribution';
import {
    getCardBuyUrl,
    getCardDeveloperMeta,
    getCardTutorialId,
    openExtensionCardTutorial
} from './cardLinksRegistry';
import DeveloperBadge from './DeveloperBadge.jsx';
import customStyles from './CustomLibraryItem.css';

/* eslint-disable react/prefer-stateless-function */
class LibraryItemComponent extends React.PureComponent {
    handleClickTutorial (e) {
        e.stopPropagation();
        e.preventDefault();
        const tid = e.currentTarget.getAttribute('data-tutorial-id');
        if (tid) {
            openExtensionCardTutorial(tid);
        }
    }

    render () {
        const buyUrl = this.props.buyUrl || getCardBuyUrl(this.props.deviceId, this.props.extensionId);
        const tutorialId = this.props.tutorialId || getCardTutorialId(this.props.deviceId, this.props.extensionId);
        const isDeviceOrExt = Boolean(this.props.extensionId || this.props.deviceId);
        const registeredDevMeta = getCardDeveloperMeta(this.props.deviceId, this.props.extensionId);
        const resolvedDevMeta = registeredDevMeta || resolveDeveloperAttribution(
            {
                author: this.props.author,
                manufactor: this.props.manufactor,
                deviceId: this.props.deviceId,
                extensionId: this.props.extensionId
            },
            this.props.deviceId && !this.props.extensionId ? 'device' : 'extension',
            'en'
        );

        const showAuthorBadge = Boolean(
            resolvedDevMeta.displayAuthor &&
            (
                Boolean(this.props.extensionId) ||
                resolvedDevMeta.origin !== 'upstream' ||
                Boolean(this.props.author)
            )
        );
        const showMetadataFirstRow = Boolean(this.props.version || showAuthorBadge);

        if (this.props.featured) {
            return (
                <div
                    className={classNames(
                        styles.libraryItem,
                        styles.featuredItem,
                        customStyles.featuredItemOverflowVisible,
                        {
                            [styles.disabled]: this.props.disabled
                        },
                        isDeviceOrExt ? styles.libraryItemExtension : null,
                        this.props.hidden ? styles.hidden : null
                    )}
                    onClick={this.props.onClick}
                >
                    <div className={classNames(styles.featuredImageContainer, customStyles.featuredImageClip)}>
                        {this.props.disabled ? (
                            <div className={styles.comingSoonText}>
                                <FormattedMessage
                                    defaultMessage="Coming Soon"
                                    description="Label for extensions that are not yet implemented"
                                    id="gui.extensionLibrary.comingSoon"
                                />
                            </div>
                        ) : null}
                        {this.props.iconSource ? (
                            <ScratchImage
                                className={styles.featuredImage}
                                imageSource={this.props.iconSource}
                            />
                        ) : null}
                    </div>
                    {this.props.insetIconURL ? (
                        <div className={styles.libraryItemInsetImageContainer}>
                            <img
                                className={styles.libraryItemInsetImage}
                                src={this.props.insetIconURL}
                            />
                        </div>
                    ) : null}
                    <div
                        className={isDeviceOrExt ?
                            classNames(styles.featuredExtensionText, styles.featuredText) : styles.featuredText}
                    >
                        {this.props.learnMore ? (
                            <a
                                className={styles.libraryItemName}
                                href={this.props.learnMore}
                                rel="noopener noreferrer"
                                target="_blank"
                                onClick={this.props.onClickLearnMore ? this.props.onClickLearnMore : null}
                            >
                                {this.props.name}
                            </a>
                        ) : (
                            <span className={styles.libraryItemName}>{this.props.name}</span>
                        )}
                        <br />
                        <span className={styles.featuredDescription}>{this.props.description}</span>
                    </div>
                    {this.props.bluetoothRequired || this.props.serialportRequired ||
                        this.props.internetConnectionRequired || this.props.collaborator || this.props.manufactor ? (
                            <div className={styles.featuredExtensionMetadataFirstRow}>
                                <div className={styles.featuredExtensionRequirement}>
                                    {this.props.bluetoothRequired || this.props.serialportRequired ||
                                        this.props.internetConnectionRequired ? (
                                            <div>
                                                <div>
                                                    <FormattedMessage
                                                        defaultMessage="Requires"
                                                        description="Label for extension hardware requirements"
                                                        id="gui.extensionLibrary.requires"
                                                    />
                                                </div>
                                                <div className={styles.featuredExtensionMetadataDetail}>
                                                    {this.props.bluetoothRequired ? (
                                                        <img src={bluetoothIconURL} />
                                                    ) : null}
                                                    {this.props.serialportRequired ? (
                                                        <img src={serialportIconURL} />
                                                    ) : null}
                                                    {this.props.internetConnectionRequired ? (
                                                        <img src={internetConnectionIconURL} />
                                                    ) : null}
                                                </div>
                                            </div>
                                        ) : null}
                                </div>
                                <div className={styles.featuredExtensionCollaboration}>
                                    {this.props.collaborator ? (
                                        <div>
                                            <div>
                                                <FormattedMessage
                                                    defaultMessage="Collaboration with"
                                                    description="Label for extension collaboration"
                                                    id="gui.extensionLibrary.collaboration"
                                                />
                                            </div>
                                            <div className={styles.featuredExtensionMetadataDetail}>
                                                {this.props.collaborator}
                                            </div>
                                        </div>
                                    ) : null}
                                    {this.props.manufactor ? (
                                        <div>
                                            <div>
                                                <FormattedMessage
                                                    defaultMessage="Manufactor"
                                                    description="Label for device manufactor"
                                                    id="gui.extensionLibrary.manufactor"
                                                />
                                            </div>
                                            <div className={styles.featuredExtensionMetadataDetail}>
                                                {this.props.manufactor}
                                            </div>
                                        </div>
                                    ) : null}
                                </div>
                            </div>
                        ) : null}
                    {showMetadataFirstRow ? (
                        <div
                            className={classNames(
                                styles.featuredExtensionMetadataFirstRow,
                                customStyles.metadataRowSolidHover
                            )}
                        >
                            <div className={styles.featuredExtensionVersion}>
                                {this.props.version ? (
                                    <div>
                                        <div>
                                            <FormattedMessage
                                                defaultMessage="Version"
                                                description="Label for extension version"
                                                id="gui.extensionLibrary.version"
                                            />
                                        </div>
                                        <div className={styles.featuredExtensionVersionDetail}>
                                            {this.props.version}
                                        </div>
                                    </div>
                                ) : null}
                            </div>
                            {showAuthorBadge ? (
                                <div className={styles.featuredExtensionAuthor}>
                                    <div>
                                        <div>
                                            <FormattedMessage
                                                defaultMessage="Author"
                                                description="Label for extension author"
                                                id="gui.extensionLibrary.author"
                                            />
                                        </div>
                                        <div className={classNames(styles.featuredExtensionAuthorDetail, customStyles.authorRowWrap)}>
                                            <DeveloperBadge
                                                developerInfo={resolvedDevMeta}
                                                placement="top"
                                            />
                                        </div>
                                    </div>
                                </div>
                            ) : null}
                        </div>
                    ) : null}
                    {this.props.programMode || this.props.programLanguage ? (
                        <div className={styles.featuredExtensionMetadataSeconedRow}>
                            <div className={styles.featuredExtensionProgramMode}>
                                {this.props.programMode ? (
                                    <div>
                                        <div>
                                            <FormattedMessage
                                                defaultMessage="Program mode"
                                                description="Label for device program mode"
                                                id="gui.extensionLibrary.programMode"
                                            />
                                        </div>
                                        <div className={styles.featuredExtensionMetadataDetail}>
                                            {this.props.programMode.includes('realtime') ? (
                                                <img src={prgramModeRealtimeIconURL} />
                                            ) : null}
                                            {this.props.programMode.includes('upload') ? (
                                                <img src={prgramModeUploadIconURL} />
                                            ) : null}
                                        </div>
                                    </div>
                                ) : null}
                            </div>
                            <div className={styles.featuredExtensionProgramLanguage}>
                                {this.props.programLanguage ? (
                                    <div>
                                        <div>
                                            <FormattedMessage
                                                defaultMessage="Program language"
                                                description="Label for device program language"
                                                id="gui.extensionLibrary.programLanguage"
                                            />
                                        </div>
                                        <div className={styles.featuredExtensionMetadataDetail}>
                                            {this.props.programLanguage.includes('block') ? (
                                                <img src={programLanguageBlockIconURL} />
                                            ) : null}
                                            {this.props.programLanguage.includes('c') ? (
                                                <img src={programLanguageCIconURL} />
                                            ) : null}
                                            {this.props.programLanguage.includes('cpp') ? (
                                                <img src={programLanguageCppIconURL} />
                                            ) : null}
                                            {this.props.programLanguage.includes('python') ? (
                                                <img src={programLanguagePythonIconURL} />
                                            ) : null}
                                            {this.props.programLanguage.includes('microPython') ? (
                                                <img src={programLanguageMicroPythonIconURL} />
                                            ) : null}
                                        </div>
                                    </div>
                                ) : null}
                            </div>
                        </div>
                    ) : null}
                    {this.props.learnMore || this.props.helpLink || buyUrl || tutorialId ? (
                        <div className={styles.featuredExtensionMetadataThirdRow}>
                            {this.props.learnMore ? (
                                <div className={styles.featuredExtensionLearnMore}>
                                    <a
                                        href={this.props.learnMore}
                                        rel="noopener noreferrer"
                                        target="_blank"
                                        onClick={this.props.onClickLearnMore}
                                    >
                                        <FormattedMessage
                                            defaultMessage="Learn more"
                                            description="Link text for device manufactor"
                                            id="gui.extensionLibrary.deviceLearnMore"
                                        />
                                    </a>
                                </div>
                            ) : null}
                            {this.props.helpLink ? (
                                <div className={styles.featuredExtensionHelpLink}>
                                    <a
                                        href={this.props.helpLink}
                                        rel="noopener noreferrer"
                                        target="_blank"
                                        onClick={this.props.onClickLearnMore}
                                    >
                                        <FormattedMessage
                                            defaultMessage="Help"
                                            description="link text for extension help"
                                            id="gui.extensionLibrary.extensionHelp"
                                        />
                                    </a>
                                </div>
                            ) : null}
                            {tutorialId ? (
                                <div className={customStyles.featuredExtensionTutorialLink}>
                                    <button
                                        className={customStyles.featuredExtensionTutorialBtn}
                                        data-tutorial-id={tutorialId}
                                        title={`Open tutorial: ${tutorialId}`}
                                        type="button"
                                        onClick={this.handleClickTutorial}
                                    >
                                        <FormattedMessage
                                            defaultMessage="Tutorial"
                                            description="Button text to open linked in-app tutorial"
                                            id="gui.extensionLibrary.extensionTutorial"
                                        />
                                    </button>
                                </div>
                            ) : null}
                            {buyUrl ? (
                                <div className={customStyles.featuredExtensionBuyLink}>
                                    <a
                                        href={buyUrl}
                                        rel="noopener noreferrer"
                                        target="_blank"
                                        onClick={this.props.onClickLearnMore}
                                    >
                                        <FormattedMessage
                                            defaultMessage="Buy"
                                            description="Link text to buy board or extension"
                                            id="gui.extensionLibrary.buy"
                                        />
                                    </a>
                                </div>
                            ) : null}
                        </div>
                    ) : null}
                    {this.props.isUnloadble ? (
                        <div className={styles.featuredExtensionMetadataTailRow}>
                            {this.props.isProcessing ? (
                                <div
                                    className={classNames(styles.featuredExtensionLoadState,
                                        styles.featuredExtensionLoading)}
                                >
                                    <div>
                                        <FormattedMessage
                                            defaultMessage="Processing..."
                                            description="Label to indicate that device extension is Processing"
                                            id="gui.extensionLibrary.Processing"
                                        />
                                    </div>
                                </div>
                            ) : (
                                <div
                                    className={classNames(styles.featuredExtensionLoadState,
                                        this.props.isLoaded ? styles.featuredExtensionLoaded : null)}
                                >
                                    {this.props.isLoaded ? (
                                        <div>
                                            <FormattedMessage
                                                defaultMessage="Loaded"
                                                description="Label to indicate that device extension is loaded"
                                                id="gui.extensionLibrary.loaded"
                                            />
                                        </div>
                                    ) : (
                                        <div>
                                            <FormattedMessage
                                                defaultMessage="Not loaded"
                                                description="Label to indicate that device extension is not loaded"
                                                id="gui.extensionLibrary.notLoaded"
                                            />
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    ) : null}
                </div>
            );
        }

        return (
            <Box
                className={classNames(
                    styles.libraryItem, {
                        [styles.hidden]: this.props.hidden
                    }
                )}
                role="button"
                tabIndex="0"
                onBlur={this.props.onBlur}
                onClick={this.props.onClick}
                onFocus={this.props.onFocus}
                onKeyPress={this.props.onKeyPress}
                onMouseEnter={this.props.showPlayButton ? null : this.props.onMouseEnter}
                onMouseLeave={this.props.showPlayButton ? null : this.props.onMouseLeave}
            >
                <Box className={styles.libraryItemImageContainerWrapper}>
                    <Box
                        className={styles.libraryItemImageContainer}
                        onMouseEnter={this.props.showPlayButton ? this.props.onMouseEnter : null}
                        onMouseLeave={this.props.showPlayButton ? this.props.onMouseLeave : null}
                    >
                        <ScratchImage
                            className={styles.libraryItemImage}
                            imageSource={this.props.iconSource}
                        />
                    </Box>
                </Box>
                <span className={styles.libraryItemName}>{this.props.name}</span>
                {this.props.showPlayButton ? (
                    <PlayButton
                        isPlaying={this.props.isPlaying}
                        onPlay={this.props.onPlay}
                        onStop={this.props.onStop}
                    />
                ) : null}
            </Box>
        );
    }
}
/* eslint-enable react/prefer-stateless-function */

LibraryItemComponent.propTypes = {
    author: PropTypes.string,
    bluetoothRequired: PropTypes.bool,
    buyUrl: PropTypes.string,
    collaborator: PropTypes.string,
    description: PropTypes.oneOfType([
        PropTypes.string,
        PropTypes.node
    ]),
    deviceId: PropTypes.string,
    disabled: PropTypes.bool,
    extensionId: PropTypes.string,
    featured: PropTypes.bool,
    helpLink: PropTypes.string,
    hidden: PropTypes.bool,
    iconSource: ScratchImage.ImageSourcePropType,
    insetIconURL: PropTypes.string,
    internetConnectionRequired: PropTypes.bool,
    isLoaded: PropTypes.bool,
    isPlaying: PropTypes.bool,
    isProcessing: PropTypes.bool,
    isUnloadble: PropTypes.bool,
    learnMore: PropTypes.string,
    manufactor: PropTypes.string,
    name: PropTypes.oneOfType([
        PropTypes.string,
        PropTypes.node
    ]),
    onBlur: PropTypes.func.isRequired,
    onClick: PropTypes.func.isRequired,
    onClickLearnMore: PropTypes.func.isRequired,
    onFocus: PropTypes.func.isRequired,
    onKeyPress: PropTypes.func.isRequired,
    onMouseEnter: PropTypes.func.isRequired,
    onMouseLeave: PropTypes.func.isRequired,
    onPlay: PropTypes.func.isRequired,
    onStop: PropTypes.func.isRequired,
    programLanguage: PropTypes.arrayOf(PropTypes.string),
    programMode: PropTypes.arrayOf(PropTypes.string),
    serialportRequired: PropTypes.bool,
    showPlayButton: PropTypes.bool,
    tutorialId: PropTypes.string,
    version: PropTypes.string
};

LibraryItemComponent.defaultProps = {
    disabled: false,
    showPlayButton: false
};

export default LibraryItemComponent;
