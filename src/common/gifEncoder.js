/**
 * Pure-JS GIF89a encoder supporting multi-frame animations, local/global 256-color quantization,
 * clean disposal method 2 (no frame ghosting), and optional transparent index 0.
 * Zero native or external dependencies — safe in Electron renderer, browser, and Node tests.
 */

/**
 * Compute squared Euclidean distance between two RGB triples.
 * @param {number} r1 - red 1.
 * @param {number} g1 - green 1.
 * @param {number} b1 - blue 1.
 * @param {number} r2 - red 2.
 * @param {number} g2 - green 2.
 * @param {number} b2 - blue 2.
 * @returns {number} squared RGB distance.
 */
const rgbDistSq = (r1, g1, b1, r2, g2, b2) => {
    const dr = r1 - r2;
    const dg = g1 - g2;
    const db = b1 - b2;
    return (dr * dr) + (dg * dg) + (db * db);
};

/**
 * Build an up-to-256-color palette for a frame using exact colors when <= maxColors,
 * falling back to fast median-cut quantization for photos/gradients.
 * Slot 0 is reserved for transparency when `hasTransparency` is true.
 * @param {Uint8ClampedArray|Uint8Array} rgba - frame RGBA pixel buffer.
 * @param {boolean} hasTransparency - whether frame uses alpha < 128 transparency.
 * @returns {{palette: Uint8Array, hasTransparentPixels: boolean}} flat RGB palette (768 bytes) + transparency flag.
 */
const buildFramePalette = (rgba, hasTransparency) => {
    let hasTransparentPixels = false;
    const exactColorCounts = new Map();
    const totalPixels = Math.floor(rgba.length / 4);
    const sampleStride = totalPixels > 250000 ? 2 : 1;

    for (let p = 0; p < totalPixels; p += sampleStride) {
        const off = p * 4;
        const a = rgba[off + 3];
        if (hasTransparency && a < 128) {
            hasTransparentPixels = true;
            continue;
        }
        const key = (rgba[off] << 16) | (rgba[off + 1] << 8) | rgba[off + 2];
        exactColorCounts.set(key, (exactColorCounts.get(key) || 0) + 1);
    }

    const maxOpaqueColors = hasTransparentPixels ? 255 : 256;
    const palette = new Uint8Array(256 * 3);
    const startIdx = hasTransparentPixels ? 1 : 0;

    if (exactColorCounts.size <= maxOpaqueColors) {
        let idx = startIdx;
        exactColorCounts.forEach((_, rgbKey) => {
            if (idx < 256) {
                palette[idx * 3] = (rgbKey >> 16) & 0xff;
                palette[(idx * 3) + 1] = (rgbKey >> 8) & 0xff;
                palette[(idx * 3) + 2] = rgbKey & 0xff;
                idx++;
            }
        });
        return {palette, hasTransparentPixels};
    }

    // Median-cut quantization over quantized 5-bit/channel buckets (~32k space, super fast).
    const bucketCounts = new Map();
    exactColorCounts.forEach((count, rgbKey) => {
        const r = (rgbKey >> 16) & 0xf8;
        const g = (rgbKey >> 8) & 0xf8;
        const b = rgbKey & 0xf8;
        const qKey = (r << 16) | (g << 8) | b;
        bucketCounts.set(qKey, (bucketCounts.get(qKey) || 0) + count);
    });

    const entries = [];
    bucketCounts.forEach((count, qKey) => {
        entries.push({
            r: ((qKey >> 16) & 0xff) + 4,
            g: ((qKey >> 8) & 0xff) + 4,
            b: (qKey & 0xff) + 4,
            count
        });
    });

    const makeBox = list => {
        let rMin = 255;
        let rMax = 0;
        let gMin = 255;
        let gMax = 0;
        let bMin = 255;
        let bMax = 0;
        let weight = 0;
        for (let i = 0; i < list.length; i++) {
            const c = list[i];
            if (c.r < rMin) rMin = c.r;
            if (c.r > rMax) rMax = c.r;
            if (c.g < gMin) gMin = c.g;
            if (c.g > gMax) gMax = c.g;
            if (c.b < bMin) bMin = c.b;
            if (c.b > bMax) bMax = c.b;
            weight += c.count;
        }
        return {
            list,
            weight,
            rSpan: rMax - rMin,
            gSpan: gMax - gMin,
            bSpan: bMax - bMin
        };
    };

    const boxes = [makeBox(entries)];
    while (boxes.length < maxOpaqueColors) {
        let bestIdx = -1;
        let bestSpan = -1;
        for (let i = 0; i < boxes.length; i++) {
            const box = boxes[i];
            if (box.list.length < 2) {
                continue;
            }
            const span = Math.max(box.rSpan, box.gSpan, box.bSpan);
            if (span > bestSpan) {
                bestSpan = span;
                bestIdx = i;
            }
        }
        if (bestIdx === -1 || bestSpan <= 0) {
            break;
        }
        const target = boxes.splice(bestIdx, 1)[0];
        let channel = 'b';
        if (target.rSpan >= target.gSpan && target.rSpan >= target.bSpan) {
            channel = 'r';
        } else if (target.gSpan >= target.rSpan && target.gSpan >= target.bSpan) {
            channel = 'g';
        }
        target.list.sort((a, b) => a[channel] - b[channel]);
        const mid = Math.max(1, Math.floor(target.list.length / 2));
        boxes.push(makeBox(target.list.slice(0, mid)));
        boxes.push(makeBox(target.list.slice(mid)));
    }

    for (let i = 0; i < boxes.length && (startIdx + i) < 256; i++) {
        const box = boxes[i];
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let wSum = 0;
        for (let j = 0; j < box.list.length; j++) {
            const c = box.list[j];
            rSum += c.r * c.count;
            gSum += c.g * c.count;
            bSum += c.b * c.count;
            wSum += c.count;
        }
        const palOff = (startIdx + i) * 3;
        const divisor = wSum || 1;
        palette[palOff] = Math.min(255, Math.round(rSum / divisor));
        palette[palOff + 1] = Math.min(255, Math.round(gSum / divisor));
        palette[palOff + 2] = Math.min(255, Math.round(bSum / divisor));
    }

    return {palette, hasTransparentPixels};
};

/**
 * Map a frame's RGBA pixels into palette indices using a fast exact-color lookup cache.
 * @param {Uint8ClampedArray|Uint8Array} rgba - frame RGBA bytes.
 * @param {Uint8Array} palette - 768-byte RGB palette.
 * @param {boolean} hasTransparentPixels - whether index 0 is reserved transparent.
 * @returns {Uint8Array} indexed pixel buffer.
 */
const mapRgbaToPaletteIndices = (rgba, palette, hasTransparentPixels) => {
    const pixelCount = Math.floor(rgba.length / 4);
    const out = new Uint8Array(pixelCount);
    const startIdx = hasTransparentPixels ? 1 : 0;
    const cache = new Map();

    // Pre-seed exact palette entries in cache for instant O(1) hits on UI/block screenshots.
    for (let idx = startIdx; idx < 256; idx++) {
        const r = palette[idx * 3];
        const g = palette[(idx * 3) + 1];
        const b = palette[(idx * 3) + 2];
        const key = (r << 16) | (g << 8) | b;
        if (!cache.has(key)) {
            cache.set(key, idx);
        }
    }

    for (let p = 0; p < pixelCount; p++) {
        const off = p * 4;
        if (hasTransparentPixels && rgba[off + 3] < 128) {
            out[p] = 0;
            continue;
        }
        const r = rgba[off];
        const g = rgba[off + 1];
        const b = rgba[off + 2];
        const key = (r << 16) | (g << 8) | b;
        const hit = cache.get(key);
        if (typeof hit === 'number') {
            out[p] = hit;
            continue;
        }

        let bestIdx = startIdx;
        let bestDist = Infinity;
        for (let idx = startIdx; idx < 256; idx++) {
            const pOff = idx * 3;
            const dist = rgbDistSq(r, g, b, palette[pOff], palette[pOff + 1], palette[pOff + 2]);
            if (dist < bestDist) {
                bestDist = dist;
                bestIdx = idx;
                if (dist === 0) {
                    break;
                }
            }
        }
        cache.set(key, bestIdx);
        out[p] = bestIdx;
    }

    return out;
};

/**
 * LZW-compress indexed GIF pixels (`minCodeSize = 8`) into GIF sub-blocks.
 * @param {Uint8Array} indexedPixels - palette index array.
 * @returns {Array.<number>} LZW compressed byte stream starting with `minCodeSize` and terminating `0x00`.
 */
const compressLzwPixels = indexedPixels => {
    const minCodeSize = 8;
    const clearCode = 256;
    const eoiCode = 257;
    const out = [minCodeSize];

    let bitBuf = 0;
    let bitCount = 0;
    const blockBytes = [];

    const flushBlock = () => {
        if (blockBytes.length > 0) {
            out.push(blockBytes.length);
            for (let i = 0; i < blockBytes.length; i++) {
                out.push(blockBytes[i]);
            }
            blockBytes.length = 0;
        }
    };

    const writeBits = (code, bitsLen) => {
        bitBuf |= (code << bitCount);
        bitCount += bitsLen;
        while (bitCount >= 8) {
            blockBytes.push(bitBuf & 0xff);
            bitBuf >>>= 8;
            bitCount -= 8;
            if (blockBytes.length === 255) {
                flushBlock();
            }
        }
    };

    // Flat dictionary keyed by ((prefixCode << 8) | suffixByte) -> childCode.
    let dict = new Map();
    let nextCode = eoiCode + 1;
    let codeSize = minCodeSize + 1;

    const resetDict = () => {
        dict = new Map();
        nextCode = eoiCode + 1;
        codeSize = minCodeSize + 1;
    };

    writeBits(clearCode, codeSize);
    if (indexedPixels.length === 0) {
        writeBits(eoiCode, codeSize);
        if (bitCount > 0) {
            blockBytes.push(bitBuf & 0xff);
        }
        flushBlock();
        out.push(0);
        return out;
    }

    let curCode = indexedPixels[0];
    for (let i = 1; i < indexedPixels.length; i++) {
        const nextByte = indexedPixels[i];
        const pairKey = (curCode << 8) | nextByte;
        const found = dict.get(pairKey);
        if (typeof found === 'number') {
            curCode = found;
        } else {
            writeBits(curCode, codeSize);
            if (nextCode < 4096) {
                dict.set(pairKey, nextCode);
                if (nextCode === (1 << codeSize) && codeSize < 12) {
                    codeSize++;
                }
                nextCode++;
            } else {
                writeBits(clearCode, codeSize);
                resetDict();
            }
            curCode = nextByte;
        }
    }

    writeBits(curCode, codeSize);
    writeBits(eoiCode, codeSize);
    if (bitCount > 0) {
        blockBytes.push(bitBuf & 0xff);
    }
    flushBlock();
    out.push(0);
    return out;
};

const pushUint16LE = (arr, val) => {
    arr.push(val & 0xff, (val >> 8) & 0xff);
};

/**
 * Encode one or more RGBA frames into a looping GIF89a binary `Uint8Array`.
 * @param {object} params - encoding parameters.
 * @param {number} params.width - canvas width in pixels.
 * @param {number} params.height - canvas height in pixels.
 * @param {Array.<object>} params.frames - ordered frames `{rgba, delayMs}`.
 * @param {boolean} [params.transparent] - preserve alpha < 128 transparency.
 * @param {number} [params.defaultDelayMs] - default frame duration in milliseconds.
 * @returns {Uint8Array} encoded GIF89a bytes.
 */
const encodeFramesToGifBytes = ({
    width,
    height,
    frames,
    transparent = false,
    defaultDelayMs = 900
}) => {
    if (!width || !height || !Array.isArray(frames) || frames.length === 0) {
        throw new Error('At least one non-empty frame is required to encode GIF.');
    }

    const bytes = [];
    // GIF89a Header
    bytes.push(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);

    // Logical Screen Descriptor (no global color table -> each frame brings an optimal local palette)
    pushUint16LE(bytes, width);
    pushUint16LE(bytes, height);
    bytes.push(0x70, 0x00, 0x00);

    // Netscape 2.0 Application Extension (infinite loop)
    bytes.push(
        0x21, 0xff, 0x0b,
        0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
        0x03, 0x01, 0x00, 0x00, 0x00
    );

    for (let f = 0; f < frames.length; f++) {
        const frame = frames[f];
        const delayMs = Math.max(40, Number(frame.delayMs) || defaultDelayMs || 900);
        const delayCentisec = Math.max(2, Math.round(delayMs / 10));

        const {palette, hasTransparentPixels} = buildFramePalette(frame.rgba, Boolean(transparent));
        const indexedPixels = mapRgbaToPaletteIndices(frame.rgba, palette, hasTransparentPixels);

        // Graphic Control Extension: disposal method 2 (restore background) + optional transparency index 0
        const gcePacked = hasTransparentPixels ? 0x09 : 0x08;
        bytes.push(0x21, 0xf9, 0x04, gcePacked);
        pushUint16LE(bytes, delayCentisec);
        bytes.push(0x00, 0x00);

        // Image Descriptor (local color table present, size exponent 7 => 256 colors => 0x87)
        bytes.push(0x2c);
        pushUint16LE(bytes, 0);
        pushUint16LE(bytes, 0);
        pushUint16LE(bytes, width);
        pushUint16LE(bytes, height);
        bytes.push(0x87);

        for (let i = 0; i < palette.length; i++) {
            bytes.push(palette[i]);
        }

        const lzwBytes = compressLzwPixels(indexedPixels);
        for (let i = 0; i < lzwBytes.length; i++) {
            bytes.push(lzwBytes[i]);
        }
    }

    // GIF Trailer
    bytes.push(0x3b);
    return new Uint8Array(bytes);
};

export {
    compressLzwPixels,
    encodeFramesToGifBytes
};
