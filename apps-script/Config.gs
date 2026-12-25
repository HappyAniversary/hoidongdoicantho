/**
 * Config.gs
 * Cấu hình trung tâm, schema 18 bảng Google Sheets, 08 chỉ số (1.1–8.3),
 * hàm setupSystem() khởi tạo KHÔNG phá hủy dữ liệu cũ, và checkSystemHealth().
 */

const SYSTEM_CONSTANTS = {
  APP_NAME: 'HỆ THỐNG QUẢN LÝ CÔNG TÁC ĐỘI THÀNH PHỐ CẦN THƠ',
  DEFAULT_SCHOOL_YEAR: '2026-2027',
  FORMULA_VERSION: '2026.2-AUDIT-II5',
  MAX_LOCK_WAIT_MS: 15000,
  PROPS_KEYS: {
    SPREADSHEET_ID: 'SPREADSHEET_ID',
    BACKUP_FOLDER_ID: 'BACKUP_FOLDER_ID',
    EXPORT_FOLDER_ID: 'EXPORT_FOLDER_ID',
    GEMINI_API_KEY: 'GEMINI_API_KEY'
  },
  ROLES: ['SUPER_ADMIN', 'CITY_ADMIN', 'DISTRICT_ADMIN', 'SCHOOL_ADMIN', 'AUDITOR'],
  WORKFLOW_STATUSES: ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'NEED_REVISION', 'APPROVED', 'LOCKED'],
  RECORD_STATUSES: ['ACTIVE', 'INACTIVE', 'MERGED', 'ARCHIVED']
};

/**
 * Định nghĩa đầy đủ 18 bảng Google Sheets trung tâm.
 * Mỗi bảng có khóa chính bất biến (không dùng tên đơn vị làm khóa chính).
 */
const SHEET_SCHEMAS = {
  CONFIG: [
    'configId', 'group', 'key', 'value', 'description', 'isOfficial', 'updatedBy', 'updatedAt'
  ],
  USERS: [
    'userId', 'email', 'fullName', 'position', 'phone', 'roles', 'donViIds', 'lienDoiIds',
    'active', 'lastLoginAt', 'createdAt', 'updatedAt',
    'username', 'passwordSalt', 'passwordHash', 'mustChangePassword'
  ],
  DON_VI: [
    'donViId', 'maDonVi', 'tenDonVi', 'loaiDonVi', 'parentId', 'diaChi', 'nguoiPhuTrach',
    'emailLienHe', 'soLienDoiKeHoach', 'sapNhapTuId', 'ngayHieuLuc', 'recordStatus', 'ghiChu'
  ],
  LIEN_DOI: [
    'lienDoiId', 'maLienDoi', 'donViId', 'tenLienDoi', 'tenTruong', 'capHoc', 'hieuTruong',
    'giaoVienTPT', 'emailTPT', 'tongSoHocSinh', 'tongSoThieuNhi', 'tongSoDoiVien',
    'tongSoSaoNhiDong', 'soChiDoi', 'soLopNhiDong', 'coChiBoDang', 'datChuanLienDoi',
    'sapNhapTuLienDoiId', 'recordStatus', 'createdAt', 'updatedAt'
  ],
  TO_CHUC_DOI: [
    'toChucId', 'lienDoiId', 'donViId', 'schoolYear', 'kyBaoCao', 'soChiDoi', 'soChiDoiManh',
    'soLopNhiDong', 'soDoiVien', 'soNhiDong', 'soDoiVienMoiKetNap', 'coGVTPTChuyenTrach',
    'gvtptDatChuanTrinhDo', 'coPhongDoi', 'coCoDoiTrongDoiDayDu', 'ghiChu',
    'status', 'recordStatus', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt',
    'submittedAt', 'reviewedBy', 'reviewNote', 'approvedBy', 'approvedAt',
    'lockedBy', 'lockedAt', 'unlockReason', 'version'
  ],
  HOAT_DONG: [
    'hoatDongId', 'lienDoiId', 'donViId', 'schoolYear', 'kyBaoCao', 'tenHoatDong',
    'nhomHoatDong', 'capToChuc', 'ngayBatDau', 'ngayKetThuc', 'soLuotThamGia',
    'coMinhChung', 'linkMinhChung', 'moTa',
    'status', 'recordStatus', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt',
    'submittedAt', 'reviewedBy', 'reviewNote', 'approvedBy', 'approvedAt',
    'lockedBy', 'lockedAt', 'unlockReason', 'version'
  ],
  THAM_GIA: [
    'thamGiaId', 'lienDoiId', 'donViId', 'hoatDongId', 'schoolYear', 'kyBaoCao',
    'soThieuNhiThamGiaDinhKy', 'tongSoThieuNhiLienDoi', 'soLuotSinhHoatSao',
    'soLuotSinhHoatChiDoi', 'soThieuNhiThamGiaKyNangSong', 'ghiChu',
    'status', 'recordStatus', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt',
    'submittedAt', 'reviewedBy', 'reviewNote', 'approvedBy', 'approvedAt',
    'lockedBy', 'lockedAt', 'unlockReason', 'version'
  ],
  SAN_CHOI_TW: [
    'sanChoiId', 'maSanChoi', 'tenSanChoi', 'donViToChuc', 'schoolYear', 'nhomTieuChi',
    'moTa', 'tuNgay', 'denNgay', 'tinhTrungGiuaCacSanChoi', 'recordStatus'
  ],
  THAM_GIA_SAN_CHOI: [
    'thamGiaSCId', 'sanChoiId', 'lienDoiId', 'donViId', 'schoolYear', 'maHocSinhAnDanh',
    'vongThi', 'baiDuThiId', 'soBuoiThamGia', 'ngayThamGia', 'datGiaiCap',
    'laHocSinhChuyenTruong', 'tuLienDoiId',
    'status', 'recordStatus', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt',
    'submittedAt', 'reviewedBy', 'reviewNote', 'approvedBy', 'approvedAt',
    'lockedBy', 'lockedAt', 'unlockReason', 'version'
  ],
  REN_LUYEN: [
    'renLuyenId', 'lienDoiId', 'donViId', 'schoolYear', 'kyBaoCao',
    'tongDoiVienDangKyRLDV', 'soDoiVienHoanThanhRLDV', 'tongNhiDongDangKyDuBi',
    'soNhiDongHoanThanhDuBi', 'soChuyenHieuDuocCap', 'soChauNgoanBacHoCapLD',
    'soChauNgoanBacHoCapTP', 'soDoiVienTieuBieu', 'ghiChu',
    'status', 'recordStatus', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt',
    'submittedAt', 'reviewedBy', 'reviewNote', 'approvedBy', 'approvedAt',
    'lockedBy', 'lockedAt', 'unlockReason', 'version'
  ],
  HO_TRO: [
    'hoTroId', 'lienDoiId', 'donViId', 'schoolYear', 'kyBaoCao',
    'tongThieuNhiKhoKhanCanHoTro', 'soThieuNhiDuocHoTro', 'soHocBongTraoTang',
    'tongGiaTriHoTroVND', 'soCongTrinhMangNon', 'soMoHinhGiupBanDenTruong',
    'soThieuNhiDuocChamSocSucKhoe', 'daXacNhanKhongCoDoiTuong', 'ghiChu',
    'status', 'recordStatus', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt',
    'submittedAt', 'reviewedBy', 'reviewNote', 'approvedBy', 'approvedAt',
    'lockedBy', 'lockedAt', 'unlockReason', 'version'
  ],
  QUYEN_TRE_EM: [
    'quyenTEId', 'lienDoiId', 'donViId', 'schoolYear', 'kyBaoCao',
    'soDienDanTreEm', 'soLuotTreEmThamGiaDienDan', 'soKienNghiTiepNhan',
    'soKienNghiDaGiaiQuyet', 'coHoiDongTreEmHoacCLBQuyenTE',
    'soHoatDongTuyenTruyenLuatTE', 'ghiChu',
    'status', 'recordStatus', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt',
    'submittedAt', 'reviewedBy', 'reviewNote', 'approvedBy', 'approvedAt',
    'lockedBy', 'lockedAt', 'unlockReason', 'version'
  ],
  BAO_VE_TRE_EM: [
    'baoVeTEId', 'lienDoiId', 'donViId', 'schoolYear', 'kyBaoCao',
    'soChuyenDePhongChongXamHai', 'soChuyenDeAnToanMang', 'soChuyenDePhongChongDuoiNuoc',
    'soThieuNhiDuocTapHuanBaoVe', 'coKenhTiepNhanAnToan', 'soVuViecCanCanThiep',
    'soVuViecDaChuyenXuLyDungHan', 'daXacNhanKhongCoVuViec', 'ghiChuBaoMat',
    'status', 'recordStatus', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt',
    'submittedAt', 'reviewedBy', 'reviewNote', 'approvedBy', 'approvedAt',
    'lockedBy', 'lockedAt', 'unlockReason', 'version'
  ],
  KIEM_TRA: [
    'kiemTraId', 'lienDoiId', 'donViId', 'schoolYear', 'loaiKiemTra', 'ngayKiemTra',
    'doanKiemTra', 'noiDungKiemTra', 'diemDanhGiaKiemTra', 'hanCheTonTai',
    'kienNghiKhacPhuc', 'daKhacPhuc', 'ngayHoanThanhKhacPhuc',
    'status', 'recordStatus', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt',
    'submittedAt', 'reviewedBy', 'reviewNote', 'approvedBy', 'approvedAt',
    'lockedBy', 'lockedAt', 'unlockReason', 'version'
  ],
  DOI_MOI: [
    'doiMoiId', 'lienDoiId', 'donViId', 'schoolYear', 'tenMoHinh', 'linhVuc',
    'tinhMoiSangTao', 'hieuQuaThucTien', 'khaNangNhanRong', 'daDuocCongNhanCap',
    'linkMinhChung',
    'status', 'recordStatus', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt',
    'submittedAt', 'reviewedBy', 'reviewNote', 'approvedBy', 'approvedAt',
    'lockedBy', 'lockedAt', 'unlockReason', 'version'
  ],
  BAO_CAO: [
    'baoCaoId', 'loaiBaoCao', 'tieuDe', 'schoolYear', 'donViId', 'lienDoiId', 'phamVi',
    'phanASoLieuJson', 'phanBThuyetMinh', 'nguonDuThao', 'coThieuDuLieu',
    'ghiChuThieuDuLieu',
    'status', 'recordStatus', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt',
    'submittedAt', 'reviewedBy', 'reviewNote', 'approvedBy', 'approvedAt',
    'lockedBy', 'lockedAt', 'unlockReason', 'version'
  ],
  CHAM_DIEM: [
    'chamDiemId', 'schoolYear', 'kyDanhGia', 'phamVi', 'donViId', 'lienDoiId', 'mode',
    'totalAchievedPoints', 'totalApplicableMaxPoints', 'totalDefinedMaxPoints',
    'finalScore100', 'indicatorsJson', 'excludedCriteriaCount', 'noDataCriteriaCount',
    'pendingConfirmationCount', 'formulaVersion', 'calculatedBy', 'calculatedAt', 'note'
  ],
  AUDIT_LOG: [
    'logId', 'timestamp', 'userId', 'userEmail', 'userRole', 'action',
    'tableName', 'recordId', 'summary', 'oldValueJson', 'newValueJson', 'reason'
  ]
};

const TABLE_PRIMARY_KEYS = {
  CONFIG: 'configId',
  USERS: 'userId',
  DON_VI: 'donViId',
  LIEN_DOI: 'lienDoiId',
  TO_CHUC_DOI: 'toChucId',
  HOAT_DONG: 'hoatDongId',
  THAM_GIA: 'thamGiaId',
  SAN_CHOI_TW: 'sanChoiId',
  THAM_GIA_SAN_CHOI: 'thamGiaSCId',
  REN_LUYEN: 'renLuyenId',
  HO_TRO: 'hoTroId',
  QUYEN_TRE_EM: 'quyenTEId',
  BAO_VE_TRE_EM: 'baoVeTEId',
  KIEM_TRA: 'kiemTraId',
  DOI_MOI: 'doiMoiId',
  BAO_CAO: 'baoCaoId',
  CHAM_DIEM: 'chamDiemId',
  AUDIT_LOG: 'logId'
};

/**
 * 08 Chỉ số chính thức (Tổng 100 điểm).
 * Các phân bổ tiểu mục 1.1–8.3 lưu trong CONFIG để Hội đồng Đội TP xác nhận/cập nhật.
 */
const DEFAULT_CRITERIA_CONFIG = [
  { code: '1.1', ind: '1', indName: 'Mức độ bao phủ tổ chức Đội', indMax: 20, max: 7, threshold: 100, pending: true },
  { code: '1.2', ind: '1', indName: 'Mức độ bao phủ tổ chức Đội', indMax: 20, max: 7, threshold: 100, pending: true },
  { code: '1.3', ind: '1', indName: 'Mức độ bao phủ tổ chức Đội', indMax: 20, max: 6, threshold: 100, pending: true },
  { code: '2.1', ind: '2', indName: 'Mức độ tham gia của thiếu nhi', indMax: 10, max: 5, threshold: 90, pending: true },
  { code: '2.2', ind: '2', indName: 'Mức độ tham gia của thiếu nhi', indMax: 10, max: 5, threshold: 100, pending: true },
  { code: '3.1', ind: '3', indName: 'Kết quả giáo dục, rèn luyện của đội viên, thiếu nhi', indMax: 15, max: 6, threshold: 95, pending: true },
  { code: '3.2', ind: '3', indName: 'Kết quả giáo dục, rèn luyện của đội viên, thiếu nhi', indMax: 15, max: 5, threshold: 95, pending: true },
  { code: '3.3', ind: '3', indName: 'Kết quả giáo dục, rèn luyện của đội viên, thiếu nhi', indMax: 15, max: 4, threshold: 60, pending: true },
  { code: '4.1', ind: '4', indName: 'Chăm sóc, hỗ trợ thiếu nhi', indMax: 15, max: 7, threshold: 100, pending: true },
  { code: '4.2', ind: '4', indName: 'Chăm sóc, hỗ trợ thiếu nhi', indMax: 15, max: 4, threshold: 100, pending: true },
  { code: '4.3', ind: '4', indName: 'Chăm sóc, hỗ trợ thiếu nhi', indMax: 15, max: 4, threshold: 80, pending: true },
  { code: '5.1', ind: '5', indName: 'Thực hiện quyền tham gia và bảo vệ trẻ em', indMax: 10, max: 4, threshold: 100, pending: true },
  { code: '5.2', ind: '5', indName: 'Thực hiện quyền tham gia và bảo vệ trẻ em', indMax: 10, max: 3, threshold: 100, pending: true },
  { code: '5.3', ind: '5', indName: 'Thực hiện quyền tham gia và bảo vệ trẻ em', indMax: 10, max: 3, threshold: 100, pending: true },
  { code: '6.1', ind: '6', indName: 'Chất lượng hoạt động của cơ sở Đội', indMax: 15, max: 5, threshold: 80, pending: true },
  { code: '6.2', ind: '6', indName: 'Chất lượng hoạt động của cơ sở Đội', indMax: 15, max: 5, threshold: 100, pending: true },
  { code: '6.3', ind: '6', indName: 'Chất lượng hoạt động của cơ sở Đội', indMax: 15, max: 5, threshold: 100, pending: true },
  { code: '7.1', ind: '7', indName: 'Chất lượng thông tin, dữ liệu công tác Đội', indMax: 10, max: 5, threshold: 100, pending: true },
  { code: '7.2', ind: '7', indName: 'Chất lượng thông tin, dữ liệu công tác Đội', indMax: 10, max: 5, threshold: 100, pending: true },
  { code: '8.1', ind: '8', indName: 'Đổi mới và hiệu quả nổi bật', indMax: 5, max: 2, threshold: 50, pending: true },
  { code: '8.2', ind: '8', indName: 'Đổi mới và hiệu quả nổi bật', indMax: 5, max: 1.5, threshold: 40, pending: true },
  { code: '8.3', ind: '8', indName: 'Đổi mới và hiệu quả nổi bật', indMax: 5, max: 1.5, threshold: 60, pending: true }
];

/**
 * Khởi tạo hệ thống AN TOÀN (idempotent):
 * - Tạo đủ 18 sheet + tiêu đề cột nếu chưa tồn tại.
 * - KHÔNG xóa dữ liệu đã tồn tại khi chạy lại.
 * - Khởi tạo cấu hình mặc định và tài khoản SUPER_ADMIN đầu tiên (email người chạy setup).
 */
function setupSystem() {
  const ss = getSpreadsheet_();
  const now = new Date().toISOString();
  const deployerEmail = (Session.getEffectiveUser().getEmail() || 'admin@local').toLowerCase();

  const tableNames = Object.keys(SHEET_SCHEMAS);
  const createdSheets = [];

  tableNames.forEach(function (name) {
    let sheet = ss.getSheetByName(name);
    const headers = SHEET_SCHEMAS[name];
    if (!sheet) {
      sheet = ss.insertSheet(name);
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length)
        .setBackground('#123B64')
        .setFontColor('#FFFFFF')
        .setFontWeight('bold');
      sheet.setFrozenRows(1);
      createdSheets.push(name);
    } else if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length)
        .setBackground('#123B64')
        .setFontColor('#FFFFFF')
        .setFontWeight('bold');
      sheet.setFrozenRows(1);
    } else if (sheet.getLastColumn() < headers.length) {
      const existingCols = sheet.getLastColumn();
      const missingHeaders = headers.slice(existingCols);
      sheet.getRange(1, existingCols + 1, 1, missingHeaders.length).setValues([missingHeaders]);
      sheet.getRange(1, existingCols + 1, 1, missingHeaders.length)
        .setBackground('#123B64')
        .setFontColor('#FFFFFF')
        .setFontWeight('bold');
    }
  });

  // Seed CONFIG mặc định nếu bảng đang trống
  const cfgRows = dbReadAll_('CONFIG');
  if (cfgRows.length === 0) {
    const defaults = [
      {
        configId: 'CFG-SYS-01', group: 'SCHOOL_YEAR', key: 'CURRENT_SCHOOL_YEAR',
        value: SYSTEM_CONSTANTS.DEFAULT_SCHOOL_YEAR, description: 'Năm học hiện hành',
        isOfficial: true, updatedBy: deployerEmail, updatedAt: now
      },
      {
        configId: 'CFG-SYS-02', group: 'CRITERIA', key: 'CRITERIA_WEIGHTS_JSON',
        value: JSON.stringify(DEFAULT_CRITERIA_CONFIG),
        description: 'Cấu hình trọng số/ngưỡng tiêu chí 1.1–8.3 (chờ Hội đồng Đội TP xác nhận bản gốc)',
        isOfficial: false, updatedBy: deployerEmail, updatedAt: now
      },
      {
        configId: 'CFG-SYS-03', group: 'CRITERIA', key: 'NA_CONFIRMATIONS_JSON',
        value: JSON.stringify({}),
        description: 'Danh sách tiêu chí được TP xác nhận N/A kèm lý do',
        isOfficial: true, updatedBy: deployerEmail, updatedAt: now
      },
      {
        configId: 'CFG-SYS-04', group: 'PENDING', key: 'EMULATION_CLASSIFICATION_THRESHOLDS',
        value: 'CHỜ_XÁC_NHẬN',
        description: 'Chưa tự đặt ngưỡng xếp loại thi đua khi chưa có văn bản TP',
        isOfficial: false, updatedBy: deployerEmail, updatedAt: now
      }
    ];
    dbBatchInsert_('CONFIG', defaults);
  }

  // Seed đơn vị cấp thành phố nếu bảng DON_VI đang trống
  const dvRows = dbReadAll_('DON_VI');
  if (dvRows.length === 0) {
    dbBatchInsert_('DON_VI', [{
      donViId: 'DV-TPCT',
      maDonVi: 'CT-000',
      tenDonVi: 'Hội đồng Đội Thành phố Cần Thơ',
      loaiDonVi: 'THANH_PHO',
      parentId: '',
      diaChi: 'TP Cần Thơ',
      nguoiPhuTrach: '',
      emailLienHe: deployerEmail,
      soLienDoiKeHoach: 0,
      sapNhapTuId: '',
      ngayHieuLuc: '2026-09-01',
      recordStatus: 'ACTIVE',
      ghiChu: 'Khởi tạo bởi setupSystem()'
    }]);
  }

  // Đảm bảo tài khoản chủ sở hữu phu.tanan59@gmail.com luôn tồn tại trong USERS
  const userRows = dbReadAll_('USERS');
  const ownerExists = userRows.some(function (u) {
    return normalizeEmail_(u.email) === OWNER_SUPER_ADMIN_EMAIL_;
  });
  const seedUsers = [];
  if (!ownerExists) {
    seedUsers.push({
      userId: 'USR-OWNER-01',
      email: OWNER_SUPER_ADMIN_EMAIL_,
      fullName: 'Chủ sở hữu hệ thống',
      position: 'SUPER_ADMIN (Chủ sở hữu)',
      phone: '',
      roles: JSON.stringify(['SUPER_ADMIN']),
      donViIds: JSON.stringify(['DV-TPCT']),
      lienDoiIds: JSON.stringify([]),
      active: true,
      lastLoginAt: '',
      createdAt: now,
      updatedAt: now
    });
  }
  if (userRows.length === 0 && deployerEmail && deployerEmail !== OWNER_SUPER_ADMIN_EMAIL_ && isValidEmail_(deployerEmail)) {
    seedUsers.push({
      userId: 'USR-SUPER-01',
      email: deployerEmail,
      fullName: 'Quản trị viên triển khai',
      position: 'CITY_ADMIN',
      phone: '',
      roles: JSON.stringify(['CITY_ADMIN']),
      donViIds: JSON.stringify(['DV-TPCT']),
      lienDoiIds: JSON.stringify([]),
      active: true,
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now
    });
  }
  const missingAdmins = buildMissingCityAdminRows_(userRows.concat(seedUsers), now);
  missingAdmins.forEach(function (row) { seedUsers.push(row); });
  if (seedUsers.length > 0) {
    dbBatchInsert_('USERS', seedUsers);
  }

  // Tạo thư mục Backup & Export trên Drive nếu chưa cấu hình
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty(SYSTEM_CONSTANTS.PROPS_KEYS.BACKUP_FOLDER_ID)) {
    const f = DriveApp.createFolder('CanTho_DoiTNTP_Backups');
    props.setProperty(SYSTEM_CONSTANTS.PROPS_KEYS.BACKUP_FOLDER_ID, f.getId());
  }
  if (!props.getProperty(SYSTEM_CONSTANTS.PROPS_KEYS.EXPORT_FOLDER_ID)) {
    const f = DriveApp.createFolder('CanTho_DoiTNTP_Exports');
    props.setProperty(SYSTEM_CONSTANTS.PROPS_KEYS.EXPORT_FOLDER_ID, f.getId());
  }

  return {
    success: true,
    spreadsheetId: ss.getId(),
    createdSheets: createdSheets,
    totalTables: tableNames.length,
    message: 'Khởi tạo hệ thống thành công (an toàn, không xóa dữ liệu cũ).'
  };
}

/**
 * Kiểm tra cấu hình Script Properties, kết nối Google Spreadsheet và tính toàn vẹn 18 sheet.
 */
function checkSystemHealth() {
  const props = PropertiesService.getScriptProperties();
  const report = {
    timestamp: new Date().toISOString(),
    spreadsheetConnected: false,
    missingSheets: [],
    sheetRowCounts: {},
    hasBackupFolder: Boolean(props.getProperty(SYSTEM_CONSTANTS.PROPS_KEYS.BACKUP_FOLDER_ID)),
    hasExportFolder: Boolean(props.getProperty(SYSTEM_CONSTANTS.PROPS_KEYS.EXPORT_FOLDER_ID)),
    hasGeminiKey: Boolean(props.getProperty(SYSTEM_CONSTANTS.PROPS_KEYS.GEMINI_API_KEY)),
    healthy: false
  };

  try {
    const ss = getSpreadsheet_();
    report.spreadsheetConnected = true;
    Object.keys(SHEET_SCHEMAS).forEach(function (name) {
      const sh = ss.getSheetByName(name);
      if (!sh) {
        report.missingSheets.push(name);
      } else {
        report.sheetRowCounts[name] = Math.max(0, sh.getLastRow() - 1);
      }
    });
    report.healthy = report.spreadsheetConnected && report.missingSheets.length === 0;
  } catch (err) {
    report.error = String(err);
  }
  return report;
}
