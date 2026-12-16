import React, {useState} from 'react';
import {connect} from 'react-redux';

// Component 1: Thanh công cụ đếm khối ở góc dưới bên phải
const QuickWorkspaceBar = ({vm}) => {
    const [blockCount, setBlockCount] = useState(0);

    const handleCountBlocks = () => {
        const target = vm && vm.editingTarget;
        const blocks = (target && target.blocks && target.blocks._blocks) || {};
        setBlockCount(Object.keys(blocks).length);
    };

    return (
        <div
            style={{
                position: 'fixed',
                right: '14px',
                bottom: '12px',
                zIndex: 4800,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                background: '#0f172a',
                color: '#ffffff',
                padding: '6px 12px',
                borderRadius: '10px',
                fontSize: '12px',
                boxShadow: '0 6px 20px rgba(0,0,0,0.25)'
            }}
        >
            <span>MKE Tools (v1.2.0)</span>
            <button
                style={{
                    border: 0,
                    background: '#22c55e',
                    color: '#fff',
                    borderRadius: '6px',
                    padding: '4px 9px',
                    cursor: 'pointer',
                    fontWeight: 700
                }}
                type="button"
                onClick={handleCountBlocks}
            >
                Dem khoi: {blockCount}
            </button>
        </div>
    );
};

// Component 2: Modal hướng dẫn OTA thay thế TipsLibrary
const CustomOtaTutorialModal = connect(
    state => ({visible: state.scratchGui.modals.tipsLibrary}),
    dispatch => ({onClose: () => dispatch({type: 'scratch-gui/modals/CLOSE_MODAL', modal: 'tipsLibrary'})})
)(({visible, onClose}) => {
    if (!visible) return null;
    return (
        <div
            style={{
                position: 'fixed',
                inset: 0,
                zIndex: 5200,
                background: 'rgba(15,23,42,0.65)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
            }}
        >
            <div style={{background: '#fff', padding: '24px', borderRadius: '12px', maxWidth: '420px'}}>
                <h3 style={{marginTop: 0}}>Giao dien Tutorials OTA (v1.2.0)</h3>
                <p>Day la giao dien duoc thay the hoan toan tu myBlockAddon ma khong can cai lai App.</p>
                <button type="button" onClick={onClose}>Dong lai</button>
            </div>
        </div>
    );
});

// Hàm register duy nhất đăng ký cả 2 slot
export const register = host => {
    host.registerSlot('WorkspaceOverlay', QuickWorkspaceBar);
    host.registerSlot('TipsLibrary', CustomOtaTutorialModal);
};

export default register;