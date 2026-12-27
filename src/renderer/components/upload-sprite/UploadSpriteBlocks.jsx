import PropTypes from 'prop-types';
import React from 'react';

import ScratchBlocks from 'openblock-blocks';
import viBlockMessages from 'openblock-l10n/editor/blocks/vi.json';
import OriginalBlocksContainer from 'openblock-gui/src/containers/blocks.jsx';
import {attachVmToBlocksBridge} from '../../addonBlocksBridge';
import {patchBroadcastMessageMenu} from '../../broadcastManager';
import {
    TIMER_MESSAGES_EN,
    TIMER_MESSAGES_VI,
    attachAutoNamingWorkspaceListener,
    registerNonBlockingTimerBlocks
} from '../../nonBlockingTimerBlocks';
import {
    createEffectiveRealtimeStore,
    subscribeWorkspaceScope
} from '../../uploadSpriteRuntime';

const CUSTOM_VI_BLOCK_MESSAGES = {
    EVENT_WHENARDUINOBEGIN: 'khi Arduino bắt đầu',
    EVENT_WHENMICROPYTHONBEGIN: 'khi MicroPython bắt đầu',
    EVENT_WHENMICROBITBEGIN: 'khi Micro:bit bắt đầu',
    EVENT_WHENMICROBITBUTTONPRESSED: 'khi nút %1 được nhấn',
    EVENT_WHENMICROBITPINBEINGTOUCHED: 'khi chân %1 được chạm',
    EVENT_WHENMICROBITGESTURE: 'khi cử chỉ là %1',
    EVENT_WHENMICROBITGESTURE_SHAKEN: 'lắc',
    EVENT_WHENMICROBITGESTURE_TILTEDUPWARD: 'nghiêng lên',
    EVENT_WHENMICROBITGESTURE_TILTEDDOWNWARD: 'nghiêng xuống',
    EVENT_WHENMICROBITGESTURE_TILTEDDLEFTWARD: 'nghiêng trái',
    EVENT_WHENMICROBITGESTURE_TILTEDDRIGHTWARD: 'nghiêng phải',
    EVENT_WHENMICROBITGESTURE_FACEUP: 'ngửa lên',
    EVENT_WHENMICROBITGESTURE_FACEDOWN: 'úp xuống',
    EVENT_WHENMICROBITGESTURE_FREEFALL: 'rơi tự do',
    COPY: 'Sao chép',
    PASTE: 'Dán'
};

if (ScratchBlocks && ScratchBlocks.ScratchMsgs && ScratchBlocks.ScratchMsgs.locales) {
    ScratchBlocks.ScratchMsgs.locales.en = Object.assign(
        {},
        ScratchBlocks.ScratchMsgs.locales.en || {},
        TIMER_MESSAGES_EN
    );
    ScratchBlocks.ScratchMsgs.locales.vi = Object.assign(
        {},
        ScratchBlocks.ScratchMsgs.locales.en || {},
        viBlockMessages,
        TIMER_MESSAGES_VI,
        CUSTOM_VI_BLOCK_MESSAGES
    );
}

class UploadSpriteBlocks extends React.Component {
    constructor (props, context) {
        super(props, context);
        this.proxyStore = context && context.store ? createEffectiveRealtimeStore(context.store) : null;
    }

    componentDidMount () {
        const attachAutoNaming = () => {
            const ws = ScratchBlocks && typeof ScratchBlocks.getMainWorkspace === 'function' ?
                ScratchBlocks.getMainWorkspace() : null;
            if (ws) {
                attachAutoNamingWorkspaceListener(ScratchBlocks, ws);
            }
        };
        if (this.props && this.props.vm) {
            attachVmToBlocksBridge(this.props.vm);
            registerNonBlockingTimerBlocks(ScratchBlocks, this.props.vm);
            patchBroadcastMessageMenu(ScratchBlocks, this.props.vm);
        } else {
            registerNonBlockingTimerBlocks(ScratchBlocks, null);
            patchBroadcastMessageMenu(ScratchBlocks, null);
        }
        attachAutoNaming();
        this._unsubscribeScope = subscribeWorkspaceScope(() => {
            attachAutoNaming();
            if (this._resizeRaf) {
                cancelAnimationFrame(this._resizeRaf);
            }
            this._resizeRaf = requestAnimationFrame(() => {
                this._resizeRaf = 0;
                attachAutoNaming();
                window.dispatchEvent(new Event('resize'));
            });
        });
    }

    componentWillUnmount () {
        if (this._resizeRaf) {
            cancelAnimationFrame(this._resizeRaf);
            this._resizeRaf = 0;
        }
        if (this._unsubscribeScope) {
            this._unsubscribeScope();
            this._unsubscribeScope = null;
        }
    }

    render () {
        const storeProp = this.proxyStore ? {store: this.proxyStore} : {};
        return (
            <OriginalBlocksContainer
                {...this.props}
                {...storeProp}
            />
        );
    }
}

UploadSpriteBlocks.propTypes = {
    vm: PropTypes.shape({
        runtime: PropTypes.shape({})
    })
};

UploadSpriteBlocks.contextTypes = {
    store: PropTypes.shape({
        dispatch: PropTypes.func,
        getState: PropTypes.func,
        subscribe: PropTypes.func
    })
};

export default UploadSpriteBlocks;
