import originalEditorMsgs from 'openblock-l10n/locales/editor-msgs';
import viBlocks from 'openblock-l10n/editor/blocks/vi.json';
import viExtensions from 'openblock-l10n/editor/extensions/vi.json';
import viInterface from 'openblock-l10n/editor/interface/vi.json';
import viPaintEditor from 'openblock-l10n/editor/paint-editor/vi.json';

const rebrandDictionary = dict => Object.keys(dict || {}).reduce((acc, key) => {
    const val = dict[key];
    acc[key] = typeof val === 'string' ? val.replace(/Open[Bb]lock/g, 'MKEBlock') : val;
    return acc;
}, {});

const CUSTOM_VI_INTERFACE_MESSAGES = {
    'gui.gui.defaultProjectTitle': 'Dự án MKEBlock',
    'gui.alerts.uploadFirmware': 'Nạp Firmware',
    'gui.alerts.workspaceIsEmpty': 'Vùng làm việc đang trống',
    'gui.alerts.workspaceIsNotEmpty': 'Vùng làm việc đang có khối lệnh, vui lòng xóa sạch trước',
    'gui.alerts.uploadError': 'Nạp chương trình lỗi',
    'gui.alerts.uploadSuccess': 'Nạp chương trình thành công',
    'gui.alerts.selectADeviceFirst': 'Vui lòng chọn thiết bị trước',
    'gui.alerts.connectAPeripheralFirst': 'Vui lòng kết nối thiết bị trước',
    'gui.alerts.codeEditorIsLocked': 'Trình soạn mã đang khóa. Hãy bấm nút mở khóa nếu muốn tự chỉnh sửa code',
    'gui.alerts.codeEditorIsUnlocked': 'Trình soạn mã đang mở khóa. Hãy bấm nút khóa lại để sinh mã từ khối lệnh',
    'gui.connection.accessDeniedError.errorMessage':
        'Không truy cập được cổng Serial. Hãy kiểm tra xem cổng đang được phần mềm khác sử dụng không.',
    'gui.connection.unknownErrorCode31.errorMessage': 'Lỗi kết nối (mã 31). Hãy thử rút và cắm lại cáp thiết bị.',
    'gui.connection.scanning.listAll': 'Hiện tất cả thiết bị có thể kết nối',
    'gui.connection.unavailable.connectUsbEnableBluetooth': 'Kiểm tra lại dây cáp USB hoặc bật Bluetooth',
    'gui.customProcedures.addAnInputNumber': 'Thêm đầu vào',
    'gui.customProcedures.numberType': 'số',
    'gui.customProcedures.addAnInputText': 'Thêm đầu vào',
    'gui.customProcedures.TextType': 'văn bản',
    'gui.deviceTypeModal.deviceTypeTitle': 'Chọn chế độ lập trình',
    'gui.deviceTypeModal.arduino': 'Arduino',
    'gui.deviceTypeModal.python': 'Python',
    'gui.deviceTypeModal.microPython': 'MicroPython',
    'gui.deviceTypeModal.cancel': 'Hủy',
    'gui.hardwareConsole.send': 'Gửi',
    'gui.hardwareConsole.buadrate': 'Tốc độ Baud',
    'gui.hardwareConsole.endOfLine': 'Kết thúc dòng',
    'gui.hardwareConsole.hexform': 'Dạng Hex',
    'gui.hardwareConsole.autoScroll': 'Tự cuộn',
    'gui.hardwareConsole.noLineTerminators': 'Không ký tự cuối dòng',
    'gui.hardwareConsole.lineFeed': 'Xuống dòng (LF)',
    'gui.hardwareConsole.carriageReturn': 'Về đầu dòng (CR)',
    'gui.hardwareConsole.lfAndCr': 'LF & CR',
    'gui.hardwareHeader.upload': 'Nạp code',
    'gui.stageHeader.codeStageSizeLarge': 'Phóng to sân khấu',
    'gui.stageHeader.codeStageSizeSmall': 'Thu nhỏ sân khấu',
    'gui.stageHeader.hideStage': 'Ẩn sân khấu',
    'gui.extensionLibrary.manufactor': 'Hãng sản xuất',
    'gui.extensionLibrary.version': 'Phiên bản',
    'gui.extensionLibrary.author': 'Tác giả',
    'gui.extensionLibrary.programMode': 'Chế độ',
    'gui.extensionLibrary.programLanguage': 'Ngôn ngữ',
    'gui.extensionLibrary.deviceLearnMore': 'Tìm hiểu thêm',
    'gui.extensionLibrary.extensionHelp': 'Trợ giúp',
    'gui.extensionLibrary.extensionTutorial': 'Hướng dẫn',
    'gui.extensionLibrary.customTag': 'Tùy chỉnh',
    'gui.extensionLibrary.onlineExtensionManager': 'Quản lý Extension Online',
    'gui.extensionLibrary.importCustomExtension': 'Nhập Extension (.zip / .mext)',
    'gui.extensionLibrary.createCustomExtension': '+ Tạo Extension',
    'gui.extensionLibrary.Processing': 'Đang xử lý...',
    'gui.extensionLibrary.loaded': 'Đã tải',
    'gui.extensionLibrary.notLoaded': 'Chưa tải',
    'gui.menuBar.community': 'Cộng đồng',
    'gui.menuBar.wiki': 'Tài liệu',
    'gui.menuBar.checkUpdate': 'Kiểm tra cập nhật',
    'gui.menuBar.installDriver': 'Cài đặt driver',
    'gui.menuBar.clearCacheAndRestart': 'Xóa bộ nhớ đệm và khởi động lại',
    'gui.menuBar.noDeviceSelected': 'Chưa chọn thiết bị',
    'gui.menuBar.noConnection': 'Chưa kết nối',
    'gui.menuBar.uploadFirmware': 'Nạp Firmware',
    'gui.menu-bar.programMode': 'Chế độ Nạp',
    'gui.desktopMenuBar.about': 'Giới thiệu',
    'gui.desktopMenuBar.license': 'Giấy phép',
    'gui.menuBar.privacyPolicy': 'Chính sách bảo mật',
    'gui.sharedMessages.clearCacheWarning': 'Bạn chắc chắn muốn xóa bộ nhớ đệm và khởi động lại?',
    'gui.updateModal.close': 'Đóng',
    'gui.updateModal.downloading': 'Đang tải xuống',
    'gui.updateModal.abort': 'Hủy',
    'gui.updateModel.tileCheckingForUpdate': 'Đang kiểm tra cập nhật',
    'gui.updateModel.checkingTips': 'Tùy vào tốc độ mạng, quá trình này có thể mất vài giây, vui lòng đợi.',
    'gui.updateModel.tileUpdateExternalResource': 'Đã có phiên bản tài nguyên mới',
    'gui.updateModel.tileUpdateApplication': 'Đã có phiên bản MKEBlock mới',
    'gui.updateModal.updateLater': 'Cập nhật sau',
    'gui.updateModal.updateAndRestart': 'Cập nhật và khởi động lại',
    'gui.updateModel.tileAlreadyLatest': 'Chưa có phiên bản mới',
    'gui.updateModel.alreadyLatestTips': 'MKEBlock đang ở phiên bản mới nhất.',
    'gui.updateModel.tileError': 'Thao tác thất bại',
    'gui.updateModel.upgradingExternalResource': 'Đang nâng cấp tài nguyên',
    'gui.updateModal.deletingCompressedFile': 'Đang xóa file nén',
    'gui.updateModal.deletingCacheFile': 'Đang xóa file đệm',
    'gui.updateModal.extractingCompressedFile': 'Đang giải nén dữ liệu',
    'gui.updateModal.verifyingCompressedFile': 'Đang kiểm tra file nén',
    'gui.updateModal.verifyingCacheFile': 'Đang kiểm tra file đệm',
    'gui.updateModel.tileResourceUpdateFinish': 'Cập nhật tài nguyên hoàn tất',
    'gui.updateModal.resourceUpdateFinishTips': 'Cập nhật tài nguyên xong, ứng dụng sẽ tự khởi động lại sau 3 giây.',
    'gui.updateModel.downloadingApplication': 'Đang tải bản cài đặt',
    'gui.updateModel.tileApplicationDownloadFinish': 'Tải bản cập nhật hoàn tất',
    'gui.updateModal.applicationDownloadeFinishTips': 'Đã tải xong, ứng dụng sẽ tự thoát và chạy bộ cài sau 3 giây.',
    'gui.updateModal.updateWarning': 'Các thay đổi chưa lưu sẽ bị mất, tiếp tục cập nhật và khởi động lại?',
    'gui.uploadProgress.uploading': 'Đang biên dịch & nạp',
    'gui.uploadProgress.uploadSuccess': 'Nạp thành công',
    'gui.uploadProgress.uploadError': 'Nạp thất bại',
    'gui.uploadProgress.uploadTimeout': 'Hết thời gian chờ nạp',
    'gui.uploadProgress.uploadAborted': 'Đã hủy nạp',
    'gui.uploadProgress.abort': 'Hủy',
    'gui.uploadProgress.close': 'Đóng',
    'gui.uploadProgress.uploadErrorMessage': 'Lỗi khi nạp chương trình',
    'gui.uploadProgress.uploadTimeoutMessage': 'Quá thời gian chờ nạp chương trình',
    'gui.deviceLibrary.chooseADevice': 'Chọn thiết bị',
    'gui.deviceLibrary.deviceUrl': 'Nhập URL của thiết bị',
    'gui.deviceLibrary.customTag': 'Tùy chỉnh',
    'gui.device.unselectDevice.name': 'Bỏ chọn thiết bị',
    'gui.device.unselectDevice.description': 'Bỏ chọn bo mạch, quay về chế độ lập trình Sprite thuần.',
    'gui.device.connectingMessage': 'Đang kết nối',
    'gui.library.actuatorTag': 'Cơ cấu chấp hành',
    'gui.library.sensorTag': 'Cảm biến',
    'gui.library.displayTag': 'Hiển thị',
    'gui.library.communicationTag': 'Giao tiếp',
    'gui.library.otherTag': 'Khác',
    'gui.uploadSprite.deviceTab': 'Thiết bị',
    'gui.uploadSprite.spritesTab': 'Nhân vật (Sprites)'
};

const normalizedMessages = Object.keys(originalEditorMsgs).reduce((acc, localeKey) => {
    acc[localeKey] = rebrandDictionary(originalEditorMsgs[localeKey]);
    return acc;
}, {});

const enBase = normalizedMessages.en || {};
normalizedMessages.vi = Object.assign(
    {},
    enBase,
    rebrandDictionary(viBlocks),
    rebrandDictionary(viExtensions),
    rebrandDictionary(viInterface),
    rebrandDictionary(viPaintEditor),
    CUSTOM_VI_INTERFACE_MESSAGES
);

export default normalizedMessages;
