import {ipcRenderer} from 'electron';
import bindAll from 'lodash.bindall';
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';
import {connect} from 'react-redux';

import {createAddonSlotComponent} from '../../addonRuntime';
import {
    buildInteractiveEmbedFragment,
    buildInteractiveEmbedHtmlDocument,
    captureWorkspaceVisual,
    sanitizeExportFilename
} from '../../blockExportUtils';
import {subscribeBlockExportRequests} from './saveSvgAsPngHook';
import styles from './BlockExportModal.css';

const TAB_PDF = 'pdf';
const TAB_WEB = 'web';

class BlockExportModal extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleExportRequest',
            'handleClose',
            'handleSaveSvg',
            'handleSavePng',
            'handleCopySvg',
            'handleSaveHtml',
            'handleCopyWebFragment',
            'handleToggleSnippet',
            'handleSelectPdfTab',
            'handleSelectWebTab'
        ]);
        this.state = {
            visible: false,
            loading: false,
            activeTab: TAB_PDF,
            showSnippet: false,
            svgMarkup: '',
            svgDataUri: '',
            pngDataUri: '',
            width: 0,
            height: 0,
            embedFragment: '',
            fullHtmlDocument: '',
            baseFileName: 'mkeblock-blocks',
            captureLabel: '',
            statusMessage: '',
            error: ''
        };
    }

    componentDidMount () {
        this._unsubscribe = subscribeBlockExportRequests(this.handleExportRequest);
    }

    componentWillUnmount () {
        if (this._unsubscribe) {
            this._unsubscribe();
        }
    }

    async handleExportRequest ({element, fileName, options}) {
        const title = this.props.projectTitle || 'MKEBlock Program';
        const baseFileName = sanitizeExportFilename(fileName || title, 'svg').replace(/\.svg$/i, '');

        this.setState({
            visible: true,
            loading: true,
            error: '',
            statusMessage: '',
            baseFileName,
            captureLabel: (options && options.captureLabel) || ''
        });

        try {
            const captured = await captureWorkspaceVisual(element, options);
            const generatedCode = this.props.codeEditorValue || '';
            const codeLanguage = (this.props.deviceId && /python/i.test(this.props.deviceId)) ? 'Python' : 'C++';

            const embedPayload = {
                title,
                svgMarkup: captured.svgMarkup,
                generatedCode,
                codeLanguage,
                deviceName: this.props.deviceName || this.props.deviceId || ''
            };

            const embedFragment = buildInteractiveEmbedFragment(embedPayload);
            const fullHtmlDocument = buildInteractiveEmbedHtmlDocument(embedPayload);

            this.setState({
                loading: false,
                svgMarkup: captured.svgMarkup,
                svgDataUri: captured.svgDataUri,
                pngDataUri: captured.pngDataUri,
                width: captured.width,
                height: captured.height,
                embedFragment,
                fullHtmlDocument
            });
        } catch (err) {
            this.setState({
                loading: false,
                error: err.message || 'Unable to export workspace blocks.'
            });
        }
    }

    handleClose () {
        this.setState({
            visible: false,
            statusMessage: '',
            error: ''
        });
    }

    copyText (text, message) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text);
        }
        this.setState({statusMessage: message, error: ''});
    }

    async saveFile ({extension, encoding, data, filters, successLabel}) {
        const defaultName = sanitizeExportFilename(this.state.baseFileName, extension);
        try {
            const res = await ipcRenderer.invoke('block-export:save-file', {
                defaultName,
                filters,
                encoding,
                data
            });
            if (res && res.ok) {
                this.setState({
                    statusMessage: `${successLabel}: ${res.filePath}`,
                    error: ''
                });
            } else if (res && !res.canceled) {
                this.setState({error: res.error || 'Failed to save file.'});
            }
        } catch (err) {
            this.setState({error: err.message || 'Failed to save file.'});
        }
    }

    handleSaveSvg () {
        this.saveFile({
            extension: 'svg',
            encoding: 'utf8',
            data: this.state.svgMarkup,
            filters: [{name: 'Scalable Vector Graphics', extensions: ['svg']}],
            successLabel: 'Saved SVG'
        });
    }

    handleSavePng () {
        const base64 = String(this.state.pngDataUri || '').replace(/^data:image\/png;base64,/, '');
        this.saveFile({
            extension: 'png',
            encoding: 'base64',
            data: base64,
            filters: [{name: 'PNG Image', extensions: ['png']}],
            successLabel: 'Saved PNG'
        });
    }

    handleCopySvg () {
        this.copyText(this.state.svgMarkup, 'Copied SVG markup to clipboard!');
    }

    handleSaveHtml () {
        this.saveFile({
            extension: 'html',
            encoding: 'utf8',
            data: this.state.fullHtmlDocument,
            filters: [{name: 'Interactive HTML Document', extensions: ['html']}],
            successLabel: 'Saved Interactive HTML'
        });
    }

    handleCopyWebFragment () {
        this.copyText(
            this.state.embedFragment,
            'Copied interactive HTML/SVG widget snippet to clipboard!'
        );
    }

    handleToggleSnippet () {
        this.setState(prev => ({showSnippet: !prev.showSnippet}));
    }

    handleSelectPdfTab () {
        this.setState({activeTab: TAB_PDF});
    }

    handleSelectWebTab () {
        this.setState({activeTab: TAB_WEB});
    }

    render () {
        if (!this.state.visible) {
            return null;
        }

        const {
            activeTab,
            baseFileName,
            captureLabel,
            embedFragment,
            error,
            fullHtmlDocument,
            height,
            loading,
            pngDataUri,
            showSnippet,
            statusMessage,
            svgDataUri,
            width
        } = this.state;

        const iframeExample = `<iframe src="${sanitizeExportFilename(baseFileName, 'html')}" ` +
            'width="100%" height="460" style="border:0;border-radius:10px;"></iframe>';

        return (
            <div className={styles.modalOverlay}>
                <div className={styles.modalContainer}>
                    <div className={styles.header}>
                        <h2 className={styles.headerTitle}>
                            Export Blocks &amp; Web Interactive Embed
                        </h2>
                        <button
                            aria-label="Close export modal"
                            className={styles.closeBtn}
                            type="button"
                            onClick={this.handleClose}
                        >
                            x
                        </button>
                    </div>

                    <div className={styles.tabsBar}>
                        <div className={styles.tabsGroup}>
                            <button
                                className={classNames(
                                    styles.tabBtn,
                                    activeTab === TAB_PDF ? styles.tabBtnActive : null
                                )}
                                type="button"
                                onClick={this.handleSelectPdfTab}
                            >
                                1. PDF / In ấn (Vector SVG &amp; PNG)
                            </button>
                            <button
                                className={classNames(
                                    styles.tabBtn,
                                    activeTab === TAB_WEB ? styles.tabBtnActive : null
                                )}
                                type="button"
                                onClick={this.handleSelectWebTab}
                            >
                                2. Tài liệu Online (Web HTML + Code)
                            </button>
                        </div>
                        {width > 0 && height > 0 ? (
                            <span className={styles.dimensionsMeta}>
                                {captureLabel ? `${captureLabel} · ` : ''}
                                {width} x {height} px
                            </span>
                        ) : null}
                    </div>

                    <div className={styles.body}>
                        {statusMessage ? (
                            <div className={classNames(styles.statusBanner, styles.statusSuccess)}>
                                {statusMessage}
                            </div>
                        ) : null}

                        {error ? (
                            <div className={classNames(styles.statusBanner, styles.statusError)}>
                                {error}
                            </div>
                        ) : null}

                        {loading ? (
                            <div className={styles.previewBox}>
                                Rendering crisp vector SVG &amp; PNG...
                            </div>
                        ) : null}

                        {!loading && activeTab === TAB_PDF ? (
                            <React.Fragment>
                                <div className={styles.previewBox}>
                                    {pngDataUri || svgDataUri ? (
                                        <img
                                            alt="Workspace blocks preview"
                                            className={styles.previewImg}
                                            src={pngDataUri || svgDataUri}
                                        />
                                    ) : null}
                                </div>
                                <div className={styles.hintText}>
                                    <strong>Vector SVG</strong> giữ nét tuyệt đối khi phóng to trong PDF,
                                    Word, InDesign hoặc Illustrator. <strong>PNG 2x</strong> trong suốt
                                    tiện chèn nhanh vào slide hoặc ảnh minh họa.
                                </div>
                                <div className={styles.actionsRow}>
                                    <button
                                        className={styles.primaryBtn}
                                        type="button"
                                        onClick={this.handleSaveSvg}
                                    >
                                        Save SVG (Vector PDF)
                                    </button>
                                    <button
                                        className={styles.blueBtn}
                                        type="button"
                                        onClick={this.handleSavePng}
                                    >
                                        Save PNG (Transparent 2x)
                                    </button>
                                    <button
                                        className={styles.secondaryBtn}
                                        type="button"
                                        onClick={this.handleCopySvg}
                                    >
                                        Copy &lt;svg&gt; Code
                                    </button>
                                </div>
                            </React.Fragment>
                        ) : null}

                        {!loading && activeTab === TAB_WEB ? (
                            <React.Fragment>
                                <iframe
                                    className={styles.iframePreview}
                                    sandbox="allow-scripts"
                                    srcDoc={fullHtmlDocument}
                                    title="Interactive Web Embed Preview"
                                />
                                <div className={styles.hintText}>
                                    Khung nhúng tương tác: người học có thể phóng to/thu nhỏ block và chuyển tab{' '}
                                    <strong>Blocks</strong> / <strong>Code</strong> (kèm nút Copy Code), không cần
                                    thư viện ngoài. Dùng trực tiếp mã <code>&lt;div&gt;</code> trong HTML/Markdown
                                    hoặc lưu file <code>.html</code> để nhúng bằng <code>&lt;iframe&gt;</code>.
                                </div>
                                <div className={styles.actionsRow}>
                                    <button
                                        className={styles.primaryBtn}
                                        type="button"
                                        onClick={this.handleCopyWebFragment}
                                    >
                                        Copy HTML Widget (&lt;div&gt;)
                                    </button>
                                    <button
                                        className={styles.blueBtn}
                                        type="button"
                                        onClick={this.handleSaveHtml}
                                    >
                                        Save Standalone .html (for iframe)
                                    </button>
                                    <button
                                        className={styles.secondaryBtn}
                                        type="button"
                                        onClick={this.handleToggleSnippet}
                                    >
                                        {showSnippet ? 'Hide Code' : 'View Embed Code'}
                                    </button>
                                </div>
                                {showSnippet ? (
                                    <React.Fragment>
                                        <div className={styles.hintText}>
                                            Ví dụ nhúng bằng iframe sau khi up file <code>.html</code> lên web/GitHub
                                            Pages: <code>{iframeExample}</code>
                                        </div>
                                        <pre className={styles.snippetBox}>{embedFragment}</pre>
                                    </React.Fragment>
                                ) : null}
                            </React.Fragment>
                        ) : null}
                    </div>
                </div>
            </div>
        );
    }
}

BlockExportModal.propTypes = {
    codeEditorValue: PropTypes.string,
    deviceId: PropTypes.string,
    deviceName: PropTypes.string,
    projectTitle: PropTypes.string
};

const mapStateToProps = state => ({
    codeEditorValue: state.scratchGui.code && state.scratchGui.code.codeEditorValue,
    deviceId: state.scratchGui.device && state.scratchGui.device.deviceId,
    deviceName: state.scratchGui.device && state.scratchGui.device.deviceName,
    projectTitle: state.scratchGui.projectTitle
});

export default createAddonSlotComponent('BlockExportModal', connect(mapStateToProps)(BlockExportModal));
