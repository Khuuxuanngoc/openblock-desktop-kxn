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
    runtime._primitives.__mkeBuiltinBugfixesPatched = true;
};

export {
    patchVmBuiltinBugfixes
};
