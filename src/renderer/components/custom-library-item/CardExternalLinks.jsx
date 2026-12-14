import PropTypes from 'prop-types';
import React from 'react';

import styles from '../custom-extension-library/OnlineExtensionManagerModal.css';

const CardExternalLinks = ({learnMore, helpLink, buyUrl}) => {
    if (!learnMore && !helpLink && !buyUrl) {
        return null;
    }
    return (
        <div className={styles.cardLinks}>
            {learnMore ? (
                <a
                    className={styles.cardLink}
                    href={learnMore}
                    rel="noopener noreferrer"
                    target="_blank"
                >
                    Learn more
                </a>
            ) : null}
            {helpLink ? (
                <a
                    className={styles.cardLink}
                    href={helpLink}
                    rel="noopener noreferrer"
                    target="_blank"
                >
                    Help
                </a>
            ) : null}
            {buyUrl ? (
                <a
                    className={`${styles.cardLink} ${styles.cardLinkBuy}`}
                    href={buyUrl}
                    rel="noopener noreferrer"
                    target="_blank"
                >
                    Buy
                </a>
            ) : null}
        </div>
    );
};

CardExternalLinks.propTypes = {
    buyUrl: PropTypes.string,
    helpLink: PropTypes.string,
    learnMore: PropTypes.string
};

export default CardExternalLinks;
