/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { auth, googleProvider, usernameToAuthEmail } from './firebase';
import {
  BUSINESS_TABLES,
  CloudUserBinding,
  buildAcademicYearOptions,
  changeOwnCloudPassword,
  deleteCloudReport,
  deleteCloudUser,
  fetchCloudDatabaseState,
  fetchCloudDispatchReceipts,
  fetchCloudReportsAndScoring,
  getOrBootstrapUserBinding,
  isValidAcademicYearPair,
  mapFirebaseAuthError,
  markCloudLastLogin,
  normalizeSchoolYear,
  provisionManyCloudUsers,
  provisionSingleCloudUser,
  saveCloudConfirmedNA,
  saveCloudDispatch,
  saveCloudDispatchReceipt,
  saveCloudDonVi,
  saveCloudLienDoi,
  saveCloudRecord,
  saveCloudReport,
  saveCloudScoringRun,
  saveCloudSystemConfig,
  saveCloudUserAndBinding,
  signInWithEmailJitterRetry,
  syncCatalogAndDataToCloud,
  writeCloudAuditLog,
} from './services/firebaseSync';
import {
  LayoutDashboard,
  Building2,
  Users,
  Calendar,
  Activity,
  Trophy,
  Award,
  HeartHandshake,
  ShieldCheck,
  ClipboardCheck,
  Lightbulb,
  FileBarChart2,
  Calculator,
  History,
  DatabaseBackup,
  Code2,
  Menu,
  X,
  UserCircle2,
  LogOut,
  KeyRound,
  Mail,
  Lock,
  PlusCircle,
} from 'lucide-react';
import { ROLE_LABELS } from './data/criteriaConfig';
import { createOfficialDirectoryDatabaseState } from './data/officialDirectory';
import {
  OWNER_SUPER_ADMIN_EMAIL,
  assertWritePermission,
  canConfirmNA,
  canDeleteUser,
  canLockOrUnlock,
  canManageAdmins,
  canManageUsers,
  canRestoreBackup,
  isAdminRoles,
  isCityLevel,
  isSchoolAccountUser,
} from './services/authService';
import { validateUnlock, validateWorkflowTransition } from './services/workflowService';
import {
  AuditLogEntry,
  DatabaseState,
  DonVi,
  LienDoi,
  ReportTypeCode,
  ScoringRunRecord,
  UserAccount,
  VanBanReceipt,
  VanBanRecord,
  WorkflowStatus,
} from './types/schema';
import {
  DEFAULT_SCHOOL_PASSWORD,
  ensureCityAdminAccounts,
  ensureSchoolAccounts,
  ensureStaffAccountCredentials,
  ensureWardAccounts,
  hashPassword,
  isWardAccount,
  makePasswordSalt,
  normalizeUsername,
  verifyPassword,
} from './services/schoolAccounts';
import { FeedbackBanner, Modal } from './components/SharedUI';
import { LoginScreen } from './components/LoginScreen';
import type { DataModuleKey } from './components/views/DataModulesView';
import type { ParsedDirectoryRow } from './components/views/UnitDirectoryPanel';

const loadDashboardsView = () =>
  import('./components/views/DashboardsView').then((m) => ({ default: m.DashboardsView }));
const DashboardsView = React.lazy(loadDashboardsView);
const VanBanView = React.lazy(() =>
  import('./components/views/VanBanView').then((m) => ({ default: m.VanBanView }))
);
const DataModulesView = React.lazy(() =>
  import('./components/views/DataModulesView').then((m) => ({ default: m.DataModulesView }))
);
const UnitDirectoryPanel = React.lazy(() =>
  import('./components/views/UnitDirectoryPanel').then((m) => ({ default: m.UnitDirectoryPanel }))
);
const ScoringView = React.lazy(() =>
  import('./components/views/ScoringView').then((m) => ({ default: m.ScoringView }))
);
const ReportsView = React.lazy(() =>
  import('./components/views/ReportsView').then((m) => ({ default: m.ReportsView }))
);
const AdminSystemView = React.lazy(() =>
  import('./components/views/AdminSystemView').then((m) => ({ default: m.AdminSystemView }))
);
const AppsScriptHubView = React.lazy(() =>
  import('./components/views/AppsScriptHubView').then((m) => ({ default: m.AppsScriptHubView }))
);

const PENDING_UNIT_TAG = '[TU_KHAI_BAO_CHO_DUYET]';

function normalizeUnitKey(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function makeUnitSlug(prefix: string, name: string): string {
  const clean = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '')
    .toUpperCase()
    .slice(0, 10);
  return `${prefix}-${clean || Date.now().toString(36).toUpperCase().slice(-6)}`;
}

const STORAGE_KEY = 'cantho_doitntp_2026_2027_v2_official';
const AUTH_SESSION_KEY = 'cantho_doitntp_auth_session_v1';
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MS = 30_000;
const IS_PRODUCTION_ENV = Boolean(
  (import.meta as unknown as { env?: { PROD?: boolean; VITE_APP_ENV?: string } }).env?.PROD ||
    (import.meta as unknown as { env?: { PROD?: boolean; VITE_APP_ENV?: string } }).env?.VITE_APP_ENV ===
      'production'
);
const DEFAULT_CURRENT_SCHOOL_YEAR = normalizeSchoolYear(
  (import.meta as unknown as { env?: { VITE_CURRENT_SCHOOL_YEAR?: string } }).env?.VITE_CURRENT_SCHOOL_YEAR,
  '2026-2027'
);

function readStoredAuthUserId(): string | null {
  try {
    const raw =
      window.sessionStorage.getItem(AUTH_SESSION_KEY) ||
      window.localStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { userId?: string };
    return typeof parsed?.userId === 'string' && parsed.userId ? parsed.userId : null;
  } catch {
    return null;
  }
}

function saveAuthSession(userId: string, remember: boolean) {
  try {
    const payload = JSON.stringify({ userId, signedInAt: new Date().toISOString() });
    if (remember) {
      window.localStorage.setItem(AUTH_SESSION_KEY, payload);
      window.sessionStorage.removeItem(AUTH_SESSION_KEY);
    } else {
      window.sessionStorage.setItem(AUTH_SESSION_KEY, payload);
      window.localStorage.removeItem(AUTH_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function clearAuthSession() {
  try {
    window.sessionStorage.removeItem(AUTH_SESSION_KEY);
    window.localStorage.removeItem(AUTH_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

function getDefaultNavForUser(user: UserAccount): NavKey {
  if (isSchoolAccountUser(user)) return 'dash-school';
  if (user.roles.includes('DISTRICT_ADMIN') && !isCityLevel(user)) return 'dash-district';
  return 'dash-city';
}

type NavKey =
  | 'dash-city'
  | 'dash-district'
  | 'dash-school'
  | DataModuleKey
  | 'reports'
  | 'scoring'
  | 'van-ban'
  | 'users'
  | 'audit'
  | 'backup'
  | 'apps-script';

interface NavGroup {
  label: string;
  items: Array<{ key: NavKey; label: string; icon: React.ComponentType<{ className?: string }> }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Tổng quan',
    items: [
      { key: 'dash-city', label: 'Dashboard thành phố', icon: LayoutDashboard },
      { key: 'dash-district', label: 'Dashboard xã / phường', icon: LayoutDashboard },
      { key: 'dash-school', label: 'Dashboard Liên đội', icon: LayoutDashboard },
    ],
  },
  {
    label: 'Quản lý nghiệp vụ',
    items: [
      { key: 'van-ban', label: 'Văn bản Xã/Phường', icon: Mail },
      { key: 'don-vi', label: 'Danh mục đơn vị', icon: Building2 },
      { key: 'to-chuc-doi', label: 'Tổ chức Đội', icon: Users },
      { key: 'hoat-dong', label: 'Hoạt động Đội', icon: Calendar },
      { key: 'tham-gia', label: 'Số liệu tham gia', icon: Activity },
      { key: 'san-choi', label: 'Sân chơi Trung ương', icon: Trophy },
      { key: 'ren-luyen', label: 'Rèn luyện đội viên', icon: Award },
      { key: 'ho-tro', label: 'Chăm sóc & hỗ trợ', icon: HeartHandshake },
      { key: 'quyen-bao-ve', label: 'Quyền & bảo vệ trẻ em', icon: ShieldCheck },
      { key: 'kiem-tra', label: 'Kiểm tra & hỗ trợ', icon: ClipboardCheck },
      { key: 'doi-moi', label: 'Đổi mới & sáng tạo', icon: Lightbulb },
    ],
  },
  {
    label: 'Đánh giá & báo cáo',
    items: [
      { key: 'scoring', label: 'Tính điểm 08 chỉ số', icon: Calculator },
      { key: 'reports', label: 'Báo cáo & xuất dữ liệu', icon: FileBarChart2 },
    ],
  },
  {
    label: 'Quản trị & kỹ thuật',
    items: [
      { key: 'users', label: 'Quản lý người dùng', icon: Users },
      { key: 'audit', label: 'Nhật ký hệ thống', icon: History },
      { key: 'backup', label: 'Sao lưu & phục hồi', icon: DatabaseBackup },
      { key: 'apps-script', label: 'Mã nguồn Apps Script', icon: Code2 },
    ],
  },
];

function ensureOwnerUser(state: DatabaseState): DatabaseState {
  const idx = state.USERS.findIndex(
    (u) => (u.email || '').trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL
  );
  if (idx >= 0) {
    const existing = state.USERS[idx];
    const roles = existing.roles.includes('SUPER_ADMIN')
      ? existing.roles
      : (['SUPER_ADMIN', ...existing.roles] as UserAccount['roles']);
    const nextUsers = state.USERS.map((u, i) =>
      i === idx ? { ...u, email: OWNER_SUPER_ADMIN_EMAIL, roles, active: true } : u
    );
    return { ...state, USERS: nextUsers };
  }
  const owner: UserAccount = {
    userId: 'USR-OWNER',
    email: OWNER_SUPER_ADMIN_EMAIL,
    fullName: 'Chủ sở hữu hệ thống (Phú Tân An)',
    position: 'Quản trị viên cấp cao (Chủ sở hữu)',
    roles: ['SUPER_ADMIN'],
    donViIds: ['DV-TPCT'],
    lienDoiIds: [],
    active: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  return {
    ...state,
    USERS: [owner, ...state.USERS],
    activeUserId: state.activeUserId || owner.userId,
  };
}

function loadState(): DatabaseState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DatabaseState;
      if (parsed && Array.isArray(parsed.DON_VI) && Array.isArray(parsed.LIEN_DOI)) {
        const sy = normalizeSchoolYear(parsed.schoolYear, DEFAULT_CURRENT_SCHOOL_YEAR);
        const withOwner = ensureOwnerUser({
          ...parsed,
          schoolYear: sy,
          confirmedNAByYear: {
            ...(parsed.confirmedNAByYear || {}),
            [sy]: parsed.confirmedNA || {},
          },
        });
        const withAdmins = ensureCityAdminAccounts(withOwner.USERS);
        const withWards = ensureWardAccounts(withAdmins.users, withOwner.DON_VI);
        const withSchools = ensureSchoolAccounts(withWards.users, withOwner.DON_VI, withOwner.LIEN_DOI);
        const withCreds = ensureStaffAccountCredentials(withSchools.users);
        return { ...withOwner, VAN_BAN: Array.isArray(withOwner.VAN_BAN) ? withOwner.VAN_BAN : [], USERS: withCreds.users };
      }
    }
  } catch {
    // Fallback to official 103/239 directory dataset
  }
  const initial = ensureOwnerUser(createOfficialDirectoryDatabaseState());
  const sy = normalizeSchoolYear(initial.schoolYear, DEFAULT_CURRENT_SCHOOL_YEAR);
  const withAdmins = ensureCityAdminAccounts(initial.USERS);
  const withWards = ensureWardAccounts(withAdmins.users, initial.DON_VI);
  const withSchools = ensureSchoolAccounts(withWards.users, initial.DON_VI, initial.LIEN_DOI);
  const withCreds = ensureStaffAccountCredentials(withSchools.users);
  return {
    ...initial,
    schoolYear: sy,
    confirmedNAByYear: { [sy]: initial.confirmedNA || {} },
    VAN_BAN: Array.isArray(initial.VAN_BAN) ? initial.VAN_BAN : [],
    USERS: withCreds.users,
  };
}

export default function App() {
  const [db, setDb] = useState<DatabaseState>(loadState);
  const [authUserId, setAuthUserId] = useState<string | null>(() => {
    const stored = readStoredAuthUserId();
    if (!stored) return null;
    const found = db.USERS.find((u) => u.userId === stored && u.active);
    return found ? found.userId : null;
  });
  const [activeNav, setActiveNav] = useState<NavKey>(() => {
    if (!authUserId) return 'dash-city';
    const found = db.USERS.find((u) => u.userId === authUserId && u.active);
    return found ? getDefaultNavForUser(found) : 'dash-city';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [loginError, setLoginError] = useState('');
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [curPassword, setCurPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [googleLoading, setGoogleLoading] = useState(false);
  const [cloudMode, setCloudMode] = useState<'CLOUD' | 'LOCAL'>('LOCAL');
  const [cloudBinding, setCloudBinding] = useState<CloudUserBinding | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudProgress, setCloudProgress] = useState('');
  const [yearModalOpen, setYearModalOpen] = useState(false);
  const [nextAcademicYearInput, setNextAcademicYearInput] = useState('');

  // Ngăn lỗi gọi trùng 2 lần Firestore (Double-Fetch Race) giữa handleLoginSubmit và onAuthStateChanged
  const manualAuthInProgressRef = useRef(false);
  const dbRef = useRef(db);
  dbRef.current = db;
  const loadedReportsYearsRef = useRef<Set<string>>(new Set());

  // Tự động prefetch chunk Dashboard khi người dùng đang gõ tài khoản ở màn hình Đăng nhập
  useEffect(() => {
    if (authUserId) return;
    const timer = window.setTimeout(() => {
      void loadDashboardsView().catch(() => {});
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [authUserId]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (!fbUser || manualAuthInProgressRef.current) return;
      void (async () => {
        try {
          const currentDb = dbRef.current;
          const binding = await getOrBootstrapUserBinding(currentDb.USERS);
          if (!binding || !binding.active) return;
          setCloudBinding(binding);
          setCloudMode('CLOUD');
          const res = await fetchCloudDatabaseState(currentDb, binding, {
            includeReportsAndScoring: false,
          });
          if (res.bootstrapped) {
            setDb(res.state);
          }
          setAuthUserId((prev) => prev || binding.userId);
        } catch {
          // Keep current local state if offline or rules not yet matched
        }
      })();
    });
    return unsubscribe;
  }, []);

  // Lazy-load dữ liệu Báo cáo (`reports`) và Chấm điểm (`scoringRuns`) đúng phạm vi RBAC chỉ khi người dùng mở tab tương ứng
  useEffect(() => {
    if (cloudMode !== 'CLOUD' || !cloudBinding || !auth.currentUser) return;
    if (activeNav !== 'reports' && activeNav !== 'scoring') return;
    const cacheKey = `${cloudBinding.uid}:${db.schoolYear}`;
    if (loadedReportsYearsRef.current.has(cacheKey)) return;
    loadedReportsYearsRef.current.add(cacheKey);
    let cancelled = false;
    void (async () => {
      try {
        const { reports, scoringRuns } = await fetchCloudReportsAndScoring(
          cloudBinding,
          db.schoolYear
        );
        if (cancelled) return;
        setDb((prev) => ({
          ...prev,
          BAO_CAO: [
            ...reports,
            ...prev.BAO_CAO.filter((r) => r.schoolYear && r.schoolYear !== db.schoolYear),
          ],
          CHAM_DIEM: [
            ...scoringRuns,
            ...prev.CHAM_DIEM.filter((r) => r.schoolYear && r.schoolYear !== db.schoolYear),
          ],
        }));
      } catch {
        loadedReportsYearsRef.current.delete(cacheKey);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cloudMode, cloudBinding, activeNav, db.schoolYear]);

  // Debounce ghi localStorage (1.5s + requestIdleCallback + chốt khi đóng tab) tránh nghẽn Main Thread mỗi lần gõ phím
  useEffect(() => {
    let idleHandle: number | null = null;
    const persistNow = () => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(dbRef.current));
      } catch {
        // Ignore quota errors
      }
    };
    const timer = window.setTimeout(() => {
      const ric = (
        window as unknown as {
          requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        }
      ).requestIdleCallback;
      if (typeof ric === 'function') {
        idleHandle = ric(persistNow, { timeout: 2000 });
      } else {
        persistNow();
      }
    }, 1500);

    const handlePageHide = () => persistNow();
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', handlePageHide);
      if (idleHandle !== null) {
        const cic = (window as unknown as { cancelIdleCallback?: (id: number) => void })
          .cancelIdleCallback;
        if (typeof cic === 'function') cic(idleHandle);
      }
    };
  }, [db]);

  const authenticatedUser: UserAccount | null = useMemo(() => {
    if (!authUserId) return null;
    return db.USERS.find((u) => u.userId === authUserId && u.active) || null;
  }, [db.USERS, authUserId]);

  // Nếu tài khoản bị xóa hoặc tạm khóa giữa phiên thì tự động đưa về màn hình đăng nhập
  useEffect(() => {
    if (authUserId && !authenticatedUser) {
      clearAuthSession();
      setAuthUserId(null);
      setLoginError('Tài khoản của bạn đã bị tạm khóa hoặc không còn tồn tại. Vui lòng liên hệ Hội đồng Đội TP Cần Thơ.');
    }
  }, [authUserId, authenticatedUser]);

  const activeUser: UserAccount = authenticatedUser || db.USERS[0];

  const currentSchoolYear = useMemo(() => {
    const cfg = db.CONFIG.find((c) => c.key === 'CURRENT_SCHOOL_YEAR' || c.configId === 'CFG-001');
    return normalizeSchoolYear(cfg?.value, DEFAULT_CURRENT_SCHOOL_YEAR);
  }, [db.CONFIG]);

  const availableSchoolYears = useMemo(() => {
    const discovered: Array<string | undefined> = [
      db.schoolYear,
      ...Object.keys(db.confirmedNAByYear || {}),
      ...db.BAO_CAO.map((r) => r.schoolYear),
      ...db.CHAM_DIEM.map((r) => r.schoolYear),
      ...db.TO_CHUC_DOI.map((r) => r.schoolYear),
    ];
    return buildAcademicYearOptions(currentSchoolYear, discovered);
  }, [currentSchoolYear, db.schoolYear, db.confirmedNAByYear, db.BAO_CAO, db.CHAM_DIEM, db.TO_CHUC_DOI]);

  const isReadOnlyYear = db.schoolYear !== currentSchoolYear;

  function assertEditableSchoolYear(): boolean {
    if (isReadOnlyYear) {
      notify(
        'error',
        `Năm học ${db.schoolYear} đang ở chế độ chỉ đọc (tra cứu lịch sử). Vui lòng chuyển sang Năm học hiện hành (${currentSchoolYear}) để nhập hoặc phê duyệt số liệu.`
      );
      return false;
    }
    return true;
  }

  async function handleSwitchSchoolYear(rawYear: string) {
    if (!isValidAcademicYearPair(rawYear)) {
      notify('error', 'Định dạng Năm học không hợp lệ. Vui lòng chọn theo cặp năm học liên tiếp (VD: 2025-2026, 2026-2027).');
      return;
    }
    const targetYear = rawYear.trim();
    if (targetYear === db.schoolYear) return;

    setDb((prev) => {
      const nextMap = {
        ...(prev.confirmedNAByYear || {}),
        [prev.schoolYear]: prev.confirmedNA || {},
      };
      return {
        ...prev,
        schoolYear: targetYear,
        confirmedNA: nextMap[targetYear] || {},
        confirmedNAByYear: nextMap,
      };
    });

    if (cloudMode === 'CLOUD' && cloudBinding && auth.currentUser) {
      setCloudBusy(true);
      setCloudProgress(`Đang tải dữ liệu Năm học ${targetYear} từ Cloud...`);
      try {
        const snapshotForFetch: DatabaseState = {
          ...db,
          schoolYear: targetYear,
          confirmedNAByYear: {
            ...(db.confirmedNAByYear || {}),
            [db.schoolYear]: db.confirmedNA || {},
          },
        };
        const res = await fetchCloudDatabaseState(snapshotForFetch, cloudBinding, {
          schoolYear: targetYear,
          includeReportsAndScoring: activeNav === 'reports' || activeNav === 'scoring',
        });
        if (res.bootstrapped) {
          if (activeNav === 'reports' || activeNav === 'scoring') {
            loadedReportsYearsRef.current.add(`${cloudBinding.uid}:${targetYear}`);
          }
          setDb(res.state);
        }
      } catch (err) {
        notify(
          'error',
          `Không thể tải dữ liệu Cloud cho năm học ${targetYear}: ${err instanceof Error ? err.message : String(err)}`
        );
      } finally {
        setCloudBusy(false);
        setCloudProgress('');
      }
    }

    notify(
      'info',
      targetYear === currentSchoolYear
        ? `Đã chuyển về Năm học hiện hành ${targetYear} — sẵn sàng nhập liệu và phê duyệt.`
        : `Đang tra cứu Năm học cũ ${targetYear} — tự động bật chế độ Chỉ đọc (Read-only) để bảo toàn số liệu lịch sử.`
    );
  }

  function handleActivateCurrentSchoolYear(newPair: string) {
    if (!isCityLevel(activeUser)) {
      notify('error', 'Chỉ Hội đồng Đội thành phố (CITY_ADMIN / SUPER_ADMIN) được mở hoặc chuyển Năm học hiện hành.');
      return;
    }
    const clean = newPair.trim();
    if (!isValidAcademicYearPair(clean)) {
      notify(
        'error',
        'Năm học của học sinh phải theo định dạng cặp năm liên tiếp YYYY-YYYY (ví dụ: 2025-2026, 2026-2027, 2027-2028).'
      );
      return;
    }
    const now = new Date().toISOString();
    setDb((prev) => {
      const hasCfg = prev.CONFIG.some((c) => c.key === 'CURRENT_SCHOOL_YEAR' || c.configId === 'CFG-001');
      const nextConfigs = hasCfg
        ? prev.CONFIG.map((c) =>
            c.key === 'CURRENT_SCHOOL_YEAR' || c.configId === 'CFG-001'
              ? { ...c, key: 'CURRENT_SCHOOL_YEAR', value: clean, isOfficial: true, updatedBy: activeUser.email || activeUser.userId, updatedAt: now }
              : c
          )
        : [
            {
              configId: 'CFG-001',
              group: 'SCHOOL_YEAR' as const,
              key: 'CURRENT_SCHOOL_YEAR',
              value: clean,
              description: 'Năm học đang hoạt động trên toàn hệ thống',
              isOfficial: true,
              updatedBy: activeUser.email || activeUser.userId,
              updatedAt: now,
            },
            ...prev.CONFIG,
          ];
      const nextMap = {
        ...(prev.confirmedNAByYear || {}),
        [prev.schoolYear]: prev.confirmedNA || {},
      };
      return {
        ...prev,
        CONFIG: nextConfigs,
        schoolYear: clean,
        confirmedNA: nextMap[clean] || {},
        confirmedNAByYear: nextMap,
        AUDIT_LOG: appendAudit(prev, {
          action: 'CONFIG_UPDATE',
          tableName: 'CONFIG',
          recordId: 'CURRENT_SCHOOL_YEAR',
          summary: `Chuyển Năm học hiện hành của toàn hệ thống sang ${clean}`,
        }),
      };
    });
    persistCloud(
      () => saveCloudSystemConfig('CFG-001', 'CURRENT_SCHOOL_YEAR', clean, true),
      `cập nhật năm học hiện hành ${clean}`
    );
    setYearModalOpen(false);
    void handleSwitchSchoolYear(clean);
  }

  function notify(type: 'success' | 'error' | 'info', message: string) {
    setFeedback({ type, message });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function persistCloud(fn: () => Promise<void>, label: string) {
    if (cloudMode !== 'CLOUD' || !auth.currentUser) return;
    void fn().catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      notify('error', `Đồng bộ Cloud (${label}) chưa thành công: ${msg.slice(0, 180)}`);
    });
  }

  function appendAudit(prev: DatabaseState, entry: Omit<AuditLogEntry, 'logId' | 'timestamp' | 'userId' | 'userEmail' | 'userRole'>): AuditLogEntry[] {
    return [
      ...prev.AUDIT_LOG,
      {
        logId: `LOG-${Date.now().toString(36).toUpperCase()}`,
        timestamp: new Date().toISOString(),
        userId: activeUser.userId,
        userEmail: activeUser.email,
        userRole: activeUser.roles[0] || 'SCHOOL_ADMIN',
        ...entry,
      },
    ];
  }

  function handleSaveRecord(tableName: string, record: Record<string, unknown>, mode: 'DRAFT' | 'SUBMITTED') {
    if (!assertEditableSchoolYear()) return;
    const pkMap: Record<string, string> = {
      TO_CHUC_DOI: 'toChucId',
      HOAT_DONG: 'hoatDongId',
      THAM_GIA: 'thamGiaId',
      THAM_GIA_SAN_CHOI: 'thamGiaSCId',
      REN_LUYEN: 'renLuyenId',
      HO_TRO: 'hoTroId',
      QUYEN_TRE_EM: 'quyenTEId',
      BAO_VE_TRE_EM: 'baoVeTEId',
      KIEM_TRA: 'kiemTraId',
      DOI_MOI: 'doiMoiId',
    };
    const pk = pkMap[tableName];
    if (!pk) return;

    const existingList = (db[tableName as keyof DatabaseState] as unknown as Array<Record<string, unknown>>) || [];
    const existingId = record[pk] ? String(record[pk]) : '';
    const existingIdx = existingId ? existingList.findIndex((x) => String(x[pk]) === existingId) : -1;
    const existingRec = existingIdx >= 0 ? existingList[existingIdx] : null;

    if (existingRec) {
      const existingLdId = String(existingRec.lienDoiId || '');
      const existingLd = db.LIEN_DOI.find((l) => l.lienDoiId === existingLdId);
      const existingAuthDvId = existingLd?.donViId || String(existingRec.donViId || '');
      const permExisting = assertWritePermission(activeUser, existingLdId, existingAuthDvId);
      if (!permExisting.allowed) {
        setDb((prev) => ({
          ...prev,
          AUDIT_LOG: appendAudit(prev, {
            action: 'ACCESS_DENIED',
            tableName,
            recordId: existingId,
            summary: permExisting.message || 'Từ chối chỉnh sửa bản ghi ngoài phạm vi.',
          }),
        }));
        notify('error', permExisting.message || 'Không có quyền chỉnh sửa bản ghi này.');
        return;
      }
      if (existingRec.status === 'LOCKED') {
        notify('error', 'Không được phép chỉnh sửa bản ghi đã khóa số liệu (LOCKED).');
        return;
      }
      if (record.lienDoiId && String(record.lienDoiId) !== existingLdId) {
        notify('error', 'Không được phép chuyển quyền sở hữu bản ghi sang Liên đội khác.');
        return;
      }
    }

    const ldId = String(record.lienDoiId || '');
    const targetLd = db.LIEN_DOI.find((l) => l.lienDoiId === ldId);
    const authDvId = targetLd?.donViId || String(record.donViId || '');
    const perm = assertWritePermission(activeUser, ldId, authDvId);
    if (!perm.allowed) {
      setDb((prev) => ({
        ...prev,
        AUDIT_LOG: appendAudit(prev, {
          action: 'ACCESS_DENIED',
          tableName,
          recordId: ldId || '-',
          summary: perm.message || 'Từ chối ghi dữ liệu vượt phạm vi.',
        }),
      }));
      notify('error', perm.message || 'Không có quyền ghi dữ liệu.');
      return;
    }

    const now = new Date().toISOString();
    const id = existingId || `${tableName.slice(0, 3)}-${Date.now().toString(36).toUpperCase()}`;
    const actorIdentity = activeUser.username || activeUser.email || activeUser.userId;
    const nextVersion = existingRec ? Number(existingRec.version || 1) + 1 : 1;
    const savedPayload: Record<string, unknown> = {
      ...record,
      [pk]: id,
      donViId: authDvId,
      schoolYear: db.schoolYear,
      status: mode,
      recordStatus: record.recordStatus || 'ACTIVE',
      createdBy: existingRec ? existingRec.createdBy : actorIdentity,
      createdAt: existingRec ? existingRec.createdAt : now,
      updatedBy: actorIdentity,
      updatedAt: now,
      submittedAt: mode === 'SUBMITTED' ? now : record.submittedAt,
      version: nextVersion,
    };

    setDb((prev) => {
      const list = [...((prev[tableName as keyof DatabaseState] as unknown as Array<Record<string, unknown>>) || [])];
      const idx = existingId ? list.findIndex((x) => String(x[pk]) === existingId) : -1;
      if (idx >= 0) {
        list[idx] = savedPayload;
      } else {
        list.push(savedPayload);
      }
      return {
        ...prev,
        [tableName]: list,
        AUDIT_LOG: appendAudit(prev, {
          action: idx >= 0 ? 'UPDATE' : 'CREATE',
          tableName,
          recordId: id,
          summary: `${idx >= 0 ? 'Cập nhật' : 'Tạo mới'} bản ghi (${mode})`,
        }),
      };
    });

    persistCloud(
      async () => {
        await saveCloudRecord(tableName, savedPayload, db.schoolYear, Boolean(existingRec));
        await writeCloudAuditLog(
          existingRec ? 'UPDATE' : 'CREATE',
          tableName,
          id,
          `${existingRec ? 'Cập nhật' : 'Tạo mới'} bản ghi (${mode})`
        );
      },
      `lưu ${tableName}`
    );

    notify(
      'success',
      mode === 'SUBMITTED'
        ? `Đã gửi báo cáo (${id}) lên cấp trên kiểm tra.`
        : `Đã lưu nháp bản ghi (${id}) vào bảng ${tableName}.`
    );
  }

  function handleTransitionStatus(
    tableName: string,
    idField: string,
    recordId: string,
    donViId: string,
    target: WorkflowStatus,
    note?: string
  ) {
    if (!assertEditableSchoolYear()) return;
    const existingList = (db[tableName as keyof DatabaseState] as unknown as Array<Record<string, unknown>>) || [];
    const current = existingList.find((r) => String(r[idField]) === recordId);
    if (!current) return;

    const ldId = String(current.lienDoiId || '');
    const authDvId = (ldId ? db.LIEN_DOI.find((l) => l.lienDoiId === ldId)?.donViId : undefined) || donViId || String(current.donViId || '');
    const check = validateWorkflowTransition(
      activeUser,
      current.status as WorkflowStatus,
      target,
      authDvId,
      note
    );
    if (!check.allowed) {
      notify('error', check.message || 'Không thể chuyển trạng thái.');
      return;
    }

    const now = new Date().toISOString();
    const updatedPayload: Record<string, unknown> = {
      ...current,
      status: target,
      reviewNote: note || current.reviewNote,
      reviewedBy: ['UNDER_REVIEW', 'NEED_REVISION'].includes(target) ? activeUser.email : current.reviewedBy,
      approvedBy: target === 'APPROVED' ? activeUser.email : current.approvedBy,
      approvedAt: target === 'APPROVED' ? now : current.approvedAt,
      lockedBy: target === 'LOCKED' ? activeUser.email : current.lockedBy,
      lockedAt: target === 'LOCKED' ? now : current.lockedAt,
      updatedBy: activeUser.email,
      updatedAt: now,
      version: Number(current.version || 1) + 1,
    };
    setDb((prev) => {
      const list = [...((prev[tableName as keyof DatabaseState] as unknown as Array<Record<string, unknown>>) || [])];
      const idx = list.findIndex((r) => String(r[idField]) === recordId);
      if (idx < 0) return prev;
      list[idx] = updatedPayload;
      return {
        ...prev,
        [tableName]: list,
        AUDIT_LOG: appendAudit(prev, {
          action: target === 'LOCKED' ? 'LOCK' : target === 'APPROVED' ? 'APPROVE' : target === 'NEED_REVISION' ? 'REQUEST_REVISION' : 'SUBMIT',
          tableName,
          recordId,
          summary: `Chuyển trạng thái ${String(current.status)} → ${target}`,
          reason: note,
        }),
      };
    });
    persistCloud(
      async () => {
        await saveCloudRecord(tableName, updatedPayload, db.schoolYear, true);
        await writeCloudAuditLog(
          target === 'LOCKED' ? 'LOCK' : target === 'APPROVED' ? 'APPROVE' : 'UPDATE',
          tableName,
          recordId,
          `Chuyển trạng thái ${String(current.status)} → ${target}`
        );
      },
      `duyệt ${recordId}`
    );
    notify('success', `Đã chuyển bản ghi ${recordId} sang trạng thái ${target}.`);
  }

  function handleUnlockRecord(tableName: string, idField: string, recordId: string, reason: string) {
    if (!assertEditableSchoolYear()) return;
    const existingList = (db[tableName as keyof DatabaseState] as unknown as Array<Record<string, unknown>>) || [];
    const current = existingList.find((r) => String(r[idField]) === recordId);
    if (!current) return;

    const check = validateUnlock(activeUser, current.status as WorkflowStatus, reason);
    if (!check.allowed) {
      notify('error', check.message || 'Không thể mở khóa.');
      return;
    }

    const now = new Date().toISOString();
    const unlockedPayload: Record<string, unknown> = {
      ...current,
      status: 'APPROVED',
      unlockReason: reason.trim(),
      updatedBy: activeUser.email,
      updatedAt: now,
      version: Number(current.version || 1) + 1,
    };
    setDb((prev) => {
      const list = [...((prev[tableName as keyof DatabaseState] as unknown as Array<Record<string, unknown>>) || [])];
      const idx = list.findIndex((r) => String(r[idField]) === recordId);
      if (idx < 0) return prev;
      list[idx] = unlockedPayload;
      return {
        ...prev,
        [tableName]: list,
        AUDIT_LOG: appendAudit(prev, {
          action: 'UNLOCK',
          tableName,
          recordId,
          summary: 'Mở khóa số liệu đã khóa',
          reason: reason.trim(),
        }),
      };
    });
    persistCloud(
      async () => {
        await saveCloudRecord(tableName, unlockedPayload, db.schoolYear, true);
        await writeCloudAuditLog('UNLOCK', tableName, recordId, `Mở khóa số liệu: ${reason.trim()}`);
      },
      `mở khóa ${recordId}`
    );
    notify('success', `Đã mở khóa bản ghi ${recordId} và ghi nhận lý do vào nhật ký hệ thống.`);
  }

  function handleSaveScoringRun(run: ScoringRunRecord) {
    if (!assertEditableSchoolYear()) return;
    if (run.mode === 'OFFICIAL_LOCKED' && !canLockOrUnlock(activeUser)) {
      notify('error', 'Chỉ Hội đồng Đội thành phố được lưu bản chụp điểm chính thức.');
      return;
    }
    setDb((prev) => ({
      ...prev,
      CHAM_DIEM: [run, ...prev.CHAM_DIEM],
      AUDIT_LOG: appendAudit(prev, {
        action: run.mode === 'OFFICIAL_LOCKED' ? 'SCORE_LOCK' : 'SCORE_DRY_RUN',
        tableName: 'CHAM_DIEM',
        recordId: run.chamDiemId,
        summary: `Chấm điểm ${run.phamVi} (${run.mode}): ${run.finalScore100.toFixed(1)}/100`,
      }),
    }));
    if (canLockOrUnlock(activeUser)) {
      persistCloud(() => saveCloudScoringRun(run), 'lưu bảng điểm');
    }
  }

  function handleToggleNA(code: string, confirmed: boolean, reason: string) {
    if (!assertEditableSchoolYear()) return;
    if (!canConfirmNA(activeUser)) {
      notify('error', 'Chỉ Hội đồng Đội thành phố được xác nhận hoặc hủy N/A theo Mục II.5.');
      return;
    }
    const targetSy = db.schoolYear;
    const nextNA = {
      ...db.confirmedNA,
      [code]: {
        confirmed,
        reason,
        confirmedBy: activeUser.email,
        confirmedAt: new Date().toISOString(),
      },
    };
    setDb((prev) => ({
      ...prev,
      confirmedNA: nextNA,
      confirmedNAByYear: {
        ...(prev.confirmedNAByYear || {}),
        [targetSy]: nextNA,
      },
      AUDIT_LOG: appendAudit(prev, {
        action: 'CONFIG_UPDATE',
        tableName: 'CONFIG',
        recordId: `NA-${targetSy}-${code}`,
        summary: `${confirmed ? 'Xác nhận' : 'Bỏ'} loại trừ N/A tiêu chí ${code} (Năm học ${targetSy})`,
        reason,
      }),
    }));
    persistCloud(() => saveCloudConfirmedNA(nextNA, targetSy), `cập nhật cấu hình N/A năm học ${targetSy}`);
  }

  function handleSaveReport(
    reportType: ReportTypeCode,
    title: string,
    phanAJson: string,
    phanB: string,
    coThieu: boolean,
    source: 'USER' | 'AI_ASSISTED',
    options?: {
      existingReportId?: string;
      status?: WorkflowStatus;
      phamVi?: 'LIEN_DOI' | 'XA_PHUONG' | 'THANH_PHO';
      donViId?: string;
      lienDoiId?: string;
      ghiChuThieuDuLieu?: string;
    }
  ): string | void {
    if (!assertEditableSchoolYear()) return;
    const now = new Date().toISOString();
    const targetScope = options?.phamVi || 'THANH_PHO';
    const actorIdentity = activeUser.email || activeUser.username || activeUser.userId;

    // Tự động gắn donViId cha khi lưu báo cáo cấp Liên đội để cấp Xã/Phường tra cứu & xét duyệt được
    const resolvedDonViId =
      options?.donViId ||
      (targetScope === 'LIEN_DOI' && options?.lienDoiId
        ? db.LIEN_DOI.find((l) => l.lienDoiId === options.lienDoiId)?.donViId
        : undefined);

    const existing = options?.existingReportId
      ? db.BAO_CAO.find((r) => r.baoCaoId === options.existingReportId)
      : undefined;

    if (existing) {
      if ((existing.status === 'APPROVED' || existing.status === 'LOCKED') && !isCityLevel(activeUser)) {
        notify('error', 'Báo cáo đã được xác nhận / khóa, không thể ghi đè. Hãy lưu thành bản mới.');
        return;
      }
      const nextStatus: WorkflowStatus = options?.status || existing.status || 'DRAFT';
      const updatedReport = {
        ...existing,
        loaiBaoCao: reportType,
        tieuDe: title,
        phamVi: existing.phamVi,
        donViId: resolvedDonViId || existing.donViId,
        lienDoiId: options?.lienDoiId || existing.lienDoiId,
        phanASoLieuJson: phanAJson,
        phanBThuyetMinh: phanB,
        nguonDuThao: source,
        coThieuDuLieu: coThieu,
        ghiChuThieuDuLieu: options?.ghiChuThieuDuLieu,
        status: nextStatus,
        submittedAt: nextStatus === 'SUBMITTED' ? now : existing.submittedAt,
        updatedBy: actorIdentity,
        updatedAt: now,
        version: Number(existing.version || 1) + 1,
      };
      setDb((prev) => ({
        ...prev,
        BAO_CAO: prev.BAO_CAO.map((r) => (r.baoCaoId === existing.baoCaoId ? updatedReport : r)),
        AUDIT_LOG: appendAudit(prev, {
          action: nextStatus === 'SUBMITTED' ? 'SUBMIT' : 'UPDATE',
          tableName: 'BAO_CAO',
          recordId: existing.baoCaoId,
          summary: `Cập nhật báo cáo ${existing.baoCaoId} (${reportType} — ${nextStatus})`,
        }),
      }));
      persistCloud(() => saveCloudReport(updatedReport, true), 'cập nhật báo cáo');
      return existing.baoCaoId;
    }

    const id = `BC-${Date.now().toString(36).toUpperCase()}`;
    const initialStatus: WorkflowStatus = options?.status || 'DRAFT';
    const newReport = {
      baoCaoId: id,
      loaiBaoCao: reportType,
      tieuDe: title,
      schoolYear: db.schoolYear,
      phamVi: targetScope,
      donViId: resolvedDonViId,
      lienDoiId: options?.lienDoiId,
      phanASoLieuJson: phanAJson,
      phanBThuyetMinh: phanB,
      nguonDuThao: source,
      coThieuDuLieu: coThieu,
      ghiChuThieuDuLieu: options?.ghiChuThieuDuLieu,
      status: initialStatus,
      recordStatus: 'ACTIVE' as const,
      createdBy: actorIdentity,
      createdAt: now,
      submittedAt: initialStatus === 'SUBMITTED' ? now : undefined,
      updatedBy: actorIdentity,
      updatedAt: now,
      version: 1,
    };
    setDb((prev) => ({
      ...prev,
      BAO_CAO: [newReport, ...prev.BAO_CAO],
      AUDIT_LOG: appendAudit(prev, {
        action: initialStatus === 'SUBMITTED' ? 'SUBMIT' : 'CREATE',
        tableName: 'BAO_CAO',
        recordId: id,
        summary: `Lưu báo cáo ${reportType} (${targetScope} — ${initialStatus})`,
      }),
    }));
    persistCloud(() => saveCloudReport(newReport, false), 'lưu báo cáo');
    return id;
  }

  function handleTransitionSavedReportStatus(baoCaoId: string, nextStatus: WorkflowStatus) {
    if (!assertEditableSchoolYear()) return;
    const target = db.BAO_CAO.find((r) => r.baoCaoId === baoCaoId);
    if (!target) return;
    if (target.status === 'LOCKED' && !isCityLevel(activeUser)) {
      notify('error', 'Báo cáo đã khóa số liệu, chỉ Hội đồng Đội thành phố mới được thay đổi.');
      return;
    }
    const now = new Date().toISOString();
    const actorIdentity = activeUser.email || activeUser.username || activeUser.userId;
    const updatedReport = {
      ...target,
      status: nextStatus,
      submittedAt: nextStatus === 'SUBMITTED' ? now : target.submittedAt,
      approvedBy: nextStatus === 'APPROVED' ? actorIdentity : target.approvedBy,
      approvedAt: nextStatus === 'APPROVED' ? now : target.approvedAt,
      lockedBy: nextStatus === 'LOCKED' ? actorIdentity : target.lockedBy,
      lockedAt: nextStatus === 'LOCKED' ? now : target.lockedAt,
      updatedBy: actorIdentity,
      updatedAt: now,
      version: Number(target.version || 1) + 1,
    };
    setDb((prev) => ({
      ...prev,
      BAO_CAO: prev.BAO_CAO.map((r) => (r.baoCaoId === baoCaoId ? updatedReport : r)),
      AUDIT_LOG: appendAudit(prev, {
        action:
          nextStatus === 'LOCKED'
            ? 'LOCK'
            : nextStatus === 'APPROVED'
            ? 'APPROVE'
            : nextStatus === 'SUBMITTED'
            ? 'SUBMIT'
            : 'UPDATE',
        tableName: 'BAO_CAO',
        recordId: baoCaoId,
        summary: `Chuyển trạng thái báo cáo ${baoCaoId}: ${target.status} → ${nextStatus}`,
      }),
    }));
    persistCloud(
      async () => {
        await saveCloudReport(updatedReport, true);
        await writeCloudAuditLog(
          nextStatus === 'APPROVED' ? 'APPROVE' : nextStatus === 'LOCKED' ? 'LOCK' : 'SUBMIT',
          'BAO_CAO',
          baoCaoId,
          `Chuyển trạng thái báo cáo ${baoCaoId} sang ${nextStatus}`
        );
      },
      `cập nhật trạng thái báo cáo ${baoCaoId}`
    );
    const statusText =
      nextStatus === 'SUBMITTED'
        ? 'Đã gửi báo cáo chính thức lên cấp trên.'
        : nextStatus === 'APPROVED'
        ? 'Đã phê duyệt xác nhận báo cáo.'
        : nextStatus === 'LOCKED'
        ? 'Đã chốt khóa báo cáo.'
        : nextStatus === 'NEED_REVISION'
        ? 'Đã chuyển báo cáo sang trạng thái Yêu cầu bổ sung.'
        : `Đã chuyển báo cáo sang trạng thái ${nextStatus}.`;
    notify('success', statusText);
  }

  function handleDeleteSavedReport(baoCaoId: string) {
    if (!assertEditableSchoolYear()) return;
    const target = db.BAO_CAO.find((r) => r.baoCaoId === baoCaoId);
    if (!target) return;
    if ((target.status === 'APPROVED' || target.status === 'LOCKED') && !isCityLevel(activeUser)) {
      notify('error', 'Không thể xóa báo cáo đã được phê duyệt hoặc đã khóa.');
      return;
    }
    setDb((prev) => ({
      ...prev,
      BAO_CAO: prev.BAO_CAO.filter((r) => r.baoCaoId !== baoCaoId),
      AUDIT_LOG: appendAudit(prev, {
        action: 'DELETE',
        tableName: 'BAO_CAO',
        recordId: baoCaoId,
        summary: `Xóa báo cáo ${baoCaoId} (${target.tieuDe})`,
      }),
    }));
    persistCloud(() => deleteCloudReport(baoCaoId), `xóa báo cáo ${baoCaoId}`);
    notify('info', `Đã xóa báo cáo ${baoCaoId}.`);
  }

  function handleAddUser(u: Omit<UserAccount, 'userId' | 'createdAt' | 'updatedAt'>) {
    if (!canManageUsers(activeUser)) {
      notify('error', 'Không có quyền quản lý người dùng.');
      return;
    }
    const targetIsAdmin = isAdminRoles(u.roles);
    if (targetIsAdmin && !canManageAdmins(activeUser)) {
      notify('error', `Chỉ chủ sở hữu hệ thống (${OWNER_SUPER_ADMIN_EMAIL}) mới được thêm tài khoản quản trị viên.`);
      return;
    }
    const cleanEmail = (u.email || '').trim().toLowerCase();
    const cleanUsername = normalizeUsername(u.username);
    if (!u.fullName.trim() || u.roles.length === 0) {
      notify('error', 'Vui lòng nhập Họ tên và chọn ít nhất 1 vai trò.');
      return;
    }
    if (cleanUsername && !/^[a-z0-9._-]{3,50}$/.test(cleanUsername)) {
      notify('error', 'Tên đăng nhập không hợp lệ (3–50 ký tự chữ thường không dấu, số, gạch ngang/chấm).');
      return;
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      notify('error', 'Email Google đã nhập không đúng định dạng.');
      return;
    }
    if (!targetIsAdmin && !cleanEmail && !cleanUsername) {
      notify('error', 'Tài khoản không phải quản trị viên cần nhập Email Google hoặc Tên đăng nhập.');
      return;
    }
    if (cleanEmail && db.USERS.some((x) => (x.email || '').trim().toLowerCase() === cleanEmail)) {
      notify('error', 'Email Google này đã tồn tại trong danh sách người dùng.');
      return;
    }
    if (cleanUsername && db.USERS.some((x) => normalizeUsername(x.username) === cleanUsername)) {
      notify('error', 'Tên đăng nhập này đã tồn tại trong hệ thống.');
      return;
    }
    const id = `USR-${Date.now().toString(36).toUpperCase()}`;
    const now = new Date().toISOString();
    const loginSeed = cleanUsername || cleanEmail || id.toLowerCase();
    const salt = !u.passwordHash ? makePasswordSalt(`${id}:${loginSeed}`) : u.passwordSalt;
    const hash = !u.passwordHash && salt ? hashPassword(DEFAULT_SCHOOL_PASSWORD, salt) : u.passwordHash;
    const newUser: UserAccount = {
      ...u,
      username: cleanUsername || undefined,
      email: cleanEmail,
      passwordSalt: salt,
      passwordHash: hash,
      mustChangePassword: !u.passwordHash || Boolean(u.mustChangePassword),
      userId: id,
      createdAt: now,
      updatedAt: now,
    };
    setDb((prev) => ({
      ...prev,
      USERS: [...prev.USERS, newUser],
      AUDIT_LOG: appendAudit(prev, {
        action: 'CREATE',
        tableName: 'USERS',
        recordId: id,
        summary: `Thêm tài khoản ${cleanUsername || cleanEmail || '(chưa gắn Gmail)'} — ${u.fullName} (${u.roles.join(', ')})`,
      }),
    }));
    if (cloudMode === 'CLOUD' && auth.currentUser) {
      persistCloud(async () => {
        const res = await provisionSingleCloudUser(newUser, DEFAULT_SCHOOL_PASSWORD);
        if (res.status === 'error') {
          await saveCloudUserAndBinding(newUser);
          notify('info', `Đã lưu hồ sơ ${u.fullName} lên Firestore (Auth: ${res.error}).`);
        } else {
          notify('success', `Đã kích hoạt tài khoản Cloud cho ${u.fullName} — có thể đăng nhập từ mọi thiết bị.`);
        }
      }, `tạo tài khoản ${u.fullName}`);
    } else {
      notify('success', `Đã thêm tài khoản ${u.fullName}${cleanUsername ? ` (${cleanUsername})` : cleanEmail ? ` (${cleanEmail})` : ' (chưa gắn Gmail)'}.`);
    }
  }

  function handleUpdateUser(userId: string, u: Omit<UserAccount, 'userId' | 'createdAt' | 'updatedAt'>) {
    if (!canManageUsers(activeUser)) {
      notify('error', 'Không có quyền cập nhật tài khoản người dùng.');
      return;
    }
    const existing = db.USERS.find((x) => x.userId === userId);
    if (!existing) return;
    const isRowOwner = (existing.email || '').trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL;
    const touchesAdmin = isAdminRoles(existing.roles) || isAdminRoles(u.roles) || isRowOwner;
    if (touchesAdmin && !canManageAdmins(activeUser)) {
      notify('error', `Chỉ chủ sở hữu hệ thống (${OWNER_SUPER_ADMIN_EMAIL}) mới được cập nhật tài khoản hoặc vai trò quản trị viên.`);
      return;
    }
    const cleanEmail = isRowOwner ? OWNER_SUPER_ADMIN_EMAIL : (u.email || '').trim().toLowerCase();
    const cleanUsername = isRowOwner ? existing.username : normalizeUsername(u.username);
    const targetIsAdmin = isAdminRoles(u.roles);
    if (!u.fullName.trim() || u.roles.length === 0) {
      notify('error', 'Vui lòng nhập Họ tên và chọn ít nhất 1 vai trò.');
      return;
    }
    if (cleanUsername && !/^[a-z0-9._-]{3,50}$/.test(cleanUsername)) {
      notify('error', 'Tên đăng nhập không hợp lệ.');
      return;
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      notify('error', 'Email Google đã nhập không đúng định dạng.');
      return;
    }
    if (!targetIsAdmin && !cleanEmail && !cleanUsername) {
      notify('error', 'Tài khoản không phải quản trị viên cần nhập Email Google hoặc Tên đăng nhập.');
      return;
    }
    if (
      cleanEmail &&
      db.USERS.some((x) => x.userId !== userId && (x.email || '').trim().toLowerCase() === cleanEmail)
    ) {
      notify('error', 'Email Google này đã thuộc về một tài khoản khác.');
      return;
    }
    if (
      cleanUsername &&
      db.USERS.some((x) => x.userId !== userId && normalizeUsername(x.username) === cleanUsername)
    ) {
      notify('error', 'Tên đăng nhập này đã thuộc về một tài khoản khác.');
      return;
    }
    const nextRoles = isRowOwner && !u.roles.includes('SUPER_ADMIN')
      ? (['SUPER_ADMIN', ...u.roles] as UserAccount['roles'])
      : u.roles;
    const now = new Date().toISOString();
    const updatedUser: UserAccount = {
      ...existing,
      ...u,
      username: cleanUsername || undefined,
      email: cleanEmail,
      roles: nextRoles,
      active: isRowOwner ? true : u.active,
      updatedAt: now,
    };
    setDb((prev) => ({
      ...prev,
      USERS: prev.USERS.map((x) => (x.userId === userId ? updatedUser : x)),
      AUDIT_LOG: appendAudit(prev, {
        action: 'UPDATE',
        tableName: 'USERS',
        recordId: userId,
        summary: `Cập nhật tài khoản ${u.fullName}${cleanUsername ? ` (${cleanUsername})` : cleanEmail ? ` (${cleanEmail})` : ' (chưa gắn Gmail)'} — ${nextRoles.join(', ')}`,
      }),
    }));
    persistCloud(() => saveCloudUserAndBinding(updatedUser), `cập nhật ${u.fullName}`);
    notify('success', `Đã cập nhật tài khoản ${u.fullName}.`);
  }

  function handleProvisionSchoolAccounts() {
    if (!canManageUsers(activeUser)) {
      notify('error', 'Không có quyền đồng bộ tài khoản Liên đội.');
      return;
    }
    const res = ensureSchoolAccounts(db.USERS, db.DON_VI, db.LIEN_DOI);
    if (res.createdCount === 0) {
      notify('info', 'Tất cả Liên đội đang hoạt động đều đã có tài khoản đăng nhập.');
      return;
    }
    setDb((prev) => ({
      ...prev,
      USERS: res.users,
      AUDIT_LOG: appendAudit(prev, {
        action: 'CREATE',
        tableName: 'USERS',
        recordId: 'BULK_SCHOOL_ACCOUNTS',
        summary: `Cấp tự động ${res.createdCount} tài khoản Liên đội (mật khẩu mặc định được băm SHA-256).`,
      }),
    }));
    notify('success', `Đã tạo bổ sung ${res.createdCount} tài khoản Liên đội.`);
  }

  function handleProvisionWardAccounts() {
    if (!canManageUsers(activeUser)) {
      notify('error', 'Không có quyền đồng bộ tài khoản Xã/Phường.');
      return;
    }
    const res = ensureWardAccounts(db.USERS, db.DON_VI);
    if (res.createdCount === 0) {
      notify('info', 'Tất cả 103 Xã/Phường đang hoạt động đã có tài khoản CT-loạitên.');
      return;
    }
    setDb((prev) => ({
      ...prev,
      USERS: res.users,
      AUDIT_LOG: appendAudit(prev, {
        action: 'CREATE',
        tableName: 'USERS',
        recordId: 'BULK_WARD_ACCOUNTS',
        summary: `Cấp tự động ${res.createdCount} tài khoản Xã/Phường theo cú pháp CT-<loại><tên>.`,
      }),
    }));
    notify('success', `Đã tạo bổ sung ${res.createdCount} tài khoản Xã/Phường.`);
  }

  function handleSendDispatch(vb: VanBanRecord) {
    if (!assertEditableSchoolYear()) return;
    setDb((prev) => ({
      ...prev,
      VAN_BAN: [vb, ...(prev.VAN_BAN || [])],
      AUDIT_LOG: appendAudit(prev, {
        action: 'CREATE',
        tableName: 'VAN_BAN',
        recordId: vb.vanBanId,
        summary: `Gửi văn bản ${vb.soKyHieu}: ${vb.trichYeu}`,
      }),
    }));
    persistCloud(() => saveCloudDispatch(vb, false), `gửi văn bản ${vb.soKyHieu}`);
    notify('success', `Đã phát hành văn bản ${vb.soKyHieu}.`);
  }

  function handleSaveDispatchReceipt(vanBanId: string, receipt: VanBanReceipt) {
    if (!assertEditableSchoolYear()) return;
    setDb((prev) => ({
      ...prev,
      VAN_BAN: (prev.VAN_BAN || []).map((v) =>
        v.vanBanId === vanBanId
          ? { ...v, acks: { ...(v.acks || {}), [receipt.donViId]: receipt }, updatedAt: new Date().toISOString() }
          : v
      ),
    }));
    persistCloud(() => saveCloudDispatchReceipt(vanBanId, receipt), `xác nhận văn bản ${vanBanId}`);
    notify(
      'success',
      receipt.status === 'HOAN_THANH'
        ? 'Đã cập nhật trạng thái Hoàn thành văn bản.'
        : 'Đã xác nhận tiếp nhận văn bản.'
    );
  }

  function handleArchiveDispatch(vanBanId: string) {
    if (!assertEditableSchoolYear()) return;
    const target = (db.VAN_BAN || []).find((v) => v.vanBanId === vanBanId);
    if (!target) return;
    const archived: VanBanRecord = { ...target, recordStatus: 'ARCHIVED', updatedAt: new Date().toISOString() };
    setDb((prev) => ({
      ...prev,
      VAN_BAN: (prev.VAN_BAN || []).map((v) => (v.vanBanId === vanBanId ? archived : v)),
      AUDIT_LOG: appendAudit(prev, {
        action: 'UPDATE',
        tableName: 'VAN_BAN',
        recordId: vanBanId,
        summary: `Lưu trữ văn bản ${target.soKyHieu}`,
      }),
    }));
    persistCloud(() => saveCloudDispatch(archived, true), `lưu trữ văn bản ${target.soKyHieu}`);
    notify('info', `Đã lưu trữ văn bản ${target.soKyHieu}.`);
  }

  function handleResetUserPassword(userId: string, newPassword: string) {
    if (!canManageUsers(activeUser)) {
      notify('error', 'Không có quyền đặt lại mật khẩu.');
      return;
    }
    const target = db.USERS.find((x) => x.userId === userId);
    if (!target) return;
    if ((target.email || '').trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL) {
      notify('error', 'Không đặt lại mật khẩu trực tiếp cho tài khoản chủ sở hữu Google OAuth.');
      return;
    }
    if (isAdminRoles(target.roles) && !canManageAdmins(activeUser)) {
      notify('error', `Chỉ chủ sở hữu (${OWNER_SUPER_ADMIN_EMAIL}) mới được đặt lại mật khẩu quản trị viên.`);
      return;
    }
    const salt = makePasswordSalt(`${target.userId}:${Date.now().toString(36)}`);
    const hash = hashPassword(newPassword, salt);
    const now = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      USERS: prev.USERS.map((u) =>
        u.userId === userId
          ? { ...u, passwordSalt: salt, passwordHash: hash, mustChangePassword: true, updatedAt: now }
          : u
      ),
      AUDIT_LOG: appendAudit(prev, {
        action: 'UPDATE',
        tableName: 'USERS',
        recordId: userId,
        summary: `Đặt lại mật khẩu cho tài khoản ${target.username || target.fullName}.`,
      }),
    }));
    notify('success', `Đã đặt lại mật khẩu cho tài khoản ${target.username || target.fullName}.`);
  }

  async function handleLoginSubmit(rawIdentifier: string, password: string, remember: boolean) {
    setLoginError('');
    if (lockedUntil && Date.now() < lockedUntil) {
      return;
    }
    const identifier = normalizeUsername(rawIdentifier);
    if (!identifier || !password) {
      setLoginError('Vui lòng nhập đầy đủ tên tài khoản và mật khẩu.');
      return;
    }

    // 1. Try Firebase Auth Email/Password first (real multi-device cloud auth, deduplicated & jitter-retried for 400 CCU)
    const authEmail = usernameToAuthEmail(identifier);
    if (authEmail) {
      manualAuthInProgressRef.current = true;
      try {
        await setPersistence(
          auth,
          remember ? browserLocalPersistence : browserSessionPersistence
        );
        await signInWithEmailJitterRetry(authEmail, password);
        const binding = await getOrBootstrapUserBinding(db.USERS);
        if (!binding) {
          await signOut(auth);
          setLoginError('Tài khoản đã xác thực nhưng chưa được gắn phân quyền. Vui lòng liên hệ Chủ sở hữu kích hoạt trên Cloud.');
          return;
        }
        if (!binding.active) {
          await signOut(auth);
          setLoginError('Tài khoản đang bị tạm khóa. Vui lòng liên hệ Hội đồng Đội TP Cần Thơ.');
          return;
        }
        loadedReportsYearsRef.current.clear();
        const loaded = await fetchCloudDatabaseState(db, binding, {
          includeReportsAndScoring: false,
        });
        const nextDb = loaded.state;
        const target =
          nextDb.USERS.find((u) => u.userId === binding.userId) ||
          db.USERS.find((u) => u.userId === binding.userId);
        const resolvedUser: UserAccount = target || {
          userId: binding.userId,
          username: binding.username || identifier,
          email: binding.authEmail || authEmail,
          fullName: binding.username || identifier,
          position: '',
          roles: binding.roles,
          donViIds: binding.donViIds,
          lienDoiIds: binding.lienDoiIds,
          active: binding.active,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        setFailedAttempts(0);
        setLockedUntil(null);
        setLoginError('');
        setCloudBinding(binding);
        setCloudMode('CLOUD');
        saveAuthSession(resolvedUser.userId, remember);
        setDb(nextDb);
        setAuthUserId(resolvedUser.userId);
        setActiveNav(getDefaultNavForUser(resolvedUser));
        setMobileMenuOpen(false);
        // Hoãn & tiết lưu ghi lastLoginAt (0 lượt ghi ở giây đăng nhập cao điểm 400 CCU)
        markCloudLastLogin(resolvedUser.userId, resolvedUser.lastLoginAt);
        setFeedback({
          type: 'success',
          message: `Xin chào ${resolvedUser.fullName} (${resolvedUser.roles.map((r) => ROLE_LABELS[r]).join(', ')}) — đã đồng bộ Cloud.`,
        });
        return;
      } catch (err) {
        const code = (err as { code?: string })?.code || '';
        const shouldFallbackLocal =
          code === 'auth/user-not-found' ||
          code === 'auth/invalid-credential' ||
          code === 'auth/network-request-failed';
        if (!shouldFallbackLocal) {
          setLoginError(mapFirebaseAuthError(err));
          return;
        }
      } finally {
        manualAuthInProgressRef.current = false;
      }
    }

    // 2. Graceful local SHA-256 fallback (before owner provisions Cloud Auth accounts)
    const target = db.USERS.find(
      (u) =>
        normalizeUsername(u.username) === identifier ||
        (u.email && u.email.trim().toLowerCase() === identifier)
    );
    const valid =
      Boolean(target) &&
      verifyPassword(password, target?.passwordSalt, target?.passwordHash);
    if (!target || !valid) {
      const nextAttempts = failedAttempts + 1;
      if (nextAttempts >= MAX_LOGIN_ATTEMPTS) {
        setLockedUntil(Date.now() + LOCKOUT_MS);
        setFailedAttempts(0);
        setLoginError('Bạn đã nhập sai quá 5 lần liên tiếp. Vui lòng đợi 30 giây rồi thử lại.');
      } else {
        setFailedAttempts(nextAttempts);
        setLoginError(`Tên tài khoản hoặc mật khẩu không chính xác (lần thử ${nextAttempts}/${MAX_LOGIN_ATTEMPTS}).`);
      }
      return;
    }
    if (!target.active) {
      setLoginError('Tài khoản đang bị tạm khóa. Vui lòng liên hệ Hội đồng Đội TP Cần Thơ.');
      return;
    }
    const now = new Date().toISOString();
    setFailedAttempts(0);
    setLockedUntil(null);
    setLoginError('');
    setCloudMode('LOCAL');
    setCloudBinding(null);
    saveAuthSession(target.userId, remember);
    setDb((prev) => ({
      ...prev,
      activeUserId: target.userId,
      USERS: prev.USERS.map((u) => (u.userId === target.userId ? { ...u, lastLoginAt: now } : u)),
      AUDIT_LOG: [
        ...prev.AUDIT_LOG,
        {
          logId: `LOG-${Date.now().toString(36).toUpperCase()}`,
          timestamp: now,
          userId: target.userId,
          userEmail: target.email || target.username || '',
          userRole: target.roles[0] || 'SCHOOL_ADMIN',
          action: 'UPDATE',
          tableName: 'USERS',
          recordId: target.userId,
          summary: `Đăng nhập cục bộ bằng tài khoản ${target.username || target.email} (${target.fullName}).`,
        },
      ],
    }));
    setAuthUserId(target.userId);
    setActiveNav(getDefaultNavForUser(target));
    setMobileMenuOpen(false);
    setFeedback({
      type: 'info',
      message: `Xin chào ${target.fullName}. Đang mở chế độ cục bộ — Chủ sở hữu cần kích hoạt tài khoản Cloud để đồng bộ đa thiết bị.`,
    });
  }

  async function handleGoogleSignIn(stayOnCurrentTab = false) {
    setLoginError('');
    setGoogleLoading(true);
    manualAuthInProgressRef.current = true;
    const reportErr = (msg: string) => {
      if (stayOnCurrentTab) notify('error', msg);
      else setLoginError(msg);
    };
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const email = (cred.user.email || '').trim().toLowerCase();
      if (!email || !cred.user.emailVerified) {
        await signOut(auth);
        reportErr('Tài khoản Google chưa được xác minh email.');
        return;
      }
      const binding = await getOrBootstrapUserBinding(db.USERS);
      const localTarget = db.USERS.find((u) => (u.email || '').trim().toLowerCase() === email);
      if (!binding && !localTarget) {
        await signOut(auth);
        reportErr(`Email ${email} chưa được cấp quyền trong hệ thống.`);
        return;
      }
      if (binding && !binding.active) {
        await signOut(auth);
        reportErr('Tài khoản đang bị tạm khóa. Vui lòng liên hệ Hội đồng Đội TP Cần Thơ.');
        return;
      }
      let nextDb = db;
      let syncWarning = '';
      if (binding) {
        setCloudBinding(binding);
        setCloudMode('CLOUD');
        loadedReportsYearsRef.current.clear();
        try {
          const loaded = await fetchCloudDatabaseState(db, binding, {
            includeReportsAndScoring: stayOnCurrentTab && (activeNav === 'reports' || activeNav === 'scoring'),
          });
          nextDb = loaded.state;
        } catch (readErr) {
          console.warn('Initial cloud load warning:', readErr);
          syncWarning = ` (chưa tải được dữ liệu Cloud: ${readErr instanceof Error ? readErr.message : String(readErr)})`;
        }
      }
      const target =
        (binding ? nextDb.USERS.find((u) => u.userId === binding.userId) : undefined) ||
        localTarget;
      if (!target || !target.active) {
        await signOut(auth);
        reportErr('Tài khoản đang bị tạm khóa hoặc chưa tồn tại.');
        return;
      }
      const now = new Date().toISOString();
      saveAuthSession(target.userId, true);
      setDb({
        ...nextDb,
        activeUserId: target.userId,
        USERS: nextDb.USERS.map((u) => (u.userId === target.userId ? { ...u, lastLoginAt: now } : u)),
      });
      setAuthUserId(target.userId);
      if (!stayOnCurrentTab) {
        setActiveNav(getDefaultNavForUser(target));
      }
      markCloudLastLogin(target.userId, target.lastLoginAt);
      setFeedback({
        type: syncWarning ? 'info' : 'success',
        message: stayOnCurrentTab
          ? `Đã kết nối Google (${email}) — 3 nút đồng bộ Cloud đã sẵn sàng.${syncWarning}`
          : `Xin chào ${target.fullName} (${target.roles.map((r) => ROLE_LABELS[r]).join(', ')})${binding ? ' — đã kết nối Cloud Firestore.' : ''}${syncWarning}`,
      });
    } catch (error) {
      const msg = mapFirebaseAuthError(error);
      if (msg) {
        reportErr(`Không thể đăng nhập bằng Google: ${msg}`);
      }
    } finally {
      manualAuthInProgressRef.current = false;
      setGoogleLoading(false);
    }
  }

  function handleLogout() {
    clearAuthSession();
    loadedReportsYearsRef.current.clear();
    void signOut(auth).catch(() => {});
    setCloudMode('LOCAL');
    setCloudBinding(null);
    setAuthUserId(null);
    setPwdModalOpen(false);
    setMobileMenuOpen(false);
    setFeedback(null);
    setLoginError('');
    setCurPassword('');
    setNextPassword('');
    setConfirmPassword('');
    setPwdError('');
  }

  async function handleChangeOwnPasswordSubmit() {
    setPwdError('');
    if (nextPassword.length < 8) {
      setPwdError('Mật khẩu mới phải có tối thiểu 8 ký tự.');
      return;
    }
    if (nextPassword !== confirmPassword) {
      setPwdError('Mật khẩu xác nhận không khớp.');
      return;
    }
    if (nextPassword === curPassword) {
      setPwdError('Mật khẩu mới phải khác mật khẩu hiện tại.');
      return;
    }

    if (cloudMode === 'CLOUD' && auth.currentUser?.providerData.some((p) => p.providerId === 'password')) {
      try {
        await changeOwnCloudPassword(curPassword, nextPassword, activeUser.userId);
      } catch (err) {
        setPwdError(mapFirebaseAuthError(err));
        return;
      }
    } else if (!verifyPassword(curPassword, activeUser.passwordSalt, activeUser.passwordHash)) {
      setPwdError('Mật khẩu hiện tại không chính xác.');
      return;
    }

    const salt = makePasswordSalt(`${activeUser.userId}:${Date.now().toString(36)}`);
    const hash = hashPassword(nextPassword, salt);
    const now = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      USERS: prev.USERS.map((u) =>
        u.userId === activeUser.userId
          ? { ...u, passwordSalt: salt, passwordHash: hash, mustChangePassword: false, updatedAt: now }
          : u
      ),
      AUDIT_LOG: appendAudit(prev, {
        action: 'UPDATE',
        tableName: 'USERS',
        recordId: activeUser.userId,
        summary: `Tài khoản ${activeUser.username || activeUser.fullName} tự đổi mật khẩu.`,
      }),
    }));
    setPwdModalOpen(false);
    setCurPassword('');
    setNextPassword('');
    setConfirmPassword('');
    notify('success', cloudMode === 'CLOUD' ? 'Đã đổi mật khẩu thành công trên Cloud (áp dụng cho mọi thiết bị).' : 'Đã đổi mật khẩu thành công.');
  }

  function handleDeleteUser(userId: string) {
    const target = db.USERS.find((x) => x.userId === userId);
    if (!target) return;
    if (!canDeleteUser(activeUser, target)) {
      notify(
        'error',
        (target.email || '').trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL
          ? `Không thể xóa tài khoản chủ sở hữu hệ thống (${OWNER_SUPER_ADMIN_EMAIL}).`
          : `Chỉ chủ sở hữu hệ thống (${OWNER_SUPER_ADMIN_EMAIL}) mới được xóa quản trị viên.`
      );
      return;
    }
    setDb((prev) => ({
      ...prev,
      USERS: prev.USERS.filter((u) => u.userId !== userId),
      AUDIT_LOG: appendAudit(prev, {
        action: 'DELETE',
        tableName: 'USERS',
        recordId: userId,
        summary: `Xóa tài khoản ${target.fullName} (${target.email || 'chưa gắn Gmail'}) — ${target.roles.join(', ')}`,
      }),
    }));
    persistCloud(() => deleteCloudUser(userId), `xóa ${target.fullName}`);
    notify('success', `Đã xóa tài khoản ${target.fullName}.`);
  }

  function handleToggleUserActive(userId: string) {
    if (!canManageUsers(activeUser)) {
      notify('error', 'Không có quyền thay đổi trạng thái tài khoản.');
      return;
    }
    const target = db.USERS.find((x) => x.userId === userId);
    if (!target) return;
    if ((target.email || '').trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL) {
      notify('error', `Không thể tạm khóa tài khoản chủ sở hữu (${OWNER_SUPER_ADMIN_EMAIL}).`);
      return;
    }
    if (isAdminRoles(target.roles) && !canManageAdmins(activeUser)) {
      notify('error', `Chỉ chủ sở hữu (${OWNER_SUPER_ADMIN_EMAIL}) mới được khóa/mở tài khoản quản trị viên.`);
      return;
    }
    const toggled: UserAccount = { ...target, active: !target.active, updatedAt: new Date().toISOString() };
    setDb((prev) => ({
      ...prev,
      USERS: prev.USERS.map((u) => (u.userId === userId ? toggled : u)),
      AUDIT_LOG: appendAudit(prev, {
        action: 'UPDATE',
        tableName: 'USERS',
        recordId: userId,
        summary: `${target.active ? 'Tạm khóa' : 'Kích hoạt'} tài khoản ${target.fullName}`,
      }),
    }));
    persistCloud(() => saveCloudUserAndBinding(toggled), `cập nhật trạng thái ${target.fullName}`);
    notify('info', `Đã ${target.active ? 'tạm khóa' : 'kích hoạt'} tài khoản ${target.fullName}.`);
  }

  async function handleSyncCatalogToCloud() {
    if (cloudMode !== 'CLOUD' || !auth.currentUser) {
      notify('error', 'Vui lòng đăng nhập bằng tài khoản Google Chủ sở hữu trước khi đồng bộ lên Cloud.');
      return;
    }
    setCloudBusy(true);
    setCloudProgress('Đang chuẩn bị dữ liệu...');
    try {
      const res = await syncCatalogAndDataToCloud(db, (label) => setCloudProgress(label));
      notify(
        'success',
        `Đã đồng bộ lên Firestore: ${res.donVi} đơn vị, ${res.lienDoi} Liên đội, ${res.users} hồ sơ tài khoản, ${res.records} bản ghi, ${res.reports} báo cáo.`
      );
    } catch (err) {
      notify('error', `Lỗi đồng bộ Cloud: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCloudBusy(false);
      setCloudProgress('');
    }
  }

  async function handleProvisionCloudAccounts(scope: 'CITY_STAFF' | 'WARDS' | 'SCHOOLS') {
    if (cloudMode !== 'CLOUD' || !auth.currentUser) {
      notify('error', 'Vui lòng đăng nhập bằng tài khoản Google Chủ sở hữu trước khi kích hoạt tài khoản Cloud.');
      return;
    }
    const isSchoolUserRow = (u: UserAccount) =>
      u.roles.includes('SCHOOL_ADMIN') && !isAdminRoles(u.roles) && !isWardAccount(u) && Boolean(u.username);
    const targets = db.USERS.filter((u) => {
      if ((u.email || '').trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL) return false;
      if (!u.active) return false;
      if (!u.username && !u.email) return false;
      if (scope === 'SCHOOLS') return isSchoolUserRow(u);
      if (scope === 'WARDS') return isWardAccount(u);
      return !isSchoolUserRow(u) && !isWardAccount(u);
    });
    if (targets.length === 0) {
      notify('info', 'Không có tài khoản nào cần kích hoạt trong nhóm này.');
      return;
    }
    const scopeLabel =
      scope === 'SCHOOLS' ? 'Liên đội' : scope === 'WARDS' ? 'Xã/Phường' : 'Quản trị & Cán bộ';
    setCloudBusy(true);
    setCloudProgress(`Đang kích hoạt 0/${targets.length}...`);
    try {
      const summary = await provisionManyCloudUsers(targets, (done, total, label) => {
        setCloudProgress(`Đang kích hoạt ${done}/${total}: ${label}`);
      });
      const errorDetail =
        summary.errors.length > 0
          ? ` Chi tiết: ${summary.errors.slice(0, 5).join(' | ')}`
          : '';
      notify(
        summary.failed > 0 ? 'info' : 'success',
        `Hoàn tất (${scopeLabel}): tạo mới ${summary.created}, gắn sẵn ${summary.linkedExisting}, giữ nguyên (đã đổi MK) ${summary.skippedChangedPassword}, lỗi ${summary.failed}.${errorDetail}`
      );
    } catch (err) {
      notify('error', `Lỗi kích hoạt tài khoản Cloud: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCloudBusy(false);
      setCloudProgress('');
    }
  }

  async function handleRefreshFromCloud() {
    if (cloudMode !== 'CLOUD' || !cloudBinding) {
      notify('error', 'Phiên hiện tại chưa kết nối Cloud Firestore.');
      return;
    }
    setCloudBusy(true);
    setCloudProgress(`Đang làm mới dữ liệu Năm học ${db.schoolYear} từ Cloud...`);
    try {
      loadedReportsYearsRef.current.delete(`${cloudBinding.uid}:${db.schoolYear}`);
      const res = await fetchCloudDatabaseState(db, cloudBinding, {
        schoolYear: db.schoolYear,
        forceRefreshCatalog: true,
        includeReportsAndScoring: true,
      });
      if (res.bootstrapped) {
        loadedReportsYearsRef.current.add(`${cloudBinding.uid}:${db.schoolYear}`);
        setDb(res.state);
        notify('success', `Đã làm mới toàn bộ danh mục và dữ liệu Năm học ${db.schoolYear} từ Cloud Firestore.`);
      } else {
        notify('info', 'Dữ liệu Cloud chưa được khởi tạo. Chủ sở hữu hãy bấm "Đồng bộ danh mục lên Cloud".');
      }
    } catch (err) {
      notify('error', `Không thể tải từ Cloud: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCloudBusy(false);
      setCloudProgress('');
    }
  }

  async function handleRestoreJson(jsonText: string, options?: { syncToCloud?: boolean }) {
    if (!canRestoreBackup(activeUser)) {
      notify('error', 'Chỉ Quản trị hệ thống (SUPER_ADMIN) mới được phục hồi dữ liệu.');
      return;
    }
    try {
      const parsed = JSON.parse(jsonText) as DatabaseState;
      if (!Array.isArray(parsed.DON_VI) || !Array.isArray(parsed.LIEN_DOI) || !Array.isArray(parsed.USERS)) {
        throw new Error('Cấu trúc tệp JSON không hợp lệ (thiếu DON_VI, LIEN_DOI hoặc USERS).');
      }
      const restoredSy = normalizeSchoolYear(parsed.schoolYear, currentSchoolYear);
      const safeTables: Partial<DatabaseState> = {};
      BUSINESS_TABLES.forEach((tbl) => {
        const arr = parsed[tbl as keyof DatabaseState];
        (safeTables as Record<string, unknown>)[tbl] = Array.isArray(arr) ? arr : [];
      });

      const baseRestored: DatabaseState = {
        ...parsed,
        ...safeTables,
        schoolYear: restoredSy,
        CONFIG: Array.isArray(parsed.CONFIG) ? parsed.CONFIG : db.CONFIG,
        SAN_CHOI_TW: Array.isArray(parsed.SAN_CHOI_TW) ? parsed.SAN_CHOI_TW : [],
        BAO_CAO: Array.isArray(parsed.BAO_CAO) ? parsed.BAO_CAO : [],
        CHAM_DIEM: Array.isArray(parsed.CHAM_DIEM) ? parsed.CHAM_DIEM : [],
        AUDIT_LOG: Array.isArray(parsed.AUDIT_LOG) ? parsed.AUDIT_LOG : [],
        VAN_BAN: Array.isArray(parsed.VAN_BAN) ? parsed.VAN_BAN : [],
        confirmedNA: parsed.confirmedNA || {},
        confirmedNAByYear: {
          ...(parsed.confirmedNAByYear || {}),
          [restoredSy]: parsed.confirmedNA || {},
        },
      };

      const withOwner = ensureOwnerUser(baseRestored);
      const withAdmins = ensureCityAdminAccounts(withOwner.USERS);
      const withWards = ensureWardAccounts(withAdmins.users, withOwner.DON_VI);
      const withSchools = ensureSchoolAccounts(withWards.users, withOwner.DON_VI, withOwner.LIEN_DOI);
      const withCreds = ensureStaffAccountCredentials(withSchools.users);
      const restoredState: DatabaseState = {
        ...withOwner,
        USERS: withCreds.users,
        AUDIT_LOG: [
          ...withOwner.AUDIT_LOG,
          {
            logId: `LOG-${Date.now().toString(36).toUpperCase()}`,
            timestamp: new Date().toISOString(),
            userId: activeUser.userId,
            userEmail: activeUser.email || activeUser.username || '',
            userRole: activeUser.roles[0] || 'SUPER_ADMIN',
            action: 'RESTORE',
            tableName: 'SYSTEM',
            recordId: `RESTORE-${restoredSy}`,
            summary: `Phục hồi cơ sở dữ liệu từ tệp sao lưu JSON (Năm học ${restoredSy}).`,
          },
        ],
      };

      setDb(restoredState);

      if (options?.syncToCloud) {
        if (cloudMode !== 'CLOUD' || !auth.currentUser) {
          notify(
            'info',
            'Đã phục hồi dữ liệu cục bộ, nhưng chưa đồng bộ lên Cloud vì bạn chưa đăng nhập Google tài khoản Chủ sở hữu.'
          );
          return;
        }
        setCloudBusy(true);
        setCloudProgress('Đang đồng bộ dữ liệu phục hồi lên Cloud Firestore...');
        try {
          const syncRes = await syncCatalogAndDataToCloud(restoredState, (label) => setCloudProgress(label));
          await writeCloudAuditLog(
            'RESTORE',
            'SYSTEM',
            `RESTORE-${restoredSy}`,
            `Phục hồi từ tệp JSON & đồng bộ Cloud Firestore (Năm học ${restoredSy}: ${syncRes.records} bản ghi, ${syncRes.donVi} đơn vị, ${syncRes.lienDoi} Liên đội).`
          );
          notify(
            'success',
            `Đã phục hồi & đồng bộ lên Cloud Firestore thành công: ${syncRes.donVi} đơn vị, ${syncRes.lienDoi} Liên đội, ${syncRes.records} bản ghi nghiệp vụ, ${syncRes.reports} báo cáo.`
          );
        } catch (cloudErr) {
          notify(
            'error',
            `Đã phục hồi cục bộ nhưng lỗi khi đồng bộ Cloud: ${cloudErr instanceof Error ? cloudErr.message : String(cloudErr)}`
          );
        } finally {
          setCloudBusy(false);
          setCloudProgress('');
        }
      } else {
        notify('success', `Đã phục hồi cơ sở dữ liệu cục bộ từ tệp sao lưu JSON (Năm học ${restoredSy}).`);
      }
    } catch (e) {
      notify('error', `Không thể phục hồi: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  function handleResetDemo() {
    if (IS_PRODUCTION_ENV) {
      notify('error', 'Chức năng đặt lại dữ liệu giả lập đã bị khóa hoàn toàn trên môi trường Production.');
      return;
    }
    const base = ensureOwnerUser(createOfficialDirectoryDatabaseState());
    const withAdmins = ensureCityAdminAccounts(base.USERS);
    const withWards = ensureWardAccounts(withAdmins.users, base.DON_VI);
    const withSchools = ensureSchoolAccounts(withWards.users, base.DON_VI, base.LIEN_DOI);
    const withCreds = ensureStaffAccountCredentials(withSchools.users);
    const fresh = { ...base, VAN_BAN: [], USERS: withCreds.users };
    setDb(fresh);
    localStorage.removeItem(STORAGE_KEY);
    if (authUserId && !fresh.USERS.some((u) => u.userId === authUserId && u.active)) {
      clearAuthSession();
      setAuthUserId(null);
    } else {
      notify('info', 'Đã đặt lại về danh mục chính thức 103 xã/phường & 239 Liên đội (chưa gán số liệu học sinh/điểm giả lập).');
    }
  }

  function handleSaveDonVi(
    dv: Partial<DonVi> & { tenDonVi: string; loaiDonVi: 'PHUONG' | 'XA' },
    isSelfDeclared: boolean
  ) {
    if (!assertEditableSchoolYear()) return;
    const isAuditorOnly = activeUser.roles.length === 1 && activeUser.roles[0] === 'AUDITOR';
    if (isAuditorOnly) {
      notify('error', 'Cán bộ kiểm tra (AUDITOR) chỉ có quyền xem, không được tạo đơn vị.');
      return;
    }
    const cleanName = dv.tenDonVi.trim();
    if (!cleanName) {
      notify('error', 'Vui lòng nhập tên xã / phường.');
      return;
    }
    const maDonVi = (dv.maDonVi || makeUnitSlug('XP', cleanName)).trim();
    const keyCode = normalizeUnitKey(maDonVi);
    const keyName = normalizeUnitKey(cleanName);
    const duplicate = db.DON_VI.find(
      (x) =>
        x.recordStatus !== 'ARCHIVED' &&
        x.donViId !== dv.donViId &&
        (normalizeUnitKey(x.maDonVi) === keyCode || normalizeUnitKey(x.tenDonVi) === keyName)
    );
    if (duplicate) {
      notify('error', `Đơn vị "${cleanName}" hoặc mã "${maDonVi}" đã tồn tại (${duplicate.tenDonVi}).`);
      return;
    }

    const cityUser = isCityLevel(activeUser);
    const pending = isSelfDeclared || !cityUser;
    const id = dv.donViId || `DV-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1000)}`;
    const baseNote = (dv.ghiChu || '').replace(PENDING_UNIT_TAG, '').trim();
    const record: DonVi = {
      donViId: id,
      maDonVi,
      tenDonVi: cleanName,
      loaiDonVi: dv.loaiDonVi,
      parentId: 'DV-TPCT',
      diaChi: (dv.diaChi || '').trim(),
      nguoiPhuTrach: (dv.nguoiPhuTrach || '').trim(),
      emailLienHe: (dv.emailLienHe || '').trim(),
      soLienDoiKeHoach: Math.max(0, Number(dv.soLienDoiKeHoach) || 0),
      sapNhapTuId: '',
      ngayHieuLuc: dv.ngayHieuLuc || new Date().toISOString().slice(0, 10),
      recordStatus: pending ? 'INACTIVE' : 'ACTIVE',
      ghiChu: pending ? `${PENDING_UNIT_TAG} ${baseNote || 'Tự khai báo bởi đơn vị cơ sở'}`.trim() : baseNote,
    };

    setDb((prev) => ({
      ...prev,
      DON_VI: [...prev.DON_VI, record],
      AUDIT_LOG: appendAudit(prev, {
        action: 'CREATE',
        tableName: 'DON_VI',
        recordId: id,
        summary: `${pending ? 'Tự khai báo chờ duyệt' : 'Thêm mới kích hoạt'} xã/phường ${cleanName}`,
      }),
    }));
    if (cityUser) {
      persistCloud(() => saveCloudDonVi(record), `lưu đơn vị ${cleanName}`);
    }

    notify(
      'success',
      pending
        ? `Đã gửi tự khai báo "${cleanName}" (chờ Hội đồng Đội TP duyệt kích hoạt, chưa tính vào mẫu số 1.1).`
        : `Đã thêm và kích hoạt đơn vị "${cleanName}".`
    );
  }

  function handleSaveLienDoi(
    ld: Partial<LienDoi> & {
      tenLienDoi: string;
      tenTruong: string;
      donViId: string;
      capHoc: 'TIEU_HOC' | 'THCS' | 'LIEN_CAP';
    },
    isSelfDeclared: boolean
  ) {
    if (!assertEditableSchoolYear()) return;
    const isAuditorOnly = activeUser.roles.length === 1 && activeUser.roles[0] === 'AUDITOR';
    if (isAuditorOnly) {
      notify('error', 'Cán bộ kiểm tra (AUDITOR) chỉ có quyền xem, không được tạo Liên đội.');
      return;
    }
    const cleanName = ld.tenLienDoi.trim();
    if (!cleanName || !ld.donViId) {
      notify('error', 'Vui lòng chọn xã/phường và nhập tên Liên đội.');
      return;
    }
    const parentWard = db.DON_VI.find((d) => d.donViId === ld.donViId && d.recordStatus !== 'ARCHIVED');
    if (!parentWard) {
      notify('error', 'Không tìm thấy xã/phường trực thuộc đã chọn.');
      return;
    }
    const maLienDoi = (ld.maLienDoi || makeUnitSlug('LD', cleanName)).trim();
    const keyCode = normalizeUnitKey(maLienDoi);
    const keyName = normalizeUnitKey(cleanName);
    const duplicate = db.LIEN_DOI.find(
      (x) =>
        x.recordStatus !== 'ARCHIVED' &&
        x.lienDoiId !== ld.lienDoiId &&
        (normalizeUnitKey(x.maLienDoi) === keyCode ||
          (x.donViId === ld.donViId && normalizeUnitKey(x.tenLienDoi) === keyName))
    );
    if (duplicate) {
      notify('error', `Liên đội "${cleanName}" hoặc mã "${maLienDoi}" đã tồn tại (${duplicate.tenLienDoi}).`);
      return;
    }

    const cityUser = isCityLevel(activeUser);
    const pending = isSelfDeclared || !cityUser;
    const now = new Date().toISOString();
    const id = ld.lienDoiId || `LD-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1000)}`;
    const record: LienDoi = {
      lienDoiId: id,
      maLienDoi,
      donViId: ld.donViId,
      tenLienDoi: cleanName,
      tenTruong: (ld.tenTruong || cleanName).trim(),
      capHoc: ld.capHoc,
      hieuTruong: (ld.hieuTruong || '').trim(),
      giaoVienTPT: (ld.giaoVienTPT || '').trim(),
      emailTPT: (ld.emailTPT || '').trim(),
      tongSoHocSinh: Math.max(0, Number(ld.tongSoHocSinh) || 0),
      tongSoThieuNhi: Math.max(0, Number(ld.tongSoThieuNhi) || 0),
      tongSoDoiVien: Math.max(0, Number(ld.tongSoDoiVien) || 0),
      tongSoSaoNhiDong: Math.max(0, Number(ld.tongSoSaoNhiDong) || 0),
      soChiDoi: Math.max(0, Number(ld.soChiDoi) || 0),
      soLopNhiDong: Math.max(0, Number(ld.soLopNhiDong) || 0),
      coChiBoDang: Boolean(ld.coChiBoDang),
      datChuanLienDoi: Boolean(ld.datChuanLienDoi),
      sapNhapTuLienDoiId: '',
      recordStatus: pending ? 'INACTIVE' : 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    };

    setDb((prev) => ({
      ...prev,
      LIEN_DOI: [...prev.LIEN_DOI, record],
      AUDIT_LOG: appendAudit(prev, {
        action: 'CREATE',
        tableName: 'LIEN_DOI',
        recordId: id,
        summary: `${pending ? 'Tự khai báo chờ duyệt' : 'Thêm mới kích hoạt'} Liên đội ${cleanName} (${parentWard.tenDonVi})`,
      }),
    }));
    if (cityUser) {
      persistCloud(() => saveCloudLienDoi(record), `lưu Liên đội ${cleanName}`);
    }

    notify(
      'success',
      pending
        ? `Đã gửi tự khai báo Liên đội "${cleanName}" (chờ Hội đồng Đội TP duyệt kích hoạt, chưa tính vào mẫu số 1.1).`
        : `Đã thêm và kích hoạt Liên đội "${cleanName}".`
    );
  }

  function handleApprovePendingUnit(kind: 'DON_VI' | 'LIEN_DOI', id: string) {
    if (!assertEditableSchoolYear()) return;
    if (!isCityLevel(activeUser)) {
      notify('error', 'Chỉ Hội đồng Đội thành phố (CITY_ADMIN / SUPER_ADMIN) được duyệt kích hoạt đơn vị phát sinh.');
      return;
    }
    const now = new Date().toISOString();
    if (kind === 'DON_VI') {
      const target = db.DON_VI.find((d) => d.donViId === id);
      if (!target) return;
      setDb((prev) => ({
        ...prev,
        DON_VI: prev.DON_VI.map((d) =>
          d.donViId === id
            ? {
                ...d,
                recordStatus: 'ACTIVE',
                ghiChu: (d.ghiChu || '').replace(PENDING_UNIT_TAG, '').trim(),
              }
            : d
        ),
        AUDIT_LOG: appendAudit(prev, {
          action: 'APPROVE',
          tableName: 'DON_VI',
          recordId: id,
          summary: `Duyệt kích hoạt xã/phường phát sinh ${target.tenDonVi}`,
        }),
      }));
      notify('success', `Đã duyệt kích hoạt xã/phường "${target.tenDonVi}".`);
    } else {
      const target = db.LIEN_DOI.find((l) => l.lienDoiId === id);
      if (!target) return;
      setDb((prev) => {
        const nextLienDois = prev.LIEN_DOI.map((l) =>
          l.lienDoiId === id ? { ...l, recordStatus: 'ACTIVE' as const, updatedAt: now } : l
        );
        const activeInWard = nextLienDois.filter(
          (l) => l.donViId === target.donViId && l.recordStatus === 'ACTIVE'
        ).length;
        return {
          ...prev,
          LIEN_DOI: nextLienDois,
          DON_VI: prev.DON_VI.map((d) =>
            d.donViId === target.donViId
              ? { ...d, soLienDoiKeHoach: Math.max(d.soLienDoiKeHoach, activeInWard) }
              : d
          ),
          AUDIT_LOG: appendAudit(prev, {
            action: 'APPROVE',
            tableName: 'LIEN_DOI',
            recordId: id,
            summary: `Duyệt kích hoạt Liên đội phát sinh ${target.tenLienDoi}`,
          }),
        };
      });
      notify('success', `Đã duyệt kích hoạt Liên đội "${target.tenLienDoi}".`);
    }
  }

  function handleBatchImportDirectory(rows: ParsedDirectoryRow[], replaceMode: boolean) {
    if (!assertEditableSchoolYear()) return;
    if (!isCityLevel(activeUser)) {
      notify('error', 'Chỉ Hội đồng Đội thành phố được nhập lô danh mục 103 xã/phường & 239 Liên đội.');
      return;
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      notify('error', 'Không có dòng dữ liệu hợp lệ để nạp.');
      return;
    }
    if (rows.length > 500) {
      notify('error', 'Mỗi lần nhập tối đa 500 dòng Liên đội.');
      return;
    }

    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    let addedWards = 0;
    let addedSchools = 0;
    let updatedSchools = 0;

    const baseWards = replaceMode
      ? db.DON_VI.filter((d) => d.loaiDonVi === 'THANH_PHO')
      : [...db.DON_VI];
    const baseSchools = replaceMode ? [] : [...db.LIEN_DOI];

    const wardByKey = new Map<string, DonVi>();
    baseWards.forEach((d) => {
      if (d.loaiDonVi !== 'THANH_PHO' && d.recordStatus !== 'ARCHIVED') {
        wardByKey.set(`code:${normalizeUnitKey(d.maDonVi)}`, d);
        wardByKey.set(`name:${normalizeUnitKey(d.tenDonVi)}`, d);
      }
    });

    const nextWards = [...baseWards];
    const nextSchools = [...baseSchools];
    const schoolByKey = new Map<string, number>();
    nextSchools.forEach((l, idx) => {
      if (l.recordStatus !== 'ARCHIVED') {
        schoolByKey.set(`code:${normalizeUnitKey(l.maLienDoi)}`, idx);
        schoolByKey.set(`name:${l.donViId}:${normalizeUnitKey(l.tenLienDoi)}`, idx);
      }
    });

    const touchedWardIds = new Set<string>();

    rows.forEach((r, idx) => {
      const wName = String(r.tenDonVi || '').trim();
      const sName = String(r.tenLienDoi || '').trim();
      if (!wName || !sName) return;

      const rawWCode = String(r.maDonVi || '').trim();
      const wNameKey = `name:${normalizeUnitKey(wName)}`;
      let ward = wardByKey.get(wNameKey) || (rawWCode ? wardByKey.get(`code:${normalizeUnitKey(rawWCode)}`) : undefined);
      if (!ward) {
        let wCode = rawWCode || makeUnitSlug('XP', wName);
        if (!rawWCode && wardByKey.has(`code:${normalizeUnitKey(wCode)}`)) {
          let suffix = 2;
          while (wardByKey.has(`code:${normalizeUnitKey(`${wCode}${suffix}`)}`)) suffix += 1;
          wCode = `${wCode}${suffix}`;
        }
        ward = {
          donViId: `DV-${Date.now().toString(36).toUpperCase()}-${idx + 1}`,
          maDonVi: wCode,
          tenDonVi: wName,
          loaiDonVi: r.loaiDonVi === 'XA' ? 'XA' : 'PHUONG',
          parentId: 'DV-TPCT',
          soLienDoiKeHoach: 0,
          ngayHieuLuc: today,
          recordStatus: 'ACTIVE',
          ghiChu: '',
        };
        nextWards.push(ward);
        wardByKey.set(`code:${normalizeUnitKey(wCode)}`, ward);
        wardByKey.set(wNameKey, ward);
        addedWards += 1;
      }
      touchedWardIds.add(ward.donViId);

      const rawSCode = String(r.maLienDoi || '').trim();
      const sNameKey = `name:${ward.donViId}:${normalizeUnitKey(sName)}`;
      const existingIdx =
        (rawSCode ? schoolByKey.get(`code:${normalizeUnitKey(rawSCode)}`) : undefined) ??
        schoolByKey.get(sNameKey);

      if (existingIdx !== undefined) {
        const old = nextSchools[existingIdx];
        nextSchools[existingIdx] = {
          ...old,
          donViId: ward.donViId,
          tenLienDoi: sName,
          tenTruong: String(r.tenTruong || sName).trim(),
          capHoc: r.capHoc || old.capHoc,
          giaoVienTPT: r.giaoVienTPT || old.giaoVienTPT,
          emailTPT: r.emailTPT || old.emailTPT,
          tongSoThieuNhi: r.tongSoThieuNhi > 0 ? r.tongSoThieuNhi : old.tongSoThieuNhi,
          recordStatus: 'ACTIVE',
          updatedAt: now,
        };
        updatedSchools += 1;
      } else {
        let sCode = rawSCode || makeUnitSlug('LD', sName);
        if (!rawSCode && schoolByKey.has(`code:${normalizeUnitKey(sCode)}`)) {
          let suffix = 2;
          while (schoolByKey.has(`code:${normalizeUnitKey(`${sCode}${suffix}`)}`)) suffix += 1;
          sCode = `${sCode}${suffix}`;
        }
        const newIdx = nextSchools.length;
        nextSchools.push({
          lienDoiId: `LD-${Date.now().toString(36).toUpperCase()}-${idx + 1}`,
          maLienDoi: sCode,
          donViId: ward.donViId,
          tenLienDoi: sName,
          tenTruong: String(r.tenTruong || sName).trim(),
          capHoc: r.capHoc || 'TIEU_HOC',
          hieuTruong: '',
          giaoVienTPT: String(r.giaoVienTPT || '').trim(),
          emailTPT: String(r.emailTPT || '').trim(),
          tongSoHocSinh: Math.max(0, Number(r.tongSoThieuNhi) || 0),
          tongSoThieuNhi: Math.max(0, Number(r.tongSoThieuNhi) || 0),
          tongSoDoiVien: 0,
          tongSoSaoNhiDong: 0,
          soChiDoi: 0,
          soLopNhiDong: 0,
          coChiBoDang: false,
          datChuanLienDoi: false,
          sapNhapTuLienDoiId: '',
          recordStatus: 'ACTIVE',
          createdAt: now,
          updatedAt: now,
        });
        schoolByKey.set(`code:${normalizeUnitKey(sCode)}`, newIdx);
        schoolByKey.set(sNameKey, newIdx);
        addedSchools += 1;
      }
    });

    const activeCountByWard = new Map<string, number>();
    nextSchools.forEach((l) => {
      if (l.recordStatus === 'ACTIVE') {
        activeCountByWard.set(l.donViId, (activeCountByWard.get(l.donViId) || 0) + 1);
      }
    });

    const finalWards = nextWards.map((d) =>
      touchedWardIds.has(d.donViId)
        ? { ...d, soLienDoiKeHoach: activeCountByWard.get(d.donViId) || d.soLienDoiKeHoach }
        : d
    );

    setDb((prev) => ({
      ...prev,
      DON_VI: finalWards,
      LIEN_DOI: nextSchools,
      AUDIT_LOG: appendAudit(prev, {
        action: 'CREATE',
        tableName: 'LIEN_DOI',
        recordId: `BATCH-${Date.now().toString(36).toUpperCase()}`,
        summary: `Nhập lô danh mục (${replaceMode ? 'thay thế mẫu' : 'bổ sung'}): +${addedWards} xã/phường, +${addedSchools} Liên đội mới, ${updatedSchools} cập nhật.`,
      }),
    }));

    notify(
      'success',
      `Đã nạp danh mục thành công: +${addedWards} xã/phường, +${addedSchools} Liên đội mới (${updatedSchools} cập nhật).`
    );
  }

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#123B64] text-white">
      {/* Brand Lockup */}
      <div className="px-4 py-4 border-b border-white/12 flex items-center gap-3 shrink-0">
        <div className="w-9 h-9 rounded-lg bg-[#D5A443]/20 border border-[#D5A443]/50 flex items-center justify-center shrink-0">
          <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none">
            <path d="M12 3l2.6 5.27 5.82.85-4.21 4.1.99 5.79L12 16.28l-5.2 2.73.99-5.79-4.21-4.1 5.82-.85L12 3z" fill="#D5A443" />
          </svg>
        </div>
        <div className="min-w-0">
          <div className="text-sm font-bold leading-tight truncate">Công tác Đội TP Cần Thơ</div>
          <div className="text-xs text-white/80 truncate flex items-center gap-1.5 mt-0.5">
            <span>Năm học {db.schoolYear}</span>
            {isReadOnlyYear && (
              <span className="px-1.5 py-0.5 bg-[#F59E0B]/25 text-[#FCD34D] rounded text-xs font-semibold">
                Chỉ xem
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="px-2.5 mb-1.5 text-xs font-semibold text-white/75 tracking-wide">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items
                .filter((item) => !(item.key === 'van-ban' && isSchoolAccountUser(activeUser)))
                .map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.key;
                return (
                  <button
                    key={item.key}
                    onClick={() => {
                      setActiveNav(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#1976D2] text-white font-semibold'
                        : 'text-white/90 hover:bg-white/12 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0 opacity-95" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom school year info */}
      <div className="px-4 py-3 border-t border-white/12 text-xs text-white/75 shrink-0">
        Đội TNTP Hồ Chí Minh · TP Cần Thơ
      </div>
    </div>
  );

  if (!authenticatedUser) {
    const totalWards = db.DON_VI.filter(
      (d) => d.recordStatus === 'ACTIVE' && d.loaiDonVi !== 'THANH_PHO'
    ).length;
    const totalSchools = db.LIEN_DOI.filter((l) => l.recordStatus === 'ACTIVE').length;
    return (
      <LoginScreen
        schoolYear={db.schoolYear}
        totalWards={totalWards}
        totalSchools={totalSchools}
        errorMessage={loginError}
        lockedUntil={lockedUntil}
        onSubmit={handleLoginSubmit}
        onGoogleSignIn={() => void handleGoogleSignIn()}
        googleLoading={googleLoading}
        onClearError={() => setLoginError('')}
      />
    );
  }

  return (
    <div className="min-h-screen flex bg-[#F5F8FC]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[256px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[264px] h-full shadow-2xl">{sidebarContent}</div>
          <div className="flex-1 bg-black/40" onClick={() => setMobileMenuOpen(false)}>
            <button
              className="m-3 p-2 bg-white rounded-full text-[#123B64]"
              aria-label="Đóng menu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-30 bg-white border-b border-[#DCE5F0] px-4 lg:px-6 h-16 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#123B64] hover:bg-[#EAF3FC] rounded-lg cursor-pointer"
              aria-label="Mở menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-sm sm:text-base font-bold text-[#123B64] truncate">
              Hệ thống Quản lý Công tác Đội Thành phố Cần Thơ
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Bộ chọn cặp Năm học của học sinh (VD: 2025-2026, 2026-2027) */}
            <div className="flex items-center gap-1.5">
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[13px] font-medium ${
                  isReadOnlyYear
                    ? 'bg-[#FFFBEB] border-[#FCD34D] text-[#92400E]'
                    : 'bg-[#EAF3FC] border-[#C8DDF3] text-[#123B64]'
                }`}
              >
                {isReadOnlyYear ? (
                  <Lock className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
                ) : (
                  <Calendar className="w-3.5 h-3.5 text-[#1976D2] shrink-0" />
                )}
                <span className="hidden sm:inline font-semibold">Năm học:</span>
                <select
                  aria-label="Chọn Năm học"
                  disabled={cloudBusy}
                  value={db.schoolYear}
                  onChange={(e) => void handleSwitchSchoolYear(e.target.value)}
                  className="bg-transparent font-mono font-bold focus:outline-none cursor-pointer disabled:opacity-50"
                >
                  {availableSchoolYears.map((sy) => (
                    <option key={sy} value={sy} className="text-[#12263A] bg-white font-sans">
                      {sy} {sy === currentSchoolYear ? '(Hiện hành)' : '(Lưu trữ - Chỉ đọc)'}
                    </option>
                  ))}
                </select>
              </div>
              {isCityLevel(activeUser) && (
                <button
                  type="button"
                  title="Mở hoặc chuyển Năm học hiện hành mới (VD: 2027-2028)"
                  onClick={() => {
                    const curStart = Number(currentSchoolYear.slice(0, 4)) || 2026;
                    setNextAcademicYearInput(`${curStart + 1}-${curStart + 2}`);
                    setYearModalOpen(true);
                  }}
                  className="hidden xl:inline-flex items-center gap-1 px-2.5 py-1.5 text-[13px] font-medium text-[#123B64] bg-white hover:bg-[#F5F8FC] border border-[#DCE5F0] rounded-md cursor-pointer whitespace-nowrap"
                >
                  <PlusCircle className="w-3.5 h-3.5 text-[#1976D2]" />
                  <span>Năm học mới</span>
                </button>
              )}
            </div>

            <div className="hidden md:flex items-center gap-2 text-right min-w-0">
              <UserCircle2 className="w-5 h-5 text-[#1976D2] shrink-0" />
              <div className="min-w-0 leading-tight">
                <div className="text-[13px] font-semibold text-[#123B64] truncate max-w-[200px]">
                  {activeUser.fullName}
                </div>
                <div className="text-xs text-[#475B70] truncate max-w-[200px]">
                  {activeUser.roles.map((r) => ROLE_LABELS[r]).join(', ')}
                </div>
              </div>
            </div>
            {(activeUser.passwordHash || (cloudMode === 'CLOUD' && auth.currentUser?.providerData.some((p) => p.providerId === 'password'))) && (
              <button
                onClick={() => {
                  setPwdError('');
                  setCurPassword('');
                  setNextPassword('');
                  setConfirmPassword('');
                  setPwdModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-[#123B64] bg-white hover:bg-[#F5F8FC] border border-[#DCE5F0] rounded-md cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Đổi mật khẩu</span>
              </button>
            )}
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-md cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Đăng xuất</span>
            </button>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto space-y-5">
          {isReadOnlyYear && (
            <div className="bg-[#FFFBEB] border border-[#FCD34D] rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[13px] text-[#92400E]">
              <div className="flex items-start gap-2.5">
                <Lock className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309]" />
                <div>
                  <strong>Chế độ tra cứu lịch sử (Chỉ đọc) — Năm học {db.schoolYear}:</strong> Các thao tác nhập liệu, gửi duyệt, phê duyệt, mở khóa, chấm điểm chính thức và phát hành văn bản được tự động khóa để bảo toàn dữ liệu lưu trữ. Bạn vẫn có thể tra cứu, xem giải thích điểm và xuất báo cáo Excel/Word/PDF.
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleSwitchSchoolYear(currentSchoolYear)}
                className="px-3 py-1.5 bg-[#123B64] text-white font-semibold rounded-md hover:bg-[#0D2B4A] cursor-pointer whitespace-nowrap self-start sm:self-auto"
              >
                Về năm học {currentSchoolYear} (Hiện hành)
              </button>
            </div>
          )}

          {activeUser.mustChangePassword &&
            activeUser.passwordHash &&
            (activeUser.email || '').trim().toLowerCase() !== OWNER_SUPER_ADMIN_EMAIL && (
            <div className="bg-[#FFFBEB] border border-[#FCD34D] rounded-lg px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[13px] text-[#92400E]">
              <span>
                Tài khoản <strong className="font-mono">{activeUser.username}</strong> đang dùng mật khẩu mặc định. Vui lòng đổi mật khẩu để bảo mật dữ liệu Liên đội.
              </span>
              <button
                onClick={() => {
                  setPwdError('');
                  setCurPassword('');
                  setNextPassword('');
                  setConfirmPassword('');
                  setPwdModalOpen(true);
                }}
                className="px-3 py-1.5 bg-[#B45309] text-white font-medium rounded-md hover:bg-[#92400E] cursor-pointer whitespace-nowrap self-start sm:self-auto"
              >
                Đổi mật khẩu ngay
              </button>
            </div>
          )}
          <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

          <Suspense
            fallback={
              <div className="bg-white border border-[#DCE5F0] rounded-lg p-8 text-center text-sm text-[#475B70]">
                Đang tải phân hệ làm việc...
              </div>
            }
          >
          {activeNav === 'dash-city' && (
            <DashboardsView db={db} user={activeUser} level="CITY" onNavigate={(k) => setActiveNav(k as NavKey)} />
          )}
          {activeNav === 'dash-district' && (
            <DashboardsView db={db} user={activeUser} level="DISTRICT" onNavigate={(k) => setActiveNav(k as NavKey)} />
          )}
          {activeNav === 'dash-school' && (
            <DashboardsView db={db} user={activeUser} level="SCHOOL" onNavigate={(k) => setActiveNav(k as NavKey)} />
          )}
          {activeNav === 'don-vi' && (
            <UnitDirectoryPanel
              db={db}
              user={activeUser}
              readOnly={isReadOnlyYear}
              onSaveDonVi={handleSaveDonVi}
              onSaveLienDoi={handleSaveLienDoi}
              onApproveUnit={handleApprovePendingUnit}
              onBatchImportDirectory={handleBatchImportDirectory}
              onNotify={notify}
            />
          )}
          {[
            'to-chuc-doi',
            'hoat-dong',
            'tham-gia',
            'san-choi',
            'ren-luyen',
            'ho-tro',
            'quyen-bao-ve',
            'kiem-tra',
            'doi-moi',
          ].includes(activeNav) && (
            <DataModulesView
              moduleKey={activeNav as DataModuleKey}
              db={db}
              user={activeUser}
              readOnly={isReadOnlyYear}
              onSaveRecord={handleSaveRecord}
              onTransitionStatus={handleTransitionStatus}
              onUnlockRecord={handleUnlockRecord}
              onNotify={notify}
            />
          )}
          {activeNav === 'scoring' && (
            <ScoringView
              db={db}
              user={activeUser}
              readOnly={isReadOnlyYear}
              onSaveScoringRun={handleSaveScoringRun}
              onToggleNA={handleToggleNA}
              onNotify={notify}
            />
          )}
          {activeNav === 'reports' && (
            <ReportsView
              db={db}
              user={activeUser}
              readOnly={isReadOnlyYear}
              onSaveReport={handleSaveReport}
              onTransitionReportStatus={handleTransitionSavedReportStatus}
              onDeleteReport={handleDeleteSavedReport}
              onNotify={notify}
            />
          )}
          {activeNav === 'van-ban' && (
            <VanBanView
              db={db}
              user={activeUser}
              readOnly={isReadOnlyYear}
              cloudMode={cloudMode}
              onSendDispatch={handleSendDispatch}
              onSaveReceipt={handleSaveDispatchReceipt}
              onArchiveDispatch={handleArchiveDispatch}
              onLoadReceipts={fetchCloudDispatchReceipts}
              onNotify={notify}
            />
          )}
          {activeNav === 'users' && (
            <AdminSystemView
              tab="users"
              db={db}
              user={activeUser}
              cloudMode={cloudMode}
              cloudBusy={cloudBusy || googleLoading}
              cloudProgress={cloudProgress}
              onSyncCatalogToCloud={() => void handleSyncCatalogToCloud()}
              onProvisionCloudAccounts={(scope) => void handleProvisionCloudAccounts(scope)}
              onRefreshFromCloud={() => void handleRefreshFromCloud()}
              onConnectGoogle={() => void handleGoogleSignIn(true)}
              onAddUser={handleAddUser}
              onUpdateUser={handleUpdateUser}
              onDeleteUser={handleDeleteUser}
              onToggleUserActive={handleToggleUserActive}
              onProvisionWardAccounts={handleProvisionWardAccounts}
              onProvisionSchoolAccounts={handleProvisionSchoolAccounts}
              onResetPassword={handleResetUserPassword}
              onRestoreJson={(txt, opts) => void handleRestoreJson(txt, opts)}
              onResetDemo={IS_PRODUCTION_ENV ? undefined : handleResetDemo}
              onNotify={notify}
            />
          )}
          {activeNav === 'audit' && (
            <AdminSystemView
              tab="audit"
              db={db}
              user={activeUser}
              cloudMode={cloudMode}
              cloudBusy={cloudBusy}
              cloudProgress={cloudProgress}
              onSyncCatalogToCloud={() => void handleSyncCatalogToCloud()}
              onProvisionCloudAccounts={(scope) => void handleProvisionCloudAccounts(scope)}
              onRefreshFromCloud={() => void handleRefreshFromCloud()}
              onAddUser={handleAddUser}
              onUpdateUser={handleUpdateUser}
              onDeleteUser={handleDeleteUser}
              onToggleUserActive={handleToggleUserActive}
              onProvisionSchoolAccounts={handleProvisionSchoolAccounts}
              onResetPassword={handleResetUserPassword}
              onRestoreJson={(txt, opts) => void handleRestoreJson(txt, opts)}
              onResetDemo={IS_PRODUCTION_ENV ? undefined : handleResetDemo}
              onNotify={notify}
            />
          )}
          {activeNav === 'backup' && (
            <AdminSystemView
              tab="backup"
              db={db}
              user={activeUser}
              cloudMode={cloudMode}
              cloudBusy={cloudBusy}
              cloudProgress={cloudProgress}
              onSyncCatalogToCloud={() => void handleSyncCatalogToCloud()}
              onProvisionCloudAccounts={(scope) => void handleProvisionCloudAccounts(scope)}
              onRefreshFromCloud={() => void handleRefreshFromCloud()}
              onAddUser={handleAddUser}
              onUpdateUser={handleUpdateUser}
              onDeleteUser={handleDeleteUser}
              onToggleUserActive={handleToggleUserActive}
              onProvisionSchoolAccounts={handleProvisionSchoolAccounts}
              onResetPassword={handleResetUserPassword}
              onRestoreJson={(txt, opts) => void handleRestoreJson(txt, opts)}
              onResetDemo={IS_PRODUCTION_ENV ? undefined : handleResetDemo}
              onNotify={notify}
            />
          )}
          {activeNav === 'apps-script' && <AppsScriptHubView onNotify={notify} />}
          </Suspense>
        </main>
      </div>

      <Modal
        open={yearModalOpen}
        title="Mở / Chuyển Năm học hiện hành"
        subtitle="Thiết lập cặp Năm học của học sinh (ví dụ: 2026-2027, 2027-2028). Các năm học cũ sẽ tự động chuyển sang chế độ chỉ đọc (Read-only)."
        onClose={() => setYearModalOpen(false)}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleActivateCurrentSchoolYear(nextAcademicYearInput);
          }}
          className="space-y-4 text-sm"
        >
          <div className="bg-[#EAF3FC] border border-[#C8DDF3] rounded-lg p-3 text-[13px] text-[#123B64] leading-relaxed">
            Năm học hiện hành đang áp dụng: <strong className="font-mono">{currentSchoolYear}</strong>. Khi chuyển sang năm học mới, toàn bộ số liệu và cấu hình miễn trừ N/A của năm học trước vẫn được giữ nguyên để tra cứu.
          </div>
          <div>
            <label className="block text-[13px] font-medium text-[#475B70] mb-1">
              Cặp Năm học mới (định dạng YYYY-YYYY, năm sau = năm trước + 1) *
            </label>
            <input
              type="text"
              value={nextAcademicYearInput}
              onChange={(e) => setNextAcademicYearInput(e.target.value)}
              placeholder="VD: 2027-2028"
              className="w-full px-3 py-2 text-sm font-mono border border-[#DCE5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1976D2]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#DCE5F0]">
            <button
              type="button"
              onClick={() => setYearModalOpen(false)}
              className="px-4 py-2 text-[13px] border border-[#DCE5F0] rounded-lg cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-[13px] font-semibold text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-lg cursor-pointer"
            >
              Kích hoạt Năm học hiện hành
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={pwdModalOpen}
        title="Đổi mật khẩu tài khoản"
        onClose={() => setPwdModalOpen(false)}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleChangeOwnPasswordSubmit();
          }}
          className="space-y-3.5 text-sm"
        >
          <p className="text-[13px] text-[#475B70]">
            Tài khoản: <strong className="font-mono text-[#123B64]">{activeUser.username || activeUser.email}</strong>
          </p>
          {pwdError && (
            <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] px-3 py-2 rounded-lg text-[13px]">
              {pwdError}
            </div>
          )}
          <div>
            <label className="block text-[13px] font-medium text-[#475B70] mb-1">Mật khẩu hiện tại</label>
            <input
              type="password"
              value={curPassword}
              onChange={(e) => setCurPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg"
            />
          </div>
          <div>
            <label className="block text-[13px] font-medium text-[#475B70] mb-1">Mật khẩu mới (tối thiểu 8 ký tự)</label>
            <input
              type="password"
              value={nextPassword}
              onChange={(e) => setNextPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg"
            />
          </div>
          <div>
            <label className="block text-[13px] font-medium text-[#475B70] mb-1">Nhập lại mật khẩu mới</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#DCE5F0] rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#DCE5F0]">
            <button
              type="button"
              onClick={() => setPwdModalOpen(false)}
              className="px-4 py-2 text-[13px] border border-[#DCE5F0] rounded-lg cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-[13px] font-medium text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-lg cursor-pointer"
            >
              Lưu mật khẩu mới
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
