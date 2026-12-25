/**
 * Generate a monotonic hexadecimal timestamp suffix for unique Board / Extension / Tutorial IDs.
 * @returns {string} lowercase hexadecimal timestamp string.
 */
const createTimestampHex = () => Math.floor(Date.now()).toString(16);

/**
 * Generate a 4-byte (8 lowercase hex chars) timestamp identifier from current time (`Date.now() >>> 0`).
 * @returns {string} 8-character lowercase hex string.
 */
const createTimestamp4ByteHex = () => (Date.now() >>> 0)
    .toString(16)
    .padStart(8, '0');

/**
 * Append a 4-byte hexadecimal timestamp suffix onto a sanitized base identifier,
 * replacing any existing trailing 8-hex-digit suffix so repeated clicks stay clean.
 * @param {string} baseId - sanitized base identifier.
 * @param {string} [separator] - separator character (`'-'` or `'_'`).
 * @returns {string} identifier suffixed with `4-byte` hex timestamp.
 */
const append4ByteHexSuffix = (baseId, separator = '-') => {
    const cleanBase = String(baseId || '')
        .trim()
        .replace(/[-_][0-9a-f]{8}$/i, '');
    const hex = createTimestamp4ByteHex();
    if (!cleanBase) {
        return `tutorial-${hex}`;
    }
    return `${cleanBase}${separator}${hex}`;
};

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
    append4ByteHexSuffix,
    appendHexSuffix,
    createTimestamp4ByteHex,
    createTimestampHex
};
