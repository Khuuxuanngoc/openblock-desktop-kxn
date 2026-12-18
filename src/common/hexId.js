/**
 * Generate a monotonic hexadecimal timestamp suffix for unique Board / Extension / Tutorial IDs.
 * @returns {string} lowercase hexadecimal timestamp string.
 */
const createTimestampHex = () => Math.floor(Date.now()).toString(16);

/**
 * Append a hexadecimal suffix onto a sanitized base identifier without duplicating an existing suffix.
 * @param {string} baseId - sanitized identifier base.
 * @param {string} [hexSuffix] - hex suffix (defaults to current timestamp hex).
 * @param {string} [separator] - separator character (`'_'` or `'-'`).
 * @returns {string} suffixed identifier or empty string if base is empty.
 */
const appendHexSuffix = (baseId, hexSuffix = '', separator = '_') => {
    const cleanBase = String(baseId || '').trim();
    if (!cleanBase) {
        return '';
    }
    const suffix = String(hexSuffix || createTimestampHex()).trim()
        .toLowerCase();
    if (!suffix) {
        return cleanBase;
    }
    const suffixToken = `${separator}${suffix}`;
    if (cleanBase.toLowerCase().endsWith(suffixToken)) {
        return cleanBase;
    }
    return `${cleanBase}${suffixToken}`;
};

module.exports = {
    appendHexSuffix,
    createTimestampHex
};
