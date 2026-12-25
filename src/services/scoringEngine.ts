import {
  CRITERIA_DEFINITIONS,
  OFFICIAL_INDICATORS,
} from '../data/criteriaConfig';
import {
  CriterionCalculationExplanation,
  CriterionScoreResult,
  DatabaseState,
  IndicatorScoreSummary,
  ScoringRunRecord,
  WorkflowStatus,
} from '../types/schema';

export interface ScoringOptions {
  phamVi: 'THANH_PHO' | 'XA_PHUONG' | 'LIEN_DOI';
  donViId?: string;
  lienDoiId?: string;
  schoolYear?: string;
  kyDanhGia: string;
  mode: 'DRY_RUN' | 'OFFICIAL_LOCKED';
  includeStatuses?: WorkflowStatus[];
  calculatedBy: string;
  note?: string;
}

const DEFAULT_OFFICIAL_STATUSES: WorkflowStatus[] = ['APPROVED', 'LOCKED'];
const DEFAULT_DRY_RUN_STATUSES: WorkflowStatus[] = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'APPROVED',
  'LOCKED',
];

function round1(num: number): number {
  return Math.round(num * 10) / 10;
}

function round2(num: number): number {
  return Math.round(num * 100) / 100;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  return /^https?:\/\/[^\s]+$/i.test(url.trim());
}

export function matchesRecordSchoolYear(recordYear: string | undefined, targetSchoolYear: string): boolean {
  const normalizedRecordYear = String(recordYear || '2026-2027').trim();
  return normalizedRecordYear === targetSchoolYear;
}

/**
 * Lọc các bản ghi sân chơi Trung ương cho tiêu chí 2.2:
 * - Một trẻ chỉ được tính 01 lần trong CÙNG một sân chơi (bỏ qua vòng thi/bài dự thi/buổi tham gia lặp và chuyển trường).
 * - KHÔNG lọc trùng giữa các sân chơi khác nhau.
 * - Chỉ tính bản ghi thuộc đúng năm học đang xét (nếu truyền schoolYear).
 */
export function countCriterion22Deduplicated(
  records: DatabaseState['THAM_GIA_SAN_CHOI'],
  validPlaygroundIds: Set<string>,
  validLienDoiIds: Set<string>,
  allowedStatuses: Set<WorkflowStatus>,
  schoolYear?: string
): {
  rawCount: number;
  dedupedCount: number;
  duplicatesRemovedWithinSamePlayground: number;
  byPlayground: Record<string, number>;
} {
  const uniqueKeys = new Set<string>();
  const byPlayground: Record<string, number> = {};
  let rawCount = 0;
  const targetYear = schoolYear ? schoolYear.trim() : '';

  for (const r of records) {
    if (r.recordStatus !== 'ACTIVE') continue;
    if (targetYear && !matchesRecordSchoolYear(r.schoolYear, targetYear)) continue;
    if (!allowedStatuses.has(r.status)) continue;
    if (!validPlaygroundIds.has(r.sanChoiId)) continue;
    if (!validLienDoiIds.has(r.lienDoiId)) continue;
    rawCount += 1;
    // Khóa lọc trùng: sanChoiId + maHocSinhAnDanh (KHÔNG dùng lienDoiId để chống trùng khi chuyển trường trong cùng sân chơi)
    const key = `${r.sanChoiId}::${r.maHocSinhAnDanh.trim().toUpperCase()}`;
    if (!uniqueKeys.has(key)) {
      uniqueKeys.add(key);
      byPlayground[r.sanChoiId] = (byPlayground[r.sanChoiId] || 0) + 1;
    }
  }

  return {
    rawCount,
    dedupedCount: uniqueKeys.size,
    duplicatesRemovedWithinSamePlayground: rawCount - uniqueKeys.size,
    byPlayground,
  };
}

/**
 * Bộ tính chuẩn phân biệt rõ 05 trạng thái nghiệp vụ & nguyên tắc Mục II.5:
 * 1. NA_CONFIRMED: TP đã xác nhận không có đối tượng -> loại trừ maxPoints khỏi applicableMaxPoints, KHÔNG chuyển điểm.
 * 2. NO_DATA: Chưa nhập dữ liệu -> 0 điểm tạm tính, KHÔNG tự động miễn điểm (giữ nguyên maxPoints trong mẫu số).
 * 3. NA_PENDING_CONFIRMATION: Mẫu số = 0 hoặc đơn vị khai không có đối tượng nhưng TP chưa xác nhận -> KHÔNG tự động miễn điểm.
 * 4. ZERO_EXECUTION: Có dữ liệu hợp lệ, mẫu số > 0 nhưng tử số = 0 -> Không thực hiện (0 điểm, giữ nguyên maxPoints).
 * 5. HAS_DATA: Có dữ liệu và tử số > 0 -> Tính tỷ lệ toàn phạm vi, chặn trần [0, maxPoints].
 */
function computeRatioCriterion(params: {
  code: string;
  indicatorCode: string;
  name: string;
  maxPoints: number;
  numerator: number | null;
  denominator: number | null;
  threshold: number;
  formula: string;
  isPendingSpec: boolean;
  confirmedNA?: { confirmed: boolean; reason: string };
  hasRecords: boolean;
  sourceTables: string[];
  validRecordsCount: number;
  dedupNote?: string;
  unitReportedNoTarget?: boolean;
  note?: string;
}): CriterionScoreResult {
  const {
    code,
    indicatorCode,
    name,
    maxPoints,
    numerator,
    denominator,
    threshold,
    formula,
    isPendingSpec,
    confirmedNA,
    hasRecords,
    sourceTables,
    validRecordsCount,
    dedupNote,
    unitReportedNoTarget,
    note,
  } = params;

  const effectiveThreshold = threshold > 0 ? threshold : 100;

  // 1. Đã được Hội đồng Đội TP xác nhận Không có đối tượng áp dụng (Mục II.5)
  if (confirmedNA?.confirmed) {
    const reason = confirmedNA.reason || 'Hội đồng Đội TP xác nhận không có đối tượng áp dụng.';
    const explanation: CriterionCalculationExplanation = {
      sourceTables,
      validRecordsCount,
      dedupNote,
      unitReportedNoTarget,
      ii5RuleStatus: 'EXCLUDED_NA_CONFIRMED_NO_TRANSFER',
      ii5RuleMessage: `Áp dụng Mục II.5: loại trừ ${maxPoints} điểm tối đa khỏi tổng điểm áp dụng; KHÔNG tự chuyển sang tiêu chí khác.`,
      steps: [
        `Bước 1: Đọc nguồn ${sourceTables.join(', ')} (${validRecordsCount} bản ghi hợp lệ).`,
        `Bước 2: Hội đồng Đội TP đã xác nhận N/A (lý do: ${reason}).`,
        `Bước 3: Áp dụng Mục II.5 -> loại trừ ${maxPoints} điểm tối đa khỏi mẫu quy đổi (điểm đạt = 0, điểm tối đa áp dụng += 0).`,
        `Bước 4: Điểm loại trừ KHÔNG tự chuyển sang tiêu chí khác.`,
      ],
    };
    return {
      code,
      indicatorCode,
      name,
      maxPoints,
      numerator: 0,
      denominator: 0,
      ratioPercent: null,
      thresholdForMaxPoints: effectiveThreshold,
      formula,
      rawScore: 0,
      actualScore: 0,
      dataStatus: 'NA_CONFIRMED',
      confirmationStatus: 'CONFIRMED',
      exclusionReason: reason,
      isPendingSpec,
      note: 'Phần điểm tối đa bị loại trừ theo Mục II.5, KHÔNG tự chuyển sang tiêu chí khác.',
      explanation,
    };
  }

  // 2. Dữ liệu chưa nhập (NO_DATA) — KHÔNG tự động miễn điểm
  if (!hasRecords || numerator === null || denominator === null) {
    const explanation: CriterionCalculationExplanation = {
      sourceTables,
      validRecordsCount,
      dedupNote,
      unitReportedNoTarget,
      ii5RuleStatus: 'INCLUDED_NO_DATA_NO_AUTO_EXEMPT',
      ii5RuleMessage: `Chưa có dữ liệu nhập. KHÔNG tự động miễn điểm: vẫn giữ ${maxPoints} điểm trong tổng điểm tối đa áp dụng.`,
      steps: [
        `Bước 1: Đọc nguồn ${sourceTables.join(', ')} -> 0 bản ghi hợp lệ trong phạm vi/chế độ hiện tại.`,
        `Bước 2: Phân loại trạng thái = NO_DATA (Dữ liệu chưa nhập ≠ Không thực hiện).`,
        `Bước 3: Áp dụng Mục II.5 -> KHÔNG tự động miễn điểm vì thiếu dữ liệu; giữ ${maxPoints} điểm trong mẫu quy đổi (điểm tạm = 0).`,
      ],
    };
    return {
      code,
      indicatorCode,
      name,
      maxPoints,
      numerator: null,
      denominator: null,
      ratioPercent: null,
      thresholdForMaxPoints: effectiveThreshold,
      formula,
      rawScore: 0,
      actualScore: 0,
      dataStatus: 'NO_DATA',
      confirmationStatus: 'PENDING_CONFIRMATION',
      isPendingSpec,
      note: note || 'Dữ liệu chưa nhập (không đồng nghĩa với không thực hiện; không tự động miễn điểm).',
      explanation,
    };
  }

  // 3. Mẫu số = 0 (hoặc đơn vị khai không có đối tượng) nhưng TP chưa xác nhận N/A — KHÔNG tự động miễn điểm
  if (denominator <= 0) {
    const explanation: CriterionCalculationExplanation = {
      sourceTables,
      validRecordsCount,
      dedupNote,
      unitReportedNoTarget,
      ii5RuleStatus: 'INCLUDED_NA_PENDING_NO_AUTO_EXEMPT',
      ii5RuleMessage: `Mẫu số = 0 nhưng chưa có xác nhận N/A của TP. KHÔNG tự động miễn điểm: vẫn giữ ${maxPoints} điểm trong mẫu quy đổi.`,
      steps: [
        `Bước 1: Đọc nguồn ${sourceTables.join(', ')} (${validRecordsCount} bản ghi hợp lệ).`,
        `Bước 2: Tổng hợp được tử số = ${numerator}, mẫu số = 0${unitReportedNoTarget ? ' (đơn vị có đánh dấu không có đối tượng)' : ''}.`,
        `Bước 3: Không thực hiện phép chia cho 0; gắn trạng thái NA_PENDING_CONFIRMATION.`,
        `Bước 4: Chưa được Hội đồng Đội TP xác nhận nên vẫn giữ ${maxPoints} điểm trong tổng điểm tối đa áp dụng (điểm tạm = 0).`,
      ],
    };
    return {
      code,
      indicatorCode,
      name,
      maxPoints,
      numerator,
      denominator: 0,
      ratioPercent: null,
      thresholdForMaxPoints: effectiveThreshold,
      formula,
      rawScore: 0,
      actualScore: 0,
      dataStatus: 'NA_PENDING_CONFIRMATION',
      confirmationStatus: 'PENDING_CONFIRMATION',
      isPendingSpec,
      note: unitReportedNoTarget
        ? 'Đơn vị khai báo không có đối tượng (mẫu số = 0). Chờ Hội đồng Đội TP xác nhận N/A (chưa tự miễn điểm).'
        : 'Mẫu số = 0. Chờ Hội đồng Đội TP xác nhận "Không có đối tượng áp dụng" (chưa tự miễn điểm).',
      explanation,
    };
  }

  // 4. Tính tỷ lệ toàn phạm vi (không trung bình cộng điểm các Liên đội)
  const ratioPercent = round2((numerator / denominator) * 100);
  const rawScore = (ratioPercent / effectiveThreshold) * maxPoints;
  const actualScore = round2(clamp(rawScore, 0, maxPoints));
  const isZeroExecution = numerator === 0;
  const capped = rawScore > maxPoints;

  const explanation: CriterionCalculationExplanation = {
    sourceTables,
    validRecordsCount,
    dedupNote,
    unitReportedNoTarget,
    ii5RuleStatus: isZeroExecution ? 'INCLUDED_ZERO_EXECUTION' : 'INCLUDED_NORMAL',
    ii5RuleMessage: isZeroExecution
      ? `Đã có dữ liệu báo cáo nhưng kết quả = 0 (Không thực hiện). Không miễn điểm; giữ ${maxPoints} điểm trong mẫu quy đổi.`
      : `Tính bình thường trong mẫu quy đổi (${maxPoints} điểm tối đa).`,
    steps: [
      `Bước 1: Đọc nguồn ${sourceTables.join(', ')} (${validRecordsCount} bản ghi hợp lệ)${dedupNote ? ' · ' + dedupNote : ''}.`,
      `Bước 2: Tỷ lệ toàn phạm vi = (${numerator} ÷ ${denominator}) × 100 = ${ratioPercent}%.`,
      `Bước 3: Điểm thô = (${ratioPercent}% ÷ ngưỡng ${effectiveThreshold}%) × ${maxPoints} = ${round2(rawScore)}.`,
      capped
        ? `Bước 4: Chặn trần về tối đa = ${actualScore} điểm (điểm thô vượt ${maxPoints}).`
        : `Bước 4: Áp dụng giới hạn [0, ${maxPoints}] -> Điểm đạt = ${actualScore} điểm.`,
      isZeroExecution
        ? `Bước 5: Phân loại = ZERO_EXECUTION (Không thực hiện — phân biệt với NO_DATA chưa nhập và NA_CONFIRMED).`
        : `Bước 5: Phân loại = HAS_DATA (giữ nguyên ${maxPoints} điểm trong tổng điểm tối đa áp dụng).`,
    ],
  };

  return {
    code,
    indicatorCode,
    name,
    maxPoints,
    numerator,
    denominator,
    ratioPercent,
    thresholdForMaxPoints: effectiveThreshold,
    formula,
    rawScore: round2(rawScore),
    actualScore,
    dataStatus: isZeroExecution ? 'ZERO_EXECUTION' : 'HAS_DATA',
    confirmationStatus: isPendingSpec ? 'PENDING_CONFIRMATION' : 'CONFIRMED',
    isPendingSpec,
    note: isZeroExecution
      ? 'Đã nhập dữ liệu nhưng kết quả thực hiện = 0 (Không thực hiện; không miễn điểm).'
      : capped
      ? `Đã chặn trần tại mức tối đa ${maxPoints} điểm (điểm thô: ${round2(rawScore)}).`
      : note,
    explanation,
  };
}

export function runScoringEngine(
  db: DatabaseState,
  options: ScoringOptions
): ScoringRunRecord {
  const targetSchoolYear = String(options.schoolYear || db.schoolYear || '2026-2027').trim();
  const activeConfirmedNA =
    targetSchoolYear === db.schoolYear
      ? db.confirmedNA || {}
      : db.confirmedNAByYear?.[targetSchoolYear] || {};

  const allowedStatuses = new Set<WorkflowStatus>(
    options.includeStatuses ||
      (options.mode === 'OFFICIAL_LOCKED'
        ? DEFAULT_OFFICIAL_STATUSES
        : DEFAULT_DRY_RUN_STATUSES)
  );

  // Xác định tập đơn vị & Liên đội đang ACTIVE trong phạm vi
  const activeDonVis = db.DON_VI.filter((d) => {
    if (d.recordStatus !== 'ACTIVE' || d.loaiDonVi === 'THANH_PHO') return false;
    if (options.phamVi === 'XA_PHUONG' && options.donViId) {
      return d.donViId === options.donViId;
    }
    return true;
  });
  const activeDonViIds = new Set(activeDonVis.map((d) => d.donViId));

  const activeLienDois = db.LIEN_DOI.filter((ld) => {
    if (ld.recordStatus !== 'ACTIVE') return false;
    if (options.phamVi === 'LIEN_DOI' && options.lienDoiId) {
      return ld.lienDoiId === options.lienDoiId;
    }
    if (options.phamVi === 'XA_PHUONG' && options.donViId) {
      return ld.donViId === options.donViId;
    }
    return activeDonViIds.has(ld.donViId);
  });
  const activeLDIds = new Set(activeLienDois.map((ld) => ld.lienDoiId));

  const totalChildrenInLienDoi = activeLienDois.reduce(
    (sum, ld) => sum + (ld.tongSoThieuNhi || 0),
    0
  );
  const totalPlannedLienDoi =
    options.phamVi === 'LIEN_DOI'
      ? activeLienDois.length
      : activeDonVis.reduce((sum, dv) => sum + (dv.soLienDoiKeHoach || 0), 0);

  // Lọc bản ghi nghiệp vụ theo phạm vi, năm học và trạng thái duyệt (tuyệt đối không cộng dồn giữa các năm học)
  const inYear = (sy?: string) => matchesRecordSchoolYear(sy, targetSchoolYear);
  const toChucRows = db.TO_CHUC_DOI.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );
  const hoatDongRows = db.HOAT_DONG.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );
  const thamGiaRows = db.THAM_GIA.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );
  const validPlaygrounds = new Set(
    db.SAN_CHOI_TW.filter((s) => s.recordStatus === 'ACTIVE' && inYear(s.schoolYear)).map((s) => s.sanChoiId)
  );
  const sc22 = countCriterion22Deduplicated(
    db.THAM_GIA_SAN_CHOI,
    validPlaygrounds,
    activeLDIds,
    allowedStatuses,
    targetSchoolYear
  );
  const renLuyenRows = db.REN_LUYEN.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );
  const hoTroRows = db.HO_TRO.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );
  const quyenTERows = db.QUYEN_TRE_EM.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );
  const baoVeTERows = db.BAO_VE_TRE_EM.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );
  const kiemTraRows = db.KIEM_TRA.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );
  const doiMoiRows = db.DOI_MOI.filter(
    (r) => r.recordStatus === 'ACTIVE' && inYear(r.schoolYear) && activeLDIds.has(r.lienDoiId) && allowedStatuses.has(r.status)
  );

  // Tính từng tiêu chí 1.1 – 8.3 bằng tổng tử / tổng mẫu toàn phạm vi (không trùng Liên đội)
  const criteriaResults: CriterionScoreResult[] = CRITERIA_DEFINITIONS.map((def) => {
    const maxPts = def.maxPoints ?? 0;
    const threshold = def.thresholdForMaxPoints ?? 100;
    const confirmedNA = activeConfirmedNA[def.code];
    const base = {
      code: def.code,
      indicatorCode: def.indicatorCode,
      name: def.name,
      maxPoints: maxPts,
      threshold,
      formula: def.formulaDescription,
      isPendingSpec: def.isPendingConfirmation,
      confirmedNA,
    };

    switch (def.code) {
      case '1.1':
        return computeRatioCriterion({
          ...base,
          numerator: activeLienDois.length,
          denominator: totalPlannedLienDoi,
          hasRecords: activeDonVis.length > 0 || activeLienDois.length > 0,
          sourceTables: ['DON_VI', 'LIEN_DOI'],
          validRecordsCount: activeLienDois.length,
          dedupNote: `Chỉ tính đơn vị ACTIVE (đã loại đơn vị MERGED/INACTIVE và DV-TPCT).`,
        });
      case '1.2': {
        // Chống cộng trùng nhiều kỳ cùng Liên đội: lấy kỳ báo cáo mới nhất mỗi Liên đội
        const periodRank: Record<string, number> = { DAU_NAM: 1, GIUA_NAM: 2, HK1: 3, HK2: 4, CA_NAM: 5 };
        const bestByLD = new Map<string, { rank: number; val: number }>();
        for (const r of toChucRows) {
          const rank = periodRank[r.kyBaoCao] || 0;
          const val = (r.soDoiVien || 0) + (r.soNhiDong || 0);
          const prev = bestByLD.get(r.lienDoiId);
          if (!prev || rank > prev.rank || (rank === prev.rank && val > prev.val)) {
            bestByLD.set(r.lienDoiId, { rank, val });
          }
        }
        const totalMembers = Array.from(bestByLD.values()).reduce((s, x) => s + x.val, 0);
        const dupRows = Math.max(0, toChucRows.length - bestByLD.size);
        return computeRatioCriterion({
          ...base,
          numerator: totalMembers,
          denominator: totalChildrenInLienDoi,
          hasRecords: toChucRows.length > 0,
          sourceTables: ['TO_CHUC_DOI', 'LIEN_DOI'],
          validRecordsCount: toChucRows.length,
          dedupNote: dupRows > 0
            ? `Phát hiện ${dupRows} bản ghi nhiều kỳ cùng Liên đội; lấy số liệu kỳ mới nhất mỗi Liên đội để tránh cộng trùng.`
            : `Mỗi Liên đội 1 bản ghi hợp lệ.`,
        });
      }
      case '1.3': {
        const reportedLDs = new Set(toChucRows.map((r) => r.lienDoiId));
        const qualifiedLDs = new Set(
          toChucRows.filter((r) => r.gvtptDatChuanTrinhDo).map((r) => r.lienDoiId)
        );
        return computeRatioCriterion({
          ...base,
          numerator: qualifiedLDs.size,
          denominator: reportedLDs.size,
          hasRecords: reportedLDs.size > 0,
          sourceTables: ['TO_CHUC_DOI'],
          validRecordsCount: toChucRows.length,
          dedupNote: `Chống đếm trùng theo Liên đội: ${reportedLDs.size} Liên đội duy nhất từ ${toChucRows.length} bản ghi.`,
        });
      }
      case '2.1': {
        // Chống cộng trùng nhiều kỳ (HK1 + HK2) của cùng 1 Liên đội: lấy giá trị cao nhất theo từng Liên đội
        const maxByLD = new Map<string, number>();
        for (const r of thamGiaRows) {
          const prev = maxByLD.get(r.lienDoiId) ?? -1;
          if (r.soThieuNhiThamGiaDinhKy > prev) {
            maxByLD.set(r.lienDoiId, r.soThieuNhiThamGiaDinhKy);
          }
        }
        const totalParticipants = Array.from(maxByLD.values()).reduce((s, v) => s + v, 0);
        const dupRows = Math.max(0, thamGiaRows.length - maxByLD.size);
        return computeRatioCriterion({
          ...base,
          numerator: totalParticipants,
          denominator: totalChildrenInLienDoi,
          hasRecords: thamGiaRows.length > 0,
          sourceTables: ['THAM_GIA', 'LIEN_DOI'],
          validRecordsCount: thamGiaRows.length,
          dedupNote: dupRows > 0
            ? `Phát hiện ${dupRows} bản ghi nhiều kỳ cùng Liên đội; lấy số cao nhất mỗi Liên đội để tránh cộng trùng.`
            : `Mỗi Liên đội 1 bản ghi hợp lệ.`,
        });
      }
      case '2.2':
        return computeRatioCriterion({
          ...base,
          numerator: sc22.dedupedCount,
          denominator: totalChildrenInLienDoi,
          hasRecords: sc22.rawCount > 0,
          sourceTables: ['THAM_GIA_SAN_CHOI', 'SAN_CHOI_TW', 'LIEN_DOI'],
          validRecordsCount: sc22.rawCount,
          dedupNote: `Lọc trùng khóa (sanChoiId + maHocSinhAnDanh): ${sc22.rawCount} -> ${sc22.dedupedCount} lượt (loại ${sc22.duplicatesRemovedWithinSamePlayground} lượt lặp cùng sân chơi; giữ nguyên khác sân chơi).`,
          note:
            sc22.rawCount > 0
              ? `Tổng bản ghi: ${sc22.rawCount} | Sau lọc trùng cùng sân chơi: ${sc22.dedupedCount} lượt (loại ${sc22.duplicatesRemovedWithinSamePlayground} lượt lặp vòng/bài/buổi/chuyển trường; không lọc trùng giữa các sân chơi khác nhau).`
              : 'Chưa có lượt tham gia sân chơi Trung ương được duyệt.',
        });
      case '3.1':
        return computeRatioCriterion({
          ...base,
          numerator: renLuyenRows.reduce((s, r) => s + r.soDoiVienHoanThanhRLDV, 0),
          denominator: renLuyenRows.reduce((s, r) => s + r.tongDoiVienDangKyRLDV, 0),
          hasRecords: renLuyenRows.length > 0,
          sourceTables: ['REN_LUYEN'],
          validRecordsCount: renLuyenRows.length,
        });
      case '3.2':
        return computeRatioCriterion({
          ...base,
          numerator: renLuyenRows.reduce((s, r) => s + r.soNhiDongHoanThanhDuBi, 0),
          denominator: renLuyenRows.reduce((s, r) => s + r.tongNhiDongDangKyDuBi, 0),
          hasRecords: renLuyenRows.length > 0,
          sourceTables: ['REN_LUYEN'],
          validRecordsCount: renLuyenRows.length,
        });
      case '3.3':
        return computeRatioCriterion({
          ...base,
          numerator: renLuyenRows.reduce((s, r) => s + r.soChauNgoanBacHoCapLD, 0),
          denominator: totalChildrenInLienDoi,
          hasRecords: renLuyenRows.length > 0,
          sourceTables: ['REN_LUYEN', 'LIEN_DOI'],
          validRecordsCount: renLuyenRows.length,
        });
      case '4.1': {
        const den = hoTroRows.reduce((s, r) => s + r.tongThieuNhiKhoKhanCanHoTro, 0);
        const unitReportedNoTarget =
          hoTroRows.length > 0 &&
          den === 0 &&
          hoTroRows.every((r) => Boolean(r.daXacNhanKhongCoDoiTuong));
        return computeRatioCriterion({
          ...base,
          numerator: hoTroRows.reduce((s, r) => s + r.soThieuNhiDuocHoTro, 0),
          denominator: den,
          hasRecords: hoTroRows.length > 0,
          sourceTables: ['HO_TRO'],
          validRecordsCount: hoTroRows.length,
          unitReportedNoTarget,
        });
      }
      case '4.2': {
        const qualifiedLDs = new Set(
          hoTroRows
            .filter((r) => r.soCongTrinhMangNon > 0 || r.soMoHinhGiupBanDenTruong > 0)
            .map((r) => r.lienDoiId)
        );
        return computeRatioCriterion({
          ...base,
          numerator: qualifiedLDs.size,
          denominator: activeLienDois.length,
          hasRecords: hoTroRows.length > 0,
          sourceTables: ['HO_TRO', 'LIEN_DOI'],
          validRecordsCount: hoTroRows.length,
          dedupNote: `Đếm theo Liên đội duy nhất: ${qualifiedLDs.size}/${activeLienDois.length} Liên đội có công trình/mô hình.`,
        });
      }
      case '4.3': {
        // Chống cộng trùng nhiều kỳ cùng Liên đội: lấy giá trị cao nhất mỗi Liên đội
        const maxByLD = new Map<string, number>();
        for (const r of hoTroRows) {
          const prev = maxByLD.get(r.lienDoiId) ?? -1;
          if (r.soThieuNhiDuocChamSocSucKhoe > prev) {
            maxByLD.set(r.lienDoiId, r.soThieuNhiDuocChamSocSucKhoe);
          }
        }
        const totalHealth = Array.from(maxByLD.values()).reduce((s, v) => s + v, 0);
        const dupRows = Math.max(0, hoTroRows.length - maxByLD.size);
        return computeRatioCriterion({
          ...base,
          numerator: totalHealth,
          denominator: totalChildrenInLienDoi,
          hasRecords: hoTroRows.length > 0,
          sourceTables: ['HO_TRO', 'LIEN_DOI'],
          validRecordsCount: hoTroRows.length,
          dedupNote: dupRows > 0
            ? `Phát hiện ${dupRows} bản ghi nhiều kỳ cùng Liên đội; lấy giá trị cao nhất mỗi Liên đội để tránh cộng trùng.`
            : `Mỗi Liên đội 1 bản ghi hợp lệ.`,
        });
      }
      case '5.1': {
        const qualifiedLDs = new Set(
          quyenTERows
            .filter((r) => r.coHoiDongTreEmHoacCLBQuyenTE || r.soDienDanTreEm > 0)
            .map((r) => r.lienDoiId)
        );
        return computeRatioCriterion({
          ...base,
          numerator: qualifiedLDs.size,
          denominator: activeLienDois.length,
          hasRecords: quyenTERows.length > 0,
          sourceTables: ['QUYEN_TRE_EM', 'LIEN_DOI'],
          validRecordsCount: quyenTERows.length,
          dedupNote: `Đếm theo Liên đội duy nhất: ${qualifiedLDs.size}/${activeLienDois.length} Liên đội có HĐTE/CLB hoặc diễn đàn.`,
        });
      }
      case '5.2': {
        const den = quyenTERows.reduce((s, r) => s + r.soKienNghiTiepNhan, 0);
        return computeRatioCriterion({
          ...base,
          numerator: quyenTERows.reduce((s, r) => s + r.soKienNghiDaGiaiQuyet, 0),
          denominator: den,
          hasRecords: quyenTERows.length > 0,
          sourceTables: ['QUYEN_TRE_EM'],
          validRecordsCount: quyenTERows.length,
          unitReportedNoTarget: quyenTERows.length > 0 && den === 0,
        });
      }
      case '5.3': {
        const qualifiedLDs = new Set(
          baoVeTERows
            .filter(
              (r) =>
                r.coKenhTiepNhanAnToan &&
                r.soChuyenDePhongChongXamHai + r.soChuyenDeAnToanMang + r.soChuyenDePhongChongDuoiNuoc > 0
            )
            .map((r) => r.lienDoiId)
        );
        const allNoCase =
          baoVeTERows.length > 0 && baoVeTERows.every((r) => Boolean(r.daXacNhanKhongCoVuViec));
        return computeRatioCriterion({
          ...base,
          numerator: qualifiedLDs.size,
          denominator: activeLienDois.length,
          hasRecords: baoVeTERows.length > 0,
          sourceTables: ['BAO_VE_TRE_EM', 'LIEN_DOI'],
          validRecordsCount: baoVeTERows.length,
          dedupNote: `Chỉ đếm Liên đội duy nhất vừa có kênh an toàn vừa có ≥ 1 chuyên đề phòng ngừa (${qualifiedLDs.size}/${activeLienDois.length}).${allNoCase ? ' Đơn vị báo cáo không phát sinh vụ việc nhạy cảm.' : ''}`,
        });
      }
      case '6.1': {
        const periodRank61: Record<string, number> = {
          DAU_NAM: 1,
          GIUA_NAM: 2,
          HK1: 3,
          HK2: 4,
          CA_NAM: 5,
        };
        const latestByLD = new Map<string, { rank: number; row: (typeof toChucRows)[number] }>();
        toChucRows.forEach((r) => {
          const rank = periodRank61[r.kyBaoCao] || 0;
          const prev = latestByLD.get(r.lienDoiId);
          if (!prev || rank > prev.rank || (rank === prev.rank && r.soChiDoi > prev.row.soChiDoi)) {
            latestByLD.set(r.lienDoiId, { rank, row: r });
          }
        });
        const dedupedTC = Array.from(latestByLD.values()).map((v) => v.row);
        const dupRows61 = Math.max(0, toChucRows.length - dedupedTC.length);
        return computeRatioCriterion({
          ...base,
          numerator: dedupedTC.reduce((s, r) => s + r.soChiDoiManh, 0),
          denominator: dedupedTC.reduce((s, r) => s + r.soChiDoi, 0),
          hasRecords: dedupedTC.length > 0,
          sourceTables: ['TO_CHUC_DOI'],
          validRecordsCount: toChucRows.length,
          dedupNote:
            dupRows61 > 0
              ? `Loại cộng trùng ${dupRows61} bản ghi nhiều kỳ (chỉ tính kỳ mới nhất mỗi Liên đội).`
              : 'Mỗi Liên đội 1 bản ghi.',
        });
      }
      case '6.2': {
        const validWithEvidence = hoatDongRows.filter(
          (r) => r.coMinhChung && isSafeHttpUrl(r.linkMinhChung)
        );
        const invalidFlagged = hoatDongRows.filter(
          (r) => r.coMinhChung && !isSafeHttpUrl(r.linkMinhChung)
        ).length;
        return computeRatioCriterion({
          ...base,
          numerator: validWithEvidence.length,
          denominator: hoatDongRows.length,
          hasRecords: hoatDongRows.length > 0,
          sourceTables: ['HOAT_DONG'],
          validRecordsCount: hoatDongRows.length,
          dedupNote:
            invalidFlagged > 0
              ? `Loại ${invalidFlagged} hoạt động bật cờ minh chứng nhưng thiếu/sai định dạng link https://.`
              : `Mọi hoạt động tính điểm đều có liên kết minh chứng hợp lệ.`,
        });
      }
      case '6.3':
        return computeRatioCriterion({
          ...base,
          numerator: kiemTraRows.filter((r) => r.daKhacPhuc).length,
          denominator: kiemTraRows.length,
          hasRecords: kiemTraRows.length > 0,
          sourceTables: ['KIEM_TRA'],
          validRecordsCount: kiemTraRows.length,
        });
      case '7.1': {
        const submittedLDs = new Set<string>();
        const submitStatuses = new Set<WorkflowStatus>([
          'SUBMITTED',
          'UNDER_REVIEW',
          'APPROVED',
          'LOCKED',
        ]);
        const tables71 = [
          'TO_CHUC_DOI',
          'THAM_GIA',
          'REN_LUYEN',
          'HO_TRO',
          'QUYEN_TRE_EM',
          'BAO_VE_TRE_EM',
        ] as const;
        let scannedCount = 0;
        tables71.forEach((tbl) => {
          db[tbl].forEach((r) => {
            if (
              r.recordStatus === 'ACTIVE' &&
              inYear(r.schoolYear) &&
              activeLDIds.has(r.lienDoiId) &&
              submitStatuses.has(r.status)
            ) {
              scannedCount += 1;
              submittedLDs.add(r.lienDoiId);
            }
          });
        });
        const missingCount = Math.max(0, activeLienDois.length - submittedLDs.size);
        return computeRatioCriterion({
          ...base,
          numerator: submittedLDs.size,
          denominator: activeLienDois.length,
          hasRecords: activeLienDois.length > 0,
          sourceTables: [...tables71, 'LIEN_DOI'],
          validRecordsCount: scannedCount,
          dedupNote: `Quét tổng hợp 06 bảng định kỳ: ${submittedLDs.size} Liên đội đã gửi hồ sơ, ${missingCount} Liên đội chưa gửi.`,
        });
      }
      case '7.2': {
        const reviewStatuses = new Set<WorkflowStatus>([
          'SUBMITTED',
          'UNDER_REVIEW',
          'NEED_REVISION',
          'APPROVED',
          'LOCKED',
        ]);
        const tables72 = [
          'TO_CHUC_DOI',
          'REN_LUYEN',
          'HO_TRO',
          'QUYEN_TRE_EM',
          'BAO_VE_TRE_EM',
        ] as const;
        const allReviewed = tables72.flatMap((tbl) =>
          db[tbl].filter(
            (r) =>
              r.recordStatus === 'ACTIVE' &&
              inYear(r.schoolYear) &&
              activeLDIds.has(r.lienDoiId) &&
              reviewStatuses.has(r.status)
          )
        );
        const cleanRecords = allReviewed.filter(
          (r) => r.status !== 'NEED_REVISION' && !r.reviewNote?.toLowerCase().includes('bổ sung')
        );
        return computeRatioCriterion({
          ...base,
          numerator: cleanRecords.length,
          denominator: allReviewed.length,
          hasRecords: allReviewed.length > 0,
          sourceTables: [...tables72],
          validRecordsCount: allReviewed.length,
          dedupNote: `${allReviewed.length - cleanRecords.length} bản ghi từng bị yêu cầu bổ sung (NEED_REVISION).`,
        });
      }
      case '8.1': {
        const ldWithInnovation = new Set(doiMoiRows.map((r) => r.lienDoiId));
        return computeRatioCriterion({
          ...base,
          numerator: ldWithInnovation.size,
          denominator: activeLienDois.length,
          hasRecords: doiMoiRows.length > 0,
          sourceTables: ['DOI_MOI', 'LIEN_DOI'],
          validRecordsCount: doiMoiRows.length,
          dedupNote: `Đếm theo Liên đội duy nhất có mô hình đổi mới: ${ldWithInnovation.size}/${activeLienDois.length}.`,
        });
      }
      case '8.2':
        return computeRatioCriterion({
          ...base,
          numerator: doiMoiRows.filter((r) => r.linhVuc === 'CHUYEN_DOI_SO').length,
          denominator: doiMoiRows.length,
          hasRecords: doiMoiRows.length > 0,
          sourceTables: ['DOI_MOI'],
          validRecordsCount: doiMoiRows.length,
        });
      case '8.3':
        return computeRatioCriterion({
          ...base,
          numerator: doiMoiRows.filter((r) => r.khaNangNhanRong).length,
          denominator: doiMoiRows.length,
          hasRecords: doiMoiRows.length > 0,
          sourceTables: ['DOI_MOI'],
          validRecordsCount: doiMoiRows.length,
        });
      default:
        return computeRatioCriterion({
          ...base,
          numerator: null,
          denominator: null,
          hasRecords: false,
          sourceTables: [],
          validRecordsCount: 0,
        });
    }
  });

  // Tổng hợp theo 08 chỉ số chính thức (chỉ loại trừ NA_CONFIRMED theo Mục II.5)
  const indicators: IndicatorScoreSummary[] = OFFICIAL_INDICATORS.map((ind) => {
    const items = criteriaResults.filter((c) => c.indicatorCode === ind.code);
    const applicableItems = items.filter((c) => c.dataStatus !== 'NA_CONFIRMED');
    const applicableMaxPoints = round2(
      applicableItems.reduce((sum, c) => sum + c.maxPoints, 0)
    );
    const achievedPoints = round2(
      clamp(
        applicableItems.reduce((sum, c) => sum + c.actualScore, 0),
        0,
        applicableMaxPoints
      )
    );
    return {
      indicatorCode: ind.code,
      indicatorName: ind.name,
      maxPoints: ind.maxPoints,
      applicableMaxPoints,
      achievedPoints,
      criteria: items,
      hasPendingSpec: items.some((c) => c.isPendingSpec),
      hasMissingData: items.some(
        (c) => c.dataStatus === 'NO_DATA' || c.dataStatus === 'NA_PENDING_CONFIRMATION'
      ),
    };
  });

  const totalDefinedMaxPoints = 100;
  const totalApplicableMaxPoints = round2(
    indicators.reduce((sum, ind) => sum + ind.applicableMaxPoints, 0)
  );
  const excludedMaxPoints = round2(totalDefinedMaxPoints - totalApplicableMaxPoints);
  const totalAchievedPoints = round2(
    indicators.reduce((sum, ind) => sum + ind.achievedPoints, 0)
  );

  // Công thức bắt buộc: Tổng điểm đạt ÷ Tổng điểm tối đa các phần áp dụng × 100, làm tròn 1 chữ số thập phân
  const finalScore100 =
    totalApplicableMaxPoints > 0
      ? round1(clamp((totalAchievedPoints / totalApplicableMaxPoints) * 100, 0, 100))
      : 0;

  const zeroExecutionCount = criteriaResults.filter((c) => c.dataStatus === 'ZERO_EXECUTION').length;
  const noDataCriteriaCount = criteriaResults.filter(
    (c) => c.dataStatus === 'NO_DATA' || c.dataStatus === 'NA_PENDING_CONFIRMATION'
  ).length;
  const excludedCriteriaCount = criteriaResults.filter((c) => c.dataStatus === 'NA_CONFIRMED').length;

  return {
    chamDiemId: `CD-${Date.now().toString(36).toUpperCase()}`,
    schoolYear: targetSchoolYear,
    kyDanhGia: options.kyDanhGia,
    phamVi: options.phamVi,
    donViId: options.donViId,
    lienDoiId: options.lienDoiId,
    mode: options.mode,
    totalAchievedPoints,
    totalApplicableMaxPoints,
    totalDefinedMaxPoints,
    excludedMaxPoints,
    finalScore100,
    indicators,
    excludedCriteriaCount,
    zeroExecutionCount,
    noDataCriteriaCount,
    pendingConfirmationCount: criteriaResults.filter((c) => c.isPendingSpec).length,
    ii5Summary: `Mục II.5: 100 − ${excludedMaxPoints} (N/A xác nhận) = ${totalApplicableMaxPoints} điểm áp dụng | Điểm quy đổi = (${totalAchievedPoints} ÷ ${totalApplicableMaxPoints}) × 100 = ${finalScore100.toFixed(1)}.`,
    formulaVersion: '2026.2-AUDIT-II5',
    calculatedBy: options.calculatedBy,
    calculatedAt: new Date().toISOString(),
    note: options.note,
  };
}
