import appsscriptJson from '../../apps-script/appsscript.json?raw';
import configGs from '../../apps-script/Config.gs?raw';
import utilsGs from '../../apps-script/Utils.gs?raw';
import databaseGs from '../../apps-script/Database.gs?raw';
import auditServiceGs from '../../apps-script/AuditService.gs?raw';
import permissionsGs from '../../apps-script/Permissions.gs?raw';
import validationGs from '../../apps-script/Validation.gs?raw';
import authGs from '../../apps-script/Auth.gs?raw';
import userServiceGs from '../../apps-script/UserService.gs?raw';
import schoolAccountServiceGs from '../../apps-script/SchoolAccountService.gs?raw';
import unitServiceGs from '../../apps-script/UnitService.gs?raw';
import officialDirectoryGs from '../../apps-script/OfficialDirectory.gs?raw';
import activityServiceGs from '../../apps-script/ActivityService.gs?raw';
import studentSupportServiceGs from '../../apps-script/StudentSupportService.gs?raw';
import scoringEngineGs from '../../apps-script/ScoringEngine.gs?raw';
import workflowServiceGs from '../../apps-script/WorkflowService.gs?raw';
import reportServiceGs from '../../apps-script/ReportService.gs?raw';
import backupServiceGs from '../../apps-script/BackupService.gs?raw';
import codeGs from '../../apps-script/Code.gs?raw';
import testSuiteGs from '../../apps-script/TestSuite.gs?raw';
import indexHtml from '../../apps-script/Index.html?raw';
import stylesHtml from '../../apps-script/Styles.html?raw';
import scriptsHtml from '../../apps-script/Scripts.html?raw';
import readmeMd from '../../apps-script/README.md?raw';

export interface AppsScriptFileItem {
  filename: string;
  group: 'Backend (.gs)' | 'Giao diện (.html)' | 'Cấu hình & Tài liệu';
  description: string;
  content: string;
}

export const APPS_SCRIPT_FILES: AppsScriptFileItem[] = [
  {
    filename: 'README.md',
    group: 'Cấu hình & Tài liệu',
    description: 'Hướng dẫn tạo Spreadsheet, Script Properties, setupSystem(), triển khai Web App và danh sách chờ xác nhận.',
    content: readmeMd,
  },
  {
    filename: 'appsscript.json',
    group: 'Cấu hình & Tài liệu',
    description: 'Manifest Google Apps Script V8, múi giờ Việt Nam và phạm vi OAuth tối thiểu.',
    content: appsscriptJson,
  },
  {
    filename: 'Config.gs',
    group: 'Backend (.gs)',
    description: 'Schema 18 bảng, cấu hình tiêu chí 1.1–8.3, setupSystem() không phá hủy dữ liệu và checkSystemHealth().',
    content: configGs,
  },
  {
    filename: 'Utils.gs',
    group: 'Backend (.gs)',
    description: 'Tiện ích thuần dùng chung: chuẩn hóa chuỗi/khóa, làm tròn, chống Formula Injection, diff log và chuẩn phản hồi API.',
    content: utilsGs,
  },
  {
    filename: 'Database.gs',
    group: 'Backend (.gs)',
    description: 'Truy xuất Sheets dạng mảng (batch) có request cache, LockService, batch upsert, lưu trữ mềm và chống trùng.',
    content: databaseGs,
  },
  {
    filename: 'AuditService.gs',
    group: 'Backend (.gs)',
    description: 'Nhật ký chỉ ghi thêm (AUDIT_LOG), lưu biến động trước/sau, truy vấn và thống kê thao tác.',
    content: auditServiceGs,
  },
  {
    filename: 'Permissions.gs',
    group: 'Backend (.gs)',
    description: 'RBAC phía máy chủ: kiểm soát quyền đọc/ghi theo vai trò và phạm vi đơn vị, chặn leo thang đặc quyền.',
    content: permissionsGs,
  },
  {
    filename: 'Validation.gs',
    group: 'Backend (.gs)',
    description: 'Kiểm tra đầu vào 18 bảng, khóa ngoại, tỷ lệ logic, mã học sinh ẩn danh và cảnh báo thông tin nhạy cảm.',
    content: validationGs,
  },
  {
    filename: 'Auth.gs',
    group: 'Backend (.gs)',
    description: 'Xác thực tài khoản Google ở backend, cập nhật lastLoginAt tiết kiệm quota và session nonce.',
    content: authGs,
  },
  {
    filename: 'UserService.gs',
    group: 'Backend (.gs)',
    description: 'Quản trị tài khoản người dùng (thêm/sửa/khóa/mở/xóa) kèm quyền chủ sở hữu phu.tanan59@gmail.com.',
    content: userServiceGs,
  },
  {
    filename: 'SchoolAccountService.gs',
    group: 'Backend (.gs)',
    description: 'Cấp tự động tài khoản đăng nhập cho 239 Liên đội (<mã địa phương>-<tên liên đội>) và băm mật khẩu SHA-256 kèm salt.',
    content: schoolAccountServiceGs,
  },
  {
    filename: 'UnitService.gs',
    group: 'Backend (.gs)',
    description: 'Quản lý cây đơn vị, Liên đội, thống kê 103/239, tự khai phát sinh và sáp nhập đơn vị (mergeDonVi_) bảo toàn lịch sử.',
    content: unitServiceGs,
  },
  {
    filename: 'OfficialDirectory.gs',
    group: 'Backend (.gs)',
    description: 'Danh mục chính thức 103 xã/phường (31 phường, 72 xã) & 239 Liên đội từ THONG KE LIEN DOI.pdf kèm hàm seedOfficialDirectory().',
    content: officialDirectoryGs,
  },
  {
    filename: 'ActivityService.gs',
    group: 'Backend (.gs)',
    description: 'Lưu nghiệp vụ có kiểm tra hợp lệ, nhập lô sân chơi TW (tối đa 500 dòng) và tổng hợp lọc trùng tiêu chí 2.2.',
    content: activityServiceGs,
  },
  {
    filename: 'StudentSupportService.gs',
    group: 'Backend (.gs)',
    description: 'Phản hồi khắc phục sau kiểm tra và thống kê tổng hợp hỗ trợ, quyền & bảo vệ trẻ em (không lộ PII).',
    content: studentSupportServiceGs,
  },
  {
    filename: 'ScoringEngine.gs',
    group: 'Backend (.gs)',
    description: 'Bộ máy tính điểm 08 chỉ số độc lập, quy tắc lọc trùng 2.2, N/A, thang 100 làm tròn 1 số lẻ và so sánh xã/phường.',
    content: scoringEngineGs,
  },
  {
    filename: 'WorkflowService.gs',
    group: 'Backend (.gs)',
    description: 'Quy trình 06 trạng thái, chuyển trạng thái hàng loạt và mở khóa bắt buộc lý do.',
    content: workflowServiceGs,
  },
  {
    filename: 'ReportService.gs',
    group: 'Backend (.gs)',
    description: 'Tổng hợp báo cáo sơ kết/tổng kết thực tế theo 3 cấp (Phần I–VII), AI dự thảo tùy chọn phía server và xuất Google Docs/Word DOCX/PDF/Excel XLSX lên Drive.',
    content: reportServiceGs,
  },
  {
    filename: 'BackupService.gs',
    group: 'Backend (.gs)',
    description: 'Sao lưu toàn bộ Spreadsheet sang Google Drive và phục hồi có xác nhận kèm bản dự phòng tự động.',
    content: backupServiceGs,
  },
  {
    filename: 'Code.gs',
    group: 'Backend (.gs)',
    description: 'Điểm vào Web App (doGet) và 30+ RPC API kiểm tra quyền backend, bao gồm apiBuildReportPreview xem trước báo cáo sơ kết/tổng kết.',
    content: codeGs,
  },
  {
    filename: 'TestSuite.gs',
    group: 'Backend (.gs)',
    description: 'Bộ 28 bài kiểm thử tự động bao phủ toàn bộ 1.1–8.3, Mục II.5, Utils, Validation, Permissions, ScoringEngine và Workflow.',
    content: testSuiteGs,
  },
  {
    filename: 'Index.html',
    group: 'Giao diện (.html)',
    description: 'Khung HTML Service hoàn chỉnh với Sidebar 16 mục, Header responsive, Modal form/xác nhận và Toast.',
    content: indexHtml,
  },
  {
    filename: 'Styles.html',
    group: 'Giao diện (.html)',
    description: 'CSS responsive chuẩn Navy/Blue/White, font Plus Jakarta Sans & IBM Plex Mono, hỗ trợ desktop và mobile.',
    content: stylesHtml,
  },
  {
    filename: 'Scripts.html',
    group: 'Giao diện (.html)',
    description: 'Frontend ES6 kết nối trực tiếp google.script.run, tích hợp xem trước báo cáo có biểu đồ, mục III–VII và xuất Google Docs/DOCX/PDF/XLSX.',
    content: scriptsHtml,
  },
];
