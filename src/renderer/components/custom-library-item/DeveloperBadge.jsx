import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';

import {resolveDeveloperAttribution} from '../../../common/developerAttribution';
import styles from './DeveloperBadge.css';

const DeveloperBadge = ({
    className,
    developerInfo,
    item,
    kind,
    locale,
    placement,
    prefixLabel,
    showOriginTag
}) => {
    const info = developerInfo || resolveDeveloperAttribution(item, kind, locale);
    let originClass = styles.originThirdParty;
    let originBadgeLabel = '3rd-party';
    if (info.origin === 'official') {
        originClass = styles.originOfficial;
        originBadgeLabel = 'Official';
    } else if (info.origin === 'upstream') {
        originClass = styles.originUpstream;
        originBadgeLabel = 'OpenBlock';
    } else if (info.origin === 'user') {
        originClass = styles.originUser;
        originBadgeLabel = 'User';
    }

    return (
        <span
            className={classNames(styles.badgeWrap, className)}
            tabIndex={0}
        >
            {prefixLabel ? (
                <span className={styles.prefix}>{prefixLabel}</span>
            ) : null}
            <span className={styles.authorText}>
                {info.displayAuthor}
            </span>
            {showOriginTag ? (
                <span className={classNames(styles.originPill, originClass)}>
                    {originBadgeLabel}
                </span>
            ) : null}
            <span
                className={classNames(
                    styles.tooltip,
                    placement === 'bottom' ? styles.tooltipBottom : styles.tooltipTop
                )}
                role="tooltip"
            >
                {info.tooltipText}
            </span>
        </span>
    );
};

DeveloperBadge.propTypes = {
    className: PropTypes.string,
    developerInfo: PropTypes.shape({
        displayAuthor: PropTypes.string,
        origin: PropTypes.string,
        tooltipText: PropTypes.string
    }),
    item: PropTypes.shape({
        author: PropTypes.string
    }),
    kind: PropTypes.oneOf(['extension', 'device', 'tutorial']),
    locale: PropTypes.string,
    placement: PropTypes.oneOf(['top', 'bottom']),
    prefixLabel: PropTypes.string,
    showOriginTag: PropTypes.bool
};

DeveloperBadge.defaultProps = {
    className: '',
    developerInfo: null,
    item: null,
    kind: 'extension',
    locale: 'en',
    placement: 'top',
    prefixLabel: '',
    showOriginTag: false
};

export default DeveloperBadge;
