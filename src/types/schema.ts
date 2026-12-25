export type RoleCode =
  | 'SUPER_ADMIN'
  | 'CITY_ADMIN'
  | 'DISTRICT_ADMIN'
  | 'SCHOOL_ADMIN'
  | 'AUDITOR';

export type WorkflowStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'NEED_REVISION'
  | 'APPROVED'
  | 'LOCKED';

export type RecordStatus = 'ACTIVE' | 'INACTIVE' | 'MERGED' | 'ARCHIVED';

export type DataAvailabilityStatus =
  | 'HAS_DATA'
  | 'ZERO_EXECUTION'
  | 'NO_DATA'
  | 'NA_CONFIRMED'
  | 'NA_PENDING_CONFIRMATION';

export type ConfirmationStatus =
  | 'CONFIRMED'
  | 'PENDING_CONFIRMATION'
  | 'REJECTED';

export interface BaseAuditFields {
  status: WorkflowStatus;
  recordStatus: RecordStatus;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  submittedAt?: string;
  reviewedBy?: string;
  reviewNote?: string;
  approvedBy?: string;
  approvedAt?: string;
  lockedBy?: string;
  lockedAt?: string;
  unlockReason?: string;
  version: number;
}

export interface ConfigEntry {
  configId: string;
  group: 'SYSTEM' | 'SCHOOL_YEAR' | 'CRITERIA' | 'REPORT' | 'SECURITY' | 'PENDING';
  key: string;
  value: string;
  description: string;
  isOfficial: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface UserAccount {
  userId: string;
  username?: string; // Tên đăng nhập không dấu cho Liên đội (VD: nk-thninhkieu)
  email: string;
  passwordSalt?: string;
  passwordHash?: string;
  mustChangePassword?: boolean;
  fullName: string;
  position: string;
  phone?: string;
  roles: RoleCode[];
  donViIds: string[]; // Phạm vi xã/phường được giao
  lienDoiIds: string[]; // Phạm vi Liên đội được giao
  active: boolean;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DonVi {
  donViId: string;
  maDonVi: string;
  tenDonVi: string;
  loaiDonVi: 'THANH_PHO' | 'PHUONG' | 'XA';
  parentId?: string;
  diaChi?: string;
  nguoiPhuTrach?: string;
  emailLienHe?: string;
  soLienDoiKeHoach: number;
  sapNhapTuId?: string;
  ngayHieuLuc: string;
  recordStatus: RecordStatus;
  ghiChu?: string;
}

export interface LienDoi {
  lienDoiId: string;
  maLienDoi: string;
  donViId: string;
  tenLienDoi: string;
  tenTruong: string;
  capHoc: 'TIEU_HOC' | 'THCS' | 'LIEN_CAP';
  hieuTruong: string;
  giaoVienTPT: string;
  emailTPT: string;
  tongSoHocSinh: number;
  tongSoThieuNhi: number;
  tongSoDoiVien: number;
  tongSoSaoNhiDong: number;
  soChiDoi: number;
  soLopNhiDong: number;
  coChiBoDang: boolean;
  datChuanLienDoi: boolean;
  sapNhapTuLienDoiId?: string;
  recordStatus: RecordStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ToChucDoiRecord extends BaseAuditFields {
  toChucId: string;
  lienDoiId: string;
  donViId: string;
  schoolYear: string;
  kyBaoCao: string;
  soChiDoi: number;
  soChiDoiManh: number;
  soLopNhiDong: number;
  soDoiVien: number;
  soNhiDong: number;
  soDoiVienMoiKetNap: number;
  coGVTPTChuyenTrach: boolean;
  gvtptDatChuanTrinhDo: boolean;
  coPhongDoi: boolean;
  coCoDoiTrongDoiDayDu: boolean;
  ghiChu?: string;
}

export interface HoatDongRecord extends BaseAuditFields {
  hoatDongId: string;
  lienDoiId: string;
  donViId: string;
  schoolYear: string;
  kyBaoCao: string;
  tenHoatDong: string;
  nhomHoatDong:
    | 'GIAO_DUC_TRUYEN_THONG'
    | 'HOC_TAP_SANG_TAO'
    | 'KY_NANG_THE_LUC'
    | 'TINH_NGUYEN_CONG_DONG'
    | 'QUOC_TE_HOI_NHAP'
    | 'KHAC';
  capToChuc: 'LIEN_DOI' | 'XA_PHUONG' | 'THANH_PHO' | 'TRUNG_UONG';
  ngayBatDau: string;
  ngayKetThuc: string;
  soLuotThamGia: number;
  coMinhChung: boolean;
  linkMinhChung?: string;
  moTa: string;
}

export interface ThamGiaRecord extends BaseAuditFields {
  thamGiaId: string;
  lienDoiId: string;
  donViId: string;
  hoatDongId?: string;
  schoolYear: string;
  kyBaoCao: string;
  soThieuNhiThamGiaDinhKy: number;
  tongSoThieuNhiLienDoi: number;
  soLuotSinhHoatSao: number;
  soLuotSinhHoatChiDoi: number;
  soThieuNhiThamGiaKyNangSong: number;
  ghiChu?: string;
}

export interface SanChoiTW {
  sanChoiId: string;
  maSanChoi: string;
  tenSanChoi: string;
  donViToChuc: string;
  schoolYear: string;
  nhomTieuChi: string; // e.g., '2.2'
  moTa: string;
  tuNgay: string;
  denNgay: string;
  tinhTrungGiuaCacSanChoi: false; // Quy tắc 2.2: không lọc trùng giữa các sân chơi khác nhau
  recordStatus: RecordStatus;
}

export interface ThamGiaSanChoiRecord extends BaseAuditFields {
  thamGiaSCId: string;
  sanChoiId: string;
  lienDoiId: string;
  donViId: string;
  schoolYear: string;
  maHocSinhAnDanh: string; // Không lưu họ tên thật trẻ em trong bảng dùng chung
  vongThi: string;
  baiDuThiId?: string;
  soBuoiThamGia: number;
  ngayThamGia: string;
  datGiaiCap?: 'KHONG' | 'XA_PHUONG' | 'THANH_PHO' | 'TRUNG_UONG';
  laHocSinhChuyenTruong?: boolean;
  tuLienDoiId?: string;
}

export interface RenLuyenRecord extends BaseAuditFields {
  renLuyenId: string;
  lienDoiId: string;
  donViId: string;
  schoolYear: string;
  kyBaoCao: string;
  tongDoiVienDangKyRLDV: number;
  soDoiVienHoanThanhRLDV: number;
  tongNhiDongDangKyDuBi: number;
  soNhiDongHoanThanhDuBi: number;
  soChuyenHieuDuocCap: number;
  soChauNgoanBacHoCapLD: number;
  soChauNgoanBacHoCapTP: number;
  soDoiVienTieuBieu: number;
  ghiChu?: string;
}

export interface HoTroRecord extends BaseAuditFields {
  hoTroId: string;
  lienDoiId: string;
  donViId: string;
  schoolYear: string;
  kyBaoCao: string;
  tongThieuNhiKhoKhanCanHoTro: number;
  soThieuNhiDuocHoTro: number;
  soHocBongTraoTang: number;
  tongGiaTriHoTroVND: number;
  soCongTrinhMangNon: number;
  soMoHinhGiupBanDenTruong: number;
  soThieuNhiDuocChamSocSucKhoe: number;
  daXacNhanKhongCoDoiTuong?: boolean; // Nếu mẫu số = 0
  ghiChu?: string;
}

export interface QuyenTreEmRecord extends BaseAuditFields {
  quyenTEId: string;
  lienDoiId: string;
  donViId: string;
  schoolYear: string;
  kyBaoCao: string;
  soDienDanTreEm: number;
  soLuotTreEmThamGiaDienDan: number;
  soKienNghiTiepNhan: number;
  soKienNghiDaGiaiQuyet: number;
  coHoiDongTreEmHoacCLBQuyenTE: boolean;
  soHoatDongTuyenTruyenLuatTE: number;
  ghiChu?: string;
}

export interface BaoVeTreEmRecord extends BaseAuditFields {
  baoVeTEId: string;
  lienDoiId: string;
  donViId: string;
  schoolYear: string;
  kyBaoCao: string;
  soChuyenDePhongChongXamHai: number;
  soChuyenDeAnToanMang: number;
  soChuyenDePhongChongDuoiNuoc: number;
  soThieuNhiDuocTapHuanBaoVe: number;
  coKenhTiepNhanAnToan: boolean;
  soVuViecCanCanThiep: number; // Chỉ lưu số lượng tổng hợp, không lưu hồ sơ cá nhân trẻ em
  soVuViecDaChuyenXuLyDungHan: number;
  daXacNhanKhongCoVuViec?: boolean;
  ghiChuBaoMat?: string;
}

export interface KiemTraRecord extends BaseAuditFields {
  kiemTraId: string;
  lienDoiId: string;
  donViId: string;
  schoolYear: string;
  loaiKiemTra: 'DINH_KY' | 'CHUYEN_DE' | 'DOT_XUAT' | 'HO_TRO_TRUC_TIEP';
  ngayKiemTra: string;
  doanKiemTra: string;
  noiDungKiemTra: string;
  diemDanhGiaKiemTra?: number;
  hanCheTonTai?: string;
  kienNghiKhacPhuc?: string;
  daKhacPhuc: boolean;
  ngayHoanThanhKhacPhuc?: string;
}

export interface DoiMoiRecord extends BaseAuditFields {
  doiMoiId: string;
  lienDoiId: string;
  donViId: string;
  schoolYear: string;
  tenMoHinh: string;
  linhVuc:
    | 'CHUYEN_DOI_SO'
    | 'PHUONG_PHAP_GIAO_DUC'
    | 'MO_HINH_SINH_HOAT'
    | 'CHAM_SOC_BAO_VE_TE'
    | 'TRUYEN_THONG';
  tinhMoiSangTao: string;
  hieuQuaThucTien: string;
  khaNangNhanRong: boolean;
  daDuocCongNhanCap: 'CO_SO' | 'XA_PHUONG' | 'THANH_PHO' | 'TRUNG_UONG';
  linkMinhChung?: string;
}

export type ReportTypeCode =
  | 'DAU_NAM'
  | 'GIUA_NAM'
  | 'SO_KET_HK1'
  | 'TONG_KET_NAM'
  | 'CHUYEN_DE'
  | 'TONG_HOP_XA_PHUONG'
  | 'TONG_HOP_THANH_PHO'
  | 'BANG_DIEM_8_CHI_SO'
  | 'THONG_KE_THI_DUA';

export interface BaoCaoRecord extends BaseAuditFields {
  baoCaoId: string;
  loaiBaoCao: ReportTypeCode;
  tieuDe: string;
  schoolYear: string;
  donViId?: string;
  lienDoiId?: string;
  phamVi: 'LIEN_DOI' | 'XA_PHUONG' | 'THANH_PHO';
  phanASoLieuJson: string;
  phanBThuyetMinh: string;
  nguonDuThao: 'USER' | 'AI_ASSISTED';
  coThieuDuLieu: boolean;
  ghiChuThieuDuLieu?: string;
}

export interface CriterionDefinition {
  code: string; // e.g., '1.1', '2.2', '8.3'
  indicatorCode: string; // '1' .. '8'
  indicatorName: string;
  indicatorMaxPoints: number;
  name: string;
  maxPoints: number | null; // null khi chưa có phân bổ chính thức từ tài liệu nguồn
  formulaType:
    | 'RATIO_CITY_WIDE'
    | 'RATIO_2_2_PLAYGROUND'
    | 'COVERAGE_RATE'
    | 'BOOLEAN_RATIO'
    | 'COMPOSITE_PENDING';
  formulaDescription: string;
  numeratorLabel: string;
  denominatorLabel: string;
  thresholdForMaxPoints: number | null; // null nếu chờ Hội đồng Đội TP xác nhận
  dataSourceTable: string;
  isPendingConfirmation: boolean;
  pendingReason?: string;
  unitLabel: string;
}

export interface CriterionCalculationExplanation {
  sourceTables: string[];
  validRecordsCount: number;
  dedupNote?: string;
  unitReportedNoTarget?: boolean;
  ii5RuleStatus:
    | 'INCLUDED_NORMAL'
    | 'INCLUDED_ZERO_EXECUTION'
    | 'INCLUDED_NO_DATA_NO_AUTO_EXEMPT'
    | 'INCLUDED_NA_PENDING_NO_AUTO_EXEMPT'
    | 'EXCLUDED_NA_CONFIRMED_NO_TRANSFER';
  ii5RuleMessage: string;
  steps: string[];
}

export interface CriterionScoreResult {
  code: string;
  indicatorCode: string;
  name: string;
  maxPoints: number;
  numerator: number | null;
  denominator: number | null;
  ratioPercent: number | null;
  thresholdForMaxPoints: number | null;
  formula: string;
  rawScore: number;
  actualScore: number;
  dataStatus: DataAvailabilityStatus;
  confirmationStatus: ConfirmationStatus;
  exclusionReason?: string;
  isPendingSpec: boolean;
  note?: string;
  explanation?: CriterionCalculationExplanation;
}

export interface IndicatorScoreSummary {
  indicatorCode: string;
  indicatorName: string;
  maxPoints: number;
  applicableMaxPoints: number;
  achievedPoints: number;
  criteria: CriterionScoreResult[];
  hasPendingSpec: boolean;
  hasMissingData: boolean;
}

export interface ScoringRunRecord {
  chamDiemId: string;
  schoolYear: string;
  kyDanhGia: string;
  phamVi: 'THANH_PHO' | 'XA_PHUONG' | 'LIEN_DOI';
  donViId?: string;
  lienDoiId?: string;
  mode: 'DRY_RUN' | 'OFFICIAL_LOCKED';
  totalAchievedPoints: number;
  totalApplicableMaxPoints: number;
  totalDefinedMaxPoints: number;
  excludedMaxPoints?: number;
  finalScore100: number; // Làm tròn 1 chữ số thập phân
  indicators: IndicatorScoreSummary[];
  excludedCriteriaCount: number;
  zeroExecutionCount?: number;
  noDataCriteriaCount: number;
  pendingConfirmationCount: number;
  ii5Summary?: string;
  formulaVersion: string;
  calculatedBy: string;
  calculatedAt: string;
  note?: string;
}

export interface AuditLogEntry {
  logId: string;
  timestamp: string;
  userId: string;
  userEmail: string;
  userRole: RoleCode;
  action:
    | 'CREATE'
    | 'UPDATE'
    | 'DELETE'
    | 'SUBMIT'
    | 'REVIEW'
    | 'REQUEST_REVISION'
    | 'APPROVE'
    | 'LOCK'
    | 'UNLOCK'
    | 'SCORE_DRY_RUN'
    | 'SCORE_LOCK'
    | 'EXPORT'
    | 'BACKUP'
    | 'RESTORE'
    | 'ACCESS_DENIED'
    | 'CONFIG_UPDATE'
    | 'RUN_TESTS';
  tableName: string;
  recordId: string;
  summary: string;
  oldValueJson?: string;
  newValueJson?: string;
  reason?: string;
}

export interface PendingConfirmationItem {
  id: string;
  indicator: string;
  topic: string;
  currentHandling: string;
  questionForCouncil: string;
  priority: 'CAO' | 'TRUNG_BINH';
}

export type VanBanType =
  | 'CONG_VAN'
  | 'KE_HOACH'
  | 'THONG_BAO'
  | 'BAO_CAO'
  | 'QUYET_DINH'
  | 'GIAY_MOI'
  | 'KHAC';

export type VanBanDirection = 'CITY_TO_WARD' | 'WARD_TO_CITY';

export type VanBanUrgency = 'THUONG' | 'KHAN' | 'HOA_TOC';

export type VanBanReceiptStatus = 'DA_XEM' | 'DA_TIEP_NHAN' | 'HOAN_THANH';

export interface VanBanReceipt {
  donViId: string;
  donViName: string;
  status: VanBanReceiptStatus;
  note?: string;
  responseUrl?: string;
  updatedBy: string;
  updatedAt: string;
}

export interface VanBanRecord {
  vanBanId: string;
  soKyHieu: string;
  trichYeu: string;
  loaiVanBan: VanBanType;
  direction: VanBanDirection;
  doKhan: VanBanUrgency;
  ngayBanHanh: string;
  hanXuLy: string;
  noiDung: string;
  tepDinhKemUrl: string;
  tepDinhKemTen: string;
  senderUserId: string;
  senderName: string;
  senderDonViId: string;
  senderDonViName: string;
  recipientScope: 'ALL_WARDS' | 'SELECTED_WARDS' | 'CITY';
  recipientDonViIds: string[];
  schoolYear: string;
  recordStatus: RecordStatus;
  acks: Record<string, VanBanReceipt>;
  createdAt: string;
  updatedAt: string;
}

export interface DatabaseState {
  CONFIG: ConfigEntry[];
  USERS: UserAccount[];
  DON_VI: DonVi[];
  LIEN_DOI: LienDoi[];
  TO_CHUC_DOI: ToChucDoiRecord[];
  HOAT_DONG: HoatDongRecord[];
  THAM_GIA: ThamGiaRecord[];
  SAN_CHOI_TW: SanChoiTW[];
  THAM_GIA_SAN_CHOI: ThamGiaSanChoiRecord[];
  REN_LUYEN: RenLuyenRecord[];
  HO_TRO: HoTroRecord[];
  QUYEN_TRE_EM: QuyenTreEmRecord[];
  BAO_VE_TRE_EM: BaoVeTreEmRecord[];
  KIEM_TRA: KiemTraRecord[];
  DOI_MOI: DoiMoiRecord[];
  BAO_CAO: BaoCaoRecord[];
  CHAM_DIEM: ScoringRunRecord[];
  AUDIT_LOG: AuditLogEntry[];
  VAN_BAN?: VanBanRecord[];
  confirmedNA: Record<string, { confirmed: boolean; reason: string; confirmedBy: string; confirmedAt: string }>;
  confirmedNAByYear?: Record<
    string,
    Record<string, { confirmed: boolean; reason: string; confirmedBy: string; confirmedAt: string }>
  >;
  activeUserId: string;
  schoolYear: string;
  isDemoData: boolean;
}

export interface TestCaseResult {
  id: string;
  category: string;
  title: string;
  expected: string;
  actual: string;
  passed: boolean;
  durationMs: number;
}
