# Kiến trúc MKEBlock Addon Loader (Hot UI Updates)

Hệ thống **Addon Loader** cho phép bạn tách các tính năng UI mở rộng của MKEBlock ra kho GitHub riêng (`Khuuxuanngoc/myBlockAddon`) và đẩy bản cập nhật nóng xuống máy người dùng **mà không cần build/cài đặt lại bộ cài app 200-300 MB**.

---

## 1. Các thành phần chính trong codebase

- **Backend & Crash-Loop Guard** ([addonManager.js](file:///d:/git/github/khuuxuanngoc/Test/openblock-desktop-kxn/src/main/addonManager.js)):
  - Quản lý cấu hình `onlineAddons` trong `ElectronStore` (mặc định trỏ `Khuuxuanngoc/myBlockAddon`).
  - Tải `addon-manifest.json` và bundle JS với `requestFreshBuffer(..., {preferGitHubApi: true})`.
  - Kiểm tra tương thích `minAppVersion` / `maxAppVersion` với `package.json` (`compareVersions`).
  - Xác thực toàn vẹn file bằng **SHA-256** trước khi ghi vào `<userData>/addons/active/`.
  - Tự sao lưu bản ổn định trước đó sang `<userData>/addons/previous/`.
  - **Cơ chế tự Rollback nếu Addon lỗi:** Mỗi lần khởi động app có nạp OTA addon, bộ đếm `pendingBootAttempts` tăng lên 1. Chỉ khi Renderer chạy xong và gọi `addons:confirm-healthy`, bộ đếm mới reset về `0`. Nếu addon gây treo/lỗi khởi động 2 lần liên tiếp (`>= 2`), lần mở app thứ 3 sẽ **tự động rollback** về bản trước hoặc về UI built-in gốc.

- **Renderer Host Bridge & ErrorBoundary Slots** ([addonRuntime.js](file:///d:/git/github/khuuxuanngoc/Test/openblock-desktop-kxn/src/renderer/addonRuntime.js)):
  - Cung cấp `window.MKEBlockAddonHost` (`React`, `PropTypes`, `connect`, `VM`, `ipcRenderer`, `FormattedMessage`, `defineMessages`).
  - Cung cấp các **UI Override Slots** được bọc `<ErrorBoundary>`:
    - `DeviceLibrary`
    - `ExtensionLibrary`
    - `TipsLibrary`
    - `Cards`
    - `BlockExportModal`
    - `WorkspaceOverlay`
  - Nếu một component OTA ném lỗi khi render, `AddonSlotBoundary` tự động bắt lỗi và hiển thị lại component built-in đi kèm app (không bao giờ làm trắng màn hình).

- **Giao diện quản lý** ([AddonManagerModal.jsx](file:///d:/git/github/khuuxuanngoc/Test/openblock-desktop-kxn/src/renderer/components/addon-manager-modal/AddonManagerModal.jsx)):
  - Mở nhanh từ bất kỳ màn hình nào trong app bằng phím tắt **`Ctrl + Shift + Alt + A`**.
  - Cho phép: `Check Updates`, `Install / Update Live`, `Test Local (.json / .js)`, `Rollback Previous`, `Reset Built-in Only`, `Enable/Disable Loader`.

---

## 2. Quy trình đóng gói & phát hành Addon mới

1. Tạo/sửa code addon (khởi đầu từ [doc/addon-starter-template/src/index.js](file:///d:/git/github/khuuxuanngoc/Test/openblock-desktop-kxn/doc/addon-starter-template/src/index.js)).
2. Chạy lệnh build bundle:
   ```bash
   npm run build:addon -- --version=1.0.1 --notes="Mo ta thay doi"
   ```
3. Mở app -> nhấn **`Ctrl + Shift + Alt + A`** -> **`Test Local (.json / .js)`** -> chọn `dist-addon/addon-manifest.json` để kiểm tra ngay trực tiếp.
4. Khi đã OK, đẩy `dist-addon/addon-manifest.json` và `dist-addon/mkeblock-addons-renderer.js` lên nhánh `main` của `Khuuxuanngoc/myBlockAddon` (lưu ý `rendererBundleUrl` trong `addon-manifest.json` trỏ đúng vị trí tương đối file `.js` trên repo).
