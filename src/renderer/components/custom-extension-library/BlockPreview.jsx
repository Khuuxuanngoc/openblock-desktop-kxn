import PropTypes from 'prop-types';
import React from 'react';

import {
    darkenHexColor,
    midiNoteToLabel,
    normalizeAngleValue,
    normalizeCheckboxValue,
    normalizeHexColor,
    normalizeMatrixBits,
    normalizeMatrixDimension,
    normalizeSliderConfig
} from '../../../common/extensionBuilder';
import styles from './CustomExtensionModal.css';

const START_HAT_PATH = 'c 25,-22 71,-22 96,0';
const NOTCH_PATH_LEFT = 'c 2,0 3,1 4,2 l 4,4 c 1,1 2,2 4,2 h 12 c 2,0 3,-1 4,-2 l 4,-4 c 1,-1 2,-2 4,-2';
const NOTCH_PATH_RIGHT =
    'c -2,0 -3,1 -4,2 l -4,4 c -1,1 -2,2 -4,2 h -12 c -2,0 -3,-1 -4,-2 l -4,-4 c -1,-1 -2,-2 -4,-2';

/**
 * Parse block content template into text and parameter segments for visual preview.
 * @param {string} content - content string with `{param}` placeholders.
 * @param {Array.<object>} params - parameter definitions.
 * @returns {Array.<object>} ordered preview tokens.
 */
const tokenizeContent = (content, params) => {
    const byName = new Map();
    (params || []).forEach(p => {
        if (p && p.name) {
            byName.set(p.name, p);
        }
    });

    const tokens = [];
    const raw = String(content || '');
    const regex = /\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g;
    let lastIndex = 0;
    let match = regex.exec(raw);

    while (match) {
        if (match.index > lastIndex) {
            tokens.push({kind: 'text', value: raw.slice(lastIndex, match.index)});
        }
        const paramName = match[1];
        tokens.push({
            kind: 'param',
            name: paramName,
            param: byName.get(paramName) || {name: paramName, type: 'number', defaultValue: '0', options: []}
        });
        lastIndex = match.index + match[0].length;
        match = regex.exec(raw);
    }

    if (lastIndex < raw.length) {
        tokens.push({kind: 'text', value: raw.slice(lastIndex)});
    }
    return tokens;
};

/**
 * Build real Scratch 3.0 SVG outline geometry for a given block shape and body dimensions.
 * @param {string} shape - `'statement' | 'hat' | 'number' | 'string' | 'boolean'`.
 * @param {number} width - outer block body width.
 * @param {number} bodyHeight - block body height excluding hat dome & bottom notch.
 * @returns {{path: string, svgW: number, svgH: number, bodyTop: number, bodyH: number}} SVG metrics.
 */
const buildScratchBlockSvg = (shape, width, bodyHeight) => {
    const w = Math.max(108, Math.round(width));
    const h = Math.max(36, Math.round(bodyHeight));

    if (shape === 'hat') {
        const hatTop = 18;
        const hatW = Math.max(w, 120);
        const path = [
            `M 0,${hatTop}`,
            START_HAT_PATH,
            `H ${hatW - 4}`,
            `a 4,4 0 0,1 4,4`,
            `V ${hatTop + h - 4}`,
            `a 4,4 0 0,1 -4,4`,
            `H 48`,
            NOTCH_PATH_RIGHT,
            `H 4`,
            `a 4,4 0 0,1 -4,-4`,
            `Z`
        ].join(' ');
        return {
            path,
            svgW: hatW + 2,
            svgH: hatTop + h + 10,
            bodyTop: hatTop,
            bodyH: h
        };
    }

    if (shape === 'number' || shape === 'string') {
        const r = h / 2;
        const pillW = Math.max(w, h + 16);
        const path = [
            `M ${r},0`,
            `H ${pillW - r}`,
            `A ${r},${r} 0 0,1 ${pillW - r},${h}`,
            `H ${r}`,
            `A ${r},${r} 0 0,1 ${r},0`,
            `Z`
        ].join(' ');
        return {
            path,
            svgW: pillW + 2,
            svgH: h + 2,
            bodyTop: 0,
            bodyH: h
        };
    }

    if (shape === 'boolean') {
        const r = h / 2;
        const hexW = Math.max(w, h + 24);
        const path = [
            `M ${r},0`,
            `H ${hexW - r}`,
            `L ${hexW},${r}`,
            `L ${hexW - r},${h}`,
            `H ${r}`,
            `L 0,${r}`,
            `Z`
        ].join(' ');
        return {
            path,
            svgW: hexW + 2,
            svgH: h + 2,
            bodyTop: 0,
            bodyH: h
        };
    }

    if (shape === 'c_block') {
        const topH = h;
        const mouthH = 26;
        const footH = 24;
        const spineW = 16;
        const footW = Math.max(112, Math.min(w, 148));
        const totalH = topH + mouthH + footH;
        const path = [
            `M 0,4`,
            `A 4,4 0 0,1 4,0`,
            `H 12`,
            NOTCH_PATH_LEFT,
            `H ${w - 4}`,
            `a 4,4 0 0,1 4,4`,
            `V ${topH - 4}`,
            `a 4,4 0 0,1 -4,4`,
            `H ${spineW + 48}`,
            NOTCH_PATH_RIGHT,
            `H ${spineW + 4}`,
            `a 4,4 0 0,0 -4,4`,
            `V ${topH + mouthH - 4}`,
            `a 4,4 0 0,0 4,4`,
            `H ${footW - 4}`,
            `a 4,4 0 0,1 4,4`,
            `V ${totalH - 4}`,
            `a 4,4 0 0,1 -4,4`,
            `H 48`,
            NOTCH_PATH_RIGHT,
            `H 4`,
            `a 4,4 0 0,1 -4,-4`,
            `Z`
        ].join(' ');
        return {
            path,
            svgW: w + 2,
            svgH: totalH + 10,
            bodyTop: 6,
            bodyH: topH - 6
        };
    }

    // Default: statement (command) block with Scratch top & bottom puzzle notches
    const path = [
        `M 0,4`,
        `A 4,4 0 0,1 4,0`,
        `H 12`,
        NOTCH_PATH_LEFT,
        `H ${w - 4}`,
        `a 4,4 0 0,1 4,4`,
        `V ${h - 4}`,
        `a 4,4 0 0,1 -4,4`,
        `H 48`,
        NOTCH_PATH_RIGHT,
        `H 4`,
        `a 4,4 0 0,1 -4,-4`,
        `Z`
    ].join(' ');
    return {
        path,
        svgW: w + 2,
        svgH: h + 10,
        bodyTop: 6,
        bodyH: h - 6
    };
};

class BlockPreview extends React.Component {
    constructor (props) {
        super(props);
        this._rowRef = React.createRef();
        this.state = {
            contentWidth: 120,
            contentHeight: 24
        };
    }

    componentDidMount () {
        this.measureContent();
    }

    componentDidUpdate () {
        this.measureContent();
    }

    measureContent () {
        const el = this._rowRef.current;
        if (!el) {
            return;
        }
        const nextW = Math.ceil(el.scrollWidth || el.offsetWidth || 100);
        const nextH = Math.ceil(el.offsetHeight || 24);
        if (Math.abs(nextW - this.state.contentWidth) > 1 || Math.abs(nextH - this.state.contentHeight) > 1) {
            this.setState({
                contentWidth: nextW,
                contentHeight: nextH
            });
        }
    }

    render () {
        const {allBlocks, block, color} = this.props;
        const bgColor = normalizeHexColor(color, '#00BFA5');
        const borderColor = darkenHexColor(bgColor, 0.22);

        if (!block) {
            return null;
        }

        if (block.shape === 'label') {
            return (
                <div className={styles.previewWrap}>
                    <div className={styles.previewLabel}>
                        {block.content || 'Section Label'}
                    </div>
                </div>
            );
        }

        const shape = block.shape || 'statement';
        const tokens = tokenizeContent(block.content || 'my block', block.params || []);
        const padX = shape === 'boolean' ? 24 : (shape === 'number' || shape === 'string' ? 18 : 14);
        const padY = (shape === 'statement' || shape === 'c_block') ? 16 : 12;
        const metrics = buildScratchBlockSvg(
            shape,
            this.state.contentWidth + (padX * 2),
            this.state.contentHeight + padY
        );
        const attachedLookup = new Map();
        (allBlocks || []).forEach(b => {
            if (b && b.id && !attachedLookup.has(b.id)) {
                attachedLookup.set(b.id, b);
            }
        });

        return (
            <div className={styles.previewWrap}>
                {shape === 'boolean' && block.wrapInControlIf ? (
                    <span className={styles.previewWrapIfBadge}>
                        {'Toolbox: if <...> then'}
                    </span>
                ) : null}
                <div
                    className={styles.previewSvgStage}
                    style={{
                        width: `${metrics.svgW}px`,
                        height: `${metrics.svgH}px`
                    }}
                >
                    <svg
                        className={styles.previewSvgBg}
                        height={metrics.svgH}
                        viewBox={`0 0 ${metrics.svgW} ${metrics.svgH}`}
                        width={metrics.svgW}
                    >
                        <path
                            d={metrics.path}
                            fill={bgColor}
                            stroke={borderColor}
                            strokeLinejoin="round"
                            strokeWidth="1"
                            transform="translate(1, 1)"
                        />
                    </svg>
                    <div
                        className={styles.previewSvgContent}
                        style={{
                            top: `${metrics.bodyTop + 1}px`,
                            height: `${metrics.bodyH}px`
                        }}
                    >
                        <div
                            className={styles.previewTokenRow}
                            ref={this._rowRef}
                        >
                            {tokens.map((tok, idx) => {
                                if (tok.kind === 'text') {
                                    return (
                                        <span
                                            className={styles.previewText}
                                            key={`txt-${idx}`}
                                        >
                                            {tok.value}
                                        </span>
                                    );
                                }
                                const p = tok.param;
                                if (p.type === 'dropdown' || p.type === 'pin') {
                                    const firstOpt = (p.options && p.options[0]) ?
                                        p.options[0].label :
                                        p.defaultValue;
                                    const fallbackLabel = p.type === 'pin' ?
                                        (p.pinKind === 'analog' ? 'A0' : '2') :
                                        p.name;
                                    return (
                                        <span
                                            className={styles.previewDropdown}
                                            key={`prm-${idx}`}
                                            style={{backgroundColor: borderColor}}
                                        >
                                            {firstOpt || fallbackLabel} ▾
                                        </span>
                                    );
                                }
                                if (p.type === 'iconmenu') {
                                    const firstOpt = (p.options && p.options[0]) || null;
                                    const optImg = firstOpt && firstOpt.imageDataUri;
                                    const optLabel = (firstOpt && (firstOpt.label || firstOpt.value)) ||
                                        p.defaultValue ||
                                        p.name;
                                    return (
                                        <span
                                            className={styles.previewIconMenu}
                                            key={`prm-${idx}`}
                                            style={{backgroundColor: borderColor}}
                                        >
                                            {optImg ? (
                                                <img
                                                    alt={optLabel}
                                                    className={styles.previewIconMenuImg}
                                                    src={optImg}
                                                />
                                            ) : null}
                                            <span>{optLabel}</span>
                                            <span>▾</span>
                                        </span>
                                    );
                                }
                                if (p.type === 'angle') {
                                    return (
                                        <span
                                            className={styles.previewInputSlot}
                                            key={`prm-${idx}`}
                                        >
                                            {`${normalizeAngleValue(p.defaultValue, 90)}°`}
                                        </span>
                                    );
                                }
                                if (p.type === 'note') {
                                    return (
                                        <span
                                            className={styles.previewInputSlot}
                                            key={`prm-${idx}`}
                                        >
                                            {`♪ ${midiNoteToLabel(p.defaultValue, 60)}`}
                                        </span>
                                    );
                                }
                                if (p.type === 'slider') {
                                    const sliderCfg = normalizeSliderConfig(p);
                                    return (
                                        <span
                                            className={styles.previewSliderPill}
                                            key={`prm-${idx}`}
                                        >
                                            <span>{sliderCfg.defaultValue}</span>
                                            <span className={styles.previewSliderBadge}>
                                                {`${sliderCfg.min}–${sliderCfg.max}`}
                                            </span>
                                        </span>
                                    );
                                }
                                if (p.type === 'color') {
                                    const swatchHex = normalizeHexColor(p.defaultValue, '#ff0000');
                                    return (
                                        <span
                                            className={styles.previewColorPill}
                                            key={`prm-${idx}`}
                                            style={{backgroundColor: swatchHex}}
                                        />
                                    );
                                }
                                if (p.type === 'matrix') {
                                    const matW = normalizeMatrixDimension(p.matrixWidth, 5);
                                    const matH = normalizeMatrixDimension(p.matrixHeight, 5);
                                    const bits = normalizeMatrixBits(p.defaultValue, matW, matH);
                                    const cellPx = Math.max(2, Math.min(4, Math.floor(20 / Math.max(matW, matH))));
                                    const svgW = (matW * (cellPx + 1)) + 1;
                                    const svgH = (matH * (cellPx + 1)) + 1;
                                    return (
                                        <span
                                            className={styles.previewMatrixSlot}
                                            key={`prm-${idx}`}
                                            style={{backgroundColor: borderColor}}
                                        >
                                            <svg
                                                height={svgH}
                                                viewBox={`0 0 ${svgW} ${svgH}`}
                                                width={svgW}
                                            >
                                                {bits.split('').map((bit, cellIdx) => {
                                                    const row = Math.floor(cellIdx / matW);
                                                    const col = cellIdx % matW;
                                                    return (
                                                        <rect
                                                            fill={bit === '1' ? '#ffffff' : 'rgba(255,255,255,0.28)'}
                                                            height={cellPx}
                                                            key={`m-${cellIdx}`}
                                                            rx="0.5"
                                                            width={cellPx}
                                                            x={1 + (col * (cellPx + 1))}
                                                            y={1 + (row * (cellPx + 1))}
                                                        />
                                                    );
                                                })}
                                            </svg>
                                            <span>▾</span>
                                        </span>
                                    );
                                }
                                if (p.type === 'image') {
                                    const imgSize = Math.max(14, Math.min(32, Number(p.size) || 20));
                                    const isLeading = idx === 0;
                                    const wrapStyle = isLeading ? {
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        paddingRight: '7px',
                                        marginRight: '2px',
                                        borderRight: '1px solid rgba(255, 255, 255, 0.35)'
                                    } : {
                                        display: 'inline-flex',
                                        alignItems: 'center'
                                    };
                                    return (
                                        <span
                                            key={`prm-${idx}`}
                                            style={wrapStyle}
                                        >
                                            {p.imageDataUri ? (
                                                <img
                                                    alt={p.name}
                                                    src={p.imageDataUri}
                                                    style={{
                                                        width: `${imgSize}px`,
                                                        height: `${imgSize}px`,
                                                        objectFit: 'contain'
                                                    }}
                                                />
                                            ) : (
                                                <span className={styles.previewInputSlot}>
                                                    [icon]
                                                </span>
                                            )}
                                        </span>
                                    );
                                }
                                if (p.type === 'checkbox') {
                                    const isChecked = normalizeCheckboxValue(p.defaultValue, true);
                                    return (
                                        <span
                                            className={isChecked ?
                                                `${styles.previewCheckboxSlot} ${styles.previewCheckboxChecked}` :
                                                styles.previewCheckboxSlot}
                                            key={`prm-${idx}`}
                                        >
                                            {isChecked ? '✓' : ''}
                                        </span>
                                    );
                                }
                                const attachedTarget = (
                                    (p.type === 'number' || p.type === 'string' || p.type === 'boolean') &&
                                    p.attachedBlockId
                                ) ? attachedLookup.get(p.attachedBlockId) : null;
                                if (attachedTarget) {
                                    const attColor = normalizeHexColor(attachedTarget.color, bgColor);
                                    const attBorder = darkenHexColor(attColor, 0.22);
                                    const attLabel = String(attachedTarget.content || attachedTarget.id || '')
                                        .replace(/\{[^}]+\}/g, '…')
                                        .trim();
                                    return (
                                        <span
                                            className={attachedTarget.shape === 'boolean' ?
                                                styles.previewAttachedBoolean :
                                                styles.previewAttachedReporter}
                                            key={`prm-${idx}`}
                                            style={{
                                                backgroundColor: attColor,
                                                borderColor: attBorder
                                            }}
                                        >
                                            {attLabel || attachedTarget.id}
                                        </span>
                                    );
                                }
                                if (p.type === 'boolean') {
                                    return (
                                        <span
                                            className={styles.previewBooleanSlot}
                                            key={`prm-${idx}`}
                                            style={{backgroundColor: borderColor}}
                                        >
                                            {p.name}
                                        </span>
                                    );
                                }
                                return (
                                    <span
                                        className={styles.previewInputSlot}
                                        key={`prm-${idx}`}
                                    >
                                        {p.defaultValue || (p.type === 'string' ? 'abc' : '0')}
                                    </span>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>
        );
    }
}

BlockPreview.propTypes = {
    allBlocks: PropTypes.arrayOf(PropTypes.shape({
        color: PropTypes.string,
        content: PropTypes.string,
        id: PropTypes.string,
        shape: PropTypes.string
    })),
    block: PropTypes.shape({
        content: PropTypes.string,
        params: PropTypes.arrayOf(PropTypes.shape({
            attachedBlockId: PropTypes.string,
            defaultValue: PropTypes.string,
            imageDataUri: PropTypes.string,
            matrixHeight: PropTypes.number,
            matrixWidth: PropTypes.number,
            max: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
            min: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
            name: PropTypes.string,
            options: PropTypes.arrayOf(PropTypes.shape({
                imageDataUri: PropTypes.string,
                label: PropTypes.string,
                value: PropTypes.string
            })),
            pinKind: PropTypes.string,
            size: PropTypes.number,
            step: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
            type: PropTypes.string
        })),
        shape: PropTypes.string,
        wrapInControlIf: PropTypes.bool
    }),
    color: PropTypes.string
};

export default BlockPreview;
