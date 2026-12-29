/**
 * Built-in non-blocking State Machine (Set A + B) and Sequence (Set C) blocks in `Events`.
 * Supports Arduino C++, MicroPython (ESP32/RP2040), BBC micro:bit, and Sprite VM,
 * while remaining hot-patchable via `myBlockAddon`.
 */

import {
    attachVmLifecycleGuards,
    buildSafeIdentifier,
    cleanCommentLabel,
    clearEdgeActivatedCache,
    collectPythonGlobalNames,
    findEnclosingBlock,
    findVmEnclosingTopBlock,
    getNextChainBlock,
    isMicrobitDevice,
    parseIntState,
    readVmFieldValue,
    sanitizeSlug,
    shouldRunVmHat
} from './nonBlockingShared';

const EVENT_STATE_MACHINE_OPCODE = 'event_mkeStateMachine';
const EVENT_WHEN_STATE_OPCODE = 'event_mkeWhenState';
const EVENT_ON_ENTER_STATE_OPCODE = 'event_mkeOnEnterState';
const EVENT_AFTER_GOTO_STATE_OPCODE = 'event_mkeAfterGoToState';
const EVENT_GOTO_STATE_OPCODE = 'event_mkeGoToState';
const EVENT_GET_STATE_OPCODE = 'event_mkeGetState';
const EVENT_STATE_ELAPSED_OPCODE = 'event_mkeStateElapsed';
const EVENT_SET_SM_STATE_OPCODE = 'event_mkeSetSmState';
const EVENT_CONTROL_SM_OPCODE = 'event_mkeControlSm';

const EVENT_SEQUENCE_OPCODE = 'event_mkeSequence';
const EVENT_SEQ_STEP_OPCODE = 'event_mkeSeqStep';
const EVENT_SEQ_WAIT_UNTIL_OPCODE = 'event_mkeSeqWaitUntil';
const EVENT_SEQ_STEP_UNTIL_OPCODE = 'event_mkeSeqStepUntil';
const EVENT_SEQ_NEXT_STEP_OPCODE = 'event_mkeSeqNextStep';
const EVENT_CONTROL_SEQ_OPCODE = 'event_mkeControlSeq';

const STATE_MESSAGES_EN = {
    MKE_STATE_MACHINE_CATEGORY: 'State Machine',
    EVENT_MKE_STATE_MACHINE: 'state machine %1 start at %2',
    EVENT_MKE_WHEN_STATE: 'when state is %1',
    EVENT_MKE_ON_ENTER_STATE: 'on enter',
    EVENT_MKE_AFTER_GOTO_STATE: 'after %1 ms go to state %2',
    EVENT_MKE_GOTO_STATE: 'go to state %1',
    EVENT_MKE_GET_STATE: 'state of %1',
    EVENT_MKE_STATE_ELAPSED: 'time in state of %1 (ms)',
    EVENT_MKE_SET_SM_STATE: 'set state of %1 to %2',
    EVENT_MKE_CONTROL_SM: '%1 state machine %2',
    EVENT_MKE_CTRL_PAUSE: 'pause',
    EVENT_MKE_CTRL_RESUME: 'resume',
    EVENT_MKE_CTRL_RESTART: 'restart',
    EVENT_MKE_SEQUENCE: 'sequence %1 %2',
    EVENT_MKE_SEQ_LOOP: 'loop',
    EVENT_MKE_SEQ_ONCE: 'run once',
    EVENT_MKE_SEQ_STEP: 'step for %1 ms %2',
    EVENT_MKE_SEQ_WAIT_UNTIL: 'step wait until %1',
    EVENT_MKE_SEQ_STEP_UNTIL: 'step repeat until %1',
    EVENT_MKE_SEQ_NEXT_STEP: 'next step',
    EVENT_MKE_STEP_ONCE: 'once on enter',
    EVENT_MKE_STEP_REPEAT: 'continuously',
    EVENT_MKE_CONTROL_SEQ: '%1 sequence %2'
};

const STATE_MESSAGES_VI = {
    MKE_STATE_MACHINE_CATEGORY: 'Máy trạng thái',
    EVENT_MKE_STATE_MACHINE: 'máy trạng thái %1 bắt đầu ở %2',
    EVENT_MKE_WHEN_STATE: 'khi trạng thái là %1',
    EVENT_MKE_ON_ENTER_STATE: 'khi mới vào',
    EVENT_MKE_AFTER_GOTO_STATE: 'sau %1 ms chuyển sang trạng thái %2',
    EVENT_MKE_GOTO_STATE: 'chuyển sang trạng thái %1',
    EVENT_MKE_GET_STATE: 'trạng thái của %1',
    EVENT_MKE_STATE_ELAPSED: 'thời gian ở trạng thái %1 (ms)',
    EVENT_MKE_SET_SM_STATE: 'đặt trạng thái của %1 thành %2',
    EVENT_MKE_CONTROL_SM: '%1 máy trạng thái %2',
    EVENT_MKE_CTRL_PAUSE: 'tạm dừng',
    EVENT_MKE_CTRL_RESUME: 'tiếp tục',
    EVENT_MKE_CTRL_RESTART: 'chạy lại',
    EVENT_MKE_SEQUENCE: 'chuỗi tuần tự %1 %2',
    EVENT_MKE_SEQ_LOOP: 'lặp lại',
    EVENT_MKE_SEQ_ONCE: 'chạy 1 lần',
    EVENT_MKE_SEQ_STEP: 'bước trong %1 ms %2',
    EVENT_MKE_SEQ_WAIT_UNTIL: 'bước đợi tới khi %1',
    EVENT_MKE_SEQ_STEP_UNTIL: 'bước lặp tới khi %1',
    EVENT_MKE_SEQ_NEXT_STEP: 'chuyển bước tiếp theo',
    EVENT_MKE_STEP_ONCE: 'chạy 1 lần',
    EVENT_MKE_STEP_REPEAT: 'chạy liên tục',
    EVENT_MKE_CONTROL_SEQ: '%1 chuỗi tuần tự %2'
};

const buildNumberShadowXml = (name, defaultNum) => [
    `            <value name="${name}">`,
    '                <shadow type="math_number">',
    `                    <field name="NUM">${defaultNum}</field>`,
    '                </shadow>',
    '            </value>'
].join('\n');

const getSequenceToolboxSnippet = () => [
    '        <sep gap="24"/>',
    `        <block type="${EVENT_SEQUENCE_OPCODE}" id="${EVENT_SEQUENCE_OPCODE}"/>`,
    `        <block type="${EVENT_SEQ_STEP_OPCODE}" id="${EVENT_SEQ_STEP_OPCODE}">`,
    buildNumberShadowXml('DURATION', 1000),
    '        </block>',
    `        <block type="${EVENT_SEQ_WAIT_UNTIL_OPCODE}" id="${EVENT_SEQ_WAIT_UNTIL_OPCODE}"/>`,
    `        <block type="${EVENT_SEQ_STEP_UNTIL_OPCODE}" id="${EVENT_SEQ_STEP_UNTIL_OPCODE}"/>`,
    `        <block type="${EVENT_ON_ENTER_STATE_OPCODE}" id="${EVENT_ON_ENTER_STATE_OPCODE}"/>`,
    `        <block type="${EVENT_SEQ_NEXT_STEP_OPCODE}" id="${EVENT_SEQ_NEXT_STEP_OPCODE}"/>`,
    `        <block type="${EVENT_CONTROL_SEQ_OPCODE}" id="${EVENT_CONTROL_SEQ_OPCODE}"/>`
].join('\n');

const getStateMachineBlocksXml = () => [
    `        <block type="${EVENT_STATE_MACHINE_OPCODE}" id="${EVENT_STATE_MACHINE_OPCODE}"/>`,
    `        <block type="${EVENT_WHEN_STATE_OPCODE}" id="${EVENT_WHEN_STATE_OPCODE}"/>`,
    `        <block type="${EVENT_ON_ENTER_STATE_OPCODE}" id="${EVENT_ON_ENTER_STATE_OPCODE}_sm"/>`,
    `        <block type="${EVENT_AFTER_GOTO_STATE_OPCODE}" id="${EVENT_AFTER_GOTO_STATE_OPCODE}">`,
    buildNumberShadowXml('DURATION', 1000),
    buildNumberShadowXml('STATE', 2),
    '        </block>',
    `        <block type="${EVENT_GOTO_STATE_OPCODE}" id="${EVENT_GOTO_STATE_OPCODE}">`,
    buildNumberShadowXml('STATE', 2),
    '        </block>',
    `        <block type="${EVENT_GET_STATE_OPCODE}" id="${EVENT_GET_STATE_OPCODE}"/>`,
    `        <block type="${EVENT_STATE_ELAPSED_OPCODE}" id="${EVENT_STATE_ELAPSED_OPCODE}"/>`,
    `        <block type="${EVENT_SET_SM_STATE_OPCODE}" id="${EVENT_SET_SM_STATE_OPCODE}">`,
    buildNumberShadowXml('STATE', 1),
    '        </block>',
    `        <block type="${EVENT_CONTROL_SM_OPCODE}" id="${EVENT_CONTROL_SM_OPCODE}"/>`
].join('\n');

const getStateMachineToolboxSnippet = () => [
    '        <sep gap="24"/>',
    getStateMachineBlocksXml(),
    getSequenceToolboxSnippet()
].join('\n');

const registerStateMachineBlockDefinitions = ScratchBlocks => {
    const eventCategory = ScratchBlocks.Categories ? ScratchBlocks.Categories.event : 'event';
    const defineIfMissing = (opcode, json) => {
        if (!ScratchBlocks.Blocks[opcode]) {
            ScratchBlocks.Blocks[opcode] = {
                init: function () {
                    this.jsonInit(json);
                }
            };
        }
    };

    const ctrlOptions = [
        ['%{BKY_EVENT_MKE_CTRL_PAUSE}', 'pause'],
        ['%{BKY_EVENT_MKE_CTRL_RESUME}', 'resume'],
        ['%{BKY_EVENT_MKE_CTRL_RESTART}', 'restart']
    ];

    defineIfMissing(EVENT_STATE_MACHINE_OPCODE, {
        id: EVENT_STATE_MACHINE_OPCODE,
        message0: '%{BKY_EVENT_MKE_STATE_MACHINE}',
        args0: [
            {type: 'field_input', name: 'SM_NAME', text: 'sm1'},
            {type: 'field_number', name: 'INIT_STATE', value: 1, precision: 1}
        ],
        category: eventCategory,
        extensions: ['colours_event', 'shape_hat']
    });

    defineIfMissing(EVENT_WHEN_STATE_OPCODE, {
        id: EVENT_WHEN_STATE_OPCODE,
        message0: '%{BKY_EVENT_MKE_WHEN_STATE}',
        args0: [{type: 'field_number', name: 'STATE', value: 1, precision: 1}],
        message1: '%1',
        args1: [{type: 'input_statement', name: 'SUBSTACK'}],
        category: eventCategory,
        extensions: ['colours_event', 'shape_statement']
    });

    defineIfMissing(EVENT_ON_ENTER_STATE_OPCODE, {
        id: EVENT_ON_ENTER_STATE_OPCODE,
        message0: '%{BKY_EVENT_MKE_ON_ENTER_STATE}',
        message1: '%1',
        args1: [{type: 'input_statement', name: 'SUBSTACK'}],
        category: eventCategory,
        extensions: ['colours_event', 'shape_statement']
    });

    defineIfMissing(EVENT_AFTER_GOTO_STATE_OPCODE, {
        id: EVENT_AFTER_GOTO_STATE_OPCODE,
        message0: '%{BKY_EVENT_MKE_AFTER_GOTO_STATE}',
        args0: [
            {type: 'input_value', name: 'DURATION'},
            {type: 'input_value', name: 'STATE'}
        ],
        category: eventCategory,
        extensions: ['colours_event', 'shape_statement']
    });

    defineIfMissing(EVENT_GOTO_STATE_OPCODE, {
        id: EVENT_GOTO_STATE_OPCODE,
        message0: '%{BKY_EVENT_MKE_GOTO_STATE}',
        args0: [{type: 'input_value', name: 'STATE'}],
        category: eventCategory,
        extensions: ['colours_event', 'shape_statement']
    });

    defineIfMissing(EVENT_GET_STATE_OPCODE, {
        id: EVENT_GET_STATE_OPCODE,
        message0: '%{BKY_EVENT_MKE_GET_STATE}',
        args0: [{type: 'field_input', name: 'SM_NAME', text: 'sm1'}],
        category: eventCategory,
        extensions: ['colours_event', 'output_number']
    });

    defineIfMissing(EVENT_STATE_ELAPSED_OPCODE, {
        id: EVENT_STATE_ELAPSED_OPCODE,
        message0: '%{BKY_EVENT_MKE_STATE_ELAPSED}',
        args0: [{type: 'field_input', name: 'SM_NAME', text: 'sm1'}],
        category: eventCategory,
        extensions: ['colours_event', 'output_number']
    });

    defineIfMissing(EVENT_SET_SM_STATE_OPCODE, {
        id: EVENT_SET_SM_STATE_OPCODE,
        message0: '%{BKY_EVENT_MKE_SET_SM_STATE}',
        args0: [
            {type: 'field_input', name: 'SM_NAME', text: 'sm1'},
            {type: 'input_value', name: 'STATE'}
        ],
        category: eventCategory,
        extensions: ['colours_event', 'shape_statement']
    });

    defineIfMissing(EVENT_CONTROL_SM_OPCODE, {
        id: EVENT_CONTROL_SM_OPCODE,
        message0: '%{BKY_EVENT_MKE_CONTROL_SM}',
        args0: [
            {type: 'field_dropdown', name: 'ACTION', options: ctrlOptions},
            {type: 'field_input', name: 'SM_NAME', text: 'sm1'}
        ],
        category: eventCategory,
        extensions: ['colours_event', 'shape_statement']
    });

    defineIfMissing(EVENT_SEQUENCE_OPCODE, {
        id: EVENT_SEQUENCE_OPCODE,
        message0: '%{BKY_EVENT_MKE_SEQUENCE}',
        args0: [
            {type: 'field_input', name: 'SEQ_NAME', text: 'seq1'},
            {
                type: 'field_dropdown',
                name: 'MODE',
                options: [
                    ['%{BKY_EVENT_MKE_SEQ_LOOP}', 'loop'],
                    ['%{BKY_EVENT_MKE_SEQ_ONCE}', 'once']
                ]
            }
        ],
        category: eventCategory,
        extensions: ['colours_event', 'shape_hat']
    });

    defineIfMissing(EVENT_SEQ_STEP_OPCODE, {
        id: EVENT_SEQ_STEP_OPCODE,
        message0: '%{BKY_EVENT_MKE_SEQ_STEP}',
        args0: [
            {type: 'input_value', name: 'DURATION'},
            {
                type: 'field_dropdown',
                name: 'RUN_MODE',
                options: [
                    ['%{BKY_EVENT_MKE_STEP_ONCE}', 'once'],
                    ['%{BKY_EVENT_MKE_STEP_REPEAT}', 'repeat']
                ]
            }
        ],
        message1: '%1',
        args1: [{type: 'input_statement', name: 'SUBSTACK'}],
        category: eventCategory,
        extensions: ['colours_event', 'shape_statement']
    });

    defineIfMissing(EVENT_SEQ_WAIT_UNTIL_OPCODE, {
        id: EVENT_SEQ_WAIT_UNTIL_OPCODE,
        message0: '%{BKY_EVENT_MKE_SEQ_WAIT_UNTIL}',
        args0: [{type: 'input_value', name: 'CONDITION', check: 'Boolean'}],
        category: eventCategory,
        extensions: ['colours_event', 'shape_statement']
    });

    defineIfMissing(EVENT_SEQ_STEP_UNTIL_OPCODE, {
        id: EVENT_SEQ_STEP_UNTIL_OPCODE,
        message0: '%{BKY_EVENT_MKE_SEQ_STEP_UNTIL}',
        args0: [
            {type: 'input_value', name: 'CONDITION', check: 'Boolean'}
        ],
        message1: '%1',
        args1: [{type: 'input_statement', name: 'SUBSTACK'}],
        category: eventCategory,
        extensions: ['colours_event', 'shape_statement']
    });

    defineIfMissing(EVENT_SEQ_NEXT_STEP_OPCODE, {
        id: EVENT_SEQ_NEXT_STEP_OPCODE,
        message0: '%{BKY_EVENT_MKE_SEQ_NEXT_STEP}',
        category: eventCategory,
        extensions: ['colours_event', 'shape_statement']
    });

    defineIfMissing(EVENT_CONTROL_SEQ_OPCODE, {
        id: EVENT_CONTROL_SEQ_OPCODE,
        message0: '%{BKY_EVENT_MKE_CONTROL_SEQ}',
        args0: [
            {type: 'field_dropdown', name: 'ACTION', options: ctrlOptions},
            {type: 'field_input', name: 'SEQ_NAME', text: 'seq1'}
        ],
        category: eventCategory,
        extensions: ['colours_event', 'shape_statement']
    });
};

const ensureArduinoSmState = (Arduino, rawName, explicitInit = null) => {
    const slug = sanitizeSlug(rawName, 'sm1');
    const initVar = `_mkeSmInit_${slug}`;
    const stateVar = `_mkeSmState_${slug}`;
    const timerVar = `_mkeSmTimer_${slug}`;
    const enteredVar = `_mkeSmEntered_${slug}`;
    const startedVar = `_mkeSmStarted_${slug}`;
    const pausedVar = `_mkeSmPaused_${slug}`;

    Arduino.includes_.arduino = '#include <Arduino.h>';
    const initNum = explicitInit === null ? 1 : parseIntState(explicitInit, 1);
    if (explicitInit !== null || !Arduino.definitions_[`mke_sm_init_${slug}`]) {
        Arduino.definitions_[`mke_sm_init_${slug}`] = `long ${initVar} = ${initNum}L;`;
        Arduino.definitions_[`mke_sm_state_${slug}`] = `long ${stateVar} = ${initNum}L;`;
    }
    Arduino.definitions_[`mke_sm_timer_${slug}`] = `unsigned long ${timerVar} = 0;`;
    Arduino.definitions_[`mke_sm_entered_${slug}`] = `bool ${enteredVar} = true;`;
    Arduino.definitions_[`mke_sm_started_${slug}`] = `bool ${startedVar} = false;`;
    Arduino.definitions_[`mke_sm_paused_${slug}`] = `bool ${pausedVar} = false;`;

    return {
        slug,
        initVar,
        stateVar,
        timerVar,
        enteredVar,
        startedVar,
        pausedVar,
        label: cleanCommentLabel(rawName, 'sm1')
    };
};

const ensureArduinoSeqState = (Arduino, rawName, stepMeta = null) => {
    const slug = sanitizeSlug(rawName, 'seq1');
    const stepVar = `_mkeSeqStep_${slug}`;
    const timerVar = `_mkeSeqTimer_${slug}`;
    const enteredVar = `_mkeSeqEntered_${slug}`;
    const startedVar = `_mkeSeqStarted_${slug}`;
    const doneVar = `_mkeSeqDone_${slug}`;
    const pausedVar = `_mkeSeqPaused_${slug}`;
    const countVar = `_mkeSeqCount_${slug}`;
    const loopVar = `_mkeSeqLoop_${slug}`;

    Arduino.includes_.arduino = '#include <Arduino.h>';
    Arduino.definitions_[`mke_seq_step_${slug}`] = `int ${stepVar} = 0;`;
    Arduino.definitions_[`mke_seq_timer_${slug}`] = `unsigned long ${timerVar} = 0;`;
    Arduino.definitions_[`mke_seq_entered_${slug}`] = `bool ${enteredVar} = true;`;
    Arduino.definitions_[`mke_seq_started_${slug}`] = `bool ${startedVar} = false;`;
    Arduino.definitions_[`mke_seq_done_${slug}`] = `bool ${doneVar} = false;`;
    Arduino.definitions_[`mke_seq_paused_${slug}`] = `bool ${pausedVar} = false;`;
    if (stepMeta || !Arduino.definitions_[`mke_seq_count_${slug}`]) {
        const count = stepMeta && Number.isFinite(stepMeta.count) ? Math.max(0, stepMeta.count) : 1;
        const loopFlag = !stepMeta || stepMeta.loop !== false;
        Arduino.definitions_[`mke_seq_count_${slug}`] = `int ${countVar} = ${count};`;
        Arduino.definitions_[`mke_seq_loop_${slug}`] = `bool ${loopVar} = ${loopFlag ? 'true' : 'false'};`;
    }

    return {
        slug,
        stepVar,
        timerVar,
        enteredVar,
        startedVar,
        doneVar,
        pausedVar,
        countVar,
        loopVar,
        label: cleanCommentLabel(rawName, 'seq1')
    };
};

const registerArduinoStateGenerators = ScratchBlocks => {
    const Arduino = ScratchBlocks.Arduino;
    if (!Arduino) {
        return;
    }
    const readSmField = block => (
        block && typeof block.getFieldValue === 'function' ? block.getFieldValue('SM_NAME') : 'sm1'
    );
    const readSeqField = block => (
        block && typeof block.getFieldValue === 'function' ? block.getFieldValue('SEQ_NAME') : 'seq1'
    );

    if (!Arduino[EVENT_STATE_MACHINE_OPCODE]) {
        const generateArduinoStateMachine = block => {
            const rawName = readSmField(block);
            const initVal = block && typeof block.getFieldValue === 'function' ?
                block.getFieldValue('INIT_STATE') : 1;
            const sm = ensureArduinoSmState(Arduino, rawName, initVal);
            const fnSuffix = buildSafeIdentifier(rawName, block.id, 'sm1');
            const fnName = `_mkeSmStep_${fnSuffix}`;
            const indent = Arduino.INDENT || '  ';

            const caseMap = new Map();
            let cur = getNextChainBlock(block);
            while (cur) {
                if (cur.type === EVENT_WHEN_STATE_OPCODE) {
                    const stateNum = parseIntState(
                        typeof cur.getFieldValue === 'function' ? cur.getFieldValue('STATE') : 1,
                        1
                    );
                    const branch = String(Arduino.statementToCode(cur, 'SUBSTACK') || '');
                    if (!caseMap.has(stateNum)) {
                        caseMap.set(stateNum, []);
                    }
                    if (branch.trim()) {
                        caseMap.get(stateNum).push(branch);
                    }
                }
                cur = getNextChainBlock(cur);
            }

            const casesCode = [];
            caseMap.forEach((bodies, stateNum) => {
                const merged = bodies.join('');
                const indentedBody = merged ?
                    Arduino.prefixLines(merged.replace(/\n$/, ''), indent) :
                    '';
                const blockLines = [`${indent}${indent}case ${stateNum}L: {`];
                if (indentedBody) {
                    blockLines.push(indentedBody);
                }
                blockLines.push(`${indent}${indent}${indent}break;`);
                blockLines.push(`${indent}${indent}}`);
                casesCode.push(blockLines.join('\n'));
            });

            const fnLines = [
                `// State Machine: ${sm.label}`,
                `void ${fnName}() {`,
                `${indent}if (${sm.pausedVar}) return;`,
                `${indent}if (!${sm.startedVar}) {`,
                `${indent}${indent}${sm.startedVar} = true;`,
                `${indent}${indent}${sm.timerVar} = millis();`,
                `${indent}${indent}${sm.enteredVar} = true;`,
                `${indent}}`,
                `${indent}bool _mkeEnterNow = ${sm.enteredVar};`,
                `${indent}${sm.enteredVar} = false;`
            ];
            if (casesCode.length > 0) {
                fnLines.push(`${indent}switch (${sm.stateVar}) {`);
                fnLines.push(casesCode.join('\n'));
                fnLines.push(`${indent}}`);
            } else {
                fnLines.push(`${indent}(void)_mkeEnterNow;`);
            }
            fnLines.push('}');

            Arduino.customFunctions_[`mke_sm_fn_${fnSuffix}`] = `${fnLines.join('\n')}\n`;
            Arduino.loops_[`mke_sm_${fnSuffix}`] = `// State Machine: ${sm.label}\n${indent}${fnName}();`;
            return null;
        };
        Arduino[EVENT_STATE_MACHINE_OPCODE] = generateArduinoStateMachine;
    }

    if (!Arduino[EVENT_WHEN_STATE_OPCODE]) {
        Arduino[EVENT_WHEN_STATE_OPCODE] = () => '// when state is only runs stacked under state machine\n';
    }

    if (!Arduino[EVENT_ON_ENTER_STATE_OPCODE]) {
        Arduino[EVENT_ON_ENTER_STATE_OPCODE] = block => {
            const branch = String(Arduino.statementToCode(block, 'SUBSTACK') || '');
            if (!findEnclosingBlock(block, [EVENT_STATE_MACHINE_OPCODE, EVENT_SEQUENCE_OPCODE])) {
                return branch || '// on enter runs inside state machine or sequence\n';
            }
            return `if (_mkeEnterNow) {\n${branch}}\n`;
        };
    }

    if (!Arduino[EVENT_GOTO_STATE_OPCODE]) {
        Arduino[EVENT_GOTO_STATE_OPCODE] = block => {
            const smHat = findEnclosingBlock(block, EVENT_STATE_MACHINE_OPCODE);
            const smName = smHat && typeof smHat.getFieldValue === 'function' ?
                smHat.getFieldValue('SM_NAME') : 'sm1';
            const sm = ensureArduinoSmState(Arduino, smName, null);
            const nextCode = Arduino.valueToCode(block, 'STATE', Arduino.ORDER_NONE) || '1';
            const lines = [
                `${sm.stateVar} = (long)(${nextCode});`,
                `${sm.timerVar} = millis();`,
                `${sm.enteredVar} = true;`,
                `${sm.startedVar} = true;`
            ];
            if (smHat) {
                lines.push('return;');
            }
            return `${lines.join('\n')}\n`;
        };
    }

    if (!Arduino[EVENT_AFTER_GOTO_STATE_OPCODE]) {
        Arduino[EVENT_AFTER_GOTO_STATE_OPCODE] = block => {
            const smHat = findEnclosingBlock(block, EVENT_STATE_MACHINE_OPCODE);
            const smName = smHat && typeof smHat.getFieldValue === 'function' ?
                smHat.getFieldValue('SM_NAME') : 'sm1';
            const sm = ensureArduinoSmState(Arduino, smName, null);
            const msCode = Arduino.valueToCode(block, 'DURATION', Arduino.ORDER_NONE) || '1000';
            const nextCode = Arduino.valueToCode(block, 'STATE', Arduino.ORDER_NONE) || '2';
            const indent = Arduino.INDENT || '  ';
            const durExpr = `((long)(${msCode}) > 0 ? (unsigned long)(${msCode}) : 0UL)`;
            const body = [
                `${indent}${sm.stateVar} = (long)(${nextCode});`,
                `${indent}${sm.timerVar} = millis();`,
                `${indent}${sm.enteredVar} = true;`,
                `${indent}${sm.startedVar} = true;`
            ];
            if (smHat) {
                body.push(`${indent}return;`);
            }
            return [
                `if (millis() - ${sm.timerVar} >= ${durExpr}) {`,
                ...body,
                '}\n'
            ].join('\n');
        };
    }

    if (!Arduino[EVENT_GET_STATE_OPCODE]) {
        Arduino[EVENT_GET_STATE_OPCODE] = block => {
            const sm = ensureArduinoSmState(Arduino, readSmField(block), null);
            return [sm.stateVar, Arduino.ORDER_ATOMIC];
        };
    }

    if (!Arduino[EVENT_STATE_ELAPSED_OPCODE]) {
        Arduino[EVENT_STATE_ELAPSED_OPCODE] = block => {
            const sm = ensureArduinoSmState(Arduino, readSmField(block), null);
            return [`(${sm.startedVar} ? (millis() - ${sm.timerVar}) : 0UL)`, Arduino.ORDER_CONDITIONAL];
        };
    }

    if (!Arduino[EVENT_SET_SM_STATE_OPCODE]) {
        Arduino[EVENT_SET_SM_STATE_OPCODE] = block => {
            const sm = ensureArduinoSmState(Arduino, readSmField(block), null);
            const nextCode = Arduino.valueToCode(block, 'STATE', Arduino.ORDER_NONE) || '1';
            return [
                `${sm.stateVar} = (long)(${nextCode});`,
                `${sm.timerVar} = millis();`,
                `${sm.enteredVar} = true;`,
                `${sm.startedVar} = true;\n`
            ].join('\n');
        };
    }

    if (!Arduino[EVENT_CONTROL_SM_OPCODE]) {
        Arduino[EVENT_CONTROL_SM_OPCODE] = block => {
            const sm = ensureArduinoSmState(Arduino, readSmField(block), null);
            const action = block && typeof block.getFieldValue === 'function' ?
                block.getFieldValue('ACTION') : 'pause';
            if (action === 'resume') {
                return `${sm.pausedVar} = false;\n`;
            }
            if (action === 'restart') {
                return [
                    `${sm.stateVar} = ${sm.initVar};`,
                    `${sm.timerVar} = millis();`,
                    `${sm.enteredVar} = true;`,
                    `${sm.startedVar} = true;`,
                    `${sm.pausedVar} = false;\n`
                ].join('\n');
            }
            return `${sm.pausedVar} = true;\n`;
        };
    }

    if (!Arduino[EVENT_SEQUENCE_OPCODE]) {
        const generateArduinoSequence = block => {
            const rawName = readSeqField(block);
            const mode = block && typeof block.getFieldValue === 'function' ?
                (block.getFieldValue('MODE') || 'loop') : 'loop';
            const fnSuffix = buildSafeIdentifier(rawName, block.id, 'seq1');
            const fnName = `_mkeSeqRun_${fnSuffix}`;
            const indent = Arduino.INDENT || '  ';

            const steps = [];
            let cur = getNextChainBlock(block);
            while (cur) {
                if (
                    cur.type === EVENT_SEQ_STEP_OPCODE ||
                    cur.type === EVENT_SEQ_STEP_UNTIL_OPCODE ||
                    cur.type === EVENT_SEQ_WAIT_UNTIL_OPCODE
                ) {
                    const isWaitFlat = cur.type === EVENT_SEQ_WAIT_UNTIL_OPCODE;
                    const isUntil = cur.type === EVENT_SEQ_STEP_UNTIL_OPCODE || isWaitFlat;
                    const durCode = isUntil ?
                        '0' :
                        (Arduino.valueToCode(cur, 'DURATION', Arduino.ORDER_NONE) || '1000');
                    const condCode = isUntil ?
                        (Arduino.valueToCode(cur, 'CONDITION', Arduino.ORDER_NONE) || 'false') : '';
                    const runMode = isWaitFlat ?
                        'once' :
                        (cur.type === EVENT_SEQ_STEP_UNTIL_OPCODE ?
                            'repeat' :
                            (typeof cur.getFieldValue === 'function' ?
                                (cur.getFieldValue('RUN_MODE') || 'once') :
                                'once'));
                    const body = isWaitFlat ? '' : String(Arduino.statementToCode(cur, 'SUBSTACK') || '');
                    steps.push({isUntil, isWaitFlat, durCode, condCode, runMode, body});
                }
                cur = getNextChainBlock(cur);
            }
            const seq = ensureArduinoSeqState(Arduino, rawName, {
                count: steps.length,
                loop: mode !== 'once'
            });

            const casesCode = steps.map((step, idx) => {
                const nextTransition = idx + 1 < steps.length ?
                    `${seq.stepVar} = ${idx + 1};` :
                    (mode === 'once' ? `${seq.doneVar} = true;` : `${seq.stepVar} = 0;`);

                const lines = [`${indent}${indent}case ${idx}: {`];
                if (step.isUntil) {
                    lines.push(
                        `${indent}${indent}${indent}if ((${step.condCode})) {`,
                        `${indent}${indent}${indent}${indent}${nextTransition}`,
                        `${indent}${indent}${indent}${indent}${seq.timerVar} = millis();`,
                        `${indent}${indent}${indent}${indent}${seq.enteredVar} = true;`,
                        `${indent}${indent}${indent}${indent}break;`,
                        `${indent}${indent}${indent}}`
                    );
                    if (!step.isWaitFlat && step.body.trim()) {
                        if (step.runMode === 'once') {
                            lines.push(`${indent}${indent}${indent}if (_mkeEnterNow) {`);
                            lines.push(Arduino.prefixLines(step.body.replace(/\n$/, ''), `${indent}${indent}`));
                            lines.push(`${indent}${indent}${indent}}`);
                        } else {
                            lines.push(Arduino.prefixLines(step.body.replace(/\n$/, ''), indent));
                        }
                    }
                    lines.push(`${indent}${indent}${indent}break;`, `${indent}${indent}}`);
                    return lines.join('\n');
                }

                if (step.body.trim()) {
                    if (step.runMode === 'once') {
                        lines.push(`${indent}${indent}${indent}if (_mkeEnterNow) {`);
                        lines.push(Arduino.prefixLines(step.body.replace(/\n$/, ''), `${indent}${indent}`));
                        lines.push(`${indent}${indent}${indent}}`);
                    } else {
                        lines.push(Arduino.prefixLines(step.body.replace(/\n$/, ''), indent));
                    }
                }
                const durExpr = `((long)(${step.durCode}) > 0 ? (unsigned long)(${step.durCode}) : 0UL)`;
                lines.push(
                    `${indent}${indent}${indent}if (millis() - ${seq.timerVar} >= ${durExpr}) {`,
                    `${indent}${indent}${indent}${indent}${nextTransition}`,
                    `${indent}${indent}${indent}${indent}${seq.timerVar} = millis();`,
                    `${indent}${indent}${indent}${indent}${seq.enteredVar} = true;`,
                    `${indent}${indent}${indent}}`,
                    `${indent}${indent}${indent}break;`,
                    `${indent}${indent}}`
                );
                return lines.join('\n');
            });

            const fnLines = [
                `// Sequence: ${seq.label} (${mode})`,
                `void ${fnName}() {`,
                `${indent}if (${seq.pausedVar} || ${seq.doneVar}) return;`,
                `${indent}if (!${seq.startedVar}) {`,
                `${indent}${indent}${seq.startedVar} = true;`,
                `${indent}${indent}${seq.timerVar} = millis();`,
                `${indent}${indent}${seq.enteredVar} = true;`,
                `${indent}}`,
                `${indent}bool _mkeEnterNow = ${seq.enteredVar};`,
                `${indent}${seq.enteredVar} = false;`
            ];
            if (casesCode.length > 0) {
                fnLines.push(`${indent}switch (${seq.stepVar}) {`);
                fnLines.push(casesCode.join('\n'));
                fnLines.push(`${indent}}`);
            } else {
                fnLines.push(`${indent}(void)_mkeEnterNow;`);
            }
            fnLines.push('}');

            Arduino.customFunctions_[`mke_seq_fn_${fnSuffix}`] = `${fnLines.join('\n')}\n`;
            Arduino.loops_[`mke_seq_${fnSuffix}`] = `// Sequence: ${seq.label}\n${indent}${fnName}();`;
            return null;
        };
        Arduino[EVENT_SEQUENCE_OPCODE] = generateArduinoSequence;
    }

    if (!Arduino[EVENT_SEQ_STEP_OPCODE]) {
        Arduino[EVENT_SEQ_STEP_OPCODE] = () => '// step block only runs stacked under sequence\n';
    }

    if (!Arduino[EVENT_SEQ_WAIT_UNTIL_OPCODE]) {
        Arduino[EVENT_SEQ_WAIT_UNTIL_OPCODE] = () => '// step wait until block only runs stacked under sequence\n';
    }

    if (!Arduino[EVENT_SEQ_STEP_UNTIL_OPCODE]) {
        Arduino[EVENT_SEQ_STEP_UNTIL_OPCODE] = () => '// step until block only runs stacked under sequence\n';
    }

    if (!Arduino[EVENT_SEQ_NEXT_STEP_OPCODE]) {
        Arduino[EVENT_SEQ_NEXT_STEP_OPCODE] = block => {
            const seqHat = findEnclosingBlock(block, EVENT_SEQUENCE_OPCODE);
            const seqName = seqHat && typeof seqHat.getFieldValue === 'function' ?
                seqHat.getFieldValue('SEQ_NAME') : 'seq1';
            const seq = ensureArduinoSeqState(Arduino, seqName);
            const indent = Arduino.INDENT || '  ';
            const lines = [
                `if (${seq.stepVar} + 1 < ${seq.countVar}) {`,
                `${indent}${seq.stepVar}++;`,
                `} else if (${seq.loopVar}) {`,
                `${indent}${seq.stepVar} = 0;`,
                '} else {',
                `${indent}${seq.doneVar} = true;`,
                '}',
                `${seq.timerVar} = millis();`,
                `${seq.enteredVar} = true;`,
                `${seq.startedVar} = true;`
            ];
            if (seqHat) {
                lines.push('return;');
            }
            return `${lines.join('\n')}\n`;
        };
    }

    if (!Arduino[EVENT_CONTROL_SEQ_OPCODE]) {
        Arduino[EVENT_CONTROL_SEQ_OPCODE] = block => {
            const seq = ensureArduinoSeqState(Arduino, readSeqField(block));
            const action = block && typeof block.getFieldValue === 'function' ?
                block.getFieldValue('ACTION') : 'pause';
            if (action === 'resume') {
                return `${seq.pausedVar} = false;\n`;
            }
            if (action === 'restart') {
                return [
                    `${seq.stepVar} = 0;`,
                    `${seq.timerVar} = millis();`,
                    `${seq.enteredVar} = true;`,
                    `${seq.startedVar} = true;`,
                    `${seq.doneVar} = false;`,
                    `${seq.pausedVar} = false;\n`
                ].join('\n');
            }
            return `${seq.pausedVar} = true;\n`;
        };
    }
};

const ensurePythonSmState = (Py, rawName, explicitInit, microbit) => {
    if (microbit) {
        Py.imports_.microbit = 'from microbit import *';
    } else {
        Py.imports_.time = 'import time';
    }
    const slug = sanitizeSlug(rawName, 'sm1');
    const initVar = `_mkeSmInit_${slug}`;
    const stateVar = `_mkeSmState_${slug}`;
    const timerVar = `_mkeSmTimer_${slug}`;
    const enteredVar = `_mkeSmEntered_${slug}`;
    const startedVar = `_mkeSmStarted_${slug}`;
    const pausedVar = `_mkeSmPaused_${slug}`;
    const nowExpr = microbit ? 'running_time()' : 'time.ticks_ms()';

    const initNum = explicitInit === null ? 1 : parseIntState(explicitInit, 1);
    if (explicitInit !== null || !Py.variables_[`mke_sm_init_${slug}`]) {
        Py.variables_[`mke_sm_init_${slug}`] = `${initVar} = ${initNum}`;
        Py.variables_[`mke_sm_state_${slug}`] = `${stateVar} = ${initNum}`;
    }
    Py.variables_[`mke_sm_timer_${slug}`] = `${timerVar} = ${nowExpr}`;
    Py.variables_[`mke_sm_entered_${slug}`] = `${enteredVar} = True`;
    Py.variables_[`mke_sm_started_${slug}`] = `${startedVar} = False`;
    Py.variables_[`mke_sm_paused_${slug}`] = `${pausedVar} = False`;

    return {
        slug,
        initVar,
        stateVar,
        timerVar,
        enteredVar,
        startedVar,
        pausedVar,
        nowExpr,
        label: cleanCommentLabel(rawName, 'sm1')
    };
};

const ensurePythonSeqState = (Py, rawName, microbit, stepMeta = null) => {
    if (microbit) {
        Py.imports_.microbit = 'from microbit import *';
    } else {
        Py.imports_.time = 'import time';
    }
    const slug = sanitizeSlug(rawName, 'seq1');
    const stepVar = `_mkeSeqStep_${slug}`;
    const timerVar = `_mkeSeqTimer_${slug}`;
    const enteredVar = `_mkeSeqEntered_${slug}`;
    const startedVar = `_mkeSeqStarted_${slug}`;
    const doneVar = `_mkeSeqDone_${slug}`;
    const pausedVar = `_mkeSeqPaused_${slug}`;
    const countVar = `_mkeSeqCount_${slug}`;
    const loopVar = `_mkeSeqLoop_${slug}`;
    const nowExpr = microbit ? 'running_time()' : 'time.ticks_ms()';

    Py.variables_[`mke_seq_step_${slug}`] = `${stepVar} = 0`;
    Py.variables_[`mke_seq_timer_${slug}`] = `${timerVar} = ${nowExpr}`;
    Py.variables_[`mke_seq_entered_${slug}`] = `${enteredVar} = True`;
    Py.variables_[`mke_seq_started_${slug}`] = `${startedVar} = False`;
    Py.variables_[`mke_seq_done_${slug}`] = `${doneVar} = False`;
    Py.variables_[`mke_seq_paused_${slug}`] = `${pausedVar} = False`;
    if (stepMeta || !Py.variables_[`mke_seq_count_${slug}`]) {
        const count = stepMeta && Number.isFinite(stepMeta.count) ? Math.max(0, stepMeta.count) : 1;
        const loopFlag = !stepMeta || stepMeta.loop !== false;
        Py.variables_[`mke_seq_count_${slug}`] = `${countVar} = ${count}`;
        Py.variables_[`mke_seq_loop_${slug}`] = `${loopVar} = ${loopFlag ? 'True' : 'False'}`;
    }

    return {
        slug,
        stepVar,
        timerVar,
        enteredVar,
        startedVar,
        doneVar,
        pausedVar,
        countVar,
        loopVar,
        nowExpr,
        label: cleanCommentLabel(rawName, 'seq1')
    };
};

const buildPythonElapsedCond = (microbit, timerVar, durExpr) => (
    microbit ?
        `(_mkeNow - ${timerVar}) >= ${durExpr}` :
        `time.ticks_diff(_mkeNow, ${timerVar}) >= ${durExpr}`
);

const registerPythonStateGenerators = ScratchBlocks => {
    const Py = ScratchBlocks.Python;
    if (!Py) {
        return;
    }
    const readSmField = block => (
        block && typeof block.getFieldValue === 'function' ? block.getFieldValue('SM_NAME') : 'sm1'
    );
    const readSeqField = block => (
        block && typeof block.getFieldValue === 'function' ? block.getFieldValue('SEQ_NAME') : 'seq1'
    );

    if (!Py[EVENT_STATE_MACHINE_OPCODE]) {
        const generatePythonStateMachine = block => {
            const microbit = isMicrobitDevice(ScratchBlocks);
            const rawName = readSmField(block);
            const initVal = block && typeof block.getFieldValue === 'function' ?
                block.getFieldValue('INIT_STATE') : 1;
            const sm = ensurePythonSmState(Py, rawName, initVal, microbit);
            const fnSuffix = buildSafeIdentifier(rawName, block.id, 'sm1');
            const fnName = `_mkeSmStep_${fnSuffix}`;
            const indent = Py.INDENT || '  ';

            const caseMap = new Map();
            let cur = getNextChainBlock(block);
            while (cur) {
                if (cur.type === EVENT_WHEN_STATE_OPCODE) {
                    const stateNum = parseIntState(
                        typeof cur.getFieldValue === 'function' ? cur.getFieldValue('STATE') : 1,
                        1
                    );
                    const branch = String(Py.statementToCode(cur, 'SUBSTACK') || '');
                    if (!caseMap.has(stateNum)) {
                        caseMap.set(stateNum, []);
                    }
                    if (branch.trim()) {
                        caseMap.get(stateNum).push(branch);
                    }
                }
                cur = getNextChainBlock(cur);
            }

            const branchLines = [];
            let first = true;
            caseMap.forEach((bodies, stateNum) => {
                const kw = first ? 'if' : 'elif';
                first = false;
                branchLines.push(`${indent}${kw} ${sm.stateVar} == ${stateNum}:`);
                const merged = bodies.join('');
                if (merged.trim()) {
                    branchLines.push(Py.prefixLines(merged.replace(/\n$/, ''), indent));
                } else {
                    branchLines.push(`${indent}${indent}pass`);
                }
            });

            const globalNames = collectPythonGlobalNames(Py);
            const fnLines = [
                `# State Machine: ${sm.label}`,
                `def ${fnName}():`,
                `${indent}global ${globalNames.join(', ')}`,
                `${indent}if ${sm.pausedVar}:`,
                `${indent}${indent}return`,
                `${indent}_mkeNow = ${sm.nowExpr}`,
                `${indent}if not ${sm.startedVar}:`,
                `${indent}${indent}${sm.startedVar} = True`,
                `${indent}${indent}${sm.timerVar} = _mkeNow`,
                `${indent}${indent}${sm.enteredVar} = True`,
                `${indent}_mkeEnterNow = ${sm.enteredVar}`,
                `${indent}${sm.enteredVar} = False`
            ];
            if (branchLines.length > 0) {
                fnLines.push(branchLines.join('\n'));
            }

            Py.libraries_[`def ${fnName}`] = fnLines.join('\n');
            Py.loops_[`mke_sm_${fnSuffix}`] = `${fnName}()`;
            return null;
        };
        Py[EVENT_STATE_MACHINE_OPCODE] = generatePythonStateMachine;
    }

    if (!Py[EVENT_WHEN_STATE_OPCODE]) {
        Py[EVENT_WHEN_STATE_OPCODE] = () => '# when state is only runs stacked under state machine\n';
    }

    if (!Py[EVENT_ON_ENTER_STATE_OPCODE]) {
        Py[EVENT_ON_ENTER_STATE_OPCODE] = block => {
            const branch = String(Py.statementToCode(block, 'SUBSTACK') || '');
            const indent = Py.INDENT || '  ';
            if (!findEnclosingBlock(block, [EVENT_STATE_MACHINE_OPCODE, EVENT_SEQUENCE_OPCODE])) {
                return branch || '# on enter runs inside state machine or sequence\n';
            }
            const body = branch.trim() ? branch : `${indent}pass\n`;
            return `if _mkeEnterNow:\n${body}`;
        };
    }

    if (!Py[EVENT_GOTO_STATE_OPCODE]) {
        Py[EVENT_GOTO_STATE_OPCODE] = block => {
            const microbit = isMicrobitDevice(ScratchBlocks);
            const smHat = findEnclosingBlock(block, EVENT_STATE_MACHINE_OPCODE);
            const smName = smHat && typeof smHat.getFieldValue === 'function' ?
                smHat.getFieldValue('SM_NAME') : 'sm1';
            const sm = ensurePythonSmState(Py, smName, null, microbit);
            const nextCode = Py.valueToCode(block, 'STATE', Py.ORDER_NONE) || '1';
            const lines = [
                `${sm.stateVar} = int(${nextCode})`,
                `${sm.timerVar} = ${sm.nowExpr}`,
                `${sm.enteredVar} = True`,
                `${sm.startedVar} = True`
            ];
            if (smHat) {
                lines.push('return');
            }
            return `${lines.join('\n')}\n`;
        };
    }

    if (!Py[EVENT_AFTER_GOTO_STATE_OPCODE]) {
        Py[EVENT_AFTER_GOTO_STATE_OPCODE] = block => {
            const microbit = isMicrobitDevice(ScratchBlocks);
            const smHat = findEnclosingBlock(block, EVENT_STATE_MACHINE_OPCODE);
            const smName = smHat && typeof smHat.getFieldValue === 'function' ?
                smHat.getFieldValue('SM_NAME') : 'sm1';
            const sm = ensurePythonSmState(Py, smName, null, microbit);
            const msCode = Py.valueToCode(block, 'DURATION', Py.ORDER_NONE) || '1000';
            const nextCode = Py.valueToCode(block, 'STATE', Py.ORDER_NONE) || '2';
            const indent = Py.INDENT || '  ';
            const durExpr = `max(0, int(${msCode}))`;
            const cond = buildPythonElapsedCond(microbit, sm.timerVar, durExpr);
            const lines = [
                `_mkeNow = ${sm.nowExpr}`,
                `if ${cond}:`,
                `${indent}${sm.stateVar} = int(${nextCode})`,
                `${indent}${sm.timerVar} = _mkeNow`,
                `${indent}${sm.enteredVar} = True`,
                `${indent}${sm.startedVar} = True`
            ];
            if (smHat) {
                lines.push(`${indent}return`);
            }
            return `${lines.join('\n')}\n`;
        };
    }

    if (!Py[EVENT_GET_STATE_OPCODE]) {
        Py[EVENT_GET_STATE_OPCODE] = block => {
            const sm = ensurePythonSmState(Py, readSmField(block), null, isMicrobitDevice(ScratchBlocks));
            return [sm.stateVar, Py.ORDER_ATOMIC];
        };
    }

    if (!Py[EVENT_STATE_ELAPSED_OPCODE]) {
        Py[EVENT_STATE_ELAPSED_OPCODE] = block => {
            const microbit = isMicrobitDevice(ScratchBlocks);
            const sm = ensurePythonSmState(Py, readSmField(block), null, microbit);
            const diffExpr = microbit ?
                `(${sm.nowExpr} - ${sm.timerVar})` :
                `time.ticks_diff(${sm.nowExpr}, ${sm.timerVar})`;
            return [`(${diffExpr} if ${sm.startedVar} else 0)`, Py.ORDER_CONDITIONAL];
        };
    }

    if (!Py[EVENT_SET_SM_STATE_OPCODE]) {
        Py[EVENT_SET_SM_STATE_OPCODE] = block => {
            const sm = ensurePythonSmState(Py, readSmField(block), null, isMicrobitDevice(ScratchBlocks));
            const nextCode = Py.valueToCode(block, 'STATE', Py.ORDER_NONE) || '1';
            return [
                `${sm.stateVar} = int(${nextCode})`,
                `${sm.timerVar} = ${sm.nowExpr}`,
                `${sm.enteredVar} = True`,
                `${sm.startedVar} = True\n`
            ].join('\n');
        };
    }

    if (!Py[EVENT_CONTROL_SM_OPCODE]) {
        Py[EVENT_CONTROL_SM_OPCODE] = block => {
            const sm = ensurePythonSmState(Py, readSmField(block), null, isMicrobitDevice(ScratchBlocks));
            const action = block && typeof block.getFieldValue === 'function' ?
                block.getFieldValue('ACTION') : 'pause';
            if (action === 'resume') {
                return `${sm.pausedVar} = False\n`;
            }
            if (action === 'restart') {
                return [
                    `${sm.stateVar} = ${sm.initVar}`,
                    `${sm.timerVar} = ${sm.nowExpr}`,
                    `${sm.enteredVar} = True`,
                    `${sm.startedVar} = True`,
                    `${sm.pausedVar} = False\n`
                ].join('\n');
            }
            return `${sm.pausedVar} = True\n`;
        };
    }

    if (!Py[EVENT_SEQUENCE_OPCODE]) {
        const generatePythonSequence = block => {
            const microbit = isMicrobitDevice(ScratchBlocks);
            const rawName = readSeqField(block);
            const mode = block && typeof block.getFieldValue === 'function' ?
                (block.getFieldValue('MODE') || 'loop') : 'loop';
            const fnSuffix = buildSafeIdentifier(rawName, block.id, 'seq1');
            const fnName = `_mkeSeqRun_${fnSuffix}`;
            const indent = Py.INDENT || '  ';

            const steps = [];
            let cur = getNextChainBlock(block);
            while (cur) {
                if (
                    cur.type === EVENT_SEQ_STEP_OPCODE ||
                    cur.type === EVENT_SEQ_STEP_UNTIL_OPCODE ||
                    cur.type === EVENT_SEQ_WAIT_UNTIL_OPCODE
                ) {
                    const isWaitFlat = cur.type === EVENT_SEQ_WAIT_UNTIL_OPCODE;
                    const isUntil = cur.type === EVENT_SEQ_STEP_UNTIL_OPCODE || isWaitFlat;
                    const durCode = isUntil ? '0' : (Py.valueToCode(cur, 'DURATION', Py.ORDER_NONE) || '1000');
                    const condCode = isUntil ?
                        (Py.valueToCode(cur, 'CONDITION', Py.ORDER_NONE) || 'False') : '';
                    const runMode = isWaitFlat ?
                        'once' :
                        (cur.type === EVENT_SEQ_STEP_UNTIL_OPCODE ?
                            'repeat' :
                            (typeof cur.getFieldValue === 'function' ?
                                (cur.getFieldValue('RUN_MODE') || 'once') :
                                'once'));
                    const body = isWaitFlat ? '' : String(Py.statementToCode(cur, 'SUBSTACK') || '');
                    steps.push({isUntil, isWaitFlat, durCode, condCode, runMode, body});
                }
                cur = getNextChainBlock(cur);
            }
            const seq = ensurePythonSeqState(Py, rawName, microbit, {
                count: steps.length,
                loop: mode !== 'once'
            });

            const stepBranches = steps.map((step, idx) => {
                const kw = idx === 0 ? 'if' : 'elif';
                const nextTransition = idx + 1 < steps.length ?
                    `${seq.stepVar} = ${idx + 1}` :
                    (mode === 'once' ? `${seq.doneVar} = True` : `${seq.stepVar} = 0`);

                const lines = [`${indent}${kw} ${seq.stepVar} == ${idx}:`];
                if (step.isUntil) {
                    lines.push(
                        `${indent}${indent}if bool(${step.condCode}):`,
                        `${indent}${indent}${indent}${nextTransition}`,
                        `${indent}${indent}${indent}${seq.timerVar} = _mkeNow`,
                        `${indent}${indent}${indent}${seq.enteredVar} = True`
                    );
                    if (!step.isWaitFlat && step.body.trim()) {
                        lines.push(`${indent}${indent}else:`);
                        if (step.runMode === 'once') {
                            lines.push(`${indent}${indent}${indent}if _mkeEnterNow:`);
                            lines.push(Py.prefixLines(step.body.replace(/\n$/, ''), `${indent}${indent}${indent}`));
                        } else {
                            lines.push(Py.prefixLines(step.body.replace(/\n$/, ''), `${indent}${indent}`));
                        }
                    }
                    return lines.join('\n');
                }

                const durExpr = `max(0, int(${step.durCode}))`;
                const cond = buildPythonElapsedCond(microbit, seq.timerVar, durExpr);
                if (step.body.trim()) {
                    if (step.runMode === 'once') {
                        lines.push(`${indent}${indent}if _mkeEnterNow:`);
                        lines.push(Py.prefixLines(step.body.replace(/\n$/, ''), `${indent}${indent}`));
                    } else {
                        lines.push(Py.prefixLines(step.body.replace(/\n$/, ''), indent));
                    }
                }
                lines.push(
                    `${indent}${indent}if ${cond}:`,
                    `${indent}${indent}${indent}${nextTransition}`,
                    `${indent}${indent}${indent}${seq.timerVar} = _mkeNow`,
                    `${indent}${indent}${indent}${seq.enteredVar} = True`
                );
                return lines.join('\n');
            });

            const globalNames = collectPythonGlobalNames(Py);
            const fnLines = [
                `# Sequence: ${seq.label} (${mode})`,
                `def ${fnName}():`,
                `${indent}global ${globalNames.join(', ')}`,
                `${indent}if ${seq.pausedVar} or ${seq.doneVar}:`,
                `${indent}${indent}return`,
                `${indent}_mkeNow = ${seq.nowExpr}`,
                `${indent}if not ${seq.startedVar}:`,
                `${indent}${indent}${seq.startedVar} = True`,
                `${indent}${indent}${seq.timerVar} = _mkeNow`,
                `${indent}${indent}${seq.enteredVar} = True`,
                `${indent}_mkeEnterNow = ${seq.enteredVar}`,
                `${indent}${seq.enteredVar} = False`
            ];
            if (stepBranches.length > 0) {
                fnLines.push(stepBranches.join('\n'));
            }

            Py.libraries_[`def ${fnName}`] = fnLines.join('\n');
            Py.loops_[`mke_seq_${fnSuffix}`] = `${fnName}()`;
            return null;
        };
        Py[EVENT_SEQUENCE_OPCODE] = generatePythonSequence;
    }

    if (!Py[EVENT_SEQ_STEP_OPCODE]) {
        Py[EVENT_SEQ_STEP_OPCODE] = () => '# step block only runs stacked under sequence\n';
    }

    if (!Py[EVENT_SEQ_WAIT_UNTIL_OPCODE]) {
        Py[EVENT_SEQ_WAIT_UNTIL_OPCODE] = () => '# step wait until block only runs stacked under sequence\n';
    }

    if (!Py[EVENT_SEQ_STEP_UNTIL_OPCODE]) {
        Py[EVENT_SEQ_STEP_UNTIL_OPCODE] = () => '# step until block only runs stacked under sequence\n';
    }

    if (!Py[EVENT_SEQ_NEXT_STEP_OPCODE]) {
        Py[EVENT_SEQ_NEXT_STEP_OPCODE] = block => {
            const microbit = isMicrobitDevice(ScratchBlocks);
            const seqHat = findEnclosingBlock(block, EVENT_SEQUENCE_OPCODE);
            const seqName = seqHat && typeof seqHat.getFieldValue === 'function' ?
                seqHat.getFieldValue('SEQ_NAME') : 'seq1';
            const seq = ensurePythonSeqState(Py, seqName, microbit);
            const indent = Py.INDENT || '  ';
            const lines = [
                `if ${seq.stepVar} + 1 < ${seq.countVar}:`,
                `${indent}${seq.stepVar} = ${seq.stepVar} + 1`,
                `elif ${seq.loopVar}:`,
                `${indent}${seq.stepVar} = 0`,
                'else:',
                `${indent}${seq.doneVar} = True`,
                `${seq.timerVar} = ${seq.nowExpr}`,
                `${seq.enteredVar} = True`,
                `${seq.startedVar} = True`
            ];
            if (seqHat) {
                lines.push('return');
            }
            return `${lines.join('\n')}\n`;
        };
    }

    if (!Py[EVENT_CONTROL_SEQ_OPCODE]) {
        Py[EVENT_CONTROL_SEQ_OPCODE] = block => {
            const seq = ensurePythonSeqState(Py, readSeqField(block), isMicrobitDevice(ScratchBlocks));
            const action = block && typeof block.getFieldValue === 'function' ?
                block.getFieldValue('ACTION') : 'pause';
            if (action === 'resume') {
                return `${seq.pausedVar} = False\n`;
            }
            if (action === 'restart') {
                return [
                    `${seq.stepVar} = 0`,
                    `${seq.timerVar} = ${seq.nowExpr}`,
                    `${seq.enteredVar} = True`,
                    `${seq.startedVar} = True`,
                    `${seq.doneVar} = False`,
                    `${seq.pausedVar} = False\n`
                ].join('\n');
            }
            return `${seq.pausedVar} = True\n`;
        };
    }
};

const toVmBoolean = val => {
    if (typeof val === 'boolean') {
        return val;
    }
    if (typeof val === 'string') {
        return val !== '' && val !== '0' && val.toLowerCase() !== 'false';
    }
    return Boolean(val);
};

const buildVmSequenceStepIds = (target, topBlockId) => {
    const blocks = target && target.blocks;
    const rawMap = blocks && blocks._blocks;
    if (!blocks && !rawMap) {
        return [];
    }
    const readBlock = id => (blocks && typeof blocks.getBlock === 'function' ?
        blocks.getBlock(id) :
        (rawMap ? rawMap[id] : null));
    const stepIds = [];
    let cur = readBlock(topBlockId);
    cur = cur && cur.next ? readBlock(cur.next) : null;
    while (cur) {
        if (
            cur.opcode === EVENT_SEQ_STEP_OPCODE ||
            cur.opcode === EVENT_SEQ_STEP_UNTIL_OPCODE ||
            cur.opcode === EVENT_SEQ_WAIT_UNTIL_OPCODE
        ) {
            stepIds.push(cur.id);
        }
        cur = cur.next ? readBlock(cur.next) : null;
    }
    return stepIds;
};

const registerSpriteStateRuntime = vm => {
    const runtime = vm && vm.runtime;
    if (!runtime) {
        return;
    }
    if (!runtime._mkeSmMap) {
        runtime._mkeSmMap = new Map();
    }
    if (!runtime._mkeSeqMap) {
        runtime._mkeSeqMap = new Map();
    }
    attachVmLifecycleGuards(runtime);

    const buildKey = (util, rawName, fallback) => {
        const targetId = util && util.target ? util.target.id : 'stage';
        return `${targetId}::${sanitizeSlug(rawName, fallback)}`;
    };

    const ensureSmEntry = (key, initState = 1) => {
        if (!runtime._mkeSmMap.has(key)) {
            runtime._mkeSmMap.set(key, {
                state: initState,
                initState,
                timer: Date.now(),
                started: false,
                pendingEnter: true,
                enteredThisTick: false,
                paused: false,
                transitionedThisTick: false
            });
        }
        return runtime._mkeSmMap.get(key);
    };

    const ensureSeqEntry = key => {
        if (!runtime._mkeSeqMap.has(key)) {
            runtime._mkeSeqMap.set(key, {
                activeStepIdx: 0,
                timer: Date.now(),
                started: false,
                stepEntered: true,
                currentRunEnteredNow: false,
                done: false,
                paused: false,
                transitionedThisTick: false,
                mode: 'loop',
                stepIds: []
            });
        }
        return runtime._mkeSeqMap.get(key);
    };

    const resolveSmKeyFromUtil = (args, util) => {
        if (args && typeof args.SM_NAME !== 'undefined') {
            return buildKey(util, args.SM_NAME, 'sm1');
        }
        const topBlock = findVmEnclosingTopBlock(util);
        const smName = topBlock && topBlock.opcode === EVENT_STATE_MACHINE_OPCODE ?
            readVmFieldValue(topBlock, 'SM_NAME', 'sm1') : 'sm1';
        return buildKey(util, smName, 'sm1');
    };

    const registerHat = opcode => {
        if (runtime._hats && !runtime._hats[opcode]) {
            runtime._hats[opcode] = {
                restartExistingThreads: false,
                edgeActivated: true
            };
        }
    };

    registerHat(EVENT_STATE_MACHINE_OPCODE);
    registerHat(EVENT_SEQUENCE_OPCODE);

    if (!runtime._primitives) {
        return;
    }

    if (!runtime._primitives[EVENT_STATE_MACHINE_OPCODE]) {
        runtime._primitives[EVENT_STATE_MACHINE_OPCODE] = (args, util) => {
            if (!shouldRunVmHat(runtime, util)) {
                return false;
            }
            const initVal = parseIntState(args && args.INIT_STATE, 1);
            const sm = ensureSmEntry(buildKey(util, args && args.SM_NAME, 'sm1'), initVal);
            sm.initState = initVal;
            if (sm.paused) {
                return false;
            }
            const now = Date.now();
            if (!sm.started) {
                sm.started = true;
                sm.state = initVal;
                sm.timer = now;
                sm.pendingEnter = true;
            }
            sm.enteredThisTick = sm.pendingEnter;
            sm.pendingEnter = false;
            sm.transitionedThisTick = false;
            clearEdgeActivatedCache(util);
            return true;
        };
    }

    if (!runtime._primitives[EVENT_WHEN_STATE_OPCODE]) {
        runtime._primitives[EVENT_WHEN_STATE_OPCODE] = (args, util) => {
            const sm = ensureSmEntry(resolveSmKeyFromUtil(null, util), 1);
            const targetState = parseIntState(args && args.STATE, 1);
            if (!sm.paused && !sm.transitionedThisTick && sm.state === targetState) {
                util.startBranch(1, false);
            }
        };
    }

    if (!runtime._primitives[EVENT_ON_ENTER_STATE_OPCODE]) {
        runtime._primitives[EVENT_ON_ENTER_STATE_OPCODE] = (args, util) => {
            const topBlock = findVmEnclosingTopBlock(util);
            if (!topBlock) {
                return;
            }
            if (topBlock.opcode === EVENT_STATE_MACHINE_OPCODE) {
                const sm = ensureSmEntry(
                    buildKey(util, readVmFieldValue(topBlock, 'SM_NAME', 'sm1'), 'sm1'),
                    1
                );
                if (sm.enteredThisTick) {
                    util.startBranch(1, false);
                }
            } else if (topBlock.opcode === EVENT_SEQUENCE_OPCODE) {
                const seq = ensureSeqEntry(
                    buildKey(util, readVmFieldValue(topBlock, 'SEQ_NAME', 'seq1'), 'seq1')
                );
                if (seq.currentRunEnteredNow) {
                    util.startBranch(1, false);
                }
            }
        };
    }

    if (!runtime._primitives[EVENT_GOTO_STATE_OPCODE]) {
        runtime._primitives[EVENT_GOTO_STATE_OPCODE] = (args, util) => {
            const topBlock = findVmEnclosingTopBlock(util);
            const sm = ensureSmEntry(resolveSmKeyFromUtil(null, util), 1);
            sm.state = parseIntState(args && args.STATE, 1);
            sm.timer = Date.now();
            sm.started = true;
            sm.pendingEnter = true;
            sm.transitionedThisTick = true;
            if (topBlock && topBlock.opcode === EVENT_STATE_MACHINE_OPCODE &&
                typeof util.stopThisScript === 'function') {
                util.stopThisScript();
            }
        };
    }

    if (!runtime._primitives[EVENT_AFTER_GOTO_STATE_OPCODE]) {
        runtime._primitives[EVENT_AFTER_GOTO_STATE_OPCODE] = (args, util) => {
            const topBlock = findVmEnclosingTopBlock(util);
            const sm = ensureSmEntry(resolveSmKeyFromUtil(null, util), 1);
            const parsedDur = Number(args && args.DURATION);
            const durMs = Number.isFinite(parsedDur) ? Math.max(0, parsedDur) : 1000;
            const now = Date.now();
            if ((now - sm.timer) >= durMs) {
                sm.state = parseIntState(args && args.STATE, 2);
                sm.timer = now;
                sm.started = true;
                sm.pendingEnter = true;
                sm.transitionedThisTick = true;
                if (topBlock && topBlock.opcode === EVENT_STATE_MACHINE_OPCODE &&
                    typeof util.stopThisScript === 'function') {
                    util.stopThisScript();
                }
            }
        };
    }

    if (!runtime._primitives[EVENT_GET_STATE_OPCODE]) {
        runtime._primitives[EVENT_GET_STATE_OPCODE] = (args, util) => {
            const sm = ensureSmEntry(resolveSmKeyFromUtil(args, util), 1);
            return sm.state;
        };
    }

    if (!runtime._primitives[EVENT_STATE_ELAPSED_OPCODE]) {
        runtime._primitives[EVENT_STATE_ELAPSED_OPCODE] = (args, util) => {
            const sm = ensureSmEntry(resolveSmKeyFromUtil(args, util), 1);
            return sm.started ? Math.max(0, Date.now() - sm.timer) : 0;
        };
    }

    if (!runtime._primitives[EVENT_SET_SM_STATE_OPCODE]) {
        runtime._primitives[EVENT_SET_SM_STATE_OPCODE] = (args, util) => {
            const sm = ensureSmEntry(resolveSmKeyFromUtil(args, util), 1);
            sm.state = parseIntState(args && args.STATE, 1);
            sm.timer = Date.now();
            sm.started = true;
            sm.pendingEnter = true;
            sm.transitionedThisTick = true;
        };
    }

    if (!runtime._primitives[EVENT_CONTROL_SM_OPCODE]) {
        runtime._primitives[EVENT_CONTROL_SM_OPCODE] = (args, util) => {
            const sm = ensureSmEntry(resolveSmKeyFromUtil(args, util), 1);
            const action = String((args && args.ACTION) || 'pause');
            if (action === 'resume') {
                sm.paused = false;
            } else if (action === 'restart') {
                sm.state = sm.initState;
                sm.timer = Date.now();
                sm.started = true;
                sm.pendingEnter = true;
                sm.paused = false;
                sm.transitionedThisTick = true;
            } else {
                sm.paused = true;
            }
        };
    }

    if (!runtime._primitives[EVENT_SEQUENCE_OPCODE]) {
        runtime._primitives[EVENT_SEQUENCE_OPCODE] = (args, util) => {
            if (!shouldRunVmHat(runtime, util)) {
                return false;
            }
            const seq = ensureSeqEntry(buildKey(util, args && args.SEQ_NAME, 'seq1'));
            seq.mode = String((args && args.MODE) || 'loop');
            if (seq.paused || seq.done) {
                return false;
            }
            const topId = util && util.thread ? util.thread.topBlock : null;
            seq.stepIds = buildVmSequenceStepIds(util && util.target, topId);
            const now = Date.now();
            if (!seq.started) {
                seq.started = true;
                seq.activeStepIdx = 0;
                seq.timer = now;
                seq.stepEntered = true;
            }
            seq.transitionedThisTick = false;
            clearEdgeActivatedCache(util);
            return true;
        };
    }

    const advanceSeqStep = (seq, now) => {
        if (seq.activeStepIdx + 1 < seq.stepIds.length) {
            seq.activeStepIdx++;
        } else if (seq.mode === 'once') {
            seq.done = true;
        } else {
            seq.activeStepIdx = 0;
        }
        seq.timer = now;
        seq.stepEntered = true;
        seq.transitionedThisTick = true;
    };

    const runVmSequenceStep = (args, util, stepKind) => {
        const topBlock = findVmEnclosingTopBlock(util);
        const seqName = topBlock && topBlock.opcode === EVENT_SEQUENCE_OPCODE ?
            readVmFieldValue(topBlock, 'SEQ_NAME', 'seq1') : 'seq1';
        const seq = ensureSeqEntry(buildKey(util, seqName, 'seq1'));
        if (seq.paused || seq.done || seq.transitionedThisTick) {
            return;
        }
        const currentId = util && util.thread && typeof util.thread.peekStack === 'function' ?
            util.thread.peekStack() : null;
        const myIdx = currentId && Array.isArray(seq.stepIds) ? seq.stepIds.indexOf(currentId) : -1;
        if (myIdx === -1 || myIdx !== seq.activeStepIdx) {
            return;
        }

        const now = Date.now();
        const runMode = stepKind === 'until' ? 'repeat' : String((args && args.RUN_MODE) || 'once');

        if (stepKind === 'waitUntil') {
            seq.stepEntered = false;
            seq.currentRunEnteredNow = false;
            if (toVmBoolean(args && args.CONDITION)) {
                advanceSeqStep(seq, now);
            }
            return;
        }

        if (stepKind === 'until') {
            if (toVmBoolean(args && args.CONDITION)) {
                advanceSeqStep(seq, now);
                return;
            }
            if (seq.stepEntered) {
                seq.stepEntered = false;
                seq.timer = now;
                seq.currentRunEnteredNow = true;
                util.startBranch(1, false);
                return;
            }
            seq.currentRunEnteredNow = false;
            if (runMode === 'repeat') {
                util.startBranch(1, false);
            }
            return;
        }

        if (seq.stepEntered) {
            seq.stepEntered = false;
            seq.timer = now;
            seq.currentRunEnteredNow = true;
            util.startBranch(1, false);
            return;
        }

        seq.currentRunEnteredNow = false;
        const parsedDur = Number(args && args.DURATION);
        const durMs = Number.isFinite(parsedDur) ? Math.max(0, parsedDur) : 1000;
        if ((now - seq.timer) >= durMs) {
            advanceSeqStep(seq, now);
            return;
        }

        if (runMode === 'repeat') {
            util.startBranch(1, false);
        }
    };

    if (!runtime._primitives[EVENT_SEQ_STEP_OPCODE]) {
        runtime._primitives[EVENT_SEQ_STEP_OPCODE] = (args, util) => runVmSequenceStep(args, util, 'timed');
    }

    if (!runtime._primitives[EVENT_SEQ_WAIT_UNTIL_OPCODE]) {
        runtime._primitives[EVENT_SEQ_WAIT_UNTIL_OPCODE] = (args, util) => runVmSequenceStep(args, util, 'waitUntil');
    }

    if (!runtime._primitives[EVENT_SEQ_STEP_UNTIL_OPCODE]) {
        runtime._primitives[EVENT_SEQ_STEP_UNTIL_OPCODE] = (args, util) => runVmSequenceStep(args, util, 'until');
    }

    if (!runtime._primitives[EVENT_SEQ_NEXT_STEP_OPCODE]) {
        runtime._primitives[EVENT_SEQ_NEXT_STEP_OPCODE] = (args, util) => {
            const topBlock = findVmEnclosingTopBlock(util);
            const seqName = topBlock && topBlock.opcode === EVENT_SEQUENCE_OPCODE ?
                readVmFieldValue(topBlock, 'SEQ_NAME', 'seq1') : 'seq1';
            const seq = ensureSeqEntry(buildKey(util, seqName, 'seq1'));
            advanceSeqStep(seq, Date.now());
            if (topBlock && topBlock.opcode === EVENT_SEQUENCE_OPCODE &&
                typeof util.stopThisScript === 'function') {
                util.stopThisScript();
            }
        };
    }

    if (!runtime._primitives[EVENT_CONTROL_SEQ_OPCODE]) {
        runtime._primitives[EVENT_CONTROL_SEQ_OPCODE] = (args, util) => {
            const seq = ensureSeqEntry(buildKey(util, args && args.SEQ_NAME, 'seq1'));
            const action = String((args && args.ACTION) || 'pause');
            if (action === 'resume') {
                seq.paused = false;
            } else if (action === 'restart') {
                seq.activeStepIdx = 0;
                seq.timer = Date.now();
                seq.started = true;
                seq.stepEntered = true;
                seq.done = false;
                seq.paused = false;
                seq.transitionedThisTick = true;
            } else {
                seq.paused = true;
            }
        };
    }
};

const SEQ_STEP_TYPE_SET = new Set([
    EVENT_SEQ_STEP_OPCODE,
    EVENT_SEQ_WAIT_UNTIL_OPCODE,
    EVENT_SEQ_STEP_UNTIL_OPCODE
]);

/**
 * Prevent invalid block stacking at Blockly drag/connect time:
 * - Directly under `sequence` or chained after a `step ...` block: ONLY `step ...` blocks are allowed.
 * - `step ...` blocks may ONLY attach directly below `sequence` or another `step ...` block.
 * - Directly under `state machine` or chained after `when state is`: ONLY `when state is` is allowed.
 * Normal blocks belong inside the C-mouth (`SUBSTACK`) of `step ...` / `when state is`.
 * @param {object} ScratchBlocks - Blockly instance.
 */
const registerStructuralConnectionRules = ScratchBlocks => {
    const Conn = ScratchBlocks && ScratchBlocks.Connection;
    if (!Conn || !Conn.prototype || typeof Conn.prototype.canConnectWithReason_ !== 'function') {
        return;
    }
    if (Conn.prototype._mkeNonBlockingRulesPatched) {
        return;
    }
    Conn.prototype._mkeNonBlockingRulesPatched = true;
    const origCanConnectWithReason = Conn.prototype.canConnectWithReason_;
    const canConnectCode = typeof Conn.CAN_CONNECT === 'number' ? Conn.CAN_CONNECT : 0;
    const rejectCode = typeof Conn.REASON_CHECKS_FAILED === 'number' ? Conn.REASON_CHECKS_FAILED : 2;
    const prevStmtType = typeof ScratchBlocks.PREVIOUS_STATEMENT === 'number' ?
        ScratchBlocks.PREVIOUS_STATEMENT :
        3;
    const nextStmtType = typeof ScratchBlocks.NEXT_STATEMENT === 'number' ?
        ScratchBlocks.NEXT_STATEMENT :
        4;

    Conn.prototype.canConnectWithReason_ = function (target) {
        const baseReason = origCanConnectWithReason.call(this, target);
        if (baseReason !== canConnectCode || !target) {
            return baseReason;
        }
        const isStmtPair = (this.type === prevStmtType || this.type === nextStmtType) &&
            (target.type === prevStmtType || target.type === nextStmtType);
        if (!isStmtPair || typeof this.isSuperior !== 'function') {
            return baseReason;
        }

        const superiorConn = this.isSuperior() ? this : target;
        const inferiorConn = this.isSuperior() ? target : this;
        const blockA = typeof superiorConn.getSourceBlock === 'function' ? superiorConn.getSourceBlock() : null;
        const blockB = typeof inferiorConn.getSourceBlock === 'function' ? inferiorConn.getSourceBlock() : null;
        if (!blockA || !blockB) {
            return baseReason;
        }
        if ((typeof blockA.isShadow === 'function' && blockA.isShadow()) ||
            (typeof blockB.isShadow === 'function' && blockB.isShadow())) {
            return baseReason;
        }

        const isStructuralPairAllowed = (supConn, blkA, infConn, blkB) => {
            const isNextChain = supConn === blkA.nextConnection;
            const parentAllowsSeqStep = isNextChain &&
                (blkA.type === EVENT_SEQUENCE_OPCODE || SEQ_STEP_TYPE_SET.has(blkA.type));
            const childIsSeqStep = SEQ_STEP_TYPE_SET.has(blkB.type);

            // `sequence` top-chain accepts ONLY `step ...` blocks; `step ...` ONLY snaps onto `sequence` chain.
            if (parentAllowsSeqStep && !childIsSeqStep) {
                return false;
            }
            if (childIsSeqStep && !parentAllowsSeqStep) {
                return false;
            }

            const parentAllowsWhenState = isNextChain &&
                (blkA.type === EVENT_STATE_MACHINE_OPCODE || blkA.type === EVENT_WHEN_STATE_OPCODE);
            const childIsWhenState = blkB.type === EVENT_WHEN_STATE_OPCODE;

            // `state machine` top-chain accepts ONLY `when state is`; `when state is` ONLY snaps there.
            if (parentAllowsWhenState && !childIsWhenState) {
                return false;
            }
            if (childIsWhenState && !parentAllowsWhenState) {
                return false;
            }

            return true;
        };

        if (!isStructuralPairAllowed(superiorConn, blockA, inferiorConn, blockB)) {
            return rejectCode;
        }

        // Prevent C-block SUBSTACK insertion markers from splicing `blockA` into an incompatible outer chain
        // (which throws `Connection checks failed` inside `Connection.connect_` -> `previousParentConnection.connect`).
        if (superiorConn !== blockA.nextConnection &&
            superiorConn.type === nextStmtType &&
            inferiorConn === blockB.previousConnection &&
            inferiorConn.targetConnection &&
            blockA.previousConnection) {
            const outerParentConn = inferiorConn.targetConnection;
            const outerParentBlock = typeof outerParentConn.getSourceBlock === 'function' ?
                outerParentConn.getSourceBlock() :
                null;
            if (outerParentBlock && outerParentBlock !== blockA &&
                !(typeof outerParentBlock.isShadow === 'function' && outerParentBlock.isShadow()) &&
                !isStructuralPairAllowed(outerParentConn, outerParentBlock, blockA.previousConnection, blockA)) {
                return rejectCode;
            }
        }

        return baseReason;
    };
};

const registerNonBlockingStateBlocks = (ScratchBlocks, vm = null) => {
    if (!ScratchBlocks || !ScratchBlocks.Blocks) {
        return;
    }
    registerStateMachineBlockDefinitions(ScratchBlocks);
    registerStructuralConnectionRules(ScratchBlocks);
    registerArduinoStateGenerators(ScratchBlocks);
    registerPythonStateGenerators(ScratchBlocks);
    registerSpriteStateRuntime(vm);
};

export {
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
    getSequenceToolboxSnippet,
    getStateMachineBlocksXml,
    getStateMachineToolboxSnippet,
    registerNonBlockingStateBlocks
};
