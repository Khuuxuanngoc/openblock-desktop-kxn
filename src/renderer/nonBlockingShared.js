/**
 * Shared utilities for built-in non-blocking timer, task control, state machine,
 * and sequence blocks across Arduino C++, MicroPython/micro:bit, and Sprite VM.
 */

const hashBlockId = rawId => {
    const str = String(rawId || 'block');
    let hash = 2166136261;
    for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36)
        .padStart(6, '0')
        .slice(0, 6);
};

const sanitizeSlug = (rawName, fallback = 'item1') => {
    const cleaned = String(rawName || '')
        .trim()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .replace(/[^a-zA-Z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 24);
    return cleaned || fallback;
};

const buildSafeIdentifier = (rawName, blockId, fallback = 'item1') =>
    `${sanitizeSlug(rawName, fallback)}_${hashBlockId(blockId)}`;

const cleanCommentLabel = (rawName, fallback = 'item1') => String(rawName || fallback)
    .replace(/[\r\n*/]+/g, ' ')
    .trim() || fallback;

const parseIntState = (rawVal, fallback = 1) => {
    if (typeof rawVal === 'number') {
        return Number.isFinite(rawVal) ? Math.trunc(rawVal) : fallback;
    }
    const parsed = Number(String(rawVal || '').trim());
    return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
};

const isMicrobitDevice = Blockly => Boolean(
    Blockly &&
    Blockly.Device &&
    typeof Blockly.Device.getDeviceType === 'function' &&
    Blockly.Device.getDeviceType() === 'microbit'
);

const collectPythonGlobalNames = Py => {
    const names = [];
    Object.keys((Py && Py.variables_) || {}).forEach(vKey => {
        const decl = String(Py.variables_[vKey] || '');
        const eqIdx = decl.indexOf('=');
        if (eqIdx > 0) {
            const varName = decl.slice(0, eqIdx).trim();
            if (varName && !names.includes(varName)) {
                names.push(varName);
            }
        }
    });
    return names;
};

const getNextChainBlock = block => {
    if (!block) {
        return null;
    }
    if (typeof block.getNextBlock === 'function') {
        return block.getNextBlock();
    }
    return block.nextConnection && typeof block.nextConnection.targetBlock === 'function' ?
        block.nextConnection.targetBlock() :
        null;
};

const getParentChainStep = block => {
    if (!block) {
        return null;
    }
    if (typeof block.getSurroundParent === 'function') {
        const surround = block.getSurroundParent();
        if (surround) {
            return surround;
        }
    }
    if (block.previousConnection && typeof block.previousConnection.targetBlock === 'function') {
        const prev = block.previousConnection.targetBlock();
        if (prev) {
            return prev;
        }
    }
    if (typeof block.getParent === 'function') {
        return block.getParent();
    }
    return block.parentBlock_ || null;
};

const findEnclosingBlock = (block, opcodes) => {
    const opcodeSet = new Set(Array.isArray(opcodes) ? opcodes : [opcodes]);
    const visited = new Set();
    let cur = getParentChainStep(block);
    while (cur && !visited.has(cur)) {
        visited.add(cur);
        if (opcodeSet.has(cur.type)) {
            return cur;
        }
        cur = getParentChainStep(cur);
    }
    return null;
};

const findVmEnclosingTopBlock = util => {
    const target = util && util.target;
    const thread = util && util.thread;
    if (!target || !target.blocks || !thread || !thread.topBlock) {
        return null;
    }
    if (typeof target.blocks.getBlock === 'function') {
        return target.blocks.getBlock(thread.topBlock) || null;
    }
    return target.blocks._blocks ? (target.blocks._blocks[thread.topBlock] || null) : null;
};

const DEVICE_TARGET_NAME = '__mkeblock_device__';

const isVmDeviceTarget = target => {
    if (!target || target.isStage) {
        return false;
    }
    const name = (target.sprite && target.sprite.name) || target.name;
    return name === DEVICE_TARGET_NAME;
};

const attachVmLifecycleGuards = runtime => {
    if (!runtime || runtime._mkeLifecycleAttached) {
        return;
    }
    runtime._mkeLifecycleAttached = true;
    runtime._mkeSpriteLoopActive = typeof runtime.on !== 'function';
    if (typeof runtime.on === 'function') {
        runtime.on('PROJECT_START', () => {
            runtime._mkeSpriteLoopActive = true;
            if (runtime._mkeEveryTimerMap) {
                runtime._mkeEveryTimerMap.clear();
            }
            if (runtime._mkeEveryPausedSet) {
                runtime._mkeEveryPausedSet.clear();
            }
            if (runtime._mkeSmMap) {
                runtime._mkeSmMap.clear();
            }
            if (runtime._mkeSeqMap) {
                runtime._mkeSeqMap.clear();
            }
        });
        runtime.on('PROJECT_STOP_ALL', () => {
            runtime._mkeSpriteLoopActive = false;
            if (runtime._mkeEveryTimerMap) {
                runtime._mkeEveryTimerMap.clear();
            }
            if (runtime._mkeEveryPausedSet) {
                runtime._mkeEveryPausedSet.clear();
            }
            if (runtime._mkeSmMap) {
                runtime._mkeSmMap.clear();
            }
            if (runtime._mkeSeqMap) {
                runtime._mkeSeqMap.clear();
            }
        });
    }
};

const shouldRunVmHat = (runtime, util) => {
    if (!runtime || isVmDeviceTarget(util && util.target)) {
        return false;
    }
    const isStackClick = Boolean(util && util.thread && util.thread.stackClick);
    if (!isStackClick && !runtime._mkeSpriteLoopActive) {
        return false;
    }
    return true;
};

const clearEdgeActivatedCache = util => {
    const target = util && util.target;
    const thread = util && util.thread;
    const blockId = thread && typeof thread.peekStack === 'function' ?
        thread.peekStack() : (thread && thread.topBlock);
    if (target && target._edgeActivatedHatValues && blockId) {
        delete target._edgeActivatedHatValues[blockId];
    }
};

const readVmFieldValue = (block, fieldName, fallback = '') => {
    const field = block && block.fields && block.fields[fieldName];
    if (field && typeof field.value !== 'undefined') {
        return field.value;
    }
    return fallback;
};

const AUTO_NAME_BLOCK_SPECS = {
    event_mkeEveryMs: {field: 'TASK_NAME', basePrefix: 'task', defaultName: 'task1'},
    event_mkeStateMachine: {field: 'SM_NAME', basePrefix: 'sm', defaultName: 'sm1'},
    event_mkeSequence: {field: 'SEQ_NAME', basePrefix: 'seq', defaultName: 'seq1'}
};

let bulkXmlLoadDepth = 0;

const wrapXmlBulkLoader = ScratchBlocks => {
    const xmlApi = ScratchBlocks && ScratchBlocks.Xml;
    if (!xmlApi || xmlApi.__mkeBulkLoadWrapped) {
        return;
    }
    if (typeof xmlApi.clearWorkspaceAndLoadFromXml === 'function') {
        const origClearLoad = xmlApi.clearWorkspaceAndLoadFromXml;
        xmlApi.clearWorkspaceAndLoadFromXml = function (...args) {
            bulkXmlLoadDepth++;
            try {
                return origClearLoad.apply(this, args);
            } finally {
                bulkXmlLoadDepth = Math.max(0, bulkXmlLoadDepth - 1);
            }
        };
    }
    xmlApi.__mkeBulkLoadWrapped = true;
};

const buildAutoIncrementName = (workspace, blockType, fieldName, basePrefix, excludeBlockId = null) => {
    const used = new Set();
    const blocks = workspace && typeof workspace.getTopBlocks === 'function' ?
        workspace.getTopBlocks(false) :
        [];
    blocks.forEach(b => {
        if (!b || b.type !== blockType || (excludeBlockId && b.id === excludeBlockId)) {
            return;
        }
        const val = typeof b.getFieldValue === 'function' ? String(b.getFieldValue(fieldName) || '').trim() : '';
        if (val) {
            used.add(val.toLowerCase());
        }
    });
    let idx = 1;
    while (used.has(`${basePrefix}${idx}`.toLowerCase())) {
        idx++;
    }
    return `${basePrefix}${idx}`;
};

const attachAutoNamingWorkspaceListener = (ScratchBlocks, workspace) => {
    if (!ScratchBlocks || !workspace || workspace.isFlyout || workspace.__mkeAutoNameAttached) {
        return;
    }
    if (typeof workspace.addChangeListener !== 'function') {
        return;
    }
    wrapXmlBulkLoader(ScratchBlocks);
    workspace.__mkeAutoNameAttached = true;

    const createEventType = (
        ScratchBlocks.Events && (ScratchBlocks.Events.BLOCK_CREATE || ScratchBlocks.Events.CREATE)
    ) || 'create';

    workspace.addChangeListener(event => {
        if (!event || event.type !== createEventType || bulkXmlLoadDepth > 0) {
            return;
        }
        if (event.recordUndo === false) {
            return;
        }
        const ids = Array.isArray(event.ids) ? event.ids : (event.blockId ? [event.blockId] : []);
        if (ids.length === 0) {
            return;
        }
        const eventsApi = ScratchBlocks.Events;
        const prevGroup = eventsApi && typeof eventsApi.getGroup === 'function' ? eventsApi.getGroup() : '';
        const targetGroup = event.group || prevGroup;
        const shouldSetGroup = Boolean(eventsApi && typeof eventsApi.setGroup === 'function' && targetGroup);
        if (shouldSetGroup) {
            eventsApi.setGroup(targetGroup);
        }
        try {
            ids.forEach(id => {
                const block = typeof workspace.getBlockById === 'function' ? workspace.getBlockById(id) : null;
                if (!block || (typeof block.isInsertionMarker === 'function' && block.isInsertionMarker())) {
                    return;
                }
                const spec = AUTO_NAME_BLOCK_SPECS[block.type];
                if (!spec || typeof block.getFieldValue !== 'function' || typeof block.setFieldValue !== 'function') {
                    return;
                }
                const currentVal = String(block.getFieldValue(spec.field) || '').trim();
                if (currentVal !== spec.defaultName) {
                    return;
                }
                const nextName = buildAutoIncrementName(
                    workspace,
                    block.type,
                    spec.field,
                    spec.basePrefix,
                    block.id
                );
                if (nextName && nextName !== currentVal) {
                    block.setFieldValue(nextName, spec.field);
                }
            });
        } finally {
            if (shouldSetGroup) {
                eventsApi.setGroup(prevGroup);
            }
        }
    });
};

export {
    AUTO_NAME_BLOCK_SPECS,
    DEVICE_TARGET_NAME,
    attachAutoNamingWorkspaceListener,
    attachVmLifecycleGuards,
    buildAutoIncrementName,
    buildSafeIdentifier,
    cleanCommentLabel,
    clearEdgeActivatedCache,
    collectPythonGlobalNames,
    findEnclosingBlock,
    findVmEnclosingTopBlock,
    getNextChainBlock,
    hashBlockId,
    isMicrobitDevice,
    isVmDeviceTarget,
    parseIntState,
    readVmFieldValue,
    sanitizeSlug,
    shouldRunVmHat,
    wrapXmlBulkLoader
};
