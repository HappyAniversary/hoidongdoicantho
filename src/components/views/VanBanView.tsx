import React, { useMemo, useState } from 'react';
import {
  Send,
  Inbox,
  FileText,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ExternalLink,
  Search,
  Download,
  Eye,
  Plus,
  Archive,
} from 'lucide-react';
import {
  DatabaseState,
  DonVi,
  UserAccount,
  VanBanReceipt,
  VanBanReceiptStatus,
  VanBanRecord,
  VanBanType,
  VanBanUrgency,
} from '../../types/schema';
import { canReadAllCity, isCityLevel } from '../../services/authService';
import { matchesRecordSchoolYear } from '../../services/scoringEngine';
import { downloadTextFile } from '../../services/exportService';
import { Modal } from '../SharedUI';

const LOAI_VAN_BAN_LABELS: Record<VanBanType, string> = {
  CONG_VAN: 'Công văn',
  KE_HOACH: 'Kế hoạch',
  THONG_BAO: 'Thông báo',
  BAO_CAO: 'Báo cáo',
  QUYET_DINH: 'Quyết định',
  GIAY_MOI: 'Giấy mời',
  KHAC: 'Văn bản khác',
};

const DO_KHAN_STYLES: Record<VanBanUrgency, { label: string; cls: string }> = {
  THUONG: { label: 'Thường', cls: 'bg-[#F1F5F9] text-[#475569] border-[#E2E8F0]' },
  KHAN: { label: 'Khẩn', cls: 'bg-[#FEF3C7] text-[#B45309] border-[#FCD34D]' },
  HOA_TOC: { label: 'Hỏa tốc', cls: 'bg-[#FEE2E2] text-[#B91C1C] border-[#FCA5A5]' },
};

const RECEIPT_STYLES: Record<VanBanReceiptStatus, { label: string; cls: string }> = {
  DA_XEM: { label: 'Đã xem', cls: 'bg-[#EAF3FC] text-[#1565C0] border-[#C8DDF3]' },
  DA_TIEP_NHAN: { label: 'Đã tiếp nhận', cls: 'bg-[#FEF3C7] text-[#B45309] border-[#FCD34D]' },
  HOAN_THANH: { label: 'Hoàn thành', cls: 'bg-[#E7F6F0] text-[#1E7E5A] border-[#B6E4D1]' },
};

function sanitizeHttpUrl(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return '';
}

function isPastDue(hanXuLy?: string): boolean {
  if (!hanXuLy) return false;
  const today = new Date().toISOString().slice(0, 10);
  return hanXuLy < today;
}

export function VanBanView({
  db,
  user,
  readOnly = false,
  cloudMode = 'LOCAL',
  onSendDispatch,
  onSaveReceipt,
  onArchiveDispatch,
  onLoadReceipts,
  onNotify,
}: {
  db: DatabaseState;
  user: UserAccount;
  readOnly?: boolean;
  cloudMode?: 'CLOUD' | 'LOCAL';
  onSendDispatch: (vb: VanBanRecord) => void;
  onSaveReceipt: (vanBanId: string, receipt: VanBanReceipt) => void;
  onArchiveDispatch: (vanBanId: string) => void;
  onLoadReceipts?: (vanBanId: string) => Promise<Record<string, VanBanReceipt>>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const cityAdmin = isCityLevel(user);
  const cityReader = canReadAllCity(user);
  const isDistrict = !cityReader && user.roles.includes('DISTRICT_ADMIN');

  const [tab, setTab] = useState<'INBOX' | 'SENT'>('INBOX');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | VanBanType>('ALL');
  const [urgencyFilter, setUrgencyFilter] = useState<'ALL' | VanBanUrgency>('ALL');

  const [composeOpen, setComposeOpen] = useState(false);
  const [detailTarget, setDetailTarget] = useState<VanBanRecord | null>(null);
  const [loadingReceipts, setLoadingReceipts] = useState(false);
  const [wardReceiptFilter, setWardReceiptFilter] = useState('');

  // Compose state
  const [soKyHieu, setSoKyHieu] = useState('');
  const [trichYeu, setTrichYeu] = useState('');
  const [loaiVanBan, setLoaiVanBan] = useState<VanBanType>(cityAdmin ? 'CONG_VAN' : 'BAO_CAO');
  const [doKhan, setDoKhan] = useState<VanBanUrgency>('THUONG');
  const [ngayBanHanh, setNgayBanHanh] = useState(() => new Date().toISOString().slice(0, 10));
  const [hanXuLy, setHanXuLy] = useState('');
  const [noiDung, setNoiDung] = useState('');
  const [tepDinhKemTen, setTepDinhKemTen] = useState('');
  const [tepDinhKemUrl, setTepDinhKemUrl] = useState('');
  const [recipientScope, setRecipientScope] = useState<'ALL_WARDS' | 'SELECTED_WARDS'>('ALL_WARDS');
  const [selectedWardIds, setSelectedWardIds] = useState<string[]>([]);
  const [wardPickerSearch, setWardPickerSearch] = useState('');

  // Receipt action state
  const [receiptNote, setReceiptNote] = useState('');
  const [receiptUrl, setReceiptUrl] = useState('');

  const wards = useMemo<DonVi[]>(
    () =>
      db.DON_VI.filter(
        (d) => (d.loaiDonVi === 'PHUONG' || d.loaiDonVi === 'XA') && d.recordStatus === 'ACTIVE'
      ),
    [db.DON_VI]
  );

  const donViMap = useMemo(() => {
    const m = new Map<string, DonVi>();
    db.DON_VI.forEach((d) => m.set(d.donViId, d));
    return m;
  }, [db.DON_VI]);

  const myWardIds = useMemo(() => user.donViIds || [], [user.donViIds]);
  const primaryWardId = myWardIds[0] || '';
  const primaryWardName = donViMap.get(primaryWardId)?.tenDonVi || 'Xã/Phường';

  const allDispatches = useMemo<VanBanRecord[]>(() => {
    const list = (db.VAN_BAN || []).filter(
      (v) => v.recordStatus === 'ACTIVE' && matchesRecordSchoolYear(v.schoolYear, db.schoolYear)
    );
    if (cityReader) return list;
    if (isDistrict) {
      return list.filter(
        (v) =>
          myWardIds.includes(v.senderDonViId) ||
          v.recipientScope === 'ALL_WARDS' ||
          v.recipientDonViIds.some((id) => myWardIds.includes(id))
      );
    }
    return [];
  }, [db.VAN_BAN, cityReader, isDistrict, myWardIds]);

  const inboxItems = useMemo(() => {
    if (cityReader) return allDispatches.filter((v) => v.direction === 'WARD_TO_CITY');
    return allDispatches.filter(
      (v) =>
        v.direction === 'CITY_TO_WARD' &&
        (v.recipientScope === 'ALL_WARDS' || v.recipientDonViIds.some((id) => myWardIds.includes(id)))
    );
  }, [allDispatches, cityReader, myWardIds]);

  const sentItems = useMemo(() => {
    if (cityReader) return allDispatches.filter((v) => v.direction === 'CITY_TO_WARD');
    return allDispatches.filter(
      (v) => v.direction === 'WARD_TO_CITY' && myWardIds.includes(v.senderDonViId)
    );
  }, [allDispatches, cityReader, myWardIds]);

  const pendingInboxCount = useMemo(() => {
    if (cityReader) {
      return inboxItems.filter((v) => !v.acks?.['DV-TPCT'] || v.acks['DV-TPCT'].status === 'DA_XEM').length;
    }
    return inboxItems.filter((v) => {
      const r = v.acks?.[primaryWardId];
      return !r || r.status === 'DA_XEM';
    }).length;
  }, [inboxItems, cityReader, primaryWardId]);

  const overdueCount = useMemo(() => {
    return inboxItems.filter((v) => {
      if (!isPastDue(v.hanXuLy)) return false;
      const ackKey = cityReader ? 'DV-TPCT' : primaryWardId;
      return v.acks?.[ackKey]?.status !== 'HOAN_THANH';
    }).length;
  }, [inboxItems, cityReader, primaryWardId]);

  const displayedItems = useMemo(() => {
    const source = tab === 'INBOX' ? inboxItems : sentItems;
    const q = search.trim().toLowerCase();
    return source
      .filter((v) => (typeFilter === 'ALL' ? true : v.loaiVanBan === typeFilter))
      .filter((v) => (urgencyFilter === 'ALL' ? true : v.doKhan === urgencyFilter))
      .filter((v) => {
        if (!q) return true;
        return (
          v.soKyHieu.toLowerCase().includes(q) ||
          v.trichYeu.toLowerCase().includes(q) ||
          v.senderDonViName.toLowerCase().includes(q) ||
          v.noiDung.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [tab, inboxItems, sentItems, search, typeFilter, urgencyFilter]);

  function getTargetWardsForDispatch(vb: VanBanRecord): DonVi[] {
    if (vb.recipientScope === 'ALL_WARDS') return wards;
    return vb.recipientDonViIds
      .map((id) => donViMap.get(id))
      .filter((x): x is DonVi => Boolean(x));
  }

  async function openDetail(vb: VanBanRecord) {
    setDetailTarget(vb);
    setWardReceiptFilter('');
    const myAckKey = cityReader ? 'DV-TPCT' : primaryWardId;
    const existingAck = vb.acks?.[myAckKey];
    setReceiptNote(existingAck?.note || '');
    setReceiptUrl(existingAck?.responseUrl || '');

    if (cloudMode === 'CLOUD' && onLoadReceipts) {
      setLoadingReceipts(true);
      try {
        const fetched = await onLoadReceipts(vb.vanBanId);
        setDetailTarget((prev) =>
          prev && prev.vanBanId === vb.vanBanId
            ? { ...prev, acks: { ...(prev.acks || {}), ...fetched } }
            : prev
        );
        const cloudMyAck = fetched[myAckKey];
        if (cloudMyAck) {
          setReceiptNote(cloudMyAck.note || '');
          setReceiptUrl(cloudMyAck.responseUrl || '');
        }
      } finally {
        setLoadingReceipts(false);
      }
    }
  }

  function handleConfirmReceipt(vb: VanBanRecord, nextStatus: VanBanReceiptStatus) {
    const cleanUrl = receiptUrl.trim();
    if (cleanUrl && !sanitizeHttpUrl(cleanUrl)) {
      onNotify('error', 'Liên kết phản hồi phải bắt đầu bằng https:// hoặc http://.');
      return;
    }
    const actorUnitId = cityReader ? 'DV-TPCT' : primaryWardId;
    const actorUnitName = cityReader ? 'Hội đồng Đội TP Cần Thơ' : primaryWardName;
    if (!actorUnitId) {
      onNotify('error', 'Tài khoản chưa được gán đơn vị Xã/Phường.');
      return;
    }
    const receipt: VanBanReceipt = {
      donViId: actorUnitId,
      donViName: actorUnitName,
      status: nextStatus,
      note: receiptNote.trim(),
      responseUrl: cleanUrl,
      updatedBy: user.username || user.email || user.fullName,
      updatedAt: new Date().toISOString(),
    };
    onSaveReceipt(vb.vanBanId, receipt);
    setDetailTarget((prev) =>
      prev && prev.vanBanId === vb.vanBanId
        ? { ...prev, acks: { ...(prev.acks || {}), [actorUnitId]: receipt } }
        : prev
    );
  }

  function handleSubmitCompose() {
    if (!trichYeu.trim()) {
      onNotify('error', 'Vui lòng nhập Trích yếu nội dung văn bản.');
      return;
    }
    const cleanUrl = tepDinhKemUrl.trim();
    if (cleanUrl && !sanitizeHttpUrl(cleanUrl)) {
      onNotify('error', 'Liên kết tài liệu đính kèm phải bắt đầu bằng https:// hoặc http://.');
      return;
    }
    if (cityAdmin && recipientScope === 'SELECTED_WARDS' && selectedWardIds.length === 0) {
      onNotify('error', 'Vui lòng chọn ít nhất 01 Xã/Phường nhận văn bản.');
      return;
    }
    if (!cityAdmin && !primaryWardId) {
      onNotify('error', 'Tài khoản Xã/Phường chưa được gán mã đơn vị.');
      return;
    }

    const now = new Date().toISOString();
    const id = `VB-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;
    const record: VanBanRecord = {
      vanBanId: id,
      soKyHieu: soKyHieu.trim() || `${cityAdmin ? 'CV-HĐĐTP' : 'BC-XP'}/${new Date().getFullYear()}`,
      trichYeu: trichYeu.trim(),
      loaiVanBan,
      direction: cityAdmin ? 'CITY_TO_WARD' : 'WARD_TO_CITY',
      doKhan,
      ngayBanHanh: ngayBanHanh || now.slice(0, 10),
      hanXuLy: hanXuLy.trim(),
      noiDung: noiDung.trim(),
      tepDinhKemUrl: cleanUrl,
      tepDinhKemTen: tepDinhKemTen.trim() || (cleanUrl ? 'Tài liệu đính kèm' : ''),
      senderUserId: user.userId,
      senderName: user.fullName,
      senderDonViId: cityAdmin ? 'DV-TPCT' : primaryWardId,
      senderDonViName: cityAdmin ? 'Hội đồng Đội TP Cần Thơ' : primaryWardName,
      recipientScope: cityAdmin ? recipientScope : 'CITY',
      recipientDonViIds: cityAdmin
        ? recipientScope === 'ALL_WARDS'
          ? []
          : selectedWardIds
        : ['DV-TPCT'],
      schoolYear: db.schoolYear,
      recordStatus: 'ACTIVE',
      acks: {},
      createdAt: now,
      updatedAt: now,
    };

    onSendDispatch(record);
    setComposeOpen(false);
    setSoKyHieu('');
    setTrichYeu('');
    setNoiDung('');
    setHanXuLy('');
    setTepDinhKemTen('');
    setTepDinhKemUrl('');
    setSelectedWardIds([]);
    setTab('SENT');
  }

  function handleExportReceiptsCsv(vb: VanBanRecord) {
    const targets = getTargetWardsForDispatch(vb);
    const esc = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
    const header = ['Ma don vi', 'Xa/Phuong', 'Trang thai', 'Ghi chu phan hoi', 'Link minh chung', 'Thoi gian cap nhat'];
    const lines = [
      header.map(esc).join(','),
      ...targets.map((dv) => {
        const ack = vb.acks?.[dv.donViId];
        return [
          dv.maDonVi,
          dv.tenDonVi,
          ack ? RECEIPT_STYLES[ack.status].label : 'Chua tiep nhan',
          ack?.note || '',
          ack?.responseUrl || '',
          ack?.updatedAt ? new Date(ack.updatedAt).toLocaleString('vi-VN') : '',
        ]
          .map(esc)
          .join(',');
      }),
    ];
    downloadTextFile(
      `tinh_hinh_tiep_nhan_${vb.vanBanId}.csv`,
      '\uFEFF' + lines.join('\n'),
      'text/csv;charset=utf-8'
    );
    onNotify('success', `Đã xuất báo cáo tiếp nhận (${targets.length} đơn vị).`);
  }

  if (!cityReader && !isDistrict) {
    return (
      <div className="bg-white border border-[#DCE5F0] rounded-lg p-8 text-center space-y-2">
        <FileText className="w-8 h-8 text-[#576B80] mx-auto" />
        <h3 className="text-base font-bold text-[#123B64]">Phân hệ dành riêng cho Thành phố và 103 Xã/Phường</h3>
        <p className="text-sm text-[#475B70]">
          Tài khoản Liên đội không có quyền truy cập hệ thống nhận/gửi văn bản giữa Hội đồng Đội Thành phố và cấp xã/phường.
        </p>
      </div>
    );
  }

  const canSend = !readOnly && (cityAdmin || isDistrict);
  const filteredPickerWards = wards.filter((w) =>
    !wardPickerSearch.trim()
      ? true
      : w.tenDonVi.toLowerCase().includes(wardPickerSearch.trim().toLowerCase())
  );

  // Use freshest detail target from db when available
  const liveDetail = detailTarget
    ? {
        ...detailTarget,
        acks: {
          ...(db.VAN_BAN?.find((v) => v.vanBanId === detailTarget.vanBanId)?.acks || {}),
          ...(detailTarget.acks || {}),
        },
      }
    : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#123B64]">Nhận &amp; gửi văn bản Xã/Phường</h2>
          <p className="text-sm text-[#475B70] mt-1">
            {cityReader
              ? `Điều hành công văn, kế hoạch, thông báo hai chiều giữa Hội đồng Đội TP Cần Thơ và ${wards.length} Xã/Phường (miễn phí qua liên kết Google Drive/Docs/PDF).`
              : `Hộp thư điều hành của ${primaryWardName} (${user.username || ''}) — tiếp nhận chỉ đạo từ Thành phố và gửi báo cáo/văn bản lên Hội đồng Đội TP Cần Thơ.`}
          </p>
        </div>
        {canSend && (
          <button
            onClick={() => setComposeOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-lg cursor-pointer whitespace-nowrap self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            {cityAdmin ? 'Gửi văn bản tới Xã/Phường' : 'Gửi văn bản lên Thành phố'}
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Tổng văn bản', value: allDispatches.length, icon: FileText, color: 'text-[#123B64]' },
          { label: 'Văn bản đến', value: inboxItems.length, icon: Inbox, color: 'text-[#1565C0]' },
          { label: 'Văn bản đi', value: sentItems.length, icon: Send, color: 'text-[#1B7A56]' },
          {
            label: overdueCount > 0 ? 'Quá hạn chưa xong' : 'Chờ tiếp nhận',
            value: overdueCount > 0 ? overdueCount : pendingInboxCount,
            icon: overdueCount > 0 ? AlertTriangle : Clock,
            color: overdueCount > 0 ? 'text-[#C93B3B]' : 'text-[#B45309]',
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="bg-white border border-[#DCE5F0] rounded-lg px-4 py-3 flex items-center justify-between">
              <div>
                <div className="text-[13px] font-medium text-[#475B70]">{kpi.label}</div>
                <div className={`text-2xl font-bold tabular-nums mt-0.5 ${kpi.color}`}>{kpi.value}</div>
              </div>
              <Icon className={`w-5 h-5 opacity-80 ${kpi.color}`} />
            </div>
          );
        })}
      </div>

      {/* Tabs + Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-[#DCE5F0] bg-white p-1 text-[13px] self-start">
          <button
            onClick={() => setTab('INBOX')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md font-medium cursor-pointer whitespace-nowrap ${
              tab === 'INBOX' ? 'bg-[#123B64] text-white' : 'text-[#475B70] hover:bg-[#F5F8FC]'
            }`}
          >
            <Inbox className="w-3.5 h-3.5" />
            Văn bản đến ({inboxItems.length})
            {pendingInboxCount > 0 && (
              <span className={`px-1.5 py-0.5 rounded text-xs font-bold ${tab === 'INBOX' ? 'bg-[#D5A443] text-[#123B64]' : 'bg-[#FEE2E2] text-[#B91C1C]'}`}>
                {pendingInboxCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setTab('SENT')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md font-medium cursor-pointer whitespace-nowrap ${
              tab === 'SENT' ? 'bg-[#123B64] text-white' : 'text-[#475B70] hover:bg-[#F5F8FC]'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            Văn bản đi ({sentItems.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'ALL' | VanBanType)}
            className="px-2.5 py-2 text-sm bg-white border border-[#DCE5F0] rounded-lg"
          >
            <option value="ALL">Tất cả loại VB</option>
            {(Object.keys(LOAI_VAN_BAN_LABELS) as VanBanType[]).map((k) => (
              <option key={k} value={k}>{LOAI_VAN_BAN_LABELS[k]}</option>
            ))}
          </select>
          <select
            value={urgencyFilter}
            onChange={(e) => setUrgencyFilter(e.target.value as 'ALL' | VanBanUrgency)}
            className="px-2.5 py-2 text-sm bg-white border border-[#DCE5F0] rounded-lg"
          >
            <option value="ALL">Mọi mức độ</option>
            <option value="THUONG">Thường</option>
            <option value="KHAN">Khẩn</option>
            <option value="HOA_TOC">Hỏa tốc</option>
          </select>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-[#576B80] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm số hiệu, trích yếu, xã/phường..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#DCE5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
            />
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-[#DCE5F0] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#F5F8FC] text-[#475B70] text-[13px] font-semibold">
              <tr>
                <th className="px-4 py-3 text-left">Số/ký hiệu &amp; Loại</th>
                <th className="px-4 py-3 text-left">Trích yếu nội dung</th>
                <th className="px-4 py-3 text-left">{tab === 'INBOX' ? 'Đơn vị gửi' : 'Nơi nhận'}</th>
                <th className="px-4 py-3 text-left">Ban hành / Hạn</th>
                <th className="px-4 py-3 text-left">Trạng thái</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAF0F7]">
              {displayedItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-sm text-[#475B70]">
                    {tab === 'INBOX'
                      ? 'Chưa có văn bản đến nào.'
                      : 'Chưa có văn bản đi nào. Bấm nút gửi ở góc trên để phát hành văn bản đầu tiên.'}
                  </td>
                </tr>
              ) : (
                displayedItems.map((vb) => {
                  const urg = DO_KHAN_STYLES[vb.doKhan] || DO_KHAN_STYLES.THUONG;
                  const targetCount = vb.direction === 'CITY_TO_WARD' ? getTargetWardsForDispatch(vb).length : 1;
                  const ackedCount =
                    vb.direction === 'CITY_TO_WARD'
                      ? getTargetWardsForDispatch(vb).filter((w) => {
                          const s = vb.acks?.[w.donViId]?.status;
                          return s === 'DA_TIEP_NHAN' || s === 'HOAN_THANH';
                        }).length
                      : vb.acks?.['DV-TPCT']?.status === 'DA_TIEP_NHAN' ||
                        vb.acks?.['DV-TPCT']?.status === 'HOAN_THANH'
                        ? 1
                        : 0;
                  const myAckKey = cityReader ? 'DV-TPCT' : primaryWardId;
                  const myAck = vb.acks?.[myAckKey];
                  const overdue = isPastDue(vb.hanXuLy) && myAck?.status !== 'HOAN_THANH';
                  const safeUrl = sanitizeHttpUrl(vb.tepDinhKemUrl);

                  return (
                    <tr key={vb.vanBanId} className="hover:bg-[#F8FBFF]">
                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <div className="font-mono text-[13px] font-bold text-[#123B64]">{vb.soKyHieu}</div>
                        <div className="text-xs text-[#576B80] mt-0.5">{LOAI_VAN_BAN_LABELS[vb.loaiVanBan]}</div>
                        {vb.doKhan !== 'THUONG' && (
                          <span className={`inline-block mt-1 px-1.5 py-0.5 text-xs font-semibold border rounded ${urg.cls}`}>
                            {urg.label}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top max-w-md">
                        <button
                          onClick={() => void openDetail(vb)}
                          className="text-left font-semibold text-[#12263A] hover:text-[#1565C0] cursor-pointer leading-snug"
                        >
                          {vb.trichYeu}
                        </button>
                        {safeUrl && (
                          <div className="mt-1">
                            <a
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs text-[#1565C0] hover:underline"
                            >
                              <ExternalLink className="w-3 h-3" />
                              {vb.tepDinhKemTen || 'Tài liệu đính kèm'}
                            </a>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top text-[13px] text-[#334E68]">
                        {tab === 'INBOX'
                          ? vb.senderDonViName
                          : vb.direction === 'CITY_TO_WARD'
                            ? vb.recipientScope === 'ALL_WARDS'
                              ? `Toàn bộ ${wards.length} Xã/Phường`
                              : `${vb.recipientDonViIds.length} Xã/Phường được chọn`
                            : 'Hội đồng Đội TP Cần Thơ'}
                      </td>
                      <td className="px-4 py-3 align-top text-[13px] whitespace-nowrap">
                        <div className="text-[#12263A]">{vb.ngayBanHanh}</div>
                        {vb.hanXuLy && (
                          <div className={`text-xs mt-0.5 ${overdue ? 'text-[#C93B3B] font-semibold' : 'text-[#576B80]'}`}>
                            Hạn: {vb.hanXuLy}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top text-[13px] whitespace-nowrap">
                        {tab === 'INBOX' ? (
                          myAck ? (
                            <span className={`inline-block px-2 py-0.5 text-xs font-medium border rounded ${RECEIPT_STYLES[myAck.status].cls}`}>
                              {RECEIPT_STYLES[myAck.status].label}
                            </span>
                          ) : (
                            <span className="inline-block px-2 py-0.5 text-xs font-medium border rounded bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]">
                              Chưa tiếp nhận
                            </span>
                          )
                        ) : (
                          <span className="font-mono text-[13px] text-[#123B64] font-semibold">
                            {ackedCount}/{targetCount} đã nhận
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top text-right whitespace-nowrap space-x-2">
                        <button
                          onClick={() => void openDetail(vb)}
                          className="inline-flex items-center gap-1 text-[13px] font-medium text-[#123B64] hover:underline cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" /> Chi tiết
                        </button>
                        {!readOnly && (cityAdmin || (isDistrict && myWardIds.includes(vb.senderDonViId))) && (
                          <button
                            onClick={() => onArchiveDispatch(vb.vanBanId)}
                            title="Lưu trữ văn bản"
                            className="inline-flex items-center gap-1 text-[13px] text-[#576B80] hover:text-[#C93B3B] cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Compose Modal */}
      <Modal
        open={composeOpen}
        title={cityAdmin ? 'Phát hành văn bản tới Xã/Phường' : `Gửi văn bản từ ${primaryWardName} lên Thành phố`}
        onClose={() => setComposeOpen(false)}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-3.5 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">Số / ký hiệu</label>
              <input
                value={soKyHieu}
                onChange={(e) => setSoKyHieu(e.target.value)}
                placeholder={cityAdmin ? 'VD: 15/KH-HĐĐTP' : 'VD: 04/BC-HĐĐX'}
                className="w-full px-3 py-2 text-sm font-mono border border-[#DCE5F0] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">Loại văn bản</label>
              <select
                value={loaiVanBan}
                onChange={(e) => setLoaiVanBan(e.target.value as VanBanType)}
                className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg bg-white"
              >
                {(Object.keys(LOAI_VAN_BAN_LABELS) as VanBanType[]).map((k) => (
                  <option key={k} value={k}>{LOAI_VAN_BAN_LABELS[k]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">Mức độ khẩn</label>
              <select
                value={doKhan}
                onChange={(e) => setDoKhan(e.target.value as VanBanUrgency)}
                className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg bg-white"
              >
                <option value="THUONG">Thường</option>
                <option value="KHAN">Khẩn</option>
                <option value="HOA_TOC">Hỏa tốc</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-medium text-[#475B70] mb-1">Trích yếu nội dung *</label>
            <input
              value={trichYeu}
              onChange={(e) => setTrichYeu(e.target.value)}
              placeholder="VD: Triển khai kế hoạch công tác Đội tháng 01/2027..."
              className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">Ngày ban hành</label>
              <input
                type="date"
                value={ngayBanHanh}
                onChange={(e) => setNgayBanHanh(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">Hạn xử lý / báo cáo (tùy chọn)</label>
              <input
                type="date"
                value={hanXuLy}
                onChange={(e) => setHanXuLy(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-medium text-[#475B70] mb-1">Nội dung / tóm tắt chỉ đạo</label>
            <textarea
              rows={3}
              value={noiDung}
              onChange={(e) => setNoiDung(e.target.value)}
              placeholder="Tóm tắt yêu cầu thực hiện, đối tượng tham gia, lưu ý báo cáo..."
              className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">Tên tài liệu đính kèm</label>
              <input
                value={tepDinhKemTen}
                onChange={(e) => setTepDinhKemTen(e.target.value)}
                placeholder="VD: Ke_hoach_15_HDDTP.pdf"
                className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">Liên kết tải văn bản (Google Drive / PDF)</label>
              <input
                value={tepDinhKemUrl}
                onChange={(e) => setTepDinhKemUrl(e.target.value)}
                placeholder="https://drive.google.com/..."
                className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg"
              />
            </div>
          </div>

          {cityAdmin && (
            <div className="border border-[#DCE5F0] rounded-lg p-3 space-y-2.5 bg-[#F8FBFF]">
              <div className="flex flex-wrap items-center gap-4 text-[13px]">
                <label className="inline-flex items-center gap-2 font-medium text-[#123B64] cursor-pointer">
                  <input
                    type="radio"
                    checked={recipientScope === 'ALL_WARDS'}
                    onChange={() => setRecipientScope('ALL_WARDS')}
                  />
                  Gửi toàn bộ {wards.length} Xã/Phường
                </label>
                <label className="inline-flex items-center gap-2 font-medium text-[#123B64] cursor-pointer">
                  <input
                    type="radio"
                    checked={recipientScope === 'SELECTED_WARDS'}
                    onChange={() => setRecipientScope('SELECTED_WARDS')}
                  />
                  Chọn Xã/Phường cụ thể ({selectedWardIds.length})
                </label>
              </div>
              {recipientScope === 'SELECTED_WARDS' && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={wardPickerSearch}
                      onChange={(e) => setWardPickerSearch(e.target.value)}
                      placeholder="Tìm nhanh xã/phường..."
                      className="flex-1 min-w-[160px] px-2.5 py-1.5 text-sm bg-white border border-[#DCE5F0] rounded"
                    />
                    <button
                      type="button"
                      onClick={() => setSelectedWardIds(wards.filter((w) => w.loaiDonVi === 'PHUONG').map((w) => w.donViId))}
                      className="px-2.5 py-1 text-xs border border-[#C8DDF3] bg-white rounded text-[#123B64] cursor-pointer"
                    >
                      Chọn 31 Phường
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedWardIds(wards.filter((w) => w.loaiDonVi === 'XA').map((w) => w.donViId))}
                      className="px-2.5 py-1 text-xs border border-[#C8DDF3] bg-white rounded text-[#123B64] cursor-pointer"
                    >
                      Chọn 72 Xã
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedWardIds([])}
                      className="px-2.5 py-1 text-xs border border-[#DCE5F0] bg-white rounded text-[#475B70] cursor-pointer"
                    >
                      Bỏ chọn
                    </button>
                  </div>
                  <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1 bg-white border border-[#DCE5F0] rounded p-2">
                    {filteredPickerWards.map((w) => (
                      <label key={w.donViId} className="inline-flex items-center gap-1.5 text-[13px] text-[#12263A] cursor-pointer py-0.5">
                        <input
                          type="checkbox"
                          checked={selectedWardIds.includes(w.donViId)}
                          onChange={(e) =>
                            setSelectedWardIds((prev) =>
                              e.target.checked ? [...prev, w.donViId] : prev.filter((id) => id !== w.donViId)
                            )
                          }
                        />
                        <span className="truncate">{w.tenDonVi}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-[#DCE5F0]">
            <button onClick={() => setComposeOpen(false)} className="px-4 py-2 text-[13px] border border-[#DCE5F0] rounded-lg cursor-pointer">
              Hủy
            </button>
            <button
              onClick={handleSubmitCompose}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-lg cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Gửi văn bản
            </button>
          </div>
        </div>
      </Modal>

      {/* Detail Modal */}
      <Modal
        open={Boolean(liveDetail)}
        title={liveDetail ? `${liveDetail.soKyHieu} — ${LOAI_VAN_BAN_LABELS[liveDetail.loaiVanBan]}` : ''}
        onClose={() => setDetailTarget(null)}
        maxWidth="max-w-3xl"
      >
        {liveDetail && (
          <div className="space-y-4 text-sm">
            <div className="space-y-2 border-b border-[#EAF0F7] pb-3">
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className={`px-2 py-0.5 text-xs font-semibold border rounded ${DO_KHAN_STYLES[liveDetail.doKhan].cls}`}>
                  {DO_KHAN_STYLES[liveDetail.doKhan].label}
                </span>
                <span className="text-[#475B70]">
                  Ban hành: <strong className="text-[#12263A]">{liveDetail.ngayBanHanh}</strong>
                </span>
                {liveDetail.hanXuLy && (
                  <span className="text-[#475B70]">
                    · Hạn xử lý: <strong className={isPastDue(liveDetail.hanXuLy) ? 'text-[#C93B3B]' : 'text-[#12263A]'}>{liveDetail.hanXuLy}</strong>
                  </span>
                )}
              </div>
              <h3 className="text-base font-bold text-[#123B64] leading-snug">{liveDetail.trichYeu}</h3>
              <div className="text-[13px] text-[#475B70]">
                Đơn vị gửi: <strong className="text-[#12263A]">{liveDetail.senderDonViName}</strong> ({liveDetail.senderName})
              </div>
              {liveDetail.noiDung && (
                <div className="bg-[#F8FBFF] border border-[#DCE5F0] rounded-lg p-3 text-[#12263A] whitespace-pre-wrap leading-relaxed">
                  {liveDetail.noiDung}
                </div>
              )}
              {sanitizeHttpUrl(liveDetail.tepDinhKemUrl) && (
                <a
                  href={sanitizeHttpUrl(liveDetail.tepDinhKemUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-[#123B64] bg-[#EAF3FC] hover:bg-[#D7E8F9] border border-[#C8DDF3] rounded-lg"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Mở tài liệu: {liveDetail.tepDinhKemTen || 'Tài liệu đính kèm'}
                </a>
              )}
            </div>

            {/* Action panel for recipient */}
            {!readOnly &&
              ((cityAdmin && liveDetail.direction === 'WARD_TO_CITY') ||
                (isDistrict && liveDetail.direction === 'CITY_TO_WARD')) && (
              <div className="bg-[#FFFBEB] border border-[#FCD34D] rounded-lg p-3.5 space-y-2.5">
                <div className="text-[13px] font-semibold text-[#92400E]">
                  Xác nhận tiếp nhận &amp; phản hồi ({cityAdmin ? 'Hội đồng Đội TP Cần Thơ' : primaryWardName})
                </div>
                <textarea
                  rows={2}
                  value={receiptNote}
                  onChange={(e) => setReceiptNote(e.target.value)}
                  placeholder="Ghi chú tiến độ thực hiện / báo cáo nhanh (tùy chọn)..."
                  className="w-full px-3 py-2 text-sm bg-white border border-[#FDE68A] rounded-lg"
                />
                <input
                  value={receiptUrl}
                  onChange={(e) => setReceiptUrl(e.target.value)}
                  placeholder="Liên kết báo cáo / minh chứng phản hồi (https://drive.google.com/...)"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#FDE68A] rounded-lg"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => handleConfirmReceipt(liveDetail, 'DA_TIEP_NHAN')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-[#123B64] bg-white hover:bg-[#F5F8FC] border border-[#C8DDF3] rounded-lg cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5" /> Xác nhận đã tiếp nhận
                  </button>
                  <button
                    onClick={() => handleConfirmReceipt(liveDetail, 'HOAN_THANH')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-semibold text-white bg-[#1E7E5A] hover:bg-[#166547] rounded-lg cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Báo cáo hoàn thành
                  </button>
                </div>
              </div>
            )}

            {/* Tracking table for City viewing outgoing dispatch */}
            {cityReader && liveDetail.direction === 'CITY_TO_WARD' && (
              <div className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-sm font-bold text-[#123B64]">
                    Tình hình tiếp nhận của Xã/Phường {loadingReceipts ? '(đang tải...)' : ''}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      value={wardReceiptFilter}
                      onChange={(e) => setWardReceiptFilter(e.target.value)}
                      placeholder="Lọc xã/phường..."
                      className="px-2.5 py-1.5 text-sm border border-[#DCE5F0] rounded-lg"
                    />
                    <button
                      onClick={() => handleExportReceiptsCsv(liveDetail)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-[13px] font-medium text-[#123B64] bg-white border border-[#DCE5F0] rounded-lg cursor-pointer hover:bg-[#F5F8FC] whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" /> Xuất CSV
                    </button>
                  </div>
                </div>
                <div className="max-h-60 overflow-y-auto border border-[#DCE5F0] rounded-lg">
                  <table className="w-full text-[13px]">
                    <thead className="bg-[#F5F8FC] text-[#475B70] sticky top-0">
                      <tr>
                        <th className="px-3 py-2 text-left">Xã/Phường</th>
                        <th className="px-3 py-2 text-left">Trạng thái</th>
                        <th className="px-3 py-2 text-left">Ghi chú / Link</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAF0F7]">
                      {getTargetWardsForDispatch(liveDetail)
                        .filter((w) =>
                          !wardReceiptFilter.trim()
                            ? true
                            : w.tenDonVi.toLowerCase().includes(wardReceiptFilter.trim().toLowerCase())
                        )
                        .map((w) => {
                          const ack = liveDetail.acks?.[w.donViId];
                          const safeReplyUrl = sanitizeHttpUrl(ack?.responseUrl);
                          return (
                            <tr key={w.donViId}>
                              <td className="px-3 py-2 font-medium text-[#12263A]">{w.tenDonVi}</td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                {ack ? (
                                  <span className={`px-2 py-0.5 text-xs font-medium border rounded ${RECEIPT_STYLES[ack.status].cls}`}>
                                    {RECEIPT_STYLES[ack.status].label}
                                  </span>
                                ) : (
                                  <span className="text-[#576B80]">Chưa tiếp nhận</span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-[#475B70]">
                                {ack?.note && <div>{ack.note}</div>}
                                {safeReplyUrl && (
                                  <a
                                    href={safeReplyUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[#1565C0] hover:underline"
                                  >
                                    <ExternalLink className="w-3 h-3" /> Xem link
                                  </a>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* City status for Ward viewing outgoing dispatch */}
            {isDistrict && liveDetail.direction === 'WARD_TO_CITY' && (
              <div className="bg-[#F8FBFF] border border-[#DCE5F0] rounded-lg p-3 space-y-1 text-[13px]">
                <div className="font-semibold text-[#123B64]">Phản hồi từ Hội đồng Đội TP Cần Thơ</div>
                {liveDetail.acks?.['DV-TPCT'] ? (
                  <>
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 text-xs font-medium border rounded ${RECEIPT_STYLES[liveDetail.acks['DV-TPCT'].status].cls}`}>
                        {RECEIPT_STYLES[liveDetail.acks['DV-TPCT'].status].label}
                      </span>
                      <span className="text-[#576B80]">
                        {new Date(liveDetail.acks['DV-TPCT'].updatedAt).toLocaleString('vi-VN')}
                      </span>
                    </div>
                    {liveDetail.acks['DV-TPCT'].note && (
                      <div className="text-[#12263A] mt-1">{liveDetail.acks['DV-TPCT'].note}</div>
                    )}
                  </>
                ) : (
                  <div className="text-[#576B80]">Đang chờ Hội đồng Đội Thành phố tiếp nhận.</div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
