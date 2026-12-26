import { REPORT_TYPES } from '../data/criteriaConfig';
import {
  DatabaseState,
  ReportTypeCode,
  ScoringRunRecord,
  WorkflowStatus,
} from '../types/schema';
import {
  countCriterion22Deduplicated,
  matchesRecordSchoolYear,
  runScoringEngine,
} from './scoringEngine';

export interface ReportOperationalMetric {
  code: string;
  label: string;
  value: number | null;
  denominator?: number | null;
  ratioPercent?: number | null;
  unit: string;
  statusNote: string;
}

export interface ReportUnitComparisonRow {
  unitId: string;
  unitCode: string;
  unitName: string;
  unitType: 'LIEN_DOI' | 'XA_PHUONG';
  childrenCount: number;
  achievedPoints: number;
  applicableMaxPoints: number;
  finalScore100: number;
  noDataCount: number;
  zeroExecutionCount: number;
  dataNote: string;
}

export interface ReportNarrativeSections {
  opening: string;
  strengths: string[];
  limitations: string[];
  difficulties: string[];
  recommendations: string[];
  directions: string[];
}

export interface StructuredReportData {
  reportType: ReportTypeCode;
  reportTypeLabel: string;
  title: string;
  schoolYear: string;
  phamVi: 'LIEN_DOI' | 'XA_PHUONG' | 'THANH_PHO';
  scopeLabel: string;
  donViId?: string;
  lienDoiId?: string;
  organizationHeader: string;
  upperOrganizationHeader: string;
  recipientLine: string;
  signerTitle: string;
  mode: 'DRY_RUN' | 'OFFICIAL_LOCKED';
  modeLabel: string;
  generatedAt: string;
  generatedBy: string;
  score: ScoringRunRecord;
  metrics: ReportOperationalMetric[];
  childComparison: ReportUnitComparisonRow[];
  missingLienDoiNames: string[];
  missingLienDois: Array<{
    lienDoiId: string;
    maLienDoi: string;
    tenLienDoi: string;
    tenDonVi: string;
  }>;
  pendingRevisionCount: number;
  unremediatedInspectionCount: number;
  coThieuDuLieu: boolean;
  sections: ReportNarrativeSections;
}

const PERIOD_RANK: Record<string, number> = {
  DAU_NAM: 1,
  GIUA_NAM: 2,
  HK1: 3,
  HK2: 4,
  CA_NAM: 5,
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function pct(num: number | null, den: number | null): number | null {
  if (num === null || den === null || den <= 0) return null;
  return round2((num / den) * 100);
}

function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  return /^https?:\/\/[^\s]+$/i.test(url.trim());
}

/**
 * Tổng hợp báo cáo sơ kết / tổng kết công tác Đội hoàn toàn từ dữ liệu thực tế trong db.
 * Tuyệt đối không bịa đặt số liệu, thành tích hay ngưỡng xếp loại thi đua chưa được TP cung cấp.
 */
export function buildStructuredReport(
  db: DatabaseState,
  params: {
    reportType: ReportTypeCode;
    phamVi: 'LIEN_DOI' | 'XA_PHUONG' | 'THANH_PHO';
    donViId?: string;
    lienDoiId?: string;
    schoolYear?: string;
    generatedBy: string;
  }
): StructuredReportData {
  const { reportType, phamVi, generatedBy } = params;
  const targetSchoolYear = String(params.schoolYear || db.schoolYear || '2026-2027').trim();
  const inYear = (sy?: string) => matchesRecordSchoolYear(sy, targetSchoolYear);
  const mode: 'DRY_RUN' | 'OFFICIAL_LOCKED' =
    reportType === 'TONG_KET_NAM' ? 'OFFICIAL_LOCKED' : 'DRY_RUN';
  const allowedStatuses = new Set<WorkflowStatus>(
    mode === 'OFFICIAL_LOCKED'
      ? ['APPROVED', 'LOCKED']
      : ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'LOCKED']
  );

  // Xác định đối tượng báo cáo
  const selectedWard =
    phamVi === 'XA_PHUONG'
      ? db.DON_VI.find((d) => d.donViId === params.donViId && d.recordStatus === 'ACTIVE') ||
        db.DON_VI.find((d) => d.loaiDonVi !== 'THANH_PHO' && d.recordStatus === 'ACTIVE')
      : undefined;

  const selectedLD =
    phamVi === 'LIEN_DOI'
      ? db.LIEN_DOI.find((l) => l.lienDoiId === params.lienDoiId && l.recordStatus === 'ACTIVE') ||
        db.LIEN_DOI.find((l) => l.recordStatus === 'ACTIVE')
      : undefined;

  const effectiveDonViId = phamVi === 'XA_PHUONG' ? selectedWard?.donViId : undefined;
  const effectiveLienDoiId = phamVi === 'LIEN_DOI' ? selectedLD?.lienDoiId : undefined;

  const reportTypeLabel =
    REPORT_TYPES.find((r) => r.code === reportType)?.label || reportType;

  // Chạy bộ máy tính điểm chuẩn Giai đoạn 4 (lọc chặt theo targetSchoolYear)
  const score = runScoringEngine(db, {
    phamVi,
    donViId: effectiveDonViId,
    lienDoiId: effectiveLienDoiId,
    schoolYear: targetSchoolYear,
    kyDanhGia: reportType,
    mode,
    calculatedBy: generatedBy,
  });

  // Lọc đơn vị và Liên đội ACTIVE đúng phạm vi
  const activeWards = db.DON_VI.filter((d) => {
    if (d.recordStatus !== 'ACTIVE' || d.loaiDonVi === 'THANH_PHO') return false;
    if (phamVi === 'XA_PHUONG' && effectiveDonViId) return d.donViId === effectiveDonViId;
    return true;
  });
  const activeWardIds = new Set(activeWards.map((d) => d.donViId));

  const activeLDs = db.LIEN_DOI.filter((l) => {
    if (l.recordStatus !== 'ACTIVE') return false;
    if (phamVi === 'LIEN_DOI' && effectiveLienDoiId) return l.lienDoiId === effectiveLienDoiId;
    if (phamVi === 'XA_PHUONG' && effectiveDonViId) return l.donViId === effectiveDonViId;
    return activeWardIds.has(l.donViId);
  });
  const activeLDIds = new Set(activeLDs.map((l) => l.lienDoiId));

  const totalPlannedLD =
    phamVi === 'LIEN_DOI'
      ? activeLDs.length
      : activeWards.reduce((s, d) => s + (d.soLienDoiKeHoach || 0), 0);
  const totalChildren = activeLDs.reduce((s, l) => s + (l.tongSoThieuNhi || 0), 0);

  // Lọc bản ghi theo phạm vi, năm học & trạng thái (không cộng dồn giữa các năm học)
  const tcRows = db.TO_CHUC_DOI.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );
  const tgRows = db.THAM_GIA.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );
  const hdRows = db.HOAT_DONG.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );
  const rlRows = db.REN_LUYEN.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );
  const htRows = db.HO_TRO.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );
  const qteRows = db.QUYEN_TRE_EM.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );
  const bvteRows = db.BAO_VE_TRE_EM.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );
  const ktRows = db.KIEM_TRA.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );
  const dmRows = db.DOI_MOI.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );

  // Chống cộng trùng nhiều kỳ cho TO_CHUC_DOI (lấy kỳ mới nhất theo từng Liên đội)
  const latestTCByLD = new Map<string, (typeof tcRows)[number]>();
  for (const r of tcRows) {
    const prev = latestTCByLD.get(r.lienDoiId);
    const rank = PERIOD_RANK[r.kyBaoCao] || 0;
    const prevRank = prev ? PERIOD_RANK[prev.kyBaoCao] || 0 : -1;
    if (!prev || rank > prevRank) {
      latestTCByLD.set(r.lienDoiId, r);
    }
  }
  const latestTC = Array.from(latestTCByLD.values());

  const totalDoiVien = latestTC.length > 0 ? latestTC.reduce((s, r) => s + r.soDoiVien, 0) : null;
  const totalNhiDong = latestTC.length > 0 ? latestTC.reduce((s, r) => s + r.soNhiDong, 0) : null;
  const totalChiDoi = latestTC.length > 0 ? latestTC.reduce((s, r) => s + r.soChiDoi, 0) : null;
  const totalChiDoiManh = latestTC.length > 0 ? latestTC.reduce((s, r) => s + r.soChiDoiManh, 0) : null;

  // Chống cộng trùng 2.1 (max theo Liên đội)
  const maxTGByLD = new Map<string, number>();
  for (const r of tgRows) {
    const prev = maxTGByLD.get(r.lienDoiId) ?? -1;
    if (r.soThieuNhiThamGiaDinhKy > prev) maxTGByLD.set(r.lienDoiId, r.soThieuNhiThamGiaDinhKy);
  }
  const totalThamGiaDK = maxTGByLD.size > 0 ? Array.from(maxTGByLD.values()).reduce((s, v) => s + v, 0) : null;

  // Sân chơi TW 2.2 (lọc trùng trong cùng sân chơi & đúng năm học)
  const validPGs = new Set(
    db.SAN_CHOI_TW.filter((s) => s.recordStatus === 'ACTIVE' && inYear(s.schoolYear)).map((s) => s.sanChoiId)
  );
  const sc22 = countCriterion22Deduplicated(
    db.THAM_GIA_SAN_CHOI,
    validPGs,
    activeLDIds,
    allowedStatuses,
    targetSchoolYear
  );

  // Rèn luyện
  const rldvDK = rlRows.length > 0 ? rlRows.reduce((s, r) => s + r.tongDoiVienDangKyRLDV, 0) : null;
  const rldvHT = rlRows.length > 0 ? rlRows.reduce((s, r) => s + r.soDoiVienHoanThanhRLDV, 0) : null;
  const cnbhLD = rlRows.length > 0 ? rlRows.reduce((s, r) => s + r.soChauNgoanBacHoCapLD, 0) : null;

  // Hỗ trợ thiếu nhi
  const canHoTro = htRows.length > 0 ? htRows.reduce((s, r) => s + r.tongThieuNhiKhoKhanCanHoTro, 0) : null;
  const duocHoTro = htRows.length > 0 ? htRows.reduce((s, r) => s + r.soThieuNhiDuocHoTro, 0) : null;
  const tongKinhPhi = htRows.length > 0 ? htRows.reduce((s, r) => s + r.tongGiaTriHoTroVND, 0) : null;
  const congTrinhMN = htRows.length > 0 ? htRows.reduce((s, r) => s + r.soCongTrinhMangNon, 0) : null;

  // Quyền & Bảo vệ trẻ em
  const tongDienDan = qteRows.length > 0 ? qteRows.reduce((s, r) => s + r.soDienDanTreEm, 0) : null;
  const kienNghiTN = qteRows.length > 0 ? qteRows.reduce((s, r) => s + r.soKienNghiTiepNhan, 0) : null;
  const kienNghiGQ = qteRows.length > 0 ? qteRows.reduce((s, r) => s + r.soKienNghiDaGiaiQuyet, 0) : null;
  const tongChuyenDeBV =
    bvteRows.length > 0
      ? bvteRows.reduce(
          (s, r) =>
            s + r.soChuyenDePhongChongXamHai + r.soChuyenDeAnToanMang + r.soChuyenDePhongChongDuoiNuoc,
          0
        )
      : null;

  // Hoạt động & minh chứng hợp lệ
  const validEvidenceHD = hdRows.filter((r) => r.coMinhChung && isSafeHttpUrl(r.linkMinhChung)).length;

  // Kiểm tra & khắc phục
  const daKhacPhuc = ktRows.filter((r) => r.daKhacPhuc).length;
  const unremediatedInspectionCount = ktRows.length - daKhacPhuc;

  // Đổi mới
  const dmSo = dmRows.filter((r) => r.linhVuc === 'CHUYEN_DOI_SO').length;
  const dmNhanRong = dmRows.filter((r) => r.khaNangNhanRong).length;

  // Liên đội thiếu hồ sơ tổ chức Đội & bản ghi NEED_REVISION
  const wardNameById = new Map(db.DON_VI.map((d) => [d.donViId, d.tenDonVi]));
  const missingLienDois = activeLDs
    .filter((l) => !tcRows.some((r) => r.lienDoiId === l.lienDoiId))
    .map((l) => ({
      lienDoiId: l.lienDoiId,
      maLienDoi: l.maLienDoi,
      tenLienDoi: l.tenLienDoi,
      tenDonVi: wardNameById.get(l.donViId) || l.donViId,
    }));
  const missingLienDoiNames = missingLienDois.map((l) => l.tenLienDoi);

  const reviewTables = [
    db.TO_CHUC_DOI,
    db.REN_LUYEN,
    db.HO_TRO,
    db.QUYEN_TRE_EM,
    db.BAO_VE_TRE_EM,
  ];
  const pendingRevisionCount = reviewTables.reduce(
    (sum, rows) =>
      sum +
      rows.filter(
        (r) =>
          r.recordStatus === 'ACTIVE' &&
          inYear(r.schoolYear) &&
          activeLDIds.has(r.lienDoiId) &&
          r.status === 'NEED_REVISION'
      ).length,
    0
  );

  const metrics: ReportOperationalMetric[] = [
    {
      code: 'TC-01',
      label: 'Liên đội đang hoạt động / Kế hoạch',
      value: activeLDs.length,
      denominator: totalPlannedLD,
      ratioPercent: pct(activeLDs.length, totalPlannedLD),
      unit: 'Liên đội',
      statusNote: 'Đã loại trừ đơn vị sáp nhập (MERGED)',
    },
    {
      code: 'TC-02',
      label: 'Tổng số thiếu nhi trong phạm vi',
      value: totalChildren,
      denominator: null,
      ratioPercent: null,
      unit: 'em',
      statusNote: 'Mẫu số chuẩn từ bảng LIEN_DOI',
    },
    {
      code: 'TC-03',
      label: 'Tổng số đội viên và nhi đồng (kỳ mới nhất)',
      value: totalDoiVien !== null && totalNhiDong !== null ? totalDoiVien + totalNhiDong : null,
      denominator: totalChildren,
      ratioPercent:
        totalDoiVien !== null && totalNhiDong !== null ? pct(totalDoiVien + totalNhiDong, totalChildren) : null,
      unit: 'em',
      statusNote:
        latestTC.length > 0
          ? `${totalDoiVien!.toLocaleString('vi-VN')} đội viên, ${totalNhiDong!.toLocaleString('vi-VN')} nhi đồng`
          : 'Chưa cập nhật',
    },
    {
      code: 'TC-04',
      label: 'Chi đội đạt danh hiệu Chi đội mạnh',
      value: totalChiDoiManh,
      denominator: totalChiDoi,
      ratioPercent: pct(totalChiDoiManh, totalChiDoi),
      unit: 'Chi đội',
      statusNote: latestTC.length > 0 ? 'Tổng hợp kỳ mới nhất' : 'Chưa cập nhật',
    },
    {
      code: 'TG-01',
      label: 'Thiếu nhi tham gia hoạt động định kỳ (2.1)',
      value: totalThamGiaDK,
      denominator: totalChildren,
      ratioPercent: pct(totalThamGiaDK, totalChildren),
      unit: 'em',
      statusNote: maxTGByLD.size > 0 ? 'Đã khử cộng trùng nhiều kỳ' : 'Chưa cập nhật',
    },
    {
      code: 'TG-02',
      label: 'Lượt tham gia sân chơi TW đã lọc trùng (2.2)',
      value: sc22.rawCount > 0 ? sc22.dedupedCount : null,
      denominator: totalChildren,
      ratioPercent: sc22.rawCount > 0 ? pct(sc22.dedupedCount, totalChildren) : null,
      unit: 'lượt',
      statusNote:
        sc22.rawCount > 0
          ? `Loại ${sc22.duplicatesRemovedWithinSamePlayground} lượt lặp cùng sân chơi`
          : 'Chưa cập nhật',
    },
    {
      code: 'RL-01',
      label: 'Đội viên hoàn thành chương trình RLĐV',
      value: rldvHT,
      denominator: rldvDK,
      ratioPercent: pct(rldvHT, rldvDK),
      unit: 'đội viên',
      statusNote: rlRows.length > 0 ? `${cnbhLD!.toLocaleString('vi-VN')} CNBH cấp Liên đội` : 'Chưa cập nhật',
    },
    {
      code: 'HT-01',
      label: 'Thiếu nhi hoàn cảnh khó khăn được hỗ trợ',
      value: duocHoTro,
      denominator: canHoTro,
      ratioPercent: pct(duocHoTro, canHoTro),
      unit: 'em',
      statusNote:
        htRows.length > 0
          ? `Kinh phí: ${tongKinhPhi!.toLocaleString('vi-VN')} VNĐ · ${congTrinhMN} CT Măng non`
          : 'Chưa cập nhật',
    },
    {
      code: 'QT-01',
      label: 'Kiến nghị trẻ em được giải quyết / phản hồi',
      value: kienNghiGQ,
      denominator: kienNghiTN,
      ratioPercent: pct(kienNghiGQ, kienNghiTN),
      unit: 'kiến nghị',
      statusNote:
        qteRows.length > 0 ? `${tongDienDan} diễn đàn trẻ em đã tổ chức` : 'Chưa cập nhật',
    },
    {
      code: 'BV-01',
      label: 'Chuyên đề phòng ngừa xâm hại, AT mạng, đuối nước',
      value: tongChuyenDeBV,
      denominator: null,
      ratioPercent: null,
      unit: 'chuyên đề',
      statusNote: bvteRows.length > 0 ? `${bvteRows.length} báo cáo hợp lệ` : 'Chưa cập nhật',
    },
    {
      code: 'HD-01',
      label: 'Hoạt động cơ sở có minh chứng URL hợp lệ (6.2)',
      value: hdRows.length > 0 ? validEvidenceHD : null,
      denominator: hdRows.length > 0 ? hdRows.length : null,
      ratioPercent: hdRows.length > 0 ? pct(validEvidenceHD, hdRows.length) : null,
      unit: 'hoạt động',
      statusNote: hdRows.length > 0 ? 'Bắt buộc đường dẫn http(s)://' : 'Chưa cập nhật',
    },
    {
      code: 'KT-01',
      label: 'Biên bản kiểm tra đã khắc phục hạn chế (6.3)',
      value: ktRows.length > 0 ? daKhacPhuc : null,
      denominator: ktRows.length > 0 ? ktRows.length : null,
      ratioPercent: ktRows.length > 0 ? pct(daKhacPhuc, ktRows.length) : null,
      unit: 'lượt',
      statusNote: ktRows.length > 0 ? `Chưa khắc phục: ${unremediatedInspectionCount}` : 'Chưa cập nhật',
    },
    {
      code: 'DM-01',
      label: 'Mô hình đổi mới, sáng tạo được ghi nhận',
      value: dmRows.length > 0 ? dmRows.length : null,
      denominator: null,
      ratioPercent: null,
      unit: 'mô hình',
      statusNote:
        dmRows.length > 0
          ? `Chuyển đổi số: ${dmSo} · Có thể nhân rộng: ${dmNhanRong}`
          : 'Chưa cập nhật',
    },
  ];

  // Bảng so sánh cấp con (TP -> Xã/phường; Xã/phường -> Liên đội; Liên đội -> rỗng)
  let childComparison: ReportUnitComparisonRow[] = [];
  if (phamVi === 'THANH_PHO') {
    childComparison = activeWards
      .map((dv) => {
        const s = runScoringEngine(db, {
          phamVi: 'XA_PHUONG',
          donViId: dv.donViId,
          schoolYear: targetSchoolYear,
          kyDanhGia: reportType,
          mode,
          calculatedBy: generatedBy,
        });
        const dvChildren = db.LIEN_DOI.filter(
          (l) => l.recordStatus === 'ACTIVE' && l.donViId === dv.donViId
        ).reduce((acc, l) => acc + l.tongSoThieuNhi, 0);
        return {
          unitId: dv.donViId,
          unitCode: dv.maDonVi,
          unitName: dv.tenDonVi,
          unitType: 'XA_PHUONG' as const,
          childrenCount: dvChildren,
          achievedPoints: s.totalAchievedPoints,
          applicableMaxPoints: s.totalApplicableMaxPoints,
          finalScore100: s.finalScore100,
          noDataCount: s.noDataCriteriaCount,
          zeroExecutionCount: s.zeroExecutionCount || 0,
          dataNote:
            s.noDataCriteriaCount > 0
              ? `Thiếu/chờ N/A: ${s.noDataCriteriaCount} tiêu chí`
              : 'Đủ dữ liệu tổng hợp',
        };
      })
      .sort((a, b) => b.finalScore100 - a.finalScore100);
  } else if (phamVi === 'XA_PHUONG') {
    childComparison = activeLDs
      .map((ld) => {
        const s = runScoringEngine(db, {
          phamVi: 'LIEN_DOI',
          lienDoiId: ld.lienDoiId,
          schoolYear: targetSchoolYear,
          kyDanhGia: reportType,
          mode,
          calculatedBy: generatedBy,
        });
        return {
          unitId: ld.lienDoiId,
          unitCode: ld.maLienDoi,
          unitName: ld.tenLienDoi,
          unitType: 'LIEN_DOI' as const,
          childrenCount: ld.tongSoThieuNhi,
          achievedPoints: s.totalAchievedPoints,
          applicableMaxPoints: s.totalApplicableMaxPoints,
          finalScore100: s.finalScore100,
          noDataCount: s.noDataCriteriaCount,
          zeroExecutionCount: s.zeroExecutionCount || 0,
          dataNote:
            s.noDataCriteriaCount > 0
              ? `Thiếu/chờ N/A: ${s.noDataCriteriaCount} tiêu chí`
              : 'Đủ dữ liệu tổng hợp',
        };
      })
      .sort((a, b) => b.finalScore100 - a.finalScore100);
  }

  // Phân tích ưu điểm, hạn chế, khó khăn, kiến nghị, phương hướng THUẦN TỪ DỮ LIỆU THỰC
  const allCriteria = score.indicators.flatMap((i) => i.criteria);
  const strongCriteria = allCriteria
    .filter((c) => c.dataStatus === 'HAS_DATA' && c.ratioPercent !== null && c.ratioPercent >= 80)
    .sort((a, b) => (b.ratioPercent || 0) - (a.ratioPercent || 0))
    .slice(0, 6);
  const weakCriteria = allCriteria
    .filter(
      (c) =>
        c.dataStatus === 'ZERO_EXECUTION' ||
        (c.dataStatus === 'HAS_DATA' && c.ratioPercent !== null && c.ratioPercent < 60)
    )
    .slice(0, 6);
  const noDataCriteria = allCriteria.filter((c) => c.dataStatus === 'NO_DATA');
  const pendingNACriteria = allCriteria.filter((c) => c.dataStatus === 'NA_PENDING_CONFIRMATION');

  const scopeLabel =
    phamVi === 'THANH_PHO'
      ? 'Toàn Thành phố Cần Thơ'
      : phamVi === 'XA_PHUONG'
      ? selectedWard?.tenDonVi || 'Xã / Phường'
      : selectedLD?.tenLienDoi || 'Liên đội';

  const organizationHeader =
    phamVi === 'THANH_PHO'
      ? 'HỘI ĐỒNG ĐỘI THÀNH PHỐ CẦN THƠ'
      : phamVi === 'XA_PHUONG'
      ? `HỘI ĐỒNG ĐỘI ${(selectedWard?.tenDonVi || 'XÃ/PHƯỜNG').toUpperCase()}`
      : (selectedLD?.tenLienDoi || 'LIÊN ĐỘI').toUpperCase();

  const upperOrganizationHeader =
    phamVi === 'THANH_PHO'
      ? 'THÀNH ĐOÀN CẦN THƠ'
      : phamVi === 'XA_PHUONG'
      ? 'HỘI ĐỒNG ĐỘI TP CẦN THƠ'
      : `HỘI ĐỒNG ĐỘI ${(db.DON_VI.find((d) => d.donViId === selectedLD?.donViId)?.tenDonVi || 'XÃ/PHƯỜNG').toUpperCase()}`;

  const recipientLine =
    phamVi === 'THANH_PHO'
      ? 'Hội đồng Đội Trung ương; Thường trực Thành đoàn Cần Thơ'
      : phamVi === 'XA_PHUONG'
      ? 'Hội đồng Đội Thành phố Cần Thơ; Ban Thường vụ Đoàn xã/phường'
      : 'Hội đồng Đội xã/phường; Ban Giám hiệu nhà trường';

  const signerTitle =
    phamVi === 'THANH_PHO'
      ? 'TM. HỘI ĐỒNG ĐỘI THÀNH PHỐ CẦN THƠ'
      : phamVi === 'XA_PHUONG'
      ? 'TM. HỘI ĐỒNG ĐỘI XÃ / PHƯỜNG'
      : 'TM. BAN CHỈ HUY LIÊN ĐỘI';

  const modeLabel =
    mode === 'OFFICIAL_LOCKED'
      ? 'Chính thức (chỉ tính bản ghi đã xác nhận / đã khóa: APPROVED, LOCKED)'
      : 'Sơ kết / Tạm tính (gồm bản ghi đã gửi duyệt, đang kiểm tra, đã xác nhận, đã khóa)';

  const opening = `Thực hiện Chương trình công tác Đội và phong trào thiếu nhi năm học ${targetSchoolYear} của Hội đồng Đội Thành phố Cần Thơ, ${scopeLabel} trân trọng báo cáo ${reportTypeLabel.toLowerCase()} trên cơ sở số liệu tổng hợp tự động từ hệ thống (${modeLabel}). Hệ thống chỉ phản ánh số liệu thực tế đã được ghi nhận và không tự đặt ngưỡng xếp loại thi đua khi chưa có văn bản hướng dẫn chính thức.`;

  const strengths: string[] = [];
  if (strongCriteria.length > 0) {
    strongCriteria.forEach((c) => {
      strengths.push(
        `Tiêu chí ${c.code} (${c.name}): đạt ${c.numerator?.toLocaleString('vi-VN')}/${c.denominator?.toLocaleString('vi-VN')} (${c.ratioPercent}%), ghi nhận ${c.actualScore.toFixed(2)}/${c.maxPoints} điểm.`
      );
    });
  } else {
    strengths.push(
      'Chưa có tiêu chí nào đạt từ 80% trở lên trong phạm vi dữ liệu đã ghi nhận ở chế độ báo cáo này (không suy diễn thêm thành tích).'
    );
  }
  if (tongKinhPhi !== null && tongKinhPhi > 0) {
    strengths.push(
      `Công tác chăm lo thiếu nhi có hoàn cảnh khó khăn ghi nhận ${duocHoTro?.toLocaleString('vi-VN') ?? 0} em được hỗ trợ với tổng nguồn lực ${tongKinhPhi.toLocaleString('vi-VN')} đồng.`
    );
  }

  const limitations: string[] = [];
  if (weakCriteria.length > 0) {
    weakCriteria.forEach((c) => {
      if (c.dataStatus === 'ZERO_EXECUTION') {
        limitations.push(
          `Tiêu chí ${c.code} (${c.name}): đã có dữ liệu báo cáo nhưng kết quả thực hiện bằng 0 (${c.numerator}/${c.denominator}), chưa phát sinh điểm số (0/${c.maxPoints}).`
        );
      } else {
        limitations.push(
          `Tiêu chí ${c.code} (${c.name}): tỷ lệ thực hiện còn thấp (${c.ratioPercent}%, đạt ${c.actualScore.toFixed(2)}/${c.maxPoints} điểm).`
        );
      }
    });
  }
  if (unremediatedInspectionCount > 0) {
    limitations.push(
      `Còn ${unremediatedInspectionCount} biên bản kiểm tra chưa hoàn tất báo cáo khắc phục hạn chế (tiêu chí 6.3).`
    );
  }
  if (pendingRevisionCount > 0) {
    limitations.push(
      `Hiện có ${pendingRevisionCount} bản ghi nghiệp vụ đang ở trạng thái yêu cầu bổ sung (NEED_REVISION), ảnh hưởng trực tiếp đến tiêu chí 7.2.`
    );
  }
  if (limitations.length === 0) {
    limitations.push(
      'Trong phạm vi dữ liệu đã xác nhận, chưa ghi nhận tiêu chí nào có tỷ lệ dưới 60% hoặc kết quả thực hiện bằng 0.'
    );
  }

  const difficulties: string[] = [];
  if (noDataCriteria.length > 0) {
    difficulties.push(
      `Còn ${noDataCriteria.length} tiêu chí chưa có dữ liệu báo cáo (${noDataCriteria.map((c) => c.code).join(', ')}); hệ thống không tự động miễn điểm do thiếu dữ liệu.`
    );
  }
  if (pendingNACriteria.length > 0) {
    difficulties.push(
      `Còn ${pendingNACriteria.length} tiêu chí có mẫu số bằng 0 đang chờ Hội đồng Đội Thành phố xác nhận N/A (${pendingNACriteria.map((c) => c.code).join(', ')}).`
    );
  }
  if (missingLienDoiNames.length > 0) {
    difficulties.push(
      `Còn ${missingLienDoiNames.length} Liên đội chưa hoàn tất cập nhật hồ sơ tổ chức Đội trong phạm vi (${missingLienDoiNames.slice(0, 5).join(', ')}${missingLienDoiNames.length > 5 ? '...' : ''}).`
    );
  }
  difficulties.push(
    'Một số cấu hình trọng số chi tiết, ngưỡng xếp loại thi đua và đặc biệt nội dung tiêu chí 2.3 (mã PC-07) đang chờ văn bản gốc Bộ chỉ số năm học 2026–2027 từ Hội đồng Đội Thành phố xác nhận chính thức.'
  );

  const recommendations: string[] = [];
  if (phamVi === 'LIEN_DOI') {
    recommendations.push(
      'Đề nghị Hội đồng Đội xã/phường và Ban Giám hiệu nhà trường tiếp tục tạo điều kiện về thời gian, cơ sở vật chất và kiểm duyệt kịp thời các số liệu báo cáo đã gửi.'
    );
    recommendations.push(
      'Đề nghị Hội đồng Đội Thành phố sớm ban hành hướng dẫn chính thức về phân bổ điểm chi tiết, tiêu chí 2.3 (PC-07) và quy trình xác nhận tiêu chí không có đối tượng (N/A).'
    );
  } else if (phamVi === 'XA_PHUONG') {
    recommendations.push(
      'Đề nghị Ban Giám hiệu các trường chỉ đạo Giáo viên Tổng phụ trách Đội rà soát minh chứng hợp lệ (đường dẫn http/https) và hoàn tất cập nhật các bản ghi còn thiếu.'
    );
    recommendations.push(
      'Đề nghị Hội đồng Đội Thành phố sớm xác nhận chính thức danh mục sân chơi Trung ương năm học 2026–2027 (tiêu chí 2.2), tiêu chí 2.3 (PC-07) và các mốc thời hạn nộp báo cáo.'
    );
  } else {
    recommendations.push(
      'Đề nghị Hội đồng Đội Trung ương sớm hướng dẫn thống nhất danh mục sân chơi chính thức và phương thức xác nhận mã học sinh ẩn danh phục vụ đối chiếu tiêu chí 2.2.'
    );
    recommendations.push(
      'Đề nghị các xã/phường đôn đốc Liên đội trực thuộc hoàn thiện dữ liệu, xử lý dứt điểm các bản ghi yêu cầu bổ sung (NEED_REVISION) trước kỳ khóa số liệu tổng kết năm học.'
    );
  }

  const directions: string[] =
    reportType === 'TONG_KET_NAM'
      ? [
          'Hoàn thiện khóa số liệu lưu trữ năm học 2026–2027 và bàn giao dữ liệu phục vụ xây dựng chương trình công tác Đội năm học tiếp theo.',
          'Nhân rộng các mô hình đổi mới, sáng tạo và chuyển đổi số đã được công nhận hiệu quả trong năm học.',
          'Rút kinh nghiệm các hạn chế qua công tác kiểm tra và khắc phục dứt điểm các nội dung còn tồn tại.',
          'Chuẩn bị đầy đủ danh sách Liên đội, đội viên và công tác bàn giao tổ chức sau sắp xếp hành chính (nếu có).',
        ]
      : [
          'Tập trung hoàn thành cập nhật đầy đủ dữ liệu cho các tiêu chí đang ở trạng thái chưa nhập dữ liệu hoặc chưa có minh chứng hợp lệ.',
          'Đẩy mạnh các hoạt động định kỳ, sân chơi Trung ương và mô hình chăm lo, bảo vệ trẻ em gắn với thực tế từng Liên đội.',
          'Tổ chức rà soát, hỗ trợ trực tiếp đối với các đơn vị còn tiêu chí đạt tỷ lệ thấp hoặc có biên bản kiểm tra chưa khắc phục.',
          'Rà soát hồ sơ xác nhận N/A (nếu không có đối tượng ở tiêu chí 4.1, 5.2) để trình Hội đồng Đội Thành phố phê duyệt theo đúng Mục II.5.',
        ];

  return {
    reportType,
    reportTypeLabel,
    title: `${reportTypeLabel.toUpperCase()} — ${scopeLabel.toUpperCase()}`,
    schoolYear: targetSchoolYear,
    phamVi,
    scopeLabel,
    donViId: effectiveDonViId,
    lienDoiId: effectiveLienDoiId,
    organizationHeader,
    upperOrganizationHeader,
    recipientLine,
    signerTitle,
    mode,
    modeLabel,
    generatedAt: new Date().toISOString(),
    generatedBy,
    score,
    metrics,
    childComparison,
    missingLienDoiNames,
    missingLienDois,
    pendingRevisionCount,
    unremediatedInspectionCount,
    coThieuDuLieu: missingLienDoiNames.length > 0 || score.noDataCriteriaCount > 0,
    sections: {
      opening,
      strengths,
      limitations,
      difficulties,
      recommendations,
      directions,
    },
  };
}

export function formatReportSectionsToText(sections: ReportNarrativeSections): string {
  return [
    sections.opening,
    '',
    'III. ƯU ĐIỂM',
    ...sections.strengths.map((s) => `- ${s}`),
    '',
    'IV. HẠN CHẾ, TỒN TẠI',
    ...sections.limitations.map((s) => `- ${s}`),
    '',
    'V. KHÓ KHĂN, VƯỚNG MẮC',
    ...sections.difficulties.map((s) => `- ${s}`),
    '',
    'VI. KIẾN NGHỊ, ĐỀ XUẤT',
    ...sections.recommendations.map((s) => `- ${s}`),
    '',
    'VII. PHƯƠNG HƯỚNG, NHIỆM VỤ TRỌNG TÂM THỜI GIAN TỚI',
    ...sections.directions.map((s) => `- ${s}`),
  ].join('\n');
}
