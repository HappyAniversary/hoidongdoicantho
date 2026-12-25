import React from 'react';
import { IndicatorScoreSummary } from '../types/schema';

export function IndicatorBarChart({ indicators }: { indicators: IndicatorScoreSummary[] }) {
  const height = 220;
  const maxVal = 20;

  return (
    <div className="w-full overflow-x-auto">
      <div className="min-w-[540px]">
        <div className="flex items-end gap-3 px-2 pt-4 pb-2" style={{ height }}>
          {indicators.map((ind) => {
            const maxH = Math.max(12, Math.round((ind.applicableMaxPoints / maxVal) * (height - 56)));
            const achievedH =
              ind.applicableMaxPoints > 0
                ? Math.round((ind.achievedPoints / maxVal) * (height - 56))
                : 0;
            const pct =
              ind.applicableMaxPoints > 0
                ? Math.round((ind.achievedPoints / ind.applicableMaxPoints) * 100)
                : 0;
            return (
              <div
                key={ind.indicatorCode}
                className="flex-1 flex flex-col items-center justify-end gap-1.5 group"
                title={`Chỉ số ${ind.indicatorCode}: ${ind.indicatorName}\nĐạt ${ind.achievedPoints} / ${ind.applicableMaxPoints} điểm (${pct}%)`}
              >
                <span className="text-[11px] font-mono tabular-nums text-[#123B64] font-semibold">
                  {ind.achievedPoints.toFixed(1)}
                </span>
                <div className="w-full max-w-[46px] relative flex items-end justify-center">
                  <div
                    className="w-full bg-[#EAF3FC] border border-[#C8DDF3] rounded-t-md relative overflow-hidden transition-all"
                    style={{ height: maxH }}
                  >
                    <div
                      className={`w-full absolute bottom-0 left-0 rounded-t-sm transition-all duration-300 ${
                        ind.hasMissingData ? 'bg-[#D5A443]' : pct >= 85 ? 'bg-[#24966B]' : 'bg-[#1976D2]'
                      }`}
                      style={{ height: Math.min(maxH, achievedH) }}
                    />
                  </div>
                </div>
                <span className="text-[11px] font-medium text-[#52667A] whitespace-nowrap tabular-nums">
                  CS {ind.indicatorCode}
                </span>
                <span className="text-[10px] font-mono tabular-nums text-[#7C91A6]">
                  /{ind.applicableMaxPoints}
                </span>
              </div>
            );
          })}
        </div>
        <div className="border-t border-[#DCE5F0] pt-3 mt-1 flex flex-wrap items-center justify-between gap-3 text-xs text-[#52667A]">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 bg-[#24966B] rounded-xs inline-block" /> Đạt từ 85% mức áp dụng
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 bg-[#1976D2] rounded-xs inline-block" /> Đang thực hiện
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 bg-[#D5A443] rounded-xs inline-block" /> Có tiêu chí thiếu dữ liệu
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 bg-[#EAF3FC] border border-[#C8DDF3] rounded-xs inline-block" /> Mức điểm tối đa áp dụng
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function WorkflowDonutChart({
  counts,
}: {
  counts: Array<{ key: string; label: string; value: number; color: string }>;
}) {
  const total = counts.reduce((s, c) => s + c.value, 0);
  const radius = 58;
  const stroke = 16;
  const circ = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative w-[152px] h-[152px] shrink-0">
        <svg viewBox="0 0 152 152" className="w-full h-full -rotate-90">
          <circle cx="76" cy="76" r={radius} fill="none" stroke="#EAF3FC" strokeWidth={stroke} />
          {total > 0 &&
            counts.map((item) => {
              if (item.value <= 0) return null;
              const seg = (item.value / total) * circ;
              const dashArray = `${seg} ${circ - seg}`;
              const dashOffset = -offset;
              offset += seg;
              return (
                <circle
                  key={item.key}
                  cx="76"
                  cy="76"
                  r={radius}
                  fill="none"
                  stroke={item.color}
                  strokeWidth={stroke}
                  strokeDasharray={dashArray}
                  strokeDashoffset={dashOffset}
                />
              );
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-2xl font-bold tabular-nums text-[#123B64]">{total}</span>
          <span className="text-[11px] text-[#52667A]">hồ sơ báo cáo</span>
        </div>
      </div>
      <div className="flex-1 w-full space-y-2">
        {counts.map((item) => {
          const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
          return (
            <div key={item.key} className="flex items-center justify-between text-sm gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: item.color }} />
                <span className="text-[#12263A] truncate">{item.label}</span>
              </div>
              <span className="font-mono tabular-nums text-xs text-[#52667A] whitespace-nowrap">
                <strong className="text-[#12263A]">{item.value}</strong> · {pct}%
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
