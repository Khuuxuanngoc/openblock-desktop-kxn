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
    applyTimerTranslations,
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
    applyTimerTranslations(ScratchBlocks);
}

class UploadSpriteBlocks extends React.Component {
    constructor (props, context) {
        super(props, context);
        this.proxyStore = context && context.store ? createEffectiveRealtimeStore(context.store) : null;
    }

    componentDidMount () {
        const vm = this.props && this.props.vm ? this.props.vm : null;
        this._codeSyncTimer = 0;
        this._syncWorkspaceRef = null;

        const scheduleCodeSync = () => {
            if (this._codeSyncTimer) {
                clearTimeout(this._codeSyncTimer);
            }
            this._codeSyncTimer = setTimeout(() => {
                this._codeSyncTimer = 0;
                const runtime = vm && vm.runtime;
                if (!runtime || typeof runtime.requestCodeUpdate !== 'function') {
                    return;
                }
                const state = this.proxyStore && typeof this.proxyStore.getState === 'function' ?
                    this.proxyStore.getState() :
                    null;
                const guiState = state && state.scratchGui;
                const hasDevice = Boolean(guiState && guiState.device && guiState.device.deviceId);
                const isRealtime = guiState && guiState.programMode ?
                    Boolean(guiState.programMode.isRealtimeMode) :
                    true;
                const isLocked = guiState && guiState.code ?
                    guiState.code.isCodeEditorLocked !== false :
                    true;
                if (hasDevice && !isRealtime && isLocked) {
                    runtime.requestCodeUpdate();
                }
            }, 60);
        };

        this._workspaceCodeSyncListener = event => {
            if (!event || event.isUiEvent) {
                return;
            }
            scheduleCodeSync();
        };

        const attachAutoNaming = () => {
            const ws = ScratchBlocks && typeof ScratchBlocks.getMainWorkspace === 'function' ?
                ScratchBlocks.getMainWorkspace() : null;
            if (ws) {
                attachAutoNamingWorkspaceListener(ScratchBlocks, ws);
                if (this._syncWorkspaceRef !== ws && typeof ws.addChangeListener === 'function') {
                    if (this._syncWorkspaceRef && typeof this._syncWorkspaceRef.removeChangeListener === 'function') {
                        this._syncWorkspaceRef.removeChangeListener(this._workspaceCodeSyncListener);
                    }
                    ws.addChangeListener(this._workspaceCodeSyncListener);
                    this._syncWorkspaceRef = ws;
                }
            }
        };

        this._vmWorkspaceUpdateSync = () => {
            attachAutoNaming();
            scheduleCodeSync();
        };
        if (vm) {
            attachVmToBlocksBridge(vm);
            registerNonBlockingTimerBlocks(ScratchBlocks, vm);
            patchBroadcastMessageMenu(ScratchBlocks, vm);
            if (typeof vm.on === 'function') {
                vm.on('workspaceUpdate', this._vmWorkspaceUpdateSync);
            }
        } else {
            registerNonBlockingTimerBlocks(ScratchBlocks, null);
            patchBroadcastMessageMenu(ScratchBlocks, null);
        }
        attachAutoNaming();
        this._unsubscribeScope = subscribeWorkspaceScope(() => {
            attachAutoNaming();
            scheduleCodeSync();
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
        if (this._codeSyncTimer) {
            clearTimeout(this._codeSyncTimer);
            this._codeSyncTimer = 0;
        }
        if (this._syncWorkspaceRef &&
            this._workspaceCodeSyncListener &&
            typeof this._syncWorkspaceRef.removeChangeListener === 'function') {
            this._syncWorkspaceRef.removeChangeListener(this._workspaceCodeSyncListener);
            this._syncWorkspaceRef = null;
        }
        if (this.props && this.props.vm && this._vmWorkspaceUpdateSync &&
            typeof this.props.vm.removeListener === 'function') {
            this.props.vm.removeListener('workspaceUpdate', this._vmWorkspaceUpdateSync);
        }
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
        on: PropTypes.func,
        removeListener: PropTypes.func,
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
