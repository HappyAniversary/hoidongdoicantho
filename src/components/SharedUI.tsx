import React from 'react';
import { X, AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { WORKFLOW_STATUS_LABELS } from '../data/criteriaConfig';
import { WorkflowStatus } from '../types/schema';

export function WorkflowStatusText({ status }: { status: WorkflowStatus }) {
  const styles: Record<WorkflowStatus, string> = {
    DRAFT: 'text-[#475B70]',
    SUBMITTED: 'text-[#1565C0]',
    UNDER_REVIEW: 'text-[#123B64]',
    NEED_REVISION: 'text-[#B45309]',
    APPROVED: 'text-[#1B7A56]',
    LOCKED: 'text-[#123B64] font-semibold',
  };
  return (
    <span className={`text-[13px] font-medium whitespace-nowrap ${styles[status] || 'text-[#475B70]'}`}>
      {WORKFLOW_STATUS_LABELS[status] || status}
    </span>
  );
}

export function KpiMetric({
  label,
  value,
  sub,
  tone = 'navy',
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone?: 'navy' | 'blue' | 'green' | 'gold';
}) {
  const valueColor = {
    navy: 'text-[#123B64]',
    blue: 'text-[#1565C0]',
    green: 'text-[#1B7A56]',
    gold: 'text-[#8A5A00]',
  }[tone];

  return (
    <div className="bg-white border border-[#DCE5F0] rounded-lg p-5 flex flex-col gap-1.5">
      <div className="text-[13px] font-medium text-[#475B70]">{label}</div>
      <div className={`text-2xl lg:text-[28px] font-bold tracking-tight tabular-nums leading-tight ${valueColor}`}>
        {value}
      </div>
      {sub && <div className="text-[13px] text-[#576B80]">{sub}</div>}
    </div>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  maxWidth = 'max-w-2xl',
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D2B4A]/45 backdrop-blur-[1px]">
      <div
        className={`bg-white border border-[#DCE5F0] rounded-xl w-full ${maxWidth} max-h-[90vh] flex flex-col shadow-xl`}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#DCE5F0]">
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-[#123B64]">{title}</h3>
            {subtitle && <p className="text-[13px] text-[#475B70] mt-0.5 leading-relaxed">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-[#475B70] hover:text-[#123B64] hover:bg-[#EAF3FC] rounded-md transition-colors cursor-pointer"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto text-sm text-[#12263A]">{children}</div>
      </div>
    </div>
  );
}

export function FeedbackBanner({
  feedback,
  onDismiss,
}: {
  feedback: { type: 'success' | 'error' | 'info'; message: string } | null;
  onDismiss: () => void;
}) {
  if (!feedback) return null;
  const map = {
    success: {
      bg: 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]',
      icon: CheckCircle2,
    },
    error: {
      bg: 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]',
      icon: AlertCircle,
    },
    info: {
      bg: 'bg-[#EAF3FC] border-[#BFDBFE] text-[#123B64]',
      icon: Info,
    },
  }[feedback.type];
  const Icon = map.icon;
  return (
    <div className={`flex items-start justify-between gap-3 px-4 py-3 rounded-lg border text-sm ${map.bg}`}>
      <div className="flex items-start gap-2.5">
        <Icon className="w-4 h-4 shrink-0 mt-0.5" />
        <span>{feedback.message}</span>
      </div>
      <button onClick={onDismiss} className="opacity-80 hover:opacity-100 cursor-pointer" aria-label="Đóng thông báo">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-12 px-6 text-center bg-white border border-dashed border-[#C5D3E2] rounded-lg">
      <div className="text-base font-semibold text-[#123B64]">{title}</div>
      <p className="text-sm text-[#475B70] mt-1 max-w-md mx-auto leading-relaxed">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
