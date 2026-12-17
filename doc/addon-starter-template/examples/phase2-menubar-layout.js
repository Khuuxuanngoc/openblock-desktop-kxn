/**
 * Giai đoạn 2 — Ví dụ mẫu tùy biến MenuBar & Bố cục toàn App qua `myBlockAddon`
 */
export const register = host => {
    const React = host.libs.React;

    // 1. Tùy biến thanh MenuBar phía trên (đổi màu nền, ẩn nút thừa, thêm nút riêng)
    host.configureMenuBar({
        backgroundColor: '#1E3A8A',
        textColor: '#FFFFFF',
        // Các khóa có thể ẩn: 'language', 'file', 'edit', 'device', 'connection',
        // 'save', 'wiki', 'tutorials', 'screenshot', 'uploadFirmware', 'programMode', 'settings'
        hideItems: ['screenshot'],
        extraButtons: [
            {
                id: 'mke-portal',
                label: 'MakerEDU',
                title: 'Mở trang hướng dẫn MakerEDU',
                backgroundColor: '#F59E0B',
                textColor: '#111827',
                onClick: () => {
                    window.open('https://makeredu.vn/', '_blank');
                }
            }
        ]
    });

    // 2. Đổi màu nền workspace / toolbox hoặc chèn CSS tùy ý
    host.configureLayout({
        workspaceBg: '#F8FAFC'
    });

    // 3. (Tùy chọn) Gắn thêm React widget nhỏ ở góc phải MenuBar qua slot `MenuBarTail`
    const StatusBadge = props => React.createElement(
        'span',
        {
            style: {
                padding: '4px 8px',
                borderRadius: '999px',
                background: 'rgba(16, 185, 129, 0.22)',
                border: '1px solid rgba(16, 185, 129, 0.65)',
                color: '#ECFDF5',
                fontSize: '11px',
                fontWeight: 700
            }
        },
        props.deviceName ? `Board: ${props.deviceName}` : 'Chưa chọn board'
    );
    host.registerSlot('MenuBarTail', StatusBadge);

    // 4. (Nâng cao) Thay thế hoặc bọc toàn bộ `MenuBar` / `AppLayout`:
    // host.registerSlot('MenuBar', props => {
    //     const {BuiltInMenuBar, ...rest} = props;
    //     return React.createElement(BuiltInMenuBar, rest);
    // });
};

export default register;
