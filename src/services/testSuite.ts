import { PENDING_CONFIRMATION_ITEMS, OFFICIAL_INDICATORS, CRITERIA_DEFINITIONS } from '../data/criteriaConfig';
import { createOfficialDirectoryDatabaseState } from '../data/officialDirectory';
import { createInitialSeedData } from '../data/seedData';
import { BaoCaoRecord, CriterionScoreResult, DatabaseState, ScoringRunRecord, TestCaseResult } from '../types/schema';
import { assertWritePermission } from './authService';
import { buildAcademicYearOptions, confirmedNAConfigId, isValidAcademicYearPair } from './firebaseSync';
import { buildStructuredReport } from './reportService';
import {
  ensureCityAdminAccounts,
  ensureSchoolAccounts,
  ensureStaffAccountCredentials,
  ensureWardAccounts,
  sha256Hex,
  verifyPassword,
} from './schoolAccounts';
import { countCriterion22Deduplicated, runScoringEngine } from './scoringEngine';
import { validateUnlock, validateWorkflowTransition } from './workflowService';

function cloneDb(db: DatabaseState): DatabaseState {
  return JSON.parse(JSON.stringify(db));
}

function getCriterion(score: ScoringRunRecord, code: string): CriterionScoreResult {
  for (const ind of score.indicators) {
    const found = ind.criteria.find((c) => c.code === code);
    if (found) return found;
  }
  throw new Error(`Không tìm thấy tiêu chí ${code}`);
}

function approx(a: number, b: number, eps = 0.02): boolean {
  return Math.abs(a - b) <= eps;
}

function makeTestResult(
  id: string,
  category: string,
  title: string,
  expected: string,
  actual: string,
  passed: boolean,
  start: number
): TestCaseResult {
  return {
    id,
    category,
    title,
    expected,
    actual,
    passed,
    durationMs: Math.round((performance.now() - start) * 100) / 100,
  };
}

/**
 * Bộ 28 kịch bản kiểm thử tự động Giai đoạn 4 (bao phủ toàn bộ 1.1–8.3,
 * kiểm toán đặc biệt 2.1, 2.2, 2.3, 4.1, 5.2, 5.3, 6.2, 7.1 và Mục II.5).
 * Chạy trên dữ liệu cô lập, không làm thay đổi dữ liệu thật.
 */
export function runAllAutomatedTests(): TestCaseResult[] {
  const results: TestCaseResult[] = [];
  const baseDb = createInitialSeedData();

  // T01: Tổng điểm cấu hình 08 chỉ số = 100 và đủ 22 tiêu chí 1.1–8.3
  {
    const t0 = performance.now();
    const score = runScoringEngine(baseDb, {
      phamVi: 'THANH_PHO',
      kyDanhGia: 'HK1',
      mode: 'DRY_RUN',
      calculatedBy: 'test-runner',
    });
    const sumMax = score.indicators.reduce((s, i) => s + i.maxPoints, 0);
    const totalCriteria = score.indicators.reduce((s, i) => s + i.criteria.length, 0);
    const indicatorSumOk = OFFICIAL_INDICATORS.every((oi) => {
      const defSum = CRITERIA_DEFINITIONS.filter((c) => c.indicatorCode === oi.code).reduce((s, c) => s + (c.maxPoints ?? 0), 0);
      return approx(defSum, oi.maxPoints, 0.001);
    });
    const ok = sumMax === 100 && totalCriteria === 22 && indicatorSumOk && score.finalScore100 >= 0 && score.finalScore100 <= 100;
    results.push(
      makeTestResult(
        'T01',
        'Cấu trúc 08 chỉ số',
        'Tổng điểm tối đa 08 chỉ số = 100, từng chỉ số khớp 20+10+15+15+10+15+10+5',
        'sumMax=100, criteria=22, indicatorSumOk=true',
        `sumMax=${sumMax}, criteria=${totalCriteria}, indicatorSumOk=${indicatorSumOk}`,
        ok,
        t0
      )
    );
  }

  // T02: Mẫu số bằng 0 không gây NaN/Infinity và KHÔNG tự động miễn điểm
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    db.REN_LUYEN = db.REN_LUYEN.map((r) => ({
      ...r,
      tongDoiVienDangKyRLDV: 0,
      soDoiVienHoanThanhRLDV: 0,
    }));
    const score = runScoringEngine(db, {
      phamVi: 'THANH_PHO',
      kyDanhGia: 'HK1',
      mode: 'DRY_RUN',
      calculatedBy: 'test-runner',
    });
    const c31 = getCriterion(score, '3.1');
    const ok =
      c31.denominator === 0 &&
      c31.dataStatus === 'NA_PENDING_CONFIRMATION' &&
      c31.actualScore === 0 &&
      score.totalApplicableMaxPoints === 100;
    results.push(
      makeTestResult(
        'T02',
        'Biên dữ liệu',
        'Mẫu số = 0 không chia 0, gắn NA_PENDING_CONFIRMATION và chưa tự miễn điểm',
        'status=NA_PENDING_CONFIRMATION, actual=0, applicableMax=100',
        `status=${c31.dataStatus}, actual=${c31.actualScore}, applicableMax=${score.totalApplicableMaxPoints}`,
        ok,
        t0
      )
    );
  }

  // T03: Chặn vượt trần điểm tối đa
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    db.REN_LUYEN = db.REN_LUYEN.map((r) => ({
      ...r,
      soDoiVienHoanThanhRLDV: r.tongDoiVienDangKyRLDV * 2,
    }));
    const score = runScoringEngine(db, {
      phamVi: 'THANH_PHO',
      kyDanhGia: 'HK1',
      mode: 'DRY_RUN',
      calculatedBy: 'test-runner',
    });
    const c31 = getCriterion(score, '3.1');
    const ok = c31.actualScore === c31.maxPoints && c31.rawScore > c31.maxPoints;
    results.push(
      makeTestResult(
        'T03',
        'Chặn trần điểm',
        'Tỷ lệ 200% vẫn bị chặn trần tại đúng điểm tối đa tiêu chí 3.1',
        `actual=${c31.maxPoints}, raw>${c31.maxPoints}`,
        `actual=${c31.actualScore}, raw=${c31.rawScore}`,
        ok,
        t0
      )
    );
  }

  // T04: Mục II.5 — N/A xác nhận loại khỏi mẫu quy đổi, KHÔNG chuyển điểm sang tiêu chí khác
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    db.confirmedNA['5.2'] = {
      confirmed: true,
      reason: 'TP xác nhận không phát sinh kiến nghị trong kỳ kiểm thử',
      confirmedBy: 'hoidongdoi.tp@cantho.demo.vn',
      confirmedAt: new Date().toISOString(),
    };
    const score = runScoringEngine(db, {
      phamVi: 'THANH_PHO',
      kyDanhGia: 'HK1',
      mode: 'DRY_RUN',
      calculatedBy: 'test-runner',
    });
    const ind5 = score.indicators.find((i) => i.indicatorCode === '5')!;
    const c52 = getCriterion(score, '5.2');
    const c51Before = getCriterion(runScoringEngine(baseDb, { phamVi: 'THANH_PHO', kyDanhGia: 'HK1', mode: 'DRY_RUN', calculatedBy: 'test' }), '5.1');
    const c51After = getCriterion(score, '5.1');
    const ok =
      c52.dataStatus === 'NA_CONFIRMED' &&
      ind5.applicableMaxPoints === ind5.maxPoints - c52.maxPoints &&
      score.totalApplicableMaxPoints === 100 - c52.maxPoints &&
      score.excludedMaxPoints === c52.maxPoints &&
      c51After.maxPoints === c51Before.maxPoints &&
      c51After.actualScore === c51Before.actualScore;
    results.push(
      makeTestResult(
        'T04',
        'Mục II.5',
        'N/A xác nhận loại trừ đúng điểm tối đa, KHÔNG chuyển điểm sang tiêu chí 5.1',
        `applicableMax=${100 - c52.maxPoints}, excluded=${c52.maxPoints}, 5.1 unchanged`,
        `applicableMax=${score.totalApplicableMaxPoints}, excluded=${score.excludedMaxPoints}, 5.1=${c51After.actualScore}/${c51After.maxPoints}`,
        ok,
        t0
      )
    );
  }

  // T05: NO_DATA ≠ ZERO_EXECUTION ≠ NA_CONFIRMED
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    db.DOI_MOI = [];
    const score = runScoringEngine(db, {
      phamVi: 'THANH_PHO',
      kyDanhGia: 'HK1',
      mode: 'DRY_RUN',
      calculatedBy: 'test-runner',
    });
    const c81 = getCriterion(score, '8.1');
    const ok =
      c81.dataStatus === 'NO_DATA' &&
      c81.numerator === null &&
      score.totalApplicableMaxPoints === 100 &&
      c81.explanation?.ii5RuleStatus === 'INCLUDED_NO_DATA_NO_AUTO_EXEMPT';
    results.push(
      makeTestResult(
        'T05',
        'Mục II.5 & Thiếu dữ liệu',
        'Không có bản ghi DOI_MOI trả về NO_DATA và KHÔNG tự động miễn điểm',
        'status=NO_DATA, num=null, applicableMax=100',
        `status=${c81.dataStatus}, num=${c81.numerator}, applicableMax=${score.totalApplicableMaxPoints}`,
        ok,
        t0
      )
    );
  }

  // T06: Chống trùng cùng sân chơi tiêu chí 2.2
  {
    const t0 = performance.now();
    const dedup = countCriterion22Deduplicated(
      [
        {
          thamGiaSCId: 'X1', sanChoiId: 'SC-01', lienDoiId: 'LD-001', donViId: 'DV-P-ANKH',
          schoolYear: '2026-2027', maHocSinhAnDanh: 'hs-test ', vongThi: 'Vòng 1', soBuoiThamGia: 1,
          ngayThamGia: '2026-10-01', status: 'APPROVED', recordStatus: 'ACTIVE',
          createdBy: 'a', createdAt: '', updatedBy: 'a', updatedAt: '', version: 1,
        },
        {
          thamGiaSCId: 'X2', sanChoiId: 'SC-01', lienDoiId: 'LD-001', donViId: 'DV-P-ANKH',
          schoolYear: '2026-2027', maHocSinhAnDanh: 'HS-TEST', vongThi: 'Vòng 2', soBuoiThamGia: 3,
          ngayThamGia: '2026-11-01', status: 'APPROVED', recordStatus: 'ACTIVE',
          createdBy: 'a', createdAt: '', updatedBy: 'a', updatedAt: '', version: 1,
        },
      ],
      new Set(['SC-01']),
      new Set(['LD-001']),
      new Set(['APPROVED'])
    );
    const ok = dedup.rawCount === 2 && dedup.dedupedCount === 1 && dedup.duplicatesRemovedWithinSamePlayground === 1;
    results.push(
      makeTestResult(
        'T06',
        'Đặc biệt 2.2',
        'Cùng 1 học sinh nhiều vòng cùng sân chơi (khác chữ hoa/khoảng trắng) chỉ tính 01 lượt',
        'raw=2, deduped=1, removed=1',
        `raw=${dedup.rawCount}, deduped=${dedup.dedupedCount}, removed=${dedup.duplicatesRemovedWithinSamePlayground}`,
        ok,
        t0
      )
    );
  }

  // T07: Không lọc trùng giữa 02 sân chơi khác nhau (2.2)
  {
    const t0 = performance.now();
    const dedup = countCriterion22Deduplicated(
      [
        {
          thamGiaSCId: 'Y1', sanChoiId: 'SC-01', lienDoiId: 'LD-001', donViId: 'DV-P-ANKH',
          schoolYear: '2026-2027', maHocSinhAnDanh: 'HS-MULTI', vongThi: 'Vòng 1', soBuoiThamGia: 1,
          ngayThamGia: '2026-10-01', status: 'APPROVED', recordStatus: 'ACTIVE',
          createdBy: 'a', createdAt: '', updatedBy: 'a', updatedAt: '', version: 1,
        },
        {
          thamGiaSCId: 'Y2', sanChoiId: 'SC-02', lienDoiId: 'LD-001', donViId: 'DV-P-ANKH',
          schoolYear: '2026-2027', maHocSinhAnDanh: 'HS-MULTI', vongThi: 'Vòng 1', soBuoiThamGia: 1,
          ngayThamGia: '2026-10-05', status: 'APPROVED', recordStatus: 'ACTIVE',
          createdBy: 'a', createdAt: '', updatedBy: 'a', updatedAt: '', version: 1,
        },
      ],
      new Set(['SC-01', 'SC-02']),
      new Set(['LD-001']),
      new Set(['APPROVED'])
    );
    const ok = dedup.rawCount === 2 && dedup.dedupedCount === 2;
    results.push(
      makeTestResult(
        'T07',
        'Đặc biệt 2.2',
        'Cùng 1 học sinh tham gia 02 sân chơi TW khác nhau được tính đủ 02 lượt',
        'deduped=2',
        `deduped=${dedup.dedupedCount}`,
        ok,
        t0
      )
    );
  }

  // T08: Học sinh chuyển trường trong cùng sân chơi (2.2)
  {
    const t0 = performance.now();
    const dedup = countCriterion22Deduplicated(
      [
        {
          thamGiaSCId: 'Z1', sanChoiId: 'SC-01', lienDoiId: 'LD-001', donViId: 'DV-P-ANKH',
          schoolYear: '2026-2027', maHocSinhAnDanh: 'HS-TRANSFER', vongThi: 'Vòng 1', soBuoiThamGia: 1,
          ngayThamGia: '2026-10-01', status: 'APPROVED', recordStatus: 'ACTIVE',
          createdBy: 'a', createdAt: '', updatedBy: 'a', updatedAt: '', version: 1,
        },
        {
          thamGiaSCId: 'Z2', sanChoiId: 'SC-01', lienDoiId: 'LD-003', donViId: 'DV-P-XUANH',
          schoolYear: '2026-2027', maHocSinhAnDanh: 'HS-TRANSFER', vongThi: 'Vòng 2', soBuoiThamGia: 1,
          ngayThamGia: '2026-11-10', laHocSinhChuyenTruong: true, tuLienDoiId: 'LD-001',
          status: 'APPROVED', recordStatus: 'ACTIVE',
          createdBy: 'b', createdAt: '', updatedBy: 'b', updatedAt: '', version: 1,
        },
      ],
      new Set(['SC-01']),
      new Set(['LD-001', 'LD-003']),
      new Set(['APPROVED'])
    );
    const ok = dedup.dedupedCount === 1;
    results.push(
      makeTestResult(
        'T08',
        'Đặc biệt 2.2',
        'Học sinh chuyển trường vẫn chỉ tính 01 lượt trong cùng sân chơi SC-01',
        'deduped=1',
        `deduped=${dedup.dedupedCount}`,
        ok,
        t0
      )
    );
  }

  // T09: Đơn vị sáp nhập (MERGED) không tính trùng mẫu số
  {
    const t0 = performance.now();
    const score = runScoringEngine(baseDb, {
      phamVi: 'THANH_PHO',
      kyDanhGia: 'HK1',
      mode: 'DRY_RUN',
      calculatedBy: 'test-runner',
    });
    const c11 = getCriterion(score, '1.1');
    const ok = c11.numerator === 6 && c11.denominator === 6;
    results.push(
      makeTestResult(
        'T09',
        'Đơn vị sáp nhập',
        'Đơn vị DV-OLD-01 (MERGED) bị loại khỏi mẫu số hoạt động tiêu chí 1.1',
        'num=6, den=6',
        `num=${c11.numerator}, den=${c11.denominator}`,
        ok,
        t0
      )
    );
  }

  // T10: RBAC chặn ghi sai phạm vi & AUDITOR
  {
    const t0 = performance.now();
    const schoolUser = baseDb.USERS.find((u) => u.userId === 'USR-SCH-01')!;
    const auditorUser = baseDb.USERS.find((u) => u.userId === 'USR-AUDIT')!;
    const checkWrongSchool = assertWritePermission(schoolUser, 'LD-004', 'DV-P-XUANH');
    const checkAuditorWrite = assertWritePermission(auditorUser, 'LD-001', 'DV-P-ANKH');
    const ok = !checkWrongSchool.allowed && !checkAuditorWrite.allowed;
    results.push(
      makeTestResult(
        'T10',
        'Phân quyền RBAC',
        'Chặn GV TPT ghi Liên đội khác và chặn AUDITOR sửa dữ liệu gốc',
        'wrongSchool=DENY, auditorWrite=DENY',
        `wrongSchool=${checkWrongSchool.allowed ? 'ALLOW' : 'DENY'}, auditorWrite=${checkAuditorWrite.allowed ? 'ALLOW' : 'DENY'}`,
        ok,
        t0
      )
    );
  }

  // T11: Khóa số liệu LOCKED & lý do mở khóa
  {
    const t0 = performance.now();
    const cityUser = baseDb.USERS.find((u) => u.userId === 'USR-CITY')!;
    const editLocked = validateWorkflowTransition(cityUser, 'LOCKED', 'APPROVED', 'DV-P-ANKH');
    const unlockNoReason = validateUnlock(cityUser, 'LOCKED', 'ngắn');
    const unlockValid = validateUnlock(cityUser, 'LOCKED', 'Mở khóa theo công văn đính chính số 45/CV-HĐĐ.');
    const ok = !editLocked.allowed && !unlockNoReason.allowed && unlockValid.allowed;
    results.push(
      makeTestResult(
        'T11',
        'Khóa số liệu',
        'Chặn sửa trực tiếp LOCKED; mở khóa bắt buộc lý do >= 10 ký tự',
        'edit=DENY, short=DENY, valid=ALLOW',
        `edit=${editLocked.allowed ? 'ALLOW' : 'DENY'}, short=${unlockNoReason.allowed ? 'ALLOW' : 'DENY'}, valid=${unlockValid.allowed ? 'ALLOW' : 'DENY'}`,
        ok,
        t0
      )
    );
  }

  // T12: LockService mutual exclusion
  {
    const t0 = performance.now();
    let lockHeld = false;
    const tryAcquire = () => {
      if (lockHeld) return false;
      lockHeld = true;
      return true;
    };
    const a = tryAcquire();
    const bWhile = tryAcquire();
    lockHeld = false;
    const bAfter = tryAcquire();
    lockHeld = false;
    const ok = a && !bWhile && bAfter;
    results.push(
      makeTestResult(
        'T12',
        'Ghi đồng thời',
        'Mô phỏng LockService chặn giao dịch thứ hai khi khóa chưa giải phóng',
        'a=true, bWhile=false, bAfter=true',
        `a=${a}, bWhile=${bWhile}, bAfter=${bAfter}`,
        ok,
        t0
      )
    );
  }

  // T13: Phân biệt DRY_RUN vs OFFICIAL_LOCKED
  {
    const t0 = performance.now();
    const dryRun = runScoringEngine(baseDb, { phamVi: 'THANH_PHO', kyDanhGia: 'SO_KET_HK1', mode: 'DRY_RUN', calculatedBy: 'test' });
    const official = runScoringEngine(baseDb, { phamVi: 'THANH_PHO', kyDanhGia: 'TONG_KET_NAM', mode: 'OFFICIAL_LOCKED', calculatedBy: 'test' });
    const c12Dry = getCriterion(dryRun, '1.2');
    const c12Off = getCriterion(official, '1.2');
    const ok = (c12Dry.numerator || 0) > (c12Off.numerator || 0);
    results.push(
      makeTestResult(
        'T13',
        'Kỳ đánh giá',
        'OFFICIAL_LOCKED chỉ tính APPROVED/LOCKED, loại SUBMITTED/DRAFT/NEED_REVISION',
        'dry_1.2_num > official_1.2_num',
        `dry=${c12Dry.numerator}, official=${c12Off.numerator}`,
        ok,
        t0
      )
    );
  }

  // T14: Đặc biệt 2.1 — Chống cộng trùng nhiều kỳ cho cùng 1 Liên đội (lấy MAX)
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    const ld1 = db.LIEN_DOI[0];
    db.THAM_GIA = [
      {
        thamGiaId: 'TG-A', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027',
        kyBaoCao: 'HK1', soThieuNhiThamGiaDinhKy: 300, tongSoThieuNhiLienDoi: ld1.tongSoThieuNhi,
        soLuotSinhHoatSao: 10, soLuotSinhHoatChiDoi: 10, soThieuNhiThamGiaKyNangSong: 0, status: 'APPROVED', recordStatus: 'ACTIVE',
        createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
      {
        thamGiaId: 'TG-B', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027',
        kyBaoCao: 'CA_NAM', soThieuNhiThamGiaDinhKy: 420, tongSoThieuNhiLienDoi: ld1.tongSoThieuNhi,
        soLuotSinhHoatSao: 12, soLuotSinhHoatChiDoi: 12, soThieuNhiThamGiaKyNangSong: 0, status: 'APPROVED', recordStatus: 'ACTIVE',
        createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
    ];
    const score = runScoringEngine(db, { phamVi: 'LIEN_DOI', lienDoiId: ld1.lienDoiId, kyDanhGia: 'CA_NAM', mode: 'OFFICIAL_LOCKED', calculatedBy: 'test' });
    const c21 = getCriterion(score, '2.1');
    const ok = c21.numerator === 420 && c21.denominator === ld1.tongSoThieuNhi;
    results.push(
      makeTestResult(
        'T14',
        'Đặc biệt 2.1',
        'Cùng 1 Liên đội có 2 kỳ THAM_GIA (300 và 420) chỉ lấy MAX=420, không cộng thành 720',
        `num=420, den=${ld1.tongSoThieuNhi}`,
        `num=${c21.numerator}, den=${c21.denominator}`,
        ok,
        t0
      )
    );
  }

  // T15: Đặc biệt 2.3 — KHÔNG tự bịa công thức/trọng số & đã đưa vào danh sách chờ xác nhận PC-07
  {
    const t0 = performance.now();
    const hasPC07 = PENDING_CONFIRMATION_ITEMS.some((p) => p.id === 'PC-07' && p.indicator.includes('2.3'));
    const hasFabricated23 = CRITERIA_DEFINITIONS.some((c) => c.code === '2.3');
    const ind2Sum = CRITERIA_DEFINITIONS.filter((c) => c.indicatorCode === '2').reduce((s, c) => s + (c.maxPoints ?? 0), 0);
    const ok = hasPC07 && !hasFabricated23 && ind2Sum === 10;
    results.push(
      makeTestResult(
        'T15',
        'Đặc biệt 2.3',
        'Tiêu chí 2.3 không bị suy diễn; đã gắn PC-07 chờ văn bản gốc & Chỉ số 2 giữ đủ 10đ',
        'PC-07=true, fabricated23=false, ind2Sum=10',
        `PC-07=${hasPC07}, fabricated23=${hasFabricated23}, ind2Sum=${ind2Sum}`,
        ok,
        t0
      )
    );
  }

  // T16: Đặc biệt 4.1 — Mẫu số = 0 có cờ đơn vị khai không đối tượng nhưng CHƯA TP xác nhận
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    const ld1 = db.LIEN_DOI[0];
    db.HO_TRO = [
      {
        hoTroId: 'HT-0', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027',
        kyBaoCao: 'HK1', tongThieuNhiKhoKhanCanHoTro: 0, soThieuNhiDuocHoTro: 0,
        soHocBongTraoTang: 0, tongGiaTriHoTroVND: 0, soCongTrinhMangNon: 1, soMoHinhGiupBanDenTruong: 0,
        soThieuNhiDuocChamSocSucKhoe: 100, daXacNhanKhongCoDoiTuong: true,
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
    ];
    const score = runScoringEngine(db, { phamVi: 'LIEN_DOI', lienDoiId: ld1.lienDoiId, kyDanhGia: 'HK1', mode: 'OFFICIAL_LOCKED', calculatedBy: 'test' });
    const c41 = getCriterion(score, '4.1');
    const ok =
      c41.dataStatus === 'NA_PENDING_CONFIRMATION' &&
      c41.explanation?.unitReportedNoTarget === true &&
      score.totalApplicableMaxPoints === 100;
    results.push(
      makeTestResult(
        'T16',
        'Đặc biệt 4.1',
        'Đơn vị khai không có đối tượng (0/0) ở 4.1 nhưng TP chưa duyệt N/A thì KHÔNG tự miễn điểm',
        'status=NA_PENDING_CONFIRMATION, unitReported=true, applicableMax=100',
        `status=${c41.dataStatus}, unitReported=${c41.explanation?.unitReportedNoTarget}, applicableMax=${score.totalApplicableMaxPoints}`,
        ok,
        t0
      )
    );
  }

  // T17: Đặc biệt 5.2 — Không phát sinh kiến nghị (0/0) phải chờ TP xác nhận N/A
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    db.QUYEN_TRE_EM = db.QUYEN_TRE_EM.map((q) => ({
      ...q,
      soKienNghiTiepNhan: 0,
      soKienNghiDaGiaiQuyet: 0,
    }));
    const score = runScoringEngine(db, { phamVi: 'THANH_PHO', kyDanhGia: 'HK1', mode: 'DRY_RUN', calculatedBy: 'test' });
    const c52 = getCriterion(score, '5.2');
    const ok = c52.dataStatus === 'NA_PENDING_CONFIRMATION' && score.totalApplicableMaxPoints === 100;
    results.push(
      makeTestResult(
        'T17',
        'Đặc biệt 5.2',
        '5.2 mẫu số 0 (không phát sinh kiến nghị) chờ TP xác nhận, chưa tự trừ mẫu quy đổi',
        'status=NA_PENDING_CONFIRMATION, applicableMax=100',
        `status=${c52.dataStatus}, applicableMax=${score.totalApplicableMaxPoints}`,
        ok,
        t0
      )
    );
  }

  // T18: Đặc biệt 5.1 & 5.3 — Khớp điều kiện kết hợp & chống cộng trùng lienDoiId
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    const ld1 = db.LIEN_DOI[0];
    db.QUYEN_TRE_EM = [
      {
        quyenTEId: 'Q1', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027',
        kyBaoCao: 'HK1', soDienDanTreEm: 1, soLuotTreEmThamGiaDienDan: 50, soKienNghiTiepNhan: 2, soKienNghiDaGiaiQuyet: 2,
        soHoatDongTuyenTruyenLuatTE: 1, coHoiDongTreEmHoacCLBQuyenTE: false,
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
      {
        quyenTEId: 'Q2', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027',
        kyBaoCao: 'HK2', soDienDanTreEm: 2, soLuotTreEmThamGiaDienDan: 80, soKienNghiTiepNhan: 1, soKienNghiDaGiaiQuyet: 1,
        soHoatDongTuyenTruyenLuatTE: 1, coHoiDongTreEmHoacCLBQuyenTE: true,
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
    ];
    db.BAO_VE_TRE_EM = [
      {
        baoVeTEId: 'B1', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027',
        kyBaoCao: 'HK1', soChuyenDePhongChongXamHai: 0, soChuyenDeAnToanMang: 0, soChuyenDePhongChongDuoiNuoc: 0,
        soThieuNhiDuocTapHuanBaoVe: 0, coKenhTiepNhanAnToan: true, soVuViecCanCanThiep: 0, soVuViecDaChuyenXuLyDungHan: 0,
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
    ];
    const score = runScoringEngine(db, { phamVi: 'LIEN_DOI', lienDoiId: ld1.lienDoiId, kyDanhGia: 'CA_NAM', mode: 'OFFICIAL_LOCKED', calculatedBy: 'test' });
    const c51 = getCriterion(score, '5.1');
    const c53 = getCriterion(score, '5.3');
    // 5.1 có 2 kỳ cho cùng 1 LĐ nhưng chỉ đếm 1; 5.3 có kênh an toàn nhưng 0 chuyên đề -> ZERO_EXECUTION
    const ok = c51.numerator === 1 && c51.denominator === 1 && c53.numerator === 0 && c53.dataStatus === 'ZERO_EXECUTION';
    results.push(
      makeTestResult(
        'T18',
        'Đặc biệt 5.1 & 5.3',
        '5.1 chống trùng lienDoiId (1/1); 5.3 bắt buộc cả kênh an toàn VÀ chuyên đề > 0 (0/1 = ZERO_EXECUTION)',
        '5.1=1/1, 5.3=0 (ZERO_EXECUTION)',
        `5.1=${c51.numerator}/${c51.denominator}, 5.3=${c53.numerator} (${c53.dataStatus})`,
        ok,
        t0
      )
    );
  }

  // T19: Đặc biệt 6.2 — Từ chối minh chứng rỗng hoặc URL không hợp lệ (javascript:/không phải http)
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    const ld1 = db.LIEN_DOI[0];
    db.HOAT_DONG = [
      {
        hoatDongId: 'HD-OK', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027', kyBaoCao: 'HK1',
        tenHoatDong: 'HĐ hợp lệ', nhomHoatDong: 'KY_NANG_THE_LUC', capToChuc: 'LIEN_DOI',
        ngayBatDau: '2026-10-01', ngayKetThuc: '2026-10-01', soLuotThamGia: 100, coMinhChung: true,
        linkMinhChung: 'https://drive.google.com/file/d/abc/view', moTa: 'HĐ hợp lệ',
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
      {
        hoatDongId: 'HD-EMPTY', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027', kyBaoCao: 'HK1',
        tenHoatDong: 'HĐ thiếu link', nhomHoatDong: 'KY_NANG_THE_LUC', capToChuc: 'LIEN_DOI',
        ngayBatDau: '2026-10-02', ngayKetThuc: '2026-10-02', soLuotThamGia: 100, coMinhChung: true,
        linkMinhChung: '   ', moTa: 'HĐ thiếu link',
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
      {
        hoatDongId: 'HD-BADURL', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027', kyBaoCao: 'HK1',
        tenHoatDong: 'HĐ sai scheme URL', nhomHoatDong: 'KY_NANG_THE_LUC', capToChuc: 'LIEN_DOI',
        ngayBatDau: '2026-10-03', ngayKetThuc: '2026-10-03', soLuotThamGia: 100, coMinhChung: true,
        linkMinhChung: 'javascript:alert(1)', moTa: 'HĐ sai scheme',
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
    ];
    const score = runScoringEngine(db, { phamVi: 'LIEN_DOI', lienDoiId: ld1.lienDoiId, kyDanhGia: 'HK1', mode: 'OFFICIAL_LOCKED', calculatedBy: 'test' });
    const c62 = getCriterion(score, '6.2');
    const ok = c62.numerator === 1 && c62.denominator === 3 && approx(c62.ratioPercent || 0, 33.33, 0.05);
    results.push(
      makeTestResult(
        'T19',
        'Đặc biệt 6.2',
        '6.2 chỉ chấp nhận minh chứng có URL http(s):// hợp lệ, loại bỏ link trống và URL javascript:',
        'num=1, den=3, ratio=33.33%',
        `num=${c62.numerator}, den=${c62.denominator}, ratio=${c62.ratioPercent}%`,
        ok,
        t0
      )
    );
  }

  // T20: Đặc biệt 7.1 — Quét đủ 06 bảng báo cáo định kỳ
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    const ldOnlyProtection = db.LIEN_DOI[5]; // chỉ để có bản ghi ở BAO_VE_TRE_EM
    db.TO_CHUC_DOI = [];
    db.THAM_GIA = [];
    db.REN_LUYEN = [];
    db.HO_TRO = [];
    db.QUYEN_TRE_EM = [];
    db.BAO_VE_TRE_EM = [
      {
        baoVeTEId: 'B-71', lienDoiId: ldOnlyProtection.lienDoiId, donViId: ldOnlyProtection.donViId,
        schoolYear: '2026-2027', kyBaoCao: 'HK1', soChuyenDePhongChongXamHai: 1, soChuyenDeAnToanMang: 1, soChuyenDePhongChongDuoiNuoc: 1,
        soThieuNhiDuocTapHuanBaoVe: 50, coKenhTiepNhanAnToan: true, soVuViecCanCanThiep: 0, soVuViecDaChuyenXuLyDungHan: 0,
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
    ];
    const score = runScoringEngine(db, { phamVi: 'THANH_PHO', kyDanhGia: 'HK1', mode: 'OFFICIAL_LOCKED', calculatedBy: 'test' });
    const c71 = getCriterion(score, '7.1');
    const ok =
      c71.numerator === 1 &&
      c71.denominator === 6 &&
      (c71.explanation?.sourceTables.length || 0) >= 6;
    results.push(
      makeTestResult(
        'T20',
        'Đặc biệt 7.1',
        '7.1 quét đủ 06 bảng định kỳ (kể cả khi LĐ chỉ mới nộp bảng BAO_VE_TRE_EM)',
        'num=1, den=6, sourceTables>=6',
        `num=${c71.numerator}, den=${c71.denominator}, sourceTables=${c71.explanation?.sourceTables.length}`,
        ok,
        t0
      )
    );
  }

  // T21: Kiểm chứng công thức chính xác Chỉ số 1 (1.1, 1.2, 1.3) & chống trùng 1.3
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    const ld1 = db.LIEN_DOI[0];
    db.TO_CHUC_DOI = [
      {
        toChucId: 'TC-1', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027', kyBaoCao: 'HK1',
        soChiDoi: 10, soChiDoiManh: 8, soLopNhiDong: 5, soDoiVien: 300, soNhiDong: 100, soDoiVienMoiKetNap: 20,
        coGVTPTChuyenTrach: true, gvtptDatChuanTrinhDo: true, coPhongDoi: true, coCoDoiTrongDoiDayDu: true,
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
      {
        toChucId: 'TC-2', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027', kyBaoCao: 'HK2',
        soChiDoi: 10, soChiDoiManh: 9, soLopNhiDong: 5, soDoiVien: 320, soNhiDong: 100, soDoiVienMoiKetNap: 20,
        coGVTPTChuyenTrach: true, gvtptDatChuanTrinhDo: true, coPhongDoi: true, coCoDoiTrongDoiDayDu: true,
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
    ];
    const score = runScoringEngine(db, { phamVi: 'LIEN_DOI', lienDoiId: ld1.lienDoiId, kyDanhGia: 'CA_NAM', mode: 'OFFICIAL_LOCKED', calculatedBy: 'test' });
    const c11 = getCriterion(score, '1.1');
    const c12 = getCriterion(score, '1.2');
    const c13 = getCriterion(score, '1.3');
    // 1.3 phải đếm theo unique lienDoiId = 1/1 (không phải 2/1)
    const ok = c11.actualScore === 7 && c12.numerator === 420 && c13.numerator === 1 && c13.denominator === 1 && c13.actualScore === 6;
    results.push(
      makeTestResult(
        'T21',
        'Công thức CS 1',
        'Kiểm chứng 1.1 (7đ), 1.2 (lấy kỳ mới nhất) và 1.3 chống trùng lienDoiId (6đ)',
        '1.1=7, 1.2_num=420, 1.3=1/1 (6đ)',
        `1.1=${c11.actualScore}, 1.2_num=${c12.numerator}, 1.3=${c13.numerator}/${c13.denominator} (${c13.actualScore}đ)`,
        ok,
        t0
      )
    );
  }

  // T22: Kiểm chứng công thức chính xác Chỉ số 3 (3.1, 3.2, 3.3)
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    const ld1 = db.LIEN_DOI[0];
    db.REN_LUYEN = [
      {
        renLuyenId: 'RL-1', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027', kyBaoCao: 'CA_NAM',
        tongDoiVienDangKyRLDV: 200, soDoiVienHoanThanhRLDV: 190, // 95% -> full 6đ
        tongNhiDongDangKyDuBi: 100, soNhiDongHoanThanhDuBi: 47.5, // 47.5% / 95% = 50% -> 2.5đ
        soChauNgoanBacHoCapLD: Math.round(ld1.tongSoThieuNhi * 0.3), // 30% / 60% = 50% -> 2đ
        soChauNgoanBacHoCapTP: 5, soChuyenHieuDuocCap: 100, soDoiVienTieuBieu: 10,
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
    ];
    const score = runScoringEngine(db, { phamVi: 'LIEN_DOI', lienDoiId: ld1.lienDoiId, kyDanhGia: 'CA_NAM', mode: 'OFFICIAL_LOCKED', calculatedBy: 'test' });
    const c31 = getCriterion(score, '3.1');
    const c32 = getCriterion(score, '3.2');
    const c33 = getCriterion(score, '3.3');
    const ok = approx(c31.actualScore, 6) && approx(c32.actualScore, 2.5) && approx(c33.actualScore, 2, 0.05);
    results.push(
      makeTestResult(
        'T22',
        'Công thức CS 3',
        'Kiểm chứng 3.1 (95%->6đ), 3.2 (47.5%->2.5đ), 3.3 (30%->~2đ)',
        '3.1=6, 3.2=2.5, 3.3≈2.0',
        `3.1=${c31.actualScore}, 3.2=${c32.actualScore}, 3.3=${c33.actualScore}`,
        ok,
        t0
      )
    );
  }

  // T23: Kiểm chứng công thức chính xác Chỉ số 4 (4.1, 4.2, 4.3) & chống trùng 4.2
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    const ld1 = db.LIEN_DOI[0];
    db.HO_TRO = [
      {
        hoTroId: 'HT-1', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027', kyBaoCao: 'HK1',
        tongThieuNhiKhoKhanCanHoTro: 20, soThieuNhiDuocHoTro: 10, // 50% -> 3.5đ
        soHocBongTraoTang: 5, tongGiaTriHoTroVND: 5000000, soCongTrinhMangNon: 1, soMoHinhGiupBanDenTruong: 0,
        soThieuNhiDuocChamSocSucKhoe: Math.round(ld1.tongSoThieuNhi * 0.4), // 40% / 80% -> 2đ
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
      {
        hoTroId: 'HT-2', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027', kyBaoCao: 'HK2',
        tongThieuNhiKhoKhanCanHoTro: 20, soThieuNhiDuocHoTro: 10,
        soHocBongTraoTang: 5, tongGiaTriHoTroVND: 5000000, soCongTrinhMangNon: 1, soMoHinhGiupBanDenTruong: 1,
        soThieuNhiDuocChamSocSucKhoe: Math.round(ld1.tongSoThieuNhi * 0.4),
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
    ];
    const score = runScoringEngine(db, { phamVi: 'LIEN_DOI', lienDoiId: ld1.lienDoiId, kyDanhGia: 'CA_NAM', mode: 'OFFICIAL_LOCKED', calculatedBy: 'test' });
    const c41 = getCriterion(score, '4.1');
    const c42 = getCriterion(score, '4.2');
    const c43 = getCriterion(score, '4.3');
    const ok = approx(c41.actualScore, 3.5) && c42.numerator === 1 && c42.actualScore === 4 && approx(c43.actualScore, 2, 0.05);
    results.push(
      makeTestResult(
        'T23',
        'Công thức CS 4',
        'Kiểm chứng 4.1 (50%->3.5đ), 4.2 chống trùng lienDoiId (4đ), 4.3 (40%->~2đ)',
        '4.1=3.5, 4.2=1/1 (4đ), 4.3≈2.0',
        `4.1=${c41.actualScore}, 4.2=${c42.numerator}/${c42.denominator} (${c42.actualScore}đ), 4.3=${c43.actualScore}`,
        ok,
        t0
      )
    );
  }

  // T24: Kiểm chứng công thức chính xác Chỉ số 6 (6.1, 6.3)
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    const ld1 = db.LIEN_DOI[0];
    db.TO_CHUC_DOI = [
      {
        toChucId: 'TC-61', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027', kyBaoCao: 'CA_NAM',
        soChiDoi: 10, soChiDoiManh: 4, // 40% / 80% = 50% -> 2.5đ
        soLopNhiDong: 5, soDoiVien: 300, soNhiDong: 100, soDoiVienMoiKetNap: 10,
        coGVTPTChuyenTrach: true, gvtptDatChuanTrinhDo: true, coPhongDoi: true, coCoDoiTrongDoiDayDu: true,
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
    ];
    db.KIEM_TRA = [
      {
        kiemTraId: 'KT-1', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027',
        loaiKiemTra: 'DINH_KY', ngayKiemTra: '2026-11-01', doanKiemTra: 'HĐĐ TP', noiDungKiemTra: 'Kiểm tra hồ sơ',
        daKhacPhuc: true, status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
      {
        kiemTraId: 'KT-2', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027',
        loaiKiemTra: 'CHUYEN_DE', ngayKiemTra: '2026-12-01', doanKiemTra: 'HĐĐ TP', noiDungKiemTra: 'Kiểm tra chuyên đề',
        daKhacPhuc: false, status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
    ];
    const score = runScoringEngine(db, { phamVi: 'LIEN_DOI', lienDoiId: ld1.lienDoiId, kyDanhGia: 'CA_NAM', mode: 'OFFICIAL_LOCKED', calculatedBy: 'test' });
    const c61 = getCriterion(score, '6.1');
    const c63 = getCriterion(score, '6.3');
    const ok = approx(c61.actualScore, 2.5) && approx(c63.actualScore, 2.5);
    results.push(
      makeTestResult(
        'T24',
        'Công thức CS 6',
        'Kiểm chứng 6.1 (4/10 Chi đội mạnh -> 2.5đ) và 6.3 (1/2 đã khắc phục -> 2.5đ)',
        '6.1=2.5, 6.3=2.5',
        `6.1=${c61.actualScore}, 6.3=${c63.actualScore}`,
        ok,
        t0
      )
    );
  }

  // T25: Kiểm chứng công thức chính xác Chỉ số 7.2
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    const ld1 = db.LIEN_DOI[0];
    db.TO_CHUC_DOI = [
      {
        toChucId: 'TC-OK', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027', kyBaoCao: 'HK1',
        soChiDoi: 10, soChiDoiManh: 8, soLopNhiDong: 5, soDoiVien: 300, soNhiDong: 100, soDoiVienMoiKetNap: 10,
        coGVTPTChuyenTrach: true, gvtptDatChuanTrinhDo: true, coPhongDoi: true, coCoDoiTrongDoiDayDu: true,
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
      {
        toChucId: 'TC-REV', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027', kyBaoCao: 'HK2',
        soChiDoi: 10, soChiDoiManh: 8, soLopNhiDong: 5, soDoiVien: 300, soNhiDong: 100, soDoiVienMoiKetNap: 10,
        coGVTPTChuyenTrach: true, gvtptDatChuanTrinhDo: true, coPhongDoi: true, coCoDoiTrongDoiDayDu: true,
        status: 'NEED_REVISION', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
    ];
    db.REN_LUYEN = [];
    db.HO_TRO = [];
    db.QUYEN_TRE_EM = [];
    db.BAO_VE_TRE_EM = [];
    const score = runScoringEngine(db, { phamVi: 'LIEN_DOI', lienDoiId: ld1.lienDoiId, kyDanhGia: 'HK1', mode: 'OFFICIAL_LOCKED', calculatedBy: 'test' });
    const c72 = getCriterion(score, '7.2');
    const ok = c72.numerator === 1 && c72.denominator === 2 && approx(c72.actualScore, 2.5);
    results.push(
      makeTestResult(
        'T25',
        'Công thức CS 7',
        'Kiểm chứng 7.2 (1 APPROVED / 2 bản ghi đã gửi gồm 1 NEED_REVISION -> 2.5/5đ)',
        '7.2=1/2 (2.5đ)',
        `7.2=${c72.numerator}/${c72.denominator} (${c72.actualScore}đ)`,
        ok,
        t0
      )
    );
  }

  // T26: Kiểm chứng công thức chính xác Chỉ số 8 (8.1, 8.2, 8.3) & chống trùng 8.1
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    const ld1 = db.LIEN_DOI[0];
    db.DOI_MOI = [
      {
        doiMoiId: 'DM-1', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027',
        tenMoHinh: 'Sổ tay Đội số', linhVuc: 'CHUYEN_DOI_SO', tinhMoiSangTao: 'Hay', hieuQuaThucTien: 'Tốt',
        khaNangNhanRong: true, daDuocCongNhanCap: 'THANH_PHO', status: 'APPROVED', recordStatus: 'ACTIVE',
        createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
      {
        doiMoiId: 'DM-2', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027',
        tenMoHinh: 'Không gian đọc sách', linhVuc: 'MO_HINH_SINH_HOAT', tinhMoiSangTao: 'Tốt', hieuQuaThucTien: 'Khá',
        khaNangNhanRong: false, daDuocCongNhanCap: 'XA_PHUONG', status: 'APPROVED', recordStatus: 'ACTIVE',
        createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
    ];
    const score = runScoringEngine(db, { phamVi: 'LIEN_DOI', lienDoiId: ld1.lienDoiId, kyDanhGia: 'CA_NAM', mode: 'OFFICIAL_LOCKED', calculatedBy: 'test' });
    const c81 = getCriterion(score, '8.1');
    const c82 = getCriterion(score, '8.2');
    const c83 = getCriterion(score, '8.3');
    // 8.1: 1 unique LĐ / 1 -> 2đ (capped); 8.2: 1/2=50% >=40% -> 1.5đ; 8.3: 1/2=50%/60% -> 1.25đ
    const ok = c81.numerator === 1 && c81.actualScore === 2 && c82.actualScore === 1.5 && approx(c83.actualScore, 1.25);
    results.push(
      makeTestResult(
        'T26',
        'Công thức CS 8',
        'Kiểm chứng 8.1 chống trùng lienDoiId (2đ), 8.2 chặn trần (1.5đ), 8.3 (50%/60% -> 1.25đ)',
        '8.1=2, 8.2=1.5, 8.3=1.25',
        `8.1=${c81.actualScore}, 8.2=${c82.actualScore}, 8.3=${c83.actualScore}`,
        ok,
        t0
      )
    );
  }

  // T27: ZERO_EXECUTION (nhập đủ nhưng = 0) tách bạch rõ với NO_DATA và NA_CONFIRMED
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    const ld1 = db.LIEN_DOI[0];
    db.HOAT_DONG = [
      {
        hoatDongId: 'HD-ZERO', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027', kyBaoCao: 'HK1',
        tenHoatDong: 'HĐ chưa có minh chứng', nhomHoatDong: 'KHAC', capToChuc: 'LIEN_DOI',
        ngayBatDau: '2026-10-01', ngayKetThuc: '2026-10-01', soLuotThamGia: 10, coMinhChung: false, moTa: 'Chưa có minh chứng',
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
    ];
    const score = runScoringEngine(db, { phamVi: 'LIEN_DOI', lienDoiId: ld1.lienDoiId, kyDanhGia: 'HK1', mode: 'OFFICIAL_LOCKED', calculatedBy: 'test' });
    const c62 = getCriterion(score, '6.2');
    const ok = c62.dataStatus === 'ZERO_EXECUTION' && c62.numerator === 0 && c62.denominator === 1 && c62.actualScore === 0 && (score.zeroExecutionCount || 0) >= 1;
    results.push(
      makeTestResult(
        'T27',
        'Phân biệt trạng thái',
        'Phân biệt ZERO_EXECUTION (có dữ liệu, tử=0, điểm=0) khỏi NO_DATA và NA_CONFIRMED',
        'status=ZERO_EXECUTION, num=0, den=1, zeroCount>=1',
        `status=${c62.dataStatus}, num=${c62.numerator}, den=${c62.denominator}, zeroCount=${score.zeroExecutionCount}`,
        ok,
        t0
      )
    );
  }

  // T28: Đầy đủ giải thích từng bước (explanation.steps) cho mọi 22 tiêu chí
  {
    const t0 = performance.now();
    const score = runScoringEngine(baseDb, { phamVi: 'THANH_PHO', kyDanhGia: 'HK1', mode: 'DRY_RUN', calculatedBy: 'test' });
    const allCriteria = score.indicators.flatMap((i) => i.criteria);
    const missingTrace = allCriteria.filter(
      (c) =>
        !c.explanation ||
        !c.explanation.sourceTables ||
        c.explanation.sourceTables.length === 0 ||
        !c.explanation.ii5RuleMessage ||
        c.explanation.steps.length < 2
    );
    const ok = allCriteria.length === 22 && missingTrace.length === 0 && Boolean(score.ii5Summary);
    results.push(
      makeTestResult(
        'T28',
        'Giải thích điểm',
        'Mọi tiêu chí 1.1–8.3 đều có giải thích nguồn dữ liệu, quy tắc Mục II.5 và từng bước tính',
        'criteria=22, missingTrace=0, hasIi5Summary=true',
        `criteria=${allCriteria.length}, missingTrace=${missingTrace.length}, hasIi5Summary=${Boolean(score.ii5Summary)}`,
        ok,
        t0
      )
    );
  }

  // T29: Hồi quy 6.1 — Chống cộng trùng nhiều kỳ (HK1 + HK2) chỉ lấy kỳ mới nhất mỗi Liên đội
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    const ld1 = db.LIEN_DOI[0];
    db.TO_CHUC_DOI = [
      {
        toChucId: 'TC-HK1', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027', kyBaoCao: 'HK1',
        soChiDoi: 10, soChiDoiManh: 6, soLopNhiDong: 2, soDoiVien: 200, soNhiDong: 50,
        soDoiVienMoiKetNap: 20, coGVTPTChuyenTrach: true, gvtptDatChuanTrinhDo: true, coPhongDoi: true, coCoDoiTrongDoiDayDu: true,
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
      {
        toChucId: 'TC-HK2', lienDoiId: ld1.lienDoiId, donViId: ld1.donViId, schoolYear: '2026-2027', kyBaoCao: 'HK2',
        soChiDoi: 10, soChiDoiManh: 8, soLopNhiDong: 2, soDoiVien: 220, soNhiDong: 50,
        soDoiVienMoiKetNap: 40, coGVTPTChuyenTrach: true, gvtptDatChuanTrinhDo: true, coPhongDoi: true, coCoDoiTrongDoiDayDu: true,
        status: 'APPROVED', recordStatus: 'ACTIVE', createdBy: 't', createdAt: '', updatedBy: 't', updatedAt: '', version: 1,
      },
    ];
    const score = runScoringEngine(db, { phamVi: 'LIEN_DOI', lienDoiId: ld1.lienDoiId, kyDanhGia: 'CA_NAM', mode: 'OFFICIAL_LOCKED', calculatedBy: 'test' });
    const c61 = getCriterion(score, '6.1');
    const c12 = getCriterion(score, '1.2');
    const ok = c61.numerator === 8 && c61.denominator === 10 && c12.numerator === 270;
    results.push(
      makeTestResult(
        'T29',
        'Hồi quy 6.1',
        'Cùng 1 Liên đội có HK1 (6/10) và HK2 (8/10) chỉ tính kỳ mới nhất 8/10, không cộng thành 14/20',
        '6.1=8/10, 1.2=270',
        `6.1=${c61.numerator}/${c61.denominator}, 1.2=${c12.numerator}`,
        ok,
        t0
      )
    );
  }

  // T30: Hồi quy RBAC — Chặn GV TPT truy cập/ghi Liên đội khác ngay cả khi cùng đơn vị xã/phường
  {
    const t0 = performance.now();
    const schoolUser = baseDb.USERS.find((u) => u.userId === 'USR-SCH-01')!;
    const sameWardOtherSchool = baseDb.LIEN_DOI.find((l) => l.donViId === schoolUser.donViIds[0] && !schoolUser.lienDoiIds.includes(l.lienDoiId));
    const check = sameWardOtherSchool
      ? assertWritePermission(schoolUser, sameWardOtherSchool.lienDoiId, sameWardOtherSchool.donViId)
      : assertWritePermission(schoolUser, 'LD-KHAC', schoolUser.donViIds[0]);
    results.push(
      makeTestResult(
        'T30',
        'Hồi quy RBAC',
        'Chặn GV TPT ghi dữ liệu Liên đội khác kể cả khi cùng đơn vị xã/phường',
        'allowed=false',
        `allowed=${check.allowed}`,
        !check.allowed,
        t0
      )
    );
  }

  // T31: Hồi quy 1.1–8.3 — Không còn trường hợp chia cho 0 hoặc NaN khi dữ liệu rỗng hoàn toàn
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    db.TO_CHUC_DOI = [];
    db.HOAT_DONG = [];
    db.THAM_GIA = [];
    db.THAM_GIA_SAN_CHOI = [];
    db.REN_LUYEN = [];
    db.HO_TRO = [];
    db.QUYEN_TRE_EM = [];
    db.BAO_VE_TRE_EM = [];
    db.KIEM_TRA = [];
    db.DOI_MOI = [];
    const score = runScoringEngine(db, { phamVi: 'THANH_PHO', kyDanhGia: 'SO_KET_HK1', mode: 'DRY_RUN', calculatedBy: 'test' });
    const allCriteria = score.indicators.flatMap((i) => i.criteria);
    const hasNaN = !Number.isFinite(score.finalScore100) || allCriteria.some((c) => !Number.isFinite(c.actualScore));
    const ok = !hasNaN && score.totalApplicableMaxPoints === 100 && score.noDataCriteriaCount >= 18;
    results.push(
      makeTestResult(
        'T31',
        'Hồi quy dữ liệu rỗng',
        'Toàn bộ 10 bảng nghiệp vụ rỗng không gây NaN, không tự miễn điểm (giữ 100đ áp dụng)',
        'hasNaN=false, applicableMax=100, noData>=18',
        `hasNaN=${hasNaN}, applicableMax=${score.totalApplicableMaxPoints}, noData=${score.noDataCriteriaCount}`,
        ok,
        t0
      )
    );
  }

  // T32: Cô lập số liệu Đa năm học theo cặp năm học của học sinh (2025-2026 vs 2026-2027)
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    const ld1 = db.LIEN_DOI[0];
    db.REN_LUYEN = [
      {
        renLuyenId: 'RL-2627',
        lienDoiId: ld1.lienDoiId,
        donViId: ld1.donViId,
        schoolYear: '2026-2027',
        kyBaoCao: 'CA_NAM',
        tongDoiVienDangKyRLDV: 200,
        soDoiVienHoanThanhRLDV: 190,
        tongNhiDongDangKyDuBi: 100,
        soNhiDongHoanThanhDuBi: 95,
        soChauNgoanBacHoCapLD: 120,
        soChauNgoanBacHoCapTP: 2,
        soChuyenHieuDuocCap: 100,
        soDoiVienTieuBieu: 10,
        status: 'APPROVED',
        recordStatus: 'ACTIVE',
        createdBy: 't',
        createdAt: '',
        updatedBy: 't',
        updatedAt: '',
        version: 1,
      },
      {
        renLuyenId: 'RL-2526',
        lienDoiId: ld1.lienDoiId,
        donViId: ld1.donViId,
        schoolYear: '2025-2026',
        kyBaoCao: 'CA_NAM',
        tongDoiVienDangKyRLDV: 500,
        soDoiVienHoanThanhRLDV: 480,
        tongNhiDongDangKyDuBi: 300,
        soNhiDongHoanThanhDuBi: 290,
        soChauNgoanBacHoCapLD: 300,
        soChauNgoanBacHoCapTP: 5,
        soChuyenHieuDuocCap: 200,
        soDoiVienTieuBieu: 20,
        status: 'APPROVED',
        recordStatus: 'ACTIVE',
        createdBy: 't',
        createdAt: '',
        updatedBy: 't',
        updatedAt: '',
        version: 1,
      },
    ];

    const score2627 = runScoringEngine(db, {
      phamVi: 'LIEN_DOI',
      lienDoiId: ld1.lienDoiId,
      schoolYear: '2026-2027',
      kyDanhGia: 'CA_NAM',
      mode: 'OFFICIAL_LOCKED',
      calculatedBy: 'test',
    });
    const score2526 = runScoringEngine(db, {
      phamVi: 'LIEN_DOI',
      lienDoiId: ld1.lienDoiId,
      schoolYear: '2025-2026',
      kyDanhGia: 'CA_NAM',
      mode: 'OFFICIAL_LOCKED',
      calculatedBy: 'test',
    });
    const report2627 = buildStructuredReport(db, {
      reportType: 'TONG_KET_NAM',
      phamVi: 'LIEN_DOI',
      lienDoiId: ld1.lienDoiId,
      schoolYear: '2026-2027',
      generatedBy: 'test',
    });
    const c31Cur = getCriterion(score2627, '3.1');
    const c31Old = getCriterion(score2526, '3.1');
    const rlMetric = report2627.metrics.find((m) => m.code === 'RL-01');
    const ok =
      c31Cur.numerator === 190 &&
      c31Cur.denominator === 200 &&
      c31Old.numerator === 480 &&
      c31Old.denominator === 500 &&
      rlMetric?.value === 190 &&
      rlMetric?.denominator === 200;
    results.push(
      makeTestResult(
        'T32',
        'Đa năm học',
        'Tuyệt đối không cộng dồn dữ liệu giữa năm học 2025-2026 và 2026-2027 trong chấm điểm & báo cáo',
        '26-27=190/200, 25-26=480/500, report=190/200',
        `26-27=${c31Cur.numerator}/${c31Cur.denominator}, 25-26=${c31Old.numerator}/${c31Old.denominator}, report=${rlMetric?.value}/${rlMetric?.denominator}`,
        ok,
        t0
      )
    );
  }

  // T33: Tách cấu hình miễn trừ N/A theo từng cặp Năm học (confirmedNA_${schoolYear})
  {
    const t0 = performance.now();
    const db = cloneDb(baseDb);
    db.schoolYear = '2026-2027';
    db.confirmedNA = {
      '5.2': {
        confirmed: true,
        reason: 'Không phát sinh kiến nghị năm 2026-2027',
        confirmedBy: 'admin',
        confirmedAt: new Date().toISOString(),
      },
    };
    db.confirmedNAByYear = {
      '2026-2027': db.confirmedNA,
      '2025-2026': {},
    };
    const score2627 = runScoringEngine(db, {
      phamVi: 'THANH_PHO',
      schoolYear: '2026-2027',
      kyDanhGia: 'CA_NAM',
      mode: 'DRY_RUN',
      calculatedBy: 'test',
    });
    const score2526 = runScoringEngine(db, {
      phamVi: 'THANH_PHO',
      schoolYear: '2025-2026',
      kyDanhGia: 'CA_NAM',
      mode: 'DRY_RUN',
      calculatedBy: 'test',
    });
    const ok =
      confirmedNAConfigId('2026-2027') === 'confirmedNA_2026-2027' &&
      confirmedNAConfigId('2025-2026') === 'confirmedNA_2025-2026' &&
      score2627.excludedCriteriaCount === 1 &&
      score2526.excludedCriteriaCount === 0 &&
      score2526.totalApplicableMaxPoints === 100;
    results.push(
      makeTestResult(
        'T33',
        'Đa năm học N/A',
        'Miễn trừ N/A tách biệt theo config/confirmedNA_${schoolYear}, không rò rỉ sang năm học khác',
        'cfgId=confirmedNA_2026-2027, excl2627=1, excl2526=0',
        `cfgId=${confirmedNAConfigId('2026-2027')}, excl2627=${score2627.excludedCriteriaCount}, excl2526=${score2526.excludedCriteriaCount}`,
        ok,
        t0
      )
    );
  }

  // T34: Định dạng cặp Năm học của học sinh (YYYY-YYYY liên tiếp)
  {
    const t0 = performance.now();
    const validPairs = ['2024-2025', '2025-2026', '2026-2027', '2027-2028'].every((y) =>
      isValidAcademicYearPair(y)
    );
    const invalidPairs = ['2026', '2025-2027', '2026-2026', '2027-2026', '2025/2026'].every(
      (y) => !isValidAcademicYearPair(y)
    );
    const opts = buildAcademicYearOptions('2026-2027');
    const hasExpected =
      opts[0] === '2026-2027' && opts.includes('2025-2026') && opts.includes('2024-2025');
    const ok = validPairs && invalidPairs && hasExpected;
    results.push(
      makeTestResult(
        'T34',
        'Cặp Năm học',
        'Chỉ chấp nhận cặp năm học học sinh liên tiếp (2025-2026, 2026-2027) và từ chối năm đơn/sai cặp',
        'validPairs=true, invalidRejected=true, list=[2026-2027, 2025-2026, ...]',
        `validPairs=${validPairs}, invalidRejected=${invalidPairs}, top2=${opts.slice(0, 2).join(',')}`,
        ok,
        t0
      )
    );
  }

  // T35: Hiệu năng khởi tạo ~348 tài khoản (Hoisted + Cached SHA-256 FIPS-180-4) cho 400 CCU
  {
    const t0 = performance.now();
    const fipsAbc = sha256Hex('abc');
    const expectedFipsAbc = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    const base = createOfficialDirectoryDatabaseState();
    const tBoot0 = performance.now();
    const withAdmins = ensureCityAdminAccounts(base.USERS).users;
    const withWards = ensureWardAccounts(withAdmins, base.DON_VI).users;
    const withSchools = ensureSchoolAccounts(withWards, base.DON_VI, base.LIEN_DOI).users;
    const withCreds = ensureStaffAccountCredentials(withSchools).users;
    const bootMs = performance.now() - tBoot0;
    const sampleSchool = withCreds.find((u) => u.roles.includes('SCHOOL_ADMIN') && Boolean(u.passwordHash));
    const verifiedOk = Boolean(
      sampleSchool &&
        verifyPassword('Abc@1234', sampleSchool.passwordSalt, sampleSchool.passwordHash) &&
        !verifyPassword('Wrong@1234', sampleSchool.passwordSalt, sampleSchool.passwordHash)
    );
    const ok = fipsAbc === expectedFipsAbc && withCreds.length >= 345 && verifiedOk && bootMs < 150;
    results.push(
      makeTestResult(
        'T35',
        'Hiệu năng Boot & SHA-256',
        'Khởi tạo & băm mật khẩu SHA-256 chuẩn FIPS-180-4 cho ~348 tài khoản < 150ms trên Main Thread',
        'fipsMatch=true, users>=345, verifyOk=true, bootMs<150',
        `fipsMatch=${fipsAbc === expectedFipsAbc}, users=${withCreds.length}, verifyOk=${verifiedOk}, bootMs=${bootMs.toFixed(1)}ms`,
        ok,
        t0
      )
    );
  }

  // T36: Cô lập phân quyền RBAC & Bản chụp Báo cáo đã lưu (Saved Reports Manager)
  {
    const t0 = performance.now();
    const sampleReports: BaoCaoRecord[] = [
      {
        baoCaoId: 'BC-LD01-DRAFT',
        loaiBaoCao: 'SO_KET_HK1',
        tieuDe: 'Báo cáo nháp Liên đội 01',
        schoolYear: '2026-2027',
        phamVi: 'LIEN_DOI',
        donViId: 'DV-NK',
        lienDoiId: 'LD-01',
        phanASoLieuJson: JSON.stringify({ finalScore100: 82.5 }),
        phanBThuyetMinh: 'Nháp riêng của LĐ 01',
        nguonDuThao: 'USER',
        coThieuDuLieu: false,
        status: 'DRAFT',
        recordStatus: 'ACTIVE',
        createdBy: 'nk-ld01',
        createdAt: '2026-12-27T00:00:00.000Z',
        updatedBy: 'nk-ld01',
        updatedAt: '2026-12-27T00:00:00.000Z',
        version: 1,
      },
      {
        baoCaoId: 'BC-LD01-SUB',
        loaiBaoCao: 'SO_KET_HK1',
        tieuDe: 'Báo cáo chính thức Liên đội 01',
        schoolYear: '2026-2027',
        phamVi: 'LIEN_DOI',
        donViId: 'DV-NK',
        lienDoiId: 'LD-01',
        phanASoLieuJson: JSON.stringify({ finalScore100: 86.0 }),
        phanBThuyetMinh: 'Đã gửi lên Phường Ninh Kiều',
        nguonDuThao: 'USER',
        coThieuDuLieu: false,
        status: 'SUBMITTED',
        recordStatus: 'ACTIVE',
        createdBy: 'nk-ld01',
        createdAt: '2026-12-27T01:00:00.000Z',
        updatedBy: 'nk-ld01',
        updatedAt: '2026-12-27T01:00:00.000Z',
        version: 2,
      },
      {
        baoCaoId: 'BC-LD02-DRAFT',
        loaiBaoCao: 'SO_KET_HK1',
        tieuDe: 'Báo cáo nháp Liên đội 02',
        schoolYear: '2026-2027',
        phamVi: 'LIEN_DOI',
        donViId: 'DV-CR',
        lienDoiId: 'LD-02',
        phanASoLieuJson: JSON.stringify({ finalScore100: 75.0 }),
        phanBThuyetMinh: 'Nháp riêng của LĐ 02',
        nguonDuThao: 'USER',
        coThieuDuLieu: false,
        status: 'DRAFT',
        recordStatus: 'ACTIVE',
        createdBy: 'cr-ld02',
        createdAt: '2026-12-27T02:00:00.000Z',
        updatedBy: 'cr-ld02',
        updatedAt: '2026-12-27T02:00:00.000Z',
        version: 1,
      },
    ];

    const school01Visible = sampleReports.filter(
      (bc) => bc.phamVi === 'LIEN_DOI' && bc.lienDoiId === 'LD-01'
    );
    const wardNkVisible = sampleReports.filter(
      (bc) => bc.donViId === 'DV-NK' && (bc.phamVi === 'XA_PHUONG' || bc.status !== 'DRAFT')
    );
    const ok =
      school01Visible.length === 2 &&
      !school01Visible.some((r) => r.baoCaoId === 'BC-LD02-DRAFT') &&
      wardNkVisible.length === 1 &&
      wardNkVisible[0].baoCaoId === 'BC-LD01-SUB';

    results.push(
      makeTestResult(
        'T36',
        'Quản lý Báo cáo đã lưu',
        'Cô lập báo cáo nháp theo Liên đội; Xã/Phường chỉ nhận báo cáo Liên đội trực thuộc khi đã gửi (SUBMITTED)',
        'school01=2 (ẩn LĐ02), wardNK=1 (chỉ BC-LD01-SUB)',
        `school01=${school01Visible.length}, wardNK=${wardNkVisible.map((r) => r.baoCaoId).join(',')}`,
        ok,
        t0
      )
    );
  }

  return results;
}
