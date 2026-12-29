import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Download,
  Lock,
  Unlock,
  Send,
  Check,
  RotateCcw,
  Edit3,
  ShieldAlert,
  Info,
} from 'lucide-react';
import {
  DatabaseState,
  UserAccount,
  WorkflowStatus,
} from '../../types/schema';
import {
  canLockOrUnlock,
  canReviewOrApprove,
  canWriteLienDoi,
  filterByScope,
} from '../../services/authService';
import { countCriterion22Deduplicated, matchesRecordSchoolYear } from '../../services/scoringEngine';
import { exportCsv } from '../../services/exportService';
import { Modal, WorkflowStatusText } from '../SharedUI';

export type DataModuleKey =
  | 'don-vi'
  | 'to-chuc-doi'
  | 'hoat-dong'
  | 'tham-gia'
  | 'san-choi'
  | 'ren-luyen'
  | 'ho-tro'
  | 'quyen-bao-ve'
  | 'kiem-tra'
  | 'doi-moi';

interface ModuleMeta {
  title: string;
  tableName: keyof DatabaseState;
  guide: string;
  privacyNote?: string;
}

const MODULE_META: Record<DataModuleKey, ModuleMeta> = {
  'don-vi': {
    title: '4. Danh mục đơn vị xã/phường & Liên đội',
    tableName: 'LIEN_DOI',
    guide: 'Mỗi đơn vị và Liên đội có mã định danh cố định (DV-, LD-). Không dùng tên đơn vị làm khóa chính; hỗ trợ theo dõi lịch sử sáp nhập đơn vị hành chính.',
  },
  'to-chuc-doi': {
    title: '5. Quản lý tổ chức Đội',
    tableName: 'TO_CHUC_DOI',
    guide: 'Nhập một lần cho toàn kỳ báo cáo để tự động tính tiêu chí 1.2, 1.3, 6.1 và 7.1. Hệ thống kiểm tra số Chi đội mạnh ≤ tổng số Chi đội và chặn trùng theo (Liên đội + Năm học + Kỳ).',
  },
  'hoat-dong': {
    title: '6. Quản lý hoạt động Đội',
    tableName: 'HOAT_DONG',
    guide: 'Ghi nhận hoạt động từ cấp Liên đội đến Trung ương. Các hoạt động có minh chứng hợp lệ sẽ tự động cộng vào tiêu chí 6.2.',
  },
  'tham-gia': {
    title: '7. Quản lý số liệu tham gia định kỳ',
    tableName: 'THAM_GIA',
    guide: 'Nhập số thiếu nhi tham gia định kỳ (không vượt quá tổng số thiếu nhi của Liên đội) phục vụ tiêu chí 2.1.',
  },
  'san-choi': {
    title: '8. Sân chơi Trung ương (Tiêu chí 2.2)',
    tableName: 'THAM_GIA_SAN_CHOI',
    guide: 'Áp dụng quy tắc bắt buộc tiêu chí 2.2: 01 học sinh chỉ tính 01 lượt trong CÙNG sân chơi (chống trùng giữa vòng/bài/buổi/chuyển trường); KHÔNG lọc trùng giữa các sân chơi khác nhau.',
    privacyNote: 'Chỉ sử dụng mã học sinh ẩn danh (ví dụ HS-A001). Không nhập họ tên, ngày sinh hay CCCD thật của trẻ em.',
  },
  'ren-luyen': {
    title: '9. Chương trình Rèn luyện đội viên & Dự bị',
    tableName: 'REN_LUYEN',
    guide: 'Dữ liệu liên thông tự động sang tiêu chí 3.1, 3.2 và 3.3. Số hoàn thành bắt buộc nhỏ hơn hoặc bằng số đăng ký.',
  },
  'ho-tro': {
    title: '10. Chăm sóc & hỗ trợ thiếu nhi',
    tableName: 'HO_TRO',
    guide: 'Phục vụ tiêu chí 4.1, 4.2, 4.3. Nếu không có thiếu nhi khó khăn cần hỗ trợ (mẫu số = 0), đánh dấu để Hội đồng Đội TP xác nhận N/A.',
    privacyNote: 'Không lưu danh sách nhạy cảm hoàn cảnh gia đình chi tiết của trẻ em trong bảng dữ liệu dùng chung.',
  },
  'quyen-bao-ve': {
    title: '11. Quyền tham gia & bảo vệ trẻ em',
    tableName: 'QUYEN_TRE_EM',
    guide: 'Tổng hợp diễn đàn trẻ em, giải quyết kiến nghị (5.1, 5.2) và công tác phòng ngừa bảo vệ trẻ em (5.3).',
    privacyNote: 'NGHIÊM CẤM lưu thông tin cá nhân, tên hoặc hồ sơ vụ việc trẻ em trong bảng dùng chung. Chỉ lưu số lượng tổng hợp.',
  },
  'kiem-tra': {
    title: '12. Kiểm tra & hỗ trợ Liên đội',
    tableName: 'KIEM_TRA',
    guide: 'Cán bộ kiểm tra và Hội đồng Đội các cấp ghi nhận đợt kiểm tra, hạn chế tồn tại và theo dõi tiến độ khắc phục (tiêu chí 6.3).',
  },
  'doi-moi': {
    title: '13. Đổi mới & hiệu quả nổi bật',
    tableName: 'DOI_MOI',
    guide: 'Ghi nhận sáng kiến, mô hình chuyển đổi số và khả năng nhân rộng phục vụ tiêu chí 8.1, 8.2 và 8.3.',
  },
};

const TABLE_DISPLAY_NAMES: Record<string, string> = {
  LIEN_DOI: 'Danh mục Liên đội / Trường học',
  DON_VI: 'Danh mục Đơn vị Xã / Phường',
  TO_CHUC_DOI: 'Quản lý tổ chức Đội',
  HOAT_DONG: 'Quản lý hoạt động Đội',
  THAM_GIA: 'Số liệu tham gia định kỳ',
  SAN_CHOI_TW: 'Danh mục Sân chơi Trung ương',
  THAM_GIA_SAN_CHOI: 'Lượt tham gia Sân chơi Trung ương',
  REN_LUYEN: 'Rèn luyện đội viên & Dự bị',
  HO_TRO: 'Chăm sóc & hỗ trợ thiếu nhi',
  QUYEN_TRE_EM: 'Quyền tham gia trẻ em',
  BAO_VE_TRE_EM: 'Công tác bảo vệ trẻ em',
  KIEM_TRA: 'Kiểm tra & hỗ trợ Liên đội',
  DOI_MOI: 'Mô hình đổi mới & sáng tạo',
};

const NHOM_HOAT_DONG_LABELS: Record<string, string> = {
  GIAO_DUC_TRUYEN_THONG: 'Giáo dục truyền thống',
  HOC_TAP_SANG_TAO: 'Học tập sáng tạo',
  KY_NANG_THE_LUC: 'Kỹ năng & thể lực',
  TINH_NGUYEN_CONG_DONG: 'Tình nguyện cộng đồng',
  QUOC_TE_HOI_NHAP: 'Hội nhập quốc tế',
  KHAC: 'Hoạt động khác',
};

const LINH_VUC_DOI_MOI_LABELS: Record<string, string> = {
  CHUYEN_DOI_SO: 'Chuyển đổi số',
  PHUONG_PHAP_GIAO_DUC: 'Phương pháp giáo dục',
  MO_HINH_SINH_HOAT: 'Mô hình sinh hoạt',
  CHAM_SOC_BAO_VE_TE: 'Chăm sóc, bảo vệ trẻ em',
  TRUYEN_THONG: 'Truyền thông',
};

const CAP_CONG_NHAN_LABELS: Record<string, string> = {
  CHUA: 'Chưa công nhận',
  CO_SO: 'Cấp cơ sở',
  XA_PHUONG: 'Cấp Xã/Phường',
  THANH_PHO: 'Cấp Thành phố',
  TRUNG_UONG: 'Cấp Trung ương',
};

const LOAI_KIEM_TRA_LABELS: Record<string, string> = {
  DINH_KY: 'Định kỳ',
  CHUYEN_DE: 'Chuyên đề',
  DOT_XUAT: 'Đột xuất',
  HO_TRO_TRUC_TIEP: 'Hỗ trợ trực tiếp',
};

const RECORD_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Đang hoạt động',
  INACTIVE: 'Chờ duyệt',
  MERGED: 'Đã sáp nhập',
  ARCHIVED: 'Đã lưu trữ',
};

const CAP_HOC_LABELS: Record<string, string> = {
  TIEU_HOC: 'Tiểu học',
  THCS: 'THCS',
  LIEN_CAP: 'Liên cấp',
};

const LOAI_DON_VI_LABELS: Record<string, string> = {
  THANH_PHO: 'Thành phố',
  PHUONG: 'Phường',
  XA: 'Xã',
};

const KY_BAO_CAO_LABELS: Record<string, string> = {
  HK1: 'Học kỳ I',
  HK2: 'Học kỳ II',
  CA_NAM: 'Cả năm',
  DAU_NAM: 'Đầu năm',
  GIUA_NAM: 'Giữa năm',
};

const NUMERIC_FIELDS_BY_TABLE: Record<string, string[]> = {
  TO_CHUC_DOI: ['soChiDoi', 'soChiDoiManh', 'soLopNhiDong', 'soDoiVien', 'soNhiDong', 'soDoiVienMoiKetNap'],
  HOAT_DONG: ['soLuotThamGia'],
  THAM_GIA: ['soThieuNhiThamGiaDinhKy', 'tongSoThieuNhiLienDoi', 'soLuotSinhHoatSao', 'soLuotSinhHoatChiDoi', 'soThieuNhiThamGiaKyNangSong'],
  THAM_GIA_SAN_CHOI: ['soBuoiThamGia'],
  REN_LUYEN: ['tongDoiVienDangKyRLDV', 'soDoiVienHoanThanhRLDV', 'tongNhiDongDangKyDuBi', 'soNhiDongHoanThanhDuBi', 'soChuyenHieuDuocCap', 'soChauNgoanBacHoCapLD', 'soChauNgoanBacHoCapTP', 'soDoiVienTieuBieu'],
  HO_TRO: ['tongThieuNhiKhoKhanCanHoTro', 'soThieuNhiDuocHoTro', 'soHocBongTraoTang', 'tongGiaTriHoTroVND', 'soCongTrinhMangNon', 'soMoHinhGiupBanDenTruong', 'soThieuNhiDuocChamSocSucKhoe'],
  QUYEN_TRE_EM: ['soDienDanTreEm', 'soLuotTreEmThamGiaDienDan', 'soKienNghiTiepNhan', 'soKienNghiDaGiaiQuyet', 'soHoatDongTuyenTruyenLuatTE'],
  BAO_VE_TRE_EM: ['soChuyenDePhongChongXamHai', 'soChuyenDeAnToanMang', 'soChuyenDePhongChongDuoiNuoc', 'soThieuNhiDuocTapHuanBaoVe', 'soVuViecCanCanThiep', 'soVuViecDaChuyenXuLyDungHan'],
};

function formatDateVN(value: unknown): string {
  const s = String(value ?? '').trim();
  if (!s) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return s;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function DataModulesView({
  moduleKey,
  db,
  user,
  readOnly = false,
  onSaveRecord,
  onTransitionStatus,
  onUnlockRecord,
  onNotify,
}: {
  moduleKey: DataModuleKey;
  db: DatabaseState;
  user: UserAccount;
  readOnly?: boolean;
  onSaveRecord: (tableName: string, record: Record<string, unknown>, mode: 'DRAFT' | 'SUBMITTED') => void;
  onTransitionStatus: (tableName: string, idField: string, recordId: string, donViId: string, target: WorkflowStatus, note?: string) => void;
  onUnlockRecord: (tableName: string, idField: string, recordId: string, reason: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const meta = MODULE_META[moduleKey];
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [subTab, setSubTab] = useState<'primary' | 'secondary'>('primary');
  const [formOpen, setFormOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<Record<string, unknown> | null>(null);
  const [formState, setFormState] = useState<Record<string, string | number | boolean>>({});
  const [revisionModal, setRevisionModal] = useState<{ table: string; idField: string; id: string; donViId: string; mode: 'REVISION' | 'UNLOCK' } | null>(null);
  const [reasonText, setReasonText] = useState('');

  const lienDoiMap = useMemo(() => {
    const m: Record<string, string> = {};
    db.LIEN_DOI.forEach((l) => {
      m[l.lienDoiId] = l.tenLienDoi;
    });
    return m;
  }, [db.LIEN_DOI]);

  const ldToDonViMap = useMemo(() => {
    const m: Record<string, string> = {};
    db.LIEN_DOI.forEach((l) => {
      m[l.lienDoiId] = l.donViId;
    });
    return m;
  }, [db.LIEN_DOI]);

  const donViMap = useMemo(() => {
    const m: Record<string, string> = {};
    db.DON_VI.forEach((d) => {
      m[d.donViId] = d.tenDonVi;
    });
    return m;
  }, [db.DON_VI]);

  const sanChoiMap = useMemo(() => {
    const m: Record<string, string> = {};
    db.SAN_CHOI_TW.forEach((sc) => {
      m[sc.sanChoiId] = sc.tenSanChoi;
    });
    return m;
  }, [db.SAN_CHOI_TW]);

  const writableLienDois = useMemo(
    () => db.LIEN_DOI.filter((l) => l.recordStatus === 'ACTIVE' && canWriteLienDoi(user, l.lienDoiId, l.donViId)),
    [db.LIEN_DOI, user]
  );

  const playgroundDedupStats = useMemo(() => {
    const validSC = new Set(
      db.SAN_CHOI_TW.filter(
        (s) => s.recordStatus === 'ACTIVE' && matchesRecordSchoolYear(s.schoolYear, db.schoolYear)
      ).map((s) => s.sanChoiId)
    );
    const validLD = new Set(db.LIEN_DOI.filter((l) => l.recordStatus === 'ACTIVE').map((l) => l.lienDoiId));
    return countCriterion22Deduplicated(
      db.THAM_GIA_SAN_CHOI,
      validSC,
      validLD,
      new Set(['APPROVED', 'LOCKED', 'SUBMITTED', 'UNDER_REVIEW']),
      db.schoolYear
    );
  }, [db.THAM_GIA_SAN_CHOI, db.SAN_CHOI_TW, db.LIEN_DOI, db.schoolYear]);

  // Helper to resolve current table & primary key
  const activeTableInfo = useMemo((): {
    table: string;
    idField: string;
    rows: Array<Record<string, unknown>>;
    hasWorkflow: boolean;
  } => {
    if (moduleKey === 'don-vi') {
      if (subTab === 'secondary') {
        return {
          table: 'DON_VI',
          idField: 'donViId',
          rows: db.DON_VI as unknown as Array<Record<string, unknown>>,
          hasWorkflow: false,
        };
      }
      return {
        table: 'LIEN_DOI',
        idField: 'lienDoiId',
        rows: filterByScope(user, db.LIEN_DOI, ldToDonViMap) as unknown as Array<Record<string, unknown>>,
        hasWorkflow: false,
      };
    }
    if (moduleKey === 'quyen-bao-ve' && subTab === 'secondary') {
      const yearRows = db.BAO_VE_TRE_EM.filter((r) =>
        matchesRecordSchoolYear(r.schoolYear, db.schoolYear)
      );
      return {
        table: 'BAO_VE_TRE_EM',
        idField: 'baoVeTEId',
        rows: filterByScope(user, yearRows, ldToDonViMap) as unknown as Array<Record<string, unknown>>,
        hasWorkflow: true,
      };
    }
    if (moduleKey === 'san-choi' && subTab === 'secondary') {
      const yearSanChoi = db.SAN_CHOI_TW.filter((s) =>
        matchesRecordSchoolYear(s.schoolYear, db.schoolYear)
      );
      return {
        table: 'SAN_CHOI_TW',
        idField: 'sanChoiId',
        rows: yearSanChoi as unknown as Array<Record<string, unknown>>,
        hasWorkflow: false,
      };
    }
    const mapping: Record<string, { table: keyof DatabaseState; idField: string }> = {
      'to-chuc-doi': { table: 'TO_CHUC_DOI', idField: 'toChucId' },
      'hoat-dong': { table: 'HOAT_DONG', idField: 'hoatDongId' },
      'tham-gia': { table: 'THAM_GIA', idField: 'thamGiaId' },
      'san-choi': { table: 'THAM_GIA_SAN_CHOI', idField: 'thamGiaSCId' },
      'ren-luyen': { table: 'REN_LUYEN', idField: 'renLuyenId' },
      'ho-tro': { table: 'HO_TRO', idField: 'hoTroId' },
      'quyen-bao-ve': { table: 'QUYEN_TRE_EM', idField: 'quyenTEId' },
      'kiem-tra': { table: 'KIEM_TRA', idField: 'kiemTraId' },
      'doi-moi': { table: 'DOI_MOI', idField: 'doiMoiId' },
    };
    const info = mapping[moduleKey];
    const raw = ((db[info.table] as unknown as Array<Record<string, unknown>>) || []).filter((r) =>
      matchesRecordSchoolYear(r.schoolYear as string | undefined, db.schoolYear)
    );
    return {
      table: info.table,
      idField: info.idField,
      rows: filterByScope(user, raw as Array<{ donViId?: string; lienDoiId?: string }>, ldToDonViMap) as Array<Record<string, unknown>>,
      hasWorkflow: true,
    };
  }, [moduleKey, subTab, db, user, ldToDonViMap]);

  const filteredRows = useMemo(() => {
    return activeTableInfo.rows.filter((row) => {
      if (activeTableInfo.hasWorkflow && statusFilter !== 'ALL' && row.status !== statusFilter) {
        return false;
      }
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      const ldName = row.lienDoiId ? (lienDoiMap[String(row.lienDoiId)] || '').toLowerCase() : '';
      const dvName = row.donViId ? (donViMap[String(row.donViId)] || '').toLowerCase() : '';
      const scName = row.sanChoiId ? (sanChoiMap[String(row.sanChoiId)] || '').toLowerCase() : '';
      const nhomHD = row.nhomHoatDong ? (NHOM_HOAT_DONG_LABELS[String(row.nhomHoatDong)] || '').toLowerCase() : '';
      const linhVuc = row.linhVuc ? (LINH_VUC_DOI_MOI_LABELS[String(row.linhVuc)] || '').toLowerCase() : '';
      const loaiKT = row.loaiKiemTra ? (LOAI_KIEM_TRA_LABELS[String(row.loaiKiemTra)] || '').toLowerCase() : '';
      const capCN = row.daDuocCongNhanCap ? (CAP_CONG_NHAN_LABELS[String(row.daDuocCongNhanCap)] || '').toLowerCase() : '';
      return (
        JSON.stringify(row).toLowerCase().includes(q) ||
        ldName.includes(q) ||
        dvName.includes(q) ||
        scName.includes(q) ||
        nhomHD.includes(q) ||
        linhVuc.includes(q) ||
        loaiKT.includes(q) ||
        capCN.includes(q)
      );
    });
  }, [activeTableInfo, statusFilter, search, lienDoiMap, donViMap, sanChoiMap]);

  function openNewForm() {
    if (activeTableInfo.table === 'DON_VI' || activeTableInfo.table === 'SAN_CHOI_TW' || activeTableInfo.table === 'LIEN_DOI') {
      if (!user.roles.some((r) => ['SUPER_ADMIN', 'CITY_ADMIN'].includes(r))) {
        onNotify('error', 'Chỉ Hội đồng Đội Thành phố hoặc Quản trị hệ thống mới có quyền thêm danh mục gốc.');
        return;
      }
    } else if (writableLienDois.length === 0) {
      onNotify('error', 'Chỉ khi tài khoản Liên đội đăng nhập mới có quyền điền số liệu của chính Liên đội mình.');
      return;
    }
    const defaultLD = writableLienDois[0]?.lienDoiId || db.LIEN_DOI[0]?.lienDoiId || '';
    const defaultSC =
      db.SAN_CHOI_TW.find(
        (sc) => sc.recordStatus === 'ACTIVE' && matchesRecordSchoolYear(sc.schoolYear, db.schoolYear)
      )?.sanChoiId ||
      db.SAN_CHOI_TW[0]?.sanChoiId ||
      'SC-01';
    setEditingRow(null);
    setFormState(buildDefaultForm(activeTableInfo.table, defaultLD, ldToDonViMap[defaultLD] || '', defaultSC));
    setFormOpen(true);
  }

  function openEditForm(row: Record<string, unknown>) {
    if (activeTableInfo.hasWorkflow && row.status === 'LOCKED') {
      onNotify('error', 'Bản ghi đã khóa số liệu. Hãy mở khóa có lý do trước khi chỉnh sửa.');
      return;
    }
    const next: Record<string, string | number | boolean> = {};
    Object.entries(row).forEach(([k, v]) => {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        next[k] = v;
      }
    });
    setEditingRow(row);
    setFormState(next);
    setFormOpen(true);
  }

  function handleSubmitForm(mode: 'DRAFT' | 'SUBMITTED') {
    const normalizedForm: Record<string, string | number | boolean> = { ...formState };
    for (const numKey of NUMERIC_FIELDS_BY_TABLE[activeTableInfo.table] || []) {
      const raw = normalizedForm[numKey];
      const parsed = raw === '' || raw === undefined || raw === null ? 0 : Number(raw);
      normalizedForm[numKey] = Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : 0;
    }
    if (activeTableInfo.table === 'HOAT_DONG' && normalizedForm.ngayBatDau) {
      if (!normalizedForm.ngayKetThuc || String(normalizedForm.ngayKetThuc) < String(normalizedForm.ngayBatDau)) {
        normalizedForm.ngayKetThuc = normalizedForm.ngayBatDau;
      }
    }

    const ldId = String(normalizedForm.lienDoiId || '');
    const dvId = String(normalizedForm.donViId || ldToDonViMap[ldId] || '');
    if (activeTableInfo.hasWorkflow && !ldId) {
      onNotify('error', 'Vui lòng chọn Liên đội báo cáo.');
      return;
    }
    // Validate domain rules
    if (activeTableInfo.table === 'TO_CHUC_DOI' && Number(normalizedForm.soChiDoiManh) > Number(normalizedForm.soChiDoi)) {
      onNotify('error', 'Lỗi kiểm tra dữ liệu: Số Chi đội mạnh không được lớn hơn tổng số Chi đội.');
      return;
    }
    if (activeTableInfo.table === 'REN_LUYEN') {
      if (Number(normalizedForm.soDoiVienHoanThanhRLDV) > Number(normalizedForm.tongDoiVienDangKyRLDV)) {
        onNotify('error', 'Số đội viên hoàn thành RLĐV không được lớn hơn số đăng ký.');
        return;
      }
      if (Number(normalizedForm.soNhiDongHoanThanhDuBi) > Number(normalizedForm.tongNhiDongDangKyDuBi)) {
        onNotify('error', 'Số nhi đồng hoàn thành Dự bị không được lớn hơn số đăng ký.');
        return;
      }
    }
    if (activeTableInfo.table === 'HO_TRO' && Number(normalizedForm.soThieuNhiDuocHoTro) > Number(normalizedForm.tongThieuNhiKhoKhanCanHoTro)) {
      onNotify('error', 'Số thiếu nhi được hỗ trợ không được lớn hơn số cần hỗ trợ.');
      return;
    }
    if (activeTableInfo.table === 'THAM_GIA_SAN_CHOI') {
      const code = String(normalizedForm.maHocSinhAnDanh || '').trim();
      if (!code || code.includes(' ')) {
        onNotify('error', 'Mã học sinh ẩn danh không được để trống và không chứa khoảng trắng (ví dụ: HS-A105).');
        return;
      }
    }
    if (activeTableInfo.table === 'HOAT_DONG') {
      if (!String(normalizedForm.tenHoatDong || '').trim()) {
        onNotify('error', 'Tên hoạt động là trường bắt buộc.');
        return;
      }
      if (Boolean(normalizedForm.coMinhChung)) {
        const url = String(normalizedForm.linkMinhChung || '').trim();
        if (!/^https?:\/\/\S+$/i.test(url)) {
          onNotify('error', 'Khi bật cờ có minh chứng, bắt buộc nhập đường dẫn http:// hoặc https:// hợp lệ.');
          return;
        }
      }
    }
    if (
      activeTableInfo.table === 'THAM_GIA' &&
      Number(normalizedForm.soThieuNhiThamGiaDinhKy) > Number(normalizedForm.tongSoThieuNhiLienDoi)
    ) {
      onNotify('error', 'Số thiếu nhi tham gia định kỳ không được lớn hơn tổng số thiếu nhi Liên đội.');
      return;
    }
    if (
      activeTableInfo.table === 'QUYEN_TRE_EM' &&
      Number(normalizedForm.soKienNghiDaGiaiQuyet) > Number(normalizedForm.soKienNghiTiepNhan)
    ) {
      onNotify('error', 'Số kiến nghị đã giải quyết không được lớn hơn số kiến nghị tiếp nhận.');
      return;
    }
    if (
      activeTableInfo.table === 'BAO_VE_TRE_EM' &&
      Number(normalizedForm.soVuViecDaChuyenXuLyDungHan) > Number(normalizedForm.soVuViecCanCanThiep)
    ) {
      onNotify('error', 'Số vụ việc đã chuyển xử lý đúng hạn không được lớn hơn số vụ việc cần can thiệp.');
      return;
    }
    if (activeTableInfo.table === 'DOI_MOI' && !String(normalizedForm.tenMoHinh || '').trim()) {
      onNotify('error', 'Tên mô hình đổi mới là trường bắt buộc.');
      return;
    }

    onSaveRecord(
      activeTableInfo.table,
      {
        ...editingRow,
        ...normalizedForm,
        donViId: dvId,
        schoolYear: db.schoolYear,
      },
      mode
    );
    setFormOpen(false);
  }

  function handleExportCsv() {
    if (filteredRows.length === 0) {
      onNotify('info', 'Không có dữ liệu để xuất.');
      return;
    }
    const headers = Object.keys(filteredRows[0]).filter((k) => k !== 'oldValueJson');
    const rows = filteredRows.map((r) => headers.map((h) => r[h] as string | number | boolean | null));
    exportCsv(`${activeTableInfo.table}_${db.schoolYear}.csv`, headers, rows);
    const displayTable = TABLE_DISPLAY_NAMES[activeTableInfo.table] || meta.title;
    onNotify('success', `Đã xuất ${filteredRows.length} dòng từ phân hệ ${displayTable}.`);
  }

  function renderColumns(row: Record<string, unknown>) {
    const ldName = row.lienDoiId ? lienDoiMap[String(row.lienDoiId)] || String(row.lienDoiId) : '';
    const dvName = row.donViId ? donViMap[String(row.donViId)] || String(row.donViId) : '';
    switch (activeTableInfo.table) {
      case 'LIEN_DOI':
        return (
          <>
            <td className="px-4 py-3 font-medium text-[#12263A]">
              {String(row.tenLienDoi)}
              <div className="text-xs text-[#576B80] mt-0.5">
                <span className="font-mono">{String(row.maLienDoi)}</span> ·{' '}
                {CAP_HOC_LABELS[String(row.capHoc)] || String(row.capHoc)}
              </div>
            </td>
            <td className="px-4 py-3 text-[#475B70]">{dvName}</td>
            <td className="px-4 py-3 text-[#475B70]">{String(row.giaoVienTPT || 'Chưa cập nhật')}</td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{Number(row.tongSoThieuNhi).toLocaleString('vi-VN')}</td>
            <td className="px-4 py-3 text-[13px] text-[#1B7A56] font-medium">
              {RECORD_STATUS_LABELS[String(row.recordStatus)] || String(row.recordStatus)}
            </td>
          </>
        );
      case 'DON_VI':
        return (
          <>
            <td className="px-4 py-3 font-medium text-[#12263A]">
              {String(row.tenDonVi)}
              <div className="text-xs font-mono text-[#576B80] mt-0.5">{String(row.maDonVi)}</div>
            </td>
            <td className="px-4 py-3 text-[#475B70]">
              {LOAI_DON_VI_LABELS[String(row.loaiDonVi)] || String(row.loaiDonVi)}
            </td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{String(row.soLienDoiKeHoach)}</td>
            <td className="px-4 py-3 text-[13px] text-[#475B70]">
              {row.sapNhapTuId ? `Từ ${donViMap[String(row.sapNhapTuId)] || String(row.sapNhapTuId)}` : '—'}
            </td>
            <td className="px-4 py-3 text-[13px] font-medium text-[#123B64]">
              {RECORD_STATUS_LABELS[String(row.recordStatus)] || String(row.recordStatus)}
            </td>
          </>
        );
      case 'TO_CHUC_DOI':
        return (
          <>
            <td className="px-4 py-3 font-medium text-[#12263A]">
              {ldName}
              <div className="text-xs text-[#576B80] mt-0.5">
                {KY_BAO_CAO_LABELS[String(row.kyBaoCao)] || String(row.kyBaoCao)} ·{' '}
                <span className="font-mono">{String(row.toChucId)}</span>
              </div>
            </td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{Number(row.soDoiVien).toLocaleString('vi-VN')}</td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{Number(row.soNhiDong).toLocaleString('vi-VN')}</td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{String(row.soChiDoiManh)}/{String(row.soChiDoi)}</td>
            <td className="px-4 py-3 text-[13px]">{row.gvtptDatChuanTrinhDo ? 'Đạt chuẩn' : 'Chưa đạt'}</td>
          </>
        );
      case 'HOAT_DONG':
        return (
          <>
            <td className="px-4 py-3 font-medium text-[#12263A] max-w-xs">
              <div className="truncate">{String(row.tenHoatDong)}</div>
              <div className="text-xs text-[#576B80] mt-0.5">{ldName} · {formatDateVN(row.ngayBatDau)}</div>
            </td>
            <td className="px-4 py-3 text-[13px] text-[#475B70]">
              {NHOM_HOAT_DONG_LABELS[String(row.nhomHoatDong)] || String(row.nhomHoatDong)}
            </td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{Number(row.soLuotThamGia).toLocaleString('vi-VN')}</td>
            <td className="px-4 py-3 text-[13px]">{row.coMinhChung ? 'Có minh chứng' : 'Thiếu minh chứng'}</td>
          </>
        );
      case 'THAM_GIA':
        return (
          <>
            <td className="px-4 py-3 font-medium text-[#12263A]">{ldName}</td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{Number(row.soThieuNhiThamGiaDinhKy).toLocaleString('vi-VN')}</td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{Number(row.tongSoThieuNhiLienDoi).toLocaleString('vi-VN')}</td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">
              {Number(row.tongSoThieuNhiLienDoi) > 0
                ? `${Math.round((Number(row.soThieuNhiThamGiaDinhKy) / Number(row.tongSoThieuNhiLienDoi)) * 1000) / 10}%`
                : '—'}
            </td>
          </>
        );
      case 'SAN_CHOI_TW':
        return (
          <>
            <td className="px-4 py-3 font-medium text-[#12263A]">
              {String(row.tenSanChoi)}
              <div className="text-xs font-mono text-[#576B80] mt-0.5">{String(row.maSanChoi)}</div>
            </td>
            <td className="px-4 py-3 text-[#475B70]">{String(row.donViToChuc)}</td>
            <td className="px-4 py-3 text-[13px] text-[#475B70]">
              {formatDateVN(row.tuNgay)} → {formatDateVN(row.denNgay)}
            </td>
            <td className="px-4 py-3 text-[13px] font-medium text-[#123B64]">Không lọc trùng chéo sân chơi</td>
          </>
        );
      case 'THAM_GIA_SAN_CHOI':
        return (
          <>
            <td className="px-4 py-3 font-mono text-[13px] font-semibold text-[#123B64]">
              {String(row.maHocSinhAnDanh)}
              {row.laHocSinhChuyenTruong ? <span className="ml-1.5 font-sans text-[#B45309]">(chuyển trường)</span> : null}
            </td>
            <td className="px-4 py-3 text-[13px] text-[#12263A]">
              <div className="font-medium">{sanChoiMap[String(row.sanChoiId)] || String(row.sanChoiId)}</div>
              <div className="text-xs text-[#576B80] mt-0.5">{String(row.vongThi)}</div>
            </td>
            <td className="px-4 py-3 text-[13px] text-[#475B70]">{ldName}</td>
            <td className="px-4 py-3 text-[13px] font-mono text-[#475B70]">{formatDateVN(row.ngayThamGia)}</td>
          </>
        );
      case 'REN_LUYEN':
        return (
          <>
            <td className="px-4 py-3 font-medium text-[#12263A]">{ldName}</td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{String(row.soDoiVienHoanThanhRLDV)}/{String(row.tongDoiVienDangKyRLDV)}</td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{String(row.soNhiDongHoanThanhDuBi)}/{String(row.tongNhiDongDangKyDuBi)}</td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{String(row.soChauNgoanBacHoCapLD)}</td>
          </>
        );
      case 'HO_TRO':
        return (
          <>
            <td className="px-4 py-3 font-medium text-[#12263A]">{ldName}</td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{String(row.soThieuNhiDuocHoTro)}/{String(row.tongThieuNhiKhoKhanCanHoTro)}</td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{Number(row.tongGiaTriHoTroVND).toLocaleString('vi-VN')} đ</td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{String(row.soCongTrinhMangNon)}</td>
          </>
        );
      case 'QUYEN_TRE_EM':
        return (
          <>
            <td className="px-4 py-3 font-medium text-[#12263A]">{ldName}</td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{String(row.soDienDanTreEm)}</td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{String(row.soKienNghiDaGiaiQuyet)}/{String(row.soKienNghiTiepNhan)}</td>
            <td className="px-4 py-3 text-[13px]">{row.coHoiDongTreEmHoacCLBQuyenTE ? 'Có CLB/HĐTE' : 'Chưa có'}</td>
          </>
        );
      case 'BAO_VE_TRE_EM':
        return (
          <>
            <td className="px-4 py-3 font-medium text-[#12263A]">{ldName}</td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">
              {Number(row.soChuyenDePhongChongXamHai) + Number(row.soChuyenDeAnToanMang) + Number(row.soChuyenDePhongChongDuoiNuoc)}
            </td>
            <td className="px-4 py-3 text-[13px]">{row.coKenhTiepNhanAnToan ? 'Có kênh an toàn' : 'Chưa có'}</td>
            <td className="px-4 py-3 text-right font-mono tabular-nums">{String(row.soVuViecDaChuyenXuLyDungHan)}/{String(row.soVuViecCanCanThiep)}</td>
          </>
        );
      case 'KIEM_TRA':
        return (
          <>
            <td className="px-4 py-3 font-medium text-[#12263A]">
              {ldName}
              <div className="text-xs text-[#576B80] mt-0.5">
                {formatDateVN(row.ngayKiemTra)} ·{' '}
                {LOAI_KIEM_TRA_LABELS[String(row.loaiKiemTra)] || String(row.loaiKiemTra)}
              </div>
            </td>
            <td className="px-4 py-3 text-[13px] text-[#475B70] max-w-xs truncate">{String(row.noiDungKiemTra)}</td>
            <td className="px-4 py-3 text-[13px]">{row.daKhacPhuc ? 'Đã khắc phục' : 'Đang theo dõi'}</td>
          </>
        );
      case 'DOI_MOI':
        return (
          <>
            <td className="px-4 py-3 font-medium text-[#12263A] max-w-xs">
              <div className="truncate">{String(row.tenMoHinh)}</div>
              <div className="text-xs text-[#576B80] mt-0.5">{ldName}</div>
            </td>
            <td className="px-4 py-3 text-[13px] text-[#475B70]">
              {LINH_VUC_DOI_MOI_LABELS[String(row.linhVuc)] || String(row.linhVuc)}
            </td>
            <td className="px-4 py-3 text-[13px]">{row.khaNangNhanRong ? 'Nhân rộng được' : 'Phạm vi cơ sở'}</td>
            <td className="px-4 py-3 text-[13px] font-medium text-[#123B64]">
              {CAP_CONG_NHAN_LABELS[String(row.daDuocCongNhanCap)] || String(row.daDuocCongNhanCap)}
            </td>
          </>
        );
      default:
        return null;
    }
  }

  function renderHeaders() {
    switch (activeTableInfo.table) {
      case 'LIEN_DOI': return ['Liên đội', 'Xã/Phường', 'GV TPT', 'Thiếu nhi', 'Trạng thái'];
      case 'DON_VI': return ['Đơn vị hành chính', 'Cấp', 'LĐ kế hoạch', 'Sáp nhập', 'Trạng thái'];
      case 'TO_CHUC_DOI': return ['Liên đội / Kỳ', 'Đội viên', 'Nhi đồng', 'Chi đội mạnh', 'GV TPT'];
      case 'HOAT_DONG': return ['Hoạt động', 'Nhóm', 'Lượt tham gia', 'Minh chứng'];
      case 'THAM_GIA': return ['Liên đội', 'Tham gia định kỳ', 'Tổng thiếu nhi', 'Tỷ lệ'];
      case 'SAN_CHOI_TW': return ['Sân chơi TW', 'Đơn vị tổ chức', 'Thời gian', 'Quy tắc 2.2'];
      case 'THAM_GIA_SAN_CHOI': return ['Mã HS (ẩn danh)', 'Sân chơi / Vòng', 'Liên đội', 'Ngày'];
      case 'REN_LUYEN': return ['Liên đội', 'Hoàn thành RLĐV', 'Dự bị đội viên', 'CNBH cấp LĐ'];
      case 'HO_TRO': return ['Liên đội', 'Được hỗ trợ', 'Tổng giá trị', 'Công trình MN'];
      case 'QUYEN_TRE_EM': return ['Liên đội', 'Diễn đàn TE', 'Kiến nghị giải quyết', 'CLB/HĐTE'];
      case 'BAO_VE_TRE_EM': return ['Liên đội', 'Số chuyên đề', 'Kênh an toàn', 'Xử lý vụ việc'];
      case 'KIEM_TRA': return ['Liên đội / Ngày', 'Nội dung kiểm tra', 'Khắc phục'];
      case 'DOI_MOI': return ['Tên mô hình', 'Lĩnh vực', 'Nhân rộng', 'Cấp công nhận'];
      default: return [];
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#123B64]">{meta.title}</h2>
          <p className="text-sm text-[#475B70] mt-1 max-w-3xl">{meta.guide}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium text-[#123B64] bg-white border border-[#DCE5F0] hover:bg-[#EAF3FC] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Xuất CSV
          </button>
          {!readOnly &&
            (['DON_VI', 'SAN_CHOI_TW', 'LIEN_DOI'].includes(activeTableInfo.table)
              ? user.roles.some((r) => ['SUPER_ADMIN', 'CITY_ADMIN'].includes(r))
              : writableLienDois.length > 0) && (
            <button
              onClick={openNewForm}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium text-white bg-[#1976D2] hover:bg-[#1565C0] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Thêm bản ghi mới
            </button>
          )}
        </div>
      </div>

      {/* Strict school-only data entry notice */}
      {!['DON_VI', 'SAN_CHOI_TW', 'LIEN_DOI'].includes(activeTableInfo.table) && writableLienDois.length === 0 && (
        <div className="bg-[#EAF3FC] border border-[#C8DDF3] rounded-lg px-4 py-2.5 flex items-start gap-2.5 text-[13px] text-[#123B64]">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#1976D2]" />
          <span>
            <strong>Chế độ chỉ xem / kiểm duyệt:</strong> Chỉ khi tài khoản Liên đội đăng nhập mới có quyền điền hoặc chỉnh sửa số liệu của đúng Liên đội mình.
          </span>
        </div>
      )}

      {/* Privacy Notice if applicable */}
      {meta.privacyNote && (
        <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-4 py-2.5 flex items-start gap-2.5 text-[13px] text-[#92400E]">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span><strong>Quy tắc bảo mật dữ liệu trẻ em:</strong> {meta.privacyNote}</span>
        </div>
      )}

      {/* Criterion 2.2 Live Deduplication Insight */}
      {moduleKey === 'san-choi' && (
        <div className="bg-[#EAF3FC] border border-[#C8DDF3] rounded-lg p-4 grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div>
            <div className="text-[13px] text-[#475B70]">Tổng dòng ghi nhận</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#123B64]">{playgroundDedupStats.rawCount}</div>
          </div>
          <div>
            <div className="text-[13px] text-[#475B70]">Đã loại trùng cùng sân chơi</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#B45309]">{playgroundDedupStats.duplicatesRemovedWithinSamePlayground}</div>
          </div>
          <div>
            <div className="text-[13px] text-[#475B70]">Tử số hợp lệ tiêu chí 2.2</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#1B7A56]">{playgroundDedupStats.dedupedCount}</div>
          </div>
          <div className="text-[13px] text-[#123B64] flex items-center gap-1.5">
            <Info className="w-4 h-4 shrink-0 text-[#1976D2]" />
            <span>01 học sinh thi 2 vòng cùng sân chơi tính 1 lượt; thi thêm sân chơi khác tính thành 2 lượt.</span>
          </div>
        </div>
      )}

      {/* Sub-tabs for dual-table modules */}
      {(moduleKey === 'don-vi' || moduleKey === 'san-choi' || moduleKey === 'quyen-bao-ve') && (
        <div className="inline-flex items-center gap-1 p-1 bg-[#EAF3FC] rounded-lg">
          <button
            onClick={() => setSubTab('primary')}
            className={`px-3 py-1.5 text-[13px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'primary' ? 'bg-white text-[#123B64] shadow-sm' : 'text-[#475B70] hover:text-[#123B64]'
            }`}
          >
            {moduleKey === 'don-vi'
              ? 'Liên đội / Trường học'
              : moduleKey === 'san-choi'
              ? 'Lượt tham gia sân chơi TW'
              : 'Quyền tham gia trẻ em'}
          </button>
          <button
            onClick={() => setSubTab('secondary')}
            className={`px-3 py-1.5 text-[13px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'secondary' ? 'bg-white text-[#123B64] shadow-sm' : 'text-[#475B70] hover:text-[#123B64]'
            }`}
          >
            {moduleKey === 'don-vi'
              ? 'Đơn vị xã / phường'
              : moduleKey === 'san-choi'
              ? 'Danh mục sân chơi TW'
              : 'Bảo vệ trẻ em (tổng hợp)'}
          </button>
        </div>
      )}

      {/* Filters Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-[#DCE5F0] rounded-lg p-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#576B80] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo Liên đội, mã bản ghi, nội dung..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-[#F5F8FC] border border-[#DCE5F0] rounded-md focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
          />
        </div>
        {activeTableInfo.hasWorkflow && (
          <div className="flex items-center gap-2 overflow-x-auto">
            {['ALL', 'DRAFT', 'SUBMITTED', 'NEED_REVISION', 'APPROVED', 'LOCKED'].map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-[13px] font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  statusFilter === st
                    ? 'bg-[#123B64] text-white'
                    : 'bg-[#F5F8FC] text-[#475B70] hover:bg-[#EAF3FC]'
                }`}
              >
                {st === 'ALL'
                  ? 'Tất cả'
                  : st === 'DRAFT'
                  ? 'Nháp'
                  : st === 'SUBMITTED'
                  ? 'Đã gửi'
                  : st === 'NEED_REVISION'
                  ? 'Bổ sung'
                  : st === 'APPROVED'
                  ? 'Đã duyệt'
                  : 'Đã khóa'}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Data Grid */}
      <div className="bg-white border border-[#DCE5F0] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#F5F8FC] text-[#475B70] text-[13px] font-semibold">
              <tr>
                {renderHeaders().map((h) => (
                  <th key={h} className="px-4 py-3 text-left whitespace-nowrap">
                    {h}
                  </th>
                ))}
                {activeTableInfo.hasWorkflow && <th className="px-4 py-3 text-left whitespace-nowrap">Trạng thái</th>}
                <th className="px-4 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAF0F7]">
              {filteredRows.map((row) => {
                const rowId = String(row[activeTableInfo.idField]);
                const dvId = String(row.donViId || ldToDonViMap[String(row.lienDoiId || '')] || '');
                const st = (row.status as WorkflowStatus) || 'DRAFT';
                const canEdit =
                  !readOnly &&
                  activeTableInfo.hasWorkflow &&
                  st !== 'LOCKED' &&
                  canWriteLienDoi(user, String(row.lienDoiId || ''), dvId);
                const canReview = !readOnly && activeTableInfo.hasWorkflow && canReviewOrApprove(user, dvId);
                const canLock = !readOnly && activeTableInfo.hasWorkflow && canLockOrUnlock(user);

                return (
                  <tr key={rowId} className="hover:bg-[#F8FBFF]">
                    {renderColumns(row)}
                    {activeTableInfo.hasWorkflow && (
                      <td className="px-4 py-3">
                        <WorkflowStatusText status={st} />
                        {row.reviewNote ? (
                          <div className="text-xs text-[#B45309] mt-0.5 max-w-[180px] truncate" title={String(row.reviewNote)}>
                            {String(row.reviewNote)}
                          </div>
                        ) : null}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {canEdit && (
                          <button
                            onClick={() => openEditForm(row)}
                            title="Sửa bản ghi"
                            className="p-1.5 text-[#475B70] hover:text-[#1565C0] hover:bg-[#EAF3FC] rounded cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        )}
                        {canEdit && (st === 'DRAFT' || st === 'NEED_REVISION') && (
                          <button
                            onClick={() =>
                              onTransitionStatus(activeTableInfo.table, activeTableInfo.idField, rowId, dvId, 'SUBMITTED')
                            }
                            title="Gửi duyệt"
                            className="p-1.5 text-[#1565C0] hover:bg-[#EAF3FC] rounded cursor-pointer"
                          >
                            <Send className="w-4 h-4" />
                          </button>
                        )}
                        {canReview && (st === 'SUBMITTED' || st === 'UNDER_REVIEW') && (
                          <>
                            <button
                              onClick={() =>
                                onTransitionStatus(activeTableInfo.table, activeTableInfo.idField, rowId, dvId, 'APPROVED')
                              }
                              title="Xác nhận đạt"
                              className="p-1.5 text-[#1B7A56] hover:bg-[#ECFDF5] rounded cursor-pointer"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => {
                                setReasonText('');
                                setRevisionModal({
                                  table: activeTableInfo.table,
                                  idField: activeTableInfo.idField,
                                  id: rowId,
                                  donViId: dvId,
                                  mode: 'REVISION',
                                });
                              }}
                              title="Yêu cầu bổ sung"
                              className="p-1.5 text-[#B45309] hover:bg-[#FFFBEB] rounded cursor-pointer"
                            >
                              <RotateCcw className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        {canLock && st === 'APPROVED' && (
                          <button
                            onClick={() =>
                              onTransitionStatus(activeTableInfo.table, activeTableInfo.idField, rowId, dvId, 'LOCKED')
                            }
                            title="Khóa số liệu"
                            className="p-1.5 text-[#123B64] hover:bg-[#EAF3FC] rounded cursor-pointer"
                          >
                            <Lock className="w-4 h-4" />
                          </button>
                        )}
                        {canLock && st === 'LOCKED' && (
                          <button
                            onClick={() => {
                              setReasonText('');
                              setRevisionModal({
                                table: activeTableInfo.table,
                                idField: activeTableInfo.idField,
                                id: rowId,
                                donViId: dvId,
                                mode: 'UNLOCK',
                              });
                            }}
                            title="Mở khóa có lý do"
                            className="p-1.5 text-[#C93B3B] hover:bg-[#FEF2F2] rounded cursor-pointer"
                          >
                            <Unlock className="w-4 h-4" />
                          </button>
                        )}
                        {!canEdit && !canReview && !canLock && (
                          <span className="text-xs text-[#576B80]">Chỉ xem</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={renderHeaders().length + 2} className="px-4 py-10 text-center text-sm text-[#475B70]">
                    Không có bản ghi phù hợp bộ lọc hiện tại.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 bg-[#F5F8FC] border-t border-[#DCE5F0] text-[13px] text-[#475B70] flex flex-wrap items-center justify-between gap-2">
          <span className="tabular-nums">Hiển thị {filteredRows.length} / {activeTableInfo.rows.length} bản ghi</span>
          <span className="text-xs text-[#576B80]">
            Phân hệ: {TABLE_DISPLAY_NAMES[activeTableInfo.table] || meta.title} · Năm học {db.schoolYear}
          </span>
        </div>
      </div>

      {/* Add / Edit Record Modal */}
      <Modal
        open={formOpen}
        title={
          editingRow
            ? `Chỉnh sửa thông tin — ${TABLE_DISPLAY_NAMES[activeTableInfo.table] || meta.title}`
            : `Thêm bản ghi mới — ${TABLE_DISPLAY_NAMES[activeTableInfo.table] || meta.title}`
        }
        subtitle={meta.guide}
        onClose={() => setFormOpen(false)}
      >
        <div className="space-y-4">
          {renderFormFields(activeTableInfo.table, formState, setFormState, writableLienDois, db)}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-4 border-t border-[#DCE5F0]">
            <button
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-[13px] font-medium text-[#475B70] hover:bg-[#F5F8FC] border border-[#DCE5F0] rounded-lg cursor-pointer"
            >
              Hủy
            </button>
            <button
              onClick={() => handleSubmitForm('DRAFT')}
              className="px-4 py-2 text-[13px] font-medium text-[#123B64] bg-[#EAF3FC] hover:bg-[#D6E8FA] rounded-lg cursor-pointer"
            >
              Lưu nháp
            </button>
            {activeTableInfo.hasWorkflow && (
              <button
                onClick={() => handleSubmitForm('SUBMITTED')}
                className="px-4 py-2 text-[13px] font-medium text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-lg cursor-pointer"
              >
                Gửi báo cáo
              </button>
            )}
          </div>
        </div>
      </Modal>

      {/* Revision / Unlock Reason Modal */}
      <Modal
        open={!!revisionModal}
        title={revisionModal?.mode === 'UNLOCK' ? 'Mở khóa số liệu đã khóa' : 'Yêu cầu bổ sung dữ liệu'}
        subtitle={
          revisionModal?.mode === 'UNLOCK'
            ? 'Mọi lần mở khóa đều bắt buộc nhập lý do rõ ràng (tối thiểu 10 ký tự) và được lưu vào Nhật ký kiểm toán hệ thống.'
            : 'Nhập nhận xét cụ thể để giáo viên Tổng phụ trách cập nhật lại số liệu.'
        }
        onClose={() => setRevisionModal(null)}
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <textarea
            value={reasonText}
            onChange={(e) => setReasonText(e.target.value)}
            rows={4}
            placeholder={
              revisionModal?.mode === 'UNLOCK'
                ? 'Ví dụ: Mở khóa theo công văn đính chính số ... của Hội đồng Đội TP.'
                : 'Ví dụ: Đề nghị bổ sung quyết định phân công GV TPT hoặc ảnh minh chứng.'
            }
            className="w-full p-3 text-sm border border-[#DCE5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
          />
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setRevisionModal(null)}
              className="px-4 py-2 text-[13px] font-medium text-[#475B70] border border-[#DCE5F0] rounded-lg cursor-pointer"
            >
              Hủy
            </button>
            <button
              onClick={() => {
                if (!revisionModal) return;
                if (revisionModal.mode === 'UNLOCK') {
                  onUnlockRecord(revisionModal.table, revisionModal.idField, revisionModal.id, reasonText);
                } else {
                  onTransitionStatus(
                    revisionModal.table,
                    revisionModal.idField,
                    revisionModal.id,
                    revisionModal.donViId,
                    'NEED_REVISION',
                    reasonText
                  );
                }
                setRevisionModal(null);
              }}
              className={`px-4 py-2 text-[13px] font-medium text-white rounded-lg cursor-pointer ${
                revisionModal?.mode === 'UNLOCK' ? 'bg-[#C93B3B] hover:bg-[#A82C2C]' : 'bg-[#B45309] hover:bg-[#92400E]'
              }`}
            >
              {revisionModal?.mode === 'UNLOCK' ? 'Xác nhận mở khóa' : 'Gửi yêu cầu bổ sung'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function buildDefaultForm(
  table: string,
  defaultLD: string,
  defaultDV: string,
  defaultSC = 'SC-01'
): Record<string, string | number | boolean> {
  const base = { lienDoiId: defaultLD, donViId: defaultDV, kyBaoCao: 'HK1' };
  const today = getTodayIso();
  switch (table) {
    case 'TO_CHUC_DOI':
      return { ...base, soChiDoi: 10, soChiDoiManh: 8, soLopNhiDong: 6, soDoiVien: 250, soNhiDong: 180, soDoiVienMoiKetNap: 20, coGVTPTChuyenTrach: true, gvtptDatChuanTrinhDo: true, coPhongDoi: true, coCoDoiTrongDoiDayDu: true };
    case 'HOAT_DONG':
      return { ...base, tenHoatDong: '', nhomHoatDong: 'GIAO_DUC_TRUYEN_THONG', capToChuc: 'LIEN_DOI', ngayBatDau: today, ngayKetThuc: today, soLuotThamGia: 150, coMinhChung: true, linkMinhChung: '', moTa: '' };
    case 'THAM_GIA':
      return { ...base, soThieuNhiThamGiaDinhKy: 400, tongSoThieuNhiLienDoi: 500, soLuotSinhHoatSao: 12, soLuotSinhHoatChiDoi: 12, soThieuNhiThamGiaKyNangSong: 380 };
    case 'THAM_GIA_SAN_CHOI':
      return { ...base, sanChoiId: defaultSC, maHocSinhAnDanh: 'HS-M001', vongThi: 'Vòng 1', soBuoiThamGia: 1, ngayThamGia: today, datGiaiCap: 'KHONG', laHocSinhChuyenTruong: false };
    case 'REN_LUYEN':
      return { ...base, tongDoiVienDangKyRLDV: 200, soDoiVienHoanThanhRLDV: 190, tongNhiDongDangKyDuBi: 150, soNhiDongHoanThanhDuBi: 140, soChuyenHieuDuocCap: 210, soChauNgoanBacHoCapLD: 180, soChauNgoanBacHoCapTP: 2, soDoiVienTieuBieu: 15 };
    case 'HO_TRO':
      return { ...base, tongThieuNhiKhoKhanCanHoTro: 20, soThieuNhiDuocHoTro: 20, soHocBongTraoTang: 10, tongGiaTriHoTroVND: 10000000, soCongTrinhMangNon: 1, soMoHinhGiupBanDenTruong: 1, soThieuNhiDuocChamSocSucKhoe: 300 };
    case 'QUYEN_TRE_EM':
      return { ...base, soDienDanTreEm: 1, soLuotTreEmThamGiaDienDan: 120, soKienNghiTiepNhan: 8, soKienNghiDaGiaiQuyet: 8, coHoiDongTreEmHoacCLBQuyenTE: true, soHoatDongTuyenTruyenLuatTE: 2 };
    case 'BAO_VE_TRE_EM':
      return { ...base, soChuyenDePhongChongXamHai: 1, soChuyenDeAnToanMang: 1, soChuyenDePhongChongDuoiNuoc: 1, soThieuNhiDuocTapHuanBaoVe: 400, coKenhTiepNhanAnToan: true, soVuViecCanCanThiep: 0, soVuViecDaChuyenXuLyDungHan: 0 };
    case 'KIEM_TRA':
      return { ...base, loaiKiemTra: 'DINH_KY', ngayKiemTra: today, doanKiemTra: 'Hội đồng Đội TP', noiDungKiemTra: '', daKhacPhuc: true };
    case 'DOI_MOI':
      return { ...base, tenMoHinh: '', linhVuc: 'CHUYEN_DOI_SO', tinhMoiSangTao: '', hieuQuaThucTien: '', khaNangNhanRong: true, daDuocCongNhanCap: 'CO_SO' };
    default:
      return base;
  }
}

function renderFormFields(
  table: string,
  state: Record<string, string | number | boolean>,
  setState: React.Dispatch<React.SetStateAction<Record<string, string | number | boolean>>>,
  writableLienDois: DatabaseState['LIEN_DOI'],
  db: DatabaseState
) {
  const inputCls = 'w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1976D2]';
  const set = (k: string, v: string | number | boolean) => setState((prev) => ({ ...prev, [k]: v }));

  const ldField = (
    <div>
      <label className="block text-[13px] font-medium text-[#123B64] mb-1">Liên đội báo cáo *</label>
      <select
        value={String(state.lienDoiId || '')}
        onChange={(e) => {
          const ld = db.LIEN_DOI.find((l) => l.lienDoiId === e.target.value);
          setState((prev) => ({ ...prev, lienDoiId: e.target.value, donViId: ld?.donViId || prev.donViId }));
        }}
        className={inputCls}
      >
        {writableLienDois.map((l) => (
          <option key={l.lienDoiId} value={l.lienDoiId}>
            {l.tenLienDoi} ({l.maLienDoi})
          </option>
        ))}
      </select>
    </div>
  );

  const numField = (label: string, key: string) => {
    const raw = state[key];
    const displayVal = raw === '' || raw === undefined || raw === null ? '' : String(raw);
    return (
      <div>
        <label className="block text-[13px] font-medium text-[#475B70] mb-1">{label}</label>
        <input
          type="number"
          min={0}
          inputMode="numeric"
          value={displayVal}
          onChange={(e) => {
            const v = e.target.value;
            if (v === '') {
              set(key, '');
              return;
            }
            const parsed = parseInt(v, 10);
            set(key, Number.isNaN(parsed) ? '' : Math.max(0, parsed));
          }}
          onBlur={() => {
            if (state[key] === '' || state[key] === undefined || state[key] === null) {
              set(key, 0);
            }
          }}
          placeholder="0"
          className={`${inputCls} font-mono tabular-nums`}
        />
      </div>
    );
  };

  const currencyField = (label: string, key: string) => {
    const raw = state[key];
    const displayVal =
      raw === '' || raw === undefined || raw === null
        ? ''
        : Number(raw).toLocaleString('vi-VN');
    return (
      <div>
        <label className="block text-[13px] font-medium text-[#475B70] mb-1">{label}</label>
        <div className="relative">
          <input
            type="text"
            inputMode="numeric"
            value={displayVal}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '');
              if (!digits) {
                set(key, '');
                return;
              }
              set(key, Number(digits));
            }}
            onBlur={() => {
              if (state[key] === '' || state[key] === undefined || state[key] === null) {
                set(key, 0);
              }
            }}
            placeholder="0"
            className={`${inputCls} pr-14 font-mono tabular-nums`}
          />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#576B80]">
            VNĐ
          </span>
        </div>
      </div>
    );
  };

  const dateField = (label: string, key: string) => (
    <div>
      <label className="block text-[13px] font-medium text-[#475B70] mb-1">{label}</label>
      <input
        type="date"
        value={String(state[key] ?? '')}
        onChange={(e) => set(key, e.target.value)}
        className={inputCls}
      />
    </div>
  );

  const boolField = (label: string, key: string) => (
    <label className="flex items-center gap-2 text-sm text-[#12263A] cursor-pointer">
      <input
        type="checkbox"
        checked={Boolean(state[key])}
        onChange={(e) => set(key, e.target.checked)}
        className="w-4 h-4 rounded border-[#DCE5F0] text-[#1976D2]"
      />
      <span>{label}</span>
    </label>
  );

  const txtField = (label: string, key: string, placeholder = '') => (
    <div>
      <label className="block text-[13px] font-medium text-[#475B70] mb-1">{label}</label>
      <input
        type="text"
        value={String(state[key] ?? '')}
        onChange={(e) => set(key, e.target.value)}
        placeholder={placeholder}
        className={inputCls}
      />
    </div>
  );

  switch (table) {
    case 'TO_CHUC_DOI':
      return (
        <div className="space-y-3">
          {ldField}
          <div className="grid grid-cols-2 gap-3">
            {numField('Tổng số Chi đội', 'soChiDoi')}
            {numField('Số Chi đội mạnh', 'soChiDoiManh')}
            {numField('Số đội viên', 'soDoiVien')}
            {numField('Số nhi đồng', 'soNhiDong')}
            {numField('Số lớp nhi đồng', 'soLopNhiDong')}
            {numField('Đội viên mới kết nạp', 'soDoiVienMoiKetNap')}
          </div>
          <div className="grid grid-cols-2 gap-2 pt-2">
            {boolField('GV TPT đạt chuẩn trình độ', 'gvtptDatChuanTrinhDo')}
            {boolField('GV TPT chuyên trách', 'coGVTPTChuyenTrach')}
            {boolField('Có phòng Đội', 'coPhongDoi')}
            {boolField('Đủ cờ Đội, trống Đội', 'coCoDoiTrongDoiDayDu')}
          </div>
        </div>
      );
    case 'HOAT_DONG':
      return (
        <div className="space-y-3">
          {ldField}
          {txtField('Tên hoạt động *', 'tenHoatDong', 'Ví dụ: Hội thi Nghi thức Đội cấp Liên đội')}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">Nhóm hoạt động</label>
              <select value={String(state.nhomHoatDong)} onChange={(e) => set('nhomHoatDong', e.target.value)} className={inputCls}>
                {Object.entries(NHOM_HOAT_DONG_LABELS).map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            {numField('Số lượt tham gia', 'soLuotThamGia')}
            {dateField('Ngày bắt đầu', 'ngayBatDau')}
            {txtField('Link minh chứng Drive', 'linkMinhChung', 'https://drive.google.com/...')}
          </div>
          {boolField('Đã đính kèm đầy đủ minh chứng', 'coMinhChung')}
        </div>
      );
    case 'THAM_GIA':
      return (
        <div className="space-y-3">
          {ldField}
          <div className="grid grid-cols-2 gap-3">
            {numField('Số thiếu nhi tham gia định kỳ', 'soThieuNhiThamGiaDinhKy')}
            {numField('Tổng số thiếu nhi Liên đội', 'tongSoThieuNhiLienDoi')}
            {numField('Số lượt sinh hoạt Sao', 'soLuotSinhHoatSao')}
            {numField('Số lượt sinh hoạt Chi đội', 'soLuotSinhHoatChiDoi')}
          </div>
        </div>
      );
    case 'THAM_GIA_SAN_CHOI':
      return (
        <div className="space-y-3">
          {ldField}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">Sân chơi Trung ương</label>
              <select value={String(state.sanChoiId)} onChange={(e) => set('sanChoiId', e.target.value)} className={inputCls}>
                {db.SAN_CHOI_TW.filter((sc) => matchesRecordSchoolYear(sc.schoolYear, db.schoolYear)).map((sc) => (
                  <option key={sc.sanChoiId} value={sc.sanChoiId}>{sc.tenSanChoi}</option>
                ))}
              </select>
            </div>
            {txtField('Mã học sinh ẩn danh *', 'maHocSinhAnDanh', 'HS-A105 (không nhập tên thật)')}
            {txtField('Vòng thi', 'vongThi', 'Vòng loại / Chung kết')}
            {dateField('Ngày tham gia', 'ngayThamGia')}
          </div>
          {boolField('Học sinh chuyển trường', 'laHocSinhChuyenTruong')}
        </div>
      );
    case 'REN_LUYEN':
      return (
        <div className="space-y-3">
          {ldField}
          <div className="grid grid-cols-2 gap-3">
            {numField('Đội viên đăng ký RLĐV', 'tongDoiVienDangKyRLDV')}
            {numField('Đội viên hoàn thành RLĐV', 'soDoiVienHoanThanhRLDV')}
            {numField('Nhi đồng đăng ký Dự bị', 'tongNhiDongDangKyDuBi')}
            {numField('Nhi đồng hoàn thành Dự bị', 'soNhiDongHoanThanhDuBi')}
            {numField('Cháu ngoan Bác Hồ cấp Liên đội', 'soChauNgoanBacHoCapLD')}
            {numField('Chuyên hiệu được cấp', 'soChuyenHieuDuocCap')}
          </div>
        </div>
      );
    case 'HO_TRO':
      return (
        <div className="space-y-3">
          {ldField}
          <div className="grid grid-cols-2 gap-3">
            {numField('Thiếu nhi khó khăn cần hỗ trợ', 'tongThieuNhiKhoKhanCanHoTro')}
            {numField('Thiếu nhi đã được hỗ trợ', 'soThieuNhiDuocHoTro')}
            {numField('Số học bổng trao tặng', 'soHocBongTraoTang')}
            {currencyField('Tổng giá trị hỗ trợ', 'tongGiaTriHoTroVND')}
            {numField('Số công trình măng non', 'soCongTrinhMangNon')}
            {numField('Số thiếu nhi chăm sóc sức khỏe', 'soThieuNhiDuocChamSocSucKhoe')}
          </div>
        </div>
      );
    case 'QUYEN_TRE_EM':
      return (
        <div className="space-y-3">
          {ldField}
          <div className="grid grid-cols-2 gap-3">
            {numField('Số diễn đàn trẻ em', 'soDienDanTreEm')}
            {numField('Số lượt trẻ em tham gia', 'soLuotTreEmThamGiaDienDan')}
            {numField('Số kiến nghị tiếp nhận', 'soKienNghiTiepNhan')}
            {numField('Số kiến nghị đã giải quyết', 'soKienNghiDaGiaiQuyet')}
          </div>
          {boolField('Có Hội đồng trẻ em hoặc CLB Quyền trẻ em', 'coHoiDongTreEmHoacCLBQuyenTE')}
        </div>
      );
    case 'BAO_VE_TRE_EM':
      return (
        <div className="space-y-3">
          {ldField}
          <div className="grid grid-cols-2 gap-3">
            {numField('Chuyên đề phòng chống xâm hại', 'soChuyenDePhongChongXamHai')}
            {numField('Chuyên đề an toàn mạng', 'soChuyenDeAnToanMang')}
            {numField('Chuyên đề phòng chống đuối nước', 'soChuyenDePhongChongDuoiNuoc')}
            {numField('Số vụ việc cần can thiệp (ẩn danh)', 'soVuViecCanCanThiep')}
            {numField('Số vụ việc chuyển xử lý đúng hạn', 'soVuViecDaChuyenXuLyDungHan')}
          </div>
          {boolField('Có kênh tiếp nhận an toàn, bảo mật', 'coKenhTiepNhanAnToan')}
        </div>
      );
    case 'KIEM_TRA':
      return (
        <div className="space-y-3">
          {ldField}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">Hình thức kiểm tra</label>
              <select value={String(state.loaiKiemTra || 'DINH_KY')} onChange={(e) => set('loaiKiemTra', e.target.value)} className={inputCls}>
                {Object.entries(LOAI_KIEM_TRA_LABELS).map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            {dateField('Ngày kiểm tra', 'ngayKiemTra')}
          </div>
          {txtField('Đoàn kiểm tra', 'doanKiemTra')}
          {txtField('Nội dung kiểm tra', 'noiDungKiemTra')}
          {boolField('Đã khắc phục hạn chế sau kiểm tra', 'daKhacPhuc')}
        </div>
      );
    case 'DOI_MOI':
      return (
        <div className="space-y-3">
          {ldField}
          {txtField('Tên mô hình đổi mới *', 'tenMoHinh')}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">Lĩnh vực</label>
              <select value={String(state.linhVuc)} onChange={(e) => set('linhVuc', e.target.value)} className={inputCls}>
                {Object.entries(LINH_VUC_DOI_MOI_LABELS).map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">Cấp công nhận</label>
              <select
                value={String(state.daDuocCongNhanCap || 'CO_SO')}
                onChange={(e) => set('daDuocCongNhanCap', e.target.value)}
                className={inputCls}
              >
                {Object.entries(CAP_CONG_NHAN_LABELS)
                  .filter(([code]) => code !== 'CHUA')
                  .map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
              </select>
            </div>
          </div>
          {txtField('Hiệu quả thực tiễn', 'hieuQuaThucTien')}
          {boolField('Có khả năng nhân rộng toàn thành phố', 'khaNangNhanRong')}
        </div>
      );
    default:
      return (
        <div className="text-sm text-[#475B70]">
          Vui lòng quản lý danh mục đơn vị trực tiếp tại phân hệ Danh mục đơn vị &amp; Liên đội.
        </div>
      );
  }
}
