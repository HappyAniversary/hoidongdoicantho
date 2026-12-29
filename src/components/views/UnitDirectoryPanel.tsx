import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Building2,
  School,
  Plus,
  Upload,
  Download,
  CheckCircle2,
  Clock,
  Search,
  Info,
  AlertTriangle,
} from 'lucide-react';
import { DatabaseState, DonVi, LienDoi, UserAccount } from '../../types/schema';
import { isCityLevel } from '../../services/authService';
import { exportCsv } from '../../services/exportService';
import { Modal } from '../SharedUI';

const TARGET_WARDS = 103;
const TARGET_SCHOOLS = 239;
const PENDING_TAG = '[TU_KHAI_BAO_CHO_DUYET]';

export interface ParsedDirectoryRow {
  maDonVi: string;
  tenDonVi: string;
  loaiDonVi: 'PHUONG' | 'XA';
  maLienDoi: string;
  tenLienDoi: string;
  tenTruong: string;
  capHoc: 'TIEU_HOC' | 'THCS' | 'LIEN_CAP';
  giaoVienTPT: string;
  emailTPT: string;
  tongSoThieuNhi: number;
}

function normalizeHeader(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function slugCode(prefix: string, name: string): string {
  const clean = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '')
    .toUpperCase()
    .slice(0, 10);
  return `${prefix}-${clean || Date.now().toString(36).toUpperCase().slice(-6)}`;
}

function detectWardType(name: string, raw?: string): 'PHUONG' | 'XA' {
  const r = normalizeHeader(raw || '');
  if (r.includes('xa')) return 'XA';
  if (r.includes('phuong')) return 'PHUONG';
  const n = normalizeHeader(name);
  if (n.startsWith('xa')) return 'XA';
  return 'PHUONG';
}

function detectSchoolLevel(tenLienDoi: string, raw?: string): 'TIEU_HOC' | 'THCS' | 'LIEN_CAP' {
  const s = normalizeHeader(`${raw || ''} ${tenLienDoi}`);
  if (s.includes('liencap') || (s.includes('th') && s.includes('thcs') && s.includes('tht'))) return 'LIEN_CAP';
  if (s.includes('thvathcs') || s.includes('ththcs')) return 'LIEN_CAP';
  if (s.includes('thcs') || s.includes('trunghoccoso')) return 'THCS';
  return 'TIEU_HOC';
}

function parseMatrixRows(matrix: unknown[][]): ParsedDirectoryRow[] {
  if (!matrix || matrix.length === 0) return [];
  const headerIdx = matrix.findIndex((row) =>
    row.some((c) => {
      const h = normalizeHeader(String(c ?? ''));
      return h.includes('liendoi') || h.includes('tentruong') || h.includes('xaphuong') || h.includes('tendonvi');
    })
  );
  const hasHeader = headerIdx >= 0;
  const headers = hasHeader ? matrix[headerIdx].map((c) => normalizeHeader(String(c ?? ''))) : [];
  const dataRows = hasHeader ? matrix.slice(headerIdx + 1) : matrix;

  const findCol = (keys: string[], fallback: number): number => {
    if (!hasHeader) return fallback;
    const idx = headers.findIndex((h) => keys.some((k) => h.includes(k)));
    return idx >= 0 ? idx : -1;
  };

  const cTenDv = findCol(['tenxaphuong', 'xaphuong', 'tendonvi', 'donvi', 'phuongxa'], 1);
  const cMaDv = findCol(['madonvi', 'maxp', 'maxaphuong'], 0);
  const cLoaiDv = findCol(['loaidonvi', 'loai'], -1);
  const cTenLd = findCol(['tenliendoi', 'liendoi'], 2);
  const cMaLd = findCol(['maliendoi', 'mald'], -1);
  const cTruong = findCol(['tentruong', 'truong'], 3);
  const cCapHoc = findCol(['caphoc', 'cap'], 4);
  const cGv = findCol(['giaovientpt', 'gvtpt', 'tpt', 'tongphutrach'], 5);
  const cEmail = findCol(['email'], 6);
  const cTongTn = findCol(['tongsothieu', 'thieunhi', 'sothieunhi', 'hocsinh'], 7);

  const parsed: ParsedDirectoryRow[] = [];
  for (const row of dataRows) {
    if (!row || row.every((c) => String(c ?? '').trim() === '')) continue;
    const get = (i: number) => (i >= 0 && i < row.length ? String(row[i] ?? '').trim() : '');
    const tenDonVi = get(cTenDv) || get(cMaDv);
    const tenLienDoi = get(cTenLd) || get(cTruong);
    if (!tenDonVi || !tenLienDoi) continue;
    const tenTruong = get(cTruong) || tenLienDoi;
    const rawNum = Number(String(get(cTongTn)).replace(/[^0-9]/g, ''));
    parsed.push({
      maDonVi: get(cMaDv) || slugCode('XP', tenDonVi),
      tenDonVi,
      loaiDonVi: detectWardType(tenDonVi, get(cLoaiDv)),
      maLienDoi: get(cMaLd) || slugCode('LD', tenLienDoi),
      tenLienDoi,
      tenTruong,
      capHoc: detectSchoolLevel(tenLienDoi, get(cCapHoc)),
      giaoVienTPT: get(cGv),
      emailTPT: get(cEmail),
      tongSoThieuNhi: Number.isFinite(rawNum) ? rawNum : 0,
    });
  }
  return parsed;
}

export function UnitDirectoryPanel({
  db,
  user,
  readOnly = false,
  onSaveDonVi,
  onSaveLienDoi,
  onApproveUnit,
  onBatchImportDirectory,
  onNotify,
}: {
  db: DatabaseState;
  user: UserAccount;
  readOnly?: boolean;
  onSaveDonVi: (dv: Partial<DonVi> & { tenDonVi: string; loaiDonVi: 'PHUONG' | 'XA' }, isSelfDeclared: boolean) => void;
  onSaveLienDoi: (ld: Partial<LienDoi> & { tenLienDoi: string; tenTruong: string; donViId: string; capHoc: 'TIEU_HOC' | 'THCS' | 'LIEN_CAP' }, isSelfDeclared: boolean) => void;
  onApproveUnit: (kind: 'DON_VI' | 'LIEN_DOI', id: string) => void;
  onBatchImportDirectory: (rows: ParsedDirectoryRow[], replaceMode: boolean) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const isCity = isCityLevel(user);
  const isAuditorOnly = user.roles.length === 1 && user.roles[0] === 'AUDITOR';

  const [tab, setTab] = useState<'stats' | 'schools' | 'wards' | 'pending'>('stats');
  const [search, setSearch] = useState('');
  const [wardFilter, setWardFilter] = useState('ALL');
  const [levelFilter, setLevelFilter] = useState('ALL');

  // Self-create / Add modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [createKind, setCreateKind] = useState<'LIEN_DOI' | 'DON_VI'>('LIEN_DOI');
  const [dvForm, setDvForm] = useState<{
    maDonVi: string;
    tenDonVi: string;
    loaiDonVi: 'PHUONG' | 'XA';
    nguoiPhuTrach: string;
    emailLienHe: string;
    soLienDoiKeHoach: number | '';
    ghiChu: string;
  }>({
    maDonVi: '',
    tenDonVi: '',
    loaiDonVi: 'PHUONG',
    nguoiPhuTrach: '',
    emailLienHe: '',
    soLienDoiKeHoach: 1,
    ghiChu: '',
  });
  const [ldForm, setLdForm] = useState<{
    maLienDoi: string;
    donViId: string;
    tenLienDoi: string;
    tenTruong: string;
    capHoc: 'TIEU_HOC' | 'THCS' | 'LIEN_CAP';
    giaoVienTPT: string;
    emailTPT: string;
    tongSoThieuNhi: number | '';
    soChiDoi: number | '';
    ghiChu: string;
  }>({
    maLienDoi: '',
    donViId: '',
    tenLienDoi: '',
    tenTruong: '',
    capHoc: 'TIEU_HOC',
    giaoVienTPT: '',
    emailTPT: '',
    tongSoThieuNhi: 0,
    soChiDoi: 0,
    ghiChu: '',
  });

  // Bulk import modal state
  const [importOpen, setImportOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [previewRows, setPreviewRows] = useState<ParsedDirectoryRow[]>([]);
  const [replaceDemo, setReplaceDemo] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const wards = useMemo(
    () => db.DON_VI.filter((d) => d.loaiDonVi !== 'THANH_PHO' && d.recordStatus !== 'ARCHIVED'),
    [db.DON_VI]
  );
  const activeWards = useMemo(() => wards.filter((d) => d.recordStatus === 'ACTIVE'), [wards]);
  const pendingWards = useMemo(
    () => wards.filter((d) => d.recordStatus === 'INACTIVE' && (d.ghiChu || '').includes(PENDING_TAG)),
    [wards]
  );

  const schools = useMemo(
    () => db.LIEN_DOI.filter((l) => l.recordStatus !== 'ARCHIVED'),
    [db.LIEN_DOI]
  );
  const activeSchools = useMemo(() => schools.filter((l) => l.recordStatus === 'ACTIVE'), [schools]);
  const pendingSchools = useMemo(
    () => schools.filter((l) => l.recordStatus === 'INACTIVE' && !l.sapNhapTuLienDoiId),
    [schools]
  );

  const donViMap = useMemo(() => {
    const m: Record<string, string> = {};
    db.DON_VI.forEach((d) => {
      m[d.donViId] = d.tenDonVi;
    });
    return m;
  }, [db.DON_VI]);

  const wardStats = useMemo(() => {
    const byDv: Record<string, { total: number; th: number; thcs: number; lc: number; children: number; pending: number }> = {};
    schools.forEach((l) => {
      if (!byDv[l.donViId]) byDv[l.donViId] = { total: 0, th: 0, thcs: 0, lc: 0, children: 0, pending: 0 };
      if (l.recordStatus === 'ACTIVE') {
        byDv[l.donViId].total += 1;
        if (l.capHoc === 'TIEU_HOC') byDv[l.donViId].th += 1;
        else if (l.capHoc === 'THCS') byDv[l.donViId].thcs += 1;
        else byDv[l.donViId].lc += 1;
        byDv[l.donViId].children += l.tongSoThieuNhi || 0;
      } else if (l.recordStatus === 'INACTIVE') {
        byDv[l.donViId].pending += 1;
      }
    });
    return wards.map((dv) => ({
      dv,
      stat: byDv[dv.donViId] || { total: 0, th: 0, thcs: 0, lc: 0, children: 0, pending: 0 },
    }));
  }, [wards, schools]);

  const levelCounts = useMemo(() => {
    let th = 0;
    let thcs = 0;
    let lc = 0;
    activeSchools.forEach((l) => {
      if (l.capHoc === 'TIEU_HOC') th += 1;
      else if (l.capHoc === 'THCS') thcs += 1;
      else lc += 1;
    });
    return { th, thcs, lc };
  }, [activeSchools]);

  const filteredWardStats = useMemo(() => {
    const q = search.trim().toLowerCase();
    return wardStats.filter(({ dv }) => {
      if (wardFilter !== 'ALL' && dv.donViId !== wardFilter) return false;
      if (!q) return true;
      return dv.tenDonVi.toLowerCase().includes(q) || dv.maDonVi.toLowerCase().includes(q);
    });
  }, [wardStats, search, wardFilter]);

  const filteredSchools = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeSchools.filter((l) => {
      if (wardFilter !== 'ALL' && l.donViId !== wardFilter) return false;
      if (levelFilter !== 'ALL' && l.capHoc !== levelFilter) return false;
      if (!q) return true;
      return (
        l.tenLienDoi.toLowerCase().includes(q) ||
        l.tenTruong.toLowerCase().includes(q) ||
        l.maLienDoi.toLowerCase().includes(q) ||
        (donViMap[l.donViId] || '').toLowerCase().includes(q)
      );
    });
  }, [activeSchools, search, wardFilter, levelFilter, donViMap]);

  function openCreate(kind: 'LIEN_DOI' | 'DON_VI') {
    if (isAuditorOnly) {
      onNotify('error', 'Cán bộ kiểm tra (AUDITOR) chỉ có quyền xem, không tạo đơn vị mới.');
      return;
    }
    setCreateKind(kind);
    if (kind === 'LIEN_DOI' && !ldForm.donViId && activeWards[0]) {
      setLdForm((s) => ({ ...s, donViId: activeWards[0].donViId }));
    }
    setCreateOpen(true);
  }

  function handleSubmitCreate(e: React.FormEvent) {
    e.preventDefault();
    if (createKind === 'DON_VI') {
      if (!dvForm.tenDonVi.trim()) {
        onNotify('error', 'Vui lòng nhập tên xã / phường phát sinh.');
        return;
      }
      onSaveDonVi(
        {
          maDonVi: dvForm.maDonVi.trim() || slugCode('XP', dvForm.tenDonVi),
          tenDonVi: dvForm.tenDonVi.trim(),
          loaiDonVi: dvForm.loaiDonVi,
          nguoiPhuTrach: dvForm.nguoiPhuTrach.trim(),
          emailLienHe: dvForm.emailLienHe.trim(),
          soLienDoiKeHoach: Math.max(0, Number(dvForm.soLienDoiKeHoach) || 0),
          ghiChu: dvForm.ghiChu.trim(),
        },
        !isCity
      );
      setDvForm({ maDonVi: '', tenDonVi: '', loaiDonVi: 'PHUONG', nguoiPhuTrach: '', emailLienHe: '', soLienDoiKeHoach: 1, ghiChu: '' });
      setCreateOpen(false);
    } else {
      if (!ldForm.tenLienDoi.trim() || !ldForm.donViId) {
        onNotify('error', 'Vui lòng chọn xã/phường và nhập tên Liên đội.');
        return;
      }
      onSaveLienDoi(
        {
          maLienDoi: ldForm.maLienDoi.trim() || slugCode('LD', ldForm.tenLienDoi),
          donViId: ldForm.donViId,
          tenLienDoi: ldForm.tenLienDoi.trim(),
          tenTruong: ldForm.tenTruong.trim() || ldForm.tenLienDoi.trim(),
          capHoc: ldForm.capHoc,
          giaoVienTPT: ldForm.giaoVienTPT.trim(),
          emailTPT: ldForm.emailTPT.trim(),
          tongSoThieuNhi: Math.max(0, Number(ldForm.tongSoThieuNhi) || 0),
          soChiDoi: Math.max(0, Number(ldForm.soChiDoi) || 0),
        },
        !isCity
      );
      setLdForm({
        maLienDoi: '',
        donViId: activeWards[0]?.donViId || '',
        tenLienDoi: '',
        tenTruong: '',
        capHoc: 'TIEU_HOC',
        giaoVienTPT: '',
        emailTPT: '',
        tongSoThieuNhi: 0,
        soChiDoi: 0,
        ghiChu: '',
      });
      setCreateOpen(false);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = new Uint8Array(ev.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' }) as unknown[][];
        const rows = parseMatrixRows(matrix);
        setPreviewRows(rows);
        if (rows.length === 0) {
          onNotify('error', 'Không nhận diện được dòng dữ liệu hợp lệ. Hãy kiểm tra các cột Tên xã/phường và Tên Liên đội.');
        } else {
          onNotify('info', `Đã đọc thử ${rows.length} Liên đội từ tệp "${file.name}". Kiểm tra trước khi nhấn Lưu.`);
        }
      } catch (err) {
        onNotify('error', `Không thể đọc tệp Excel/CSV: ${err instanceof Error ? err.message : String(err)}`);
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  }

  function handleParsePaste() {
    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      onNotify('error', 'Chưa dán nội dung nào.');
      return;
    }
    const matrix = lines.map((line) => line.split(/\t|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((c) => c.replace(/^"|"$/g, '').trim()));
    const rows = parseMatrixRows(matrix);
    setPreviewRows(rows);
    if (rows.length === 0) {
      onNotify('error', 'Không tách được dữ liệu hợp lệ. Cần tối thiểu cột Mã XP, Tên xã/phường, Tên Liên đội.');
    }
  }

  function handleDownloadTemplate() {
    exportCsv(
      'MauDanhMuc_103XaPhuong_239LienDoi_CanTho_2026_2027.csv',
      ['maDonVi', 'tenDonVi', 'tenLienDoi', 'tenTruong', 'capHoc', 'giaoVienTPT', 'emailTPT', 'tongSoThieuNhi'],
      [
        ['XP-MAU01', 'Phường (điền tên thật)', 'Liên đội TH (điền tên thật)', 'Trường TH (điền tên thật)', 'TIEU_HOC', '', '', 0],
        ['XP-MAU02', 'Xã (điền tên thật)', 'Liên đội THCS (điền tên thật)', 'Trường THCS (điền tên thật)', 'THCS', '', '', 0],
      ]
    );
    onNotify('success', 'Đã tải tệp mẫu CSV chuẩn (103 xã/phường — 239 Liên đội).');
  }

  function handleExportDirectory() {
    exportCsv(
      `DanhMuc_LienDoi_CanTho_${db.schoolYear}.csv`,
      ['maDonVi', 'tenDonVi', 'loaiDonVi', 'maLienDoi', 'tenLienDoi', 'tenTruong', 'capHoc', 'giaoVienTPT', 'tongSoThieuNhi', 'recordStatus'],
      schools.map((l) => {
        const dv = db.DON_VI.find((d) => d.donViId === l.donViId);
        return [
          dv?.maDonVi || l.donViId,
          dv?.tenDonVi || l.donViId,
          dv?.loaiDonVi || '',
          l.maLienDoi,
          l.tenLienDoi,
          l.tenTruong,
          l.capHoc,
          l.giaoVienTPT,
          l.tongSoThieuNhi,
          l.recordStatus,
        ];
      })
    );
    onNotify('success', `Đã xuất danh mục ${schools.length} Liên đội.`);
  }

  const wardPct = Math.min(100, Math.round((activeWards.length / TARGET_WARDS) * 100));
  const schoolPct = Math.min(100, Math.round((activeSchools.length / TARGET_SCHOOLS) * 100));
  const pendingTotal = pendingWards.length + pendingSchools.length;

  const previewWardCount = new Set(previewRows.map((r) => normalizeHeader(r.tenDonVi))).size;
  const inputCls =
    'w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg bg-white text-[#12263A] focus:outline-none focus:ring-2 focus:ring-[#1976D2]';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#123B64]">
            4. Danh mục thống kê 103 xã, phường &amp; 239 Liên đội
          </h2>
          <p className="text-sm text-[#475B70] mt-1 max-w-3xl">
            Quản lý tập trung toàn bộ danh mục đơn vị hành chính và Liên đội năm học {db.schoolYear}. Hỗ trợ nhập hàng loạt từ tệp Excel/CSV chính thức và tự tạo khai báo đối với các đơn vị phát sinh.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportDirectory}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium text-[#123B64] bg-white border border-[#DCE5F0] hover:bg-[#EAF3FC] rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Xuất danh mục
          </button>
          {!readOnly && isCity && (
            <button
              type="button"
              onClick={() => {
                setPreviewRows([]);
                setPasteText('');
                setImportOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium text-[#123B64] bg-[#EAF3FC] border border-[#C8DDF3] hover:bg-[#DCEAF9] rounded-lg cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" /> Nhập Excel/CSV (103/239)
            </button>
          )}
          {!readOnly && !isAuditorOnly && (
            <button
              type="button"
              onClick={() => openCreate('LIEN_DOI')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium text-white bg-[#1976D2] hover:bg-[#1565C0] rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Tự tạo đơn vị phát sinh
            </button>
          )}
        </div>
      </div>

      {/* Notice when official 103/239 file has not been loaded yet vs verified */}
      {activeWards.length < TARGET_WARDS || activeSchools.length < TARGET_SCHOOLS ? (
        <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-4 py-3 flex items-start gap-2.5 text-[13px] text-[#92400E]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div>
              <strong>Chưa đủ danh sách chính thức 103 xã/phường &amp; 239 Liên đội</strong> (hiện có{' '}
              <strong>{activeWards.length}/{TARGET_WARDS}</strong> xã/phường và{' '}
              <strong>{activeSchools.length}/{TARGET_SCHOOLS}</strong> Liên đội).
            </div>
            <div>
              Hệ thống tuyệt đối không tự bịa tên đơn vị. Hãy nhấn <strong>Nhập Excel/CSV (103/239)</strong> hoặc gửi tệp đính kèm / dán danh sách thật để nạp đầy đủ, hoặc dùng mục <strong>Tự tạo đơn vị phát sinh</strong> để bổ sung lẻ.
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-lg px-4 py-3 flex items-start gap-2.5 text-[13px] text-[#065F46]">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>Đã nạp danh mục chính thức từ THONG KE LIEN DOI.pdf:</strong>{' '}
            <strong>{activeWards.length}</strong> xã/phường (
            {activeWards.filter((d) => d.loaiDonVi === 'PHUONG').length} phường,{' '}
            {activeWards.filter((d) => d.loaiDonVi === 'XA').length} xã) và{' '}
            <strong>{activeSchools.length}</strong> Liên đội ({levelCounts.th} Tiểu học, {levelCounts.thcs} THCS, {levelCounts.lc} Liên cấp).
            Số liệu học sinh, đội viên và GV TPT đang để trống để các đơn vị cập nhật thực tế.
          </div>
        </div>
      )}

      {/* KPI Statistics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#DCE5F0] rounded-xl p-4">
          <div className="flex items-center justify-between text-[13px] font-medium text-[#475B70]">
            <span>Xã / phường đang hoạt động</span>
            <Building2 className="w-4 h-4 text-[#1976D2]" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#123B64]">{activeWards.length}</span>
            <span className="text-sm text-[#576B80] font-mono">/ {TARGET_WARDS}</span>
          </div>
          <div className="mt-2.5 h-1.5 bg-[#EAF3FC] rounded-full overflow-hidden">
            <div className="h-full bg-[#1976D2] rounded-full transition-all" style={{ width: `${wardPct}%` }} />
          </div>
          <div className="mt-1.5 text-xs text-[#576B80]">
            {activeWards.filter((d) => d.loaiDonVi === 'PHUONG').length} phường · {activeWards.filter((d) => d.loaiDonVi === 'XA').length} xã
            {activeWards.length < TARGET_WARDS ? ` (thiếu ${TARGET_WARDS - activeWards.length})` : ''}
          </div>
        </div>

        <div className="bg-white border border-[#DCE5F0] rounded-xl p-4">
          <div className="flex items-center justify-between text-[13px] font-medium text-[#475B70]">
            <span>Liên đội đang hoạt động</span>
            <School className="w-4 h-4 text-[#1B7A56]" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#123B64]">{activeSchools.length}</span>
            <span className="text-sm text-[#576B80] font-mono">/ {TARGET_SCHOOLS}</span>
          </div>
          <div className="mt-2.5 h-1.5 bg-[#EAF3FC] rounded-full overflow-hidden">
            <div className="h-full bg-[#24966B] rounded-full transition-all" style={{ width: `${schoolPct}%` }} />
          </div>
          <div className="mt-1.5 text-xs text-[#576B80]">
            {activeSchools.length >= TARGET_SCHOOLS ? 'Đã nạp đủ chỉ tiêu' : `Còn thiếu ${TARGET_SCHOOLS - activeSchools.length} Liên đội`}
          </div>
        </div>

        <div className="bg-white border border-[#DCE5F0] rounded-xl p-4">
          <div className="flex items-center justify-between text-[13px] font-medium text-[#475B70]">
            <span>Cơ cấu theo cấp học</span>
            <Info className="w-4 h-4 text-[#123B64]" />
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 text-center">
            <div className="bg-[#F5F8FC] rounded-lg py-1.5">
              <div className="text-base font-bold font-mono tabular-nums text-[#123B64]">{levelCounts.th}</div>
              <div className="text-xs font-medium text-[#475B70]">Tiểu học</div>
            </div>
            <div className="bg-[#F5F8FC] rounded-lg py-1.5">
              <div className="text-base font-bold font-mono tabular-nums text-[#123B64]">{levelCounts.thcs}</div>
              <div className="text-xs font-medium text-[#475B70]">THCS</div>
            </div>
            <div className="bg-[#F5F8FC] rounded-lg py-1.5">
              <div className="text-base font-bold font-mono tabular-nums text-[#123B64]">{levelCounts.lc}</div>
              <div className="text-xs font-medium text-[#475B70]">Liên cấp</div>
            </div>
          </div>
        </div>

        <div className="bg-white border border-[#DCE5F0] rounded-xl p-4">
          <div className="flex items-center justify-between text-[13px] font-medium text-[#475B70]">
            <span>Phát sinh chờ TP duyệt</span>
            <Clock className="w-4 h-4 text-[#B45309]" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#B45309]">{pendingTotal}</span>
            <span className="text-[13px] text-[#475B70]">đơn vị tự khai</span>
          </div>
          <div className="mt-2 text-xs text-[#576B80]">
            {pendingWards.length} xã/phường · {pendingSchools.length} Liên đội (chưa tính vào mẫu 1.1)
          </div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EAF3FC] rounded-lg w-fit">
        {[
          { id: 'stats', label: `Thống kê theo xã/phường (${wards.length})` },
          { id: 'schools', label: `Danh sách Liên đội (${activeSchools.length})` },
          { id: 'wards', label: `Danh mục xã/phường (${wards.length})` },
          { id: 'pending', label: `Tự khai phát sinh (${pendingTotal})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3 py-1.5 text-[13px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === t.id ? 'bg-white text-[#123B64] shadow-sm' : 'text-[#475B70] hover:text-[#123B64]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Search & Filters */}
      {tab !== 'pending' && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 bg-white border border-[#DCE5F0] rounded-lg p-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#576B80] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo mã, tên xã/phường hoặc Liên đội..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-[#DCE5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
            />
          </div>
          <select
            value={wardFilter}
            onChange={(e) => setWardFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg bg-white text-[#12263A]"
          >
            <option value="ALL">Tất cả xã / phường</option>
            {wards.map((d) => (
              <option key={d.donViId} value={d.donViId}>
                {d.tenDonVi}
              </option>
            ))}
          </select>
          {tab === 'schools' && (
            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg bg-white text-[#12263A]"
            >
              <option value="ALL">Tất cả cấp học</option>
              <option value="TIEU_HOC">Tiểu học</option>
              <option value="THCS">THCS</option>
              <option value="LIEN_CAP">Liên cấp</option>
            </select>
          )}
        </div>
      )}

      {/* Tab Content */}
      <div className="bg-white border border-[#DCE5F0] rounded-xl overflow-hidden">
        {tab === 'stats' && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F5F8FC] text-[#475B70] text-[13px] border-b border-[#DCE5F0]">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Mã</th>
                  <th className="px-4 py-3 text-left font-semibold">Xã / Phường</th>
                  <th className="px-4 py-3 text-center font-semibold">Loại</th>
                  <th className="px-4 py-3 text-right font-semibold">Tiểu học</th>
                  <th className="px-4 py-3 text-right font-semibold">THCS</th>
                  <th className="px-4 py-3 text-right font-semibold">Liên cấp</th>
                  <th className="px-4 py-3 text-right font-semibold">Tổng LĐ / KH</th>
                  <th className="px-4 py-3 text-right font-semibold">Tổng thiếu nhi</th>
                  <th className="px-4 py-3 text-center font-semibold">Phát sinh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F8]">
                {filteredWardStats.map(({ dv, stat }) => (
                  <tr key={dv.donViId} className="hover:bg-[#F8FBFF]">
                    <td className="px-4 py-2.5 font-mono text-[13px] text-[#576B80]">{dv.maDonVi}</td>
                    <td className="px-4 py-2.5 font-medium text-[#12263A]">{dv.tenDonVi}</td>
                    <td className="px-4 py-2.5 text-center text-[#475B70]">{dv.loaiDonVi === 'XA' ? 'Xã' : 'Phường'}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{stat.th}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{stat.thcs}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{stat.lc}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-[#123B64]">
                      {stat.total} / {dv.soLienDoiKeHoach}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {stat.children.toLocaleString('vi-VN')}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      {stat.pending > 0 ? (
                        <span className="text-[#B45309] font-medium">{stat.pending} chờ duyệt</span>
                      ) : (
                        <span className="text-[#576B80]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredWardStats.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-sm text-[#475B70]">
                      Không tìm thấy xã/phường nào khớp bộ lọc.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'schools' && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F5F8FC] text-[#475B70] text-[13px] border-b border-[#DCE5F0]">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Mã LĐ</th>
                  <th className="px-4 py-3 text-left font-semibold">Tên Liên đội / Trường</th>
                  <th className="px-4 py-3 text-left font-semibold">Xã / Phường</th>
                  <th className="px-4 py-3 text-center font-semibold">Cấp học</th>
                  <th className="px-4 py-3 text-left font-semibold">GV TPT Đội</th>
                  <th className="px-4 py-3 text-right font-semibold">Thiếu nhi</th>
                  <th className="px-4 py-3 text-center font-semibold">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F8]">
                {filteredSchools.map((l) => (
                  <tr key={l.lienDoiId} className="hover:bg-[#F8FBFF]">
                    <td className="px-4 py-2.5 font-mono text-[13px] text-[#576B80]">{l.maLienDoi}</td>
                    <td className="px-4 py-2.5 font-medium text-[#12263A]">
                      {l.tenLienDoi}
                      <div className="text-xs text-[#576B80] font-normal mt-0.5">{l.tenTruong}</div>
                    </td>
                    <td className="px-4 py-2.5 text-[#475B70]">{donViMap[l.donViId] || l.donViId}</td>
                    <td className="px-4 py-2.5 text-center text-[#475B70]">
                      {l.capHoc === 'TIEU_HOC' ? 'Tiểu học' : l.capHoc === 'THCS' ? 'THCS' : 'Liên cấp'}
                    </td>
                    <td className="px-4 py-2.5 text-[#475B70]">
                      {l.giaoVienTPT || 'Chưa cập nhật'}
                      {l.emailTPT && <div className="text-xs font-mono text-[#576B80] mt-0.5">{l.emailTPT}</div>}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {(l.tongSoThieuNhi || 0).toLocaleString('vi-VN')}
                    </td>
                    <td className="px-4 py-2.5 text-center text-[13px] text-[#1B7A56] font-medium">
                      {l.recordStatus === 'ACTIVE'
                        ? 'Đang hoạt động'
                        : l.recordStatus === 'MERGED'
                        ? 'Đã sáp nhập'
                        : l.recordStatus === 'ARCHIVED'
                        ? 'Đã lưu trữ'
                        : 'Chờ duyệt'}
                    </td>
                  </tr>
                ))}
                {filteredSchools.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-sm text-[#475B70]">
                      Không tìm thấy Liên đội nào khớp bộ lọc.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'wards' && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F5F8FC] text-[#475B70] text-[13px] border-b border-[#DCE5F0]">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Mã XP</th>
                  <th className="px-4 py-3 text-left font-semibold">Tên đơn vị</th>
                  <th className="px-4 py-3 text-center font-semibold">Cấp</th>
                  <th className="px-4 py-3 text-right font-semibold">LĐ kế hoạch</th>
                  <th className="px-4 py-3 text-left font-semibold">Sáp nhập từ</th>
                  <th className="px-4 py-3 text-center font-semibold">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F8]">
                {filteredWardStats.map(({ dv }) => (
                  <tr key={dv.donViId} className="hover:bg-[#F8FBFF]">
                    <td className="px-4 py-2.5 font-mono text-[13px] text-[#576B80]">{dv.maDonVi}</td>
                    <td className="px-4 py-2.5 font-medium text-[#12263A]">{dv.tenDonVi}</td>
                    <td className="px-4 py-2.5 text-center text-[#475B70]">{dv.loaiDonVi === 'XA' ? 'Xã' : 'Phường'}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{dv.soLienDoiKeHoach}</td>
                    <td className="px-4 py-2.5 font-mono text-[13px] text-[#576B80]">
                      {dv.sapNhapTuId ? donViMap[dv.sapNhapTuId] || dv.sapNhapTuId : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-center text-[13px] font-medium">
                      <span
                        className={
                          dv.recordStatus === 'ACTIVE'
                            ? 'text-[#1B7A56]'
                            : dv.recordStatus === 'MERGED'
                            ? 'text-[#576B80]'
                            : 'text-[#B45309]'
                        }
                      >
                        {dv.recordStatus === 'ACTIVE'
                          ? 'Đang hoạt động'
                          : dv.recordStatus === 'MERGED'
                          ? 'Đã sáp nhập'
                          : dv.recordStatus === 'ARCHIVED'
                          ? 'Đã lưu trữ'
                          : 'Chờ duyệt'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'pending' && (
          <div className="p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#EAF3FC] border border-[#C8DDF3] rounded-lg px-4 py-2.5 text-[13px] text-[#123B64]">
              <span>
                Đơn vị phát sinh tự khai sẽ ở trạng thái chờ duyệt (chưa cộng vào mẫu số 1.1) cho tới khi Hội đồng Đội TP xác nhận kích hoạt.
              </span>
              {!readOnly && !isAuditorOnly && (
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openCreate('DON_VI')}
                    className="px-3 py-1.5 rounded-md bg-white border border-[#C8DDF3] text-[#123B64] font-medium hover:bg-[#F5F8FC] cursor-pointer"
                  >
                    + Tự khai xã/phường
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreate('LIEN_DOI')}
                    className="px-3 py-1.5 rounded-md bg-[#1976D2] text-white font-medium hover:bg-[#1565C0] cursor-pointer"
                  >
                    + Tự khai Liên đội
                  </button>
                </div>
              )}
            </div>

            {pendingTotal === 0 ? (
              <div className="py-10 text-center text-sm text-[#475B70]">
                Hiện không có đơn vị xã/phường hay Liên đội phát sinh nào đang chờ duyệt.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-[#F5F8FC] text-[#475B70] text-[13px] border-b border-[#DCE5F0]">
                    <tr>
                      <th className="px-4 py-2.5 text-left font-semibold">Loại</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Mã</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Tên đơn vị phát sinh</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Trực thuộc / Ghi chú</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3F8]">
                    {pendingWards.map((dv) => (
                      <tr key={dv.donViId}>
                        <td className="px-4 py-2.5 font-medium text-[#123B64]">Xã / Phường</td>
                        <td className="px-4 py-2.5 font-mono text-[13px] text-[#576B80]">{dv.maDonVi}</td>
                        <td className="px-4 py-2.5 font-medium text-[#12263A]">{dv.tenDonVi}</td>
                        <td className="px-4 py-2.5 text-[#475B70]">{dv.ghiChu?.replace(PENDING_TAG, '').trim() || 'Chờ xác nhận TP'}</td>
                        <td className="px-4 py-2.5 text-right">
                          {!readOnly && isCity ? (
                            <button
                              type="button"
                              onClick={() => onApproveUnit('DON_VI', dv.donViId)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-[13px] rounded-md bg-[#1E7E5A] text-white font-medium hover:bg-[#166547] cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Duyệt kích hoạt
                            </button>
                          ) : (
                            <span className="text-[13px] text-[#B45309]">{readOnly ? 'Chỉ xem' : 'Chờ TP duyệt'}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {pendingSchools.map((l) => (
                      <tr key={l.lienDoiId}>
                        <td className="px-4 py-2.5 font-medium text-[#1B7A56]">Liên đội</td>
                        <td className="px-4 py-2.5 font-mono text-[13px] text-[#576B80]">{l.maLienDoi}</td>
                        <td className="px-4 py-2.5 font-medium text-[#12263A]">{l.tenLienDoi}</td>
                        <td className="px-4 py-2.5 text-[#475B70]">
                          {donViMap[l.donViId] || l.donViId} ·{' '}
                          {l.capHoc === 'TIEU_HOC' ? 'Tiểu học' : l.capHoc === 'THCS' ? 'THCS' : 'Liên cấp'}
                          {l.giaoVienTPT ? ` · TPT: ${l.giaoVienTPT}` : ''}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {!readOnly && isCity ? (
                            <button
                              type="button"
                              onClick={() => onApproveUnit('LIEN_DOI', l.lienDoiId)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-[13px] rounded-md bg-[#1E7E5A] text-white font-medium hover:bg-[#166547] cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Duyệt kích hoạt
                            </button>
                          ) : (
                            <span className="text-[13px] text-[#B45309]">{readOnly ? 'Chỉ xem' : 'Chờ TP duyệt'}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal: Tự tạo đơn vị phát sinh */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={createKind === 'DON_VI' ? 'Tự tạo đơn vị xã / phường phát sinh' : 'Tự tạo Liên đội / trường học phát sinh'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSubmitCreate} className="space-y-4">
          <div className="inline-flex gap-1 p-1 bg-[#EAF3FC] rounded-lg">
            <button
              type="button"
              onClick={() => setCreateKind('LIEN_DOI')}
              className={`px-3 py-1.5 text-[13px] font-medium rounded-md cursor-pointer ${
                createKind === 'LIEN_DOI' ? 'bg-white text-[#123B64] shadow-sm' : 'text-[#475B70]'
              }`}
            >
              Liên đội phát sinh
            </button>
            <button
              type="button"
              onClick={() => setCreateKind('DON_VI')}
              className={`px-3 py-1.5 text-[13px] font-medium rounded-md cursor-pointer ${
                createKind === 'DON_VI' ? 'bg-white text-[#123B64] shadow-sm' : 'text-[#475B70]'
              }`}
            >
              Xã / phường phát sinh
            </button>
          </div>

          <div className="text-[13px] text-[#475B70] bg-[#F5F8FC] border border-[#DCE5F0] rounded-lg px-3 py-2 leading-relaxed">
            {isCity
              ? 'Tài khoản cấp thành phố thêm mới sẽ kích hoạt ngay trong danh mục chính thức.'
              : 'Đơn vị cơ sở tự khai sẽ được lưu ở trạng thái Chờ duyệt để Hội đồng Đội TP kiểm tra trước khi tính vào mẫu số 1.1.'}
          </div>

          {createKind === 'DON_VI' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Mã xã/phường (tự sinh nếu trống)</label>
                <input className={inputCls} value={dvForm.maDonVi} onChange={(e) => setDvForm({ ...dvForm, maDonVi: e.target.value })} placeholder="VD: XP-MOI01" />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Loại đơn vị *</label>
                <select className={inputCls} value={dvForm.loaiDonVi} onChange={(e) => setDvForm({ ...dvForm, loaiDonVi: e.target.value as 'PHUONG' | 'XA' })}>
                  <option value="PHUONG">Phường</option>
                  <option value="XA">Xã</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Tên xã / phường *</label>
                <input className={inputCls} required value={dvForm.tenDonVi} onChange={(e) => setDvForm({ ...dvForm, tenDonVi: e.target.value })} placeholder="VD: Phường / Xã mới thành lập" />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Người phụ trách</label>
                <input className={inputCls} value={dvForm.nguoiPhuTrach} onChange={(e) => setDvForm({ ...dvForm, nguoiPhuTrach: e.target.value })} />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Email liên hệ</label>
                <input className={inputCls} type="email" value={dvForm.emailLienHe} onChange={(e) => setDvForm({ ...dvForm, emailLienHe: e.target.value })} />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Số Liên đội kế hoạch</label>
                <input
                  className={`${inputCls} font-mono tabular-nums`}
                  type="number"
                  min={0}
                  inputMode="numeric"
                  placeholder="0"
                  value={dvForm.soLienDoiKeHoach}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === '') {
                      setDvForm({ ...dvForm, soLienDoiKeHoach: '' });
                      return;
                    }
                    const parsed = parseInt(v, 10);
                    setDvForm({ ...dvForm, soLienDoiKeHoach: Number.isNaN(parsed) ? '' : Math.max(0, parsed) });
                  }}
                  onBlur={() => {
                    if (dvForm.soLienDoiKeHoach === '') setDvForm({ ...dvForm, soLienDoiKeHoach: 0 });
                  }}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Ghi chú / căn cứ phát sinh</label>
                <textarea className={inputCls} rows={2} value={dvForm.ghiChu} onChange={(e) => setDvForm({ ...dvForm, ghiChu: e.target.value })} placeholder="VD: Đơn vị thành lập mới theo quyết định..." />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Thuộc xã / phường *</label>
                <select className={inputCls} required value={ldForm.donViId} onChange={(e) => setLdForm({ ...ldForm, donViId: e.target.value })}>
                  <option value="">-- Chọn xã / phường --</option>
                  {wards.map((d) => (
                    <option key={d.donViId} value={d.donViId}>
                      {d.tenDonVi} {d.recordStatus !== 'ACTIVE' ? '(chờ duyệt)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Mã Liên đội (tự sinh nếu trống)</label>
                <input className={inputCls} value={ldForm.maLienDoi} onChange={(e) => setLdForm({ ...ldForm, maLienDoi: e.target.value })} placeholder="VD: LD-MOI01" />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Cấp học *</label>
                <select className={inputCls} value={ldForm.capHoc} onChange={(e) => setLdForm({ ...ldForm, capHoc: e.target.value as 'TIEU_HOC' | 'THCS' | 'LIEN_CAP' })}>
                  <option value="TIEU_HOC">Tiểu học</option>
                  <option value="THCS">THCS</option>
                  <option value="LIEN_CAP">Liên cấp</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Tên Liên đội *</label>
                <input className={inputCls} required value={ldForm.tenLienDoi} onChange={(e) => setLdForm({ ...ldForm, tenLienDoi: e.target.value })} placeholder="VD: Liên đội Trường TH ..." />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Tên trường đầy đủ</label>
                <input className={inputCls} value={ldForm.tenTruong} onChange={(e) => setLdForm({ ...ldForm, tenTruong: e.target.value })} placeholder="Để trống nếu giống tên Liên đội" />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Giáo viên TPT Đội</label>
                <input className={inputCls} value={ldForm.giaoVienTPT} onChange={(e) => setLdForm({ ...ldForm, giaoVienTPT: e.target.value })} />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Email Google GV TPT</label>
                <input className={inputCls} type="email" value={ldForm.emailTPT} onChange={(e) => setLdForm({ ...ldForm, emailTPT: e.target.value })} />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Tổng số thiếu nhi (nếu có)</label>
                <input
                  className={`${inputCls} font-mono tabular-nums`}
                  type="number"
                  min={0}
                  inputMode="numeric"
                  placeholder="0"
                  value={ldForm.tongSoThieuNhi}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === '') {
                      setLdForm({ ...ldForm, tongSoThieuNhi: '' });
                      return;
                    }
                    const parsed = parseInt(v, 10);
                    setLdForm({ ...ldForm, tongSoThieuNhi: Number.isNaN(parsed) ? '' : Math.max(0, parsed) });
                  }}
                  onBlur={() => {
                    if (ldForm.tongSoThieuNhi === '') setLdForm({ ...ldForm, tongSoThieuNhi: 0 });
                  }}
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Số Chi đội</label>
                <input
                  className={`${inputCls} font-mono tabular-nums`}
                  type="number"
                  min={0}
                  inputMode="numeric"
                  placeholder="0"
                  value={ldForm.soChiDoi}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === '') {
                      setLdForm({ ...ldForm, soChiDoi: '' });
                      return;
                    }
                    const parsed = parseInt(v, 10);
                    setLdForm({ ...ldForm, soChiDoi: Number.isNaN(parsed) ? '' : Math.max(0, parsed) });
                  }}
                  onBlur={() => {
                    if (ldForm.soChiDoi === '') setLdForm({ ...ldForm, soChiDoi: 0 });
                  }}
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#EEF3F8]">
            <button type="button" onClick={() => setCreateOpen(false)} className="px-4 py-2 text-[13px] font-medium text-[#475B70] bg-white border border-[#DCE5F0] rounded-lg cursor-pointer">
              Hủy
            </button>
            <button type="submit" className="px-4 py-2 text-[13px] font-medium text-white bg-[#1976D2] hover:bg-[#1565C0] rounded-lg cursor-pointer">
              {isCity ? 'Lưu & kích hoạt ngay' : 'Gửi tự khai báo phát sinh'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Nhập lô danh sách 103 xã/phường & 239 Liên đội */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Nhập danh sách 103 xã/phường & 239 Liên đội từ Excel/CSV"
        maxWidth="max-w-4xl"
      >
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#EAF3FC] border border-[#C8DDF3] rounded-lg px-4 py-3 text-[13px] text-[#123B64]">
            <span>
              Tải tệp mẫu CSV hoặc chọn thẳng tệp <strong>.xlsx / .csv</strong> có cột <code>tenDonVi</code> (xã/phường) và <code>tenLienDoi</code> (Liên đội). Có thể dán trực tiếp từ Excel ở ô dưới.
            </span>
            <div className="flex gap-2">
              <button type="button" onClick={handleDownloadTemplate} className="px-3 py-1.5 text-[13px] bg-white border border-[#C8DDF3] rounded-md font-medium cursor-pointer">
                Tải file mẫu CSV
              </button>
              <button type="button" onClick={() => fileRef.current?.click()} className="px-3 py-1.5 text-[13px] bg-[#1976D2] text-white rounded-md font-medium cursor-pointer">
                Chọn tệp .xlsx / .csv
              </button>
              <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleFileChange} />
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-medium text-[#475B70] mb-1">Hoặc dán trực tiếp từ Excel / Google Sheets (cột cách bằng Tab hoặc dấu phẩy)</label>
            <textarea
              className={`${inputCls} font-mono`}
              rows={5}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={'maDonVi\ttenDonVi\ttenLienDoi\ttenTruong\tcapHoc\tgiaoVienTPT\temailTPT\ttongSoThieuNhi'}
            />
            <button type="button" onClick={handleParsePaste} className="mt-2 px-3 py-1.5 text-[13px] bg-white border border-[#DCE5F0] hover:bg-[#EAF3FC] text-[#123B64] rounded-md font-medium cursor-pointer">
              Xem trước dữ liệu dán
            </button>
          </div>

          {previewRows.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[#123B64] font-medium">
                <span>
                  Xem trước: <strong>{previewRows.length}</strong> Liên đội thuộc <strong>{previewWardCount}</strong> xã/phường
                </span>
                <label className="inline-flex items-center gap-2 text-[#475B70] font-normal cursor-pointer">
                  <input type="checkbox" checked={replaceDemo} onChange={(e) => setReplaceDemo(e.target.checked)} />
                  Thay thế toàn bộ danh mục đơn vị mẫu hiện tại (chỉ giữ DV-TPCT)
                </label>
              </div>
              <div className="max-h-56 overflow-auto border border-[#DCE5F0] rounded-lg">
                <table className="w-full text-[13px]">
                  <thead className="bg-[#F5F8FC] text-[#475B70] sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-left">STT</th>
                      <th className="px-3 py-2 text-left">Xã / Phường</th>
                      <th className="px-3 py-2 text-left">Liên đội</th>
                      <th className="px-3 py-2 text-center">Cấp</th>
                      <th className="px-3 py-2 text-right">Thiếu nhi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3F8]">
                    {previewRows.slice(0, 50).map((r, i) => (
                      <tr key={`${r.maLienDoi}-${i}`}>
                        <td className="px-3 py-1.5 font-mono text-[#576B80]">{i + 1}</td>
                        <td className="px-3 py-1.5">{r.tenDonVi}</td>
                        <td className="px-3 py-1.5 font-medium">{r.tenLienDoi}</td>
                        <td className="px-3 py-1.5 text-center">
                          {r.capHoc === 'TIEU_HOC' ? 'Tiểu học' : r.capHoc === 'THCS' ? 'THCS' : 'Liên cấp'}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                          {r.tongSoThieuNhi.toLocaleString('vi-VN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {previewRows.length > 50 && (
                <div className="text-xs text-[#576B80]">Đang hiển thị 50/{previewRows.length} dòng đầu tiên.</div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#EEF3F8]">
            <button type="button" onClick={() => setImportOpen(false)} className="px-4 py-2 text-[13px] font-medium text-[#475B70] bg-white border border-[#DCE5F0] rounded-lg cursor-pointer">
              Hủy
            </button>
            <button
              type="button"
              disabled={previewRows.length === 0}
              onClick={() => {
                onBatchImportDirectory(previewRows, replaceDemo);
                setImportOpen(false);
                setPreviewRows([]);
                setPasteText('');
              }}
              className="px-4 py-2 text-[13px] font-medium text-white bg-[#1E7E5A] hover:bg-[#166547] disabled:opacity-50 rounded-lg cursor-pointer"
            >
              Nạp {previewRows.length} Liên đội vào danh mục
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
