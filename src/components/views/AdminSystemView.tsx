import React, { useMemo, useState } from 'react';
import { UserPlus, Download, Upload, RotateCcw, Shield, Pencil, Trash2, KeyRound, Search, Users, CloudUpload, RefreshCw, AlertTriangle } from 'lucide-react';
import { ROLE_LABELS } from '../../data/criteriaConfig';
import { DatabaseState, RoleCode, UserAccount } from '../../types/schema';
import {
  OWNER_SUPER_ADMIN_EMAIL,
  canDeleteUser,
  canManageAdmins,
  canManageBackup,
  canManageUsers,
  canRestoreBackup,
  isAdminRoles,
} from '../../services/authService';
import { BUSINESS_TABLES, isValidAcademicYearPair } from '../../services/firebaseSync';
import { DEFAULT_SCHOOL_PASSWORD, isWardAccount, normalizeUsername } from '../../services/schoolAccounts';
import { downloadTextFile } from '../../services/exportService';
import { Modal } from '../SharedUI';

const IS_PRODUCTION_ENV = Boolean(
  (import.meta as unknown as { env?: { PROD?: boolean; VITE_APP_ENV?: string } }).env?.PROD ||
    (import.meta as unknown as { env?: { PROD?: boolean; VITE_APP_ENV?: string } }).env?.VITE_APP_ENV ===
      'production'
);

export function AdminSystemView({
  tab,
  db,
  user,
  cloudMode = 'LOCAL',
  cloudBusy = false,
  cloudProgress = '',
  onSyncCatalogToCloud,
  onProvisionCloudAccounts,
  onRefreshFromCloud,
  onConnectGoogle,
  onAddUser,
  onUpdateUser,
  onDeleteUser,
  onToggleUserActive,
  onProvisionSchoolAccounts,
  onProvisionWardAccounts,
  onResetPassword,
  onRestoreJson,
  onResetDemo,
  onNotify,
}: {
  tab: 'users' | 'audit' | 'backup';
  db: DatabaseState;
  user: UserAccount;
  cloudMode?: 'CLOUD' | 'LOCAL';
  cloudBusy?: boolean;
  cloudProgress?: string;
  onSyncCatalogToCloud?: () => void;
  onProvisionCloudAccounts?: (scope: 'CITY_STAFF' | 'WARDS' | 'SCHOOLS') => void;
  onRefreshFromCloud?: () => void;
  onConnectGoogle?: () => void;
  onAddUser: (u: Omit<UserAccount, 'userId' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateUser: (userId: string, u: Omit<UserAccount, 'userId' | 'createdAt' | 'updatedAt'>) => void;
  onDeleteUser: (userId: string) => void;
  onToggleUserActive: (userId: string) => void;
  onProvisionSchoolAccounts: () => void;
  onProvisionWardAccounts?: () => void;
  onResetPassword: (userId: string, newPassword: string) => void;
  onRestoreJson: (jsonText: string, options?: { syncToCloud?: boolean }) => void;
  onResetDemo?: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserAccount | null>(null);
  const [resetTarget, setResetTarget] = useState<UserAccount | null>(null);
  const [newResetPassword, setNewResetPassword] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [position, setPosition] = useState('');
  const [selectedRoles, setSelectedRoles] = useState<RoleCode[]>(['SCHOOL_ADMIN']);
  const [selectedDonViIds, setSelectedDonViIds] = useState<string[]>([]);
  const [selectedLienDoiIds, setSelectedLienDoiIds] = useState<string[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'ALL' | 'STAFF' | 'WARD' | 'SCHOOL'>('ALL');
  const [userPage, setUserPage] = useState(1);
  const [auditFilter, setAuditFilter] = useState('');
  const [restorePreview, setRestorePreview] = useState<{
    fileName: string;
    rawJson: string;
    schoolYear: string;
    donViCount: number;
    lienDoiCount: number;
    usersCount: number;
    businessRecordsCount: number;
    reportsCount: number;
    scoringRunsCount: number;
  } | null>(null);
  const [restoreSyncCloud, setRestoreSyncCloud] = useState<boolean>(cloudMode === 'CLOUD');
  const [restoreConfirmText, setRestoreConfirmText] = useState('');

  const donViMap = useMemo(() => {
    const m = new Map<string, string>();
    db.DON_VI.forEach((d) => m.set(d.donViId, d.tenDonVi));
    return m;
  }, [db.DON_VI]);

  function openCreateModal() {
    setEditingUserId(null);
    setUsername('');
    setEmail('');
    setFullName('');
    setPosition('');
    setSelectedRoles(canManageAdmins(user) ? ['CITY_ADMIN'] : ['SCHOOL_ADMIN']);
    setSelectedDonViIds([]);
    setSelectedLienDoiIds([]);
    setModalOpen(true);
  }

  function openEditModal(target: UserAccount) {
    setEditingUserId(target.userId);
    setUsername(target.username || '');
    setEmail(target.email || '');
    setFullName(target.fullName || '');
    setPosition(target.position || '');
    setSelectedRoles([...target.roles]);
    setSelectedDonViIds([...(target.donViIds || [])]);
    setSelectedLienDoiIds([...(target.lienDoiIds || [])]);
    setModalOpen(true);
  }

  function handleExportUsersCsv() {
    const accountRows = db.USERS.filter((u) => Boolean(u.username));
    const header = ['Phan loai', 'Ten dang nhap', 'Ten don vi / Lien doi', 'Xa/Phuong', 'Email Google', 'Trang thai', 'Tinh trang mat khau'];
    const escCsv = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
    const lines = [
      header.map(escCsv).join(','),
      ...accountRows.map((u) => {
        const dvName = u.donViIds.map((id) => donViMap.get(id) || id).join('; ');
        const groupLabel = isWardAccount(u)
          ? 'Xa/Phuong'
          : u.roles.includes('SCHOOL_ADMIN') && !isAdminRoles(u.roles)
            ? 'Lien doi'
            : 'Quan tri / Can bo';
        return [
          groupLabel,
          u.username || '',
          u.fullName,
          dvName,
          u.email || '',
          u.active ? 'Hoat dong' : 'Da khoa',
          u.mustChangePassword ? 'Can doi mat khau mac dinh' : 'Da doi mat khau',
        ]
          .map(escCsv)
          .join(',');
      }),
    ];
    downloadTextFile('danh_sach_tai_khoan_cantho.csv', '\uFEFF' + lines.join('\n'), 'text/csv;charset=utf-8');
    onNotify('success', `Đã xuất ${accountRows.length} tài khoản (gồm Xã/Phường & Liên đội) ra CSV (không xuất mật khẩu thô).`);
  }

  if (tab === 'users') {
    const allowed = canManageUsers(user);
    const isOwner = canManageAdmins(user);
    const isSelectedAdmin = isAdminRoles(selectedRoles);
    const isSelectedSchoolOnly =
      selectedRoles.includes('SCHOOL_ADMIN') && !isSelectedAdmin;

    const isSchoolRow = (u: UserAccount) =>
      u.roles.includes('SCHOOL_ADMIN') && !isAdminRoles(u.roles) && !isWardAccount(u) && Boolean(u.username);
    const wardCount = db.USERS.filter(isWardAccount).length;
    const schoolCount = db.USERS.filter(isSchoolRow).length;
    const staffCount = db.USERS.length - schoolCount - wardCount;

    const q = userSearch.trim().toLowerCase();
    const filteredUsers = db.USERS.filter((u) => {
      if (userFilter === 'STAFF' && (isSchoolRow(u) || isWardAccount(u))) return false;
      if (userFilter === 'WARD' && !isWardAccount(u)) return false;
      if (userFilter === 'SCHOOL' && !isSchoolRow(u)) return false;
      if (!q) return true;
      const dvNames = u.donViIds.map((id) => donViMap.get(id) || id).join(' ').toLowerCase();
      return (
        (u.username || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        u.fullName.toLowerCase().includes(q) ||
        dvNames.includes(q)
      );
    });

    const pageSize = 25;
    const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
    const safePage = Math.min(userPage, totalPages);
    const pagedUsers = filteredUsers.slice((safePage - 1) * pageSize, safePage * pageSize);

    return (
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[#123B64]">18. Quản lý người dùng &amp; phân quyền RBAC</h2>
            <p className="text-sm text-[#475B70] mt-1">
              Đã tạo <strong className="text-[#123B64]">{wardCount}</strong> tài khoản Xã/Phường (<span className="font-mono font-semibold">CT-loạitên</span>, VD: <span className="font-mono">CT-xatruongxuan</span>) và <strong className="text-[#123B64]">{schoolCount}</strong> tài khoản Liên đội. Chỉ <span className="font-mono font-semibold">{OWNER_SUPER_ADMIN_EMAIL}</span> được thêm/xóa quản trị viên.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {allowed && (
              <>
                {onProvisionWardAccounts && (
                  <button
                    onClick={onProvisionWardAccounts}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium text-[#123B64] bg-[#EAF3FC] hover:bg-[#D7E8F9] border border-[#C8DDF3] rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <Users className="w-4 h-4" /> Đồng bộ 103 X/P
                  </button>
                )}
                <button
                  onClick={onProvisionSchoolAccounts}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium text-[#123B64] bg-[#EAF3FC] hover:bg-[#D7E8F9] border border-[#C8DDF3] rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Users className="w-4 h-4" /> Đồng bộ 239 LĐ
                </button>
                <button
                  onClick={handleExportUsersCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium text-[#123B64] bg-white hover:bg-[#F5F8FC] border border-[#DCE5F0] rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-4 h-4" /> Xuất CSV
                </button>
                <button
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <UserPlus className="w-4 h-4" /> Thêm người dùng
                </button>
              </>
            )}
          </div>
        </div>

        <div className="bg-[#EAF3FC] border border-[#C8DDF3] rounded-lg px-4 py-2.5 text-[13px] text-[#123B64] space-y-1">
          <div>
            <strong>Quy tắc bảo mật:</strong>{' '}
            {isOwner
              ? `Bạn đang đăng nhập với quyền Chủ sở hữu (${user.email}) — được toàn quyền thêm, cập nhật hoặc xóa quản trị viên.`
              : `Bạn đang đăng nhập vai trò ${user.roles.map((r) => ROLE_LABELS[r]).join(', ')} — chỉ chủ sở hữu (${OWNER_SUPER_ADMIN_EMAIL}) được thêm hoặc xóa quản trị viên.`}
          </div>
          <div className="text-[#3A5A7A]">
            {cloudMode === 'CLOUD'
              ? 'Phiên làm việc đang kết nối trực tiếp Cloud Firestore & Firebase Auth. Dữ liệu và mật khẩu đổi mới áp dụng đồng bộ trên mọi thiết bị.'
              : 'Đang mở chế độ dữ liệu cục bộ. Chủ sở hữu đăng nhập bằng Google để đồng bộ danh mục và kích hoạt tài khoản Cloud cho toàn bộ đơn vị.'}
          </div>
        </div>

        {isOwner && onSyncCatalogToCloud && onProvisionCloudAccounts && onRefreshFromCloud && (
          <div className="bg-white border border-[#DCE5F0] rounded-lg px-4 py-3.5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#123B64]">Đồng bộ Cloud Firestore &amp; Firebase Auth</h3>
                <p className="text-[13px] text-[#475B70] mt-0.5">
                  Chạy theo thứ tự: (1) Đồng bộ danh mục &amp; dữ liệu → (2) Quản trị &amp; Cán bộ → (3) 103 Xã/Phường → (4) 239 Liên đội.
                </p>
              </div>
              <button
                disabled={cloudBusy || cloudMode !== 'CLOUD'}
                onClick={onRefreshFromCloud}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-[#123B64] bg-white hover:bg-[#F5F8FC] border border-[#DCE5F0] rounded-lg cursor-pointer disabled:opacity-50 self-start sm:self-auto whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${cloudBusy ? 'animate-spin' : ''}`} />
                Tải lại từ Cloud
              </button>
            </div>
            {cloudMode !== 'CLOUD' && onConnectGoogle && (
              <div className="bg-[#FFFBEB] border border-[#FCD34D] rounded-lg px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="text-[13px] text-[#92400E]">
                  Bạn đang đăng nhập bằng mật khẩu cục bộ nên 3 nút Cloud đang tạm khóa. Hãy kết nối Google (<strong>{OWNER_SUPER_ADMIN_EMAIL}</strong>) để mở khóa ngay.
                </div>
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={onConnectGoogle}
                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-[13px] font-semibold text-[#123B64] bg-white hover:bg-[#F5F8FC] border border-[#C8DDF3] rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap self-start sm:self-auto"
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                  </svg>
                  Kết nối Google ngay
                </button>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                disabled={cloudBusy || cloudMode !== 'CLOUD'}
                onClick={onSyncCatalogToCloud}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-medium text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <CloudUpload className="w-4 h-4" />
                1. Đồng bộ danh mục &amp; dữ liệu lên Cloud
              </button>
              <button
                disabled={cloudBusy || cloudMode !== 'CLOUD'}
                onClick={() => onProvisionCloudAccounts('CITY_STAFF')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-medium text-[#123B64] bg-[#EAF3FC] hover:bg-[#D7E8F9] border border-[#C8DDF3] rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Shield className="w-4 h-4" />
                2. Kích hoạt Quản trị &amp; Cán bộ
              </button>
              <button
                disabled={cloudBusy || cloudMode !== 'CLOUD'}
                onClick={() => onProvisionCloudAccounts('WARDS')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-medium text-[#123B64] bg-[#EAF3FC] hover:bg-[#D7E8F9] border border-[#C8DDF3] rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Users className="w-4 h-4" />
                3. Kích hoạt 103 Xã/Phường
              </button>
              <button
                disabled={cloudBusy || cloudMode !== 'CLOUD'}
                onClick={() => onProvisionCloudAccounts('SCHOOLS')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-medium text-[#123B64] bg-[#EAF3FC] hover:bg-[#D7E8F9] border border-[#C8DDF3] rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Users className="w-4 h-4" />
                4. Kích hoạt 239 Liên đội
              </button>
            </div>
            {cloudProgress && (
              <div className="text-[13px] font-medium text-[#1565C0] bg-[#F5F8FC] border border-[#DCE5F0] rounded-md px-3 py-2">
                {cloudProgress}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-lg border border-[#DCE5F0] bg-white p-1 text-[13px]">
            {[
              { id: 'ALL' as const, label: `Tất cả (${db.USERS.length})` },
              { id: 'STAFF' as const, label: `Quản trị & Cán bộ (${staffCount})` },
              { id: 'WARD' as const, label: `Xã/Phường (${wardCount})` },
              { id: 'SCHOOL' as const, label: `Liên đội (${schoolCount})` },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  setUserFilter(item.id);
                  setUserPage(1);
                }}
                className={`px-3 py-1.5 rounded-md font-medium cursor-pointer whitespace-nowrap ${
                  userFilter === item.id ? 'bg-[#123B64] text-white' : 'text-[#475B70] hover:bg-[#F5F8FC]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-[#576B80] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={userSearch}
              onChange={(e) => {
                setUserSearch(e.target.value);
                setUserPage(1);
              }}
              placeholder="Tìm CT-xa..., nk-th..., trường, xã/phường..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#DCE5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
            />
          </div>
        </div>

        <div className="bg-white border border-[#DCE5F0] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F5F8FC] text-[#475B70] text-[13px] font-semibold">
                <tr>
                  <th className="px-4 py-3 text-left">Họ tên / Tài khoản</th>
                  <th className="px-4 py-3 text-left">Tên đăng nhập</th>
                  <th className="px-4 py-3 text-left">Vai trò</th>
                  <th className="px-4 py-3 text-left">Phạm vi</th>
                  <th className="px-4 py-3 text-left">Trạng thái</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAF0F7]">
                {pagedUsers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-[#475B70]">
                      Không tìm thấy tài khoản phù hợp.
                    </td>
                  </tr>
                ) : (
                  pagedUsers.map((u) => {
                    const isRowOwner = (u.email || '').trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL;
                    const targetIsAdmin = isAdminRoles(u.roles);
                    const canEditRow =
                      allowed && (isOwner || (!targetIsAdmin && !isRowOwner));
                    const canToggleRow =
                      allowed && !isRowOwner && u.userId !== user.userId && (isOwner || !targetIsAdmin);
                    const canRemoveRow = canDeleteUser(user, u);
                    const canResetPwd =
                      allowed && Boolean(u.username) && !isRowOwner && (isOwner || !targetIsAdmin);

                    return (
                      <tr key={u.userId} className="hover:bg-[#F8FBFF]">
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#12263A]">
                            {u.fullName}
                            {isRowOwner && (
                              <span className="ml-2 text-xs font-semibold text-[#123B64]">(Chủ sở hữu)</span>
                            )}
                          </div>
                          <div className="text-xs font-mono text-[#576B80] mt-0.5">
                            {u.email ? u.email : 'Chưa gắn Gmail'}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {u.username ? (
                            <div>
                              <div className="text-[13px] font-mono font-semibold text-[#123B64]">{u.username}</div>
                              <div className={`text-xs mt-0.5 ${u.mustChangePassword ? 'text-[#B45309]' : 'text-[#1B7A56]'}`}>
                                {u.mustChangePassword ? 'Mật khẩu mặc định' : 'Đã đổi mật khẩu'}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[13px] text-[#576B80]">Google OAuth</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[13px] text-[#123B64]">
                          {u.roles.map((r) => ROLE_LABELS[r] || r).join(' · ')}
                        </td>
                        <td className="px-4 py-3 text-[13px] text-[#475B70]">
                          {u.roles.some((r) => ['SUPER_ADMIN', 'CITY_ADMIN', 'AUDITOR'].includes(r))
                            ? 'Toàn Thành phố Cần Thơ'
                            : [
                                u.donViIds.length > 0
                                  ? u.donViIds.map((id) => donViMap.get(id) || id).join(', ')
                                  : '',
                                u.lienDoiIds.length > 0 ? `(${u.lienDoiIds.join(', ')})` : '',
                              ]
                                .filter(Boolean)
                                .join(' ') || 'Chưa gán'}
                        </td>
                        <td className="px-4 py-3 text-[13px] font-medium">
                          <span className={u.active ? 'text-[#1B7A56]' : 'text-[#C93B3B]'}>
                            {u.active ? 'Hoạt động' : 'Đã khóa'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-2.5">
                          {canResetPwd && (
                            <button
                              onClick={() => {
                                setResetTarget(u);
                                setNewResetPassword(DEFAULT_SCHOOL_PASSWORD);
                              }}
                              className="inline-flex items-center gap-1 text-[13px] text-[#B45309] hover:underline cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" /> Đặt lại MK
                            </button>
                          )}
                          {canEditRow && (
                            <button
                              onClick={() => openEditModal(u)}
                              className="inline-flex items-center gap-1 text-[13px] text-[#123B64] hover:underline cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" /> Sửa
                            </button>
                          )}
                          {canToggleRow && (
                            <button
                              onClick={() => onToggleUserActive(u.userId)}
                              className="text-[13px] text-[#1565C0] hover:underline cursor-pointer"
                            >
                              {u.active ? 'Khóa' : 'Mở khóa'}
                            </button>
                          )}
                          {canRemoveRow && (
                            <button
                              onClick={() => setDeleteTarget(u)}
                              className="inline-flex items-center gap-1 text-[13px] text-[#C93B3B] hover:underline cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Xóa
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="px-4 py-2.5 border-t border-[#EAF0F7] flex items-center justify-between text-[13px] text-[#475B70]">
              <span>
                Hiển thị {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredUsers.length)} / {filteredUsers.length} tài khoản
              </span>
              <div className="flex items-center gap-2">
                <button
                  disabled={safePage <= 1}
                  onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 border border-[#DCE5F0] rounded disabled:opacity-40 cursor-pointer"
                >
                  Trước
                </button>
                <span className="font-medium text-[#123B64]">
                  Trang {safePage}/{totalPages}
                </span>
                <button
                  disabled={safePage >= totalPages}
                  onClick={() => setUserPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 border border-[#DCE5F0] rounded disabled:opacity-40 cursor-pointer"
                >
                  Sau
                </button>
              </div>
            </div>
          )}
        </div>

        <Modal
          open={modalOpen}
          title={editingUserId ? 'Cập nhật tài khoản người dùng' : 'Thêm tài khoản / quản trị viên'}
          onClose={() => setModalOpen(false)}
          maxWidth="max-w-lg"
        >
          <div className="space-y-3.5 text-sm">
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">
                Tên đăng nhập {isSelectedSchoolOnly ? '(không dấu, VD: nk-thninhkieu)' : '(tùy chọn)'}
              </label>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={Boolean(editingUserId && email.trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL)}
                placeholder="VD: nk-thninhkieu"
                className="w-full px-3 py-2 text-sm font-mono border border-[#DCE5F0] rounded-lg disabled:bg-[#F5F8FC]"
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">
                Email Google {isSelectedAdmin || Boolean(normalizeUsername(username)) ? '(không bắt buộc)' : '*'}
              </label>
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={Boolean(editingUserId && email.trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL)}
                placeholder={isSelectedAdmin ? 'Để trống nếu quản trị viên chưa gắn Gmail' : 'canbo@cantho.edu.vn'}
                className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg disabled:bg-[#F5F8FC]"
              />
              {isSelectedAdmin && (
                <p className="text-xs text-[#576B80] mt-1 leading-relaxed">
                  Lưu ý: Tài khoản quản trị viên chưa gắn Gmail vẫn lưu và cập nhật bình thường. Trên Google Apps Script chính thức, tài khoản cần có Gmail nếu muốn đăng nhập trực tiếp qua Google OAuth.
                </p>
              )}
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">Họ và tên *</label>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg" />
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">Chức vụ</label>
              <input value={position} onChange={(e) => setPosition(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg" />
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1.5">Vai trò (có thể chọn nhiều)</label>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(ROLE_LABELS) as RoleCode[]).map((role) => {
                  const lockedAdminRole =
                    (role === 'SUPER_ADMIN' || role === 'CITY_ADMIN') && !isOwner;
                  const lockOwnerSelfRole =
                    Boolean(editingUserId && email.trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL && role === 'SUPER_ADMIN');
                  return (
                    <label
                      key={role}
                      className={`flex items-center gap-2 text-[13px] ${lockedAdminRole || lockOwnerSelfRole ? 'text-[#576B80]' : 'text-[#12263A] cursor-pointer'}`}
                    >
                      <input
                        type="checkbox"
                        disabled={lockedAdminRole || lockOwnerSelfRole}
                        checked={selectedRoles.includes(role)}
                        onChange={(e) =>
                          setSelectedRoles((prev) =>
                            e.target.checked ? [...prev, role] : prev.filter((x) => x !== role)
                          )
                        }
                      />
                      <span>{ROLE_LABELS[role]}</span>
                    </label>
                  );
                })}
              </div>
              {!isOwner && (
                <p className="text-xs text-[#B45309] mt-1">
                  Chỉ {OWNER_SUPER_ADMIN_EMAIL} mới được cấp vai trò SUPER_ADMIN hoặc CITY_ADMIN.
                </p>
              )}
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">Phạm vi xã/phường (cho DISTRICT_ADMIN)</label>
              <select
                multiple
                value={selectedDonViIds}
                onChange={(e) => setSelectedDonViIds(Array.from(e.target.selectedOptions, (o) => o.value))}
                className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg h-24"
              >
                {db.DON_VI.filter((d) => d.loaiDonVi !== 'THANH_PHO').map((d) => (
                  <option key={d.donViId} value={d.donViId}>{d.tenDonVi}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#475B70] mb-1">Phạm vi Liên đội (cho SCHOOL_ADMIN)</label>
              <select
                multiple
                value={selectedLienDoiIds}
                onChange={(e) => setSelectedLienDoiIds(Array.from(e.target.selectedOptions, (o) => o.value))}
                className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg h-24"
              >
                {db.LIEN_DOI.map((l) => (
                  <option key={l.lienDoiId} value={l.lienDoiId}>{l.tenLienDoi}</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-[#DCE5F0]">
              <button onClick={() => setModalOpen(false)} className="px-4 py-2 text-[13px] border border-[#DCE5F0] rounded-lg cursor-pointer">Hủy</button>
              <button
                onClick={() => {
                  const cleanEmail = email.trim().toLowerCase();
                  const cleanUsername = normalizeUsername(username);
                  if (!fullName.trim() || selectedRoles.length === 0) {
                    onNotify('error', 'Vui lòng nhập Họ tên và chọn ít nhất 1 vai trò.');
                    return;
                  }
                  if (cleanUsername && !/^[a-zA-Z0-9._-]{3,50}$/.test(cleanUsername)) {
                    onNotify('error', 'Tên đăng nhập chỉ gồm chữ không dấu, số, dấu gạch ngang/chấm (3–50 ký tự).');
                    return;
                  }
                  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
                    onNotify('error', 'Email đã nhập không đúng định dạng.');
                    return;
                  }
                  if (!isSelectedAdmin && !cleanEmail && !cleanUsername) {
                    onNotify('error', 'Cần nhập Email Google hoặc Tên đăng nhập cho tài khoản.');
                    return;
                  }
                  const existingUser = editingUserId ? db.USERS.find((x) => x.userId === editingUserId) : null;
                  const payload = {
                    username: cleanUsername || undefined,
                    email: cleanEmail,
                    fullName: fullName.trim(),
                    position: position.trim() || (isSelectedAdmin ? 'Quản trị viên' : 'Cán bộ'),
                    roles: selectedRoles,
                    donViIds: selectedDonViIds,
                    lienDoiIds: selectedLienDoiIds,
                    active: existingUser ? existingUser.active : true,
                    passwordSalt: existingUser?.passwordSalt,
                    passwordHash: existingUser?.passwordHash,
                    mustChangePassword: existingUser?.mustChangePassword,
                  };
                  if (editingUserId) {
                    onUpdateUser(editingUserId, payload);
                  } else {
                    onAddUser(payload);
                  }
                  setModalOpen(false);
                  setEditingUserId(null);
                  setUsername('');
                  setEmail('');
                  setFullName('');
                  setPosition('');
                }}
                className="px-4 py-2 text-[13px] font-medium text-white bg-[#123B64] rounded-lg cursor-pointer"
              >
                {editingUserId ? 'Cập nhật tài khoản' : 'Lưu tài khoản'}
              </button>
            </div>
          </div>
        </Modal>

        <Modal
          open={Boolean(resetTarget)}
          title="Đặt lại mật khẩu tài khoản Liên đội"
          onClose={() => setResetTarget(null)}
          maxWidth="max-w-md"
        >
          {resetTarget && (
            <div className="space-y-4 text-sm">
              <p className="text-[#12263A] leading-relaxed">
                Đặt lại mật khẩu cho <strong>{resetTarget.fullName}</strong> (
                <span className="font-mono font-semibold">{resetTarget.username}</span>). Mật khẩu sẽ được băm SHA-256 kèm salt và đánh dấu yêu cầu đổi mật khẩu khi đăng nhập.
              </p>
              <div>
                <label className="block text-[13px] font-medium text-[#475B70] mb-1">Mật khẩu mới (tối thiểu 8 ký tự)</label>
                <input
                  type="password"
                  value={newResetPassword}
                  onChange={(e) => setNewResetPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#DCE5F0]">
                <button
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 text-[13px] border border-[#DCE5F0] rounded-lg cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  onClick={() => {
                    if (newResetPassword.length < 8) {
                      onNotify('error', 'Mật khẩu mới phải có ít nhất 8 ký tự.');
                      return;
                    }
                    onResetPassword(resetTarget.userId, newResetPassword);
                    setResetTarget(null);
                    setNewResetPassword('');
                  }}
                  className="px-4 py-2 text-[13px] font-medium text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-lg cursor-pointer"
                >
                  Xác nhận đặt lại
                </button>
              </div>
            </div>
          )}
        </Modal>

        <Modal
          open={Boolean(deleteTarget)}
          title="Xác nhận xóa tài khoản"
          onClose={() => setDeleteTarget(null)}
          maxWidth="max-w-md"
        >
          {deleteTarget && (
            <div className="space-y-4 text-sm">
              <p className="text-[#12263A] leading-relaxed">
                Bạn có chắc muốn xóa tài khoản <strong>{deleteTarget.fullName}</strong> (
                <span className="font-mono">{deleteTarget.email || 'Chưa gắn Gmail'}</span> —{' '}
                {deleteTarget.roles.map((r) => ROLE_LABELS[r] || r).join(', ')}) khỏi hệ thống? Thao tác này sẽ được ghi vào nhật ký <code>AUDIT_LOG</code>.
              </p>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#DCE5F0]">
                <button
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 text-[13px] border border-[#DCE5F0] rounded-lg cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  onClick={() => {
                    onDeleteUser(deleteTarget.userId);
                    setDeleteTarget(null);
                  }}
                  className="px-4 py-2 text-[13px] font-medium text-white bg-[#C93B3B] hover:bg-[#A82C2C] rounded-lg cursor-pointer"
                >
                  Xóa tài khoản
                </button>
              </div>
            </div>
          )}
        </Modal>
      </div>
    );
  }

  if (tab === 'audit') {
    const filtered = db.AUDIT_LOG.slice()
      .reverse()
      .filter((l) => !auditFilter || JSON.stringify(l).toLowerCase().includes(auditFilter.toLowerCase()));

    return (
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[#123B64]">19. Nhật ký hệ thống (AUDIT_LOG)</h2>
            <p className="text-sm text-[#475B70] mt-1">Cơ chế chỉ ghi nối thêm (append-only): lưu người sửa, thời điểm, hành động, nội dung thay đổi và lý do mở khóa/yêu cầu bổ sung.</p>
          </div>
          <input
            value={auditFilter}
            onChange={(e) => setAuditFilter(e.target.value)}
            placeholder="Lọc email, hành động, mã bản ghi..."
            className="px-3 py-2 text-sm bg-white border border-[#DCE5F0] rounded-lg w-64"
          />
        </div>
        <div className="bg-white border border-[#DCE5F0] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F5F8FC] text-[#475B70] text-[13px] font-semibold">
                <tr>
                  <th className="px-4 py-3 text-left">Thời gian</th>
                  <th className="px-4 py-3 text-left">Tài khoản / Vai trò</th>
                  <th className="px-4 py-3 text-left">Hành động</th>
                  <th className="px-4 py-3 text-left">Bảng / Mã</th>
                  <th className="px-4 py-3 text-left">Nội dung / Lý do</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAF0F7]">
                {filtered.map((l) => (
                  <tr key={l.logId} className="hover:bg-[#F8FBFF]">
                    <td className="px-4 py-3 font-mono text-[13px] text-[#475B70] whitespace-nowrap">
                      {new Date(l.timestamp).toLocaleString('vi-VN')}
                    </td>
                    <td className="px-4 py-3 text-[13px]">
                      <div className="font-mono text-[#12263A]">{l.userEmail}</div>
                      <div className="text-xs text-[#576B80] mt-0.5">{l.userRole}</div>
                    </td>
                    <td className="px-4 py-3 text-[13px] font-semibold text-[#123B64] whitespace-nowrap">{l.action}</td>
                    <td className="px-4 py-3 font-mono text-[13px] text-[#475B70] whitespace-nowrap">
                      {l.tableName} · {l.recordId}
                    </td>
                    <td className="px-4 py-3 text-sm text-[#12263A]">
                      <div>{l.summary}</div>
                      {l.reason && <div className="text-[13px] text-[#B45309] mt-0.5">Lý do: {l.reason}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // tab === 'backup'
  function handleSelectRestoreFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!canRestoreBackup(user)) {
      onNotify('error', 'Chỉ Quản trị hệ thống (SUPER_ADMIN) mới được phục hồi dữ liệu.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rawJson = String(reader.result || '');
      try {
        const parsed = JSON.parse(rawJson) as Partial<DatabaseState>;
        if (!Array.isArray(parsed.DON_VI) || !Array.isArray(parsed.LIEN_DOI) || !Array.isArray(parsed.USERS)) {
          throw new Error('Thiếu bảng danh mục bắt buộc (DON_VI, LIEN_DOI hoặc USERS).');
        }
        const businessRecordsCount = BUSINESS_TABLES.reduce((sum, tbl) => {
          const arr = parsed[tbl as keyof DatabaseState];
          return sum + (Array.isArray(arr) ? arr.length : 0);
        }, 0);
        const sy =
          parsed.schoolYear && isValidAcademicYearPair(parsed.schoolYear)
            ? parsed.schoolYear.trim()
            : db.schoolYear;
        setRestorePreview({
          fileName: file.name,
          rawJson,
          schoolYear: sy,
          donViCount: parsed.DON_VI.length,
          lienDoiCount: parsed.LIEN_DOI.length,
          usersCount: parsed.USERS.length,
          businessRecordsCount,
          reportsCount: Array.isArray(parsed.BAO_CAO) ? parsed.BAO_CAO.length : 0,
          scoringRunsCount: Array.isArray(parsed.CHAM_DIEM) ? parsed.CHAM_DIEM.length : 0,
        });
        setRestoreSyncCloud(cloudMode === 'CLOUD');
        setRestoreConfirmText('');
      } catch (err) {
        onNotify(
          'error',
          `Tệp JSON sao lưu không hợp lệ: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    };
    reader.readAsText(file);
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-[#123B64]">20. Sao lưu &amp; phục hồi dữ liệu</h2>
        <p className="text-sm text-[#475B70] mt-1">
          Xuất bản sao lưu JSON toàn bộ hệ thống (danh mục 103 xã/phường, 239 Liên đội, 10 bảng nghiệp vụ, cấu hình N/A theo năm học và nhật ký kiểm toán) hoặc phục hồi có xác nhận kèm đồng bộ trực tiếp lên Cloud Firestore.
        </p>
      </div>

      {cloudProgress && (
        <div className="text-[13px] font-medium text-[#1565C0] bg-[#EAF3FC] border border-[#C8DDF3] rounded-lg px-4 py-2.5 flex items-center gap-2">
          <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>{cloudProgress}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-[#DCE5F0] rounded-lg p-5 space-y-3">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#123B64]">
            <Download className="w-4 h-4 text-[#1976D2]" /> Sao lưu toàn bộ JSON
          </div>
          <p className="text-[13px] text-[#475B70] leading-relaxed">
            Xuất snapshot dữ liệu năm học <strong className="font-mono">{db.schoolYear}</strong> kèm cấu hình miễn trừ N/A và nhật ký kiểm toán.
          </p>
          <button
            onClick={() => {
              if (!canManageBackup(user)) {
                onNotify('error', 'Chỉ CITY_ADMIN hoặc SUPER_ADMIN được sao lưu dữ liệu.');
                return;
              }
              const stamp = new Date().toISOString().slice(0, 10);
              downloadTextFile(
                `Backup_CanThoDoiTNTP_${db.schoolYear}_${stamp}.json`,
                JSON.stringify(db, null, 2),
                'application/json'
              );
              onNotify('success', 'Đã tải xuống bản sao lưu JSON thành công.');
            }}
            className="w-full px-4 py-2 text-[13px] font-medium text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-lg cursor-pointer"
          >
            Tải xuống bản sao lưu
          </button>
        </div>

        <div className="bg-white border border-[#DCE5F0] rounded-lg p-5 space-y-3">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#123B64]">
            <Upload className="w-4 h-4 text-[#1B7A56]" /> Phục hồi từ tệp JSON
          </div>
          <p className="text-[13px] text-[#475B70] leading-relaxed">
            Chỉ tài khoản SUPER_ADMIN được phép phục hồi. Yêu cầu xác nhận rõ ràng trước khi ghi đè và hỗ trợ đồng bộ thẳng lên Cloud Firestore.
          </p>
          <label
            className={`block w-full text-center px-4 py-2 text-[13px] font-medium rounded-lg border border-[#DCE5F0] ${
              canRestoreBackup(user) && !cloudBusy
                ? 'bg-[#EAF3FC] text-[#123B64] cursor-pointer hover:bg-[#D6E8FA]'
                : 'bg-[#F5F8FC] text-[#576B80] cursor-not-allowed'
            }`}
          >
            {cloudBusy ? 'Đang đồng bộ phục hồi...' : 'Chọn tệp sao lưu (.json)'}
            <input
              type="file"
              accept=".json"
              disabled={!canRestoreBackup(user) || cloudBusy}
              className="hidden"
              onChange={handleSelectRestoreFile}
            />
          </label>
        </div>

        {!IS_PRODUCTION_ENV && onResetDemo ? (
          <div className="bg-white border border-[#DCE5F0] rounded-lg p-5 space-y-3">
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#123B64]">
              <RotateCcw className="w-4 h-4 text-[#B45309]" /> Khôi phục danh mục gốc (Dev)
            </div>
            <p className="text-[13px] text-[#475B70] leading-relaxed">
              Chỉ hiển thị trên môi trường phát triển (Development). Tự động ẩn và khóa hoàn toàn trên Production.
            </p>
            <button
              onClick={onResetDemo}
              className="w-full px-4 py-2 text-[13px] font-medium text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] hover:bg-[#FEF3C7] rounded-lg cursor-pointer"
            >
              Đặt lại dữ liệu giả lập
            </button>
          </div>
        ) : (
          <div className="bg-white border border-[#DCE5F0] rounded-lg p-5 space-y-3">
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#123B64]">
              <Shield className="w-4 h-4 text-[#1B7A56]" /> Bảo vệ dữ liệu Production
            </div>
            <p className="text-[13px] text-[#475B70] leading-relaxed">
              Chức năng đặt lại dữ liệu giả lập đã được <strong>khóa hoàn toàn</strong> trên môi trường Production. Dữ liệu Cloud Firestore được bảo vệ bởi PITR (7 ngày) và Scheduled Backups.
            </p>
            <div className="w-full px-3 py-2 text-center text-xs font-semibold text-[#1E7E5A] bg-[#ECFDF5] border border-[#A7F3D0] rounded-lg">
              Chế độ an toàn Production đang bật
            </div>
          </div>
        )}
      </div>

      <div className="bg-white border border-[#DCE5F0] rounded-lg p-5 flex items-start gap-3 text-[13px] text-[#475B70]">
        <Shield className="w-4 h-4 text-[#123B64] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-semibold text-[#123B64]">
            Thống kê dung lượng cơ sở dữ liệu hiện tại (Năm học {db.schoolYear})
          </div>
          <div className="font-mono tabular-nums flex flex-wrap gap-x-4 gap-y-1">
            <span>DON_VI: {db.DON_VI.length}</span>
            <span>LIEN_DOI: {db.LIEN_DOI.length}</span>
            <span>TO_CHUC_DOI: {db.TO_CHUC_DOI.length}</span>
            <span>HOAT_DONG: {db.HOAT_DONG.length}</span>
            <span>THAM_GIA_SC: {db.THAM_GIA_SAN_CHOI.length}</span>
            <span>REN_LUYEN: {db.REN_LUYEN.length}</span>
            <span>HO_TRO: {db.HO_TRO.length}</span>
            <span>BAO_CAO: {db.BAO_CAO.length}</span>
            <span>AUDIT_LOG: {db.AUDIT_LOG.length}</span>
          </div>
        </div>
      </div>

      {/* Modal xác nhận phục hồi JSON & đồng bộ Cloud Firestore */}
      <Modal
        open={Boolean(restorePreview)}
        title="Xác nhận phục hồi cơ sở dữ liệu từ tệp sao lưu JSON"
        subtitle="Thao tác này sẽ ghi đè dữ liệu hiện tại bằng nội dung từ tệp sao lưu."
        onClose={() => setRestorePreview(null)}
        maxWidth="max-w-lg"
      >
        {restorePreview && (
          <div className="space-y-4 text-sm">
            <div className="bg-[#FFFBEB] border border-[#FCD34D] rounded-lg p-3.5 flex items-start gap-2.5 text-[13px] text-[#92400E]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>Cảnh báo quan trọng:</strong> Vui lòng kiểm tra kỹ thông tin bản sao lưu bên dưới và tải xuống một bản sao lưu hiện tại trước khi xác nhận ghi đè.
              </div>
            </div>

            <div className="bg-[#F8FBFF] border border-[#DCE5F0] rounded-lg p-3.5 space-y-1.5 text-[13px] text-[#12263A]">
              <div>
                <strong>Tệp đã chọn:</strong> <span className="font-mono">{restorePreview.fileName}</span>
              </div>
              <div>
                <strong>Năm học trong tệp:</strong>{' '}
                <span className="font-mono font-semibold text-[#123B64]">{restorePreview.schoolYear}</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 pt-1 font-mono text-xs text-[#475B70]">
                <span>Đơn vị: {restorePreview.donViCount}</span>
                <span>Liên đội: {restorePreview.lienDoiCount}</span>
                <span>Tài khoản: {restorePreview.usersCount}</span>
                <span>Bản ghi nghiệp vụ: {restorePreview.businessRecordsCount}</span>
                <span>Báo cáo: {restorePreview.reportsCount}</span>
                <span>Bảng điểm: {restorePreview.scoringRunsCount}</span>
              </div>
            </div>

            {cloudMode === 'CLOUD' ? (
              <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[#C8DDF3] bg-[#EAF3FC] cursor-pointer text-[13px]">
                <input
                  type="checkbox"
                  checked={restoreSyncCloud}
                  onChange={(e) => setRestoreSyncCloud(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#123B64]"
                />
                <div className="text-[#123B64]">
                  <div className="font-semibold">Đồng bộ dữ liệu phục hồi lên Cloud Firestore</div>
                  <div className="text-xs text-[#3A5A7A] mt-0.5 leading-relaxed">
                    Tự động đẩy toàn bộ danh mục, cấu hình N/A theo năm học và các bản ghi trong tệp JSON lên Cloud Firestore để áp dụng cho mọi thiết bị.
                  </div>
                </div>
              </label>
            ) : (
              <div className="p-3 rounded-lg border border-[#DCE5F0] bg-[#F5F8FC] text-[13px] text-[#475B70]">
                Phiên hiện tại đang ở <strong>chế độ cục bộ (LOCAL)</strong>. Nếu muốn đẩy dữ liệu phục hồi lên Cloud Firestore, hãy đăng nhập Google bằng tài khoản Chủ sở hữu (<span className="font-mono">{OWNER_SUPER_ADMIN_EMAIL}</span>) trước khi phục hồi.
              </div>
            )}

            <div>
              <label className="block text-[13px] font-medium text-[#12263A] mb-1">
                Nhập cụm từ <code className="px-1.5 py-0.5 bg-[#F1F5F9] rounded font-bold text-[#C93B3B]">PHUC HOI</code> để mở khóa nút xác nhận:
              </label>
              <input
                type="text"
                value={restoreConfirmText}
                onChange={(e) => setRestoreConfirmText(e.target.value)}
                placeholder="Nhập chính xác: PHUC HOI"
                className="w-full px-3 py-2 text-sm font-mono border border-[#DCE5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#DCE5F0]">
              <button
                type="button"
                onClick={() => setRestorePreview(null)}
                className="px-4 py-2 text-[13px] border border-[#DCE5F0] rounded-lg cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={restoreConfirmText.trim().toUpperCase() !== 'PHUC HOI' || cloudBusy}
                onClick={() => {
                  const payload = restorePreview.rawJson;
                  const syncCloud = cloudMode === 'CLOUD' && restoreSyncCloud;
                  setRestorePreview(null);
                  setRestoreConfirmText('');
                  onRestoreJson(payload, { syncToCloud: syncCloud });
                }}
                className="px-4 py-2 text-[13px] font-semibold text-white bg-[#C93B3B] hover:bg-[#A82C2C] disabled:opacity-45 disabled:cursor-not-allowed rounded-lg cursor-pointer"
              >
                Xác nhận phục hồi dữ liệu
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
