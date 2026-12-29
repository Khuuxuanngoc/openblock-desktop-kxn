/**
 * Patch upstream `openblock-vm` primitive bugs without modifying `node_modules`.
 *
 * Root cause fixed:
 * In `openblock-vm/src/blocks/scratch3_data.js` (`setVariableTo`), upstream wrote
 * `if (args.VALUE) { variable.value = args.VALUE; }`. In JavaScript, `0`, `false`,
 * and `""` are falsy, so computed arithmetic results like `1 - 1` (`0`) are silently
 * dropped and fail to update the variable.
 * @param {object} vm - OpenBlock VM instance.
 */
const patchVmBuiltinBugfixes = vm => {
    const runtime = vm && vm.runtime;
    if (!runtime || !runtime._primitives || runtime._primitives.__mkeBuiltinBugfixesPatched) {
        return;
    }

    const patchedSetVariableTo = function (args, util) {
        if (!args || !args.VARIABLE || !util || !util.target) {
            return;
        }
        const variable = util.target.lookupOrCreateVariable(
            args.VARIABLE.id,
            args.VARIABLE.name
        );
        if (typeof args.VALUE !== 'undefined' && args.VALUE !== null) {
            variable.value = args.VALUE;
        }
        if (variable.isCloud) {
            util.ioQuery('cloud', 'requestUpdateVariable', [variable.name, args.VALUE]);
        }
    };

    runtime._primitives.data_setvariableto = patchedSetVariableTo;

    if (typeof runtime.getCurrentDeviceExtensionLibrary === 'function') {
        const origGetLibs = runtime.getCurrentDeviceExtensionLibrary.bind(runtime);
        runtime.getCurrentDeviceExtensionLibrary = () => {
            const raw = origGetLibs();
            const out = [];
            const pushStrings = val => {
                if (typeof val === 'string') {
                    const clean = val.trim();
                    if (clean && !out.includes(clean)) {
                        out.push(clean);
                    }
                } else if (Array.isArray(val)) {
                    val.forEach(pushStrings);
                }
            };
            pushStrings(raw);
            return out;
        };
    }

    const stageTarget = typeof runtime.getTargetForStage === 'function' ? runtime.getTargetForStage() : null;
    const BlocksProto = stageTarget && stageTarget.blocks ? Object.getPrototypeOf(stageTarget.blocks) : null;
    if (BlocksProto && typeof BlocksProto.blocklyListen === 'function' &&
        !BlocksProto.__mkeSafeBlocklyListenPatched) {
        BlocksProto.__mkeSafeBlocklyListenPatched = true;
        const origBlocklyListen = BlocksProto.blocklyListen;
        const codeSyncTypes = new Set([
            'create',
            'change',
            'move',
            'endDrag',
            'delete',
            'var_create',
            'var_rename',
            'var_delete'
        ]);
        BlocksProto.blocklyListen = function (e) {
            try {
                return origBlocklyListen.call(this, e);
            } catch (err) {
                if (e && codeSyncTypes.has(e.type) &&
                    this && this.runtime && typeof this.runtime.requestCodeUpdate === 'function') {
                    this.runtime.requestCodeUpdate();
                }
                return null;
            }
        };
    }

    runtime._primitives.__mkeBuiltinBugfixesPatched = true;
};

export {
    patchVmBuiltinBugfixes
};
