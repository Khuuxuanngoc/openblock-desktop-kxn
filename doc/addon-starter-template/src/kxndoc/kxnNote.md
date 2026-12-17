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

---

## Giai đoạn 4 (KIỂM TRA AN TOÀN): Test ErrorBoundary chống sập App khi code OTA lỗi

Thử cố ý viết lỗi trong WorkspaceOverlay (const Broken = () => { throw new Error('Test crash'); };) rồi build & nạp:

Kết quả: Màn hình chính vẫn chạy bình thường (không trắng trang), khi mở Ctrl+Shift+Alt+A sẽ thấy khung đỏ báo: Runtime Fallback Notice: Slot "WorkspaceOverlay" override failed: Test crash

### Bước 1: Mở & sửa file code mẫu Addon

Mở file `doc/addon-starter-template/src/index.js`, xóa nội dung cũ và dán toàn bộ đoạn code cố ý gây lỗi dưới đây:

```
const BrokenOverlay = () => {
    throw new Error('Test crash');
};

export const register = host => {
    host.registerSlot('WorkspaceOverlay', BrokenOverlay);
};

export default register;
```

### Bước 2: Build gói Addon bị lỗi (v1.4.0)

Chạy lệnh sau trong terminal (tại thư mục gốc `openblock-desktop-kxn`):

```
npm run build:addon -- --version=1.4.0 --notes="Test ErrorBoundary"
```

### Bước 3: Khởi động lại App & nạp thử bản 1.4.0

Nếu đang mở App từ trước, hãy tắt app (`Ctrl + C` ở terminal cũ) rồi bật lại npm start để app chạy bản sửa `AddonSlotBoundary` mới nhất.
Nhấn `Ctrl + Shift + Alt + A` mở MKEBlock Addon Loader.
Nhấn `Test Local (.json / .js)` -> chọn file `dist-addon\addon-manifest`.json vừa build ở Bước 2.

### Bước 4: Quan sát kết quả chứng minh an toàn

App KHÔNG bị trắng màn hình hay treo: Toàn bộ workspace, kéo khối, chọn Board, Tutorials vẫn dùng bình thường.
Ngay trong cửa sổ `Ctrl + Shift + Alt + A` (hoặc bấm `Ctrl + Shift + Alt + A` mở lại lần nữa sau khi đóng), bạn sẽ thấy khung cảnh báo màu đỏ hiện lên: `Runtime Fallback Notice: Slot "WorkspaceOverlay" override failed: Test crash` (Nghĩa là React ErrorBoundary đã tóm gọn lỗi trong `WorkspaceOverlay` và tự trả slot đó về trạng thái an toàn ban đầu).

### Bước 5: Dọn sạch lại sau khi test xong

Sau khi xác nhận xong Giai đoạn 4:

Mở `Ctrl + Shift + Alt + A` -> bấm `Rollback Previous` (quay về `v1.3.0`) hoặc `Reset Built-in Only` để xóa bản test lỗi này.
Nhớ trả lại nội dung bình thường cho `doc/addon-starter-template/src/index.js` để không bị quên code throw new Error cho các lần build sau.

<details>

![GD_0004_2](GD_0004_2.png)
</details>
