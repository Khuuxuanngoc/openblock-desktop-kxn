import {emptySprite} from 'openblock-gui/src/lib/empty-assets';

const DEVICE_TARGET_NAME = '__mkeblock_device__';

const state = {
    workspaceScope: 'stage',
    lastStageTargetId: null,
    activeDeviceBaudRate: 115200,
    pendingDeviceTargetPromise: null,
    pendingVisibleSpritePromise: null,
    loadingProjectDepth: 0,
    listeners: new Set()
};

const notifyListeners = () => {
    state.listeners.forEach(listener => {
        try {
            listener(state.workspaceScope);
        } catch (_) {
            // Keep subscriber errors isolated
        }
    });
};

/**
 * Subscribe to workspaceScope changes (`'device'` or `'stage'`).
 * @param {Function} listener - callback invoked when workspaceScope changes.
 * @returns {Function} unsubscribe function.
 */
const subscribeWorkspaceScope = listener => {
    if (typeof listener !== 'function') {
        return () => {};
    }
    state.listeners.add(listener);
    return () => {
        state.listeners.delete(listener);
    };
};

/**
 * Get the current workspace scope (`'device'` or `'stage'`).
 * @returns {'device'|'stage'} active workspace scope.
 */
const getWorkspaceScope = () => state.workspaceScope;

/**
 * Get the active device's default baudrate for C++ code generation fallback.
 * @returns {number} baudrate integer.
 */
const getActiveDeviceDefaultBaud = () => state.activeDeviceBaudRate || 115200;

/**
 * Check whether a runtime target or target metadata object is the hidden device target.
 * @param {object} target - RenderedTarget or serialized target metadata.
 * @returns {boolean} true if it represents the hidden device workspace target.
 */
const isDeviceTarget = target => {
    if (!target || target.isStage) {
        return false;
    }
    const name = (target.sprite && target.sprite.name) || target.name;
    return name === DEVICE_TARGET_NAME;
};

/**
 * Find the hidden device workspace target in `vm.runtime.targets`.
 * @param {object} vm - OpenBlock VM instance.
 * @returns {?object} device target or null.
 */
const findDeviceTarget = vm => {
    if (!vm || !vm.runtime || !Array.isArray(vm.runtime.targets)) {
        return null;
    }
    return vm.runtime.targets.find(target => isDeviceTarget(target)) || null;
};

/**
 * Find a visible Sprite or Stage target (never returning `__mkeblock_device__`).
 * @param {object} vm - OpenBlock VM instance.
 * @param {?string} [preferredId] - optional preferred target ID.
 * @returns {?object} visible sprite or stage target.
 */
const findStageOrSpriteTarget = (vm, preferredId = state.lastStageTargetId) => {
    if (!vm || !vm.runtime || !Array.isArray(vm.runtime.targets)) {
        return null;
    }
    const visibleTargets = vm.runtime.targets.filter(target => !isDeviceTarget(target));
    if (preferredId) {
        const preferred = visibleTargets.find(target => target.id === preferredId);
        if (preferred) {
            return preferred;
        }
    }
    const firstSprite = visibleTargets.find(target => !target.isStage);
    if (firstSprite) {
        return firstSprite;
    }
    return visibleTargets.find(target => target.isStage) || null;
};

const DEVICE_OPCODE_PREFIXES = [
    'arduino_',
    'esp32_',
    'esp8266_',
    'k210_',
    'microbit_',
    'raspberryPiPico_',
    'event_whenarduinobegin',
    'event_whenmicrobitbegin',
    'event_whenesp32begin'
];

const targetHasDeviceBlocks = target => {
    const blocksMap = (target && target.blocks && target.blocks._blocks) || {};
    return Object.values(blocksMap).some(block => {
        const opcode = String((block && block.opcode) || '');
        return DEVICE_OPCODE_PREFIXES.some(prefix => opcode.startsWith(prefix));
    });
};

const targetHasAnyBlocks = target => {
    const blocksMap = (target && target.blocks && target.blocks._blocks) || {};
    return Object.keys(blocksMap).length > 0;
};

/**
 * Check whether the hidden Upload-mode device target (`__mkeblock_device__`) currently has blocks.
 * Used so MenuBar allows choosing a board whenever only Sprites have blocks.
 * @param {object} vm - OpenBlock VM instance.
 * @returns {boolean} true if the device target exists and contains at least one block.
 */
const deviceTargetHasBlocks = vm => {
    const deviceTarget = findDeviceTarget(vm);
    return Boolean(deviceTarget && targetHasAnyBlocks(deviceTarget));
};

/**
 * Switch the VM's active editing target cleanly, forcing a workspace XML refresh when
 * `vm.addSprite` silently updated `vm.editingTarget` without emitting `workspaceUpdate`.
 * @param {object} vm - OpenBlock VM instance.
 * @param {?object} target - target instance to edit.
 * @param {boolean} [forceEmit] - emit workspace/targets updates even when `editingTarget.id` already matches.
 */
const activateEditingTarget = (vm, target, forceEmit = false) => {
    if (!vm || !target) {
        return;
    }
    if (!vm.editingTarget || vm.editingTarget.id !== target.id) {
        vm.setEditingTarget(target.id);
        return;
    }
    if (forceEmit) {
        if (typeof vm.emitTargetsUpdate === 'function') {
            vm.emitTargetsUpdate(false);
        }
        if (typeof vm.emitWorkspaceUpdate === 'function') {
            vm.emitWorkspaceUpdate();
        }
        if (vm.runtime && typeof vm.runtime.setEditingTarget === 'function') {
            vm.runtime.setEditingTarget(target);
        }
    }
};

/**
 * Ensure a hidden device target (`__mkeblock_device__`) exists for Upload-mode device blocks
 * while keeping Sprites and Stage cleanly separated for `.ob` save/load.
 * @param {object} vm - OpenBlock VM instance.
 * @returns {Promise<?object>} resolved device target.
 */
const ensureDeviceTarget = vm => {
    if (!vm || !vm.runtime || state.loadingProjectDepth > 0) {
        return Promise.resolve(null);
    }
    const existing = findDeviceTarget(vm);
    if (existing) {
        if (existing.visible) {
            existing.setVisible(false);
        }
        return Promise.resolve(existing);
    }

    // Backwards-compatibility: migrate a legacy single-sprite Upload `.ob` project cleanly
    const visibleSprites = vm.runtime.targets.filter(target => !target.isStage && !isDeviceTarget(target));
    if (visibleSprites.length === 1 && targetHasDeviceBlocks(visibleSprites[0])) {
        const legacyTarget = visibleSprites[0];
        if (legacyTarget.sprite) {
            legacyTarget.sprite.name = DEVICE_TARGET_NAME;
        }
        legacyTarget.setVisible(false);
        vm.emitTargetsUpdate(false);
        return Promise.resolve(legacyTarget);
    }

    if (state.pendingDeviceTargetPromise) {
        return state.pendingDeviceTargetPromise;
    }

    const prevEditingId = vm.editingTarget ? vm.editingTarget.id : null;
    const prevWasVisibleTarget = vm.editingTarget && !isDeviceTarget(vm.editingTarget);
    const prevTargetHasBlocks = prevWasVisibleTarget && targetHasAnyBlocks(vm.editingTarget);

    const hiddenSpriteJson = Object.assign({}, emptySprite(DEVICE_TARGET_NAME, 'pop', 'costume1'), {
        visible: false,
        scratchX: 0,
        scratchY: 0
    });

    state.pendingDeviceTargetPromise = vm.addSprite(JSON.stringify(hiddenSpriteJson))
        .then(() => {
            const created = findDeviceTarget(vm);
            if (created) {
                created.setVisible(false);
                if (state.workspaceScope === 'device') {
                    activateEditingTarget(vm, created, true);
                    setTimeout(() => {
                        if (vm.runtime && typeof vm.runtime.requestCodeUpdate === 'function') {
                            vm.runtime.requestCodeUpdate();
                        }
                    }, 30);
                } else if (prevWasVisibleTarget && prevTargetHasBlocks && prevEditingId) {
                    vm.setEditingTarget(prevEditingId);
                }
            } else if (vm.runtime && typeof vm.emitTargetsUpdate === 'function') {
                vm.emitTargetsUpdate(false);
            }
            return created;
        })
        .catch(() => null)
        .finally(() => {
            state.pendingDeviceTargetPromise = null;
        });

    return state.pendingDeviceTargetPromise;
};

/**
 * Create a visible default `Sprite1` when switching to Stage/Sprites in a migrated project with 0 sprites.
 * @param {object} vm - OpenBlock VM instance.
 * @returns {Promise<?object>} created sprite target or null.
 */
const ensureVisibleSpriteIfEmpty = vm => {
    if (!vm || !vm.runtime || state.loadingProjectDepth > 0) {
        return Promise.resolve(null);
    }
    const visibleSprites = vm.runtime.targets.filter(target => !target.isStage && !isDeviceTarget(target));
    if (visibleSprites.length > 0) {
        return Promise.resolve(visibleSprites[0]);
    }
    if (state.pendingVisibleSpritePromise) {
        return state.pendingVisibleSpritePromise;
    }
    const defaultSpriteJson = Object.assign(emptySprite('MKE Orca', 'pop', 'Orca Idle'), {
        costumes: [
            {
                costumeName: 'Orca Idle',
                baseLayerID: -1,
                baseLayerMD5: '1e525c9c82d6e18a0f0c1481a8fee717.svg',
                bitmapResolution: 1,
                rotationCenterX: 95,
                rotationCenterY: 72
            },
            {
                costumeName: 'Orca Swim',
                baseLayerID: -1,
                baseLayerMD5: '579b3338d4835874a9e55fb314ef3c98.svg',
                bitmapResolution: 1,
                rotationCenterX: 95,
                rotationCenterY: 72
            },
            {
                costumeName: 'Orca Signal',
                baseLayerID: -1,
                baseLayerMD5: '58798915aa48d77e11641b74b5a07591.svg',
                bitmapResolution: 1,
                rotationCenterX: 95,
                rotationCenterY: 72
            },
            {
                costumeName: 'Orca Happy',
                baseLayerID: -1,
                baseLayerMD5: '4a2941642d4b5c985e216c500c5d2bc4.svg',
                bitmapResolution: 1,
                rotationCenterX: 95,
                rotationCenterY: 72
            },
            {
                costumeName: 'Orca Alert',
                baseLayerID: -1,
                baseLayerMD5: 'af2200d3d0afedba0371282bc35b7daa.svg',
                bitmapResolution: 1,
                rotationCenterX: 95,
                rotationCenterY: 72
            }
        ]
    });
    state.pendingVisibleSpritePromise = vm.addSprite(JSON.stringify(defaultSpriteJson))
        .then(() => findStageOrSpriteTarget(vm))
        .catch(() => null)
        .finally(() => {
            state.pendingVisibleSpritePromise = null;
        });
    return state.pendingVisibleSpritePromise;
};

/**
 * Switch the active workspace scope (`'device'` or `'stage'`) in Upload mode without toggling Firmata.
 * @param {'device'|'stage'} nextScope - target workspace scope.
 * @param {object} vm - OpenBlock VM instance.
 */
const setWorkspaceScope = (nextScope, vm) => {
    const cleanScope = nextScope === 'device' ? 'device' : 'stage';
    const hasChanged = state.workspaceScope !== cleanScope;
    state.workspaceScope = cleanScope;

    if (vm && vm.runtime && state.loadingProjectDepth === 0) {
        if (cleanScope === 'device') {
            if (vm.editingTarget && !isDeviceTarget(vm.editingTarget)) {
                state.lastStageTargetId = vm.editingTarget.id;
            }
            ensureDeviceTarget(vm).then(deviceTarget => {
                if (deviceTarget && state.workspaceScope === 'device') {
                    activateEditingTarget(vm, deviceTarget);
                    setTimeout(() => {
                        if (vm.runtime && typeof vm.runtime.requestCodeUpdate === 'function') {
                            vm.runtime.requestCodeUpdate();
                        }
                    }, 30);
                }
            });
        } else {
            const visibleTarget = findStageOrSpriteTarget(vm);
            if (visibleTarget && (!visibleTarget.isStage ||
                vm.runtime.targets.some(t => !t.isStage && !isDeviceTarget(t)))) {
                activateEditingTarget(vm, visibleTarget);
            } else {
                ensureVisibleSpriteIfEmpty(vm).then(createdSprite => {
                    if (createdSprite && state.workspaceScope === 'stage') {
                        activateEditingTarget(vm, createdSprite, true);
                    }
                });
            }
        }
    }

    if (hasChanged) {
        notifyListeners();
    }
};

/**
 * Create a lightweight Redux store proxy that exposes `effectiveIsRealtimeMode` to GUI/Blocks
 * containers without mutating the hardware `programMode` state seen by MenuBar and ConnectionModal.
 * @param {object} baseStore - underlying Redux store instance.
 * @returns {object} Redux-compatible store proxy.
 */
const createEffectiveRealtimeStore = baseStore => {
    let lastBaseState = null;
    let lastScope = null;
    let lastProxiedState = null;

    const proxy = {
        dispatch: action => {
            // Preserve manually edited code while Code Editor is unlocked across Device <-> Sprites switches.
            if (action && action.type === 'scratch-gui/code/UPDATE_CODE' && action.value === '') {
                const rawState = baseStore.getState();
                const isLocked = rawState && rawState.scratchGui && rawState.scratchGui.code ?
                    rawState.scratchGui.code.isCodeEditorLocked !== false :
                    true;
                if (!isLocked) {
                    return action;
                }
            }
            return baseStore.dispatch(action);
        },
        getState: () => {
            const rawState = baseStore.getState();
            const scope = getWorkspaceScope();
            if (rawState === lastBaseState && scope === lastScope && lastProxiedState) {
                return lastProxiedState;
            }
            lastBaseState = rawState;
            lastScope = scope;

            const progMode = rawState && rawState.scratchGui && rawState.scratchGui.programMode;
            const deviceId = rawState && rawState.scratchGui && rawState.scratchGui.device &&
                rawState.scratchGui.device.deviceId;
            const effectiveRealtime = Boolean(
                (progMode && progMode.isRealtimeMode) ||
                !deviceId ||
                scope === 'stage'
            );

            if (!progMode || progMode.isRealtimeMode === effectiveRealtime) {
                lastProxiedState = rawState;
                return lastProxiedState;
            }

            lastProxiedState = Object.assign({}, rawState, {
                scratchGui: Object.assign({}, rawState.scratchGui, {
                    programMode: Object.assign({}, progMode, {
                        isRealtimeMode: effectiveRealtime
                    })
                })
            });
            return lastProxiedState;
        },
        subscribe: listener => {
            const unsubStore = baseStore.subscribe(listener);
            const unsubScope = subscribeWorkspaceScope(listener);
            return () => {
                unsubStore();
                unsubScope();
            };
        }
    };
    if (typeof baseStore.replaceReducer === 'function') {
        proxy.replaceReducer = baseStore.replaceReducer.bind(baseStore);
    }
    return proxy;
};

/**
 * Patch the OpenBlock VM runtime so Sprites and Stage execute cleanly alongside Upload-mode hardware.
 * @param {object} vm - OpenBlock VM instance.
 */
const patchVmUploadSpriteRuntime = vm => {
    if (!vm || !vm.runtime || vm.runtime.__uploadSpritePatched) {
        return;
    }
    const runtime = vm.runtime;
    runtime.__uploadSpritePatched = true;

    const origGetBlocksXML = runtime.getBlocksXML.bind(runtime);
    runtime.getBlocksXML = function (target) {
        if (this._device && this._device.deviceId && !this.isRealtimeMode() &&
            state.workspaceScope === 'stage' && !isDeviceTarget(target)) {
            return this.generateXMLfromBlockInfo(target, this._blockInfo);
        }
        return origGetBlocksXML(target);
    };

    const stageTarget = runtime.getTargetForStage();
    const BlocksProto = stageTarget && stageTarget.blocks ? Object.getPrototypeOf(stageTarget.blocks) : null;
    if (BlocksProto && typeof BlocksProto.blocklyListen === 'function' && !BlocksProto.__uploadStackClickPatched) {
        BlocksProto.__uploadStackClickPatched = true;
        const origBlocklyListen = BlocksProto.blocklyListen;
        BlocksProto.blocklyListen = function (e) {
            if (e && typeof e === 'object' && e.element === 'stackclick' &&
                !this.runtime.isRealtimeMode() && state.workspaceScope === 'stage') {
                this.runtime.toggleScript(e.blockId, {stackClick: true});
                return;
            }
            return origBlocklyListen.call(this, e);
        };
    }

    if (vm.extensionManager && typeof vm.extensionManager.loadDeviceURL === 'function' &&
        !vm.extensionManager.__uploadBaudTracked) {
        vm.extensionManager.__uploadBaudTracked = true;
        const origLoadDeviceURL = vm.extensionManager.loadDeviceURL.bind(vm.extensionManager);
        vm.extensionManager.loadDeviceURL = function (device) {
            if (device && device.defaultBaudRate) {
                const parsed = parseInt(device.defaultBaudRate, 10);
                if (Number.isFinite(parsed) && parsed > 0) {
                    state.activeDeviceBaudRate = parsed;
                }
            }
            const shouldPreserveScratchExts = Boolean(
                state.loadingProjectDepth === 0 &&
                device &&
                device.deviceId &&
                device.deviceId !== 'null' &&
                vm.extensionManager._loadedExtensions &&
                typeof vm.extensionManager.loadExtensionURL === 'function'
            );
            const prevScratchExts = shouldPreserveScratchExts ?
                Array.from(vm.extensionManager._loadedExtensions.keys()) :
                [];

            return Promise.resolve(origLoadDeviceURL(device)).then(res => {
                if (prevScratchExts.length > 0 && state.loadingProjectDepth === 0) {
                    prevScratchExts.reduce(
                        (chain, extId) => chain.then(() => {
                            if (typeof vm.extensionManager.isExtensionLoaded === 'function' &&
                                vm.extensionManager.isExtensionLoaded(extId)) {
                                return null;
                            }
                            return vm.extensionManager.loadExtensionURL(extId).catch(() => {});
                        }),
                        Promise.resolve()
                    );
                }
                return res;
            });
        };
    }

    if (typeof vm.loadProject === 'function' && !vm.__uploadSpriteLoadWrapped) {
        vm.__uploadSpriteLoadWrapped = true;
        const origLoadProject = vm.loadProject.bind(vm);
        vm.loadProject = function (input) {
            state.loadingProjectDepth += 1;
            return Promise.resolve(origLoadProject(input)).finally(() => {
                state.loadingProjectDepth = Math.max(0, state.loadingProjectDepth - 1);
                if (state.loadingProjectDepth === 0) {
                    const hasDevice = Boolean(runtime.getDevice && runtime.getDevice().deviceId);
                    const nextScope = (!runtime.isRealtimeMode() && hasDevice) ? 'device' : 'stage';
                    setWorkspaceScope(nextScope, vm);
                }
            });
        };
    }

    runtime.on('PROGRAM_MODE_UPDATE', data => {
        if (state.loadingProjectDepth > 0) {
            return;
        }
        const hasDevice = Boolean(runtime.getDevice && runtime.getDevice().deviceId);
        if (data && data.isRealtimeMode === false && hasDevice) {
            setWorkspaceScope('device', vm);
        } else {
            setWorkspaceScope('stage', vm);
        }
    });

    runtime.on('SCRATCH_EXTENSION_REMOVED', extensionInfo => {
        if (state.loadingProjectDepth > 0) {
            return;
        }
        if (extensionInfo && extensionInfo.deviceId) {
            setWorkspaceScope('stage', vm);
        }
    });

    vm.on('targetsUpdate', ({editingTarget}) => {
        const editingObj = editingTarget ? runtime.getTargetById(editingTarget) : null;
        if (editingObj && !isDeviceTarget(editingObj)) {
            state.lastStageTargetId = editingObj.id;
        }
        if (state.workspaceScope === 'stage' && editingObj && isDeviceTarget(editingObj)) {
            const visibleTarget = findStageOrSpriteTarget(vm);
            if (visibleTarget) {
                vm.setEditingTarget(visibleTarget.id);
            }
        }
    });
};

export {
    DEVICE_TARGET_NAME,
    createEffectiveRealtimeStore,
    deviceTargetHasBlocks,
    ensureDeviceTarget,
    getActiveDeviceDefaultBaud,
    getWorkspaceScope,
    isDeviceTarget,
    patchVmUploadSpriteRuntime,
    setWorkspaceScope,
    subscribeWorkspaceScope
};
