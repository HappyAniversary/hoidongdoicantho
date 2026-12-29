import React, { useMemo, useState } from 'react';
import { Calculator, Lock, Download, ShieldCheck, AlertCircle, SearchCheck, Info } from 'lucide-react';
import { CriterionScoreResult, DatabaseState, ScoringRunRecord, UserAccount } from '../../types/schema';
import { canConfirmNA, canLockOrUnlock } from '../../services/authService';
import { matchesRecordSchoolYear, runScoringEngine } from '../../services/scoringEngine';
import { exportScoringToExcel } from '../../services/exportService';
import { KpiMetric, Modal } from '../SharedUI';

export function ScoringView({
  db,
  user,
  readOnly = false,
  onSaveScoringRun,
  onToggleNA,
  onNotify,
}: {
  db: DatabaseState;
  user: UserAccount;
  readOnly?: boolean;
  onSaveScoringRun: (run: ScoringRunRecord) => void;
  onToggleNA: (code: string, confirmed: boolean, reason: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [phamVi, setPhamVi] = useState<'THANH_PHO' | 'XA_PHUONG' | 'LIEN_DOI'>('THANH_PHO');
  const [selectedDonViId, setSelectedDonViId] = useState(
    db.DON_VI.find((d) => d.loaiDonVi !== 'THANH_PHO' && d.recordStatus === 'ACTIVE')?.donViId || ''
  );
  const [selectedLienDoiId, setSelectedLienDoiId] = useState(db.LIEN_DOI[0]?.lienDoiId || '');
  const [mode, setMode] = useState<'DRY_RUN' | 'OFFICIAL_LOCKED'>('DRY_RUN');
  const [activeTab, setActiveTab] = useState<'matrix' | 'ranking' | 'history'>('matrix');
  const [naModal, setNaModal] = useState<{ code: string; name: string } | null>(null);
  const [naReason, setNaReason] = useState('');
  const [explainCriterion, setExplainCriterion] = useState<CriterionScoreResult | null>(null);

  const score = useMemo(
    () =>
      runScoringEngine(db, {
        phamVi,
        donViId: phamVi === 'XA_PHUONG' ? selectedDonViId : undefined,
        lienDoiId: phamVi === 'LIEN_DOI' ? selectedLienDoiId : undefined,
        kyDanhGia: mode === 'OFFICIAL_LOCKED' ? 'TONG_KET_NAM' : 'SO_KET_HK1',
        mode,
        calculatedBy: user.email,
      }),
    [db, phamVi, selectedDonViId, selectedLienDoiId, mode, user.email]
  );

  // Ranking strictly from APPROVED/LOCKED records — NO invented classification thresholds
  const rankingRows = useMemo(() => {
    const wards = db.DON_VI.filter((d) => d.recordStatus === 'ACTIVE' && d.loaiDonVi !== 'THANH_PHO');
    return wards
      .map((dv) => {
        const s = runScoringEngine(db, {
          phamVi: 'XA_PHUONG',
          donViId: dv.donViId,
          kyDanhGia: 'APPROVED_ONLY',
          mode: 'OFFICIAL_LOCKED',
          calculatedBy: user.email,
        });
        return {
          donViId: dv.donViId,
          tenDonVi: dv.tenDonVi,
          loaiDonVi: dv.loaiDonVi,
          achieved: s.totalAchievedPoints,
          applicableMax: s.totalApplicableMaxPoints,
          finalScore100: s.finalScore100,
          noDataCount: s.noDataCriteriaCount,
          zeroExecutionCount: s.zeroExecutionCount || 0,
        };
      })
      .sort((a, b) => b.finalScore100 - a.finalScore100);
  }, [db, user.email]);

  const yearHistory = useMemo(
    () => db.CHAM_DIEM.filter((h) => matchesRecordSchoolYear(h.schoolYear, db.schoolYear)),
    [db.CHAM_DIEM, db.schoolYear]
  );

  const excludedPts = score.excludedMaxPoints ?? Math.round((100 - score.totalApplicableMaxPoints) * 100) / 100;
  const zeroExecCount = score.zeroExecutionCount ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#123B64]">16–17. Bộ máy tính điểm 08 chỉ số & Giải thích phép tính</h2>
          <p className="text-sm text-[#475B70] mt-1">
            Công thức chuẩn: Tổng điểm đạt ÷ Tổng điểm tối đa phần áp dụng × 100, làm tròn 01 chữ số thập phân. Phiên bản: <span className="font-mono">{score.formulaVersion}</span>. Không tự đặt ngưỡng xếp loại thi đua.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => exportScoringToExcel(score)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium text-[#123B64] bg-white border border-[#DCE5F0] hover:bg-[#EAF3FC] rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" /> Xuất Excel
          </button>
          {!readOnly && (
            <>
              <button
                onClick={() => {
                  onSaveScoringRun({ ...score, mode: 'DRY_RUN', note: 'Lưu phiên tính thử để đối chiếu.' });
                  onNotify('success', `Đã lưu lịch sử tính thử (${score.finalScore100.toFixed(1)} điểm).`);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium text-[#123B64] bg-[#EAF3FC] hover:bg-[#D6E8FA] rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Calculator className="w-3.5 h-3.5" /> Lưu tính thử
              </button>
              <button
                onClick={() => {
                  if (!canLockOrUnlock(user)) {
                    onNotify('error', 'Chỉ CITY_ADMIN hoặc SUPER_ADMIN mới được khóa kết quả chấm điểm chính thức.');
                    return;
                  }
                  const lockedRun = runScoringEngine(db, {
                    phamVi,
                    donViId: phamVi === 'XA_PHUONG' ? selectedDonViId : undefined,
                    lienDoiId: phamVi === 'LIEN_DOI' ? selectedLienDoiId : undefined,
                    kyDanhGia: 'TONG_KET_NAM',
                    mode: 'OFFICIAL_LOCKED',
                    calculatedBy: user.email,
                    note: 'Khóa kết quả chấm điểm chính thức (chỉ tính bản ghi APPROVED/LOCKED).',
                  });
                  onSaveScoringRun(lockedRun);
                  onNotify('success', `Đã khóa bảng điểm ${lockedRun.chamDiemId} (${lockedRun.finalScore100.toFixed(1)} điểm).`);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Lock className="w-3.5 h-3.5" /> Khóa kết quả
              </button>
            </>
          )}
        </div>
      </div>

      {/* Controls */}
      <div className="bg-white border border-[#DCE5F0] rounded-lg p-4 flex flex-wrap items-center gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-[#F5F8FC] rounded-lg border border-[#DCE5F0]">
          {(['THANH_PHO', 'XA_PHUONG', 'LIEN_DOI'] as const).map((pv) => (
            <button
              key={pv}
              onClick={() => setPhamVi(pv)}
              className={`px-3 py-1.5 text-[13px] font-medium rounded-md cursor-pointer whitespace-nowrap ${
                phamVi === pv ? 'bg-[#123B64] text-white' : 'text-[#475B70] hover:text-[#123B64]'
              }`}
            >
              {pv === 'THANH_PHO' ? 'Toàn Thành phố' : pv === 'XA_PHUONG' ? 'Xã / Phường' : 'Liên đội'}
            </button>
          ))}
        </div>

        {phamVi === 'XA_PHUONG' && (
          <select
            value={selectedDonViId}
            onChange={(e) => setSelectedDonViId(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-[#DCE5F0] rounded-lg text-[#123B64]"
          >
            {db.DON_VI.filter((d) => d.recordStatus === 'ACTIVE' && d.loaiDonVi !== 'THANH_PHO').map((d) => (
              <option key={d.donViId} value={d.donViId}>{d.tenDonVi}</option>
            ))}
          </select>
        )}

        {phamVi === 'LIEN_DOI' && (
          <select
            value={selectedLienDoiId}
            onChange={(e) => setSelectedLienDoiId(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-[#DCE5F0] rounded-lg text-[#123B64]"
          >
            {db.LIEN_DOI.filter((l) => l.recordStatus === 'ACTIVE').map((l) => (
              <option key={l.lienDoiId} value={l.lienDoiId}>{l.tenLienDoi}</option>
            ))}
          </select>
        )}

        <div className="inline-flex items-center gap-1 p-1 bg-[#EAF3FC] rounded-lg ml-auto">
          <button
            onClick={() => setMode('DRY_RUN')}
            className={`px-3 py-1.5 text-[13px] font-medium rounded-md cursor-pointer whitespace-nowrap ${
              mode === 'DRY_RUN' ? 'bg-white text-[#123B64] shadow-sm' : 'text-[#475B70]'
            }`}
          >
            Tính thử (gồm Đã gửi)
          </button>
          <button
            onClick={() => setMode('OFFICIAL_LOCKED')}
            className={`px-3 py-1.5 text-[13px] font-medium rounded-md cursor-pointer whitespace-nowrap ${
              mode === 'OFFICIAL_LOCKED' ? 'bg-white text-[#123B64] shadow-sm' : 'text-[#475B70]'
            }`}
          >
            Chỉ bản ghi đã duyệt / khóa
          </button>
        </div>
      </div>

      {/* Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiMetric
          label="Điểm quy đổi thang 100"
          value={score.finalScore100.toFixed(1)}
          sub="Làm tròn 01 chữ số thập phân"
          tone="navy"
        />
        <KpiMetric
          label="Điểm đạt / Tối đa áp dụng"
          value={`${score.totalAchievedPoints.toFixed(2)} / ${score.totalApplicableMaxPoints}`}
          sub={`100 − ${excludedPts} (N/A xác nhận) = ${score.totalApplicableMaxPoints}`}
          tone="green"
        />
        <KpiMetric
          label="Chưa nhập / Mẫu số 0 chờ TP"
          value={score.noDataCriteriaCount}
          sub={`Không thực hiện (0 điểm): ${zeroExecCount} tiêu chí`}
          tone="gold"
        />
        <KpiMetric
          label="Tiêu chí chờ xác nhận nguồn"
          value={score.pendingConfirmationCount}
          sub="Cấu hình linh hoạt trong bảng CONFIG"
          tone="blue"
        />
      </div>

      {/* Mục II.5 Summary & PC-07 (2.3) Notice */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="bg-[#EAF3FC] border border-[#C6DCF4] rounded-lg p-3.5 text-[13px] text-[#123B64] flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-[#1976D2]" />
          <div className="space-y-1">
            <div className="font-semibold">Kiểm soát nguyên tắc loại trừ điểm (Mục II.5)</div>
            <div className="font-mono text-xs text-[#1D4E7F]">
              {score.ii5Summary || `100 − ${excludedPts} (N/A xác nhận) = ${score.totalApplicableMaxPoints} điểm áp dụng | Quy đổi = (${score.totalAchievedPoints.toFixed(2)} ÷ ${score.totalApplicableMaxPoints}) × 100 = ${score.finalScore100.toFixed(1)}.`}
            </div>
            <div className="text-xs text-[#475B70] leading-relaxed">
              Hệ thống <strong>KHÔNG tự động miễn điểm</strong> khi thiếu dữ liệu hoặc mẫu số bằng 0 chưa có xác nhận TP; điểm loại trừ N/A không tự chuyển sang tiêu chí khác.
            </div>
          </div>
        </div>
        <div className="bg-[#FFF8E7] border border-[#F0D49B] rounded-lg p-3.5 text-[13px] text-[#7A5200] flex items-start gap-2.5">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309]" />
          <div className="space-y-1">
            <div className="font-semibold">Lưu ý xác minh nguồn — Tiêu chí 2.3 (PC-07)</div>
            <div className="text-xs leading-relaxed">
              Bộ cấu hình hiện triển khai 22 tiêu chí (1.1–8.3); chưa có bản gốc PDF/Word để xác minh sự tồn tại, tên gọi, công thức và mức điểm riêng cho <strong>tiêu chí 2.3</strong>. Hệ thống không tự suy diễn; Chỉ số 2 tạm giữ nguyên tổng 10 điểm chính thức (2.1 + 2.2).
            </div>
          </div>
        </div>
      </div>

      {/* Sub-view tabs */}
      <div className="border-b border-[#DCE5F0] flex items-center gap-6">
        {[
          { id: 'matrix', label: 'Bảng điểm 08 chỉ số (1.1 – 8.3)' },
          { id: 'ranking', label: 'Thống kê xã/phường (đã phê duyệt)' },
          { id: 'history', label: `Lịch sử tính điểm (${yearHistory.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id as 'matrix' | 'ranking' | 'history')}
            className={`pb-3 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === t.id
                ? 'border-[#1976D2] text-[#123B64]'
                : 'border-transparent text-[#475B70] hover:text-[#123B64]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'matrix' && (
        <div className="bg-white border border-[#DCE5F0] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F5F8FC] text-[#475B70] text-[13px] font-semibold">
                <tr>
                  <th className="px-4 py-3 text-left">Mã</th>
                  <th className="px-4 py-3 text-left">Tên chỉ số / tiêu chí thành phần</th>
                  <th className="px-4 py-3 text-right">Tử số / Mẫu số</th>
                  <th className="px-4 py-3 text-right">Tỷ lệ</th>
                  <th className="px-4 py-3 text-right">Điểm đạt / Tối đa</th>
                  <th className="px-4 py-3 text-left">Trạng thái (05 loại)</th>
                  <th className="px-4 py-3 text-right">Kiểm tra & N/A</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAF0F7]">
                {score.indicators.map((ind) => (
                  <React.Fragment key={ind.indicatorCode}>
                    <tr className="bg-[#EAF3FC]/70 font-semibold text-[#123B64]">
                      <td className="px-4 py-2.5 font-mono">CS {ind.indicatorCode}</td>
                      <td className="px-4 py-2.5" colSpan={3}>{ind.indicatorName}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {ind.achievedPoints.toFixed(2)} / {ind.applicableMaxPoints}
                      </td>
                      <td className="px-4 py-2.5 text-[13px] font-normal" colSpan={2}>
                        {ind.hasMissingData ? 'Có tiêu chí chưa đủ dữ liệu' : 'Đủ dữ liệu'}
                      </td>
                    </tr>
                    {ind.criteria.map((c) => {
                      const isNA = c.dataStatus === 'NA_CONFIRMED';
                      const statusClass =
                        c.dataStatus === 'HAS_DATA'
                          ? 'text-[#1B7A56] font-medium'
                          : c.dataStatus === 'ZERO_EXECUTION'
                          ? 'text-[#B91C1C] font-medium'
                          : c.dataStatus === 'NA_CONFIRMED'
                          ? 'text-[#576B80]'
                          : 'text-[#B45309] font-medium';
                      const statusLabel =
                        c.dataStatus === 'HAS_DATA'
                          ? 'Có dữ liệu'
                          : c.dataStatus === 'ZERO_EXECUTION'
                          ? 'Không thực hiện (0đ)'
                          : c.dataStatus === 'NA_CONFIRMED'
                          ? 'Loại trừ N/A (Mục II.5)'
                          : c.dataStatus === 'NA_PENDING_CONFIRMATION'
                          ? 'Mẫu số 0 — Chờ xác nhận TP'
                          : 'Chưa nhập dữ liệu';
                      return (
                        <tr key={c.code} className="hover:bg-[#F8FBFF]">
                          <td className="px-4 py-3 font-mono text-[13px] text-[#1565C0] font-semibold align-top">
                            {c.code}
                          </td>
                          <td className="px-4 py-3 align-top max-w-md">
                            <div className="text-[#12263A] font-medium">{c.name}</div>
                            <div className="text-xs text-[#576B80] mt-0.5 leading-relaxed">{c.formula}</div>
                            {c.note && (
                              <div className="text-xs text-[#475B70] mt-1 flex items-start gap-1 leading-relaxed">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#B45309]" />
                                <span>{c.note}</span>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-[13px] align-top whitespace-nowrap">
                            {c.numerator !== null && c.denominator !== null
                              ? `${c.numerator.toLocaleString('vi-VN')} / ${c.denominator.toLocaleString('vi-VN')}`
                              : 'Chưa nhập'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-[13px] align-top whitespace-nowrap">
                            {c.ratioPercent !== null ? `${c.ratioPercent}%` : '—'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold align-top whitespace-nowrap">
                            {isNA ? (
                              <span className="text-[#576B80] line-through">0 / {c.maxPoints}</span>
                            ) : (
                              <span className="text-[#123B64]">{c.actualScore.toFixed(2)} / {c.maxPoints}</span>
                            )}
                          </td>
                          <td className="px-4 py-3 align-top text-[13px] whitespace-nowrap">
                            <div className={statusClass}>{statusLabel}</div>
                            {c.isPendingSpec && (
                              <div className="text-xs text-[#576B80] mt-0.5">Trọng số chờ xác nhận</div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right align-top">
                            <div className="inline-flex items-center gap-3">
                              <button
                                onClick={() => setExplainCriterion(c)}
                                className="inline-flex items-center gap-1 text-[13px] font-medium text-[#123B64] hover:text-[#1565C0] hover:underline whitespace-nowrap cursor-pointer"
                              >
                                <SearchCheck className="w-3.5 h-3.5" /> Giải thích
                              </button>
                              {!readOnly && canConfirmNA(user) && (
                                <button
                                  onClick={() => {
                                    if (isNA) {
                                      onToggleNA(c.code, false, '');
                                      onNotify('info', `Đã bỏ loại trừ N/A cho tiêu chí ${c.code}.`);
                                    } else {
                                      setNaReason('');
                                      setNaModal({ code: c.code, name: c.name });
                                    }
                                  }}
                                  className="text-[13px] text-[#1565C0] hover:underline whitespace-nowrap cursor-pointer"
                                >
                                  {isNA ? 'Khôi phục' : 'Xác nhận N/A'}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'ranking' && (
        <div className="bg-white border border-[#DCE5F0] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DCE5F0] text-[13px] text-[#475B70]">
            Thống kê sắp xếp theo điểm quy đổi thang 100 tính trên dữ liệu <strong>đã xác nhận / đã khóa (APPROVED / LOCKED)</strong>.
            Hệ thống không tự động gán danh hiệu xếp loại khi Hội đồng Đội thành phố chưa cung cấp ngưỡng chính thức.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F5F8FC] text-[#475B70] text-[13px] font-semibold">
                <tr>
                  <th className="px-4 py-3 text-left">Thứ tự</th>
                  <th className="px-4 py-3 text-left">Xã / Phường</th>
                  <th className="px-4 py-3 text-right">Điểm đạt / Áp dụng</th>
                  <th className="px-4 py-3 text-right">Quy đổi thang 100</th>
                  <th className="px-4 py-3 text-left">Xếp loại thi đua</th>
                  <th className="px-4 py-3 text-left">Ghi chú dữ liệu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAF0F7]">
                {rankingRows.map((r, i) => (
                  <tr key={r.donViId} className="hover:bg-[#F8FBFF]">
                    <td className="px-4 py-3 font-mono tabular-nums font-semibold text-[#123B64]">{i + 1}</td>
                    <td className="px-4 py-3 font-medium text-[#12263A]">{r.tenDonVi}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {r.achieved.toFixed(2)} / {r.applicableMax}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-[#123B64]">
                      {r.finalScore100.toFixed(1)}
                    </td>
                    <td className="px-4 py-3 text-[13px] text-[#576B80]">Chờ ngưỡng chính thức từ TP</td>
                    <td className="px-4 py-3 text-[13px] text-[#B45309]">
                      {r.noDataCount > 0 ? `Thiếu dữ liệu: ${r.noDataCount}` : 'Đủ dữ liệu'}
                      {r.zeroExecutionCount > 0 ? ` · Không TH: ${r.zeroExecutionCount}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'history' && (
        <div className="bg-white border border-[#DCE5F0] rounded-lg overflow-hidden">
          {yearHistory.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#475B70]">
              Chưa có phiên tính điểm nào được lưu cho năm học {db.schoolYear}.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#F5F8FC] text-[#475B70] text-[13px] font-semibold">
                  <tr>
                    <th className="px-4 py-3 text-left">Mã phiên</th>
                    <th className="px-4 py-3 text-left">Chế độ / Phạm vi</th>
                    <th className="px-4 py-3 text-right">Điểm đạt / Áp dụng</th>
                    <th className="px-4 py-3 text-right">Thang 100</th>
                    <th className="px-4 py-3 text-left">Người thực hiện / Thời điểm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAF0F7]">
                  {yearHistory.map((h) => (
                    <tr key={h.chamDiemId}>
                      <td className="px-4 py-3 font-mono text-[13px] text-[#123B64]">{h.chamDiemId}</td>
                      <td className="px-4 py-3 text-[13px]">
                        <span className={h.mode === 'OFFICIAL_LOCKED' ? 'font-semibold text-[#1B7A56]' : 'text-[#1565C0]'}>
                          {h.mode === 'OFFICIAL_LOCKED' ? 'Khóa chính thức' : 'Tính thử'}
                        </span>
                        {' · '}{h.phamVi}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {h.totalAchievedPoints.toFixed(2)} / {h.totalApplicableMaxPoints}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-[#123B64]">
                        {h.finalScore100.toFixed(1)}
                      </td>
                      <td className="px-4 py-3 text-[13px] text-[#475B70]">
                        {h.calculatedBy} · {new Date(h.calculatedAt).toLocaleString('vi-VN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Score Explanation Modal */}
      <Modal
        open={!!explainCriterion}
        title={`Giải thích phép tính — Tiêu chí ${explainCriterion?.code}`}
        subtitle={explainCriterion?.name}
        onClose={() => setExplainCriterion(null)}
        maxWidth="max-w-2xl"
      >
        {explainCriterion && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[13px]">
              <div className="bg-[#F5F8FC] border border-[#DCE5F0] rounded-lg p-3">
                <div className="text-[#475B70]">Tử số / Mẫu số</div>
                <div className="font-mono font-semibold text-[#123B64] mt-1">
                  {explainCriterion.numerator !== null && explainCriterion.denominator !== null
                    ? `${explainCriterion.numerator.toLocaleString('vi-VN')} / ${explainCriterion.denominator.toLocaleString('vi-VN')}`
                    : 'Chưa nhập'}
                </div>
              </div>
              <div className="bg-[#F5F8FC] border border-[#DCE5F0] rounded-lg p-3">
                <div className="text-[#475B70]">Tỷ lệ đạt</div>
                <div className="font-mono font-semibold text-[#123B64] mt-1">
                  {explainCriterion.ratioPercent !== null ? `${explainCriterion.ratioPercent}%` : '—'}
                </div>
              </div>
              <div className="bg-[#F5F8FC] border border-[#DCE5F0] rounded-lg p-3">
                <div className="text-[#475B70]">Ngưỡng tối đa</div>
                <div className="font-mono font-semibold text-[#123B64] mt-1">
                  {explainCriterion.thresholdForMaxPoints}%
                </div>
              </div>
              <div className="bg-[#EAF3FC] border border-[#C6DCF4] rounded-lg p-3">
                <div className="text-[#475B70]">Điểm đạt / Tối đa</div>
                <div className="font-mono font-bold text-[#123B64] mt-1">
                  {explainCriterion.actualScore.toFixed(2)} / {explainCriterion.maxPoints}
                </div>
              </div>
            </div>

            {explainCriterion.explanation ? (
              <>
                <div className="bg-white border border-[#DCE5F0] rounded-lg p-3.5 space-y-1.5 text-[13px]">
                  <div className="flex flex-wrap gap-x-6 gap-y-1 text-[#475B70]">
                    <span><strong>Bảng nguồn:</strong> <span className="font-mono text-[#123B64]">{explainCriterion.explanation.sourceTables.join(', ')}</span></span>
                    <span><strong>Bản ghi hợp lệ:</strong> <span className="font-mono text-[#123B64]">{explainCriterion.explanation.validRecordsCount}</span></span>
                  </div>
                  {explainCriterion.explanation.dedupNote && (
                    <div className="text-[#1D4E7F]"><strong>Chống trùng:</strong> {explainCriterion.explanation.dedupNote}</div>
                  )}
                  {explainCriterion.explanation.unitReportedNoTarget && (
                    <div className="text-[#B45309]"><strong>Đơn vị khai báo:</strong> Có đánh dấu không có đối tượng (chưa thay thế xác nhận N/A của TP).</div>
                  )}
                </div>

                <div className={`border rounded-lg p-3.5 text-[13px] leading-relaxed ${
                  explainCriterion.dataStatus === 'NA_CONFIRMED'
                    ? 'bg-[#F1F5F9] border-[#CBD5E1] text-[#334155]'
                    : explainCriterion.dataStatus === 'HAS_DATA'
                    ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                    : 'bg-[#FFF8E7] border-[#F0D49B] text-[#7A5200]'
                }`}>
                  <div className="font-semibold mb-1">Xử lý theo Mục II.5 ({explainCriterion.explanation.ii5RuleStatus})</div>
                  <div>{explainCriterion.explanation.ii5RuleMessage}</div>
                </div>

                <div>
                  <div className="font-semibold text-[#123B64] mb-2">Diễn giải từng bước tính toán</div>
                  <ol className="space-y-2 text-[13px]">
                    {explainCriterion.explanation.steps.map((step, idx) => (
                      <li key={idx} className="flex items-start gap-2.5 bg-[#F8FBFF] border border-[#EAF0F7] rounded-lg px-3 py-2 text-[#12263A]">
                        <span className="font-mono font-bold text-[#1565C0] shrink-0">{idx + 1}.</span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              </>
            ) : (
              <div className="text-[#475B70]">Không có dữ liệu giải thích cho phiên bản điểm cũ.</div>
            )}

            <div className="flex justify-end pt-2">
              <button
                onClick={() => setExplainCriterion(null)}
                className="px-4 py-2 text-[13px] font-medium text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-lg cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Confirm N/A Modal */}
      <Modal
        open={!!naModal}
        title={`Xác nhận không có đối tượng áp dụng (N/A) — ${naModal?.code}`}
        subtitle="Phần điểm tối đa của tiêu chí này sẽ được loại khỏi mẫu số quy đổi và KHÔNG tự chuyển sang tiêu chí khác."
        onClose={() => setNaModal(null)}
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div className="text-[13px] text-[#475B70] flex items-start gap-2 bg-[#EAF3FC] p-3 rounded-lg">
            <ShieldCheck className="w-4 h-4 text-[#123B64] shrink-0 mt-0.5" />
            <span>Chỉ Hội đồng Đội TP Cần Thơ (CITY_ADMIN / SUPER_ADMIN) có thẩm quyền xác nhận N/A.</span>
          </div>
          <textarea
            value={naReason}
            onChange={(e) => setNaReason(e.target.value)}
            rows={3}
            placeholder="Nhập lý do xác nhận không có đối tượng áp dụng..."
            className="w-full p-3 text-sm border border-[#DCE5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => setNaModal(null)} className="px-4 py-2 text-[13px] text-[#475B70] border border-[#DCE5F0] rounded-lg cursor-pointer">
              Hủy
            </button>
            <button
              onClick={() => {
                if (!naModal || naReason.trim().length < 5) {
                  onNotify('error', 'Vui lòng nhập lý do xác nhận N/A (tối thiểu 5 ký tự).');
                  return;
                }
                onToggleNA(naModal.code, true, naReason.trim());
                setNaModal(null);
                onNotify('success', `Đã xác nhận N/A cho tiêu chí ${naModal.code}.`);
              }}
              className="px-4 py-2 text-[13px] font-medium text-white bg-[#123B64] rounded-lg cursor-pointer"
            >
              Xác nhận loại trừ N/A
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
