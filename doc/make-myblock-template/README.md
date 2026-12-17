# Make_myBlock Workspace Hub (Private)

Kho quản lý tập trung toàn bộ các repo vệ tinh của hệ sinh thái MKEBlock (dùng khi dev và khi chuyển sang máy mới).

## 1. Khi mới đổi sang máy tính khác

```powershell
# 1. Clone app chính cùng submodule Make_myBlock
git clone --recursive https://github.com/Khuuxuanngoc/openblock-desktop-kxn.git
cd openblock-desktop-kxn/Make_myBlock

# 2. Tải tự động tất cả repo liên quan (myBlockAddon-src, myBlockAddon, myBlockBoard, myBlockTutorial, ...)
node sync-repos.js
```

## 2. Chế độ tùy chọn
- Chỉ clone repo chưa có (không pull các repo đã tồn tại): `node sync-repos.js --clone-only`
- Xem thử lệnh sẽ chạy mà không thao tác thật: `node sync-repos.js --dry-run`
- Thêm/bớt repo cần tải: sửa danh sách `"repos"` trong `repos.config.json`.
