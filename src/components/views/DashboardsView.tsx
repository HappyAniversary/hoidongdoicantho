import React, { useMemo, useState } from 'react';
import { ArrowRight, AlertTriangle, CheckCircle2, FileText } from 'lucide-react';
import { DatabaseState, UserAccount, WorkflowStatus } from '../../types/schema';
import { canAccessDonVi, canAccessLienDoi, canReadAllCity } from '../../services/authService';
import { matchesRecordSchoolYear, runScoringEngine } from '../../services/scoringEngine';
import { IndicatorBarChart, WorkflowDonutChart } from '../Charts';
import { KpiMetric, WorkflowStatusText } from '../SharedUI';

export function DashboardsView({
  db,
  user,
  level,
  onNavigate,
}: {
  db: DatabaseState;
  user: UserAccount;
  level: 'CITY' | 'DISTRICT' | 'SCHOOL';
  onNavigate: (tab: string) => void;
}) {
  const activeDonVis = useMemo(
    () => db.DON_VI.filter((d) => d.recordStatus === 'ACTIVE' && d.loaiDonVi !== 'THANH_PHO'),
    [db.DON_VI]
  );
  const allowedDonVis = useMemo(
    () => (canReadAllCity(user) ? activeDonVis : activeDonVis.filter((d) => canAccessDonVi(user, d.donViId))),
    [activeDonVis, user]
  );

  const [selectedDonViId, setSelectedDonViId] = useState<string>(
    allowedDonVis[0]?.donViId || activeDonVis[0]?.donViId || ''
  );

  const allowedLienDois = useMemo(
    () =>
      db.LIEN_DOI.filter(
        (ld) =>
          ld.recordStatus === 'ACTIVE' &&
          canAccessLienDoi(user, ld.lienDoiId, ld.donViId)
      ),
    [db.LIEN_DOI, user]
  );

  const [selectedLienDoiId, setSelectedLienDoiId] = useState<string>(
    allowedLienDois[0]?.lienDoiId || db.LIEN_DOI[0]?.lienDoiId || ''
  );

  const effectiveDonViId =
    level === 'DISTRICT'
      ? allowedDonVis.some((d) => d.donViId === selectedDonViId)
        ? selectedDonViId
        : allowedDonVis[0]?.donViId
      : undefined;

  const effectiveLienDoiId =
    level === 'SCHOOL'
      ? allowedLienDois.some((ld) => ld.lienDoiId === selectedLienDoiId)
        ? selectedLienDoiId
        : allowedLienDois[0]?.lienDoiId
      : undefined;

  const phamVi = level === 'CITY' ? 'THANH_PHO' : level === 'DISTRICT' ? 'XA_PHUONG' : 'LIEN_DOI';

  const score = useMemo(
    () =>
      runScoringEngine(db, {
        phamVi,
        donViId: effectiveDonViId,
        lienDoiId: effectiveLienDoiId,
        kyDanhGia: 'SO_KET_HK1',
        mode: 'DRY_RUN',
        calculatedBy: user.email,
      }),
    [db, phamVi, effectiveDonViId, effectiveLienDoiId, user.email]
  );

  const scopedLienDois = useMemo(() => {
    return db.LIEN_DOI.filter((ld) => {
      if (ld.recordStatus !== 'ACTIVE') return false;
      if (level === 'CITY') return true;
      if (level === 'DISTRICT') return ld.donViId === effectiveDonViId;
      return ld.lienDoiId === effectiveLienDoiId;
    });
  }, [db.LIEN_DOI, level, effectiveDonViId, effectiveLienDoiId]);

  const scopedLDIds = useMemo(() => new Set(scopedLienDois.map((l) => l.lienDoiId)), [scopedLienDois]);

  const totalChildren = scopedLienDois.reduce((s, l) => s + l.tongSoThieuNhi, 0);
  const totalDoiVien = scopedLienDois.reduce((s, l) => s + l.tongSoDoiVien, 0);
  const totalNhiDong = scopedLienDois.reduce((s, l) => s + l.tongSoSaoNhiDong, 0);

  const allWorkflowRecords = useMemo(() => {
    return [
      ...db.TO_CHUC_DOI,
      ...db.THAM_GIA,
      ...db.REN_LUYEN,
      ...db.HO_TRO,
      ...db.QUYEN_TRE_EM,
      ...db.BAO_VE_TRE_EM,
    ].filter(
      (r) =>
        r.recordStatus === 'ACTIVE' &&
        matchesRecordSchoolYear(r.schoolYear, db.schoolYear) &&
        scopedLDIds.has(r.lienDoiId)
    );
  }, [db, scopedLDIds]);

  const statusCounts = useMemo(() => {
    const map: Record<WorkflowStatus, number> = {
      DRAFT: 0,
      SUBMITTED: 0,
      UNDER_REVIEW: 0,
      NEED_REVISION: 0,
      APPROVED: 0,
      LOCKED: 0,
    };
    allWorkflowRecords.forEach((r) => {
      map[r.status] = (map[r.status] || 0) + 1;
    });
    return [
      { key: 'LOCKED', label: 'Đã khóa số liệu', value: map.LOCKED, color: '#123B64' },
      { key: 'APPROVED', label: 'Đã xác nhận', value: map.APPROVED, color: '#24966B' },
      { key: 'SUBMITTED', label: 'Đã gửi duyệt', value: map.SUBMITTED, color: '#1976D2' },
      { key: 'UNDER_REVIEW', label: 'Đang kiểm tra', value: map.UNDER_REVIEW, color: '#4B8ED6' },
      { key: 'NEED_REVISION', label: 'Yêu cầu bổ sung', value: map.NEED_REVISION, color: '#D5A443' },
      { key: 'DRAFT', label: 'Bản nháp', value: map.DRAFT, color: '#B4C4D6' },
    ];
  }, [allWorkflowRecords]);

  const approvedOrLocked = allWorkflowRecords.filter((r) =>
    ['APPROVED', 'LOCKED'].includes(r.status)
  ).length;
  const approvedPct =
    allWorkflowRecords.length > 0
      ? Math.round((approvedOrLocked / allWorkflowRecords.length) * 100)
      : 0;

  const donViById = useMemo(() => {
    const m = new Map<string, (typeof db.DON_VI)[number]>();
    db.DON_VI.forEach((d) => m.set(d.donViId, d));
    return m;
  }, [db.DON_VI]);

  const activeTcByLienDoiId = useMemo(() => {
    const m = new Map<string, (typeof db.TO_CHUC_DOI)[number]>();
    db.TO_CHUC_DOI.forEach((r) => {
      if (r.recordStatus === 'ACTIVE' && matchesRecordSchoolYear(r.schoolYear, db.schoolYear)) {
        m.set(r.lienDoiId, r);
      }
    });
    return m;
  }, [db.TO_CHUC_DOI, db.schoolYear]);

  const missingDataLDs = useMemo(
    () =>
      scopedLienDois.filter((ld) => {
        const tc = activeTcByLienDoiId.get(ld.lienDoiId);
        return !tc || tc.status === 'DRAFT' || tc.status === 'NEED_REVISION';
      }),
    [scopedLienDois, activeTcByLienDoiId]
  );

  const heading =
    level === 'CITY'
      ? 'Tổng quan công tác Đội Thành phố Cần Thơ'
      : level === 'DISTRICT'
      ? 'Tổng quan Hội đồng Đội xã, phường'
      : 'Tổng quan Liên đội';

  const subtitle =
    level === 'CITY'
      ? `Tổng hợp trực tiếp tử số/mẫu số toàn thành phố · Năm học ${db.schoolYear}`
      : level === 'DISTRICT'
      ? `Phạm vi quản lý các Liên đội thuộc xã/phường được giao · Năm học ${db.schoolYear}`
      : `Theo dõi tiến độ nhập liệu, trạng thái duyệt và điểm mô phỏng của Liên đội · Năm học ${db.schoolYear}`;

  return (
    <div className="space-y-6">
      {/* Scope & Header Toolbar */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl lg:text-2xl font-bold text-[#123B64] tracking-tight">{heading}</h2>
          <p className="text-sm text-[#475B70] mt-1">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {level === 'DISTRICT' && (
            <select
              value={effectiveDonViId || ''}
              onChange={(e) => setSelectedDonViId(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-[#DCE5F0] rounded-lg text-[#123B64] focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
            >
              {allowedDonVis.map((dv) => (
                <option key={dv.donViId} value={dv.donViId}>
                  {dv.tenDonVi}
                </option>
              ))}
              {allowedDonVis.length === 0 && <option value="">Không có xã/phường trong phạm vi</option>}
            </select>
          )}
          {level === 'SCHOOL' && (
            <select
              value={effectiveLienDoiId || ''}
              onChange={(e) => setSelectedLienDoiId(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-[#DCE5F0] rounded-lg text-[#123B64] focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
            >
              {allowedLienDois.map((ld) => (
                <option key={ld.lienDoiId} value={ld.lienDoiId}>
                  {ld.tenLienDoi}
                </option>
              ))}
            </select>
          )}
          <button
            onClick={() => onNavigate('scoring')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Xem bảng điểm 08 chỉ số
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Transparency notice */}
      <div className="bg-[#EAF3FC] border border-[#C8DDF3] rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[13px] text-[#123B64]">
        <span>
          <strong>Lưu ý minh bạch dữ liệu:</strong> Môi trường xem trước sử dụng dữ liệu giả lập kiểm thử (không chứa thông tin trẻ em thật). Ngưỡng xếp loại thi đua chưa được áp dụng do chờ Hội đồng Đội thành phố cung cấp.
        </span>
        <button
          onClick={() => onNavigate('apps-script')}
          className="font-semibold text-[#1565C0] hover:underline whitespace-nowrap shrink-0 cursor-pointer text-left"
        >
          Xem danh sách chờ xác nhận
        </button>
      </div>

      {/* 4 KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiMetric
          label="Điểm tính thử (quy đổi thang 100)"
          value={`${score.finalScore100.toFixed(1)}`}
          sub={`Đạt ${score.totalAchievedPoints.toFixed(2)} / ${score.totalApplicableMaxPoints} điểm áp dụng`}
          tone="navy"
        />
        <KpiMetric
          label="Tổng số thiếu nhi"
          value={totalChildren.toLocaleString('vi-VN')}
          sub={`${totalDoiVien.toLocaleString('vi-VN')} đội viên · ${totalNhiDong.toLocaleString('vi-VN')} nhi đồng`}
          tone="blue"
        />
        <KpiMetric
          label="Hồ sơ đã xác nhận / khóa"
          value={`${approvedPct}%`}
          sub={`${approvedOrLocked} / ${allWorkflowRecords.length} bản ghi nghiệp vụ`}
          tone="green"
        />
        <KpiMetric
          label="Tiêu chí chưa đủ dữ liệu"
          value={score.noDataCriteriaCount}
          sub={`${score.excludedCriteriaCount} loại trừ N/A · ${score.pendingConfirmationCount} chờ tài liệu nguồn`}
          tone="gold"
        />
      </div>

      {/* Main Analytics Split */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-stretch">
        <div className="xl:col-span-2 bg-white border border-[#DCE5F0] rounded-lg p-5 flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
            <div>
              <h3 className="text-base font-semibold text-[#123B64]">Tiến độ 08 chỉ số đánh giá (tổng 100 điểm)</h3>
              <p className="text-[13px] text-[#475B70]">Tính gộp tổng tử số ÷ tổng mẫu số toàn phạm vi (không trung bình cộng Liên đội)</p>
            </div>
            <span className="text-xs font-mono tabular-nums text-[#475B70]">Chế độ: Tính thử (DRY_RUN)</span>
          </div>
          <div className="flex-1 flex items-end">
            <IndicatorBarChart indicators={score.indicators} />
          </div>
        </div>

        <div className="bg-white border border-[#DCE5F0] rounded-lg p-5 flex flex-col">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-[#123B64]">Phân bổ trạng thái báo cáo</h3>
            <p className="text-[13px] text-[#475B70]">Quy trình 06 trạng thái từ nháp đến khóa số liệu</p>
          </div>
          <div className="flex-1 flex items-center">
            <WorkflowDonutChart counts={statusCounts} />
          </div>
        </div>
      </div>

      {/* Operational Tables: Units status & Missing Data */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 bg-white border border-[#DCE5F0] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DCE5F0] flex items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[#123B64]">Tiến độ Liên đội trong phạm vi</h3>
              <p className="text-[13px] text-[#475B70]">Hiển thị trạng thái báo cáo Tổ chức Đội kỳ HK I</p>
            </div>
            <button
              onClick={() => onNavigate('to-chuc-doi')}
              className="text-[13px] font-medium text-[#1565C0] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Mở phân hệ nhập liệu
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F5F8FC] text-[#475B70] text-[13px] font-semibold">
                <tr>
                  <th className="text-left px-4 py-3">Liên đội</th>
                  <th className="text-left px-4 py-3">Xã / Phường</th>
                  <th className="text-right px-4 py-3">Thiếu nhi</th>
                  <th className="text-right px-4 py-3">Chi đội mạnh</th>
                  <th className="text-left px-4 py-3">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAF0F7]">
                {scopedLienDois.map((ld) => {
                  const dv = donViById.get(ld.donViId);
                  const tc = activeTcByLienDoiId.get(ld.lienDoiId);
                  return (
                    <tr key={ld.lienDoiId} className="hover:bg-[#F8FBFF]">
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#12263A]">{ld.tenLienDoi}</div>
                        <div className="text-xs text-[#576B80] font-mono mt-0.5">{ld.maLienDoi} · {ld.giaoVienTPT}</div>
                      </td>
                      <td className="px-4 py-3 text-[#475B70] whitespace-nowrap">{dv?.tenDonVi || '—'}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{ld.tongSoThieuNhi.toLocaleString('vi-VN')}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {tc ? `${tc.soChiDoiManh}/${tc.soChiDoi}` : 'Chưa cập nhật'}
                      </td>
                      <td className="px-4 py-3">
                        {tc ? <WorkflowStatusText status={tc.status} /> : <span className="text-[13px] text-[#B45309]">Chưa cập nhật</span>}
                      </td>
                    </tr>
                  );
                })}
                {scopedLienDois.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-sm text-[#475B70]">
                      Không có Liên đội nào thuộc phạm vi tài khoản hiện tại.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-[#DCE5F0] rounded-lg p-5 flex flex-col">
          <h3 className="text-base font-semibold text-[#123B64] mb-1">Cần đôn đốc & lưu ý</h3>
          <p className="text-[13px] text-[#475B70] mb-4">Không có dữ liệu không đồng nghĩa với không thực hiện</p>

          <div className="space-y-3 flex-1">
            {missingDataLDs.length > 0 ? (
              missingDataLDs.map((ld) => {
                const tc = activeTcByLienDoiId.get(ld.lienDoiId);
                return (
                  <div key={ld.lienDoiId} className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-[#92400E]">{ld.tenLienDoi}</div>
                        <div className="text-[13px] text-[#78350F] mt-0.5">
                          {tc?.status === 'NEED_REVISION'
                            ? `Yêu cầu bổ sung: ${tc.reviewNote || 'Cần chỉnh sửa theo nhận xét cấp trên.'}`
                            : tc?.status === 'DRAFT'
                            ? 'Bản ghi đang ở trạng thái Nháp, chưa gửi duyệt.'
                            : 'Chưa cập nhật báo cáo kỳ HK I.'}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="p-3 bg-[#ECFDF5] border border-[#A7F3D0] rounded-lg flex items-start gap-2 text-[13px] text-[#065F46]">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Tất cả Liên đội trong phạm vi đã gửi báo cáo Tổ chức Đội kỳ HK I.</span>
              </div>
            )}

            <div className="pt-3 border-t border-[#EAF0F7] space-y-2">
              <button
                onClick={() => onNavigate('reports')}
                className="w-full inline-flex items-center justify-between px-3 py-2 text-[13px] font-medium text-[#123B64] bg-[#F5F8FC] hover:bg-[#EAF3FC] rounded-lg border border-[#DCE5F0] transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#1976D2]" /> Tạo báo cáo sơ kết / tổng kết
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => onNavigate('san-choi')}
                className="w-full inline-flex items-center justify-between px-3 py-2 text-[13px] font-medium text-[#123B64] bg-[#F5F8FC] hover:bg-[#EAF3FC] rounded-lg border border-[#DCE5F0] transition-colors cursor-pointer"
              >
                <span>Kiểm tra lọc trùng sân chơi TW (2.2)</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
