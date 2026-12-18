# Nhật ký Lỗi & Bản Vá (MKEBlock Desktop)

Tài liệu tổng hợp các lỗi đã gặp trong quá trình phát triển **MKEBlock** trên nền **OpenBlock Desktop**, phân loại rõ nguồn gốc (**Core OpenBlock**, **Tài nguyên/Tools ngoài**, hoặc **Phát sinh khi tùy biến tính năng mới**) để tiện rà soát và bảo trì.

---

## Tổng hợp theo thời gian

| Thời điểm | Commit | Mô tả lỗi | Nguồn gốc lỗi | Nguyên nhân & Cách đã xử lý |
| :--- | :--- | :--- | :--- | :--- |
| **2026-12-12 18:23** | `14b3e9f` | Lỗi import extension `mkl_vn.mext` | **Tài nguyên / Tools ngoài** | Thiếu bộ công cụ biên dịch; đã tải bổ sung tools từ `openblock-tools` `v2.11.1`. |
| **2026-12-15 13:29 – 14:29** | `1a26c39`, `35e266f` | Build macOS trên GitHub Actions bị lỗi đường dẫn artifact & signing | **Phát sinh** (đổi tên app `MKEBlock` & cấu hình CI) | Cập nhật đường dẫn artifact khớp `MKEBlock`, chuyển runner sang `macos-15` và cấu hình build test không ký số. |
| **2026-12-15 21:58** | `e18d8aa` | 2 khối gửi hoặc 2 Sprite dùng `Upload Mode Broadcast` bị đè hoặc không chạy song song | **Phát sinh** (tính năng mới `Upload Mode Broadcast`) | [uploadModeBroadcast.js](src/renderer/uploadModeBroadcast.js) ban đầu chỉ lưu 1 cặp `_activeMessage`/`_activeValue`; đã sửa để đọc tĩnh tên message trên từng hat block và kích hoạt riêng từng thread tương ứng. |
| **2026-12-17 16:44** | `a66ffea` | `Choose a Sprite` & `Choose a Backdrop` không tải được hình ảnh | **Core OpenBlock / Kho asset** | [ElectronStorageHelper.js](src/common/ElectronStorageHelper.js) gốc chỉ đọc asset cục bộ; đã thêm fallback tải từ GitHub `openblock-assets` / Scratch CDN và cache vào `userData/assets-cache`. |
| **2026-12-18 15:15** | `0513204` | Gán biến `set state to 1 - state` ra `0` nhưng biến giữ nguyên `1` | **Core OpenBlock** (`openblock-vm`) | Hàm `setVariableTo` trong `openblock-vm/src/blocks/scratch3_data.js` kiểm tra `if (args.VALUE)` làm các giá trị falsy (`0`, `false`, `""`) bị bỏ qua. Đã vá runtime trong [vmBugfixes.js](src/renderer/vmBugfixes.js) (`patchVmBuiltinBugfixes`) để chỉ bỏ qua `undefined`/`null`. |
| **2026-12-18 15:33** | `cdd6519` | Load file project tự sinh thêm nhiều Sprite trống trùng lặp | **Phát sinh** (tính năng tách workspace Board / Sprite) | Trong [uploadSpriteRuntime.js](src/renderer/uploadSpriteRuntime.js), quá trình `loadProject` bất đồng bộ phát sự kiện trung gian kích hoạt tạo Sprite mới, cộng với prefix `uploadModeBroadcast_*` bị xếp nhầm vào device opcode. Đã thêm `loadingProjectDepth`, chống gọi trùng (`pendingVisibleSpritePromise`) và gỡ prefix nhầm. |
| **2026-12-18 17:43** | `d17f681` | Mất ô đổi tên (`Rename`) / MenuBar bị nhảy hoặc đè chữ khi load project (bản tiếng Việt) | **Phối hợp Core `openblock-gui` + Phát sinh** (thêm nút mới & nhãn tiếng Việt dài) | Cơ chế `isOverflow` của `openblock-gui` tự thu gọn vùng tên file khi thanh menu chật; đã tối ưu `flex`, `min-width: 0` và padding trong [CustomMenuBar.css](src/renderer/components/custom-menu-bar/CustomMenuBar.css). |
| **2026-12-18 20:05** | *(Sắp commit)* | Capture bên **Sprite** ra ảnh trong suốt (`1206×1466`), ảnh cao bên **Board** bị cắt đầu khi xem trước | **Core `openblock-save-svg-as-png` + Phát sinh** (`BlockExportModal`) | Thư viện cũ dùng `innerHTML` + regex `translate(...)` không xử lý `scale(...)`, thiếu `<defs>` và lấy nhầm canvas khi đổi tab; CSS `.previewBox` canh giữa dọc làm tràn đầu ảnh. Đã viết lại bằng XML DOM chuẩn trong [blockExportUtils.js](src/renderer/blockExportUtils.js), chọn đúng canvas active qua [saveSvgAsPngHook.js](src/renderer/components/block-export-modal/saveSvgAsPngHook.js) và sửa CSS ở [BlockExportModal.css](src/renderer/components/block-export-modal/BlockExportModal.css). |

---

## Phân loại nhanh theo nguồn gốc

### 1. Lỗi thuộc Core OpenBlock / thư viện gốc
- `openblock-vm`: `setVariableTo` bỏ qua giá trị `0`, `false`, `""` (`0513204`).
- `ElectronStorageHelper`: không có fallback tải asset online khi thiếu kho asset cục bộ (`a66ffea`).
- `openblock-save-svg-as-png`: xử lý SVG bằng `innerHTML` và regex gây lỗi trắng/trong suốt khi canvas đang transform (`blockExportUtils.js`).
- `openblock-gui` MenuBar overflow: dễ ẩn `Rename` / co giãn sai khi nhãn dài hoặc thêm nút (`d17f681`).

### 2. Lỗi phát sinh trong quá trình tùy biến MKEBlock
- `Upload Mode Broadcast`: 2 block hoặc 2 Sprite ghi đè state message (`e18d8aa`).
- `Upload Sprite Runtime`: tạo trùng Sprite trống khi nạp project (`cdd6519`).
- CI macOS / Artifact paths khi rebrand sang `MKEBlock` (`1a26c39`, `35e266f`).
- Giao diện `BlockExportModal`: ảnh cao bị tràn lên trên vùng cuộn của `.previewBox` (`BlockExportModal.css`).
