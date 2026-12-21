import React from 'react';
import {IntlProvider, injectIntl, intlShape} from 'react-intl';
import OriginalUpdateModal from 'openblock-gui/src/components/update-modal/update-modal.jsx';

import {createAddonSlotComponent} from '../../addonRuntime';
import {getTranslationOverrides} from '../../customTranslationsBridge';

/**
 * Rebrand update-modal messages (including `gui.updateModel.alreadyLatestTips`) from OpenBlock to MKEBlock
 * across all locales without duplicating upstream `update-modal.jsx` layout.
 * @param {object} props - UpdateModal props injected by `containers/update-modal.jsx`.
 * @returns {React.Element} wrapped `OriginalUpdateModal`.
 */
const CustomUpdateModal = props => {
    const intl = props.intl || {};
    const srcMessages = intl.messages || {};
    const patchedMessages = Object.assign({}, srcMessages);

    Object.keys(patchedMessages).forEach(key => {
        if (typeof patchedMessages[key] === 'string') {
            patchedMessages[key] = patchedMessages[key].replace(/Open[Bb]lock/g, 'MKEBlock');
        }
    });

    if (!patchedMessages['gui.updateModel.alreadyLatestTips'] ||
        /Open[Bb]lock/i.test(patchedMessages['gui.updateModel.alreadyLatestTips'])) {
        const isVi = intl.locale && String(intl.locale).toLowerCase()
            .startsWith('vi');
        patchedMessages['gui.updateModel.alreadyLatestTips'] = isVi ?
            'MKEBlock đang ở phiên bản mới nhất.' :
            'MKEBlock is already the latest version.';
    }

    Object.assign(patchedMessages, getTranslationOverrides(intl.locale));

    const wrappedIntl = Object.assign({}, intl, {
        messages: patchedMessages,
        formatMessage: (descriptor, values) => {
            if (descriptor && descriptor.id && patchedMessages[descriptor.id]) {
                return intl.formatMessage(descriptor, values);
            }
            const formatted = intl.formatMessage(descriptor, values);
            return typeof formatted === 'string' ?
                formatted.replace(/Open[Bb]lock/g, 'MKEBlock') :
                formatted;
        }
    });

    return (
        <IntlProvider
            locale={intl.locale || 'en'}
            messages={patchedMessages}
        >
            <OriginalUpdateModal
                {...props}
                intl={wrappedIntl}
            />
        </IntlProvider>
    );
};

CustomUpdateModal.propTypes = {
    intl: intlShape
};

export default createAddonSlotComponent('UpdateModal', injectIntl(CustomUpdateModal));
