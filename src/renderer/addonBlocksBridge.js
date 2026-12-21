import ScratchBlocks from 'openblock-blocks';

const patchedBlocks = new Map();
const patchedGenerators = new Map();
const registeredBlockPacks = new Map();
const toolboxModifiers = new Set();
const originalSnapshots = new Map();
const generatorSnapshots = new Map();

let activeVm = null;
let toolboxRefreshRevision = 0;

/**
 * Resolve localized text or plain string against current `ScratchBlocks.ScratchMsgs.currentLocale_`.
 * @param {string|object|null} value - plain string or `{en, vi, ...}` dictionary.
 * @returns {string} localized string.
 */
const resolveBlockLocaleText = value => {
    if (typeof value === 'string') {
        return value;
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        const current = String(
            (ScratchBlocks && ScratchBlocks.ScratchMsgs && ScratchBlocks.ScratchMsgs.currentLocale_) || 'en'
        ).toLowerCase();
        const short = current.split(/[-_]/)[0];
        if (typeof value[current] === 'string') {
            return value[current];
        }
        if (typeof value[short] === 'string') {
            return value[short];
        }
        if (current.startsWith('vi') && typeof value.vi === 'string') {
            return value.vi;
        }
        if (typeof value.en === 'string') {
            return value.en;
        }
        const first = Object.values(value).find(v => typeof v === 'string');
        return first || '';
    }
    return '';
};

/**
 * Escape XML attribute characters safely.
 * @param {string} raw - arbitrary text.
 * @returns {string} XML-escaped string.
 */
const escapeXmlAttr = raw => String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Snapshot original Blockly/Generator/VM definitions for a blockType once before any OTA patch mutates them.
 * @param {string} blockType - canonical Blockly block opcode (e.g. `control_wait`).
 * @returns {object} saved snapshot record.
 */
const ensureOriginalSnapshot = blockType => {
    if (originalSnapshots.has(blockType)) {
        return originalSnapshots.get(blockType);
    }
    const runtime = activeVm && activeVm.runtime;
    const snap = {
        hadBlockDef: Object.prototype.hasOwnProperty.call(ScratchBlocks.Blocks, blockType),
        blockDef: ScratchBlocks.Blocks[blockType],
        hadArduino: Boolean(
            ScratchBlocks.Arduino &&
            Object.prototype.hasOwnProperty.call(ScratchBlocks.Arduino, blockType)
        ),
        arduino: ScratchBlocks.Arduino ? ScratchBlocks.Arduino[blockType] : null,
        hadPython: Boolean(
            ScratchBlocks.Python &&
            Object.prototype.hasOwnProperty.call(ScratchBlocks.Python, blockType)
        ),
        python: ScratchBlocks.Python ? ScratchBlocks.Python[blockType] : null,
        hadPrimitive: Boolean(
            runtime && runtime._primitives &&
            Object.prototype.hasOwnProperty.call(runtime._primitives, blockType)
        ),
        primitive: runtime && runtime._primitives ? runtime._primitives[blockType] : null,
        hadHat: Boolean(
            runtime && runtime._hats &&
            Object.prototype.hasOwnProperty.call(runtime._hats, blockType)
        ),
        hat: runtime && runtime._hats ? runtime._hats[blockType] : null,
        messages: new Map()
    };
    originalSnapshots.set(blockType, snap);
    return snap;
};

/**
 * Save original `ScratchBlocks.Msg[key]` before overwriting it so Reset restores original text cleanly.
 * @param {object} snapshot - block snapshot record.
 * @param {string} msgKey - Blockly message key.
 */
const snapshotMessageKey = (snapshot, msgKey) => {
    if (!snapshot || !msgKey || snapshot.messages.has(msgKey)) {
        return;
    }
    const locales = (ScratchBlocks.ScratchMsgs && ScratchBlocks.ScratchMsgs.locales) || {};
    const enLocale = locales.en || {};
    const viLocale = locales.vi || {};
    snapshot.messages.set(msgKey, {
        hadMsg: Object.prototype.hasOwnProperty.call(ScratchBlocks.Msg, msgKey),
        msgVal: ScratchBlocks.Msg[msgKey],
        hadEn: Object.prototype.hasOwnProperty.call(enLocale, msgKey),
        enVal: enLocale[msgKey],
        hadVi: Object.prototype.hasOwnProperty.call(viLocale, msgKey),
        viVal: viLocale[msgKey]
    });
};

/**
 * Apply a single `patchBlock` descriptor onto `ScratchBlocks` and `vm.runtime`.
 * @param {string} blockType - target opcode.
 * @param {object} patch - override descriptor `{json, init, colour, arduino, python, sprite, hat, messages}`.
 */
const applySingleBlockPatch = (blockType, patch) => {
    const snap = ensureOriginalSnapshot(blockType);

    if (patch.messages && typeof patch.messages === 'object') {
        const locales = (ScratchBlocks.ScratchMsgs && ScratchBlocks.ScratchMsgs.locales) || {};
        ['en', 'vi'].forEach(lang => {
            if (patch.messages[lang] && typeof patch.messages[lang] === 'object') {
                if (!locales[lang]) {
                    locales[lang] = {};
                }
                Object.keys(patch.messages[lang]).forEach(msgKey => {
                    snapshotMessageKey(snap, msgKey);
                    locales[lang][msgKey] = patch.messages[lang][msgKey];
                });
            }
        });
        if (patch.messages.common && typeof patch.messages.common === 'object') {
            Object.keys(patch.messages.common).forEach(msgKey => {
                snapshotMessageKey(snap, msgKey);
                ScratchBlocks.Msg[msgKey] = patch.messages.common[msgKey];
            });
        }
        const currentLocale = String(
            (ScratchBlocks.ScratchMsgs && ScratchBlocks.ScratchMsgs.currentLocale_) || 'en'
        ).toLowerCase();
        const short = currentLocale.split(/[-_]/)[0];
        const activePatchMsgs = patch.messages[currentLocale] || patch.messages[short] || patch.messages.en;
        if (activePatchMsgs && typeof activePatchMsgs === 'object') {
            Object.keys(activePatchMsgs).forEach(msgKey => {
                ScratchBlocks.Msg[msgKey] = activePatchMsgs[msgKey];
            });
        }
    }

    if (typeof patch.init === 'function') {
        ScratchBlocks.Blocks[blockType] = {
            init: function () {
                patch.init.call(this, ScratchBlocks, snap.blockDef);
            }
        };
    } else if (patch.json && typeof patch.json === 'object') {
        const jsonSpec = Object.assign({}, patch.json);
        ScratchBlocks.Blocks[blockType] = {
            init: function () {
                this.jsonInit(jsonSpec);
            }
        };
    } else if (patch.colour || patch.colourSecondary || patch.colourTertiary || patch.text) {
        const baseDef = snap.blockDef;
        if (baseDef && typeof baseDef.init === 'function') {
            ScratchBlocks.Blocks[blockType] = {
                init: function () {
                    baseDef.init.call(this);
                    if (patch.colour && typeof this.setColour === 'function') {
                        this.setColour(
                            patch.colour,
                            patch.colourSecondary || patch.colour,
                            patch.colourTertiary || patch.colourSecondary || patch.colour
                        );
                    }
                }
            };
        }
    }

    if (typeof patch.arduino === 'function' && ScratchBlocks.Arduino) {
        ScratchBlocks.Arduino[blockType] = block => patch.arduino(block, ScratchBlocks, snap.arduino);
    }

    if (typeof patch.python === 'function' && ScratchBlocks.Python) {
        ScratchBlocks.Python[blockType] = block => patch.python(block, ScratchBlocks, snap.python);
    }

    const runtime = activeVm && activeVm.runtime;
    if (runtime) {
        if (typeof patch.sprite === 'function' && runtime._primitives) {
            runtime._primitives[blockType] = (args, util) => patch.sprite(args, util, snap.primitive);
        }
        if (patch.hat && runtime._hats) {
            runtime._hats[blockType] = Object.assign({}, patch.hat);
        }
    }
};

/**
 * Determine Blockly extension array and output metadata for simplified block descriptors.
 * @param {object} blockSpec - simplified or full JSON block spec.
 * @returns {object} Blockly `jsonInit` object.
 */
const buildBlockJsonFromSpec = blockSpec => {
    if (blockSpec.json && typeof blockSpec.json === 'object') {
        return Object.assign({
            colour: blockSpec.colour || '#4C97FF',
            colourSecondary: blockSpec.colourSecondary || '#3373CC',
            colourTertiary: blockSpec.colourTertiary || '#2E5EA8'
        }, blockSpec.json);
    }

    const kind = String(blockSpec.type || 'command').toLowerCase();
    const out = {
        message0: resolveBlockLocaleText(blockSpec.text || blockSpec.message0 || blockSpec.opcode),
        args0: Array.isArray(blockSpec.args) ? blockSpec.args : (Array.isArray(blockSpec.args0) ? blockSpec.args0 : []),
        colour: blockSpec.colour || '#4C97FF',
        colourSecondary: blockSpec.colourSecondary || '#3373CC',
        colourTertiary: blockSpec.colourTertiary || '#2E5EA8'
    };

    if (kind === 'reporter') {
        out.extensions = ['output_string'];
    } else if (kind === 'number') {
        out.extensions = ['output_number'];
    } else if (kind === 'boolean') {
        out.extensions = ['output_boolean'];
    } else if (kind === 'hat') {
        out.extensions = ['shape_hat'];
    } else if (kind === 'c_block' || kind === 'loop') {
        out.extensions = ['shape_statement'];
    } else {
        out.extensions = ['shape_statement'];
    }
    return out;
};

/**
 * Resolve full opcode for a block inside a custom Addon Block Pack.
 * @param {string} packId - pack identifier.
 * @param {object} blockSpec - block descriptor.
 * @returns {string} full Blockly opcode.
 */
const resolvePackBlockOpcode = (packId, blockSpec) => {
    const raw = String((blockSpec && (blockSpec.opcode || blockSpec.blockType)) || '').trim();
    if (!raw) {
        return `${packId}_block`;
    }
    if (raw.includes('_')) {
        return raw;
    }
    return `${packId}_${raw}`;
};

/**
 * Register a Pack's blocks, Arduino/Python generators, and Sprite primitives onto `ScratchBlocks` & `vm.runtime`.
 * @param {object} pack - normalized block pack descriptor.
 */
const applySingleBlockPack = pack => {
    const blocks = Array.isArray(pack.blocks) ? pack.blocks : [];
    const runtime = activeVm && activeVm.runtime;

    blocks.forEach(rawSpec => {
        if (!rawSpec || typeof rawSpec !== 'object') {
            return;
        }
        const blockType = resolvePackBlockOpcode(pack.id, rawSpec);
        const mergedSpec = Object.assign({
            colour: pack.colour || '#4C97FF',
            colourSecondary: pack.secondaryColour || '#3373CC',
            colourTertiary: pack.tertiaryColour || '#2E5EA8'
        }, rawSpec);
        const snap = ensureOriginalSnapshot(blockType);
        const jsonSpec = buildBlockJsonFromSpec(mergedSpec);

        ScratchBlocks.Blocks[blockType] = {
            init: function () {
                this.jsonInit(jsonSpec);
            }
        };

        if (typeof rawSpec.arduino === 'function' && ScratchBlocks.Arduino) {
            ScratchBlocks.Arduino[blockType] = block => rawSpec.arduino(block, ScratchBlocks, snap.arduino);
        }
        if (typeof rawSpec.python === 'function' && ScratchBlocks.Python) {
            ScratchBlocks.Python[blockType] = block => rawSpec.python(block, ScratchBlocks, snap.python);
        }
        if (runtime) {
            if (typeof rawSpec.sprite === 'function' && runtime._primitives) {
                runtime._primitives[blockType] = (args, util) => rawSpec.sprite(args, util, snap.primitive);
            }
            if (String(rawSpec.type || '').toLowerCase() === 'hat' && runtime._hats) {
                runtime._hats[blockType] = Object.assign({
                    restartExistingThreads: true,
                    edgeActivated: false
                }, rawSpec.hat || {});
            }
        }
    });
};

/**
 * Build `<category ...>...</category>` XML string for an Addon Block Pack.
 * @param {object} pack - block pack definition.
 * @returns {string} category XML fragment.
 */
const buildPackCategoryXml = pack => {
    if (typeof pack.toolboxXml === 'string' && pack.toolboxXml.trim()) {
        return pack.toolboxXml;
    }
    const categoryLabel = escapeXmlAttr(resolveBlockLocaleText(pack.name || pack.id));
    const colour = escapeXmlAttr(pack.colour || '#4C97FF');
    const secondary = escapeXmlAttr(pack.secondaryColour || '#3373CC');
    const blocks = Array.isArray(pack.blocks) ? pack.blocks : [];

    const blockItemsXml = blocks.map(spec => {
        if (typeof spec.toolboxXml === 'string' && spec.toolboxXml.trim()) {
            return spec.toolboxXml;
        }
        const blockType = escapeXmlAttr(resolvePackBlockOpcode(pack.id, spec));
        return `<block type="${blockType}" id="${blockType}"></block>`;
    }).join('\n');

    return [
        `<category name="${categoryLabel}" id="${escapeXmlAttr(pack.id)}" ` +
        `colour="${colour}" secondaryColour="${secondary}" data-addon-rev="${toolboxRefreshRevision}">`,
        blockItemsXml,
        '<sep gap="36"/>',
        '</category>'
    ].join('\n');
};

/**
 * Trigger live Toolbox XML rebuild and C++/Python code regeneration inside active workspace.
 */
const refreshBlocksAndCode = () => {
    toolboxRefreshRevision += 1;
    if (activeVm && activeVm.runtime) {
        if (typeof activeVm.runtime.getTargetForStage === 'function' && activeVm.runtime.getTargetForStage()) {
            activeVm.runtime.emit('DEVICE_EXTENSION_REMOVED');
        }
        activeVm.runtime.emit('CODE_NEED_UPDATE');
    }
};

/**
 * Resolve a ScratchBlocks code generator namespace (`Arduino`, `Python`, etc.) case-insensitively.
 * @param {string} targetLang - generator identifier (`arduino`, `python`, or key on `ScratchBlocks`).
 * @returns {object} resolved `{key, generator}` pair or null.
 */
const resolveGeneratorTarget = targetLang => {
    const clean = String(targetLang || '').trim();
    if (!clean || !ScratchBlocks) {
        return null;
    }
    const lower = clean.toLowerCase();
    const mappedKey = lower === 'arduino' || lower === 'cpp' || lower === 'c' ?
        'Arduino' :
        (lower === 'python' || lower === 'py' ? 'Python' : clean);
    const gen = ScratchBlocks[mappedKey];
    return gen && typeof gen === 'object' ? {key: mappedKey, generator: gen} : null;
};

/**
 * Apply a `patchGenerator` wrapper onto `ScratchBlocks.Arduino` or `ScratchBlocks.Python` safely.
 * @param {string} targetLang - generator key (`arduino` or `python`).
 * @param {object} patch - `{finish?: Function}` override descriptor.
 */
const applySingleGeneratorPatch = (targetLang, patch) => {
    const resolved = resolveGeneratorTarget(targetLang);
    if (!resolved || !patch || typeof patch !== 'object') {
        return;
    }
    const {key, generator} = resolved;
    if (!generatorSnapshots.has(key)) {
        generatorSnapshots.set(key, {
            hadFinish: typeof generator.finish === 'function',
            finish: generator.finish
        });
    }
    const snap = generatorSnapshots.get(key);
    if (typeof patch.finish === 'function') {
        const origFinish = typeof snap.finish === 'function' ?
            code => snap.finish.call(generator, code) :
            code => String(code || '');
        generator.finish = code => patch.finish(code, origFinish, ScratchBlocks);
    }
};

/**
 * Re-apply all currently registered Addon Block Packs and per-block Patches (safe after extension reloads).
 */
const reapplyAllBlockOverrides = () => {
    registeredBlockPacks.forEach(pack => applySingleBlockPack(pack));
    patchedBlocks.forEach((patch, blockType) => applySingleBlockPatch(blockType, patch));
    patchedGenerators.forEach((patch, langKey) => {
        applySingleGeneratorPatch(langKey, patch);
    });
};

/**
 * Attach live `OpenBlock VM` instance to the Addon Blocks Bridge so block patches & packs stay applied
 * across device switches, extension loads, and live workspace edits.
 * @param {object} vm - OpenBlock VM instance.
 */
const attachVmToBlocksBridge = vm => {
    if (!vm || activeVm === vm) {
        return;
    }
    activeVm = vm;
    if (vm.runtime && !vm.runtime.__addonBlocksBridgeAttached) {
        vm.runtime.__addonBlocksBridgeAttached = true;
        vm.runtime.on('DEVICE_EXTENSION_ADDED', () => {
            reapplyAllBlockOverrides();
        });
        vm.runtime.on('SCRATCH_EXTENSION_ADDED', () => {
            reapplyAllBlockOverrides();
        });
    }
    reapplyAllBlockOverrides();
};

/**
 * Patch a target code generator (for example header/footer comments inside `Arduino.finish` or `Python.finish`).
 * @param {string} targetLang - `'arduino'` or `'python'`.
 * @param {object} patch - `{finish: (code, origFinish, ScratchBlocks) => string}`.
 */
const patchGenerator = (targetLang, patch = {}) => {
    const resolved = resolveGeneratorTarget(targetLang);
    if (!resolved || !patch || typeof patch !== 'object') {
        return;
    }
    patchedGenerators.set(resolved.key, patch);
    applySingleGeneratorPatch(resolved.key, patch);
    refreshBlocksAndCode();
};

/**
 * Return the live `ScratchBlocks` (`Blockly`) singleton shared with OpenBlock GUI.
 * @returns {object} `ScratchBlocks` namespace.
 */
const getScratchBlocksInstance = () => ScratchBlocks;

/**
 * Patch or override ANY block in OpenBlock (built-in `control_wait`, Arduino pins, Sprite motion, or extensions).
 * @param {string} blockType - Blockly block opcode (e.g. `control_wait`, `arduino_pin_setDigitalOutput`).
 * @param {object} patch - `{json?, init?, colour?, arduino?, python?, sprite?, hat?, messages?}`.
 */
const patchBlock = (blockType, patch = {}) => {
    const cleanType = String(blockType || '').trim();
    if (!cleanType || !patch || typeof patch !== 'object') {
        return;
    }
    patchedBlocks.set(cleanType, patch);
    applySingleBlockPatch(cleanType, patch);
    refreshBlocksAndCode();
};

/**
 * Register a complete custom Block Pack (category + blocks + C++/Python/Sprite logic) from `myBlockAddon`.
 * @param {object} pack - `{id, target: 'device'|'sprite'|'both', name, colour, secondaryColour, blocks}`.
 */
const registerBlockPack = pack => {
    if (!pack || !pack.id) {
        return;
    }
    const normalized = Object.assign({
        target: 'both',
        colour: '#4C97FF',
        secondaryColour: '#3373CC',
        tertiaryColour: '#2E5EA8',
        blocks: []
    }, pack, {
        id: String(pack.id).trim()
    });
    registeredBlockPacks.set(normalized.id, normalized);
    applySingleBlockPack(normalized);
    refreshBlocksAndCode();
};

/**
 * Register a custom Toolbox XML transformer function `(xml, context) => nextXml`.
 * Useful for adding, hiding, or reordering blocks inside built-in categories like `Control` or `Events`.
 * @param {Function} modifierFn - transformer function receiving `(xml, context)`.
 * @returns {Function} unregister function.
 */
const registerToolboxModifier = modifierFn => {
    if (typeof modifierFn !== 'function') {
        return () => {};
    }
    toolboxModifiers.add(modifierFn);
    refreshBlocksAndCode();
    return () => {
        toolboxModifiers.delete(modifierFn);
        refreshBlocksAndCode();
    };
};

/**
 * Apply active Addon Block Packs and Toolbox Modifiers onto generated `makeToolboxXML` output.
 * @param {string} xmlString - base `<xml>...</xml>` toolbox string.
 * @param {object} context - `{isInitialSetup, device, isStage, targetId, isRealtimeMode}`.
 * @returns {string} final transformed toolbox XML.
 */
const applyRegisteredToolboxOverrides = (xmlString, context = {}) => {
    let nextXml = String(xmlString || '');
    const isDeviceMode = Boolean(context.device && !context.isRealtimeMode);
    const activeTarget = isDeviceMode ? 'device' : 'sprite';

    const matchingPacks = [];
    registeredBlockPacks.forEach(pack => {
        const target = String(pack.target || 'both').toLowerCase();
        if (target === 'both' || target === activeTarget) {
            matchingPacks.push(buildPackCategoryXml(pack));
        }
    });

    if (matchingPacks.length > 0 && nextXml.includes('</xml>')) {
        const sep = '<sep gap="36"/>';
        nextXml = nextXml.replace('</xml>', `${sep}\n${matchingPacks.join(`\n${sep}\n`)}\n</xml>`);
    }

    toolboxModifiers.forEach(modifier => {
        try {
            const modified = modifier(nextXml, context, ScratchBlocks);
            if (typeof modified === 'string' && modified.trim()) {
                nextXml = modified;
            }
        } catch (err) {
            // Preserve valid toolbox XML if an addon modifier fails.
        }
    });

    return nextXml;
};

/**
 * Restore all patched blocks, generators, messages, and custom packs back to OpenBlock built-in defaults.
 */
const resetAllBlockOverrides = () => {
    const runtime = activeVm && activeVm.runtime;
    const locales = (ScratchBlocks.ScratchMsgs && ScratchBlocks.ScratchMsgs.locales) || {};

    originalSnapshots.forEach((snap, blockType) => {
        if (snap.hadBlockDef) {
            ScratchBlocks.Blocks[blockType] = snap.blockDef;
        } else {
            delete ScratchBlocks.Blocks[blockType];
        }

        if (ScratchBlocks.Arduino) {
            if (snap.hadArduino) {
                ScratchBlocks.Arduino[blockType] = snap.arduino;
            } else {
                delete ScratchBlocks.Arduino[blockType];
            }
        }

        if (ScratchBlocks.Python) {
            if (snap.hadPython) {
                ScratchBlocks.Python[blockType] = snap.python;
            } else {
                delete ScratchBlocks.Python[blockType];
            }
        }

        if (runtime && runtime._primitives) {
            if (snap.hadPrimitive) {
                runtime._primitives[blockType] = snap.primitive;
            } else {
                delete runtime._primitives[blockType];
            }
        }

        if (runtime && runtime._hats) {
            if (snap.hadHat) {
                runtime._hats[blockType] = snap.hat;
            } else {
                delete runtime._hats[blockType];
            }
        }

        snap.messages.forEach((msgSnap, msgKey) => {
            if (msgSnap.hadMsg) {
                ScratchBlocks.Msg[msgKey] = msgSnap.msgVal;
            } else {
                delete ScratchBlocks.Msg[msgKey];
            }
            if (locales.en) {
                if (msgSnap.hadEn) {
                    locales.en[msgKey] = msgSnap.enVal;
                } else {
                    delete locales.en[msgKey];
                }
            }
            if (locales.vi) {
                if (msgSnap.hadVi) {
                    locales.vi[msgKey] = msgSnap.viVal;
                } else {
                    delete locales.vi[msgKey];
                }
            }
        });
    });

    generatorSnapshots.forEach((genSnap, key) => {
        const gen = ScratchBlocks && ScratchBlocks[key];
        if (gen) {
            if (genSnap.hadFinish) {
                gen.finish = genSnap.finish;
            } else {
                delete gen.finish;
            }
        }
    });

    patchedBlocks.clear();
    patchedGenerators.clear();
    registeredBlockPacks.clear();
    toolboxModifiers.clear();
    originalSnapshots.clear();
    generatorSnapshots.clear();
    refreshBlocksAndCode();
};

/**
 * Return count summary of active block-level overrides for Addon Manager diagnostics.
 * @returns {{patchedCount: number, packCount: number, modifierCount: number}} stats.
 */
const getBlockAddonStats = () => ({
    patchedCount: patchedBlocks.size,
    packCount: registeredBlockPacks.size,
    modifierCount: toolboxModifiers.size
});

export {
    applyRegisteredToolboxOverrides,
    attachVmToBlocksBridge,
    buildBlockJsonFromSpec,
    buildPackCategoryXml,
    getBlockAddonStats,
    getScratchBlocksInstance,
    patchBlock,
    patchGenerator,
    reapplyAllBlockOverrides,
    refreshBlocksAndCode,
    registerBlockPack,
    registerToolboxModifier,
    resetAllBlockOverrides,
    resolveBlockLocaleText,
    resolvePackBlockOpcode
};
