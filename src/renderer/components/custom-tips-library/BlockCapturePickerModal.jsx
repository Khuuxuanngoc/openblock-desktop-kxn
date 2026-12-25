import bindAll from 'lodash.bindall';
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';
import VM from 'openblock-vm';

import {captureWorkspaceVisual} from '../../blockExportUtils';
import {isDeviceTarget, setWorkspaceScope} from '../../uploadSpriteRuntime';
import styles from './BlockCapturePickerModal.css';

const NEXT_STATEMENT_TYPE = 3;
const INPUT_VALUE_TYPE = 1;

/**
 * Resolve ScratchBlocks instance and active main workspace cleanly.
 * @returns {{ScratchBlocks: ?object, workspace: ?object}} resolved references.
 */
const getWorkspaceContext = () => {
    try {
        const host = typeof window === 'undefined' ? null : window.MKEBlockAddonHost;
        const ScratchBlocks = host && typeof host.getScratchBlocks === 'function' ? host.getScratchBlocks() : null;
        const workspace = ScratchBlocks && typeof ScratchBlocks.getMainWorkspace === 'function' ?
            ScratchBlocks.getMainWorkspace() :
            null;
        return {ScratchBlocks, workspace};
    } catch (err) {
        return {ScratchBlocks: null, workspace: null};
    }
};

/**
 * Format a concise readable label from a Blockly block's visible inputs & fields.
 * @param {object} block - ScratchBlocks block instance.
 * @param {?object} ScratchBlocks - ScratchBlocks namespace.
 * @param {number} [depthLimit] - recursion guard for inline reporter values.
 * @returns {string} human-readable block summary.
 */
const describeBlockLabel = (block, ScratchBlocks, depthLimit = 1) => {
    if (!block) {
        return 'block';
    }
    const statementConst = (ScratchBlocks && ScratchBlocks.NEXT_STATEMENT) || NEXT_STATEMENT_TYPE;
    const valueConst = (ScratchBlocks && ScratchBlocks.INPUT_VALUE) || INPUT_VALUE_TYPE;
    const parts = [];
    const inputs = Array.isArray(block.inputList) ? block.inputList : [];
    for (let i = 0; i < inputs.length; i++) {
        const input = inputs[i];
        if (!input) {
            continue;
        }
        const fieldRow = Array.isArray(input.fieldRow) ? input.fieldRow : [];
        for (let f = 0; f < fieldRow.length; f++) {
            const field = fieldRow[f];
            if (field && typeof field.getText === 'function') {
                const text = String(field.getText() || '').trim();
                if (text) {
                    parts.push(text);
                }
            }
        }
        if (input.type === valueConst && depthLimit > 0 && input.connection && input.connection.targetBlock) {
            const valBlock = input.connection.targetBlock();
            if (valBlock) {
                parts.push(`[${describeBlockLabel(valBlock, ScratchBlocks, depthLimit - 1)}]`);
            }
        } else if (input.type === statementConst) {
            parts.push('{ ... }');
        }
    }
    const joined = parts.join(' ').replace(/\s+/g, ' ')
        .trim();
    const raw = joined || String(block.type || 'block');
    return raw.length > 68 ? `${raw.slice(0, 65)}...` : raw;
};

/**
 * Flatten a top-level Blockly stack into ordered nodes preserving indentation and DOM ancestor IDs.
 * @param {object} topBlock - root Blockly block of a stack.
 * @param {?object} ScratchBlocks - ScratchBlocks namespace.
 * @returns {Array.<object>} ordered node descriptors.
 */
const extractStackNodes = (topBlock, ScratchBlocks) => {
    const nodes = [];
    const statementConst = (ScratchBlocks && ScratchBlocks.NEXT_STATEMENT) || NEXT_STATEMENT_TYPE;

    const walkChain = (startBlock, depth, ancestorIds) => {
        let cur = startBlock;
        let chainAncestors = ancestorIds.slice();
        while (cur) {
            if (!cur.isShadow || !cur.isShadow()) {
                const nextBlock = typeof cur.getNextBlock === 'function' ? cur.getNextBlock() : null;
                const colour = typeof cur.getColour === 'function' ? cur.getColour() : '#4c97ff';
                const node = {
                    id: String(cur.id),
                    label: describeBlockLabel(cur, ScratchBlocks),
                    colour,
                    depth,
                    ancestorIds: chainAncestors.slice(),
                    nextId: nextBlock ? String(nextBlock.id) : '',
                    statementRootIds: []
                };
                nodes.push(node);

                const inputs = Array.isArray(cur.inputList) ? cur.inputList : [];
                const nextAncestors = chainAncestors.concat([node.id]);
                for (let i = 0; i < inputs.length; i++) {
                    const input = inputs[i];
                    if (
                        input &&
                        input.type === statementConst &&
                        input.connection &&
                        typeof input.connection.targetBlock === 'function'
                    ) {
                        const stmtHead = input.connection.targetBlock();
                        if (stmtHead) {
                            node.statementRootIds.push(String(stmtHead.id));
                            walkChain(stmtHead, depth + 1, nextAncestors);
                        }
                    }
                }
                chainAncestors = nextAncestors;
            }
            cur = typeof cur.getNextBlock === 'function' ? cur.getNextBlock() : null;
        }
    };

    walkChain(topBlock, 0, []);
    return nodes;
};

class BlockCapturePickerModal extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleSelectAll',
            'handleSwitchTarget',
            'handleToggleBlockCheckbox',
            'handleStartFromBlock',
            'handleStopAfterBlock',
            'handleOnlyThisBlock',
            'handleOnlyThisStack',
            'handleApply',
            'handleClose'
        ]);
        this.state = {
            stacks: [],
            activeTargetId: '',
            switchingTarget: false,
            rootBlockId: '',
            excludedIds: [],
            previewPngUri: '',
            previewWidth: 0,
            previewHeight: 0,
            rendering: false,
            error: ''
        };
        this._switchTimer = null;
        this._pendingWorkspaceCb = null;
    }

    componentDidMount () {
        if (this.props.visible) {
            this.scanWorkspace();
        }
    }

    componentDidUpdate (prevProps) {
        if (this.props.visible && !prevProps.visible) {
            this.scanWorkspace();
        }
    }

    componentWillUnmount () {
        this.clearPendingSwitchListeners();
    }

    clearPendingSwitchListeners () {
        if (this._switchTimer) {
            clearTimeout(this._switchTimer);
            this._switchTimer = null;
        }
        if (this._pendingWorkspaceCb && this.props.vm && typeof this.props.vm.removeListener === 'function') {
            this.props.vm.removeListener('workspaceUpdate', this._pendingWorkspaceCb);
            this._pendingWorkspaceCb = null;
        }
    }

    listAvailableTargets () {
        const {vm, deviceLabel} = this.props;
        if (!vm || !vm.runtime || !Array.isArray(vm.runtime.targets)) {
            return [];
        }
        const editingId = vm.editingTarget ? vm.editingTarget.id : '';
        const items = [];
        vm.runtime.targets.forEach(target => {
            if (!target) {
                return;
            }
            const rawBlocks = (target.blocks && target.blocks._blocks) || {};
            const stackCount = Object.values(rawBlocks).filter(b => b && b.topLevel && !b.shadow).length;
            const isDevice = isDeviceTarget(target);
            if (target.isStage && target.id !== editingId && stackCount === 0) {
                return;
            }
            let label = 'Sprite';
            if (isDevice) {
                label = `Board: ${deviceLabel || 'Hardware'}`;
            } else if (target.isStage) {
                label = 'Stage';
            } else {
                const rawName = (typeof target.getName === 'function' ? target.getName() : '') ||
                    (target.sprite && target.sprite.name) ||
                    'Sprite';
                label = `Sprite: ${rawName}`;
            }
            items.push({
                id: target.id,
                isDevice,
                label,
                stackCount
            });
        });
        items.sort((a, b) => {
            if (a.isDevice !== b.isDevice) {
                return a.isDevice ? -1 : 1;
            }
            return 0;
        });
        return items;
    }

    scanWorkspace () {
        const {vm} = this.props;
        const activeTargetId = vm && vm.editingTarget ? vm.editingTarget.id : '';
        const {ScratchBlocks, workspace} = getWorkspaceContext();
        if (!workspace || typeof workspace.getTopBlocks !== 'function') {
            this.setState({
                stacks: [],
                activeTargetId,
                switchingTarget: false,
                rootBlockId: '',
                excludedIds: [],
                previewPngUri: '',
                error: 'No active Blockly workspace found.'
            });
            return;
        }

        const topBlocks = workspace.getTopBlocks(true)
            .filter(b => b && (!b.isShadow || !b.isShadow()));
        const stacks = topBlocks.map((top, idx) => ({
            stackIndex: idx,
            topBlockId: String(top.id),
            nodes: extractStackNodes(top, ScratchBlocks)
        }));

        this.setState({
            stacks,
            activeTargetId,
            switchingTarget: false,
            rootBlockId: '',
            excludedIds: [],
            previewPngUri: stacks.length === 0 ? '' : this.state.previewPngUri,
            previewWidth: stacks.length === 0 ? 0 : this.state.previewWidth,
            previewHeight: stacks.length === 0 ? 0 : this.state.previewHeight,
            error: stacks.length === 0 ? 'Selected workspace currently has no blocks.' : ''
        }, () => {
            if (stacks.length > 0) {
                this.renderCapturePreview();
            }
        });
    }

    handleSwitchTarget (event) {
        const targetId = event.currentTarget.dataset.targetid;
        const isDevice = event.currentTarget.dataset.isdevice === 'true';
        const {vm} = this.props;
        if (!targetId || !vm || !vm.runtime) {
            return;
        }
        const currentEditingId = vm.editingTarget ? vm.editingTarget.id : '';
        if (targetId === currentEditingId && !this.state.switchingTarget) {
            return;
        }

        this.clearPendingSwitchListeners();
        this.setState({
            activeTargetId: targetId,
            switchingTarget: true,
            previewPngUri: '',
            error: ''
        });

        const finishScan = () => {
            this.clearPendingSwitchListeners();
            window.requestAnimationFrame(() => {
                this._switchTimer = setTimeout(() => {
                    this.scanWorkspace();
                }, 40);
            });
        };

        if (typeof vm.once === 'function') {
            this._pendingWorkspaceCb = finishScan;
            vm.once('workspaceUpdate', this._pendingWorkspaceCb);
        }
        this._switchTimer = setTimeout(finishScan, 250);

        setWorkspaceScope(isDevice ? 'device' : 'stage', vm);
        if (typeof vm.setEditingTarget === 'function') {
            vm.setEditingTarget(targetId);
        }
    }

    findStackContainingNode (blockId) {
        return this.state.stacks.find(st => st.nodes.some(n => n.id === blockId)) || null;
    }

    async renderCapturePreview () {
        const {workspace} = getWorkspaceContext();
        if (!workspace) {
            return;
        }
        const {rootBlockId, excludedIds} = this.state;
        let targetEl = null;

        if (rootBlockId && typeof workspace.getBlockById === 'function') {
            const rootBlock = workspace.getBlockById(rootBlockId);
            targetEl = rootBlock && typeof rootBlock.getSvgRoot === 'function' ?
                rootBlock.getSvgRoot() :
                null;
        }
        if (!targetEl && typeof workspace.getCanvas === 'function') {
            targetEl = workspace.getCanvas();
        }

        if (!targetEl) {
            this.setState({previewPngUri: '', error: 'Target block canvas is unavailable.'});
            return;
        }

        this.setState({rendering: true, error: ''});
        try {
            const captured = await captureWorkspaceVisual(targetEl, {
                excludeBlockIds: excludedIds
            });
            this.setState({
                previewPngUri: captured.pngDataUri || '',
                previewWidth: captured.width || 0,
                previewHeight: captured.height || 0,
                rendering: false,
                error: ''
            });
        } catch (err) {
            this.setState({
                previewPngUri: '',
                previewWidth: 0,
                previewHeight: 0,
                rendering: false,
                error: err.message || 'Nothing visible left to capture with current selection.'
            });
        }
    }

    handleSelectAll () {
        this.setState({
            rootBlockId: '',
            excludedIds: []
        }, () => this.renderCapturePreview());
    }

    handleToggleBlockCheckbox (event) {
        const id = event.currentTarget.dataset.id;
        const checked = event.currentTarget.checked;
        if (!id) {
            return;
        }
        this.setState(prev => {
            const set = new Set(prev.excludedIds);
            if (checked) {
                set.delete(id);
            } else {
                set.add(id);
            }
            const nextRoot = (!checked && prev.rootBlockId === id) ? '' : prev.rootBlockId;
            return {
                rootBlockId: nextRoot,
                excludedIds: Array.from(set)
            };
        }, () => this.renderCapturePreview());
    }

    handleStartFromBlock (event) {
        const id = event.currentTarget.dataset.id;
        if (!id) {
            return;
        }
        this.setState(prev => ({
            rootBlockId: id,
            excludedIds: prev.excludedIds.filter(exId => exId !== id)
        }), () => this.renderCapturePreview());
    }

    handleStopAfterBlock (event) {
        const id = event.currentTarget.dataset.id;
        const stack = this.findStackContainingNode(id);
        if (!stack) {
            return;
        }
        const clickedNode = stack.nodes.find(n => n.id === id);
        if (!clickedNode) {
            return;
        }

        // Exclude every block in OTHER stacks AND whatever follows `clickedNode` (its nextId),
        // keeping its ancestors & statement body intact.
        const nextExclude = new Set();
        this.state.stacks.forEach(st => {
            if (st.topBlockId !== stack.topBlockId) {
                nextExclude.add(st.topBlockId);
            }
        });
        if (clickedNode.nextId) {
            nextExclude.add(clickedNode.nextId);
        }

        const nextRoot = (
            this.state.rootBlockId &&
            stack.nodes.some(n => n.id === this.state.rootBlockId) &&
            !clickedNode.ancestorIds.includes(this.state.rootBlockId) &&
            this.state.rootBlockId !== id
        ) ? '' : this.state.rootBlockId;

        this.setState({
            rootBlockId: nextRoot,
            excludedIds: Array.from(nextExclude)
        }, () => this.renderCapturePreview());
    }

    handleOnlyThisBlock (event) {
        const id = event.currentTarget.dataset.id;
        const stack = this.findStackContainingNode(id);
        if (!stack) {
            return;
        }
        const clickedNode = stack.nodes.find(n => n.id === id);
        if (!clickedNode) {
            return;
        }
        const exclude = [];
        if (clickedNode.nextId) {
            exclude.push(clickedNode.nextId);
        }
        if (Array.isArray(clickedNode.statementRootIds)) {
            clickedNode.statementRootIds.forEach(stmtId => exclude.push(stmtId));
        }
        this.setState({
            rootBlockId: id,
            excludedIds: exclude
        }, () => this.renderCapturePreview());
    }

    handleOnlyThisStack (event) {
        const topId = event.currentTarget.dataset.topid;
        if (!topId) {
            return;
        }
        this.setState({
            rootBlockId: topId,
            excludedIds: []
        }, () => this.renderCapturePreview());
    }

    handleApply () {
        if (this.state.previewPngUri && typeof this.props.onApply === 'function') {
            this.props.onApply(this.state.previewPngUri);
        }
    }

    handleClose () {
        if (typeof this.props.onClose === 'function') {
            this.props.onClose();
        }
    }

    render () {
        if (!this.props.visible) {
            return null;
        }

        const {
            stacks,
            activeTargetId,
            switchingTarget,
            rootBlockId,
            excludedIds,
            previewPngUri,
            previewWidth,
            previewHeight,
            rendering,
            error
        } = this.state;
        const excludedSet = new Set(excludedIds);
        const availableTargets = this.listAvailableTargets();

        return (
            <div className={styles.overlay}>
                <div className={styles.modal}>
                    <div className={styles.header}>
                        <h3 className={styles.title}>
                            Select &amp; Capture Workspace Blocks
                        </h3>
                        <div className={styles.headerActions}>
                            <button
                                className={styles.headerBtn}
                                type="button"
                                onClick={this.handleSelectAll}
                            >
                                Reset / All Workspace
                            </button>
                            <button
                                className={styles.closeBtn}
                                type="button"
                                onClick={this.handleClose}
                            >
                                &times;
                            </button>
                        </div>
                    </div>

                    <div className={styles.tipBar}>
                        <span>
                            Pick a progressive slice for this step: click <strong>Up to here</strong> to capture
                            from the top down to that block, <strong>This only</strong> for 1 block, or switch
                            between Board &amp; Sprites below.
                        </span>
                    </div>

                    {availableTargets.length > 0 ? (
                        <div className={styles.targetTabsBar}>
                            <span className={styles.targetTabsLabel}>Workspace:</span>
                            {availableTargets.map(targetItem => {
                                const isActive = targetItem.id === activeTargetId;
                                return (
                                    <button
                                        className={classNames(
                                            styles.targetTab,
                                            isActive ? styles.targetTabActive : null
                                        )}
                                        data-isdevice={String(targetItem.isDevice)}
                                        data-targetid={targetItem.id}
                                        key={targetItem.id}
                                        type="button"
                                        onClick={this.handleSwitchTarget}
                                    >
                                        <span>{targetItem.label}</span>
                                        <span className={styles.targetCountBadge}>
                                            {targetItem.stackCount}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    ) : null}

                    <div className={styles.body}>
                        <div className={styles.treeCol}>
                            <div className={styles.colHead}>
                                <span>
                                    {switchingTarget ?
                                        'Switching workspace...' :
                                        `Workspace Blocks (${stacks.length} stack)`}
                                </span>
                            </div>
                            <div className={styles.treeScroll}>
                                {stacks.length === 0 ? (
                                    <div className={styles.emptyMsg}>
                                        Drag blocks into the open workspace first, then click Select Blocks.
                                    </div>
                                ) : (
                                    stacks.map((stack, sIdx) => (
                                        <div
                                            className={styles.stackGroup}
                                            key={stack.topBlockId}
                                        >
                                            <div className={styles.stackHeader}>
                                                <span>Stack #{sIdx + 1}</span>
                                                <button
                                                    className={styles.miniBtn}
                                                    data-topid={stack.topBlockId}
                                                    type="button"
                                                    onClick={this.handleOnlyThisStack}
                                                >
                                                    Only Stack #{sIdx + 1}
                                                </button>
                                            </div>
                                            <div>
                                                {stack.nodes.map(node => {
                                                    const isRoot = rootBlockId === node.id;
                                                    const isDirectlyExcluded = excludedSet.has(node.id);
                                                    const isAncestorExcluded = node.ancestorIds.some(
                                                        anc => excludedSet.has(anc)
                                                    );
                                                    const isOtherStackRooted = Boolean(
                                                        rootBlockId &&
                                                        rootBlockId !== node.id &&
                                                        !node.ancestorIds.includes(rootBlockId)
                                                    );
                                                    const isIncluded =
                                                        !isDirectlyExcluded &&
                                                        !isAncestorExcluded &&
                                                        !isOtherStackRooted;

                                                    return (
                                                        <div
                                                            className={classNames(
                                                                styles.blockRow,
                                                                isRoot ? styles.blockRowRoot : null,
                                                                isIncluded ? null : styles.blockRowDim
                                                            )}
                                                            key={node.id}
                                                            style={{paddingLeft: `${10 + (node.depth * 18)}px`}}
                                                        >
                                                            <div className={styles.blockLeft}>
                                                                <input
                                                                    checked={!isDirectlyExcluded}
                                                                    data-id={node.id}
                                                                    title="Include or exclude this block"
                                                                    type="checkbox"
                                                                    onChange={this.handleToggleBlockCheckbox}
                                                                />
                                                                <span
                                                                    className={styles.blockColorDot}
                                                                    style={{backgroundColor: node.colour}}
                                                                />
                                                                <span
                                                                    className={styles.blockLabel}
                                                                    title={node.label}
                                                                >
                                                                    {node.label}
                                                                </span>
                                                            </div>
                                                            <div className={styles.blockBtns}>
                                                                <button
                                                                    className={classNames(
                                                                        styles.miniBtn,
                                                                        isRoot ? styles.miniBtnActive : null
                                                                    )}
                                                                    data-id={node.id}
                                                                    title="Start capture from this block downward"
                                                                    type="button"
                                                                    onClick={this.handleStartFromBlock}
                                                                >
                                                                    From here
                                                                </button>
                                                                <button
                                                                    className={styles.miniBtn}
                                                                    data-id={node.id}
                                                                    title="Capture from start up to this block"
                                                                    type="button"
                                                                    onClick={this.handleStopAfterBlock}
                                                                >
                                                                    Up to here
                                                                </button>
                                                                <button
                                                                    className={styles.miniBtn}
                                                                    data-id={node.id}
                                                                    title="Capture only this single block"
                                                                    type="button"
                                                                    onClick={this.handleOnlyThisBlock}
                                                                >
                                                                    This only
                                                                </button>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>

                        <div className={styles.previewCol}>
                            <div className={styles.colHead}>
                                <span>Live Image Preview</span>
                                {rendering ? <span>Rendering...</span> : null}
                            </div>
                            <div className={styles.previewStage}>
                                {previewPngUri ? (
                                    <img
                                        alt="Selected blocks preview"
                                        className={styles.previewImg}
                                        src={previewPngUri}
                                    />
                                ) : (
                                    <div className={styles.emptyMsg}>
                                        {error || 'Select blocks on the left to preview.'}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className={styles.footer}>
                        <span className={styles.dimBadge}>
                            {previewWidth > 0 ?
                                `Output PNG: ${previewWidth * 2} × ${previewHeight * 2} px (2x retina)` :
                                ''}
                        </span>
                        <div className={styles.footerActions}>
                            <button
                                className={styles.cancelBtn}
                                type="button"
                                onClick={this.handleClose}
                            >
                                Cancel
                            </button>
                            <button
                                className={styles.applyBtn}
                                disabled={!previewPngUri || rendering}
                                type="button"
                                onClick={this.handleApply}
                            >
                                Use Selected Image
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }
}

BlockCapturePickerModal.propTypes = {
    deviceLabel: PropTypes.string,
    onApply: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
    visible: PropTypes.bool,
    vm: PropTypes.instanceOf(VM)
};

BlockCapturePickerModal.defaultProps = {
    deviceLabel: '',
    visible: false
};

export default BlockCapturePickerModal;
