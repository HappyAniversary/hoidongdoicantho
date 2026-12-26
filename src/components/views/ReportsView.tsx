import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileSpreadsheet,
  FileText,
  FileType2,
  ListTree,
  Printer,
  Save,
  Search,
  Sparkles,
  Table2,
} from 'lucide-react';
import { REPORT_TYPES } from '../../data/criteriaConfig';
import { DatabaseState, ReportTypeCode, UserAccount } from '../../types/schema';
import {
  buildStructuredReport,
  formatReportSectionsToText,
  ReportUnitComparisonRow,
  StructuredReportData,
} from '../../services/reportService';
import { matchesRecordSchoolYear } from '../../services/scoringEngine';
import {
  exportStructuredReportToDocx,
  exportStructuredReportToXlsx,
} from '../../services/exportService';
import { Modal, WorkflowStatusText } from '../SharedUI';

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

function summarizeMissingNote(note?: string, maxLen = 135): string {
  if (!note) return '';
  const clean = note.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen).trimEnd()}…`;
}

function buildCompactMissingSummary(report: StructuredReportData): string {
  const parts: string[] = [];
  if (report.score.noDataCriteriaCount > 0) {
    parts.push(`${report.score.noDataCriteriaCount} tiêu chí chưa đủ dữ liệu/chờ N/A`);
  }
  if (report.missingLienDoiNames.length > 0) {
    const preview = report.missingLienDoiNames.slice(0, 3).join(', ');
    const remain = report.missingLienDoiNames.length - 3;
    parts.push(
      remain > 0
        ? `${report.missingLienDoiNames.length} Liên đội chưa có hồ sơ tổ chức Đội (${preview} và ${remain} đơn vị khác)`
        : `${report.missingLienDoiNames.length} Liên đội chưa có hồ sơ tổ chức Đội (${preview})`
    );
  }
  return parts.join('; ');
}

function IndicatorCompletionChart({ report }: { report: StructuredReportData }) {
  const indicators = report.score.indicators;

  return (
    <div className="border border-[#DCE5F0] rounded-lg bg-[#FBFDFF] p-4 print-avoid-break">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="text-xs font-semibold text-[#123B64]">
          Biểu đồ tỷ lệ hoàn thành 08 chỉ số (% trên điểm tối đa áp dụng)
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#52667A]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#24966B] inline-block" /> ≥ 80%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#1976D2] inline-block" /> 60% – &lt;80%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#D5A443] inline-block" /> &gt;0% – &lt;60%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#94A3B8] inline-block" /> Chưa có DL
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#C93B3B] inline-block" /> Thực hiện = 0
          </span>
        </div>
      </div>

      <div className="space-y-2.5" role="list" aria-label="Biểu đồ tỷ lệ hoàn thành 08 chỉ số">
        {indicators.map((ind) => {
          const pct =
            ind.applicableMaxPoints > 0
              ? Math.min(100, Math.round((ind.achievedPoints / ind.applicableMaxPoints) * 1000) / 10)
              : 0;
          const barColor = getBarColor(pct, ind.hasMissingData);

          return (
            <div
              key={ind.indicatorCode}
              role="listitem"
              className="grid grid-cols-1 sm:grid-cols-[minmax(220px,320px)_minmax(0,1fr)_128px] items-center gap-1.5 sm:gap-3"
            >
              <div className="min-w-0 flex items-baseline gap-1.5 text-xs leading-snug">
                <span className="font-mono font-bold text-[#123B64] shrink-0">
                  CS {ind.indicatorCode}
                </span>
                <span className="text-[#12263A]">
                  {ind.indicatorName}
                </span>
              </div>

              <div className="h-5 w-full rounded bg-[#E8EFF7] overflow-hidden relative">
                {pct > 0 && (
                  <div
                    className="h-full rounded transition-all duration-300"
                    style={{ width: `${Math.max(pct, 1.5)}%`, backgroundColor: barColor }}
                  />
                )}
              </div>

              <div className="text-right font-mono tabular-nums text-xs text-[#123B64] font-semibold whitespace-nowrap">
                {pct.toFixed(1)}%{' '}
                <span className="font-normal text-[#647B92]">
                  ({ind.achievedPoints.toFixed(1)}/{ind.applicableMaxPoints})
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

type ChartSliceMode = 'TOP_10' | 'BOTTOM_10' | 'ALL_SCROLL';
type SubUnitDisplayMode = 'BOTH' | 'TABLE_ONLY' | 'CHART_ONLY';
type SubUnitStatusFilter = 'ALL' | 'COMPLETE' | 'MISSING' | 'HAS_SCORE';
type SubUnitSortKey = 'SCORE_DESC' | 'SCORE_ASC' | 'CHILDREN_DESC' | 'NAME_ASC';

function SubUnitComparisonSection({
  report,
  printFullUnitAppendix,
  onTogglePrintFullAppendix,
}: {
  report: StructuredReportData;
  printFullUnitAppendix: boolean;
  onTogglePrintFullAppendix: (next: boolean) => void;
}) {
  const rows = report.childComparison;
  const isMany = rows.length > 12;
  const unitNoun = report.phamVi === 'THANH_PHO' ? 'xã, phường' : 'Liên đội';
  const unitColumnLabel = report.phamVi === 'THANH_PHO' ? 'Xã / Phường' : 'Liên đội';

  const [displayMode, setDisplayMode] = useState<SubUnitDisplayMode>('BOTH');
  const [chartSlice, setChartSlice] = useState<ChartSliceMode>('TOP_10');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<SubUnitStatusFilter>('ALL');
  const [sortKey, setSortKey] = useState<SubUnitSortKey>('SCORE_DESC');
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Reset pagination when report scope or filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [report.phamVi, report.donViId, report.reportType, searchQuery, statusFilter, sortKey, pageSize]);

  // Compute executive distribution statistics across all child units
  const stats = useMemo(() => {
    if (rows.length === 0) {
      return {
        maxScore: 0,
        minScore: 0,
        avgScore: 0,
        completeCount: 0,
        missingCount: 0,
        tierHigh: 0,
        tierMid: 0,
        tierLow: 0,
        tierZero: 0,
        dominantClusterScore: null as number | null,
        dominantClusterCount: 0,
      };
    }

    let sum = 0;
    let maxScore = -Infinity;
    let minScore = Infinity;
    let completeCount = 0;
    let tierHigh = 0;
    let tierMid = 0;
    let tierLow = 0;
    let tierZero = 0;
    const scoreFreq = new Map<string, { score: number; count: number }>();

    for (const r of rows) {
      const s = r.finalScore100;
      sum += s;
      if (s > maxScore) maxScore = s;
      if (s < minScore) minScore = s;
      if (r.noDataCount === 0) completeCount += 1;

      if (s >= 80) tierHigh += 1;
      else if (s >= 60) tierMid += 1;
      else if (s > 0) tierLow += 1;
      else tierZero += 1;

      const key = s.toFixed(1);
      const prev = scoreFreq.get(key);
      if (prev) prev.count += 1;
      else scoreFreq.set(key, { score: s, count: 1 });
    }

    let dominantClusterScore: number | null = null;
    let dominantClusterCount = 0;
    for (const entry of scoreFreq.values()) {
      if (entry.count > dominantClusterCount) {
        dominantClusterCount = entry.count;
        dominantClusterScore = entry.score;
      }
    }

    return {
      maxScore,
      minScore,
      avgScore: Math.round((sum / rows.length) * 10) / 10,
      completeCount,
      missingCount: rows.length - completeCount,
      tierHigh,
      tierMid,
      tierLow,
      tierZero,
      dominantClusterScore: dominantClusterCount >= 8 ? dominantClusterScore : null,
      dominantClusterCount: dominantClusterCount >= 8 ? dominantClusterCount : 0,
    };
  }, [rows]);

  // Rank map based on original score-descending order
  const rankById = useMemo(() => {
    const map = new Map<string, number>();
    rows.forEach((r, idx) => map.set(r.unitId, idx + 1));
    return map;
  }, [rows]);

  // Chart slice rows (avoids rendering 103 identical bars down the page)
  const chartRows = useMemo(() => {
    if (!isMany || chartSlice === 'ALL_SCROLL') return rows;
    if (chartSlice === 'BOTTOM_10') {
      return [...rows].reverse().slice(0, 10);
    }
    return rows.slice(0, 10);
  }, [rows, isMany, chartSlice]);

  // Filtered + sorted table rows
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (statusFilter === 'COMPLETE' && r.noDataCount > 0) return false;
      if (statusFilter === 'MISSING' && r.noDataCount === 0) return false;
      if (statusFilter === 'HAS_SCORE' && r.finalScore100 <= 0) return false;
      if (q) {
        return (
          r.unitName.toLowerCase().includes(q) ||
          r.unitCode.toLowerCase().includes(q) ||
          r.dataNote.toLowerCase().includes(q)
        );
      }
      return true;
    });

    const sorted = [...list];
    if (sortKey === 'SCORE_ASC') {
      sorted.sort((a, b) => a.finalScore100 - b.finalScore100 || a.unitName.localeCompare(b.unitName, 'vi'));
    } else if (sortKey === 'CHILDREN_DESC') {
      sorted.sort((a, b) => b.childrenCount - a.childrenCount || b.finalScore100 - a.finalScore100);
    } else if (sortKey === 'NAME_ASC') {
      sorted.sort((a, b) => a.unitName.localeCompare(b.unitName, 'vi'));
    } else {
      sorted.sort((a, b) => b.finalScore100 - a.finalScore100 || a.unitName.localeCompare(b.unitName, 'vi'));
    }
    return sorted;
  }, [rows, searchQuery, statusFilter, sortKey]);

  const effectivePageSize = pageSize <= 0 ? Math.max(1, filteredRows.length) : pageSize;
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / effectivePageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * effectivePageSize;
  const pagedRows = filteredRows.slice(startIdx, startIdx + effectivePageSize);

  const printPreviewRows = printFullUnitAppendix ? rows : rows.slice(0, 10);

  if (rows.length === 0) return null;

  return (
    <section id="sec-subunits" className="space-y-3.5 scroll-mt-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-[#123B64] uppercase">
            Phụ lục đối chiếu kết quả theo đơn vị {unitNoun} ({rows.length} đơn vị)
          </h4>
          <p className="text-xs text-[#52667A] mt-0.5 no-print">
            Tổng hợp phân bố điểm quy đổi thang 100 và tiến độ hoàn thiện dữ liệu của từng {unitNoun}.
          </p>
        </div>

        {/* Display mode segmented control */}
        <div className="inline-flex items-center gap-1 p-1 bg-[#F5F8FC] border border-[#DCE5F0] rounded-lg no-print">
          <button
            type="button"
            onClick={() => setDisplayMode('BOTH')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
              displayMode === 'BOTH' ? 'bg-[#123B64] text-white' : 'text-[#52667A] hover:text-[#123B64]'
            }`}
          >
            Tổng hợp
          </button>
          <button
            type="button"
            onClick={() => setDisplayMode('TABLE_ONLY')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
              displayMode === 'TABLE_ONLY' ? 'bg-[#123B64] text-white' : 'text-[#52667A] hover:text-[#123B64]'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" /> Bảng
          </button>
          <button
            type="button"
            onClick={() => setDisplayMode('CHART_ONLY')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
              displayMode === 'CHART_ONLY' ? 'bg-[#123B64] text-white' : 'text-[#52667A] hover:text-[#123B64]'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" /> Biểu đồ
          </button>
        </div>
      </div>

      {/* Distribution Overview Strip — replaces scrolling 103 bars just to understand the spread */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 print-avoid-break">
        <div className="p-3 rounded-lg bg-[#F5F8FC] border border-[#E6EDF5]">
          <div className="text-[11px] text-[#52667A]">Điểm trung bình / Cao nhất</div>
          <div className="text-base font-bold font-mono tabular-nums text-[#123B64] mt-0.5">
            {stats.avgScore.toFixed(1)}{' '}
            <span className="text-xs font-normal text-[#647B92]">/ cao nhất {stats.maxScore.toFixed(1)}</span>
          </div>
        </div>
        <div className="p-3 rounded-lg bg-[#F5F8FC] border border-[#E6EDF5]">
          <div className="text-[11px] text-[#52667A]">Đơn vị đủ dữ liệu tổng hợp</div>
          <div className="text-base font-bold font-mono tabular-nums text-[#24966B] mt-0.5">
            {stats.completeCount}{' '}
            <span className="text-xs font-normal text-[#647B92]">/ {rows.length} đơn vị</span>
          </div>
        </div>
        <div className="p-3 rounded-lg bg-[#F5F8FC] border border-[#E6EDF5]">
          <div className="text-[11px] text-[#52667A]">Còn thiếu / chờ xác nhận N/A</div>
          <div className="text-base font-bold font-mono tabular-nums text-[#B45309] mt-0.5">
            {stats.missingCount}{' '}
            <span className="text-xs font-normal text-[#647B92]">đơn vị cần đôn đốc</span>
          </div>
        </div>
        <div className="p-3 rounded-lg bg-[#F5F8FC] border border-[#E6EDF5]">
          <div className="text-[11px] text-[#52667A]">Phân nhóm mức điểm</div>
          <div className="flex items-center gap-2 text-xs font-mono tabular-nums mt-1">
            <span className="text-[#24966B] font-semibold" title="Từ 80 điểm trở lên">
              ≥80: {stats.tierHigh}
            </span>
            <span className="text-[#DCE5F0]">|</span>
            <span className="text-[#1976D2] font-semibold" title="Từ 60 đến dưới 80 điểm">
              60–79: {stats.tierMid}
            </span>
            <span className="text-[#DCE5F0]">|</span>
            <span className="text-[#B45309] font-semibold" title="Dưới 60 điểm">
              &lt;60: {stats.tierLow + stats.tierZero}
            </span>
          </div>
        </div>
      </div>

      {/* Compact Comparison Bar Chart (Screen) */}
      {displayMode !== 'TABLE_ONLY' && (
        <div className="border border-[#DCE5F0] rounded-lg bg-[#FBFDFF] p-4 no-print">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="text-xs font-semibold text-[#123B64]">
              {isMany
                ? chartSlice === 'TOP_10'
                  ? `Biểu đồ 10 ${unitNoun} có điểm quy đổi cao nhất`
                  : chartSlice === 'BOTTOM_10'
                  ? `Biểu đồ 10 ${unitNoun} điểm thấp nhất cần đôn đốc`
                  : `Biểu đồ toàn bộ ${rows.length} ${unitNoun} (khung cuộn)`
                : `Biểu đồ điểm quy đổi thang 100 theo ${unitNoun}`}
            </div>

            {isMany && (
              <div className="inline-flex items-center gap-1 bg-[#EEF3F9] p-0.5 rounded-md text-[11px]">
                <button
                  type="button"
                  onClick={() => setChartSlice('TOP_10')}
                  className={`px-2 py-1 rounded cursor-pointer font-medium ${
                    chartSlice === 'TOP_10'
                      ? 'bg-white text-[#123B64] shadow-2xs'
                      : 'text-[#52667A] hover:text-[#123B64]'
                  }`}
                >
                  Top 10 dẫn đầu
                </button>
                <button
                  type="button"
                  onClick={() => setChartSlice('BOTTOM_10')}
                  className={`px-2 py-1 rounded cursor-pointer font-medium ${
                    chartSlice === 'BOTTOM_10'
                      ? 'bg-white text-[#123B64] shadow-2xs'
                      : 'text-[#52667A] hover:text-[#123B64]'
                  }`}
                >
                  10 thấp nhất
                </button>
                <button
                  type="button"
                  onClick={() => setChartSlice('ALL_SCROLL')}
                  className={`px-2 py-1 rounded cursor-pointer font-medium ${
                    chartSlice === 'ALL_SCROLL'
                      ? 'bg-white text-[#123B64] shadow-2xs'
                      : 'text-[#52667A] hover:text-[#123B64]'
                  }`}
                >
                  Tất cả ({rows.length})
                </button>
              </div>
            )}
          </div>

          <div
            className={
              chartSlice === 'ALL_SCROLL' && isMany
                ? 'max-h-[340px] overflow-y-auto pr-2 space-y-2'
                : 'space-y-2'
            }
          >
            {chartRows.map((r) => {
              const pct = Math.max(0, Math.min(100, r.finalScore100));
              const rank = rankById.get(r.unitId) || 1;
              const color = getBarColor(pct, r.noDataCount > 0 && pct === 0);
              return (
                <div
                  key={r.unitId}
                  className="grid grid-cols-1 sm:grid-cols-[230px_minmax(0,1fr)_100px] items-center gap-1.5 sm:gap-3"
                >
                  <div className="min-w-0 flex items-center gap-2 text-xs">
                    <span className="w-6 text-right font-mono text-[11px] text-[#647B92] shrink-0">
                      #{rank}
                    </span>
                    <span className="font-medium text-[#12263A] truncate" title={`${r.unitName} (${r.unitCode})`}>
                      {r.unitName}
                    </span>
                  </div>
                  <div className="h-4 w-full rounded bg-[#E8EFF7] overflow-hidden">
                    {pct > 0 && (
                      <div
                        className="h-full rounded"
                        style={{ width: `${Math.max(pct, 1.5)}%`, backgroundColor: color }}
                      />
                    )}
                  </div>
                  <div className="text-right font-mono tabular-nums text-xs font-semibold text-[#123B64]">
                    {r.finalScore100.toFixed(1)} đ
                  </div>
                </div>
              );
            })}
          </div>

          {isMany && chartSlice !== 'ALL_SCROLL' && stats.dominantClusterScore !== null && (
            <div className="mt-3 pt-2.5 border-t border-[#E6EDF5] text-[11px] text-[#52667A] flex flex-wrap items-center justify-between gap-2">
              <span>
                Ghi chú phân bố: Có <strong>{stats.dominantClusterCount}/{rows.length}</strong> đơn vị hiện cùng ở mức điểm nền{' '}
                <strong className="font-mono text-[#123B64]">{stats.dominantClusterScore.toFixed(1)} đ</strong> do chưa hoàn tất nhập liệu các kỳ. Tra cứu từng đơn vị tại bảng bên dưới.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Interactive Searchable & Paginated Table (Screen) */}
      {displayMode !== 'CHART_ONLY' && (
        <div className="border border-[#DCE5F0] rounded-lg overflow-hidden bg-white no-print">
          {/* Table Filter & Search Bar (shown when > 6 rows so 2-3 school ward views stay ultra-clean) */}
          {rows.length > 6 && (
            <div className="p-3 bg-[#F8FAFD] border-b border-[#DCE5F0] flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-3.5 h-3.5 text-[#647B92] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Tìm tên ${unitNoun} hoặc mã đơn vị...`}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#DCE5F0] rounded-md text-[#12263A] focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as SubUnitStatusFilter)}
                  aria-label="Lọc tình trạng dữ liệu"
                  className="px-2.5 py-1.5 text-xs bg-white border border-[#DCE5F0] rounded-md text-[#123B64] focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
                >
                  <option value="ALL">Tất cả ({rows.length})</option>
                  <option value="COMPLETE">Đủ dữ liệu ({stats.completeCount})</option>
                  <option value="MISSING">Còn thiếu DL ({stats.missingCount})</option>
                  <option value="HAS_SCORE">Có điểm &gt; 0 ({rows.length - stats.tierZero})</option>
                </select>

                <select
                  value={sortKey}
                  onChange={(e) => setSortKey(e.target.value as SubUnitSortKey)}
                  aria-label="Sắp xếp danh sách đơn vị"
                  className="px-2.5 py-1.5 text-xs bg-white border border-[#DCE5F0] rounded-md text-[#123B64] focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
                >
                  <option value="SCORE_DESC">Điểm: Cao → Thấp</option>
                  <option value="SCORE_ASC">Điểm: Thấp → Cao</option>
                  <option value="CHILDREN_DESC">Thiếu nhi: Nhiều → Ít</option>
                  <option value="NAME_ASC">Tên đơn vị: A → Z</option>
                </select>

                {rows.length > 10 && (
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    aria-label="Số dòng mỗi trang"
                    className="px-2.5 py-1.5 text-xs bg-white border border-[#DCE5F0] rounded-md text-[#123B64] focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
                  >
                    <option value={10}>10 dòng / trang</option>
                    <option value={25}>25 dòng / trang</option>
                    <option value={50}>50 dòng / trang</option>
                    <option value={0}>Hiện tất cả ({filteredRows.length})</option>
                  </select>
                )}
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-[#F5F8FC] text-[#334E68] text-xs font-semibold border-b border-[#DCE5F0]">
                <tr>
                  <th className="px-3 py-2.5 text-center w-14">Hạng</th>
                  <th className="px-3 py-2.5 text-left">{unitColumnLabel}</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Thiếu nhi</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Điểm đạt / Áp dụng</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Thang 100</th>
                  <th className="px-3 py-2.5 text-left">Tình trạng dữ liệu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAF0F7]">
                {pagedRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-xs text-[#647B92]">
                      Không tìm thấy đơn vị nào khớp bộ lọc hiện tại.
                    </td>
                  </tr>
                ) : (
                  pagedRows.map((r: ReportUnitComparisonRow) => {
                    const rank = rankById.get(r.unitId) || 1;
                    return (
                      <tr key={r.unitId} className="hover:bg-[#F8FAFD]">
                        <td className="px-3 py-2 text-center font-mono text-xs text-[#647B92]">
                          {rank}
                        </td>
                        <td className="px-3 py-2 font-medium text-[#12263A]">
                          <span>{r.unitName}</span>
                          <span className="ml-2 text-[11px] font-mono text-[#647B92]">{r.unitCode}</span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {r.childrenCount.toLocaleString('vi-VN')}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#334E68]">
                          {r.achievedPoints.toFixed(2)} / {r.applicableMaxPoints}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-[#1976D2]">
                          {r.finalScore100.toFixed(1)}
                        </td>
                        <td className="px-3 py-2 text-xs">
                          <span className={r.noDataCount > 0 ? 'text-[#B45309]' : 'text-[#24966B]'}>
                            {r.dataNote}
                          </span>
                          {r.zeroExecutionCount > 0 && (
                            <span className="text-[#52667A]"> · Không TH: {r.zeroExecutionCount}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          {rows.length > 6 && (
            <div className="px-3.5 py-2.5 bg-[#F8FAFD] border-t border-[#DCE5F0] flex flex-wrap items-center justify-between gap-2 text-xs text-[#52667A]">
              <div>
                Hiển thị{' '}
                <strong className="text-[#12263A] font-mono">
                  {filteredRows.length === 0 ? 0 : startIdx + 1}–
                  {Math.min(startIdx + effectivePageSize, filteredRows.length)}
                </strong>{' '}
                trên tổng số <strong className="text-[#12263A] font-mono">{filteredRows.length}</strong> đơn vị
                {filteredRows.length < rows.length && ` (đã lọc từ ${rows.length} đơn vị)`}
              </div>

              <div className="flex items-center gap-3">
                {isMany && (
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[11px] text-[#334E68]">
                    <input
                      type="checkbox"
                      checked={printFullUnitAppendix}
                      onChange={(e) => onTogglePrintFullAppendix(e.target.checked)}
                      className="rounded border-[#C5D3E2] text-[#123B64] focus:ring-[#1976D2]"
                    />
                    In kèm toàn bộ {rows.length} đơn vị khi xuất PDF/A4
                  </label>
                )}

                {totalPages > 1 && (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="p-1 rounded border border-[#DCE5F0] bg-white text-[#123B64] hover:bg-[#EAF3FC] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      aria-label="Trang trước"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="px-2 font-mono text-xs text-[#123B64]">
                      {safePage} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className="p-1 rounded border border-[#DCE5F0] bg-white text-[#123B64] hover:bg-[#EAF3FC] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      aria-label="Trang sau"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Dedicated Clean Print Table (avoids broken page-breaks and accidental 14-page dumps) */}
      <div className="hidden print:block space-y-2">
        <table className="w-full text-xs border border-[#DCE5F0]">
          <thead className="bg-[#F5F8FC] text-[#123B64] font-semibold border-b border-[#DCE5F0]">
            <tr>
              <th className="px-2.5 py-1.5 text-center w-10">STT</th>
              <th className="px-2.5 py-1.5 text-left">{unitColumnLabel}</th>
              <th className="px-2.5 py-1.5 text-right">Thiếu nhi</th>
              <th className="px-2.5 py-1.5 text-right">Điểm đạt / Áp dụng</th>
              <th className="px-2.5 py-1.5 text-right">Thang 100</th>
              <th className="px-2.5 py-1.5 text-left">Tình trạng dữ liệu</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAF0F7]">
            {printPreviewRows.map((r, idx) => (
              <tr key={r.unitId} className="print-avoid-break">
                <td className="px-2.5 py-1.5 text-center text-[#647B92]">{idx + 1}</td>
                <td className="px-2.5 py-1.5 font-medium text-[#12263A]">{r.unitName}</td>
                <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                  {r.childrenCount.toLocaleString('vi-VN')}
                </td>
                <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                  {r.achievedPoints.toFixed(2)} / {r.applicableMaxPoints}
                </td>
                <td className="px-2.5 py-1.5 text-right font-mono tabular-nums font-bold text-[#123B64]">
                  {r.finalScore100.toFixed(1)}
                </td>
                <td className="px-2.5 py-1.5 text-[11px] text-[#52667A]">{r.dataNote}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!printFullUnitAppendix && rows.length > printPreviewRows.length && (
          <p className="text-[11px] italic text-[#52667A]">
            * Bảng in tóm tắt {printPreviewRows.length}/{rows.length} đơn vị dẫn đầu. Danh sách đầy đủ {rows.length} đơn vị được xuất tại Sheet 4_SoSanhDonVi (Excel .xlsx) và tệp Word (.docx), hoặc tích chọn &ldquo;In kèm toàn bộ {rows.length} đơn vị&rdquo; trước khi in.
          </p>
        )}
      </div>
    </section>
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
    () =>
      db.DON_VI.filter((d) => d.recordStatus === 'ACTIVE' && d.loaiDonVi !== 'THANH_PHO').sort((a, b) =>
        a.tenDonVi.localeCompare(b.tenDonVi, 'vi')
      ),
    [db.DON_VI]
  );
  const activeLienDois = useMemo(
    () =>
      db.LIEN_DOI.filter((l) => l.recordStatus === 'ACTIVE').sort((a, b) =>
        a.tenLienDoi.localeCompare(b.tenLienDoi, 'vi')
      ),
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

  const wardNameById = useMemo(
    () => new Map(activeWards.map((w) => [w.donViId, w.tenDonVi])),
    [activeWards]
  );
  const ldNameById = useMemo(
    () => new Map(activeLienDois.map((l) => [l.lienDoiId, l.tenLienDoi])),
    [activeLienDois]
  );

  // Group Liên đội by ward so picking 1 out of 239 schools is organized and effortless
  const groupedLienDois = useMemo(() => {
    const groups = new Map<string, { wardName: string; items: typeof availableLienDois }>();
    for (const ld of availableLienDois) {
      const wardName = wardNameById.get(ld.donViId) || 'Đơn vị khác';
      const existing = groups.get(ld.donViId);
      if (existing) existing.items.push(ld);
      else groups.set(ld.donViId, { wardName, items: [ld] });
    }
    return Array.from(groups.values()).sort((a, b) => a.wardName.localeCompare(b.wardName, 'vi'));
  }, [availableLienDois, wardNameById]);

  const [reportType, setReportType] = useState<ReportTypeCode>(initialType || 'SO_KET_HK1');
  const [phamVi, setPhamVi] = useState<'THANH_PHO' | 'XA_PHUONG' | 'LIEN_DOI'>(allowedScopes[0]);
  const [donViId, setDonViId] = useState<string>(availableWards[0]?.donViId || '');
  const [lienDoiId, setLienDoiId] = useState<string>(availableLienDois[0]?.lienDoiId || '');
  const [customNarrative, setCustomNarrative] = useState<string>('');
  const [source, setSource] = useState<'USER' | 'AI_ASSISTED'>('USER');
  const [exportingDocx, setExportingDocx] = useState(false);
  const [missingModalOpen, setMissingModalOpen] = useState(false);
  const [missingSearch, setMissingSearch] = useState('');
  const [printFullUnitAppendix, setPrintFullUnitAppendix] = useState(false);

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

  const noDataCriteriaList = useMemo(
    () =>
      report.score.indicators
        .flatMap((i) => i.criteria)
        .filter((c) => c.dataStatus === 'NO_DATA' || c.dataStatus === 'NA_PENDING_CONFIRMATION'),
    [report.score.indicators]
  );

  const filteredMissingLDs = useMemo(() => {
    const q = missingSearch.trim().toLowerCase();
    if (!q) return report.missingLienDois;
    return report.missingLienDois.filter(
      (item) =>
        item.tenLienDoi.toLowerCase().includes(q) ||
        item.tenDonVi.toLowerCase().includes(q) ||
        item.maLienDoi.toLowerCase().includes(q)
    );
  }, [report.missingLienDois, missingSearch]);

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

  function handleCopyMissingList() {
    const lines = [
      `Danh sách đơn vị/tiêu chí chưa đủ dữ liệu (${report.scopeLabel} — Năm học ${report.schoolYear}):`,
      noDataCriteriaList.length > 0
        ? `- Tiêu chí thiếu / chờ N/A (${noDataCriteriaList.length}): ${noDataCriteriaList.map((c) => c.code).join(', ')}`
        : '',
      report.missingLienDois.length > 0
        ? `- Liên đội chưa có hồ sơ tổ chức Đội (${report.missingLienDois.length}):\n${report.missingLienDois
            .map((item, i) => `  ${i + 1}. [${item.tenDonVi}] ${item.tenLienDoi} (${item.maLienDoi})`)
            .join('\n')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
    navigator.clipboard
      ?.writeText(lines)
      .then(() => onNotify('success', 'Đã sao chép danh sách thiếu dữ liệu để phục vụ đôn đốc.'))
      .catch(() => onNotify('error', 'Không thể sao chép tự động trên trình duyệt này.'));
  }

  function handleSaveCurrentReport() {
    const missingNote = buildCompactMissingSummary(report);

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

  const yearReports = useMemo(
    () => db.BAO_CAO.filter((bc) => matchesRecordSchoolYear(bc.schoolYear, db.schoolYear)),
    [db.BAO_CAO, db.schoolYear]
  );

  const outlineItems = useMemo(() => {
    const items = [
      { id: 'sec-opening', label: 'Thể thức & Mở đầu' },
      { id: 'sec-stats', label: 'I. Số liệu tổ chức & hoạt động' },
      { id: 'sec-indicators', label: 'II. Kết quả 08 chỉ số' },
    ];
    if (report.childComparison.length > 0) {
      items.push({
        id: 'sec-subunits',
        label: `Đối chiếu đơn vị (${report.childComparison.length})`,
      });
    }
    items.push(
      { id: 'sec-narrative', label: 'III–VII. Nhận định & nhiệm vụ' },
      { id: 'sec-supplement', label: 'VIII. Thuyết minh bổ sung' },
      { id: 'sec-saved', label: `Báo cáo đã lưu (${yearReports.length})` }
    );
    return items;
  }, [report.childComparison.length, yearReports.length]);

  function scrollToSection(id: string) {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <div className="space-y-4">
      {/* Top Header & Export Actions */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-[#123B64]">Báo cáo sơ kết, tổng kết &amp; xuất dữ liệu</h2>
          <p className="text-xs text-[#52667A] mt-1">
            Tổng hợp trực tiếp từ dữ liệu thực tế theo 3 cấp (Liên đội, xã/phường, thành phố). Không bịa đặt số liệu hay ngưỡng xếp loại thi đua.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportXlsx}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#123B64] bg-white border border-[#DCE5F0] hover:bg-[#EAF3FC] rounded-lg cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#24966B]" /> Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => void handleExportDocx(false)}
            disabled={exportingDocx}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#123B64] bg-white border border-[#DCE5F0] hover:bg-[#EAF3FC] rounded-lg cursor-pointer disabled:opacity-60"
          >
            <FileText className="w-4 h-4 text-[#1976D2]" /> {exportingDocx ? 'Đang tạo…' : 'Word (.docx)'}
          </button>
          <button
            type="button"
            onClick={() => void handleExportDocx(true)}
            disabled={exportingDocx}
            title="Tải tệp .docx mở trực tiếp bằng Google Docs & sao chép nội dung; bản triển khai Apps Script tạo trực tiếp Google Docs trên Drive"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#123B64] bg-white border border-[#DCE5F0] hover:bg-[#EAF3FC] rounded-lg cursor-pointer disabled:opacity-60"
          >
            <FileType2 className="w-4 h-4 text-[#1565C0]" /> Google Docs
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#123B64] bg-white border border-[#DCE5F0] hover:bg-[#EAF3FC] rounded-lg cursor-pointer"
          >
            <Printer className="w-4 h-4" /> In / PDF
          </button>
          {!readOnly && (
            <button
              type="button"
              onClick={handleSaveCurrentReport}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-lg cursor-pointer"
            >
              <Save className="w-4 h-4" /> Lưu báo cáo
            </button>
          )}
        </div>
      </div>

      {/* Report Scope & Period Filters */}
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
              <label className="block text-[11px] font-semibold text-[#52667A] mb-1">
                Chọn xã / phường ({availableWards.length})
              </label>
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
              <label className="block text-[11px] font-semibold text-[#52667A] mb-1">
                Chọn Liên đội ({availableLienDois.length})
              </label>
              <select
                value={lienDoiId}
                onChange={(e) => setLienDoiId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg text-[#123B64] focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
              >
                {groupedLienDois.map((grp) => (
                  <optgroup key={grp.wardName} label={grp.wardName}>
                    {grp.items.map((l) => (
                      <option key={l.lienDoiId} value={l.lienDoiId}>
                        {l.tenLienDoi}
                      </option>
                    ))}
                  </optgroup>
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

      {/* Compact Data Completeness Callout (replaces the 45-line yellow wall of text inside the document) */}
      {report.coThieuDuLieu && (
        <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-[#92400E] no-print">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#B45309] mt-0.5 sm:mt-0" />
            <div className="leading-relaxed">
              <strong>Dữ liệu kỳ báo cáo chưa đầy đủ:</strong>{' '}
              {report.score.noDataCriteriaCount > 0 && (
                <span>
                  Còn <strong>{report.score.noDataCriteriaCount}</strong> tiêu chí chưa nhập hoặc chờ xác nhận N/A.{' '}
                </span>
              )}
              {report.missingLienDoiNames.length > 0 && (
                <span>
                  Còn <strong>{report.missingLienDoiNames.length}</strong> Liên đội chưa cập nhật hồ sơ tổ chức Đội.{' '}
                </span>
              )}
              <span className="text-[#B45309]">Hệ thống không tự miễn điểm do thiếu dữ liệu.</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setMissingSearch('');
              setMissingModalOpen(true);
            }}
            className="px-3 py-1.5 bg-white hover:bg-[#FEF3C7] border border-[#FCD34D] text-[#92400E] font-semibold rounded-md cursor-pointer whitespace-nowrap self-start sm:self-auto"
          >
            Xem danh sách thiếu ({report.missingLienDoiNames.length || report.score.noDataCriteriaCount})
          </button>
        </div>
      )}

      {/* Mobile / Tablet Quick Jump Pills (< xl) */}
      <div className="flex xl:hidden items-center gap-1.5 overflow-x-auto pb-1 no-print">
        {outlineItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => scrollToSection(item.id)}
            className="px-2.5 py-1.5 text-xs font-medium text-[#334E68] bg-white border border-[#DCE5F0] hover:bg-[#EAF3FC] rounded-md whitespace-nowrap cursor-pointer"
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Report Studio Layout: Clean A4-Proportioned Document + Sticky Inspector Rail */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_272px] gap-5 items-start">
        {/* Main Column: Official Printable Document + Saved Reports */}
        <div className="space-y-5 min-w-0">
          <article className="bg-white border border-[#DCE5F0] rounded-lg p-6 sm:p-8 lg:p-10 space-y-7 shadow-2xs print-document">
            {/* Vietnamese Administrative Header */}
            <header
              id="sec-opening"
              className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-center border-b border-[#DCE5F0] pb-5 scroll-mt-6 print-avoid-break"
            >
              <div>
                <div className="text-xs font-medium text-[#334E68] uppercase tracking-wide">
                  {report.upperOrganizationHeader}
                </div>
                <div className="text-sm font-bold text-[#123B64] uppercase mt-0.5">
                  {report.organizationHeader}
                </div>
                <div className="w-20 border-b border-[#123B64]/40 mx-auto mt-2" />
              </div>
              <div>
                <div className="text-sm font-bold text-[#123B64] uppercase">
                  ĐỘI TNTP HỒ CHÍ MINH
                </div>
                <div className="w-24 border-b border-[#123B64]/40 mx-auto mt-1.5" />
                <div className="text-xs italic text-[#52667A] mt-2">{dateLine}</div>
              </div>
            </header>

            {/* Title & Metadata */}
            <div className="text-center space-y-1.5 max-w-3xl mx-auto print-avoid-break">
              <h3 className="text-lg lg:text-xl font-bold text-[#123B64] leading-snug">
                {report.title}
              </h3>
              <div className="text-xs text-[#52667A]">
                Năm học {report.schoolYear} · Chế độ:{' '}
                <strong>
                  {report.mode === 'OFFICIAL_LOCKED'
                    ? 'Chính thức (APPROVED/LOCKED)'
                    : 'Sơ kết / Tạm tính'}
                </strong>{' '}
                · Phiên bản công thức: <span className="font-mono">{report.score.formulaVersion}</span>
              </div>
            </div>

            {/* Recipient & Opening */}
            <div className="space-y-2.5 text-sm leading-relaxed text-[#12263A] max-w-[82ch] print-avoid-break">
              <p>
                <strong>Kính gửi:</strong> {report.recipientLine}.
              </p>
              <p className="text-left print:text-justify">{report.sections.opening}</p>
            </div>

            {/* Section I: Operational Statistics */}
            <section id="sec-stats" className="space-y-3 scroll-mt-6">
              <h4 className="text-sm font-bold text-[#123B64] uppercase">
                I. Bảng thống kê số liệu tổ chức và hoạt động
              </h4>
              <div className="overflow-x-auto border border-[#DCE5F0] rounded-lg">
                <table className="w-full text-xs sm:text-sm">
                  <thead className="bg-[#123B64] text-white text-xs">
                    <tr>
                      <th className="px-3 py-2.5 text-left w-16">Mã</th>
                      <th className="px-3 py-2.5 text-left">Chỉ tiêu thống kê</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">Kết quả / Mẫu số</th>
                      <th className="px-3 py-2.5 text-right w-20">Tỷ lệ</th>
                      <th className="px-3 py-2.5 text-left">Đơn vị / Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAF0F7]">
                    {report.metrics.map((m) => {
                      const isMissingValue = m.value === null;
                      const showNote =
                        m.statusNote && !(isMissingValue && m.statusNote === 'Chưa cập nhật');
                      return (
                        <tr key={m.code} className="hover:bg-[#F8FAFD] print-avoid-break">
                          <td className="px-3 py-2 font-mono text-xs font-semibold text-[#123B64] whitespace-nowrap">
                            {m.code}
                          </td>
                          <td className="px-3 py-2 text-[#12263A]">{m.label}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                            {!isMissingValue ? (
                              m.denominator !== null && m.denominator !== undefined ? (
                                `${m.value!.toLocaleString('vi-VN')} / ${m.denominator.toLocaleString('vi-VN')}`
                              ) : (
                                m.value!.toLocaleString('vi-VN')
                              )
                            ) : (
                              <span className="text-[#B45309] font-sans text-xs">Chưa cập nhật</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {m.ratioPercent !== null && m.ratioPercent !== undefined
                              ? `${m.ratioPercent}%`
                              : '—'}
                          </td>
                          <td className="px-3 py-2 text-xs text-[#52667A]">
                            <span className="font-medium text-[#334E68]">{m.unit}</span>
                            {showNote ? ` · ${m.statusNote}` : ''}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Section II: 08 Indicators + Chart */}
            <section id="sec-indicators" className="space-y-3.5 scroll-mt-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="text-sm font-bold text-[#123B64] uppercase">
                  II. Kết quả thực hiện 08 chỉ số đánh giá (1.1 – 8.3)
                </h4>
                <div className="text-xs font-semibold text-[#1976D2] font-mono tabular-nums">
                  Tổng điểm quy đổi thang 100: {report.score.finalScore100.toFixed(1)} điểm
                </div>
              </div>

              {/* Summary strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 print-avoid-break">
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
                      <th className="px-3 py-2.5 text-center w-14">CS</th>
                      <th className="px-3 py-2.5 text-left">Tên chỉ số đánh giá</th>
                      <th className="px-3 py-2.5 text-right">Điểm đạt</th>
                      <th className="px-3 py-2.5 text-right">Áp dụng</th>
                      <th className="px-3 py-2.5 text-right">Tỷ lệ</th>
                      <th className="px-3 py-2.5 text-left">Tình trạng dữ liệu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAF0F7]">
                    {report.score.indicators.map((ind) => {
                      const pct =
                        ind.applicableMaxPoints > 0
                          ? Math.round((ind.achievedPoints / ind.applicableMaxPoints) * 1000) / 10
                          : 0;
                      return (
                        <tr key={ind.indicatorCode} className="hover:bg-[#F8FAFD]">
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
                {report.score.ii5Summary && (
                  <p>
                    <strong>Nguyên tắc Mục II.5:</strong> {report.score.ii5Summary}
                  </p>
                )}
                <p>
                  <strong>Lưu ý PC-07 (tiêu chí 2.3):</strong> Chưa có văn bản gốc để xác minh tên, công thức và phân bổ điểm chi tiết của tiêu chí 2.3; hệ thống không tự suy diễn và giữ nguyên tổng 10 điểm của Chỉ số 2.
                </p>
              </div>
            </section>

            {/* Sub-Unit Comparison Section (Distribution + Top/Bottom Chart + Paginated/Searchable Table) */}
            {report.childComparison.length > 0 && (
              <SubUnitComparisonSection
                report={report}
                printFullUnitAppendix={printFullUnitAppendix}
                onTogglePrintFullAppendix={setPrintFullUnitAppendix}
              />
            )}

            {/* Sections III – VII */}
            <div id="sec-narrative" className="space-y-5 pt-2 border-t border-[#EAF0F7] scroll-mt-6">
              {[
                { title: 'III. ƯU ĐIỂM', items: report.sections.strengths },
                { title: 'IV. HẠN CHẾ, TỒN TẠI', items: report.sections.limitations },
                { title: 'V. KHÓ KHĂN, VƯỚNG MẮC', items: report.sections.difficulties },
                { title: 'VI. KIẾN NGHỊ, ĐỀ XUẤT', items: report.sections.recommendations },
                {
                  title: 'VII. PHƯƠNG HƯỚNG, NHIỆM VỤ TRỌNG TÂM THỜI GIAN TỚI',
                  items: report.sections.directions,
                },
              ].map((sec) => (
                <section key={sec.title} className="space-y-2 max-w-[82ch] print-avoid-break">
                  <h4 className="text-sm font-bold text-[#123B64]">{sec.title}</h4>
                  <ul className="space-y-1.5 pl-5 list-disc text-sm leading-relaxed text-[#12263A]">
                    {sec.items.map((item, i) => (
                      <li key={i} className="text-left print:text-justify">
                        {item}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>

            {/* Section VIII: Editable Supplemental Narrative */}
            <section id="sec-supplement" className="space-y-2.5 pt-4 border-t border-[#EAF0F7] scroll-mt-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-[#123B64]">
                  VIII. THUYẾT MINH BỔ SUNG CỦA ĐƠN VỊ
                </h4>
                <div className="flex flex-wrap items-center gap-2 no-print">
                  <button
                    type="button"
                    onClick={handleCopyText}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#52667A] bg-[#F5F8FC] hover:bg-[#E6EDF5] rounded-lg cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" /> Sao chép Mục III–VII
                  </button>
                  <button
                    type="button"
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
                rows={6}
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
                Nguồn nội dung:{' '}
                {source === 'AI_ASSISTED'
                  ? 'Dự thảo hỗ trợ từ số liệu thật (vui lòng rà soát trước khi ban hành)'
                  : 'Người dùng biên soạn trực tiếp'}
                .
              </div>
            </section>

            {/* Official Signature Block */}
            <footer className="grid grid-cols-2 gap-6 pt-6 border-t border-[#EAF0F7] text-sm print-avoid-break">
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
          <div id="sec-saved" className="bg-white border border-[#DCE5F0] rounded-lg overflow-hidden scroll-mt-6 no-print">
            <div className="px-5 py-3.5 border-b border-[#DCE5F0] flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#123B64]">
                Báo cáo đã lưu năm học {db.schoolYear} ({yearReports.length})
              </span>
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
                  const shortMissing = summarizeMissingNote(bc.ghiChuThieuDuLieu);
                  return (
                    <div
                      key={bc.baoCaoId}
                      className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-sm hover:bg-[#F8FAFD]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-[#12263A] truncate">{bc.tieuDe}</div>
                        <div className="text-xs text-[#647B92] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-mono">{bc.baoCaoId}</span>
                          <span>· {bc.loaiBaoCao}</span>
                          <span>
                            · {SCOPE_LABELS[bc.phamVi]}: {scopeName}
                          </span>
                          {bc.coThieuDuLieu && (
                            <span
                              className="text-[#B45309] font-medium"
                              title={bc.ghiChuThieuDuLieu || 'Còn mục thiếu dữ liệu'}
                            >
                              · Thiếu dữ liệu{shortMissing ? ` (${shortMissing})` : ''}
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

        {/* Sticky Right Inspector & Quick-Jump Rail (xl+ screens, hidden on print) */}
        <aside className="hidden xl:block sticky top-6 space-y-4 no-print">
          {/* Document Outline */}
          <div className="bg-white border border-[#DCE5F0] rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#123B64]">
              <ListTree className="w-4 h-4 text-[#1976D2]" />
              Mục lục báo cáo
            </div>
            <nav className="space-y-1" aria-label="Mục lục báo cáo">
              {outlineItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => scrollToSection(item.id)}
                  className="w-full text-left px-2.5 py-1.5 text-xs text-[#334E68] hover:text-[#123B64] hover:bg-[#EAF3FC] rounded-md transition-colors cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </nav>
          </div>

          {/* Quick Readiness & Print Settings */}
          <div className="bg-white border border-[#DCE5F0] rounded-lg p-4 space-y-3">
            <div className="text-xs font-bold text-[#123B64]">Tóm tắt kiểm đếm</div>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#52667A]">Điểm quy đổi</span>
                <span className="font-mono font-bold text-[#1976D2]">
                  {report.score.finalScore100.toFixed(1)} / 100
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#52667A]">Tiêu chí thiếu / chờ N/A</span>
                <span
                  className={`font-mono font-semibold ${
                    report.score.noDataCriteriaCount > 0 ? 'text-[#B45309]' : 'text-[#24966B]'
                  }`}
                >
                  {report.score.noDataCriteriaCount}
                </span>
              </div>
              {report.phamVi !== 'LIEN_DOI' && (
                <div className="flex items-center justify-between">
                  <span className="text-[#52667A]">Liên đội thiếu hồ sơ</span>
                  <span
                    className={`font-mono font-semibold ${
                      report.missingLienDoiNames.length > 0 ? 'text-[#B45309]' : 'text-[#24966B]'
                    }`}
                  >
                    {report.missingLienDoiNames.length}
                  </span>
                </div>
              )}
            </div>

            {report.coThieuDuLieu ? (
              <button
                type="button"
                onClick={() => {
                  setMissingSearch('');
                  setMissingModalOpen(true);
                }}
                className="w-full px-3 py-1.5 text-xs font-medium text-[#92400E] bg-[#FFFBEB] hover:bg-[#FEF3C7] border border-[#FCD34D] rounded-md cursor-pointer"
              >
                Rà soát danh sách thiếu
              </button>
            ) : (
              <div className="flex items-center gap-1.5 text-xs text-[#24966B] font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" /> Đủ dữ liệu tổng hợp
              </div>
            )}

            {report.childComparison.length > 12 && (
              <label className="pt-2 border-t border-[#EAF0F7] flex items-start gap-2 cursor-pointer select-none text-xs text-[#334E68]">
                <input
                  type="checkbox"
                  checked={printFullUnitAppendix}
                  onChange={(e) => setPrintFullUnitAppendix(e.target.checked)}
                  className="mt-0.5 rounded border-[#C5D3E2] text-[#123B64] focus:ring-[#1976D2]"
                />
                <span>In kèm toàn bộ {report.childComparison.length} đơn vị khi xuất PDF/A4</span>
              </label>
            )}
          </div>

          {/* Quiet Platform Export Note */}
          <div className="bg-[#F5F8FC] border border-[#DCE5F0] rounded-lg p-3.5 text-[11px] leading-relaxed text-[#52667A]">
            <strong className="text-[#123B64]">Định dạng xuất bản:</strong> Tệp <strong>.xlsx</strong> gồm đủ 5 trang tính chi tiết; tệp <strong>.docx</strong> chuẩn thể thức hành chính và mở trực tiếp được trên <strong>Google Docs</strong>; trên Apps Script Web App hệ thống lưu thẳng vào Google Drive.
          </div>
        </aside>
      </div>

      {/* Modal: Searchable Missing Data & Missing Schools Inspector */}
      <Modal
        open={missingModalOpen}
        title="Chi tiết dữ liệu còn thiếu cần đôn đốc"
        subtitle={`${report.scopeLabel} · Năm học ${report.schoolYear}`}
        onClose={() => setMissingModalOpen(false)}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          {noDataCriteriaList.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#123B64]">
                Tiêu chí chưa có dữ liệu hoặc đang chờ xác nhận N/A ({noDataCriteriaList.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {noDataCriteriaList.map((c) => (
                  <span
                    key={c.code}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E]"
                  >
                    <strong className="font-mono">{c.code}</strong>
                    <span>{c.name}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {report.missingLienDoiNames.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#123B64]">
                  Liên đội chưa cập nhật hồ sơ tổ chức Đội ({filteredMissingLDs.length}/
                  {report.missingLienDoiNames.length})
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#647B92] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={missingSearch}
                      onChange={(e) => setMissingSearch(e.target.value)}
                      placeholder="Tìm Liên đội hoặc xã/phường..."
                      className="pl-8 pr-3 py-1 text-xs border border-[#DCE5F0] rounded-md focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyMissingList}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#123B64] bg-[#EAF3FC] hover:bg-[#D6E8FA] rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5" /> Sao chép DS
                  </button>
                </div>
              </div>

              <div className="max-h-72 overflow-y-auto border border-[#DCE5F0] rounded-lg p-3 bg-[#F8FAFD]">
                {filteredMissingLDs.length === 0 ? (
                  <div className="text-xs text-[#647B92] text-center py-4">
                    Không có Liên đội nào khớp từ khóa tìm kiếm.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-[#12263A]">
                    {filteredMissingLDs.map((item, idx) => (
                      <div
                        key={item.lienDoiId}
                        className="px-2.5 py-1.5 bg-white border border-[#E6EDF5] rounded flex items-start gap-2"
                      >
                        <span className="font-mono text-[11px] text-[#647B92] shrink-0 mt-0.5">
                          {idx + 1}.
                        </span>
                        <div className="min-w-0">
                          <div className="font-medium truncate" title={item.tenLienDoi}>
                            {item.tenLienDoi}
                          </div>
                          <div className="text-[11px] text-[#647B92] truncate">
                            {item.tenDonVi} · <span className="font-mono">{item.maLienDoi}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
