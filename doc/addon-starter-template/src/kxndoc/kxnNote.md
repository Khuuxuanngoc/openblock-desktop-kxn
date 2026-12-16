## Test giai đoạn 1:
Giai đoạn 1 (THÊM MỚI): Thêm thanh công cụ nổi tương tác với VM + CSS mới

Dán đoạn code sau vào doc/addon-starter-template/src/index.js:

```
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
```
- Build: `npm run build:addon -- --version=1.1.0 --notes="Add QuickWorkspaceBar"`
- Test: Nạp bản 1.1.0, kéo thử 2-3 block ra Workspace -> bấm Dem khoi ở góc dưới phải -> thấy số khối tăng đúng theo workspace thật!

<details>

![GD_0001](GD_0001.png)

</details>

---

## Giai đoạn 2 (CHỈNH SỬA SLOT CHÍNH): Thay thế hoặc tùy biến giao diện TipsLibrary (Tutorials)

Thêm slot thứ 2 ngay dưới `QuickWorkspaceBar` trong cùng file `src/index.js`:

```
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

```

- Build: `npm run build:addon -- --version=1.2.0 --notes="Override TipsLibrary slot"`
- Test:
    - Mở `Ctrl+Shift+Alt+A` -> sẽ thấy chip TipsLibrary: OTA Active sáng xanh lá (tương tự WorkspaceOverlay).
    - Bấm icon Bóng đèn (Tutorials) trên MenuBar -> hiện ra đúng hộp thoại v1.2.0 mới của bạn!

<details>

![GD_0002_001](GD_0002_001.png)

![GD_0002](GD_0002.png)

</details>

---

## Giai đoạn 3 (XÓA / ẨN UI bằng CSS hoặc Gỡ Slot): Thu gọn giao diện cho chế độ lớp học / kiểm tra

Thử sửa `src/index.js` để tự tiêm `<style>` ẩn đi một nút phụ (ví dụ nút Feedback / hay bất kỳ selector CSS nào trên MenuBar) hoặc gỡ slot `TipsLibrary`:

```
export const register = host => {
    // 1. Go bo slot da override truoc do -> tra lai giao dien goc cho Tutorials
    host.unregisterSlot('TipsLibrary');

    // 2. Vi du an nut Feedback hoac tuy bien CSS giao dien trong lop hoc
    let styleEl = document.getElementById('mke-addon-custom-css');
    if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'mke-addon-custom-css';
        document.head.appendChild(styleEl);
    }
    styleEl.textContent = `
        /* Vi du: doi mau nen thanh MenuBar hoac an mot phan tu cu the */
        [class*="menu-bar_feedback-button"] { display: none !important; }
    `;
};
```

<details>

![GD_0003_001](GD_0003_001.png)
![GD_0003_002](GD_0003_002.png)
</details>
