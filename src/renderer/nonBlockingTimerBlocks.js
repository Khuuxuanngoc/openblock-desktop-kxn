/**
 * Built-in non-blocking timer, task control, state machine, and sequence blocks
 * placed in the `Events` category.
 *
 * Registered cleanly as native ScratchBlocks / VM entries before `myBlockAddon` loads so
 * `host.patchBlock(...)` and `host.registerToolboxModifier(...)` can hot-patch them OTA anytime.
 */

import {
    attachAutoNamingWorkspaceListener,
    attachVmLifecycleGuards,
    buildSafeIdentifier,
    cleanCommentLabel,
    collectPythonGlobalNames,
    isMicrobitDevice,
    sanitizeSlug,
    shouldRunVmHat,
    wrapXmlBulkLoader
} from './nonBlockingShared';
import {
    EVENT_AFTER_GOTO_STATE_OPCODE,
    EVENT_CONTROL_SEQ_OPCODE,
    EVENT_CONTROL_SM_OPCODE,
    EVENT_GET_STATE_OPCODE,
    EVENT_GOTO_STATE_OPCODE,
    EVENT_ON_ENTER_STATE_OPCODE,
    EVENT_SEQUENCE_OPCODE,
    EVENT_SEQ_NEXT_STEP_OPCODE,
    EVENT_SEQ_STEP_OPCODE,
    EVENT_SEQ_STEP_UNTIL_OPCODE,
    EVENT_SEQ_WAIT_UNTIL_OPCODE,
    EVENT_SET_SM_STATE_OPCODE,
    EVENT_STATE_ELAPSED_OPCODE,
    EVENT_STATE_MACHINE_OPCODE,
    EVENT_WHEN_STATE_OPCODE,
    STATE_MESSAGES_EN,
    STATE_MESSAGES_VI,
    getStateMachineToolboxSnippet,
    registerNonBlockingStateBlocks
} from './nonBlockingStateBlocks';

const EVENT_GET_MILLIS_OPCODE = 'event_getMillis';
const EVENT_EVERY_MS_OPCODE = 'event_mkeEveryMs';
const EVENT_PAUSE_TASK_OPCODE = 'event_mkePauseTask';
const EVENT_RESUME_TASK_OPCODE = 'event_mkeResumeTask';
const EVENT_RESET_TASK_OPCODE = 'event_mkeResetTask';
const BOOT_TIMESTAMP_MS = Date.now();

const TIMER_MESSAGES_EN = Object.assign({
    EVENT_MKE_GET_MILLIS: 'get millis()',
    EVENT_MKE_EVERY_MS: 'every %1 each %2 ms',
    EVENT_MKE_PAUSE_TASK: 'pause task %1',
    EVENT_MKE_RESUME_TASK: 'resume task %1',
    EVENT_MKE_RESET_TASK: 'reset task %1'
}, STATE_MESSAGES_EN);

const TIMER_MESSAGES_VI = Object.assign({
    EVENT_MKE_GET_MILLIS: 'lấy millis() (ms)',
    EVENT_MKE_EVERY_MS: 'tác vụ %1 mỗi %2 ms',
    EVENT_MKE_PAUSE_TASK: 'tạm dừng tác vụ %1',
    EVENT_MKE_RESUME_TASK: 'tiếp tục tác vụ %1',
    EVENT_MKE_RESET_TASK: 'đặt lại tác vụ %1'
}, STATE_MESSAGES_VI);

const sanitizeTaskSlug = rawName => sanitizeSlug(rawName, 'task1');

const buildSafeTaskIdentifier = (taskName, blockId) => buildSafeIdentifier(taskName, blockId, 'task1');

const ensureArduinoTaskState = (Arduino, rawName) => {
    const slug = sanitizeTaskSlug(rawName);
    const lastVar = `_mkeTaskLast_${slug}`;
    const pausedVar = `_mkeTaskPaused_${slug}`;
    Arduino.includes_.arduino = '#include <Arduino.h>';
    Arduino.definitions_[`mke_task_last_${slug}`] = `unsigned long ${lastVar} = 0;`;
    Arduino.definitions_[`mke_task_paused_${slug}`] = `bool ${pausedVar} = false;`;
    return {
        slug,
        lastVar,
        pausedVar,
        label: cleanCommentLabel(rawName, 'task1')
    };
};

const ensurePythonTaskState = (Py, rawName, microbit) => {
    if (microbit) {
        Py.imports_.microbit = 'from microbit import *';
    } else {
        Py.imports_.time = 'import time';
    }
    const slug = sanitizeTaskSlug(rawName);
    const lastVar = `_mkeTaskLast_${slug}`;
    const pausedVar = `_mkeTaskPaused_${slug}`;
    const nowExpr = microbit ? 'running_time()' : 'time.ticks_ms()';
    Py.variables_[`mke_task_last_${slug}`] = `${lastVar} = ${nowExpr}`;
    Py.variables_[`mke_task_paused_${slug}`] = `${pausedVar} = False`;
    return {
        slug,
        lastVar,
        pausedVar,
        nowExpr,
        label: cleanCommentLabel(rawName, 'task1')
    };
};

const applyTimerTranslations = ScratchBlocks => {
    if (!ScratchBlocks || !ScratchBlocks.ScratchMsgs) {
        return;
    }
    const locales = ScratchBlocks.ScratchMsgs.locales || {};
    locales.en = Object.assign({}, TIMER_MESSAGES_EN, locales.en || {});
    locales.vi = Object.assign({}, TIMER_MESSAGES_VI, locales.vi || {});
    ScratchBlocks.ScratchMsgs.locales = locales;

    const current = String(ScratchBlocks.ScratchMsgs.currentLocale_ || '').toLowerCase();
    const activeMsgs = current.startsWith('vi') ? TIMER_MESSAGES_VI : TIMER_MESSAGES_EN;
    if (ScratchBlocks.Msg) {
        Object.keys(activeMsgs).forEach(key => {
            if (!ScratchBlocks.Msg[key]) {
                ScratchBlocks.Msg[key] = activeMsgs[key];
            }
        });
    }
};

const injectNonBlockingEventsToolbox = xmlString => {
    const src = String(xmlString || '');
    if (!src || (src.includes(EVENT_GET_MILLIS_OPCODE) && src.includes(EVENT_STATE_MACHINE_OPCODE))) {
        return src;
    }
    const eventsIdx = src.indexOf('id="events"');
    if (eventsIdx === -1) {
        return src;
    }
    const closeIdx = src.indexOf('</category>', eventsIdx);
    if (closeIdx === -1) {
        return src;
    }

    const segments = [];
    if (!src.includes(EVENT_GET_MILLIS_OPCODE)) {
        segments.push(
            '        <sep gap="24"/>',
            `        <block type="${EVENT_GET_MILLIS_OPCODE}" id="${EVENT_GET_MILLIS_OPCODE}"/>`,
            `        <block type="${EVENT_EVERY_MS_OPCODE}" id="${EVENT_EVERY_MS_OPCODE}">`,
            '            <value name="INTERVAL">',
            '                <shadow type="math_number">',
            '                    <field name="NUM">1000</field>',
            '                </shadow>',
            '            </value>',
            '        </block>',
            `        <block type="${EVENT_PAUSE_TASK_OPCODE}" id="${EVENT_PAUSE_TASK_OPCODE}"/>`,
            `        <block type="${EVENT_RESUME_TASK_OPCODE}" id="${EVENT_RESUME_TASK_OPCODE}"/>`,
            `        <block type="${EVENT_RESET_TASK_OPCODE}" id="${EVENT_RESET_TASK_OPCODE}"/>`
        );
    }
    if (!src.includes(EVENT_STATE_MACHINE_OPCODE)) {
        segments.push(getStateMachineToolboxSnippet());
    }
    const snippet = segments.join('\n');
    return `${src.slice(0, closeIdx)}${snippet}\n    ${src.slice(closeIdx)}`;
};

const registerTimerBlockDefinitions = ScratchBlocks => {
    const eventCategory = ScratchBlocks.Categories ? ScratchBlocks.Categories.event : 'event';

    if (!ScratchBlocks.Blocks[EVENT_GET_MILLIS_OPCODE]) {
        ScratchBlocks.Blocks[EVENT_GET_MILLIS_OPCODE] = {
            init: function () {
                this.jsonInit({
                    id: EVENT_GET_MILLIS_OPCODE,
                    message0: '%{BKY_EVENT_MKE_GET_MILLIS}',
                    category: eventCategory,
                    extensions: ['colours_event', 'output_number']
                });
            }
        };
    }

    if (!ScratchBlocks.Blocks[EVENT_EVERY_MS_OPCODE]) {
        ScratchBlocks.Blocks[EVENT_EVERY_MS_OPCODE] = {
            init: function () {
                this.jsonInit({
                    id: EVENT_EVERY_MS_OPCODE,
                    message0: '%{BKY_EVENT_MKE_EVERY_MS}',
                    args0: [
                        {type: 'field_input', name: 'TASK_NAME', text: 'task1'},
                        {type: 'input_value', name: 'INTERVAL'}
                    ],
                    category: eventCategory,
                    extensions: ['colours_event', 'shape_hat']
                });
            }
        };
    }

    const statementTasks = [
        {opcode: EVENT_PAUSE_TASK_OPCODE, msg: '%{BKY_EVENT_MKE_PAUSE_TASK}'},
        {opcode: EVENT_RESUME_TASK_OPCODE, msg: '%{BKY_EVENT_MKE_RESUME_TASK}'},
        {opcode: EVENT_RESET_TASK_OPCODE, msg: '%{BKY_EVENT_MKE_RESET_TASK}'}
    ];
    statementTasks.forEach(spec => {
        if (!ScratchBlocks.Blocks[spec.opcode]) {
            ScratchBlocks.Blocks[spec.opcode] = {
                init: function () {
                    this.jsonInit({
                        id: spec.opcode,
                        message0: spec.msg,
                        args0: [{type: 'field_input', name: 'TASK_NAME', text: 'task1'}],
                        category: eventCategory,
                        extensions: ['colours_event', 'shape_statement']
                    });
                }
            };
        }
    });
};

const registerArduinoTimerGenerators = ScratchBlocks => {
    const Arduino = ScratchBlocks.Arduino;
    if (!Arduino) {
        return;
    }
    const readTaskField = block => (
        block && typeof block.getFieldValue === 'function' ? block.getFieldValue('TASK_NAME') : 'task1'
    );

    if (!Arduino[EVENT_GET_MILLIS_OPCODE]) {
        Arduino[EVENT_GET_MILLIS_OPCODE] = () => ['millis()', Arduino.ORDER_ATOMIC];
    }
    if (!Arduino[EVENT_EVERY_MS_OPCODE]) {
        const generateArduinoEveryMs = block => {
            const rawName = readTaskField(block);
            const taskState = ensureArduinoTaskState(Arduino, rawName);
            const msCode = Arduino.valueToCode(block, 'INTERVAL', Arduino.ORDER_NONE) || '1000';
            const fnSuffix = buildSafeTaskIdentifier(rawName, block.id);
            const fnName = `_mkeEveryFn_${fnSuffix}`;
            const indent = Arduino.INDENT || '  ';

            const nextBlock = block && block.nextConnection && block.nextConnection.targetBlock();
            const bodyCode = nextBlock ? String(Arduino.scrub_(block, '') || '') : '';
            const trimmedBody = bodyCode.replace(/\s+$/, '');

            Arduino.customFunctions_[`mke_every_fn_${fnSuffix}`] = trimmedBody ?
                `void ${fnName}() {\n${trimmedBody}\n}\n` :
                `void ${fnName}() {\n}\n`;
            const intervalExpr = `((long)(${msCode}) > 0 ? (unsigned long)(${msCode}) : 0UL)`;
            Arduino.loops_[`mke_every_${fnSuffix}`] = [
                `// Task: ${taskState.label}`,
                `${indent}if (!${taskState.pausedVar} && ` +
                    `millis() - ${taskState.lastVar} >= ${intervalExpr}) {`,
                `${indent}${indent}${taskState.lastVar} = millis();`,
                `${indent}${indent}${fnName}();`,
                `${indent}}`
            ].join('\n');

            return null;
        };
        Arduino[EVENT_EVERY_MS_OPCODE] = generateArduinoEveryMs;
    }
    if (!Arduino[EVENT_PAUSE_TASK_OPCODE]) {
        Arduino[EVENT_PAUSE_TASK_OPCODE] = block => {
            const taskState = ensureArduinoTaskState(Arduino, readTaskField(block));
            return `${taskState.pausedVar} = true;\n`;
        };
    }
    if (!Arduino[EVENT_RESUME_TASK_OPCODE]) {
        Arduino[EVENT_RESUME_TASK_OPCODE] = block => {
            const taskState = ensureArduinoTaskState(Arduino, readTaskField(block));
            return `${taskState.pausedVar} = false;\n`;
        };
    }
    if (!Arduino[EVENT_RESET_TASK_OPCODE]) {
        Arduino[EVENT_RESET_TASK_OPCODE] = block => {
            const taskState = ensureArduinoTaskState(Arduino, readTaskField(block));
            return `${taskState.lastVar} = millis();\n`;
        };
    }
};

const registerPythonTimerGenerators = ScratchBlocks => {
    const Py = ScratchBlocks.Python;
    if (!Py) {
        return;
    }
    const readTaskField = block => (
        block && typeof block.getFieldValue === 'function' ? block.getFieldValue('TASK_NAME') : 'task1'
    );

    if (!Py[EVENT_GET_MILLIS_OPCODE]) {
        Py[EVENT_GET_MILLIS_OPCODE] = () => {
            if (isMicrobitDevice(ScratchBlocks)) {
                Py.imports_.microbit = 'from microbit import *';
                return ['running_time()', Py.ORDER_ATOMIC];
            }
            Py.imports_.time = 'import time';
            return ['time.ticks_ms()', Py.ORDER_ATOMIC];
        };
    }
    if (!Py[EVENT_EVERY_MS_OPCODE]) {
        const generatePythonEveryMs = block => {
            const microbit = isMicrobitDevice(ScratchBlocks);
            const rawName = readTaskField(block);
            const taskState = ensurePythonTaskState(Py, rawName, microbit);
            const msCode = Py.valueToCode(block, 'INTERVAL', Py.ORDER_NONE) || '1000';
            const fnSuffix = buildSafeTaskIdentifier(rawName, block.id);
            const fnName = `_mkeEveryStep_${fnSuffix}`;
            const indent = Py.INDENT || '  ';

            const nextBlock = block && block.nextConnection && block.nextConnection.targetBlock();
            const rawBody = nextBlock ? String(Py.scrub_(block, '') || '') : '';
            const indentedBody = rawBody.trim() ?
                Py.prefixLines(rawBody, indent) :
                `${indent}${indent}pass\n`;

            const globalNames = collectPythonGlobalNames(Py);
            const diffCond = microbit ?
                `(_mkeNow - ${taskState.lastVar}) >= max(0, int(${msCode}))` :
                `time.ticks_diff(_mkeNow, ${taskState.lastVar}) >= max(0, int(${msCode}))`;

            Py.libraries_[`def ${fnName}`] = [
                `# Task: ${taskState.label}`,
                `def ${fnName}():`,
                `${indent}global ${globalNames.join(', ')}`,
                `${indent}if ${taskState.pausedVar}:`,
                `${indent}${indent}return`,
                `${indent}_mkeNow = ${taskState.nowExpr}`,
                `${indent}if ${diffCond}:`,
                `${indent}${indent}${taskState.lastVar} = _mkeNow`,
                indentedBody.replace(/\n$/, '')
            ].join('\n');

            Py.loops_[`mke_every_${fnSuffix}`] = `${fnName}()`;
            return null;
        };
        Py[EVENT_EVERY_MS_OPCODE] = generatePythonEveryMs;
    }
    if (!Py[EVENT_PAUSE_TASK_OPCODE]) {
        Py[EVENT_PAUSE_TASK_OPCODE] = block => {
            const taskState = ensurePythonTaskState(Py, readTaskField(block), isMicrobitDevice(ScratchBlocks));
            return `${taskState.pausedVar} = True\n`;
        };
    }
    if (!Py[EVENT_RESUME_TASK_OPCODE]) {
        Py[EVENT_RESUME_TASK_OPCODE] = block => {
            const taskState = ensurePythonTaskState(Py, readTaskField(block), isMicrobitDevice(ScratchBlocks));
            return `${taskState.pausedVar} = False\n`;
        };
    }
    if (!Py[EVENT_RESET_TASK_OPCODE]) {
        Py[EVENT_RESET_TASK_OPCODE] = block => {
            const taskState = ensurePythonTaskState(Py, readTaskField(block), isMicrobitDevice(ScratchBlocks));
            return `${taskState.lastVar} = ${taskState.nowExpr}\n`;
        };
    }
};

const registerSpriteTimerRuntime = vm => {
    const runtime = vm && vm.runtime;
    if (!runtime) {
        return;
    }
    if (!runtime._mkeEveryTimerMap) {
        runtime._mkeEveryTimerMap = new Map();
    }
    if (!runtime._mkeEveryPausedSet) {
        runtime._mkeEveryPausedSet = new Set();
    }
    attachVmLifecycleGuards(runtime);
    const buildRuntimeTaskKey = (args, util) => {
        const targetId = util && util.target ? util.target.id : 'stage';
        const slug = sanitizeTaskSlug(args && args.TASK_NAME);
        return `${targetId}::${slug}`;
    };

    if (runtime._primitives && !runtime._primitives[EVENT_GET_MILLIS_OPCODE]) {
        runtime._primitives[EVENT_GET_MILLIS_OPCODE] = () => {
            if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
                return Math.round(performance.now());
            }
            return Math.max(0, Date.now() - BOOT_TIMESTAMP_MS);
        };
    }
    if (runtime._hats && !runtime._hats[EVENT_EVERY_MS_OPCODE]) {
        runtime._hats[EVENT_EVERY_MS_OPCODE] = {
            restartExistingThreads: false,
            edgeActivated: true
        };
    }
    if (runtime._primitives && !runtime._primitives[EVENT_EVERY_MS_OPCODE]) {
        runtime._primitives[EVENT_EVERY_MS_OPCODE] = (args, util) => {
            if (!shouldRunVmHat(runtime, util)) {
                return false;
            }
            const key = buildRuntimeTaskKey(args, util);
            if (runtime._mkeEveryPausedSet.has(key)) {
                return false;
            }
            const parsedInterval = Number(args && args.INTERVAL);
            const interval = Number.isFinite(parsedInterval) ? Math.max(20, parsedInterval) : 1000;
            const now = Date.now();
            if (!runtime._mkeEveryTimerMap.has(key)) {
                runtime._mkeEveryTimerMap.set(key, now);
                return false;
            }
            const prev = runtime._mkeEveryTimerMap.get(key);
            if ((now - prev) >= interval) {
                runtime._mkeEveryTimerMap.set(key, now);
                return true;
            }
            return false;
        };
    }
    if (runtime._primitives && !runtime._primitives[EVENT_PAUSE_TASK_OPCODE]) {
        runtime._primitives[EVENT_PAUSE_TASK_OPCODE] = (args, util) => {
            runtime._mkeEveryPausedSet.add(buildRuntimeTaskKey(args, util));
        };
    }
    if (runtime._primitives && !runtime._primitives[EVENT_RESUME_TASK_OPCODE]) {
        runtime._primitives[EVENT_RESUME_TASK_OPCODE] = (args, util) => {
            runtime._mkeEveryPausedSet.delete(buildRuntimeTaskKey(args, util));
        };
    }
    if (runtime._primitives && !runtime._primitives[EVENT_RESET_TASK_OPCODE]) {
        runtime._primitives[EVENT_RESET_TASK_OPCODE] = (args, util) => {
            runtime._mkeEveryTimerMap.set(buildRuntimeTaskKey(args, util), Date.now());
        };
    }
};

/**
 * Register Blockly definitions, Arduino C++ / MicroPython / micro:bit generators,
 * Sprite VM runtime hooks, and workspace auto-naming for all non-blocking Events blocks.
 * @param {object} ScratchBlocks - `openblock-blocks` singleton.
 * @param {?object} [vm] - OpenBlock VM instance (optional in generator-only tests).
 */
const registerNonBlockingTimerBlocks = (ScratchBlocks, vm = null) => {
    if (!ScratchBlocks || !ScratchBlocks.Blocks) {
        return;
    }
    applyTimerTranslations(ScratchBlocks);
    registerTimerBlockDefinitions(ScratchBlocks);
    registerArduinoTimerGenerators(ScratchBlocks);
    registerPythonTimerGenerators(ScratchBlocks);
    registerSpriteTimerRuntime(vm);
    registerNonBlockingStateBlocks(ScratchBlocks, vm);
    wrapXmlBulkLoader(ScratchBlocks);
    if (typeof ScratchBlocks.getMainWorkspace === 'function') {
        const mainWs = ScratchBlocks.getMainWorkspace();
        if (mainWs) {
            attachAutoNamingWorkspaceListener(ScratchBlocks, mainWs);
        }
    }
};

export {
    EVENT_AFTER_GOTO_STATE_OPCODE,
    EVENT_CONTROL_SEQ_OPCODE,
    EVENT_CONTROL_SM_OPCODE,
    EVENT_EVERY_MS_OPCODE,
    EVENT_GET_MILLIS_OPCODE,
    EVENT_GET_STATE_OPCODE,
    EVENT_GOTO_STATE_OPCODE,
    EVENT_ON_ENTER_STATE_OPCODE,
    EVENT_PAUSE_TASK_OPCODE,
    EVENT_RESET_TASK_OPCODE,
    EVENT_RESUME_TASK_OPCODE,
    EVENT_SEQUENCE_OPCODE,
    EVENT_SEQ_NEXT_STEP_OPCODE,
    EVENT_SEQ_STEP_OPCODE,
    EVENT_SEQ_STEP_UNTIL_OPCODE,
    EVENT_SEQ_WAIT_UNTIL_OPCODE,
    EVENT_SET_SM_STATE_OPCODE,
    EVENT_STATE_ELAPSED_OPCODE,
    EVENT_STATE_MACHINE_OPCODE,
    EVENT_WHEN_STATE_OPCODE,
    TIMER_MESSAGES_EN,
    TIMER_MESSAGES_VI,
    attachAutoNamingWorkspaceListener,
    buildSafeTaskIdentifier,
    injectNonBlockingEventsToolbox,
    registerNonBlockingTimerBlocks,
    sanitizeTaskSlug
};
