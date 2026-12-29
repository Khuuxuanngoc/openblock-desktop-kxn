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

const wrapEventDisableSafeMethod = (ScratchBlocks, hostObj, methodName) => {
    if (!hostObj || typeof hostObj[methodName] !== 'function' ||
        hostObj[methodName].__mkeEventDisableSafe) {
        return;
    }
    const origFn = hostObj[methodName];
    const wrapped = function (...args) {
        const events = ScratchBlocks && ScratchBlocks.Events;
        const prevDisabled = events && typeof events.disabled_ === 'number' ?
            events.disabled_ :
            0;
        try {
            // eslint-disable-next-line no-invalid-this
            return origFn.apply(this, args);
        } finally {
            if (events && typeof events.disabled_ === 'number' && events.disabled_ > prevDisabled) {
                events.disabled_ = prevDisabled;
            }
        }
    };
    wrapped.__mkeEventDisableSafe = true;
    hostObj[methodName] = wrapped;
};

const wrapXmlBulkLoader = ScratchBlocks => {
    if (ScratchBlocks && !ScratchBlocks.__mkeEventSafetyWrapped) {
        wrapEventDisableSafeMethod(ScratchBlocks, ScratchBlocks.Events, 'disableOrphans');
        wrapEventDisableSafeMethod(
            ScratchBlocks,
            ScratchBlocks.InsertionMarkerManager && ScratchBlocks.InsertionMarkerManager.prototype,
            'update'
        );
        wrapEventDisableSafeMethod(
            ScratchBlocks,
            ScratchBlocks.InsertionMarkerManager && ScratchBlocks.InsertionMarkerManager.prototype,
            'applyConnections'
        );
        wrapEventDisableSafeMethod(
            ScratchBlocks,
            ScratchBlocks.WorkspaceCommentSvg && ScratchBlocks.WorkspaceCommentSvg.prototype,
            'dispose'
        );
        wrapEventDisableSafeMethod(
            ScratchBlocks,
            ScratchBlocks.WorkspaceCommentSvg && ScratchBlocks.WorkspaceCommentSvg.prototype,
            'resizeMouseMove_'
        );
        ScratchBlocks.__mkeEventSafetyWrapped = true;
    }
    const xmlApi = ScratchBlocks && ScratchBlocks.Xml;
    if (!xmlApi || xmlApi.__mkeBulkLoadWrapped) {
        return;
    }
    if (typeof xmlApi.clearWorkspaceAndLoadFromXml === 'function') {
        const origClearLoad = xmlApi.clearWorkspaceAndLoadFromXml;
        xmlApi.clearWorkspaceAndLoadFromXml = function (...args) {
            const workspace = args[1];
            const events = ScratchBlocks && ScratchBlocks.Events;
            if (bulkXmlLoadDepth === 0 && events && typeof events.disabled_ === 'number' && events.disabled_ > 0) {
                // Recover from any prior unguarded Blockly.Events.disable() leak across File -> New or Load.
                events.disabled_ = 0;
            }
            const entryDisabled = events && typeof events.disabled_ === 'number' ?
                events.disabled_ :
                0;
            bulkXmlLoadDepth++;
            try {
                return origClearLoad.apply(this, args);
            } finally {
                bulkXmlLoadDepth = Math.max(0, bulkXmlLoadDepth - 1);
                if (events && typeof events.disabled_ === 'number' && events.disabled_ !== entryDisabled) {
                    events.disabled_ = entryDisabled;
                }
                if (workspace) {
                    if (typeof workspace.setResizesEnabled === 'function') {
                        workspace.setResizesEnabled(true);
                    }
                    if (typeof workspace.setToolboxRefreshEnabled === 'function') {
                        workspace.setToolboxRefreshEnabled(true);
                    }
                }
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

const generateSafeNonBlockingWaitArduino = (Arduino, block) => {
    if (!Arduino || !block) {
        return '';
    }
    Arduino.includes_.arduino = '#include <Arduino.h>';
    Arduino.definitions_.mke_wait = [
        'void repeat(void);',
        'bool _mkeInRepeat = false;',
        'void _mkeWait(float sec) {',
        '  unsigned long ms = (sec > 0.0f) ? (unsigned long)(sec * 1000.0f + 0.5f) : 0UL;',
        '  if (_mkeInRepeat) {',
        '    if (ms > 0UL) delay(ms);',
        '    return;',
        '  }',
        '  _mkeInRepeat = true;',
        '  unsigned long start = millis();',
        '  while (millis() - start < ms) {',
        '    repeat();',
        '    delay(1);',
        '  }',
        '  _mkeInRepeat = false;',
        '}'
    ].join('\n');
    const sec = Arduino.valueToCode(block, 'DURATION', Arduino.ORDER_NONE) || '1';
    return `_mkeWait(${sec});\n`;
};

const generateSafeNonBlockingWaitPython = (Py, block, Blockly) => {
    if (!Py || !block) {
        return '';
    }
    const useMicrobit = isMicrobitDevice(Blockly) || Boolean(Py.imports_ && Py.imports_.microbit);
    if (useMicrobit) {
        Py.imports_.microbit = 'from microbit import *';
        Py.customFunctions_.mke_wait = [
            '_mkeInRepeat = False',
            'def _mkeWait(sec):',
            '    global _mkeInRepeat',
            '    ms = int(float(sec) * 1000)',
            '    if ms <= 0:',
            '        return',
            '    if _mkeInRepeat:',
            '        sleep(ms)',
            '        return',
            '    _mkeInRepeat = True',
            '    try:',
            '        start = running_time()',
            '        while running_time() - start < ms:',
            '            sleep(1)',
            '            repeat()',
            '    finally:',
            '        _mkeInRepeat = False'
        ].join('\n');
    } else {
        Py.imports_.time = 'import time';
        Py.customFunctions_.mke_wait = [
            '_mkeInRepeat = False',
            'def _mkeWait(sec):',
            '    global _mkeInRepeat',
            '    ms = int(float(sec) * 1000)',
            '    if ms <= 0:',
            '        return',
            '    if _mkeInRepeat:',
            '        time.sleep_ms(ms)',
            '        return',
            '    _mkeInRepeat = True',
            '    try:',
            '        start = time.ticks_ms()',
            '        while time.ticks_diff(time.ticks_ms(), start) < ms:',
            '            time.sleep_ms(1)',
            '            repeat()',
            '    finally:',
            '        _mkeInRepeat = False'
        ].join('\n');
    }
    const sec = Py.valueToCode(block, 'DURATION', Py.ORDER_NONE) || '1';
    return `_mkeWait(${sec})\n`;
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
    generateSafeNonBlockingWaitArduino,
    generateSafeNonBlockingWaitPython,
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
