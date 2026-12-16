import React, {useState} from 'react';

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
            <span>MKE Tools (v1.1.0)</span>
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

export const register = host => {
    host.registerSlot('WorkspaceOverlay', QuickWorkspaceBar);
};

export default register;