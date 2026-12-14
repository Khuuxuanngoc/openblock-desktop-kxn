# Hướng dẫn phát triển & sử dụng Board Manager và Extension Manager (MKEBlock)

Tài liệu này dành cho:
1. **Đội ngũ phát triển nội bộ (Admin / Maintainer):** Quản lý cấu hình Board ngầm trên GitHub (`khuuxuanngoc/myBlockBoard`), phát hành App tại `makereduvn/mkeblock-releases`, kiểm soát hiển thị board, ghi đè thông số board, và bảo trì mã nguồn trong app.
2. **Giáo viên / Học sinh / Người dùng mở rộng:** Tự thiết kế bộ khối lệnh (Extension) riêng kèm code Arduino C++ và cài đặt/chia sẻ qua kho công khai **`makereduvn/mkeblock-extensions`**.

---

## 1. Kiến trúc tổng quan

Hệ thống cấu hình online của MKEBlock được phân tách rõ giữa kho công khai cho người dùng (`makereduvn`) và kho vận hành ngầm (`khuuxuanngoc`):

| Thành phần | Repo / Nguồn cấu hình (nhánh `main`) | Module xử lý chính (Main Process) | Giao diện (Renderer) |
| :--- | :--- | :--- | :--- |
| **Board Manager (chạy ngầm)** | `khuuxuanngoc/myBlockBoard` (`boards.json`) | `src/main/onlineBoardManager.js` + `src/main/customBoardsStore.js` | `BoardManagerModal.jsx` (mở bằng phím tắt ẩn `Ctrl + Shift + Alt + B` ở màn hình *Choose an Device*), `CustomDeviceLibrary.jsx`, `CustomBoardModal.jsx` |
| **Extension Manager (công khai)** | `makereduvn/mkeblock-extensions` (`registry.json`) | `src/main/onlineExtensionManager.js` + `src/main/customExtensionsStore.js` | `OnlineExtensionManagerModal.jsx`, `CustomExtensionLibrary.jsx`, `CustomExtensionModal.jsx` |
| **Update App (công khai)** | `makereduvn/mkeblock-releases` (GitHub Releases) | `src/main/OpenblockDesktopUpdater.js` | Hộp thoại Update tích hợp |
| **GitHub Client dùng chung** | — | `src/main/githubRegistryClient.js` | — |
| **Biên dịch thư viện C++** | — | `src/main/OpenblockDesktopLink.js` | — |

### Vị trí lưu trữ trên máy người dùng (`<userData>`)
- **Board đã cài / tự tạo:** `<userData>/custom-boards/<deviceId>.json`
- **Extension đã cài / tự tạo:** `<userData>/custom-extensions/<extensionId>/`
  - Bên trong có `index.js`, `blocks.js`, `generator.js`, `toolbox.js`, `translations.js`, `builder.json` (nếu tạo bằng Builder), `assets/`, `lib/` (mã nguồn C/C++ gốc) và `.arduino-libs/` (tự đồng bộ sang chuẩn thư viện Arduino v1.5).
- **Cache chính sách & danh sách kho:** Lưu trong `ElectronStore` (`onlineBoards`, `onlineExtensions`) để khi máy người dùng **mất mạng (offline)** vẫn áp dụng đúng thiết lập ẩn/hiện board và thông số ghi đè đã đồng bộ trước đó.

> **Chống cache GitHub Raw:** `raw.githubusercontent.com` thường cache khoảng 5 phút sau khi push. Module `src/main/githubRegistryClient.js` tự động ưu tiên gọi GitHub Contents API (`Accept: application/vnd.github.raw`) để lấy bản mới ngay sau khi push, và tự fallback về `raw.githubusercontent.com` (kèm query chống cache) khi vượt giới hạn API.

---

## 2. Hướng dẫn Board Manager (`boards.json`)

File `boards.json` đặt ở thư mục gốc repo `khuuxuanngoc/myBlockBoard` gồm **3 khối chính**: `settings`, `overrides` và `boards`. (Nút **Board Manager** được ẩn khỏi giao diện người dùng cuối; nhà phát triển mở nhanh tại màn hình **Choose an Device** bằng tổ hợp phím `Ctrl + Shift + Alt + B`).

### 2.1. Cấu trúc chuẩn của `boards.json`

```json
{
  "name": "MKEBlock Boards Registry",
  "settings": {
    "hideDefaultBoards": true,
    "visibleDefaultBoards": [],
    "allowUserCustomBoards": true,
    "allowedUserBaseBoards": [
      "arduinoUno",
      "arduinoUnoR4Minima",
      "arduinoUnoR4Wifi",
      "arduinoEsp8266NodeMCU",
      "arduinoEsp32S3",
      "arduinoRaspberryPiPico",
      "arduinoRaspberryPiPicoW",
      "microbit",
      "microbitV2"
    ]
  },
  "overrides": {
    "makerEduUnoPlus_arduinoUno": {
      "name": "MakerEdu Uno Plus",
      "description": "MakerEdu Uno Plus (ATmega328P) - MKEBlock",
      "defaultBaudRate": "9600",
      "deviceExtensions": ["mkl_vn"]
    },
    "makerEduEsp32S3Plus_arduinoEsp32S3": {
      "name": "MakerEdu ESP32-S3 Plus",
      "esp32S3Options": {
        "flashSize": "16M",
        "psram": "opi"
      }
    }
  },
  "boards": [
    {
      "id": "mkeEsp8266",
      "name": "MKE ESP8266 WiFi",
      "baseBoard": "arduinoEsp8266NodeMCU",
      "version": "1.0.0",
      "manufactor": "MakerEdu",
      "description": "Board MKE ESP8266 WiFi",
      "defaultBaudRate": "76800",
      "programMode": ["upload"],
      "iconURL": "boards/icons/mke_esp8266.png",
      "downloadUrl": "boards/mke_esp8266.json",
      "defaultInstalled": false,
      "versions": [
        {
          "version": "1.0.0",
          "downloadUrl": "boards/mke_esp8266.json",
          "notes": "Phien ban dau tien"
        }
      ]
    }
  ]
}
```

### 2.2. Giải thích các trường trong `settings`

| Trường | Kiểu | Ý nghĩa |
| :--- | :--- | :--- |
| `hideDefaultBoards` | `boolean` | `true`: Ẩn toàn bộ board mặc định của OpenBlock, chỉ giữ lại nút **Unselect device**, các board MKE/custom, và các board liệt kê trong `visibleDefaultBoards`. |
| `visibleDefaultBoards` | `string[]` | Danh sách `deviceId` mặc định vẫn cho phép hiện dù `hideDefaultBoards: true` (ví dụ `["arduinoUno"]`). |
| `allowUserCustomBoards` | `boolean` | `true`: Cho phép người dùng thấy nút `Import Config` và `+ Add custom board`. `false`: Khóa 2 nút này (chỉ chọn/cài board có sẵn từ `Board Manager`). |
| `allowedUserBaseBoards` | `string[]` \| `null` | Nếu là mảng khác rỗng, dropdown **Base Board** trong `+ Add custom board` chỉ hiển thị đúng các dòng mạch này. Đặt `null` hoặc bỏ qua để mở tất cả. |

### 2.3. Giải thích `overrides` (chỉnh sửa thông số board từ xa)

`overrides` là object map theo `deviceId` (ví dụ `"makerEduUnoPlus_arduinoUno"`, `"makerEduEsp32S3Plus_arduinoEsp32S3"`, hoặc bất kỳ board nào đã cài). Các trường có thể ghi đè gồm:
- `name`, `description`, `manufactor`, `iconURL`, `connectionIconURL`, `connectionSmallIconURL`
- `defaultBaudRate`, `programMode`, `pnpidList`, `fqbn`, `firmware`, `postUploadDelay`, `serialConfig`
- `esp32S3Options` (nếu không khai báo `fqbn` riêng, app tự dựng lại chuỗi FQBN từ `esp32S3Options`)
- `deviceExtensions`: Mảng `extensionId` **tự động nạp sẵn** ngay khi người dùng chọn board đó (ví dụ `["mkl_vn"]`)
- `hide`: Đặt `true` nếu muốn tạm ẩn một board cụ thể mà không cần xóa cấu hình

> **Lưu ý về ảnh & chế độ Offline:** Cả `iconURL` (ảnh thẻ chọn thiết bị), `connectionIconURL` (ảnh minh họa lớn ở hộp thoại kết nối USB), và `connectionSmallIconURL` (ảnh nhỏ ở góc hộp thoại kết nối) đều hỗ trợ đường dẫn tương đối trong repo hoặc URL trực tiếp. Khi đồng bộ online, app tự tải các ảnh này về dạng base64 nhúng sẵn và lưu cache danh sách `boards.json` / `registry.json` trong máy để chạy đầy đủ khi mất Wi-Fi (Offline).

### 2.4. Danh sách `baseBoard` hợp lệ trong `src/common/customBoards.js`

Mỗi custom board có `deviceId` chuẩn dạng `<id>_<baseBoard>` (ví dụ `mkeEsp8266_arduinoEsp8266NodeMCU`). Phần sau dấu `_` dùng để ánh xạ đúng compiler/upload/blocks của dòng mạch nền:

| `baseBoard` | Tên hiển thị | Ghi chú tương thích & nạp code |
| :--- | :--- | :--- |
| `arduinoUno` | Arduino Uno (ATmega328P) | Hỗ trợ `upload` + `realtime`, tương thích extension ghi `arduinoUno` |
| `arduinoNano` | Arduino Nano (ATmega328) | `fqbn: arduino:avr:nano:cpu=atmega328old`, hỗ trợ `upload` + `realtime` |
| `arduinoMega2560` | Arduino Mega 2560 | `fqbn: arduino:avr:mega:cpu=atmega2560`, hỗ trợ `upload` + `realtime` |
| `arduinoUnoR4Minima` | Arduino Uno R4 Minima | `fqbn: arduino:renesas_uno:minima`, `upload` |
| `arduinoUnoR4Wifi` | Arduino Uno R4 WiFi | `fqbn: arduino:renesas_uno:unor4wifi`, `upload` |
| `arduinoEsp8266NodeMCU` | ESP8266 (NodeMCU / Generic) | Tự gắn `deviceExtensionsCompatible: "arduinoEsp8266"`, `upload` |
| `arduinoEsp32` | ESP32 (Espressif) | FQBN riêng cho `win32`/`darwin`/`linux`, `upload` |
| `arduinoEsp32S3` | ESP32-S3 (Espressif) | Hỗ trợ cấu hình chi tiết `esp32S3Options` (Flash, PSRAM, USBMode...) |
| `arduinoRaspberryPiPico` | Raspberry Pi Pico (RP2040) | `postUploadDelay: 3000`, `serialConfig` chuẩn Pico |
| `arduinoRaspberryPiPicoW` | Raspberry Pi Pico W | `rpipicow`, `postUploadDelay: 3000` |
| `arduinoRaspberryPiPico2` | Raspberry Pi Pico 2 | `rpipico2` (ARM), `postUploadDelay: 3000` |
| `arduinoRaspberryPiPico2W` | Raspberry Pi Pico 2 W | `rpipico2w` (ARM), `postUploadDelay: 3000` |
| `microbit` | BBC micro:bit | Flash qua công cụ micro:bit (không cần `fqbn`), tag `microPython` |
| `microbitV2` | BBC micro:bit V2 | Flash qua công cụ micro:bit, tag `microPython` |

### 2.5. Các cách đóng gói mục trong `boards[]`
1. **Khai báo trực tiếp (Inline):** Viết luôn `id`, `name`, `baseBoard`, `fqbn`, `pnpidList`, `version`... ngay trong `boards[]` của `boards.json` (không cần file con).
2. **Tách file `.json` rời:** Đặt file ở `boards/<ten>.json` và trỏ `"downloadUrl": "boards/<ten>.json"`.
3. **Đóng gói `.zip`:** Nén file `.json` cùng file ảnh icon (đường dẫn tương đối) thành `.zip` và trỏ `"downloadUrl": "boards/<ten>.zip"`.
4. **Đa phiên bản & Rollback:** Thêm mảng `versions: [{ "version": "1.0.2", "downloadUrl": "...", "notes": "..." }, ...]` — hệ thống tự sắp xếp bản mới nhất lên đầu và cho phép người dùng hạ cấp nếu cần.
5. **Tự động cài sẵn (`defaultInstalled: true`):** Board sẽ tự được cài một lần khi đồng bộ `boards.json` (nếu người dùng tự bấm Uninstall sau đó thì app tôn trọng lựa chọn đó và không ép cài lại trừ khi người dùng bấm Install lại).

---

## 3. Hướng dẫn Extension Manager (`registry.json`) & Tự tạo Extension

### 3.1. Dành cho nội bộ: Quản lý kho `registry.json` trên `makereduvn/mkeblock-extensions`

File `registry.json` đặt ở gốc nhánh `main`:

```json
{
  "name": "MakerEDU Extensions",
  "extensions": [
    {
      "extensionId": "mkl_vn",
      "name": "MakerEdu Hardware",
      "version": "1.0.3",
      "author": "MakerEduVN",
      "description": "Hardware Extension by MakerEdu.vn",
      "iconURL": "icons/mkl_vn_010002.jpg",
      "downloadUrl": "extensions/mkl_vn_010003.zip",
      "tags": ["sensor", "actuator"],
      "supportDevice": ["arduinoUno", "makerEduUnoPlus"],
      "versions": [
        {
          "version": "1.0.3",
          "downloadUrl": "extensions/mkl_vn_010003.zip",
          "notes": "Ban 1.0.3 moi nhat"
        },
        {
          "version": "1.0.2",
          "downloadUrl": "extensions/mkl_vn_010002.mext",
          "notes": "Ban 1.0.2 on dinh cho project cu"
        }
      ]
    }
  ]
}
```

**Lưu ý quan trọng khi phát hành phiên bản mới:**
- Tên file trong `extensions/` và `icons/` có thể đặt tự do (kể cả gộp chung 1 thư mục hoặc bỏ trống `iconURL` nếu không cần ảnh xem trước trước khi tải), miễn khớp đúng đường dẫn tương đối trong `registry.json`.
- **Luôn tăng `version` đồng bộ cả bên trong gói `.zip`/`.mext` (`index.js`) lẫn trong `registry.json`**, vì app đọc `installedVersion` từ file `index.js` đã giải nén trên máy để hiện nút **Update** hoặc **Rollback**.
- Nếu không xóa/đổi `Block ID` cũ giữa các phiên bản thì các file project `.ob` cũ sẽ mở lại trơn tru trên bản mới. Nếu có thay đổi làm hỏng project cũ, giữ lại bản cũ trong mảng `versions[]` để giáo viên/học sinh có thể **Rollback**.

---

### 3.2. Dành cho Giáo viên / Học sinh / Người dùng: Tự tạo thư viện block riêng

Người dùng không cần biết sâu về cấu trúc OpenBlock vẫn có thể tạo extension riêng ngay trong app qua **Choose an Extension → `+ Create Extension`**:

1. **Thiết lập thông tin chung (`Edit Info`):**
   - Nhập **Extension Name**, **Extension ID** (viết liền không dấu, ví dụ `mySensor`), **Version** (`1.0.0`), chọn các **Supported Devices** tương thích, và chọn **Extension Icon** (SVG/PNG/JPG).
2. **Tạo danh mục & khối lệnh (`Basic configuration`):**
   - Cột trái (**Block category**): Thêm nhóm block và chọn màu sắc.
   - Cột giữa (**Blocks list**): Thêm từng block (`Command/Statement`, `Number`, `String`, `Boolean`, hoặc `Label` phân nhóm).
   - Cột phải (**Blocks settings**):
     - Nhập **Content**, gõ `@` hoặc bấm nút `+ Number`, `+ String`, `+ Dropdown`, `+ Boolean` để chèn tham số dạng `{pin}`, `{state}`.
     - Với `Dropdown`, có thể cấu hình từng dòng hoặc dùng nhập nhanh nhiều dòng (**Batch**).
     - Mục **Upload transcode (Arduino C++)**:
       - Khai báo thư viện ở **include** (ví dụ `<Servo.h>` hoặc `"MyLib/Sensor.h"`).
       - Nhấp vào từng ô tối màu **`declare`**, **`setup`**, **`code`**, **`loop`** để mở cửa sổ **Code edit (giao diện VSCode)**; dùng thanh **`+ {param}`** để chèn biến đúng vị trí con trỏ, nhấn **`OK (Ctrl + S)`** để lưu.
3. **Đính kèm thư viện C/C++ (`Add source file`, nếu có):**
   - Bấm `+ Add .h/.cpp`, `Import Folder`, hoặc `New File` để thêm mã nguồn vào thư mục `lib/` đi kèm extension (có nút **Open in VSCode** để sửa trực tiếp).
4. **Dịch đa ngôn ngữ (`Translation settings`, tùy chọn):**
   - Nhập tên/nhãn khối lệnh cho tiếng Việt (`vi`) hoặc tiếng Trung (`zh-cn`) nếu muốn.
5. **Lưu, thử nghiệm và chia sẻ:**
   - Bấm **`Save & Apply`** để nạp ngay vào app và kiểm tra sinh code + Upload xuống mạch thật.
   - Bấm **`Download (.zip)`** để xuất ra 1 file `.zip` hoàn chỉnh (chứa sẵn JS + icon + `lib/`).
   - **Cách chia sẻ cho người khác cài online (kiểu MakeCode):**
     - Đưa file `.zip` (hoặc toàn bộ thư mục giải nén chứa `index.js`) lên một repo GitHub công khai (ví dụ `https://github.com/<user>/<repo>`), hoặc up file `.zip`/`.mext` lên GitHub Releases.
     - Người khác mở **Online Manager**, dán thẳng link repo GitHub (hoặc link `.zip`/`.mext`, hoặc link `registry.json`) vào ô **Install / Load URL** để cài ngay vào máy.

---

## 4. Quy tắc dùng chung thư viện C/C++ giữa nhiều Extension

Khi người dùng bật **nhiều extension cùng lúc** trong một project, OpenBlock biên dịch như sau:

1. `openblock-vm` (`getCurrentDeviceExtensionLibrary()` trong `runtime.js`) gom **tất cả** đường dẫn thư viện (`.arduino-libs/`) của mọi extension đang bật thành một danh sách `config.library`.
2. `openblock-link` (`src/upload/arduino.js`) truyền danh sách đó vào nhiều cờ `--libraries` của `arduino-cli compile`, cùng với thư viện lõi Arduino IDE/OpenBlock (`tools/Arduino/libraries/`).
3. `src/main/OpenblockDesktopLink.js` (`prepareSketchCodeAndLibs`) kiểm tra các dòng `#include "SubDir/Header.h"` đang thực sự xuất hiện trong sketch `code.ino`, chỉ copy **đúng các thư mục con `SubDir` được gọi** vào `<sketch>/src/<SubDir>/` và đổi thành `#include "src/<SubDir>/..."`.

Từ cơ chế này, **có khả năng dùng chung thư viện tương tự Arduino IDE**, nhưng cần tuân thủ **4 quy tắc sau** để tránh lỗi xung đột biên dịch:

### Quy tắc 1: Thư viện chuẩn hệ thống (`Wire`, `SPI`, `Servo`, `EEPROM`, `DHT`...)
- **Không copy bản cũ của thư viện chuẩn SDK (`Wire.h`, `SPI.h`, `WiFi.h`...) vào `lib/` của extension**, vì mỗi dòng chip (Uno, ESP32, ESP8266, Uno R4, Pico) có bộ `Wire`/`SPI` riêng đi kèm toolchain. Hãy dùng thẳng `#include <Wire.h>` / `#include <SPI.h>`.
- Nếu một extension bắt buộc dùng bản thư viện riêng có tên file dễ trùng thư viện hệ thống (ví dụ `DHT.h` trong `MKL-S14`), **phải đặt trong thư mục con riêng** (ví dụ `"MKL-S14/DHT.h"`). Nhờ `prepareSketchCodeAndLibs`, thư mục `MKL-S14` chỉ được đưa vào sketch khi project thực sự kéo block có `#include "MKL-S14/..."`.

### Quy tắc 2: Khi nhiều extension tự viết muốn dùng chung một thư viện C++
- **Tránh tạo 2 extension cùng định nghĩa trùng tên class / hàm toàn cục** (ví dụ cả Ext A và Ext B đều chứa file `.cpp` định nghĩa `class MySensor`) với tên thư mục con khác nhau (`ExtA/MySensor.h` và `ExtB/MySensor.h`) — nếu bật cả 2 cùng lúc trong `code.ino`, trình biên dịch C++ sẽ báo lỗi `redefinition` hoặc `multiple definition` lúc link.
- **Cách tổ chức an toàn:**
  - **Cách A (Thống nhất 1 thư viện dùng chung):** Các extension cùng `#include` một đường dẫn subfolder chuẩn duy nhất (ví dụ `"MKE_Common/MKE_Bus.h"`), đóng gói **cùng 1 phiên bản code** trong `lib/MKE_Common/` và nhớ có include guard `#ifndef ... #define ... #endif`. Khi cả 2 extension cùng bật, `prepareSketchCodeAndLibs` chỉ copy `MKE_Common` vào `sketch/src/MKE_Common/` đúng **1 lần**, tránh biên dịch trùng `.cpp`.
  - **Cách B (Đóng gói độc lập hoàn toàn):** Nếu mỗi extension phải độc lập 100% và dễ khác phiên bản nhau, đặt thư viện vào subfolder riêng (`ExtA_Lib/`, `ExtB_Lib/`) **và** đặt tên class/hàm kèm tiền tố riêng (ví dụ `ExtA_Motor`, `ExtB_Motor` hoặc dùng C++ `namespace`).

### Quy tắc 3: Không `#include` chéo theo đường dẫn tương đối (`../`)
- Mỗi extension cài ở một thư mục riêng (`<userData>/custom-extensions/<extensionId>/`), nên **tuyệt đối không viết** `#include "../other_ext/lib/..."`. Chỉ gọi qua `#include <Header.h>` (nằm trong `--libraries` của các extension đang bật / hệ thống) hoặc `#include "SubDir/Header.h"`.

### Quy tắc 4: Về việc Extension A tự gọi/bắt buộc Extension B (Dependency)
- OpenBlock VM hiện **chưa hỗ trợ tự động tải Extension B khi người dùng chỉ chọn Extension A** (không có trường `dependencies` ở cấp extension).
- Hiện tại chỉ hỗ trợ gắn sẵn danh sách extension ở **cấp Board** thông qua `deviceExtensions: ["ext_core", "mkl_vn"]` trong `boards.json` (khi chọn board thì app tự nạp các extension đó). Vì vậy, mỗi extension nên tự đóng gói đủ file `.h`/`.cpp` tối thiểu cần thiết cho khối lệnh của mình theo **Quy tắc 2**.

---

## 5. Tài liệu tham chiếu cho lập trình viên (Bảo trì & Build)

### Các kênh IPC chính trong `src/main/index.js`
- **Board Manager:** `online-boards:get-config`, `online-boards:sync-policy`, `online-boards:fetch-registry`, `online-boards:install-entry`, `online-boards:install-url`, `online-boards:remove-registry`
- **Custom Boards:** `custom-boards:list` (trả kèm `policy`), `custom-boards:save`, `custom-boards:delete`, `custom-boards:import-file`, `custom-boards:export-file`, `custom-boards:pick-icon`, `custom-boards:open-folder`
- **Extension Manager:** `online-extensions:get-config`, `online-extensions:fetch-registry`, `online-extensions:install-entry`, `online-extensions:install-url`, `online-extensions:remove-registry`
- **Custom Extensions:** `custom-extensions:list`, `custom-extensions:get-scripts`, `custom-extensions:get-sources`, `custom-extensions:save`, `custom-extensions:delete`, `custom-extensions:import-file`, `custom-extensions:import-folder`, `custom-extensions:export-zip`, `custom-extensions:pick-icon`, `custom-extensions:pick-library-dir`, `custom-extensions:pick-source-files`, `custom-extensions:open-folder`

### Lệnh kiểm tra & phát triển trên Node mới (Node 24 / Windows)
- Kiểm tra ESLint:
  ```powershell
  npm run test:lint
  ```
- Biên dịch bundle kiểm tra lỗi webpack:
  ```powershell
  node --openssl-legacy-provider ./node_modules/electron-webpack/out/cli.js --bail --display-error-details --env.minify=false --no-progress
  ```
- Chạy dev app trực tiếp:
  ```powershell
  node --openssl-legacy-provider ./node_modules/electron-webpack/out/cli.js dev --bail --display-error-details --env.minify=false --no-progress
  ```
- Đóng gói bộ cài giữ nguyên `tools/` / `external-resources/` / `firmwares/` / `drivers/` cục bộ:
  ```powershell
  $env:NODE_OPTIONS='--openssl-legacy-provider'; npm run dist:local
  ```
