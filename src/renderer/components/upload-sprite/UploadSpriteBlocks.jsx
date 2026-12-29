import PropTypes from 'prop-types';
import React from 'react';

import ScratchBlocks from 'openblock-blocks';
import viBlockMessages from 'openblock-l10n/editor/blocks/vi.json';
import OriginalBlocksContainer from 'openblock-gui/src/containers/blocks.jsx';
import {getGeneratorNameFromDeviceType} from 'openblock-gui/src/lib/code-generator';
import {setCodeEditorValue} from 'openblock-gui/src/reducers/code';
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
    isDeviceTarget,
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
                if (!runtime) {
                    return;
                }
                const state = this.proxyStore && typeof this.proxyStore.getState === 'function' ?
                    this.proxyStore.getState() :
                    null;
                const guiState = state && state.scratchGui;
                const deviceState = guiState && guiState.device;
                const hasDevice = Boolean(deviceState && deviceState.deviceId);
                const isRealtime = guiState && guiState.programMode ?
                    Boolean(guiState.programMode.isRealtimeMode) :
                    true;
                const isLocked = guiState && guiState.code ?
                    guiState.code.isCodeEditorLocked !== false :
                    true;
                if (!hasDevice || isRealtime || !isLocked) {
                    return;
                }
                const editingTarget = vm && vm.editingTarget;
                if (editingTarget && !isDeviceTarget(editingTarget)) {
                    return;
                }
                const ws = this._syncWorkspaceRef ||
                    (ScratchBlocks && typeof ScratchBlocks.getMainWorkspace === 'function' ?
                        ScratchBlocks.getMainWorkspace() : null);
                const generatorName = getGeneratorNameFromDeviceType(deviceState.deviceType);
                const generator = ScratchBlocks && generatorName ? ScratchBlocks[generatorName] : null;
                if (ws && generator && typeof generator.workspaceToCode === 'function' &&
                    this.proxyStore && typeof this.proxyStore.dispatch === 'function') {
                    let nextCode;
                    try {
                        nextCode = generator.workspaceToCode(ws);
                    } catch (err) {
                        nextCode = err && err.message ? err.message : '';
                    }
                    const currentCode = guiState && guiState.code ? guiState.code.codeEditorValue : null;
                    if (typeof nextCode === 'string' && nextCode !== currentCode) {
                        this.proxyStore.dispatch(setCodeEditorValue(nextCode));
                    }
                } else if (typeof runtime.requestCodeUpdate === 'function') {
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

        this._attachAutoNamingAndSync = () => {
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
            this._attachAutoNamingAndSync();
            scheduleCodeSync();
        };
        if (vm) {
            attachVmToBlocksBridge(vm);
            registerNonBlockingTimerBlocks(ScratchBlocks, vm);
            patchBroadcastMessageMenu(ScratchBlocks, vm);
            if (typeof vm.on === 'function') {
                vm.on('workspaceUpdate', this._vmWorkspaceUpdateSync);
                vm.on('SCRATCH_EXTENSION_ADDED', this._vmWorkspaceUpdateSync);
                vm.on('DEVICE_EXTENSION_ADDED', this._vmWorkspaceUpdateSync);
            }
        } else {
            registerNonBlockingTimerBlocks(ScratchBlocks, null);
            patchBroadcastMessageMenu(ScratchBlocks, null);
        }
        this._attachAutoNamingAndSync();
        this._unsubscribeScope = subscribeWorkspaceScope(() => {
            this._attachAutoNamingAndSync();
            scheduleCodeSync();
            if (this._resizeRaf) {
                cancelAnimationFrame(this._resizeRaf);
            }
            this._resizeRaf = requestAnimationFrame(() => {
                this._resizeRaf = 0;
                this._attachAutoNamingAndSync();
                window.dispatchEvent(new Event('resize'));
            });
        });
    }

    componentDidUpdate () {
        if (typeof this._attachAutoNamingAndSync === 'function') {
            this._attachAutoNamingAndSync();
        }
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
            this.props.vm.removeListener('SCRATCH_EXTENSION_ADDED', this._vmWorkspaceUpdateSync);
            this.props.vm.removeListener('DEVICE_EXTENSION_ADDED', this._vmWorkspaceUpdateSync);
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
