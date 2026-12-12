import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';
import MonacoEditor from 'react-monaco-editor';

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
            'editorDidMount',
            'handleInsertParam',
            'handleOk',
            'handleCancel',
            'handleOverlayClick',
            'handleDrawerClick',
            'handleKeyDown'
        ]);
        this.state = {
            draftValue: props.value || ''
        };
        this.editor = null;
        this.monaco = null;
    }

    handleChange (nextValue) {
        this.setState({draftValue: nextValue});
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

    handleInsertParam (event) {
        const paramName = event.currentTarget.dataset.paramName;
        if (!paramName || this.props.readOnly) {
            return;
        }
        const token = `{${paramName}}`;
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
            this.props.onSave(this.state.draftValue);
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
            language,
            params,
            readOnly,
            subtitle,
            title
        } = this.props;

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

                    {!readOnly && Array.isArray(params) && params.length > 0 ? (
                        <div className={styles.paramBar}>
                            <span className={styles.paramBarLabel}>Insert param:</span>
                            {params.map(p => (
                                <button
                                    className={styles.paramChip}
                                    data-param-name={p.name}
                                    key={`code-param-${p.name}`}
                                    type="button"
                                    onClick={this.handleInsertParam}
                                >
                                    {`+ {${p.name}}`}
                                </button>
                            ))}
                        </div>
                    ) : null}

                    <div className={styles.editorWrap}>
                        <MonacoEditor
                            editorDidMount={this.editorDidMount}
                            height="100%"
                            language={language || 'cpp'}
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
    language: PropTypes.string,
    onCancel: PropTypes.func.isRequired,
    onSave: PropTypes.func.isRequired,
    params: PropTypes.arrayOf(PropTypes.shape({
        name: PropTypes.string.isRequired
    })),
    readOnly: PropTypes.bool,
    subtitle: PropTypes.string,
    title: PropTypes.string,
    value: PropTypes.string
};

export default CodeEditModal;
