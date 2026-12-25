import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  FileSpreadsheet,
  FileText,
  FileType2,
  Printer,
  Save,
  Sparkles,
} from 'lucide-react';
import { REPORT_TYPES } from '../../data/criteriaConfig';
import { DatabaseState, ReportTypeCode, UserAccount } from '../../types/schema';
import {
  buildStructuredReport,
  formatReportSectionsToText,
  StructuredReportData,
} from '../../services/reportService';
import { matchesRecordSchoolYear } from '../../services/scoringEngine';
import {
  exportStructuredReportToDocx,
  exportStructuredReportToXlsx,
} from '../../services/exportService';
import { WorkflowStatusText } from '../SharedUI';

interface ReportsViewProps {
  db: DatabaseState;
  user: UserAccount;
  readOnly?: boolean;
  onSaveReport: (
    reportType: ReportTypeCode,
    title: string,
    phanAJson: string,
    phanB: string,
    coThieu: boolean,
    source: 'USER' | 'AI_ASSISTED',
    options?: {
      phamVi?: 'LIEN_DOI' | 'XA_PHUONG' | 'THANH_PHO';
      donViId?: string;
      lienDoiId?: string;
      ghiChuThieuDuLieu?: string;
    }
  ) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
  initialType?: ReportTypeCode;
}

const SCOPE_LABELS: Record<'THANH_PHO' | 'XA_PHUONG' | 'LIEN_DOI', string> = {
  THANH_PHO: 'Toàn thành phố',
  XA_PHUONG: 'Xã / phường',
  LIEN_DOI: 'Liên đội',
};

function getBarColor(pct: number, hasMissingData: boolean): string {
  if (hasMissingData && pct === 0) return '#94A3B8';
  if (pct >= 80) return '#24966B';
  if (pct >= 60) return '#1976D2';
  if (pct > 0) return '#D5A443';
  return '#C93B3B';
}

function IndicatorCompletionChart({ report }: { report: StructuredReportData }) {
  const indicators = report.score.indicators;
  const barHeight = 22;
  const rowGap = 14;
  const labelW = 240;
  const trackX = labelW + 12;
  const trackW = 360;
  const valueX = trackX + trackW + 12;
  const svgW = valueX + 115;
  const topPad = 14;
  const svgH = topPad + indicators.length * (barHeight + rowGap) + 8;

  return (
    <div className="overflow-x-auto border border-[#DCE5F0] rounded-lg bg-[#FBFDFF] p-3 print-avoid-break">
      <div className="text-xs font-semibold text-[#123B64] mb-2">
        Biểu đồ tỷ lệ hoàn thành 08 chỉ số (% trên điểm tối đa áp dụng)
      </div>
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="w-full min-w-[540px] max-w-[780px] h-auto block"
        role="img"
        aria-label="Biểu đồ tỷ lệ hoàn thành 08 chỉ số"
      >
        {[0, 25, 50, 75, 100].map((tick) => {
          const x = trackX + (tick / 100) * trackW;
          return (
            <g key={tick}>
              <line
                x1={x}
                y1={topPad - 4}
                x2={x}
                y2={svgH - 18}
                stroke="#E2EAF3"
                strokeWidth="1"
                strokeDasharray={tick === 0 || tick === 100 ? undefined : '3,3'}
              />
              <text
                x={x}
                y={svgH - 4}
                textAnchor="middle"
                fontSize="10"
                fill="#647B92"
              >
                {tick}%
              </text>
            </g>
          );
        })}
        {indicators.map((ind, idx) => {
          const y = topPad + idx * (barHeight + rowGap);
          const pct =
            ind.applicableMaxPoints > 0
              ? Math.min(100, Math.round((ind.achievedPoints / ind.applicableMaxPoints) * 1000) / 10)
              : 0;
          const fillW = Math.max(0, (pct / 100) * trackW);
          const shortName =
            ind.indicatorName.length > 32
              ? `${ind.indicatorName.slice(0, 31)}…`
              : ind.indicatorName;
          return (
            <g key={ind.indicatorCode}>
              <text
                x={labelW}
                y={y + barHeight / 2 + 4}
                textAnchor="end"
                fontSize="11"
                fill="#12263A"
                fontWeight="500"
              >
                CS {ind.indicatorCode}: {shortName}
              </text>
              <rect
                x={trackX}
                y={y}
                width={trackW}
                height={barHeight}
                rx="4"
                fill="#E8EFF7"
              />
              {fillW > 0 && (
                <rect
                  x={trackX}
                  y={y}
                  width={fillW}
                  height={barHeight}
                  rx="4"
                  fill={getBarColor(pct, ind.hasMissingData)}
                />
              )}
              <text
                x={valueX}
                y={y + barHeight / 2 + 4}
                fontSize="11"
                fill="#123B64"
                fontWeight="600"
                fontFamily="IBM Plex Mono, monospace"
              >
                {pct.toFixed(1)}% ({ind.achievedPoints.toFixed(1)}/{ind.applicableMaxPoints})
              </text>
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#52667A] mt-2">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#24966B] inline-block" /> ≥ 80%
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#1976D2] inline-block" /> 60% – &lt;80%
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#D5A443] inline-block" /> &gt;0% – &lt;60%
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#94A3B8] inline-block" /> Chưa có dữ liệu
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#C93B3B] inline-block" /> Thực hiện = 0
        </span>
      </div>
    </div>
  );
}

function ChildComparisonChart({ report }: { report: StructuredReportData }) {
  if (report.childComparison.length === 0) return null;
  const rows = report.childComparison;
  const barHeight = 20;
  const rowGap = 12;
  const labelW = 240;
  const trackX = labelW + 12;
  const trackW = 360;
  const valueX = trackX + trackW + 12;
  const svgW = valueX + 100;
  const topPad = 10;
  const svgH = topPad + rows.length * (barHeight + rowGap) + 12;

  return (
    <div className="overflow-x-auto border border-[#DCE5F0] rounded-lg bg-[#FBFDFF] p-3 print-avoid-break">
      <div className="text-xs font-semibold text-[#123B64] mb-2">
        {report.phamVi === 'THANH_PHO'
          ? 'Biểu đồ điểm quy đổi thang 100 theo đơn vị xã, phường'
          : 'Biểu đồ điểm quy đổi thang 100 theo Liên đội trực thuộc'}
      </div>
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="w-full min-w-[540px] max-w-[780px] h-auto block"
        role="img"
        aria-label="Biểu đồ so sánh điểm đơn vị trực thuộc"
      >
        {rows.map((r, idx) => {
          const y = topPad + idx * (barHeight + rowGap);
          const pct = Math.max(0, Math.min(100, r.finalScore100));
          const fillW = (pct / 100) * trackW;
          const shortName =
            r.unitName.length > 32 ? `${r.unitName.slice(0, 31)}…` : r.unitName;
          return (
            <g key={r.unitId}>
              <text
                x={labelW}
                y={y + barHeight / 2 + 4}
                textAnchor="end"
                fontSize="11"
                fill="#12263A"
                fontWeight="500"
              >
                {shortName}
              </text>
              <rect
                x={trackX}
                y={y}
                width={trackW}
                height={barHeight}
                rx="4"
                fill="#E8EFF7"
              />
              {fillW > 0 && (
                <rect
                  x={trackX}
                  y={y}
                  width={fillW}
                  height={barHeight}
                  rx="4"
                  fill={getBarColor(pct, r.noDataCount > 0 && pct === 0)}
                />
              )}
              <text
                x={valueX}
                y={y + barHeight / 2 + 4}
                fontSize="11"
                fill="#123B64"
                fontWeight="600"
                fontFamily="IBM Plex Mono, monospace"
              >
                {r.finalScore100.toFixed(1)} đ
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function ReportsView({
  db,
  user,
  readOnly = false,
  onSaveReport,
  onNotify,
  initialType,
}: ReportsViewProps) {
  const activeWards = useMemo(
    () => db.DON_VI.filter((d) => d.recordStatus === 'ACTIVE' && d.loaiDonVi !== 'THANH_PHO'),
    [db.DON_VI]
  );
  const activeLienDois = useMemo(
    () => db.LIEN_DOI.filter((l) => l.recordStatus === 'ACTIVE'),
    [db.LIEN_DOI]
  );

  const isCityWide = user.roles.some((r) => ['SUPER_ADMIN', 'CITY_ADMIN', 'AUDITOR'].includes(r));
  const isDistrictOnly = !isCityWide && user.roles.includes('DISTRICT_ADMIN');

  const allowedScopes = useMemo<Array<'THANH_PHO' | 'XA_PHUONG' | 'LIEN_DOI'>>(() => {
    if (isCityWide) return ['THANH_PHO', 'XA_PHUONG', 'LIEN_DOI'];
    if (isDistrictOnly) return ['XA_PHUONG', 'LIEN_DOI'];
    return ['LIEN_DOI'];
  }, [isCityWide, isDistrictOnly]);

  const availableWards = useMemo(() => {
    if (isCityWide) return activeWards;
    if (user.donViIds.length > 0) {
      return activeWards.filter((w) => user.donViIds.includes(w.donViId));
    }
    return activeWards;
  }, [activeWards, isCityWide, user.donViIds]);

  const availableLienDois = useMemo(() => {
    if (isCityWide) return activeLienDois;
    if (isDistrictOnly && user.donViIds.length > 0) {
      return activeLienDois.filter((l) => user.donViIds.includes(l.donViId));
    }
    if (user.lienDoiIds.length > 0) {
      return activeLienDois.filter((l) => user.lienDoiIds.includes(l.lienDoiId));
    }
    return activeLienDois;
  }, [activeLienDois, isCityWide, isDistrictOnly, user.donViIds, user.lienDoiIds]);

  const [reportType, setReportType] = useState<ReportTypeCode>(initialType || 'SO_KET_HK1');
  const [phamVi, setPhamVi] = useState<'THANH_PHO' | 'XA_PHUONG' | 'LIEN_DOI'>(allowedScopes[0]);
  const [donViId, setDonViId] = useState<string>(availableWards[0]?.donViId || '');
  const [lienDoiId, setLienDoiId] = useState<string>(availableLienDois[0]?.lienDoiId || '');
  const [customNarrative, setCustomNarrative] = useState<string>('');
  const [source, setSource] = useState<'USER' | 'AI_ASSISTED'>('USER');
  const [exportingDocx, setExportingDocx] = useState(false);

  // Sync defaults if the user role switcher changes
  useEffect(() => {
    if (!allowedScopes.includes(phamVi)) {
      setPhamVi(allowedScopes[0]);
    }
  }, [allowedScopes, phamVi]);

  useEffect(() => {
    if (availableWards.length > 0 && !availableWards.some((w) => w.donViId === donViId)) {
      setDonViId(availableWards[0].donViId);
    }
  }, [availableWards, donViId]);

  useEffect(() => {
    if (availableLienDois.length > 0 && !availableLienDois.some((l) => l.lienDoiId === lienDoiId)) {
      setLienDoiId(availableLienDois[0].lienDoiId);
    }
  }, [availableLienDois, lienDoiId]);

  const report = useMemo(
    () =>
      buildStructuredReport(db, {
        reportType,
        phamVi,
        donViId: phamVi === 'XA_PHUONG' ? donViId : undefined,
        lienDoiId: phamVi === 'LIEN_DOI' ? lienDoiId : undefined,
        generatedBy: user.email,
      }),
    [db, reportType, phamVi, donViId, lienDoiId, user.email]
  );

  const generatedDate = new Date(report.generatedAt);
  const dateLine = `Cần Thơ, ngày ${generatedDate.getDate()} tháng ${generatedDate.getMonth() + 1} năm ${generatedDate.getFullYear()}`;

  function handleFillNarrativeFromFacts() {
    setCustomNarrative(formatReportSectionsToText(report.sections));
    setSource('AI_ASSISTED');
    onNotify(
      'info',
      'Đã điền dự thảo văn phong hành chính từ số liệu thực tế (không suy diễn thành tích hay ngưỡng xếp loại).'
    );
  }

  function handleExportXlsx() {
    try {
      exportStructuredReportToXlsx(report, customNarrative);
      onNotify('success', 'Đã xuất báo cáo Excel nhiều trang tính (.xlsx).');
    } catch (e) {
      onNotify('error', `Không thể xuất Excel (.xlsx): ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function handleExportDocx(forGoogleDocs = false) {
    setExportingDocx(true);
    try {
      const filename = await exportStructuredReportToDocx(report, customNarrative);
      if (forGoogleDocs) {
        const plainText = [
          report.organizationHeader,
          report.title,
          `Năm học ${report.schoolYear} · ${report.modeLabel}`,
          `Kính gửi: ${report.recipientLine}`,
          '',
          formatReportSectionsToText(report.sections),
          customNarrative.trim() ? `\nVIII. THUYẾT MINH BỔ SUNG\n${customNarrative.trim()}` : '',
        ]
          .filter(Boolean)
          .join('\n');
        try {
          await navigator.clipboard.writeText(plainText);
          onNotify(
            'success',
            `Đã tải tệp ${filename} (tương thích mở trực tiếp bằng Google Docs) và sao chép văn bản. Khi triển khai trên Apps Script Web App, hệ thống tạo thẳng Google Docs trên Drive.`
          );
        } catch {
          onNotify(
            'success',
            `Đã tải tệp ${filename} sẵn sàng tải lên Google Docs. Khi triển khai trên Apps Script Web App, hệ thống tạo thẳng Google Docs trên Drive.`
          );
        }
      } else {
        onNotify('success', `Đã xuất báo cáo Word chuẩn (.docx): ${filename}`);
      }
    } catch (e) {
      onNotify('error', `Không thể xuất Word (.docx): ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setExportingDocx(false);
    }
  }

  function handleCopyText() {
    const plainText = formatReportSectionsToText(report.sections);
    navigator.clipboard
      ?.writeText(plainText)
      .then(() => onNotify('success', 'Đã sao chép toàn bộ nội dung văn bản hành chính (Mục III–VII).'))
      .catch(() => onNotify('error', 'Trình duyệt không cho phép sao chép tự động.'));
  }

  function handleSaveCurrentReport() {
    const missingNote =
      report.missingLienDoiNames.length > 0
        ? `Còn ${report.missingLienDoiNames.length} Liên đội chưa có hồ sơ tổ chức Đội: ${report.missingLienDoiNames.join(', ')}`
        : report.score.noDataCriteriaCount > 0
        ? `Còn ${report.score.noDataCriteriaCount} tiêu chí chưa có dữ liệu báo cáo.`
        : '';

    onSaveReport(
      reportType,
      report.title,
      JSON.stringify({
        phamVi: report.phamVi,
        scopeLabel: report.scopeLabel,
        mode: report.mode,
        finalScore100: report.score.finalScore100,
        totalAchievedPoints: report.score.totalAchievedPoints,
        totalApplicableMaxPoints: report.score.totalApplicableMaxPoints,
        metrics: report.metrics,
        childComparisonCount: report.childComparison.length,
        sections: report.sections,
      }),
      customNarrative || formatReportSectionsToText(report.sections),
      report.coThieuDuLieu,
      source,
      {
        phamVi: report.phamVi,
        donViId: report.donViId,
        lienDoiId: report.lienDoiId,
        ghiChuThieuDuLieu: missingNote || undefined,
      }
    );
    onNotify('success', `Đã lưu báo cáo "${report.title}" vào bảng BAO_CAO.`);
  }

  const wardNameById = useMemo(
    () => new Map(activeWards.map((w) => [w.donViId, w.tenDonVi])),
    [activeWards]
  );
  const ldNameById = useMemo(
    () => new Map(activeLienDois.map((l) => [l.lienDoiId, l.tenLienDoi])),
    [activeLienDois]
  );

  const yearReports = useMemo(
    () => db.BAO_CAO.filter((bc) => matchesRecordSchoolYear(bc.schoolYear, db.schoolYear)),
    [db.BAO_CAO, db.schoolYear]
  );

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-[#123B64]">Báo cáo sơ kết, tổng kết &amp; xuất dữ liệu</h2>
          <p className="text-xs text-[#52667A] mt-1">
            Tổng hợp trực tiếp từ dữ liệu thực tế theo 3 cấp (Liên đội, xã/phường, thành phố). Không bịa đặt số liệu hay ngưỡng xếp loại thi đua.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleExportXlsx}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#123B64] bg-white border border-[#DCE5F0] hover:bg-[#EAF3FC] rounded-lg cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#24966B]" /> Excel (.xlsx)
          </button>
          <button
            onClick={() => handleExportDocx(false)}
            disabled={exportingDocx}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#123B64] bg-white border border-[#DCE5F0] hover:bg-[#EAF3FC] rounded-lg cursor-pointer disabled:opacity-60"
          >
            <FileText className="w-4 h-4 text-[#1976D2]" /> {exportingDocx ? 'Đang tạo…' : 'Word (.docx)'}
          </button>
          <button
            onClick={() => handleExportDocx(true)}
            disabled={exportingDocx}
            title="Tải tệp .docx mở trực tiếp bằng Google Docs & sao chép nội dung; bản triển khai Apps Script tạo trực tiếp Google Docs trên Drive"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#123B64] bg-white border border-[#DCE5F0] hover:bg-[#EAF3FC] rounded-lg cursor-pointer disabled:opacity-60"
          >
            <FileType2 className="w-4 h-4 text-[#1565C0]" /> Google Docs
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#123B64] bg-white border border-[#DCE5F0] hover:bg-[#EAF3FC] rounded-lg cursor-pointer"
          >
            <Printer className="w-4 h-4" /> In / PDF
          </button>
          {!readOnly && (
            <button
              onClick={handleSaveCurrentReport}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-lg cursor-pointer"
            >
              <Save className="w-4 h-4" /> Lưu báo cáo
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-[#DCE5F0] rounded-lg p-4 grid grid-cols-1 md:grid-cols-3 gap-3 no-print">
        <div>
          <label className="block text-[11px] font-semibold text-[#52667A] mb-1">Loại báo cáo</label>
          <select
            value={reportType}
            onChange={(e) => setReportType(e.target.value as ReportTypeCode)}
            className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg text-[#123B64] font-medium focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
          >
            {REPORT_TYPES.map((rt) => (
              <option key={rt.code} value={rt.code}>
                {rt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[#52667A] mb-1">Cấp phạm vi tổng hợp</label>
          <select
            value={phamVi}
            onChange={(e) => setPhamVi(e.target.value as 'THANH_PHO' | 'XA_PHUONG' | 'LIEN_DOI')}
            className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg text-[#123B64] focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
          >
            {allowedScopes.map((sc) => (
              <option key={sc} value={sc}>
                {SCOPE_LABELS[sc]}
              </option>
            ))}
          </select>
        </div>

        <div>
          {phamVi === 'XA_PHUONG' && (
            <>
              <label className="block text-[11px] font-semibold text-[#52667A] mb-1">Chọn xã / phường</label>
              <select
                value={donViId}
                onChange={(e) => setDonViId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg text-[#123B64] focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
              >
                {availableWards.map((w) => (
                  <option key={w.donViId} value={w.donViId}>
                    {w.tenDonVi}
                  </option>
                ))}
              </select>
            </>
          )}
          {phamVi === 'LIEN_DOI' && (
            <>
              <label className="block text-[11px] font-semibold text-[#52667A] mb-1">Chọn Liên đội</label>
              <select
                value={lienDoiId}
                onChange={(e) => setLienDoiId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg text-[#123B64] focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
              >
                {availableLienDois.map((l) => (
                  <option key={l.lienDoiId} value={l.lienDoiId}>
                    {l.tenLienDoi}
                  </option>
                ))}
              </select>
            </>
          )}
          {phamVi === 'THANH_PHO' && (
            <>
              <label className="block text-[11px] font-semibold text-[#52667A] mb-1">Đơn vị tổng hợp</label>
              <div className="px-3 py-2 text-sm bg-[#F5F8FC] border border-[#E6EDF5] rounded-lg text-[#52667A]">
                Toàn bộ {activeWards.length} xã/phường · {activeLienDois.length} Liên đội
              </div>
            </>
          )}
        </div>
      </div>

      {/* Note on Google Docs native export */}
      <div className="text-[11px] text-[#52667A] bg-[#EAF3FC] border border-[#C8DDF3] rounded-lg px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 no-print">
        <span>
          <strong>Xuất tệp theo nền tảng:</strong> Bản xem trước này xuất trực tiếp <strong>Excel (.xlsx)</strong> nhiều sheet, <strong>Word (.docx)</strong> chuẩn hành chính và <strong>PDF</strong> qua hộp thoại in A4. Nút <strong>Google Docs</strong> tải tệp <code>.docx</code> tương thích mở thẳng trên Google Docs kèm sao chép nội dung; khi chạy trên <strong>Google Apps Script Web App</strong>, hệ thống tạo thẳng tệp Google Docs, DOCX, PDF và XLSX trên Google Drive.
        </span>
      </div>

      {/* Printable Official A4 Administrative Document */}
      <article className="bg-white border border-[#DCE5F0] rounded-lg p-6 lg:p-10 space-y-6 print-document">
        {/* Vietnamese Administrative Header */}
        <header className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-center border-b border-[#DCE5F0] pb-5 print-avoid-break">
          <div>
            <div className="text-xs font-medium text-[#334E68] uppercase tracking-wide">
              {report.upperOrganizationHeader}
            </div>
            <div className="text-sm font-bold text-[#123B64] uppercase mt-0.5">
              {report.organizationHeader}
            </div>
            <div className="text-xs text-[#647B92] mt-1">***</div>
          </div>
          <div>
            <div className="text-sm font-bold text-[#123B64] uppercase">
              ĐỘI TNTP HỒ CHÍ MINH
            </div>
            <div className="text-xs italic text-[#52667A] mt-1">{dateLine}</div>
          </div>
        </header>

        {/* Title & Metadata */}
        <div className="text-center space-y-1.5 print-avoid-break">
          <h3 className="text-lg lg:text-xl font-bold text-[#123B64] leading-snug">
            {report.title}
          </h3>
          <div className="text-xs text-[#52667A]">
            Năm học {report.schoolYear} · Chế độ: <strong>{report.mode === 'OFFICIAL_LOCKED' ? 'Chính thức (APPROVED/LOCKED)' : 'Sơ kết / Tạm tính'}</strong> · Phiên bản công thức: <span className="font-mono">{report.score.formulaVersion}</span>
          </div>
        </div>

        {/* Recipient & Opening */}
        <div className="space-y-3 text-sm leading-relaxed text-[#12263A] print-avoid-break">
          <p>
            <strong>Kính gửi:</strong> {report.recipientLine}.
          </p>
          <p className="text-justify">{report.sections.opening}</p>
        </div>

        {/* Warning banner when data is incomplete */}
        {report.coThieuDuLieu && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] print-avoid-break">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong>Cảnh báo dữ liệu chưa đầy đủ:</strong>{' '}
              {report.score.noDataCriteriaCount > 0 && `Còn ${report.score.noDataCriteriaCount} tiêu chí chưa nhập hoặc chờ xác nhận N/A. `}
              {report.missingLienDoiNames.length > 0 &&
                `Còn ${report.missingLienDoiNames.length} Liên đội chưa có hồ sơ tổ chức Đội (${report.missingLienDoiNames.join(', ')}). `}
              Hệ thống không tự động miễn điểm vì thiếu dữ liệu.
            </div>
          </div>
        )}

        {/* Section I: Operational Statistics */}
        <section className="space-y-3">
          <h4 className="text-sm font-bold text-[#123B64] uppercase">
            I. Bảng thống kê số liệu tổ chức và hoạt động
          </h4>
          <div className="overflow-x-auto border border-[#DCE5F0] rounded-lg">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-[#123B64] text-white text-xs">
                <tr>
                  <th className="px-3 py-2 text-left w-16">Mã</th>
                  <th className="px-3 py-2 text-left">Chỉ tiêu thống kê</th>
                  <th className="px-3 py-2 text-right whitespace-nowrap">Kết quả / Mẫu số</th>
                  <th className="px-3 py-2 text-right w-20">Tỷ lệ</th>
                  <th className="px-3 py-2 text-left">Đơn vị / Ghi chú</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAF0F7]">
                {report.metrics.map((m) => (
                  <tr key={m.code} className="hover:bg-[#F8FAFD]">
                    <td className="px-3 py-2 font-mono text-xs font-semibold text-[#123B64] whitespace-nowrap">
                      {m.code}
                    </td>
                    <td className="px-3 py-2 text-[#12263A]">{m.label}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                      {m.value !== null ? (
                        m.denominator !== null && m.denominator !== undefined ? (
                          `${m.value.toLocaleString('vi-VN')} / ${m.denominator.toLocaleString('vi-VN')}`
                        ) : (
                          m.value.toLocaleString('vi-VN')
                        )
                      ) : (
                        <span className="text-[#B45309] font-sans text-xs">Chưa cập nhật</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {m.ratioPercent !== null && m.ratioPercent !== undefined ? `${m.ratioPercent}%` : '—'}
                    </td>
                    <td className="px-3 py-2 text-xs text-[#52667A]">
                      <span className="font-medium text-[#334E68]">{m.unit}</span> · {m.statusNote}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Section II: 08 Indicators + Chart */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="text-sm font-bold text-[#123B64] uppercase">
              II. Kết quả thực hiện 08 chỉ số đánh giá (1.1 – 8.3)
            </h4>
            <div className="text-xs font-semibold text-[#1976D2] font-mono tabular-nums">
              Tổng điểm quy đổi thang 100: {report.score.finalScore100.toFixed(1)} điểm
            </div>
          </div>

          {/* Summary strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 print-avoid-break">
            <div className="p-3 bg-[#F5F8FC] rounded-lg border border-[#E6EDF5]">
              <div className="text-[11px] text-[#52667A]">Điểm quy đổi thang 100</div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#1976D2]">
                {report.score.finalScore100.toFixed(1)}
              </div>
            </div>
            <div className="p-3 bg-[#F5F8FC] rounded-lg border border-[#E6EDF5]">
              <div className="text-[11px] text-[#52667A]">Điểm đạt / Tối đa áp dụng</div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#123B64]">
                {report.score.totalAchievedPoints.toFixed(2)} / {report.score.totalApplicableMaxPoints}
              </div>
            </div>
            <div className="p-3 bg-[#F5F8FC] rounded-lg border border-[#E6EDF5]">
              <div className="text-[11px] text-[#52667A]">Loại trừ N/A (Mục II.5)</div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#52667A]">
                {report.score.excludedCriteriaCount} tiêu chí
              </div>
            </div>
            <div className="p-3 bg-[#F5F8FC] rounded-lg border border-[#E6EDF5]">
              <div className="text-[11px] text-[#52667A]">Chưa có dữ liệu / Chờ N/A</div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#B45309]">
                {report.score.noDataCriteriaCount} tiêu chí
              </div>
            </div>
          </div>

          <IndicatorCompletionChart report={report} />

          <div className="overflow-x-auto border border-[#DCE5F0] rounded-lg print-avoid-break">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-[#123B64] text-white text-xs">
                <tr>
                  <th className="px-3 py-2 text-center w-14">CS</th>
                  <th className="px-3 py-2 text-left">Tên chỉ số đánh giá</th>
                  <th className="px-3 py-2 text-right">Điểm đạt</th>
                  <th className="px-3 py-2 text-right">Áp dụng</th>
                  <th className="px-3 py-2 text-right">Tỷ lệ</th>
                  <th className="px-3 py-2 text-left">Tình trạng dữ liệu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAF0F7]">
                {report.score.indicators.map((ind) => {
                  const pct =
                    ind.applicableMaxPoints > 0
                      ? Math.round((ind.achievedPoints / ind.applicableMaxPoints) * 1000) / 10
                      : 0;
                  return (
                    <tr key={ind.indicatorCode}>
                      <td className="px-3 py-2 text-center font-mono font-bold text-[#123B64]">
                        {ind.indicatorCode}
                      </td>
                      <td className="px-3 py-2 text-[#12263A]">{ind.indicatorName}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {ind.achievedPoints.toFixed(2)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {ind.applicableMaxPoints}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-medium">
                        {pct.toFixed(1)}%
                      </td>
                      <td className="px-3 py-2 text-xs">
                        {ind.hasMissingData ? (
                          <span className="text-[#B45309]">Chưa đủ căn cứ đánh giá</span>
                        ) : (
                          <span className="text-[#24966B]">Đủ dữ liệu tổng hợp</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                <tr className="bg-[#F5F8FC] font-bold text-[#123B64]">
                  <td className="px-3 py-2 text-center">Σ</td>
                  <td className="px-3 py-2">Tổng điểm quy đổi thang 100 (làm tròn 1 số lẻ)</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {report.score.finalScore100.toFixed(1)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {report.score.totalApplicableMaxPoints}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {report.score.finalScore100.toFixed(1)}%
                  </td>
                  <td className="px-3 py-2 text-xs font-medium text-[#52667A]">
                    Chưa gán xếp loại thi đua
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="text-xs text-[#52667A] italic space-y-1 print-avoid-break">
            {report.score.ii5Summary && <p><strong>Nguyên tắc Mục II.5:</strong> {report.score.ii5Summary}</p>}
            <p>
              <strong>Lưu ý PC-07 (tiêu chí 2.3):</strong> Chưa có văn bản gốc để xác minh tên, công thức và phân bổ điểm chi tiết của tiêu chí 2.3; hệ thống không tự suy diễn và giữ nguyên tổng 10 điểm của Chỉ số 2.
            </p>
          </div>
        </section>

        {/* Child Unit Comparison Table & Chart */}
        {report.childComparison.length > 0 && (
          <section className="space-y-3">
            <h4 className="text-sm font-bold text-[#123B64]">
              {report.phamVi === 'THANH_PHO'
                ? 'Bảng và biểu đồ tổng hợp theo đơn vị xã, phường'
                : 'Bảng và biểu đồ tổng hợp theo Liên đội trực thuộc'}
            </h4>
            <ChildComparisonChart report={report} />
            <div className="overflow-x-auto border border-[#DCE5F0] rounded-lg print-avoid-break">
              <table className="w-full text-xs sm:text-sm">
                <thead className="bg-[#F5F8FC] text-[#334E68] text-xs font-semibold border-b border-[#DCE5F0]">
                  <tr>
                    <th className="px-3 py-2 text-center w-12">STT</th>
                    <th className="px-3 py-2 text-left">
                      {report.phamVi === 'THANH_PHO' ? 'Xã / Phường' : 'Liên đội'}
                    </th>
                    <th className="px-3 py-2 text-right">Thiếu nhi</th>
                    <th className="px-3 py-2 text-right">Điểm đạt / Áp dụng</th>
                    <th className="px-3 py-2 text-right">Thang 100</th>
                    <th className="px-3 py-2 text-left">Tình trạng dữ liệu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAF0F7]">
                  {report.childComparison.map((r, idx) => (
                    <tr key={r.unitId}>
                      <td className="px-3 py-2 text-center text-[#647B92]">{idx + 1}</td>
                      <td className="px-3 py-2 font-medium text-[#12263A]">
                        {r.unitName}
                        <span className="ml-2 text-[11px] font-mono text-[#647B92]">{r.unitCode}</span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {r.childrenCount.toLocaleString('vi-VN')}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {r.achievedPoints.toFixed(2)} / {r.applicableMaxPoints}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-[#1976D2]">
                        {r.finalScore100.toFixed(1)}
                      </td>
                      <td className="px-3 py-2 text-xs text-[#52667A]">
                        {r.dataNote}
                        {r.zeroExecutionCount > 0 ? ` · Không TH: ${r.zeroExecutionCount}` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Sections III – VII */}
        {[
          { title: 'III. ƯU ĐIỂM', items: report.sections.strengths },
          { title: 'IV. HẠN CHẾ, TỒN TẠI', items: report.sections.limitations },
          { title: 'V. KHÓ KHĂN, VƯỚNG MẮC', items: report.sections.difficulties },
          { title: 'VI. KIẾN NGHỊ, ĐỀ XUẤT', items: report.sections.recommendations },
          { title: 'VII. PHƯƠNG HƯỚNG, NHIỆM VỤ TRỌNG TÂM THỜI GIAN TỚI', items: report.sections.directions },
        ].map((sec) => (
          <section key={sec.title} className="space-y-2 print-avoid-break">
            <h4 className="text-sm font-bold text-[#123B64]">{sec.title}</h4>
            <ul className="space-y-1.5 pl-5 list-disc text-sm leading-relaxed text-[#12263A]">
              {sec.items.map((item, i) => (
                <li key={i} className="text-justify">
                  {item}
                </li>
              ))}
            </ul>
          </section>
        ))}

        {/* Section VIII: Editable Supplemental Narrative */}
        <section className="space-y-2.5 pt-2 border-t border-[#EAF0F7]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-[#123B64]">
              VIII. THUYẾT MINH BỔ SUNG CỦA ĐƠN VỊ
            </h4>
            <div className="flex flex-wrap items-center gap-2 no-print">
              <button
                onClick={handleCopyText}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#52667A] bg-[#F5F8FC] hover:bg-[#E6EDF5] rounded-lg cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> Sao chép Mục III–VII
              </button>
              <button
                onClick={handleFillNarrativeFromFacts}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1976D2] bg-[#EAF3FC] hover:bg-[#D6E8FA] rounded-lg cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Tạo dự thảo từ số liệu thực tế
              </button>
            </div>
          </div>

          <textarea
            value={customNarrative}
            onChange={(e) => {
              setCustomNarrative(e.target.value);
              setSource('USER');
            }}
            rows={7}
            placeholder="Bổ sung nhận xét, tình hình thực tế đặc thù của đơn vị hoặc nhấn 'Tạo dự thảo từ số liệu thực tế'..."
            className="no-print w-full p-3.5 text-sm leading-relaxed border border-[#DCE5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
          />
          {customNarrative.trim() ? (
            <div className="hidden print:block text-sm leading-relaxed text-[#12263A] whitespace-pre-line text-justify">
              {customNarrative.trim()}
            </div>
          ) : (
            <div className="hidden print:block text-xs italic text-[#647B92]">
              (Không có nội dung thuyết minh bổ sung.)
            </div>
          )}
          <div className="text-[11px] text-[#647B92] no-print">
            Nguồn nội dung: {source === 'AI_ASSISTED' ? 'Dự thảo hỗ trợ từ số liệu thật (vui lòng rà soát trước khi ban hành)' : 'Người dùng biên soạn trực tiếp'}.
          </div>
        </section>

        {/* Official Signature Block */}
        <footer className="grid grid-cols-2 gap-6 pt-6 text-sm print-avoid-break">
          <div className="text-xs text-[#334E68] space-y-1">
            <div className="font-bold italic text-[#123B64]">Nơi nhận:</div>
            <div>- Như trên;</div>
            <div>- Lưu: VP, hồ sơ hệ thống.</div>
          </div>
          <div className="text-center space-y-1">
            <div className="font-bold text-[#123B64] uppercase text-xs sm:text-sm">
              {report.signerTitle}
            </div>
            <div className="text-xs italic text-[#52667A]">(Ký tên, đóng dấu)</div>
            <div className="h-16" />
            <div className="text-xs text-[#647B92]">Người lập biểu: {user.fullName}</div>
          </div>
        </footer>
      </article>

      {/* Saved Reports List */}
      <div className="bg-white border border-[#DCE5F0] rounded-lg overflow-hidden no-print">
        <div className="px-5 py-3.5 border-b border-[#DCE5F0] text-sm font-semibold text-[#123B64]">
          Báo cáo đã lưu năm học {db.schoolYear} ({yearReports.length})
        </div>
        {yearReports.length === 0 ? (
          <div className="px-5 py-6 text-xs text-[#647B92] text-center">
            Chưa có báo cáo nào được lưu trong năm học {db.schoolYear}.
          </div>
        ) : (
          <div className="divide-y divide-[#EAF0F7]">
            {yearReports.map((bc) => {
              const scopeName =
                bc.phamVi === 'THANH_PHO'
                  ? 'Toàn thành phố'
                  : bc.phamVi === 'XA_PHUONG'
                  ? wardNameById.get(bc.donViId || '') || bc.donViId || 'Xã/phường'
                  : ldNameById.get(bc.lienDoiId || '') || bc.lienDoiId || 'Liên đội';
              return (
                <div
                  key={bc.baoCaoId}
                  className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[#12263A]">{bc.tieuDe}</div>
                    <div className="text-xs text-[#647B92] mt-0.5 flex flex-wrap items-center gap-x-2">
                      <span className="font-mono">{bc.baoCaoId}</span>
                      <span>· {bc.loaiBaoCao}</span>
                      <span>· {SCOPE_LABELS[bc.phamVi]}: {scopeName}</span>
                      {bc.coThieuDuLieu && (
                        <span className="text-[#B45309] font-medium">
                          · Thiếu dữ liệu{bc.ghiChuThieuDuLieu ? ` (${bc.ghiChuThieuDuLieu})` : ''}
                        </span>
                      )}
                    </div>
                  </div>
                  <WorkflowStatusText status={bc.status} />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
