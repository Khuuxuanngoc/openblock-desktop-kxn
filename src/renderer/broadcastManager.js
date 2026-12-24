import {ipcRenderer} from 'electron';

const RENAME_BROADCAST_ID = '__MKE_RENAME_BROADCAST__';
const DELETE_BROADCAST_ID = '__MKE_DELETE_BROADCAST__';
const CLEANUP_UNUSED_BROADCASTS_ID = '__MKE_CLEANUP_UNUSED_BROADCASTS__';

const getVarId = variable => {
    if (!variable || typeof variable !== 'object') {
        return '';
    }
    if (typeof variable.getId === 'function') {
        return String(variable.getId() || '');
    }
    return String(variable.id_ || variable.id || '');
};

const isViLocale = ScratchBlocks => String(
    (ScratchBlocks && ScratchBlocks.ScratchMsgs && ScratchBlocks.ScratchMsgs.currentLocale_) || ''
).toLowerCase()
    .startsWith('vi');

const resolveTargetWorkspace = field => {
    const rawWs = field && field.sourceBlock_ ? field.sourceBlock_.workspace : null;
    if (!rawWs) {
        return null;
    }
    if (rawWs.isFlyout && rawWs.targetWorkspace) {
        return rawWs.targetWorkspace;
    }
    return rawWs;
};

/**
 * Scan all VM targets (Stage + all Sprites) and return broadcast usage per variable ID.
 * Also counts occurrences on the current Blockly workspace as a fallback when VM is not attached.
 * @param {?object} vm - OpenBlock VM instance.
 * @param {?object} workspace - Blockly main workspace.
 * @returns {{usesById: Map<string, Array.<object>>, allMessages: Array.<object>}} usage map & message list.
 */
const collectBroadcastState = (vm, workspace) => {
    const usesById = new Map();
    const messagesById = new Map();
    const broadcastType = 'broadcast_msg';

    const recordUse = (varId, targetName, blockId) => {
        if (!varId) {
            return;
        }
        if (!usesById.has(varId)) {
            usesById.set(varId, []);
        }
        usesById.get(varId).push({targetName, blockId});
    };

    const targets = vm && vm.runtime && Array.isArray(vm.runtime.targets) ? vm.runtime.targets : [];
    const stage = vm && vm.runtime && typeof vm.runtime.getTargetForStage === 'function' ?
        vm.runtime.getTargetForStage() :
        null;

    if (stage && stage.variables) {
        Object.keys(stage.variables).forEach(varId => {
            const v = stage.variables[varId];
            if (v && v.type === broadcastType) {
                messagesById.set(varId, {id: varId, name: v.name});
            }
        });
    }

    if (workspace && typeof workspace.getVariablesOfType === 'function') {
        workspace.getVariablesOfType(broadcastType).forEach(v => {
            const id = getVarId(v);
            if (id && !messagesById.has(id)) {
                messagesById.set(id, {id, name: v.name});
            }
        });
    }

    if (targets.length > 0) {
        targets.forEach(target => {
            const blocksMap = (target && target.blocks && target.blocks._blocks) || {};
            const targetName = target && typeof target.getName === 'function' ?
                target.getName() :
                ((target && target.sprite && target.sprite.name) || 'Stage');
            Object.keys(blocksMap).forEach(blockId => {
                const block = blocksMap[blockId];
                const field = block && block.fields && block.fields.BROADCAST_OPTION;
                if (field && field.id) {
                    recordUse(field.id, targetName, blockId);
                    if (!messagesById.has(field.id) && field.value) {
                        messagesById.set(field.id, {id: field.id, name: field.value});
                    }
                }
            });
        });
    } else if (workspace && typeof workspace.getAllBlocks === 'function') {
        workspace.getAllBlocks(false).forEach(block => {
            if (!block || typeof block.getField !== 'function') {
                return;
            }
            const field = block.getField('BROADCAST_OPTION');
            if (field && field.variable_) {
                recordUse(getVarId(field.variable_), 'Workspace', block.id);
            }
        });
    }

    return {
        usesById,
        allMessages: Array.from(messagesById.values())
    };
};

const showAlert = (ScratchBlocks, title, message) => {
    if (ScratchBlocks && typeof ScratchBlocks.alert === 'function') {
        ScratchBlocks.alert(message);
        return Promise.resolve();
    }
    return ipcRenderer.invoke('app:show-message-box', {
        type: 'warning',
        title,
        message
    }).catch(() => {});
};

const showConfirm = async (title, message, detail, okLabel, cancelLabel) => {
    try {
        const res = await ipcRenderer.invoke('app:show-message-box', {
            type: 'question',
            title,
            message,
            detail,
            buttons: [okLabel, cancelLabel],
            defaultId: 0
        });
        return Boolean(res && res.ok && res.response === 0);
    } catch (err) {
        return false;
    }
};

const patchVmBroadcastRenameSync = vm => {
    const runtime = vm && vm.runtime;
    if (!runtime || typeof runtime.getTargetForStage !== 'function') {
        return;
    }
    const stage = runtime.getTargetForStage();
    const BlocksProto = stage && stage.blocks ? Object.getPrototypeOf(stage.blocks) : null;
    if (!BlocksProto || typeof BlocksProto.updateBlocksAfterVarRename !== 'function' ||
        BlocksProto.__mkeBroadcastRenamePatched) {
        return;
    }
    BlocksProto.__mkeBroadcastRenamePatched = true;
    const origUpdateAfterRename = BlocksProto.updateBlocksAfterVarRename;
    BlocksProto.updateBlocksAfterVarRename = function (varId, newName) {
        origUpdateAfterRename.call(this, varId, newName);
        const blocks = this._blocks || {};
        Object.keys(blocks).forEach(blockId => {
            const block = blocks[blockId];
            const bField = block && block.fields && block.fields.BROADCAST_OPTION;
            if (bField && bField.id === varId) {
                bField.value = newName;
            }
        });
    };
};

const deleteBroadcastVariableSafely = (ScratchBlocks, vm, workspace, varId) => {
    const broadcastType = ScratchBlocks.BROADCAST_MESSAGE_VARIABLE_TYPE;
    const wsVar = workspace && typeof workspace.getVariableById === 'function' ?
        workspace.getVariableById(varId) :
        null;
    if (wsVar && typeof workspace.deleteVariableById === 'function') {
        workspace.deleteVariableById(varId);
    } else {
        const stage = vm && vm.runtime && typeof vm.runtime.getTargetForStage === 'function' ?
            vm.runtime.getTargetForStage() :
            null;
        if (stage && typeof stage.deleteVariable === 'function') {
            stage.deleteVariable(varId);
        }
        if (workspace && typeof workspace.getPotentialVariableMap === 'function') {
            const potentialMap = workspace.getPotentialVariableMap();
            const potVar = potentialMap && typeof potentialMap.getVariableById === 'function' ?
                potentialMap.getVariableById(varId) :
                null;
            if (potVar && typeof potentialMap.deleteVariable === 'function') {
                potentialMap.deleteVariable(potVar);
            }
        }
    }
    if (workspace && typeof workspace.refreshToolboxSelection_ === 'function') {
        workspace.refreshToolboxSelection_();
    }
    return broadcastType;
};

const handleRenameBroadcast = (field, ScratchBlocks, vm, workspace) => {
    const isVi = isViLocale(ScratchBlocks);
    const currentVar = field && field.variable_;
    if (!currentVar || !workspace) {
        return;
    }
    const varId = getVarId(currentVar);
    const currentName = String(currentVar.name || '');
    const modalTitle = isVi ? 'Đổi tên tin nhắn' : 'Rename message';
    const promptMsg = isVi ?
        `Đổi tên tin nhắn "${currentName}" thành:` :
        `Rename "${currentName}" message to:`;

    if (typeof ScratchBlocks.prompt !== 'function') {
        return;
    }

    ScratchBlocks.prompt(promptMsg, currentName, newInput => {
        const trimmed = String(newInput === null || typeof newInput === 'undefined' ? '' : newInput).trim();
        if (!trimmed || trimmed === currentName) {
            return;
        }
        const {allMessages} = collectBroadcastState(vm, workspace);
        const lowerTarget = trimmed.toLowerCase();
        const conflict = allMessages.find(m => m.id !== varId && String(m.name || '').toLowerCase() === lowerTarget);
        if (conflict) {
            showAlert(
                ScratchBlocks,
                modalTitle,
                isVi ?
                    `Tên "${trimmed}" đã tồn tại (${conflict.name}). Vui lòng chọn tên khác để tránh gộp nhầm ID.` :
                    `Message "${trimmed}" already exists (${conflict.name}). Please choose a different name.`
            );
            return;
        }

        const targetVar = typeof workspace.getVariableById === 'function' ?
            workspace.getVariableById(varId) :
            null;
        if (targetVar && typeof workspace.renameVariableById === 'function') {
            workspace.renameVariableById(varId, trimmed);
        } else {
            const stage = vm && vm.runtime && typeof vm.runtime.getTargetForStage === 'function' ?
                vm.runtime.getTargetForStage() :
                null;
            if (stage && typeof stage.renameVariable === 'function') {
                stage.renameVariable(varId, trimmed);
            }
            if (vm && vm.runtime && Array.isArray(vm.runtime.targets)) {
                vm.runtime.targets.forEach(t => {
                    if (t && t.blocks && typeof t.blocks.updateBlocksAfterVarRename === 'function') {
                        t.blocks.updateBlocksAfterVarRename(varId, trimmed);
                    }
                });
            }
            if (vm && typeof vm.refreshWorkspace === 'function') {
                vm.refreshWorkspace();
            }
        }
    }, modalTitle, ScratchBlocks.BROADCAST_MESSAGE_VARIABLE_TYPE);
};

const handleDeleteCurrentBroadcast = async (field, ScratchBlocks, vm, workspace) => {
    const isVi = isViLocale(ScratchBlocks);
    const currentVar = field && field.variable_;
    if (!currentVar || !workspace) {
        return;
    }
    const varId = getVarId(currentVar);
    const currentName = String(currentVar.name || '');
    const defaultName = (ScratchBlocks.Msg && ScratchBlocks.Msg.DEFAULT_BROADCAST_MESSAGE_NAME) || 'message1';
    const title = isVi ? 'Xóa tin nhắn' : 'Delete message';

    if (currentName === defaultName) {
        await showAlert(
            ScratchBlocks,
            title,
            isVi ?
                `Không thể xóa tin nhắn mặc định "${defaultName}".` :
                `Cannot delete the default message "${defaultName}".`
        );
        return;
    }

    const {usesById} = collectBroadcastState(vm, workspace);
    const allUses = usesById.get(varId) || [];
    const sourceBlockId = field.sourceBlock_ && !field.sourceBlock_.isInFlyout ? field.sourceBlock_.id : null;
    const otherUses = allUses.filter(u => !sourceBlockId || u.blockId !== sourceBlockId);

    if (otherUses.length > 0) {
        const spriteNames = Array.from(new Set(otherUses.map(u => u.targetName).filter(Boolean))).join(', ');
        await showAlert(
            ScratchBlocks,
            title,
            isVi ?
                `Không thể xóa "${currentName}" vì đang được dùng bởi ${allUses.length} khối (${spriteNames}). ` +
                'Hãy đổi hoặc xóa các khối đó trước.' :
                `Cannot delete "${currentName}" because it is used by ${allUses.length} block(s) in: ${spriteNames}. ` +
                'Please change or remove those blocks first.'
        );
        return;
    }

    const confirmed = await showConfirm(
        title,
        isVi ?
            `Xóa tin nhắn "${currentName}"?` :
            `Delete message "${currentName}"?`,
        isVi ?
            'Khối hiện tại sẽ được chuyển về tin nhắn mặc định (không làm mất khối lệnh).' :
            'The current block will safely switch back to the default message without removing any blocks.',
        isVi ? 'Xóa' : 'Delete',
        isVi ? 'Hủy' : 'Cancel'
    );
    if (!confirmed) {
        return;
    }

    if (sourceBlockId && field.sourceBlock_ && !field.sourceBlock_.isInFlyout) {
        const broadcastType = ScratchBlocks.BROADCAST_MESSAGE_VARIABLE_TYPE;
        let fallbackVar = typeof workspace.getVariable === 'function' ?
            workspace.getVariable(defaultName, broadcastType) :
            null;
        if (!fallbackVar && typeof workspace.createVariable === 'function') {
            fallbackVar = workspace.createVariable(defaultName, broadcastType);
        }
        if (fallbackVar) {
            field.setValue(getVarId(fallbackVar));
        }
    }

    deleteBroadcastVariableSafely(ScratchBlocks, vm, workspace, varId);
};

const handleCleanupUnusedBroadcasts = async (ScratchBlocks, vm, workspace) => {
    const isVi = isViLocale(ScratchBlocks);
    const defaultName = (ScratchBlocks.Msg && ScratchBlocks.Msg.DEFAULT_BROADCAST_MESSAGE_NAME) || 'message1';
    const title = isVi ? 'Dọn tin nhắn không dùng' : 'Delete unused messages';
    const {usesById, allMessages} = collectBroadcastState(vm, workspace);

    const unused = allMessages.filter(msg => {
        if (String(msg.name || '') === defaultName) {
            return false;
        }
        const uses = usesById.get(msg.id) || [];
        return uses.length === 0;
    });

    if (unused.length === 0) {
        await showAlert(
            ScratchBlocks,
            title,
            isVi ?
                'Không có tin nhắn thừa nào (tất cả đều đang được dùng).' :
                'No unused broadcast messages found.'
        );
        return;
    }

    const namesPreview = unused.map(m => m.name).join(', ');
    const confirmed = await showConfirm(
        title,
        isVi ?
            `Xóa ${unused.length} tin nhắn không còn khối nào sử dụng?` :
            `Delete ${unused.length} unused message(s)?`,
        namesPreview,
        isVi ? 'Xóa hết' : 'Delete all',
        isVi ? 'Hủy' : 'Cancel'
    );
    if (!confirmed) {
        return;
    }

    unused.forEach(msg => {
        deleteBroadcastVariableSafely(ScratchBlocks, vm, workspace, msg.id);
    });
};

/**
 * Patch `ScratchBlocks.FieldVariable` & `vm` so Broadcast (`when I receive` / `broadcast`) dropdowns
 * include safe **Rename** (synced across all Sprites/Stage without duplicates) and safe **Delete**
 * (only when unused or safely reverting the single current block without deleting user code).
 * @param {object} ScratchBlocks - live Blockly / ScratchBlocks singleton.
 * @param {?object} vm - OpenBlock VM instance.
 */
const patchBroadcastMessageMenu = (ScratchBlocks, vm) => {
    if (!ScratchBlocks || !ScratchBlocks.FieldVariable) {
        return;
    }
    patchVmBroadcastRenameSync(vm);
    if (ScratchBlocks.FieldVariable.__mkeBroadcastMenuPatched) {
        ScratchBlocks.FieldVariable.__mkeActiveVm = vm || ScratchBlocks.FieldVariable.__mkeActiveVm;
        return;
    }
    ScratchBlocks.FieldVariable.__mkeBroadcastMenuPatched = true;
    ScratchBlocks.FieldVariable.__mkeActiveVm = vm;

    const appendBroadcastOptions = (field, options) => {
        if (!field || !Array.isArray(options) ||
            field.defaultType_ !== ScratchBlocks.BROADCAST_MESSAGE_VARIABLE_TYPE) {
            return options;
        }
        const alreadyAdded = options.some(opt => Array.isArray(opt) && opt[1] === RENAME_BROADCAST_ID);
        if (alreadyAdded) {
            return options;
        }

        const isVi = isViLocale(ScratchBlocks);
        const currentName = field.variable_ ? String(field.variable_.name || field.getText()) : field.getText();
        const defaultName = (ScratchBlocks.Msg && ScratchBlocks.Msg.DEFAULT_BROADCAST_MESSAGE_NAME) || 'message1';
        const workspace = resolveTargetWorkspace(field);
        const activeVm = ScratchBlocks.FieldVariable.__mkeActiveVm;
        const {usesById, allMessages} = collectBroadcastState(activeVm, workspace);

        const nextOptions = options.slice();
        nextOptions.push([
            isVi ? `Đổi tên "${currentName}"...` : `Rename "${currentName}"...`,
            RENAME_BROADCAST_ID
        ]);

        if (currentName !== defaultName) {
            nextOptions.push([
                isVi ? `Xóa "${currentName}"...` : `Delete "${currentName}"...`,
                DELETE_BROADCAST_ID
            ]);
        }

        const unusedCount = allMessages.filter(msg => {
            if (String(msg.name || '') === defaultName) {
                return false;
            }
            const uses = usesById.get(msg.id) || [];
            return uses.length === 0;
        }).length;

        if (unusedCount > 0) {
            nextOptions.push([
                isVi ? `Dọn tin nhắn không dùng (${unusedCount})` : `Delete unused messages (${unusedCount})`,
                CLEANUP_UNUSED_BROADCASTS_ID
            ]);
        }

        return nextOptions;
    };

    const origDropdownCreate = ScratchBlocks.FieldVariable.dropdownCreate;
    ScratchBlocks.FieldVariable.dropdownCreate = function (...args) {
        const opts = origDropdownCreate.apply(this, args);
        return appendBroadcastOptions(this, opts);
    };

    const origGetOptions = ScratchBlocks.FieldVariable.prototype.getOptions;
    ScratchBlocks.FieldVariable.prototype.getOptions = function (...args) {
        const opts = typeof origGetOptions === 'function' ?
            origGetOptions.apply(this, args) :
            ScratchBlocks.FieldVariable.dropdownCreate.call(this);
        return appendBroadcastOptions(this, opts);
    };

    const origOnItemSelected = ScratchBlocks.FieldVariable.prototype.onItemSelected;
    ScratchBlocks.FieldVariable.prototype.onItemSelected = function (menu, menuItem) {
        const id = menuItem && typeof menuItem.getValue === 'function' ? menuItem.getValue() : null;
        if (this.defaultType_ === ScratchBlocks.BROADCAST_MESSAGE_VARIABLE_TYPE && (
            id === RENAME_BROADCAST_ID ||
            id === DELETE_BROADCAST_ID ||
            id === CLEANUP_UNUSED_BROADCASTS_ID
        )) {
            const workspace = resolveTargetWorkspace(this);
            const activeVm = ScratchBlocks.FieldVariable.__mkeActiveVm;
            if (id === RENAME_BROADCAST_ID) {
                handleRenameBroadcast(this, ScratchBlocks, activeVm, workspace);
                return;
            }
            if (id === DELETE_BROADCAST_ID) {
                handleDeleteCurrentBroadcast(this, ScratchBlocks, activeVm, workspace);
                return;
            }
            handleCleanupUnusedBroadcasts(ScratchBlocks, activeVm, workspace);
            return;
        }
        return origOnItemSelected.call(this, menu, menuItem);
    };
};

export {
    CLEANUP_UNUSED_BROADCASTS_ID,
    DELETE_BROADCAST_ID,
    RENAME_BROADCAST_ID,
    collectBroadcastState,
    patchBroadcastMessageMenu
};
