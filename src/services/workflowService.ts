import { UserAccount, WorkflowStatus } from '../types/schema';
import { canLockOrUnlock, canReviewOrApprove } from './authService';

export const ALLOWED_TRANSITIONS: Record<WorkflowStatus, WorkflowStatus[]> = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['UNDER_REVIEW', 'NEED_REVISION', 'APPROVED'],
  UNDER_REVIEW: ['NEED_REVISION', 'APPROVED'],
  NEED_REVISION: ['DRAFT', 'SUBMITTED'],
  APPROVED: ['LOCKED', 'NEED_REVISION'],
  LOCKED: [], // Chỉ được mở khóa về APPROVED thông qua hàm unlockWithReason có lý do bắt buộc
};

export interface TransitionCheck {
  allowed: boolean;
  message?: string;
}

export function validateWorkflowTransition(
  user: UserAccount,
  currentStatus: WorkflowStatus,
  targetStatus: WorkflowStatus,
  donViId: string,
  note?: string
): TransitionCheck {
  if (currentStatus === 'LOCKED') {
    return {
      allowed: false,
      message: 'Bản ghi đã khóa số liệu (LOCKED). Không được phép chỉnh sửa hoặc chuyển trạng thái khi chưa mở khóa có lý do.',
    };
  }

  if (!ALLOWED_TRANSITIONS[currentStatus].includes(targetStatus)) {
    return {
      allowed: false,
      message: `Không thể chuyển trực tiếp từ trạng thái ${currentStatus} sang ${targetStatus}.`,
    };
  }

  if (['UNDER_REVIEW', 'NEED_REVISION', 'APPROVED'].includes(targetStatus)) {
    if (!canReviewOrApprove(user, donViId)) {
      return {
        allowed: false,
        message: 'Chỉ Hội đồng Đội xã/phường (đúng phạm vi) hoặc Hội đồng Đội thành phố mới được kiểm tra/duyệt báo cáo.',
      };
    }
  }

  if (targetStatus === 'NEED_REVISION' && (!note || note.trim().length < 5)) {
    return {
      allowed: false,
      message: 'Khi yêu cầu bổ sung dữ liệu (NEED_REVISION), bắt buộc nhập nội dung nhận xét tối thiểu 5 ký tự.',
    };
  }

  if (targetStatus === 'LOCKED' && !canLockOrUnlock(user)) {
    return {
      allowed: false,
      message: 'Chỉ Hội đồng Đội thành phố (CITY_ADMIN) hoặc SUPER_ADMIN mới được khóa số liệu.',
    };
  }

  return { allowed: true };
}

export function validateUnlock(
  user: UserAccount,
  currentStatus: WorkflowStatus,
  reason: string
): TransitionCheck {
  if (currentStatus !== 'LOCKED') {
    return { allowed: false, message: 'Bản ghi hiện chưa ở trạng thái khóa (LOCKED).' };
  }
  if (!canLockOrUnlock(user)) {
    return { allowed: false, message: 'Không đủ thẩm quyền mở khóa dữ liệu. Yêu cầu vai trò CITY_ADMIN hoặc SUPER_ADMIN.' };
  }
  if (!reason || reason.trim().length < 10) {
    return { allowed: false, message: 'Mở khóa số liệu bắt buộc phải nhập lý do rõ ràng (tối thiểu 10 ký tự) để lưu nhật ký kiểm tra.' };
  }
  return { allowed: true };
}
