/**
 * Pure animation timeline planner for GifMakerModal (PowerPoint-style timeline model).
 * Supports explicit `image` slides and standalone mouse `effect` rows (`move`, `click`, `highlight`),
 * each with independent `durationMs` and exact execution order, plus backward-compatible v1 loading.
 */

const CURSOR_MODES = ['none', 'pointer', 'click', 'highlight'];
const EFFECT_TYPES = ['move', 'click', 'highlight'];
const GIF_BG_MODES = ['white', 'soft', 'transparent'];
const GIF_ALIGN_MODES = ['top-center', 'top-left', 'center'];

/**
 * Clamp per-step duration to a safe range in milliseconds.
 * @param {number} rawMs - candidate duration in ms.
 * @param {number} [fallbackMs] - fallback duration when invalid.
 * @returns {number} clamped integer duration `[150, 5000]`.
 */
const clampDurationMs = (rawMs, fallbackMs = 900) => {
    const parsed = Number(rawMs);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        return Math.max(150, Math.min(5000, Math.round(Number(fallbackMs) || 900)));
    }
    return Math.max(150, Math.min(5000, Math.round(parsed)));
};

/**
 * Cubic ease-in-out curve for natural cursor acceleration/deceleration.
 * @param {number} t - progress in `[0, 1]`.
 * @returns {number} eased progress in `[0, 1]`.
 */
const easeInOutCubic = t => {
    const clamped = Math.max(0, Math.min(1, Number(t) || 0));
    if (clamped < 0.5) {
        return 4 * clamped * clamped * clamped;
    }
    return 1 - (Math.pow((-2 * clamped) + 2, 3) / 2);
};

/**
 * Normalize a frame cursor descriptor `{mode, x, y}`.
 * @param {?object} rawCursor - cursor descriptor.
 * @returns {{mode: string, x: number, y: number}} normalized descriptor.
 */
const normalizeFrameCursor = rawCursor => {
    if (!rawCursor || typeof rawCursor !== 'object') {
        return {mode: 'none', x: 0.5, y: 0.5};
    }
    const rawMode = rawCursor.mode === 'move' ? 'pointer' : rawCursor.mode;
    const mode = CURSOR_MODES.includes(rawMode) ? rawMode : 'none';
    const xNum = Number(rawCursor.x);
    const yNum = Number(rawCursor.y);
    return {
        mode,
        x: Number.isFinite(xNum) ? Math.max(0.02, Math.min(0.98, xNum)) : 0.5,
        y: Number.isFinite(yNum) ? Math.max(0.02, Math.min(0.98, yNum)) : 0.5
    };
};

/**
 * Normalize an editable GIF project descriptor `{version, settings, frames}` used for
 * persisting and re-editing animated step GIFs in Tutorial Builder & `.mket` packages.
 * Accepts both v1 (image-only frames) and v2 (mixed `image` + standalone `effect` rows).
 * @param {?object} rawProject - raw GIF project metadata.
 * @returns {?object} canonical GIF project or null when no valid image frames exist.
 */
const normalizeGifProject = rawProject => {
    if (!rawProject || typeof rawProject !== 'object') {
        return null;
    }
    const rawSettings = rawProject.settings && typeof rawProject.settings === 'object' ?
        rawProject.settings :
        {};
    const frameDelayMs = clampDurationMs(rawSettings.frameDelayMs, 900);
    const rawMaxW = Number(rawSettings.maxWidth);
    const maxWidth = Number.isFinite(rawMaxW) && rawMaxW >= 0 ? Math.min(1200, Math.round(rawMaxW)) : 680;
    const bgMode = GIF_BG_MODES.includes(rawSettings.bgMode) ? rawSettings.bgMode : 'white';
    const alignMode = GIF_ALIGN_MODES.includes(rawSettings.alignMode) ? rawSettings.alignMode : 'top-center';
    const smoothMotion = rawSettings.smoothMotion !== false;

    const rawFrames = Array.isArray(rawProject.frames) ? rawProject.frames : [];
    const frames = rawFrames.map((f, index) => {
        if (!f || typeof f !== 'object') {
            return null;
        }
        const itemType = f.type === 'effect' ? 'effect' : 'image';
        const cursor = normalizeFrameCursor(f.cursor);

        if (itemType === 'effect') {
            const effectType = EFFECT_TYPES.includes(f.effectType) ? f.effectType : 'click';
            const mappedMode = effectType === 'move' ? 'pointer' : effectType;
            const defaultEffectMs = effectType === 'highlight' ? 800 : (effectType === 'move' ? 450 : 600);
            const durationMs = clampDurationMs(f.durationMs, defaultEffectMs);
            const defaultName = effectType === 'move' ?
                'Move Cursor' :
                (effectType === 'highlight' ? 'Highlight Area' : 'Click Ripple');
            return {
                type: 'effect',
                effectType,
                name: typeof f.name === 'string' && f.name.trim() ? f.name.trim() : defaultName,
                durationMs,
                cursor: {
                    mode: mappedMode,
                    x: cursor.x,
                    y: cursor.y
                }
            };
        }

        const dataUri = typeof f.dataUri === 'string' && f.dataUri.startsWith('data:image/') ?
            f.dataUri.trim() :
            '';
        const imageRelPath = typeof f.imageRelPath === 'string' ? f.imageRelPath.trim() : '';
        if (!dataUri && !imageRelPath) {
            return null;
        }
        const w = Math.max(1, Math.round(Number(f.width) || 1));
        const h = Math.max(1, Math.round(Number(f.height) || 1));
        const durationMs = clampDurationMs(f.durationMs, frameDelayMs);
        return {
            type: 'image',
            name: typeof f.name === 'string' && f.name.trim() ? f.name.trim() : `Frame ${index + 1}`,
            dataUri,
            imageRelPath,
            width: w,
            height: h,
            durationMs,
            cursor
        };
    }).filter(Boolean);

    const hasImage = frames.some(item => item.type === 'image');
    if (!hasImage) {
        return null;
    }

    return {
        version: 2,
        settings: {
            frameDelayMs,
            maxWidth,
            bgMode,
            alignMode,
            smoothMotion
        },
        frames
    };
};

/**
 * Append glide tween sub-frames onto a specific base image index and timeline row index.
 * @param {Array.<object>} timeline - output timeline accumulator.
 * @param {object} opts - glide segment configuration.
 */
const pushGlideTween = (timeline, opts) => {
    const {
        baseIndex,
        rowIndex,
        fromX,
        fromY,
        toX,
        toY,
        totalMs,
        steps
    } = opts;
    const count = Math.max(2, steps || 5);
    const stepDelay = Math.max(40, Math.round(totalMs / count));
    for (let s = 1; s <= count; s++) {
        const eased = easeInOutCubic(s / count);
        timeline.push({
            baseIndex,
            rowIndex,
            delayMs: stepDelay,
            cursor: {
                mode: 'pointer',
                x: fromX + ((toX - fromX) * eased),
                y: fromY + ((toY - fromY) * eased),
                ripplePhase: 0,
                highlightPulse: 0
            },
            kind: 'tween'
        });
    }
};

/**
 * Append a crisp 2-ring orange click ripple sequence onto a single frame.
 * @param {Array.<object>} timeline - output timeline accumulator.
 * @param {object} opts - ripple segment configuration.
 */
const pushClickBurst = (timeline, opts) => {
    const {baseIndex, rowIndex, x, y, settleMs} = opts;
    timeline.push({
        baseIndex,
        rowIndex,
        delayMs: 85,
        cursor: {mode: 'click', x, y, ripplePhase: 0.32, highlightPulse: 0},
        kind: 'ripple'
    });
    timeline.push({
        baseIndex,
        rowIndex,
        delayMs: 95,
        cursor: {mode: 'click', x, y, ripplePhase: 0.85, highlightPulse: 0},
        kind: 'ripple'
    });
    if (settleMs > 0) {
        timeline.push({
            baseIndex,
            rowIndex,
            delayMs: Math.max(120, settleMs),
            cursor: {mode: 'pointer', x, y, ripplePhase: 0, highlightPulse: 0},
            kind: 'hold'
        });
    }
};

/**
 * Find the active backing image index for each item in a timeline array.
 * Each `effect` row inherits the nearest preceding `image` row (or first image row).
 * @param {Array.<object>} items - array of timeline rows.
 * @returns {Array.<number>} resolved base image indices aligned with `items`.
 */
const resolveInheritedImageIndices = items => {
    const list = Array.isArray(items) ? items : [];
    const firstImageIndex = list.findIndex(item => item && item.type !== 'effect');
    let current = firstImageIndex;
    return list.map((item, idx) => {
        if (item && item.type !== 'effect') {
            current = idx;
        }
        return current;
    });
};

/**
 * Expand PowerPoint-style timeline rows (`image` slides + standalone `effect` steps)
 * into deterministic rendered sub-frames. Every `effect` row runs strictly on the active image
 * above it, so images and mouse animations never overlap out of order.
 * @param {Array.<object>} items - array of timeline rows (`{type: 'image'|'effect', ...}`).
 * @param {object} [options] - `{frameDelayMs, smoothMotion, tweenCount}`.
 * @returns {Array.<{baseIndex: number, rowIndex: number, delayMs: number, cursor: ?object, kind: string}>}
 *   ordered sub-frame render plan.
 */
const buildGifTimeline = (items, options = {}) => {
    const list = Array.isArray(items) ? items : [];
    const firstImageIndex = list.findIndex(item => item && item.type !== 'effect');
    if (firstImageIndex < 0) {
        return [];
    }

    const defaultDelay = clampDurationMs(options.frameDelayMs, 900);
    const smoothMotion = options.smoothMotion !== false;
    const tweenCount = Number.isFinite(Number(options.tweenCount)) ?
        Math.max(2, Math.min(10, Math.round(Number(options.tweenCount)))) :
        5;

    const timeline = [];
    let currentImageIndex = firstImageIndex;
    let lastCursor = null;

    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item || typeof item !== 'object') {
            continue;
        }
        if (item.type === 'effect') {
            const effType = EFFECT_TYPES.includes(item.effectType) ? item.effectType : 'click';
            const dur = clampDurationMs(
                item.durationMs,
                effType === 'highlight' ? 800 : (effType === 'move' ? 450 : 600)
            );
            const cur = normalizeFrameCursor(item.cursor);
            const targetX = cur.x;
            const targetY = cur.y;

            if (effType === 'highlight') {
                timeline.push({
                    baseIndex: currentImageIndex,
                    rowIndex: i,
                    delayMs: Math.round(dur * 0.52),
                    cursor: {mode: 'highlight', x: targetX, y: targetY, ripplePhase: 0, highlightPulse: 0.25},
                    kind: 'hold'
                });
                timeline.push({
                    baseIndex: currentImageIndex,
                    rowIndex: i,
                    delayMs: Math.max(120, dur - Math.round(dur * 0.52)),
                    cursor: {mode: 'highlight', x: targetX, y: targetY, ripplePhase: 0, highlightPulse: 1},
                    kind: 'hold'
                });
                lastCursor = {mode: 'highlight', x: targetX, y: targetY};
            } else if (effType === 'move') {
                const hasPrev = Boolean(lastCursor && lastCursor.mode !== 'none');
                const startX = hasPrev ? lastCursor.x : Math.max(0.04, targetX - 0.14);
                const startY = hasPrev ? lastCursor.y : Math.min(0.96, targetY + 0.10);
                const movedDist = Math.hypot(targetX - startX, targetY - startY);

                if (smoothMotion && movedDist > 0.015) {
                    const moveMs = Math.max(160, dur - 120);
                    pushGlideTween(timeline, {
                        baseIndex: currentImageIndex,
                        rowIndex: i,
                        fromX: startX,
                        fromY: startY,
                        toX: targetX,
                        toY: targetY,
                        totalMs: moveMs,
                        steps: tweenCount
                    });
                    timeline.push({
                        baseIndex: currentImageIndex,
                        rowIndex: i,
                        delayMs: 120,
                        cursor: {mode: 'pointer', x: targetX, y: targetY, ripplePhase: 0, highlightPulse: 0},
                        kind: 'hold'
                    });
                } else {
                    timeline.push({
                        baseIndex: currentImageIndex,
                        rowIndex: i,
                        delayMs: dur,
                        cursor: {mode: 'pointer', x: targetX, y: targetY, ripplePhase: 0, highlightPulse: 0},
                        kind: 'hold'
                    });
                }
                lastCursor = {mode: 'pointer', x: targetX, y: targetY};
            } else {
                const hasPrev = Boolean(lastCursor && lastCursor.mode !== 'none');
                const movedDist = hasPrev ? Math.hypot(targetX - lastCursor.x, targetY - lastCursor.y) : 0;

                if (smoothMotion && hasPrev && movedDist > 0.025) {
                    const glideMs = Math.max(160, Math.round(dur * 0.42));
                    const settleMs = Math.max(120, dur - glideMs - 180);
                    pushGlideTween(timeline, {
                        baseIndex: currentImageIndex,
                        rowIndex: i,
                        fromX: lastCursor.x,
                        fromY: lastCursor.y,
                        toX: targetX,
                        toY: targetY,
                        totalMs: glideMs,
                        steps: Math.max(3, Math.round(tweenCount * 0.8))
                    });
                    pushClickBurst(timeline, {
                        baseIndex: currentImageIndex,
                        rowIndex: i,
                        x: targetX,
                        y: targetY,
                        settleMs
                    });
                } else {
                    const leadMs = Math.max(100, Math.round(dur * 0.25));
                    const settleMs = Math.max(120, dur - leadMs - 180);
                    timeline.push({
                        baseIndex: currentImageIndex,
                        rowIndex: i,
                        delayMs: leadMs,
                        cursor: {mode: 'pointer', x: targetX, y: targetY, ripplePhase: 0, highlightPulse: 0},
                        kind: 'hold'
                    });
                    pushClickBurst(timeline, {
                        baseIndex: currentImageIndex,
                        rowIndex: i,
                        x: targetX,
                        y: targetY,
                        settleMs
                    });
                }
                lastCursor = {mode: 'pointer', x: targetX, y: targetY};
            }
            continue;
        }

        // Image slide row
        currentImageIndex = i;
        const dur = clampDurationMs(item.durationMs, defaultDelay);
        const cur = normalizeFrameCursor(item.cursor);

        if (cur.mode === 'none') {
            timeline.push({
                baseIndex: i,
                rowIndex: i,
                delayMs: dur,
                cursor: null,
                kind: 'hold'
            });
            lastCursor = null;
        } else if (cur.mode === 'highlight') {
            timeline.push({
                baseIndex: i,
                rowIndex: i,
                delayMs: Math.round(dur * 0.55),
                cursor: {mode: 'highlight', x: cur.x, y: cur.y, ripplePhase: 0, highlightPulse: 0.25},
                kind: 'hold'
            });
            timeline.push({
                baseIndex: i,
                rowIndex: i,
                delayMs: Math.max(120, dur - Math.round(dur * 0.55)),
                cursor: {mode: 'highlight', x: cur.x, y: cur.y, ripplePhase: 0, highlightPulse: 1},
                kind: 'hold'
            });
            lastCursor = {mode: 'highlight', x: cur.x, y: cur.y};
        } else if (cur.mode === 'click') {
            const preDelay = Math.max(140, Math.round(dur * 0.35));
            const settleDelay = Math.max(140, dur - preDelay - 180);
            timeline.push({
                baseIndex: i,
                rowIndex: i,
                delayMs: preDelay,
                cursor: {mode: 'pointer', x: cur.x, y: cur.y, ripplePhase: 0, highlightPulse: 0},
                kind: 'hold'
            });
            pushClickBurst(timeline, {
                baseIndex: i,
                rowIndex: i,
                x: cur.x,
                y: cur.y,
                settleMs: settleDelay
            });
            lastCursor = {mode: 'pointer', x: cur.x, y: cur.y};
        } else {
            timeline.push({
                baseIndex: i,
                rowIndex: i,
                delayMs: dur,
                cursor: {mode: 'pointer', x: cur.x, y: cur.y, ripplePhase: 0, highlightPulse: 0},
                kind: 'hold'
            });
            lastCursor = {mode: 'pointer', x: cur.x, y: cur.y};
        }
    }

    return timeline;
};

export {
    CURSOR_MODES,
    EFFECT_TYPES,
    buildGifTimeline,
    clampDurationMs,
    easeInOutCubic,
    normalizeFrameCursor,
    normalizeGifProject,
    resolveInheritedImageIndices
};
