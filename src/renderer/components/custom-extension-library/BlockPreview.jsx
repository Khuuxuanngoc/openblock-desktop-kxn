import PropTypes from 'prop-types';
import React from 'react';

import {darkenHexColor} from '../../../common/extensionBuilder';
import styles from './CustomExtensionModal.css';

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

const BlockPreview = ({block, color}) => {
    const bgColor = color || '#00BFA5';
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

    const tokens = tokenizeContent(block.content || 'my block', block.params || []);
    let shapeClass = styles.previewBlockStatement;
    if (block.shape === 'number' || block.shape === 'string') {
        shapeClass = styles.previewBlockReporter;
    } else if (block.shape === 'boolean') {
        shapeClass = styles.previewBlockBoolean;
    }

    return (
        <div className={styles.previewWrap}>
            <div
                className={`${styles.previewBlock} ${shapeClass}`}
                style={{backgroundColor: bgColor, borderColor: borderColor}}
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
                    if (p.type === 'dropdown') {
                        const firstOpt = (p.options && p.options[0]) ? p.options[0].label : p.defaultValue;
                        return (
                            <span
                                className={styles.previewDropdown}
                                key={`prm-${idx}`}
                                style={{backgroundColor: borderColor}}
                            >
                                {firstOpt || p.name} ▾
                            </span>
                        );
                    }
                    if (p.type === 'image') {
                        return p.imageDataUri ? (
                            <img
                                alt={p.name}
                                key={`prm-${idx}`}
                                src={p.imageDataUri}
                                style={{width: '16px', height: '16px', objectFit: 'contain'}}
                            />
                        ) : (
                            <span
                                className={styles.previewInputSlot}
                                key={`prm-${idx}`}
                            >
                                [img]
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
    );
};

BlockPreview.propTypes = {
    block: PropTypes.shape({
        content: PropTypes.string,
        params: PropTypes.arrayOf(PropTypes.shape({
            defaultValue: PropTypes.string,
            imageDataUri: PropTypes.string,
            name: PropTypes.string,
            type: PropTypes.string
        })),
        shape: PropTypes.string
    }),
    color: PropTypes.string
};

export default BlockPreview;
