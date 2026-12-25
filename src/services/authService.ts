import { RoleCode, UserAccount } from '../types/schema';

function resolveOwnerEmail(): string {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const fromVite = metaEnv?.VITE_OWNER_SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  if (fromVite) return fromVite;
  const proc = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process;
  const fromNode = proc?.env?.VITE_OWNER_SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  if (fromNode) return fromNode;
  return 'phu.tanan59@gmail.com';
}

export const OWNER_SUPER_ADMIN_EMAIL = resolveOwnerEmail();

function normEmail(email?: string): string {
  return String(email || '').trim().toLowerCase();
}

export function isOwnerAdmin(user: UserAccount): boolean {
  return Boolean(user && user.active && normEmail(user.email) === OWNER_SUPER_ADMIN_EMAIL);
}

export function isAdminRoles(roles: RoleCode[]): boolean {
  return Array.isArray(roles) && roles.some((r) => r === 'SUPER_ADMIN' || r === 'CITY_ADMIN');
}

export function canManageAdmins(user: UserAccount): boolean {
  return isOwnerAdmin(user);
}

export function canDeleteUser(actor: UserAccount, target: UserAccount): boolean {
  if (!actor || !actor.active || !target) return false;
  if (normEmail(target.email) === OWNER_SUPER_ADMIN_EMAIL) return false;
  if (actor.userId === target.userId) return false;
  if (isAdminRoles(target.roles)) {
    return isOwnerAdmin(actor);
  }
  return isOwnerAdmin(actor) || hasRole(actor, ['SUPER_ADMIN', 'CITY_ADMIN']);
}

export function hasRole(user: UserAccount, roles: RoleCode[]): boolean {
  return user.active && user.roles.some((r) => roles.includes(r));
}

export function isCityLevel(user: UserAccount): boolean {
  return hasRole(user, ['SUPER_ADMIN', 'CITY_ADMIN']);
}

export function canReadAllCity(user: UserAccount): boolean {
  return hasRole(user, ['SUPER_ADMIN', 'CITY_ADMIN', 'AUDITOR']);
}

export function canAccessDonVi(user: UserAccount, donViId: string): boolean {
  if (!user.active) return false;
  if (canReadAllCity(user)) return true;
  if (hasRole(user, ['DISTRICT_ADMIN'])) {
    return user.donViIds.includes(donViId);
  }
  return false;
}

export function canAccessLienDoi(
  user: UserAccount,
  lienDoiId: string,
  donViId: string
): boolean {
  if (!user.active) return false;
  if (canReadAllCity(user)) return true;
  if (hasRole(user, ['DISTRICT_ADMIN']) && user.donViIds.includes(donViId)) {
    return true;
  }
  if (hasRole(user, ['SCHOOL_ADMIN']) && user.lienDoiIds.includes(lienDoiId)) {
    return true;
  }
  return false;
}

export function isSchoolAccountUser(user: UserAccount): boolean {
  return (
    Boolean(user && user.active) &&
    hasRole(user, ['SCHOOL_ADMIN']) &&
    !hasRole(user, ['SUPER_ADMIN', 'CITY_ADMIN', 'DISTRICT_ADMIN', 'AUDITOR']) &&
    Array.isArray(user.lienDoiIds) &&
    user.lienDoiIds.length > 0
  );
}

/**
 * Chỉ khi tài khoản Liên đội (SCHOOL_ADMIN) đang đăng nhập mới có quyền điền/sửa
 * số liệu của chính Liên đội mình — và CHỈ Liên đội mình.
 * Quản trị viên cấp TP, xã/phường và cán bộ kiểm tra chỉ xem, duyệt, khóa hoặc xuất báo cáo.
 */
export function canWriteLienDoi(
  user: UserAccount,
  lienDoiId: string,
  _donViId: string
): boolean {
  if (!isSchoolAccountUser(user)) return false;
  return Boolean(lienDoiId) && user.lienDoiIds.includes(lienDoiId);
}

export function canReviewOrApprove(user: UserAccount, donViId?: string): boolean {
  if (!user.active) return false;
  if (hasRole(user, ['SUPER_ADMIN', 'CITY_ADMIN'])) return true;
  if (hasRole(user, ['DISTRICT_ADMIN']) && donViId && user.donViIds.includes(donViId)) {
    return true;
  }
  return false;
}

export function canLockOrUnlock(user: UserAccount): boolean {
  return hasRole(user, ['SUPER_ADMIN', 'CITY_ADMIN']);
}

export function canConfirmNA(user: UserAccount): boolean {
  return hasRole(user, ['SUPER_ADMIN', 'CITY_ADMIN']);
}

export function canManageUsers(user: UserAccount): boolean {
  return hasRole(user, ['SUPER_ADMIN', 'CITY_ADMIN']);
}

export function canManageBackup(user: UserAccount): boolean {
  return hasRole(user, ['SUPER_ADMIN', 'CITY_ADMIN']);
}

export function canRestoreBackup(user: UserAccount): boolean {
  return hasRole(user, ['SUPER_ADMIN']);
}

export function canCommentAsAuditor(user: UserAccount): boolean {
  return hasRole(user, ['SUPER_ADMIN', 'CITY_ADMIN', 'DISTRICT_ADMIN', 'AUDITOR']);
}

export function filterByScope<T extends { donViId?: string; lienDoiId?: string }>(
  user: UserAccount,
  items: T[],
  lienDoiToDonViMap: Record<string, string>
): T[] {
  if (!user.active) return [];
  if (canReadAllCity(user)) return items;
  return items.filter((item) => {
    const ldId = item.lienDoiId || '';
    const dvId = item.donViId || (ldId ? lienDoiToDonViMap[ldId] : '') || '';
    if (ldId) return canAccessLienDoi(user, ldId, dvId);
    if (dvId) return canAccessDonVi(user, dvId);
    return false;
  });
}

export function assertWritePermission(
  user: UserAccount,
  lienDoiId: string,
  donViId: string
): { allowed: boolean; message?: string } {
  if (!user.active) {
    return { allowed: false, message: 'Tài khoản đang bị tạm khóa.' };
  }
  if (!canWriteLienDoi(user, lienDoiId, donViId)) {
    const label = user.username || user.email || user.fullName;
    return {
      allowed: false,
      message: `Chỉ khi tài khoản Liên đội đăng nhập mới có quyền điền/sửa số liệu của đúng Liên đội mình. Tài khoản ${label} (${user.roles.join(', ')}) không có quyền ghi cho Liên đội ${lienDoiId}.`,
    };
  }
  return { allowed: true };
}
