# myBlock Addons (`Khuuxuanngoc/myBlockAddon`)

Repo chứa các module giao diện/công cụ bổ sung cho **MKEBlock Desktop** mà **không cần cài đặt lại file `.exe`/`.dmg`/`.AppImage`**.

## 1. Cấu trúc tối thiểu trên nhánh `main`

```text
mkeblock-addons/
├── addon-manifest.json             <-- Khai báo version, SHA-256 và đường dẫn bundle
└── mkeblock-addons-renderer.js     <-- File JS đã compile (hoặc đặt trong dist-addon/)
```

## 2. Đóng gói nhanh từ repo app chính

```bash
npm run build:addon -- --version=1.0.1 --notes="Cap nhat giao dien moi"
```

Lệnh trên tạo thư mục `dist-addon/` gồm `addon-manifest.json` (tự tính `sha256`) và `mkeblock-addons-renderer.js`.
Bạn có thể copy 2 file này lên gốc repo `Khuuxuanngoc/myBlockAddon` (nhớ cập nhật `rendererBundleUrl: "mkeblock-addons-renderer.js"` nếu đặt ngay thư mục gốc, hoặc giữ nguyên cấu trúc `dist-addon/`).

## 3. Kiểm tra & Cập nhật trong App MKEBlock

- Nhấn tổ hợp phím **`Ctrl + Shift + Alt + A`** trong app MKEBlock để mở **Addon Loader Manager**.
- Nhấn **`Test Local (.json / .js)`** để thử ngay file trong `dist-addon/addon-manifest.json` trước khi push.
- Nhấn **`Check Updates`** -> **`Install / Update Live`** để tải bản mới từ GitHub áp dụng trực tiếp.
