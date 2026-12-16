# Hướng dẫn Tạo & Chia sẻ Bài học (Tutorials) cho Cộng đồng MKEBlock

Tài liệu này hướng dẫn **giáo viên, học sinh và thành viên cộng đồng** (không cần là chủ sở hữu App MKEBlock) tự soạn bài hướng dẫn dạng **Thẻ nổi Kiểu A** kèm nút **Mở code mẫu (`.ob`) 1 chạm**, kiểm tra ngay trên máy tính, và chia sẻ cho lớp học hoặc đóng góp chung cho cộng đồng qua GitHub.

---

## 1. Giáo viên / Cộng đồng cần chuẩn bị gì?

Bạn chỉ cần tạo **1 thư mục** trên máy tính có cấu trúc như sau (tương tự thư mục trong VS Code):

```text
my-class-tutorials/
├── tutorials.json          <-- Danh sách bài học & từng bước hướng dẫn
├── images/
│   ├── blink-cover.png     <-- Ảnh bìa bài học (nên là 16:9 hoặc 4:3)
│   ├── blink-step1.png     <-- Ảnh minh họa Bước 1 (chụp từ App bằng nút Camera)
│   └── blink-step2.png
└── projects/
    └── lesson1-blink.ob    <-- File code mẫu (.ob) lưu trực tiếp từ App MKEBlock
```

### Cách tạo nhanh ảnh khối & file `.ob` ngay trong App MKEBlock:
1. **Tạo file `.ob` mẫu**: Lắp sẵn các khối trên MKEBlock -> vào menu **`File` -> `Save to your computer`** -> lưu thành `projects/lesson1-blink.ob`.
2. **Chụp ảnh khối sắc nét cho các bước**: Nhấn biểu tượng **Camera** trên thanh công cụ -> Tab **`1. PDF / In ấn`** -> bấm **`Save PNG (Transparent 2x)`** (cho app/web/Word) hoặc **`Save SVG (Vector PDF)`** (nếu chèn vào sách PDF không vỡ nét).

---

## 2. Cấu trúc file `tutorials.json`

Bạn có thể copy mẫu dưới đây và sửa tiêu đề, mô tả, ảnh, đường dẫn `.ob`:

```json
{
  "name": "MKEBlock Community Tutorials",
  "tutorials": [
    {
      "id": "mke-blink-led",
      "name": {
        "vi": "Bài 1: Nháy đèn LED tích hợp",
        "en": "Lesson 1: Blink Built-in LED"
      },
      "description": {
        "vi": "Hướng dẫn làm quen mạch và nạp chương trình nhấp nháy LED đầu tiên.",
        "en": "Getting started with your board and uploading your first blink program."
      },
      "author": "Tên Giáo Viên",
      "tags": ["arduino", "basic"],
      "deviceId": "arduinoUno",
      "image": "images/blink-cover.png",
      "sampleProjectUrl": "projects/lesson1-blink.ob",
      "steps": [
        {
          "title": {
            "vi": "Bước 1: Chọn Board và cắm cáp USB",
            "en": "Step 1: Select Board & Connect USB"
          },
          "description": {
            "vi": "Chọn đúng board trong mục Devices và kết nối cáp USB.",
            "en": "Choose your board in Devices and connect the USB cable."
          },
          "image": "images/blink-step1.png"
        },
        {
          "title": {
            "vi": "Bước 2: Lắp khối lặp và bật tắt LED",
            "en": "Step 2: Build Loop & Toggle LED"
          },
          "description": {
            "vi": "Kéo khối Forever và Set pin 13, hoặc bấm nút Load Sample (.ob) để mở code mẫu.",
            "en": "Drag Forever + Set pin 13, or click Load Sample (.ob)."
          },
          "image": "images/blink-step2.png",
          "code": "void loop() {\n  digitalWrite(13, HIGH);\n  delay(1000);\n  digitalWrite(13, LOW);\n  delay(1000);\n}"
        }
      ]
    }
  ]
}
```

**Lưu ý các trường quan trọng:**
- `id`: Mã duy nhất viết liền không dấu (`mke-blink-led`, `esp32-wifi-blynk`...).
- `name`, `description`, `title`: Có thể viết chuỗi ngắn gọn `"Bài 1..."` hoặc object đa ngôn ngữ `{"vi": "...", "en": "..."}`.
- `image`: Đường dẫn tương đối tới ảnh trong thư mục (`"images/..."`) hoặc link URL đầy đủ.
- `sampleProjectUrl`: Đường dẫn tương đối tới file `.ob` (`"projects/lesson1-blink.ob"`). Khi có trường này, nút **Load .ob** / **Load Sample (.ob)** sẽ hiện ra để học sinh nạp code chỉ với 1 cú bấm. Có thể đặt riêng `sampleProjectUrl` cho từng bước trong `steps[]` nếu mỗi bước có mức độ code khác nhau.
- `steps[].code` *(tùy chọn)*: Hiển thị thêm khung code C++/Python kèm nút **Copy** ngay trên thẻ hướng dẫn.

---

## 3. Kiểm tra thử ngay trên máy trước khi công khai (`Test Local`)

Giáo viên chưa cần biết Git hay đẩy code lên mạng vẫn test được bài giảng của mình:
1. Mở App **MKEBlock** -> nhấn biểu tượng **Bóng đèn (`Tutorials`)** trên thanh MenuBar.
2. Nhấn nút **`Test Local (.json)`** ở góc trên bên phải.
3. Chọn file `tutorials.json` trong thư mục vừa tạo.
4. App sẽ load toàn bộ danh sách bài, ảnh minh họa và cho phép bấm **`Open Card`** hoặc **`Load .ob`** để kiểm tra thực tế!

---

## 4. Hai cách Public bài hướng dẫn cho Học sinh & Cộng đồng

### Cách A: Giáo viên tự quản lý thư viện riêng cho lớp / trường của mình
*(Không cần xin quyền repo của chủ App)*

1. Tạo một tài khoản GitHub miễn phí (nếu chưa có) và tạo **1 Repository Public** (ví dụ: `thay-nam/giao-an-mke`).
2. Upload toàn bộ file `tutorials.json`, thư mục `images/`, thư mục `projects/` lên nhánh `main` (có thể dùng GitHub Web `Add file -> Upload files` không cần dùng dòng lệnh).
3. Gửi cho học sinh chuỗi ngắn: **`thay-nam/giao-an-mke`**.
4. Trên máy học sinh: Mở **Tutorials** -> bấm **`Repo URL`** -> dán **`thay-nam/giao-an-mke`** -> bấm **`Load Repo`**.
   - Từ lần sau app sẽ **tự nhớ link này** và **tự cache ảnh + file `.ob` offline** trên máy học sinh.

### Cách B: Đóng góp vào kho chung cho toàn thể cộng đồng (`Khuuxuanngoc/myBlockTutorial`)
*(Để bài hướng dẫn xuất hiện mặc định cho tất cả người dùng MKEBlock)*

1. Truy cập repo chính thức: `https://github.com/Khuuxuanngoc/myBlockTutorial`.
2. Nhấn **Fork** về tài khoản GitHub của bạn.
3. Thêm ảnh vào thư mục `images/<ten-bai>/...`, file `.ob` vào `projects/<ten-bai>.ob`, và thêm bài mới vào mảng `"tutorials": [ ... ]` trong `tutorials.json` (giữ nguyên các bài có sẵn).
4. Tạo **Pull Request (PR)** sang `Khuuxuanngoc/myBlockTutorial`.
5. Sau khi quản trị viên bấm **Merge**, tất cả người dùng MKEBlock chỉ cần bấm **Refresh** trong mục Tutorials (hoặc mở lại App) là sẽ nhận được bài học mới tự động.
