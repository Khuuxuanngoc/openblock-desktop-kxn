import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';
import MonacoEditor from 'react-monaco-editor';

import {
    getParamFormatModifiers,
    hasFormatModifierTokens,
    renderStarterBlockSnippet
} from '../../../common/extensionBuilder';

import styles from './CodeEditModal.css';

const MONACO_OPTIONS = {
    automaticLayout: true,
    cursorSmoothCaretAnimation: true,
    fontSize: 13,
    lineNumbers: 'on',
    minimap: {
        enabled: false
    },
    renderWhitespace: 'selection',
    scrollBeyondLastLine: false,
    tabSize: 4,
    wordWrap: 'on'
};

class CodeEditModal extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleChange',
            'editorWillMount',
            'editorDidMount',
            'handleInsertParam',
            'handleSwitchMode',
            'handleOk',
            'handleCancel',
            'handleOverlayClick',
            'handleDrawerClick',
            'handleKeyDown'
        ]);
        this.state = {
            draftValue: props.value || '',
            draftMode: props.mode === 'js' ? 'js' : 'text'
        };
        this.editor = null;
        this.monaco = null;
        this.previousTheme = 'vs';
    }

    componentDidUpdate (prevProps, prevState) {
        if (
            prevState.draftMode !== this.state.draftMode ||
            hasFormatModifierTokens(prevState.draftValue) !== hasFormatModifierTokens(this.state.draftValue)
        ) {
            window.requestAnimationFrame(() => {
                if (this.editor) {
                    this.editor.layout();
                }
            });
        }
    }

    componentWillUnmount () {
        // Monaco shares one global active theme across all editors; restore the prior theme
        // (e.g. Hardware panel's 'readOnlyTheme' or 'vs') when closing this dark modal.
        if (this.monaco && this.monaco.editor && typeof this.monaco.editor.setTheme === 'function') {
            this.monaco.editor.setTheme(this.previousTheme || 'vs');
        }
    }

    handleChange (nextValue) {
        this.setState({draftValue: nextValue});
    }

    editorWillMount (monaco) {
        this.monaco = monaco;
        if (typeof document !== 'undefined' && document.querySelector('.monaco-editor.readOnlyTheme')) {
            this.previousTheme = 'readOnlyTheme';
        } else {
            this.previousTheme = 'vs';
        }
    }

    editorDidMount (editor, monaco) {
        this.editor = editor;
        this.monaco = monaco;

        if (!this.props.readOnly && monaco && monaco.KeyMod && monaco.KeyCode) {
            editor.addCommand(
                monaco.KeyMod.CtrlCmd | monaco.KeyCode.KEY_S, // eslint-disable-line no-bitwise
                () => {
                    this.handleOk();
                }
            );
        }

        editor.focus();
        setTimeout(() => {
            if (this.editor) {
                this.editor.layout();
            }
        }, 40);
    }

    handleSwitchMode (event) {
        const nextMode = event.currentTarget.dataset.mode === 'js' ? 'js' : 'text';
        this.setState({draftMode: nextMode});
    }

    handleInsertParam (event) {
        const paramName = event.currentTarget.dataset.paramName;
        const paramModifier = event.currentTarget.dataset.paramModifier || '';
        if (!paramName || this.props.readOnly) {
            return;
        }
        let token;
        if (this.state.draftMode === 'js') {
            token = `args.${paramName}`;
        } else if (paramModifier) {
            token = `{${paramName}:${paramModifier}}`;
        } else {
            token = `{${paramName}}`;
        }
        if (this.editor) {
            const selection = this.editor.getSelection();
            if (selection) {
                this.editor.executeEdits('insert-param', [{
                    range: selection,
                    text: token,
                    forceMoveMarkers: true
                }]);
                this.editor.focus();
                return;
            }
        }
        this.setState(prev => ({
            draftValue: `${prev.draftValue}${token}`
        }));
    }

    handleOk () {
        if (this.props.readOnly) {
            this.handleCancel();
            return;
        }
        if (typeof this.props.onSave === 'function') {
            this.props.onSave(this.state.draftValue, this.state.draftMode);
        }
    }

    handleCancel () {
        if (typeof this.props.onCancel === 'function') {
            this.props.onCancel();
        }
    }

    handleOverlayClick () {
        this.handleCancel();
    }

    handleDrawerClick (event) {
        event.stopPropagation();
    }

    handleKeyDown (event) {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
            event.preventDefault();
            event.stopPropagation();
            this.handleOk();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            this.handleCancel();
        }
    }

    render () {
        const {
            allowModeSwitch,
            language,
            params,
            readOnly,
            subtitle,
            title
        } = this.props;
        const activeLanguage = allowModeSwitch ?
            (this.state.draftMode === 'js' ? 'javascript' : (language || 'cpp')) :
            (language || 'cpp');
        const textModeLabel = language === 'python' ? 'Text (Python)' : 'Text (C++)';
        const formatChipEntries = (!readOnly && this.state.draftMode !== 'js' && Array.isArray(params)) ?
            params.reduce((acc, p) => {
                const mods = getParamFormatModifiers(p && p.type);
                mods.forEach(mod => {
                    const sample = renderStarterBlockSnippet(`{${p.name}:${mod.key}}`, params);
                    acc.push({
                        paramName: p.name,
                        modifier: mod.key,
                        desc: mod.desc,
                        sample: sample
                    });
                });
                return acc;
            }, []) :
            [];
        const showLivePreview = !readOnly &&
            this.state.draftMode !== 'js' &&
            Array.isArray(params) &&
            params.length > 0 &&
            hasFormatModifierTokens(this.state.draftValue);
        const livePreviewText = showLivePreview ?
            renderStarterBlockSnippet(this.state.draftValue, params) :
            '';

        const editorOptions = Object.assign({}, MONACO_OPTIONS, {
            readOnly: Boolean(readOnly)
        });

        return (
            <div
                className={styles.overlay}
                role="presentation"
                onClick={this.handleOverlayClick}
                onKeyDown={this.handleKeyDown}
            >
                <div
                    className={styles.drawer}
                    role="dialog"
                    onClick={this.handleDrawerClick}
                >
                    <div className={styles.header}>
                        <div className={styles.titleWrap}>
                            <h3 className={styles.title}>{title || 'Code edit'}</h3>
                            {subtitle ? (
                                <span className={styles.subtitle}>{subtitle}</span>
                            ) : null}
                        </div>
                        <button
                            aria-label="Close"
                            className={styles.closeBtn}
                            type="button"
                            onClick={this.handleCancel}
                        >
                            ×
                        </button>
                    </div>

                    {!readOnly && ((Array.isArray(params) && params.length > 0) || allowModeSwitch) ? (
                        <div className={styles.paramBar}>
                            {Array.isArray(params) && params.length > 0 ? (
                                <React.Fragment>
                                    <span className={styles.paramBarLabel}>Insert param:</span>
                                    {params.map(p => (
                                        <button
                                            className={styles.paramChip}
                                            data-param-name={p.name}
                                            key={`code-param-${p.name}`}
                                            type="button"
                                            onClick={this.handleInsertParam}
                                        >
                                            {this.state.draftMode === 'js' ?
                                                `+ args.${p.name}` :
                                                `+ {${p.name}}`}
                                        </button>
                                    ))}
                                </React.Fragment>
                            ) : null}
                            {allowModeSwitch ? (
                                <div
                                    className={styles.modeSwitch}
                                    title="Switch between C++ text template and JavaScript handler"
                                >
                                    <button
                                        className={this.state.draftMode === 'text' ?
                                            `${styles.modeBtn} ${styles.modeBtnActive}` :
                                            styles.modeBtn}
                                        data-mode="text"
                                        type="button"
                                        onClick={this.handleSwitchMode}
                                    >
                                        {textModeLabel}
                                    </button>
                                    <button
                                        className={this.state.draftMode === 'js' ?
                                            `${styles.modeBtn} ${styles.modeBtnActiveJs}` :
                                            styles.modeBtn}
                                        data-mode="js"
                                        type="button"
                                        onClick={this.handleSwitchMode}
                                    >
                                        JS Code
                                    </button>
                                </div>
                            ) : null}
                        </div>
                    ) : null}

                    {formatChipEntries.length > 0 ? (
                        <div className={styles.formatBar}>
                            <span className={styles.paramBarLabel}>Format:</span>
                            {formatChipEntries.map(entry => (
                                <button
                                    className={styles.formatChip}
                                    data-param-modifier={entry.modifier}
                                    data-param-name={entry.paramName}
                                    key={`fmt-${entry.paramName}-${entry.modifier}`}
                                    title={`${entry.desc} — Example: ${entry.sample}`}
                                    type="button"
                                    onClick={this.handleInsertParam}
                                >
                                    {`+{${entry.paramName}:${entry.modifier}}`}
                                </button>
                            ))}
                        </div>
                    ) : null}

                    {showLivePreview ? (
                        <div className={styles.livePreviewBar}>
                            <span className={styles.livePreviewLabel}>Preview:</span>
                            <code className={styles.livePreviewCode}>{livePreviewText}</code>
                        </div>
                    ) : null}

                    <div className={styles.editorWrap}>
                        <MonacoEditor
                            editorDidMount={this.editorDidMount}
                            editorWillMount={this.editorWillMount}
                            height="100%"
                            language={activeLanguage}
                            options={editorOptions}
                            theme="vs-dark"
                            value={this.state.draftValue}
                            width="100%"
                            onChange={this.handleChange}
                        />
                    </div>

                    <div className={styles.footer}>
                        <button
                            className={styles.btn}
                            type="button"
                            onClick={this.handleCancel}
                        >
                            Cancel
                        </button>
                        {readOnly ? null : (
                            <button
                                className={`${styles.btn} ${styles.btnPrimary}`}
                                type="button"
                                onClick={this.handleOk}
                            >
                                OK (Ctrl + S)
                            </button>
                        )}
                    </div>
                </div>
            </div>
        );
    }
}

CodeEditModal.propTypes = {
    allowModeSwitch: PropTypes.bool,
    language: PropTypes.string,
    mode: PropTypes.string,
    onCancel: PropTypes.func.isRequired,
    onSave: PropTypes.func.isRequired,
    params: PropTypes.arrayOf(PropTypes.shape({
        defaultValue: PropTypes.oneOfType([PropTypes.string, PropTypes.number, PropTypes.bool]),
        matrixHeight: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
        matrixWidth: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
        name: PropTypes.string.isRequired,
        type: PropTypes.string
    })),
    readOnly: PropTypes.bool,
    subtitle: PropTypes.string,
    title: PropTypes.string,
    value: PropTypes.string
};

export default CodeEditModal;
