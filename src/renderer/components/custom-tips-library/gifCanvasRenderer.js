/**
 * Shared HTML5 Canvas 2D renderer for GifMakerModal live preview and GIF89a export.
 * Ensures the live preview canvas and exported GIF match pixel-for-pixel.
 */

/**
 * Draw crisp vector mouse cursor, click ripple rings, or highlight ring onto Canvas 2D.
 * @param {CanvasRenderingContext2D} ctx - target 2D context.
 * @param {number} width - canvas width in pixels.
 * @param {number} height - canvas height in pixels.
 * @param {?object} cursor - `{mode, x, y, ripplePhase, highlightPulse}`.
 */
const drawMouseCursorOverlay = (ctx, width, height, cursor) => {
    if (!ctx || !cursor || cursor.mode === 'none') {
        return;
    }

    const cx = Math.round(cursor.x * width);
    const cy = Math.round(cursor.y * height);
    const scale = Math.max(0.85, Math.min(1.45, width / 680));

    ctx.save();

    if (cursor.mode === 'highlight') {
        const pulse = Number(cursor.highlightPulse) || 0;
        const radius = (18 + (pulse * 5)) * scale;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(249, 115, 22, 0.16)';
        ctx.fill();
        ctx.lineWidth = 3 * scale;
        ctx.strokeStyle = '#f97316';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, radius + (5 * scale), 0, Math.PI * 2);
        ctx.lineWidth = 1.5 * scale;
        ctx.strokeStyle = 'rgba(249, 115, 22, 0.45)';
        ctx.stroke();
        ctx.restore();
        return;
    }

    const ripplePhase = Number(cursor.ripplePhase) || 0;
    if (ripplePhase > 0) {
        const outerRadius = (7 + (ripplePhase * 22)) * scale;
        const outerAlpha = Math.max(0.15, 1 - (ripplePhase * 0.72));
        ctx.beginPath();
        ctx.arc(cx, cy, outerRadius, 0, Math.PI * 2);
        ctx.lineWidth = 2.6 * scale;
        ctx.strokeStyle = `rgba(255, 109, 0, ${outerAlpha.toFixed(2)})`;
        ctx.stroke();

        const innerRadius = Math.max(3, outerRadius * 0.52);
        ctx.beginPath();
        ctx.arc(cx, cy, innerRadius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 145, 0, ${(outerAlpha * 0.28).toFixed(2)})`;
        ctx.fill();
    }

    // Standard sharp arrow cursor anchored cleanly with pointer tip at (cx, cy).
    const pts = [
        [0, 0],
        [0, 21 * scale],
        [4.9 * scale, 16.2 * scale],
        [8.6 * scale, 24 * scale],
        [11.6 * scale, 22.5 * scale],
        [7.9 * scale, 14.8 * scale],
        [14.6 * scale, 14.8 * scale]
    ];

    ctx.beginPath();
    ctx.moveTo(cx + pts[0][0] + 1.5, cy + pts[0][1] + 2);
    for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(cx + pts[i][0] + 1.5, cy + pts[i][1] + 2);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cx + pts[0][0], cy + pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(cx + pts[i][0], cy + pts[i][1]);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = Math.max(1.4, 1.8 * scale);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111827';
    ctx.stroke();

    ctx.restore();
};

/**
 * Composite one frame image + background + alignment + optional cursor overlay onto a Canvas 2D context.
 * @param {CanvasRenderingContext2D} ctx - 2D context sized `(width, height)`.
 * @param {number} width - output canvas width.
 * @param {number} height - output canvas height.
 * @param {?HTMLImageElement} img - decoded frame image.
 * @param {number} natW - image natural width.
 * @param {number} natH - image natural height.
 * @param {object} options - `{bgMode, alignMode, cursor}`.
 */
const renderGifFrameOnCanvas = (ctx, width, height, img, natW, natH, options = {}) => {
    const {bgMode = 'white', alignMode = 'top-center', cursor = null} = options;
    ctx.clearRect(0, 0, width, height);
    if (bgMode === 'white') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
    } else if (bgMode === 'soft') {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(0, 0, width, height);
    }

    if (img && natW > 0 && natH > 0) {
        const scale = Math.min(1, width / natW, height / natH);
        const drawW = Math.round(natW * scale);
        const drawH = Math.round(natH * scale);
        let drawX = Math.round((width - drawW) / 2);
        let drawY = Math.round((height - drawH) / 2);

        if (alignMode === 'top-center') {
            drawY = 0;
        } else if (alignMode === 'top-left') {
            drawX = 0;
            drawY = 0;
        }
        ctx.drawImage(img, drawX, drawY, drawW, drawH);
    }

    if (cursor && cursor.mode !== 'none') {
        drawMouseCursorOverlay(ctx, width, height, cursor);
    }
};

export {
    drawMouseCursorOverlay,
    renderGifFrameOnCanvas
};
