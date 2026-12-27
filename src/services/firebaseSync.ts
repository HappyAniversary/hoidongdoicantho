import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from 'firebase/auth';
import {
  CollectionReference,
  DocumentData,
  Query,
  QueryConstraint,
  QueryDocumentSnapshot,
  QuerySnapshot,
  Timestamp,
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  firebaseConfig,
  getProvisionerAuth,
  handleFirestoreError,
  usernameToAuthEmail,
} from '../firebase';
import {
  AuditLogEntry,
  BaoCaoRecord,
  ConfigEntry,
  DatabaseState,
  DonVi,
  LienDoi,
  RoleCode,
  SanChoiTW,
  ScoringRunRecord,
  UserAccount,
  VanBanReceipt,
  VanBanRecord,
  WorkflowStatus,
} from '../types/schema';
import { OWNER_SUPER_ADMIN_EMAIL, isAdminRoles } from './authService';
import {
  DEFAULT_SCHOOL_PASSWORD,
  ensureCityAdminAccounts,
  ensureSchoolAccounts,
  ensureWardAccounts,
  normalizeUsername,
} from './schoolAccounts';

export const BUSINESS_TABLES = [
  'TO_CHUC_DOI',
  'HOAT_DONG',
  'THAM_GIA',
  'THAM_GIA_SAN_CHOI',
  'REN_LUYEN',
  'HO_TRO',
  'QUYEN_TRE_EM',
  'BAO_VE_TRE_EM',
  'KIEM_TRA',
  'DOI_MOI',
] as const;

export const TABLE_PK_MAP: Record<string, string> = {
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

export interface CloudUserBinding {
  uid: string;
  userId: string;
  username?: string;
  authEmail?: string;
  roles: RoleCode[];
  donViIds: string[];
  lienDoiIds: string[];
  active: boolean;
}

export interface ProvisionSummary {
  total: number;
  created: number;
  linkedExisting: number;
  skippedChangedPassword: number;
  failed: number;
  errors: string[];
}

export interface CloudSyncSummary {
  donVi: number;
  lienDoi: number;
  sanChoi: number;
  users: number;
  config: number;
  records: number;
  reports: number;
  scoringRuns: number;
  dispatches?: number;
}

export interface FetchCloudOptions {
  schoolYear?: string;
  forceRefreshCatalog?: boolean;
  includeReportsAndScoring?: boolean;
}

type ConfirmedNAMap = DatabaseState['confirmedNA'];

export interface CatalogSnapshotPayload {
  catalogVersion: string;
  donVi: DonVi[];
  lienDoi: LienDoi[];
  configs: ConfigEntry[];
  sanChoi: SanChoiTW[];
  confirmedNAByYear: Record<string, ConfirmedNAMap>;
}

interface CloudCatalogCache {
  version: string;
  cachedAt: number;
  donVi: DonVi[];
  lienDoi: LienDoi[];
  configs: ConfigEntry[];
  sanChoiByYear: Record<string, SanChoiTW[]>;
  confirmedNAByYear: Record<string, ConfirmedNAMap>;
  legacyConfirmedNA?: ConfirmedNAMap;
}

interface SessionBootstrapProbe {
  version: string;
  catalogVersion: string;
  snapshotVersion: string;
  checkedAt: number;
}

interface RecordsDeltaCachePayload {
  syncedAtMs: number;
  recordsById: Record<string, Record<string, unknown>>;
}

const CACHE_NS = `${firebaseConfig.projectId || 'ct'}_${firebaseConfig.firestoreDatabaseId || 'default'}`;
const CATALOG_CACHE_STORAGE_KEY = `cantho_cloud_catalog_cache_v3:${CACHE_NS}`;
const SESSION_PROBE_STORAGE_KEY = `cantho_cloud_bootstrap_probe_v3:${CACHE_NS}`;
const RECORDS_DELTA_PREFIX = `cantho_cloud_records_delta_v1:${CACHE_NS}`;
const LAST_LOGIN_TOUCH_PREFIX = `cantho_last_login_touch_v1:${CACHE_NS}`;
const SESSION_PROBE_TTL_MS = 10 * 60 * 1000; // 10 phút trong cùng tab để tránh đọc lại sentinel
const CATALOG_CACHE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000; // 1 năm — chỉ làm mới khi catalogVersion trên Cloud thay đổi (chống bão Cold-Cache hàng tháng)
const LAST_LOGIN_WRITE_THROTTLE_MS = 12 * 60 * 60 * 1000; // Tối đa 1 lần ghi lastLoginAt / 12 giờ / user
const DEFAULT_PAGE_SIZE = 500;
const MAX_PAGINATION_PAGES = 100; // Tối đa 50.000 bản ghi/truy vấn

let memoryCatalogCache: CloudCatalogCache | null = null;
const memoryRecordsDeltaCache = new Map<string, RecordsDeltaCachePayload>();
const inflightBindingPromises = new Map<string, Promise<CloudUserBinding | null>>();
const inflightStatePromises = new Map<string, Promise<{ state: DatabaseState; bootstrapped: boolean }>>();
let catalogCacheHits = 0;
let catalogCacheMisses = 0;

/**
 * Đăng nhập Email/Password kèm cơ chế tự thử lại có Jitter ngẫu nhiên (350–1200ms)
 * giúp 400 cán bộ/giáo viên dùng chung 1 mạng Wi-Fi hội trường (NAT IP) không bị nghẽn đột thời.
 */
export async function signInWithEmailJitterRetry(email: string, password: string) {
  const maxRetries = 2;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await signInWithEmailAndPassword(auth, email, password);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const isTransientBurst =
        code === 'auth/network-request-failed' || code === 'auth/too-many-requests';
      if (!isTransientBurst || attempt >= maxRetries) {
        throw err;
      }
      const jitterMs = Math.round(350 * Math.pow(1.8, attempt) + Math.random() * 850);
      await new Promise((resolve) => setTimeout(resolve, jitterMs));
    }
  }
  return signInWithEmailAndPassword(auth, email, password);
}

function safeId(raw: string): string {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `ID_${Date.now().toString(36).toUpperCase()}`;
}

function clip(val: unknown, max: number): string {
  return String(val ?? '').slice(0, max);
}

export function isValidAcademicYearPair(sy?: string): boolean {
  const m = /^(\d{4})-(\d{4})$/.exec(String(sy || '').trim());
  if (!m) return false;
  const start = Number(m[1]);
  const end = Number(m[2]);
  return start >= 2020 && start <= 2100 && end === start + 1;
}

export function normalizeSchoolYear(sy?: string, fallback = '2026-2027'): string {
  const s = String(sy || '').trim();
  if (isValidAcademicYearPair(s)) return s;
  return isValidAcademicYearPair(fallback) ? fallback : '2026-2027';
}

/**
 * Sinh danh sách các cặp Năm học của học sinh (VD: 2026-2027, 2025-2026, 2024-2025, 2023-2024)
 * sắp xếp giảm dần để năm học mới nhất ở đầu danh sách.
 */
export function buildAcademicYearOptions(
  currentSchoolYear = '2026-2027',
  extraYears: Array<string | undefined> = []
): string[] {
  const normalizedCurrent = normalizeSchoolYear(currentSchoolYear);
  const startYear = Number(normalizedCurrent.slice(0, 4));
  const yearSet = new Set<string>([normalizedCurrent]);

  for (let offset = 1; offset <= 3; offset += 1) {
    const y = startYear - offset;
    yearSet.add(`${y}-${y + 1}`);
  }

  extraYears.forEach((raw) => {
    if (raw && isValidAcademicYearPair(raw)) {
      yearSet.add(raw.trim());
    }
  });

  return Array.from(yearSet).sort((a, b) => b.localeCompare(a));
}

export function confirmedNAConfigId(schoolYear?: string): string {
  return `confirmedNA_${normalizeSchoolYear(schoolYear)}`;
}

function readStoredCatalogCache(): CloudCatalogCache | null {
  if (memoryCatalogCache) return memoryCatalogCache;
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      window.sessionStorage.getItem(CATALOG_CACHE_STORAGE_KEY) ||
      window.localStorage.getItem(CATALOG_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CloudCatalogCache;
    if (
      parsed &&
      typeof parsed.version === 'string' &&
      Array.isArray(parsed.donVi) &&
      Array.isArray(parsed.lienDoi) &&
      Array.isArray(parsed.configs)
    ) {
      parsed.sanChoiByYear = parsed.sanChoiByYear || {};
      parsed.confirmedNAByYear = parsed.confirmedNAByYear || {};
      memoryCatalogCache = parsed;
      return parsed;
    }
  } catch {
    // Ignore storage parse error
  }
  return null;
}

function writeStoredCatalogCache(cache: CloudCatalogCache): void {
  memoryCatalogCache = cache;
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify(cache);
  try {
    window.sessionStorage.setItem(CATALOG_CACHE_STORAGE_KEY, serialized);
  } catch {
    // Ignore sessionStorage quota error
  }
  try {
    window.localStorage.setItem(CATALOG_CACHE_STORAGE_KEY, serialized);
  } catch {
    // Ignore localStorage quota error
  }
}

function readSessionBootstrapProbe(): SessionBootstrapProbe | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_PROBE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionBootstrapProbe;
    if (
      parsed &&
      typeof parsed.version === 'string' &&
      parsed.version &&
      Date.now() - parsed.checkedAt < SESSION_PROBE_TTL_MS
    ) {
      return parsed;
    }
  } catch {
    // Ignore parse error
  }
  return null;
}

function writeSessionBootstrapProbe(
  version: string,
  catalogVersion: string,
  snapshotVersion: string
): void {
  if (typeof window === 'undefined' || !version) return;
  try {
    const payload: SessionBootstrapProbe = {
      version,
      catalogVersion,
      snapshotVersion,
      checkedAt: Date.now(),
    };
    window.sessionStorage.setItem(SESSION_PROBE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage error
  }
}

export function invalidateCloudCatalogCache(): void {
  memoryCatalogCache = null;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(CATALOG_CACHE_STORAGE_KEY);
    window.sessionStorage.removeItem(SESSION_PROBE_STORAGE_KEY);
    window.localStorage.removeItem(CATALOG_CACHE_STORAGE_KEY);
  } catch {
    // Ignore storage error
  }
}

export function getCloudCatalogCacheStats() {
  const cached = readStoredCatalogCache();
  return {
    hasCache: Boolean(cached),
    version: cached?.version || null,
    cachedAt: cached?.cachedAt || null,
    hits: catalogCacheHits,
    misses: catalogCacheMisses,
  };
}

/**
 * Truy vấn phân trang bằng cursor (orderBy documentId + startAfter) để tải đầy đủ
 * toàn bộ dữ liệu thực tế (239 Liên đội × 10 bảng nghiệp vụ, 342 đơn vị, ~345 tài khoản)
 * mà không bị cắt thiếu bởi giới hạn limit(...) cố định.
 */
async function fetchPaginatedDocs(
  colRef: CollectionReference<DocumentData>,
  constraints: QueryConstraint[] = [],
  pageSize: number = DEFAULT_PAGE_SIZE,
  maxPages: number = MAX_PAGINATION_PAGES
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const allDocs: QueryDocumentSnapshot<DocumentData>[] = [];
  let lastDoc: QueryDocumentSnapshot<DocumentData> | null = null;

  try {
    for (let page = 0; page < maxPages; page += 1) {
      const q: Query<DocumentData> = lastDoc
        ? query(colRef, ...constraints, orderBy(documentId()), startAfter(lastDoc), limit(pageSize))
        : query(colRef, ...constraints, orderBy(documentId()), limit(pageSize));
      const snap: QuerySnapshot<DocumentData> = await getDocs(q);
      allDocs.push(...snap.docs);
      if (snap.docs.length < pageSize) break;
      lastDoc = snap.docs[snap.docs.length - 1];
    }
    return allDocs;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const msg = err instanceof Error ? err.message : String(err);
    // Fallback an toàn trong thời gian chờ Firestore tạo xong Composite Index
    if (code === 'failed-precondition' || msg.includes('requires an index')) {
      console.warn('Composite index đang khởi tạo, chuyển sang truy vấn dự phòng:', msg);
      const fallbackSnap = await getDocs(query(colRef, ...constraints, limit(5000)));
      return fallbackSnap.docs;
    }
    throw err;
  }
}

async function fetchExistingIdsPaginated(colName: string): Promise<Set<string>> {
  try {
    const docs = await fetchPaginatedDocs(collection(db, colName), [], DEFAULT_PAGE_SIZE);
    return new Set(docs.map((d) => d.id));
  } catch {
    return new Set<string>();
  }
}

function extractBootstrapMeta(data: DocumentData): {
  version: string;
  catalogVersion: string;
  snapshotVersion: string;
} {
  const tsMillis =
    data.updatedAt && typeof data.updatedAt.toMillis === 'function'
      ? String(data.updatedAt.toMillis())
      : '';
  let catalogVersion = '';
  let snapshotVersion = '';
  try {
    const parsed = JSON.parse(String(data.value || '{}')) as {
      catalogVersion?: string | number;
      snapshotVersion?: string | number;
      syncedAt?: string;
    };
    catalogVersion = String(parsed.catalogVersion || parsed.syncedAt || '');
    snapshotVersion = String(parsed.snapshotVersion || '');
  } catch {
    catalogVersion = String(data.value || '').slice(0, 64);
  }
  const version = catalogVersion || [tsMillis, catalogVersion].filter(Boolean).join(':') || 'v1';
  return { version, catalogVersion, snapshotVersion };
}

async function probeCloudBootstrap(
  forceNetwork = false
): Promise<{
  bootstrapped: boolean;
  version: string;
  catalogVersion: string;
  snapshotVersion: string;
}> {
  if (!auth.currentUser) {
    return { bootstrapped: false, version: '', catalogVersion: '', snapshotVersion: '' };
  }
  if (!forceNetwork) {
    const sessionProbe = readSessionBootstrapProbe();
    const existingCache = readStoredCatalogCache();
    if (sessionProbe && existingCache && existingCache.version === sessionProbe.version) {
      return {
        bootstrapped: true,
        version: sessionProbe.version,
        catalogVersion: sessionProbe.catalogVersion || sessionProbe.version,
        snapshotVersion: sessionProbe.snapshotVersion || '',
      };
    }
  }
  try {
    const snap = await getDoc(doc(db, 'config', 'cloudBootstrap'));
    if (!snap.exists()) {
      return { bootstrapped: false, version: '', catalogVersion: '', snapshotVersion: '' };
    }
    const meta = extractBootstrapMeta(snap.data());
    writeSessionBootstrapProbe(meta.version, meta.catalogVersion, meta.snapshotVersion);
    return { bootstrapped: true, ...meta };
  } catch {
    return { bootstrapped: false, version: '', catalogVersion: '', snapshotVersion: '' };
  }
}

async function bumpCloudCatalogVersion(
  extraMeta?: Record<string, unknown>,
  patchSnapshot?: (prev: CatalogSnapshotPayload) => CatalogSnapshotPayload
): Promise<void> {
  invalidateCloudCatalogCache();
  const actorUid = auth.currentUser?.uid;
  if (!actorUid) return;
  try {
    const nextVer = String(Date.now());
    let nextSnapshotVer = '';

    if (patchSnapshot) {
      try {
        const snapRef = doc(db, 'config', 'catalogSnapshot');
        const existingSnap = await getDoc(snapRef);
        if (existingSnap.exists()) {
          const parsedSnap = JSON.parse(
            String(existingSnap.data().value || '{}')
          ) as CatalogSnapshotPayload;
          if (Array.isArray(parsedSnap.donVi) && Array.isArray(parsedSnap.lienDoi)) {
            const updatedSnap = patchSnapshot({
              ...parsedSnap,
              configs: Array.isArray(parsedSnap.configs) ? parsedSnap.configs : [],
              sanChoi: Array.isArray(parsedSnap.sanChoi) ? parsedSnap.sanChoi : [],
              confirmedNAByYear: parsedSnap.confirmedNAByYear || {},
            });
            updatedSnap.catalogVersion = nextVer;
            const serializedSnap = JSON.stringify(updatedSnap);
            if (serializedSnap.length <= 580000) {
              await setDoc(snapRef, {
                configId: 'catalogSnapshot',
                key: 'catalogSnapshot',
                value: serializedSnap,
                isOfficial: true,
                updatedBy: safeId(actorUid),
                updatedAt: serverTimestamp(),
              });
              nextSnapshotVer = nextVer;
            }
          }
        }
      } catch {
        // Fallback cleanly if catalogSnapshot does not exist or exceeds size
      }
    }

    const sentinelRef = doc(db, 'config', 'cloudBootstrap');
    const existing = await getDoc(sentinelRef);
    let prevMeta: Record<string, unknown> = {};
    if (existing.exists()) {
      try {
        prevMeta = JSON.parse(String(existing.data().value || '{}')) as Record<string, unknown>;
      } catch {
        prevMeta = {};
      }
    }
    const nextMeta = {
      ...prevMeta,
      ...(extraMeta || {}),
      catalogVersion: nextVer,
      snapshotVersion: nextSnapshotVer || '',
      updatedAtIso: new Date().toISOString(),
    };
    const sentinelValue = clip(JSON.stringify(nextMeta), 20000);
    if (existing.exists()) {
      await updateDoc(sentinelRef, {
        value: sentinelValue,
        isOfficial: true,
        updatedBy: safeId(actorUid),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(sentinelRef, {
        configId: 'cloudBootstrap',
        key: 'cloudBootstrap',
        value: sentinelValue,
        isOfficial: true,
        updatedBy: safeId(actorUid),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-admins cannot write config/cloudBootstrap; ignore silently
  }
}

function normalizeRecordStatus(status?: string): 'ACTIVE' | 'INACTIVE' | 'MERGED' | 'ARCHIVED' {
  if (status === 'INACTIVE' || status === 'MERGED' || status === 'ARCHIVED') return status;
  return 'ACTIVE';
}

export function mapFirebaseAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code || '';
  const msg = error instanceof Error ? error.message : String(error);
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Tên tài khoản hoặc mật khẩu không chính xác.';
  }
  if (code === 'auth/user-disabled') {
    return 'Tài khoản đang bị tạm khóa trên hệ thống.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Bạn đã thử đăng nhập quá nhiều lần. Vui lòng đợi ít phút rồi thử lại.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Không thể kết nối máy chủ xác thực. Vui lòng kiểm tra kết nối mạng.';
  }
  if (code === 'auth/weak-password') {
    return 'Mật khẩu mới quá yếu (cần ít nhất 6–8 ký tự).';
  }
  if (code === 'auth/requires-recent-login') {
    return 'Vui lòng đăng xuất và đăng nhập lại trước khi đổi mật khẩu.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return '';
  }
  return msg;
}

function normalizeLoaiDonVi(v?: string): 'THANH_PHO' | 'PHUONG' | 'XA' {
  if (v === 'THANH_PHO' || v === 'XA' || v === 'PHUONG') return v;
  return 'PHUONG';
}

function normalizeCapHoc(v?: string): 'TIEU_HOC' | 'THCS' | 'LIEN_CAP' {
  if (v === 'THCS' || v === 'LIEN_CAP' || v === 'TIEU_HOC') return v;
  return 'TIEU_HOC';
}

function cleanStringArray(arr: unknown, maxSize: number): string[] {
  if (!Array.isArray(arr)) return [];
  return arr.filter((x): x is string => typeof x === 'string').slice(0, maxSize);
}

function toCloudDonViDoc(d: DonVi, updatedBy: string) {
  return {
    donViId: safeId(d.donViId),
    maDonVi: clip(d.maDonVi || d.donViId || 'DV', 64) || 'DV',
    tenDonVi: clip(d.tenDonVi || d.donViId || 'Don vi', 200) || 'Don vi',
    loaiDonVi: normalizeLoaiDonVi(d.loaiDonVi),
    parentId: clip(d.parentId || '', 128),
    soLienDoiKeHoach: Number.isFinite(Number(d.soLienDoiKeHoach)) ? Number(d.soLienDoiKeHoach) : 0,
    recordStatus: normalizeRecordStatus(d.recordStatus),
    ghiChu: clip(d.ghiChu || '', 1000),
    payloadJson: clip(JSON.stringify(d), 10000),
    updatedBy: clip(updatedBy, 128),
    updatedAt: serverTimestamp(),
  };
}

function toCloudLienDoiDoc(l: LienDoi, updatedBy: string) {
  return {
    lienDoiId: safeId(l.lienDoiId),
    maLienDoi: clip(l.maLienDoi || l.lienDoiId || 'LD', 64) || 'LD',
    donViId: safeId(l.donViId),
    tenLienDoi: clip(l.tenLienDoi || l.lienDoiId || 'Lien doi', 240) || 'Lien doi',
    tenTruong: clip(l.tenTruong || l.tenLienDoi || '', 240),
    capHoc: normalizeCapHoc(l.capHoc),
    tongSoHocSinh: Number.isFinite(Number(l.tongSoHocSinh)) ? Number(l.tongSoHocSinh) : 0,
    tongSoThieuNhi: Number.isFinite(Number(l.tongSoThieuNhi)) ? Number(l.tongSoThieuNhi) : 0,
    recordStatus: normalizeRecordStatus(l.recordStatus),
    payloadJson: clip(JSON.stringify(l), 10000),
    updatedBy: clip(updatedBy, 128),
    updatedAt: serverTimestamp(),
  };
}

function toCloudSanChoiDoc(sc: SanChoiTW, fallbackSchoolYear = '2026-2027') {
  const sy = normalizeSchoolYear(sc.schoolYear || fallbackSchoolYear);
  const normalized = { ...sc, schoolYear: sy };
  return {
    sanChoiId: safeId(sc.sanChoiId),
    maSanChoi: clip(sc.maSanChoi || '', 64),
    tenSanChoi: clip(sc.tenSanChoi || sc.sanChoiId || 'San choi', 300) || 'San choi',
    schoolYear: clip(sy, 20),
    recordStatus: normalizeRecordStatus(sc.recordStatus),
    payloadJson: clip(JSON.stringify(normalized), 10000),
    updatedAt: serverTimestamp(),
  };
}

function toCloudUserProfileDoc(u: UserAccount, ownerUid?: string, authProvisioned?: boolean) {
  const loginKey = u.username ? normalizeUsername(u.username) : (u.email || '').trim().toLowerCase();
  const authEmail = loginKey ? usernameToAuthEmail(loginKey) : '';
  const payload: Record<string, unknown> = {
    userId: safeId(u.userId),
    username: clip(u.username ? normalizeUsername(u.username) : '', 80),
    authEmail: clip(authEmail, 200),
    email: clip((u.email || '').trim().toLowerCase(), 200),
    fullName: clip(u.fullName || u.username || u.email || u.userId || 'Nguoi dung', 200) || 'Nguoi dung',
    position: clip(u.position || '', 200),
    roles: cleanStringArray(u.roles, 5),
    donViIds: cleanStringArray(u.donViIds, 150),
    lienDoiIds: cleanStringArray(u.lienDoiIds, 20),
    active: Boolean(u.active),
    mustChangePassword: Boolean(u.mustChangePassword),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (ownerUid) payload.ownerUid = safeId(ownerUid);
  if (typeof authProvisioned === 'boolean') payload.authProvisioned = authProvisioned;
  if (u.lastLoginAt) payload.lastLoginAt = clip(String(u.lastLoginAt), 64);
  return payload;
}

function toCloudUserProfileUpdateDoc(u: UserAccount, ownerUid?: string, authProvisioned?: boolean) {
  const payload = toCloudUserProfileDoc(u, ownerUid, authProvisioned);
  delete payload.createdAt;
  return payload;
}

function toCloudModuleRecordDoc(
  tableName: string,
  record: Record<string, unknown>,
  ownerUid: string,
  fallbackSchoolYear: string
) {
  const pk = TABLE_PK_MAP[tableName];
  const rawId = pk ? String(record[pk] || '') : '';
  const recordId = safeId(rawId || `${tableName.slice(0, 3)}_${Date.now().toString(36)}`);
  const validStatuses: WorkflowStatus[] = [
    'DRAFT',
    'SUBMITTED',
    'UNDER_REVIEW',
    'NEED_REVISION',
    'APPROVED',
    'LOCKED',
  ];
  const st = validStatuses.includes(record.status as WorkflowStatus)
    ? (record.status as WorkflowStatus)
    : 'DRAFT';
  const resolvedYear = normalizeSchoolYear(String(record.schoolYear || fallbackSchoolYear));
  const normalizedPayload = { ...record, schoolYear: resolvedYear };
  const summaryRaw =
    record.tenHoatDong || record.tenMoHinh || record.noiDungKiemTra || record.ghiChu || `${tableName} ${recordId}`;
  return {
    recordId,
    tableName,
    lienDoiId: safeId(String(record.lienDoiId || 'LD-UNKNOWN')),
    donViId: safeId(String(record.donViId || 'DV-TPCT')),
    ownerUid: safeId(ownerUid),
    schoolYear: resolvedYear,
    status: st,
    recordStatus: normalizeRecordStatus(String(record.recordStatus || 'ACTIVE')),
    summary: clip(summaryRaw, 2000),
    payloadJson: clip(JSON.stringify(normalizedPayload), 100000),
    version: Math.max(1, Number(record.version) || 1),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function toCloudReportDoc(
  r: BaoCaoRecord,
  ownerUid: string,
  fallbackSchoolYear = '2026-2027'
): {
  baoCaoId: string;
  title: string;
  loaiBaoCao: string;
  phamVi: BaoCaoRecord['phamVi'];
  status: WorkflowStatus;
  recordStatus: 'ACTIVE' | 'INACTIVE' | 'MERGED' | 'ARCHIVED';
  schoolYear: string;
  payloadJson: string;
  createdBy: string;
  createdAt: ReturnType<typeof serverTimestamp>;
  updatedAt: ReturnType<typeof serverTimestamp>;
  donViId?: string;
  lienDoiId?: string;
} {
  const sy = normalizeSchoolYear(r.schoolYear || fallbackSchoolYear);
  const validStatuses: WorkflowStatus[] = [
    'DRAFT',
    'SUBMITTED',
    'UNDER_REVIEW',
    'NEED_REVISION',
    'APPROVED',
    'LOCKED',
  ];
  const st = validStatuses.includes(r.status) ? r.status : 'DRAFT';
  const recSt = normalizeRecordStatus(r.recordStatus);
  const normalized: BaoCaoRecord = {
    ...r,
    schoolYear: sy,
    status: st,
    recordStatus: recSt,
  };
  const docPayload: {
    baoCaoId: string;
    title: string;
    loaiBaoCao: string;
    phamVi: BaoCaoRecord['phamVi'];
    status: WorkflowStatus;
    recordStatus: 'ACTIVE' | 'INACTIVE' | 'MERGED' | 'ARCHIVED';
    schoolYear: string;
    payloadJson: string;
    createdBy: string;
    createdAt: ReturnType<typeof serverTimestamp>;
    updatedAt: ReturnType<typeof serverTimestamp>;
    donViId?: string;
    lienDoiId?: string;
  } = {
    baoCaoId: safeId(r.baoCaoId),
    title: clip(r.tieuDe || r.baoCaoId, 300),
    loaiBaoCao: clip(r.loaiBaoCao, 64),
    phamVi: r.phamVi,
    status: st,
    recordStatus: recSt,
    schoolYear: clip(sy, 20),
    payloadJson: clip(JSON.stringify(normalized), 200000),
    createdBy: safeId(ownerUid),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (r.donViId) docPayload.donViId = safeId(r.donViId);
  if (r.lienDoiId) docPayload.lienDoiId = safeId(r.lienDoiId);
  return docPayload;
}

function toCloudScoringRunDoc(r: ScoringRunRecord, ownerUid: string, fallbackSchoolYear = '2026-2027') {
  const sy = normalizeSchoolYear(r.schoolYear || fallbackSchoolYear);
  const normalized = { ...r, schoolYear: sy };
  return {
    runId: safeId(r.chamDiemId),
    scopeType: r.phamVi,
    scopeId: safeId(r.lienDoiId || r.donViId || 'DV-TPCT'),
    schoolYear: clip(sy, 20),
    totalScore: Number(r.finalScore100) || 0,
    payloadJson: clip(JSON.stringify(normalized), 200000),
    createdBy: safeId(ownerUid),
    createdAt: serverTimestamp(),
  };
}

/**
 * Resolves the signed-in Firebase Auth user's RBAC binding.
 * Fast-path: reads verified JWT Custom Claims (`ctRoles`, `ctDonViIds`, `ctLienDoiIds`, `ctUserId`)
 * in 0ms with 0 Firestore reads, and deduplicates concurrent in-flight lookups per UID.
 */
export async function getOrBootstrapUserBinding(
  fallbackUsers: UserAccount[]
): Promise<CloudUserBinding | null> {
  const fbUser = auth.currentUser;
  if (!fbUser) return null;

  const uid = fbUser.uid;
  const existingInflight = inflightBindingPromises.get(uid);
  if (existingInflight) return existingInflight;

  const task = (async (): Promise<CloudUserBinding | null> => {
    const email = (fbUser.email || '').trim().toLowerCase();
    const isOwner = fbUser.emailVerified && email === OWNER_SUPER_ADMIN_EMAIL;

    // 1. Zero-Read Fast-Path via Firebase Auth Custom Claims (minted by provisionAccounts.ts)
    try {
      const tokenRes = await fbUser.getIdTokenResult(false);
      const claims = tokenRes.claims as Record<string, unknown>;
      if (
        claims &&
        claims.ctActive === true &&
        typeof claims.ctUserId === 'string' &&
        claims.ctUserId &&
        Array.isArray(claims.ctRoles) &&
        claims.ctRoles.length > 0
      ) {
        return {
          uid,
          userId: String(claims.ctUserId),
          username: typeof claims.ctUsername === 'string' ? claims.ctUsername : undefined,
          authEmail: fbUser.email || undefined,
          roles: claims.ctRoles as RoleCode[],
          donViIds: Array.isArray(claims.ctDonViIds) ? (claims.ctDonViIds as string[]) : [],
          lienDoiIds: Array.isArray(claims.ctLienDoiIds) ? (claims.ctLienDoiIds as string[]) : [],
          active: true,
        };
      }
    } catch {
      // Fallback to Firestore userBindings/{uid}
    }

    // 2. Fallback to Firestore document /userBindings/{uid}
    try {
      const snap = await getDoc(doc(db, 'userBindings', uid));
      if (snap.exists()) {
        const data = snap.data() as CloudUserBinding;
        return data;
      }
    } catch (error) {
      if (!isOwner) {
        console.warn('Could not read userBinding:', error);
        return null;
      }
    }

    if (isOwner) {
      const ownerProfile = fallbackUsers.find(
        (u) => (u.email || '').trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL
      );
      const bindingDoc: CloudUserBinding = {
        uid,
        userId: safeId(ownerProfile?.userId || 'USR-OWNER'),
        username: OWNER_SUPER_ADMIN_EMAIL,
        authEmail: OWNER_SUPER_ADMIN_EMAIL,
        roles: ['SUPER_ADMIN', 'CITY_ADMIN'],
        donViIds: ['DV-TPCT'],
        lienDoiIds: [],
        active: true,
      };
      try {
        const existingBinding = await getDoc(doc(db, 'userBindings', uid));
        if (!existingBinding.exists()) {
          await setDoc(doc(db, 'userBindings', uid), {
            ...bindingDoc,
            boundBy: uid,
            updatedAt: serverTimestamp(),
          });
        }
        const existingAdmin = await getDoc(doc(db, 'admins', uid));
        if (!existingAdmin.exists()) {
          await setDoc(doc(db, 'admins', uid), {
            uid,
            email: OWNER_SUPER_ADMIN_EMAIL,
            role: 'SUPER_ADMIN',
            grantedBy: uid,
            createdAt: serverTimestamp(),
          });
        }
      } catch (error) {
        console.warn('Owner binding bootstrap warning:', error);
      }
      return bindingDoc;
    }

    return null;
  })();

  inflightBindingPromises.set(uid, task);
  try {
    return await task;
  } finally {
    inflightBindingPromises.delete(uid);
  }
}

export async function isCloudBootstrapped(): Promise<boolean> {
  const probe = await probeCloudBootstrap(false);
  return probe.bootstrapped;
}

export async function syncCatalogAndDataToCloud(
  state: DatabaseState,
  onProgress?: (label: string) => void
): Promise<CloudSyncSummary> {
  const fbUser = auth.currentUser;
  const actorUid = fbUser?.uid;
  if (!fbUser || !actorUid) {
    throw new Error('Bạn cần đăng nhập tài khoản Google Chủ sở hữu trước khi đồng bộ lên Cloud.');
  }
  const isOwner =
    fbUser.emailVerified && (fbUser.email || '').trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL;

  const summary: CloudSyncSummary = {
    donVi: 0,
    lienDoi: 0,
    sanChoi: 0,
    users: 0,
    config: 0,
    records: 0,
    reports: 0,
    scoringRuns: 0,
    dispatches: 0,
  };

  type WriteOp = {
    collection: string;
    id: string;
    ref: ReturnType<typeof doc>;
    createData: Record<string, unknown>;
    updateData: Record<string, unknown>;
  };

  onProgress?.('Đang kiểm tra toàn bộ dữ liệu hiện có trên Cloud (phân trang)...');
  const [
    existingDonVi,
    existingLienDoi,
    existingSanChoi,
    existingConfig,
    existingUsers,
    existingRecords,
    existingReports,
    existingScoringRuns,
    existingDispatches,
  ] = await Promise.all([
    fetchExistingIdsPaginated('donVi'),
    fetchExistingIdsPaginated('lienDoi'),
    fetchExistingIdsPaginated('sanChoi'),
    fetchExistingIdsPaginated('config'),
    fetchExistingIdsPaginated('users'),
    fetchExistingIdsPaginated('records'),
    fetchExistingIdsPaginated('reports'),
    fetchExistingIdsPaginated('scoringRuns'),
    fetchExistingIdsPaginated('dispatches'),
  ]);

  const existingByCol: Record<string, Set<string>> = {
    donVi: existingDonVi,
    lienDoi: existingLienDoi,
    sanChoi: existingSanChoi,
    config: existingConfig,
    users: existingUsers,
    records: existingRecords,
    reports: existingReports,
    scoringRuns: existingScoringRuns,
    dispatches: existingDispatches,
  };

  const ops: WriteOp[] = [];
  const activeSy = normalizeSchoolYear(state.schoolYear);

  state.DON_VI.forEach((d) => {
    const id = safeId(d.donViId);
    const full = toCloudDonViDoc(d, actorUid);
    const { donViId: _ignore, ...upd } = full;
    void _ignore;
    ops.push({ collection: 'donVi', id, ref: doc(db, 'donVi', id), createData: full, updateData: upd });
    summary.donVi += 1;
  });

  state.LIEN_DOI.forEach((l) => {
    const id = safeId(l.lienDoiId);
    const full = toCloudLienDoiDoc(l, actorUid);
    const { lienDoiId: _ignore, ...upd } = full;
    void _ignore;
    ops.push({ collection: 'lienDoi', id, ref: doc(db, 'lienDoi', id), createData: full, updateData: upd });
    summary.lienDoi += 1;
  });

  state.SAN_CHOI_TW.forEach((sc) => {
    const id = safeId(sc.sanChoiId);
    const full = toCloudSanChoiDoc(sc, activeSy);
    const { sanChoiId: _ignore, ...upd } = full;
    void _ignore;
    ops.push({ collection: 'sanChoi', id, ref: doc(db, 'sanChoi', id), createData: full, updateData: upd });
    summary.sanChoi += 1;
  });

  state.CONFIG.forEach((c) => {
    const id = safeId(c.configId);
    if (
      id === 'cloudBootstrap' ||
      id === 'catalogSnapshot' ||
      id === 'confirmedNA' ||
      id.startsWith('confirmedNA_')
    ) {
      return;
    }
    const full = {
      configId: id,
      key: clip(c.key || id, 100) || id,
      value: clip(c.value, 20000),
      isOfficial: Boolean(c.isOfficial),
      updatedBy: safeId(actorUid),
      updatedAt: serverTimestamp(),
    };
    ops.push({
      collection: 'config',
      id,
      ref: doc(db, 'config', id),
      createData: full,
      updateData: {
        value: full.value,
        isOfficial: full.isOfficial,
        updatedBy: full.updatedBy,
        updatedAt: full.updatedAt,
      },
    });
    summary.config += 1;
  });

  // Tách cấu hình miễn trừ N/A theo từng năm học: config/confirmedNA_${schoolYear}
  const naByYearToSync: Record<string, ConfirmedNAMap> = {
    ...(state.confirmedNAByYear || {}),
    [activeSy]: state.confirmedNA || {},
  };
  Object.entries(naByYearToSync).forEach(([yearKey, naMap]) => {
    const sy = normalizeSchoolYear(yearKey);
    const cfgId = confirmedNAConfigId(sy);
    const confirmedNaVal = clip(JSON.stringify(naMap || {}), 20000);
    ops.push({
      collection: 'config',
      id: cfgId,
      ref: doc(db, 'config', cfgId),
      createData: {
        configId: cfgId,
        key: cfgId,
        value: confirmedNaVal,
        isOfficial: true,
        updatedBy: safeId(actorUid),
        updatedAt: serverTimestamp(),
      },
      updateData: {
        value: confirmedNaVal,
        isOfficial: true,
        updatedBy: safeId(actorUid),
        updatedAt: serverTimestamp(),
      },
    });
    summary.config += 1;
  });

  state.USERS.forEach((u) => {
    // Non-owner CITY_ADMIN không được phép ghi đè tài khoản SUPER_ADMIN/CITY_ADMIN theo firestore.rules
    if (!isOwner && isAdminRoles(u.roles)) return;
    const id = safeId(u.userId);
    ops.push({
      collection: 'users',
      id,
      ref: doc(db, 'users', id),
      createData: toCloudUserProfileDoc(u),
      updateData: toCloudUserProfileUpdateDoc(u),
    });
    summary.users += 1;
  });

  BUSINESS_TABLES.forEach((tableName) => {
    const rows = (state[tableName as keyof DatabaseState] as unknown as Array<Record<string, unknown>>) || [];
    rows.forEach((row) => {
      const full = toCloudModuleRecordDoc(tableName, row, actorUid, activeSy);
      // Theo firestore.rules: chỉ Owner mới được CREATE trực tiếp bản ghi ở mọi trạng thái khi di chuyển/phục hồi
      if (!existingRecords.has(full.recordId) && !isOwner) return;
      ops.push({
        collection: 'records',
        id: full.recordId,
        ref: doc(db, 'records', full.recordId),
        createData: full,
        updateData: {
          summary: full.summary,
          payloadJson: full.payloadJson,
          status: full.status,
          recordStatus: full.recordStatus,
          version: full.version,
          updatedAt: full.updatedAt,
        },
      });
      summary.records += 1;
    });
  });

  state.BAO_CAO.forEach((r) => {
    const full = toCloudReportDoc(r, actorUid, activeSy);
    const reportUpdate: Record<string, unknown> = {
      title: full.title,
      payloadJson: full.payloadJson,
      status: full.status,
      recordStatus: full.recordStatus,
      updatedAt: full.updatedAt,
    };
    if (full.donViId) reportUpdate.donViId = full.donViId;
    if (full.lienDoiId) reportUpdate.lienDoiId = full.lienDoiId;
    ops.push({
      collection: 'reports',
      id: full.baoCaoId,
      ref: doc(db, 'reports', full.baoCaoId),
      createData: full,
      updateData: reportUpdate,
    });
    summary.reports += 1;
  });

  state.CHAM_DIEM.forEach((r) => {
    const full = toCloudScoringRunDoc(r, actorUid, activeSy);
    ops.push({
      collection: 'scoringRuns',
      id: full.runId,
      ref: doc(db, 'scoringRuns', full.runId),
      createData: full,
      updateData: {
        totalScore: full.totalScore,
        payloadJson: full.payloadJson,
      },
    });
    summary.scoringRuns += 1;
  });

  (state.VAN_BAN || []).forEach((vb) => {
    const id = safeId(vb.vanBanId);
    const isExisting = existingDispatches.has(id);
    // Theo firestore.rules: Admin tạo mới văn bản CITY_TO_WARD (sender DV-TPCT) hoặc cập nhật văn bản đã có
    const canAdminCreate = vb.direction === 'CITY_TO_WARD' && safeId(vb.senderDonViId || 'DV-TPCT') === 'DV-TPCT';
    if (!isExisting && !canAdminCreate) return;
    const { acks: _acks, ...withoutAcks } = vb;
    void _acks;
    const sy = normalizeSchoolYear(vb.schoolYear || activeSy);
    const payloadJson = clip(JSON.stringify({ ...withoutAcks, schoolYear: sy, acks: {} }), 100000);
    const baseData = {
      vanBanId: id,
      soKyHieu: clip(vb.soKyHieu || '', 80),
      trichYeu: clip(vb.trichYeu || id, 300) || id,
      loaiVanBan: vb.loaiVanBan,
      direction: vb.direction,
      doKhan: vb.doKhan,
      ngayBanHanh: clip(vb.ngayBanHanh || new Date().toISOString().slice(0, 10), 20),
      recipientScope: vb.recipientScope,
      recipientDonViIds: cleanStringArray(vb.recipientDonViIds, 150),
      senderDonViId: safeId(vb.senderDonViId || 'DV-TPCT'),
      senderDonViName: clip(vb.senderDonViName || 'Hội đồng Đội TP Cần Thơ', 200),
      createdByUid: safeId(actorUid),
      schoolYear: clip(sy, 20),
      recordStatus: vb.recordStatus === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE',
      payloadJson,
    };
    ops.push({
      collection: 'dispatches',
      id,
      ref: doc(db, 'dispatches', id),
      createData: {
        ...baseData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      updateData: {
        soKyHieu: baseData.soKyHieu,
        trichYeu: baseData.trichYeu,
        loaiVanBan: baseData.loaiVanBan,
        doKhan: baseData.doKhan,
        ngayBanHanh: baseData.ngayBanHanh,
        recipientScope: baseData.recipientScope,
        recipientDonViIds: baseData.recipientDonViIds,
        senderDonViName: baseData.senderDonViName,
        schoolYear: baseData.schoolYear,
        recordStatus: baseData.recordStatus,
        payloadJson: baseData.payloadJson,
        updatedAt: serverTimestamp(),
      },
    });
    summary.dispatches = (summary.dispatches || 0) + 1;
  });

  const applySingleOp = async (op: WriteOp) => {
    const isUpdate = existingByCol[op.collection]?.has(op.id) ?? false;
    if (isUpdate) {
      await updateDoc(op.ref, op.updateData);
    } else {
      await setDoc(op.ref, op.createData);
    }
  };

  // Group into collection-scoped batches <= 200 writes for fast sync & precise error reporting
  const collectionOrder = [
    'donVi',
    'lienDoi',
    'sanChoi',
    'config',
    'users',
    'records',
    'reports',
    'scoringRuns',
    'dispatches',
  ];
  let totalDone = 0;
  const chunkSize = 200;

  for (const colName of collectionOrder) {
    const colOps = ops.filter((op) => op.collection === colName);
    for (let i = 0; i < colOps.length; i += chunkSize) {
      const slice = colOps.slice(i, i + chunkSize);
      onProgress?.(`Đang ghi ${colName} (${Math.min(totalDone + slice.length, ops.length)}/${ops.length})...`);
      const batch = writeBatch(db);
      slice.forEach((op) => {
        if (existingByCol[op.collection]?.has(op.id)) {
          batch.update(op.ref, op.updateData);
        } else {
          batch.set(op.ref, op.createData);
        }
      });
      try {
        await batch.commit();
        totalDone += slice.length;
      } catch (batchErr) {
        console.warn(`Batch failed for ${colName}, probing individual docs...`, batchErr);
        for (const op of slice) {
          const isUpdate = existingByCol[op.collection]?.has(op.id) ?? false;
          try {
            await applySingleOp(op);
          } catch (docErr) {
            handleFirestoreError(
              docErr,
              isUpdate ? OperationType.UPDATE : OperationType.CREATE,
              `${op.collection}/${op.id}`
            );
          }
        }
        totalDone += slice.length;
      }
    }
  }

  // Write merged single-document catalogSnapshot (~110KB) + cloudBootstrap sentinel
  invalidateCloudCatalogCache();
  const nextCatalogVer = String(Date.now());
  let wroteSnapshotVer = '';
  try {
    const snapshotPayload: CatalogSnapshotPayload = {
      catalogVersion: nextCatalogVer,
      donVi: state.DON_VI,
      lienDoi: state.LIEN_DOI,
      configs: state.CONFIG.filter((c) => {
        const cid = safeId(c.configId);
        return (
          cid !== 'cloudBootstrap' &&
          cid !== 'catalogSnapshot' &&
          cid !== 'confirmedNA' &&
          !cid.startsWith('confirmedNA_')
        );
      }),
      sanChoi: state.SAN_CHOI_TW,
      confirmedNAByYear: naByYearToSync,
    };
    const snapshotJson = JSON.stringify(snapshotPayload);
    if (snapshotJson.length <= 580000) {
      const snapRef = doc(db, 'config', 'catalogSnapshot');
      if (existingConfig.has('catalogSnapshot')) {
        await updateDoc(snapRef, {
          value: snapshotJson,
          isOfficial: true,
          updatedBy: safeId(actorUid),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(snapRef, {
          configId: 'catalogSnapshot',
          key: 'catalogSnapshot',
          value: snapshotJson,
          isOfficial: true,
          updatedBy: safeId(actorUid),
          updatedAt: serverTimestamp(),
        });
      }
      wroteSnapshotVer = nextCatalogVer;
    }
  } catch (snapErr) {
    console.warn('Could not write config/catalogSnapshot (falling back to multi-doc catalog):', snapErr);
  }

  const sentinelRef = doc(db, 'config', 'cloudBootstrap');
  const sentinelValue = JSON.stringify({
    syncedAt: new Date().toISOString(),
    catalogVersion: nextCatalogVer,
    snapshotVersion: wroteSnapshotVer,
    ...summary,
  });
  try {
    if (existingConfig.has('cloudBootstrap')) {
      await updateDoc(sentinelRef, {
        value: sentinelValue,
        isOfficial: true,
        updatedBy: safeId(actorUid),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(sentinelRef, {
        configId: 'cloudBootstrap',
        key: 'cloudBootstrap',
        value: sentinelValue,
        isOfficial: true,
        updatedBy: safeId(actorUid),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      existingConfig.has('cloudBootstrap') ? OperationType.UPDATE : OperationType.CREATE,
      'config/cloudBootstrap'
    );
  }

  await writeCloudAuditLog('SYNC', 'SYSTEM', 'cloudBootstrap', 'Đồng bộ toàn bộ danh mục & dữ liệu lên Cloud Firestore.');
  return summary;
}

/**
 * Provisions a single Firebase Auth Email/Password user via the secondary app
 * so the owner stays logged in, and writes /userBindings/{uid} (+ /admins/{uid}
 * for city admins) and updates /users/{userId}.
 */
export async function provisionSingleCloudUser(
  user: UserAccount,
  initialPassword: string = DEFAULT_SCHOOL_PASSWORD
): Promise<{ status: 'created' | 'linked' | 'skipped' | 'error'; uid?: string; error?: string; rateLimited?: boolean }> {
  const actor = auth.currentUser;
  if (!actor) {
    return { status: 'error', error: 'Chưa đăng nhập tài khoản Chủ sở hữu.' };
  }
  const isOwner = actor.emailVerified && (actor.email || '').trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL;
  const userIsCityAdmin = isAdminRoles(user.roles);
  if (userIsCityAdmin && !isOwner) {
    return { status: 'error', error: 'Chỉ chủ sở hữu mới được cấp quyền Cloud cho quản trị viên cấp thành phố.' };
  }

  if ((user.email || '').trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL) {
    return { status: 'skipped' };
  }

  const identifier = user.username ? normalizeUsername(user.username) : (user.email || '').trim().toLowerCase();
  const authEmail = usernameToAuthEmail(identifier);
  if (!authEmail) {
    return { status: 'error', error: `Tài khoản ${user.fullName} chưa có tên đăng nhập hoặc email.` };
  }

  const provAuth = getProvisionerAuth();
  let uid = '';
  let status: 'created' | 'linked' = 'created';

  try {
    const cred = await createUserWithEmailAndPassword(provAuth, authEmail, initialPassword);
    uid = cred.user.uid;
    status = 'created';
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/email-already-in-use') {
      try {
        const existingCred = await signInWithEmailAndPassword(provAuth, authEmail, initialPassword);
        uid = existingCred.user.uid;
        status = 'linked';
      } catch {
        return {
          status: 'skipped',
          error: `${authEmail} đã tồn tại (người dùng có thể đã đổi mật khẩu).`,
        };
      }
    } else {
      const rateLimited = code === 'auth/too-many-requests' || code === 'auth/quota-exceeded';
      return {
        status: 'error',
        rateLimited,
        error: `${user.username || authEmail}: ${rateLimited ? 'Đã chạm giới hạn tạo tài khoản/giờ của Firebase Auth (100 TK/giờ/IP). Hãy sử dụng script Admin SDK (npm run provision:accounts) hoặc chờ khoảng 1 giờ rồi bấm lại.' : mapFirebaseAuthError(err)}`,
      };
    }
  } finally {
    await signOut(provAuth).catch(() => {});
  }

  if (!uid) {
    return { status: 'error', error: `Không lấy được UID cho ${authEmail}.` };
  }

  let currentPath = `userBindings/${uid}`;
  try {
    await setDoc(doc(db, 'userBindings', uid), {
      uid,
      userId: safeId(user.userId),
      username: clip(user.username ? normalizeUsername(user.username) : '', 80),
      authEmail: clip(authEmail, 200),
      roles: cleanStringArray(user.roles, 5),
      donViIds: cleanStringArray(user.donViIds, 150),
      lienDoiIds: cleanStringArray(user.lienDoiIds, 20),
      active: Boolean(user.active),
      boundBy: actor.uid,
      updatedAt: serverTimestamp(),
    });

    if (userIsCityAdmin && isOwner) {
      currentPath = `admins/${uid}`;
      const adminRef = doc(db, 'admins', uid);
      const existingAdmin = await getDoc(adminRef);
      const adminRole = user.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : 'CITY_ADMIN';
      if (existingAdmin.exists()) {
        await updateDoc(adminRef, {
          email: clip(authEmail, 200),
          role: adminRole,
        });
      } else {
        await setDoc(adminRef, {
          uid,
          email: clip(authEmail, 200),
          role: adminRole,
          grantedBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      }
    }

    const profileId = safeId(user.userId);
    currentPath = `users/${profileId}`;
    const profileRef = doc(db, 'users', profileId);
    const existingProfile = await getDoc(profileRef);
    if (existingProfile.exists()) {
      await updateDoc(profileRef, toCloudUserProfileUpdateDoc(user, uid, true));
    } else {
      await setDoc(profileRef, toCloudUserProfileDoc(user, uid, true));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, currentPath);
  }

  return { status, uid };
}

export async function provisionManyCloudUsers(
  users: UserAccount[],
  onProgress?: (done: number, total: number, currentLabel: string) => void
): Promise<ProvisionSummary> {
  const result: ProvisionSummary = {
    total: users.length,
    created: 0,
    linkedExisting: 0,
    skippedChangedPassword: 0,
    failed: 0,
    errors: [],
  };

  // Pre-fetch all already-provisioned user IDs via pagination (no 500-doc truncation)
  const alreadyProvisioned = new Set<string>();
  try {
    const userDocs = await fetchPaginatedDocs(collection(db, 'users'), [], DEFAULT_PAGE_SIZE);
    userDocs.forEach((d) => {
      const data = d.data();
      if (data.authProvisioned === true && data.ownerUid) {
        alreadyProvisioned.add(String(data.userId || d.id));
      }
    });
  } catch {
    // Fallback to checking each user individually
  }

  for (let i = 0; i < users.length; i += 1) {
    const u = users[i];
    const label = u.username || u.email || u.fullName;
    onProgress?.(i, users.length, label);

    if (alreadyProvisioned.has(safeId(u.userId))) {
      result.linkedExisting += 1;
      continue;
    }

    const res = await provisionSingleCloudUser(u, DEFAULT_SCHOOL_PASSWORD);
    if (res.status === 'created') result.created += 1;
    else if (res.status === 'linked') result.linkedExisting += 1;
    else if (res.status === 'skipped') result.skippedChangedPassword += 1;
    else {
      result.failed += 1;
      if (res.error) result.errors.push(res.error);
      if (res.rateLimited) {
        const remaining = users.length - i - 1;
        if (remaining > 0) {
          result.failed += remaining;
          result.errors.push(
            `Còn ${remaining} tài khoản chưa tạo do giới hạn 100 TK/giờ/IP của client Auth. Khuyến nghị chạy script Admin SDK: npm run provision:accounts.`
          );
        }
        break;
      }
    }
    if (i < users.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
  }
  onProgress?.(users.length, users.length, 'Hoàn tất');
  return result;
}

async function tryLoadCatalogSnapshotFast(
  expectedCatalogVersion: string,
  expectedSnapshotVersion: string
): Promise<CatalogSnapshotPayload | null> {
  if (!expectedSnapshotVersion || expectedSnapshotVersion !== expectedCatalogVersion) {
    return null;
  }
  const fbUser = auth.currentUser;
  if (!fbUser) return null;

  // 1. Try Cloudflare Pages Function Edge Cache (/api/catalog) -> 0 Firestore reads for 399/400 concurrent users
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    try {
      const idToken = await fbUser.getIdToken(false);
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 2200);
      try {
        const edgeRes = await fetch(
          `/api/catalog?v=${encodeURIComponent(expectedSnapshotVersion)}`,
          {
            headers: {
              Authorization: `Bearer ${idToken}`,
              Accept: 'application/json',
            },
            signal: ctrl.signal,
          }
        );
        if (edgeRes.ok) {
          const ct = edgeRes.headers.get('content-type') || '';
          if (ct.includes('application/json')) {
            const parsed = (await edgeRes.json()) as CatalogSnapshotPayload;
            if (
              parsed &&
              String(parsed.catalogVersion) === expectedSnapshotVersion &&
              Array.isArray(parsed.donVi) &&
              parsed.donVi.length > 0 &&
              Array.isArray(parsed.lienDoi)
            ) {
              return parsed;
            }
          }
        }
      } finally {
        window.clearTimeout(timer);
      }
    } catch {
      // Fallback to direct 1-doc Firestore read (e.g. local Vite dev or pure static hosting)
    }
  }

  // 2. Direct 1-document read on Firestore (`config/catalogSnapshot`) -> 1 read instead of ~365 reads
  try {
    const snap = await getDoc(doc(db, 'config', 'catalogSnapshot'));
    if (snap.exists()) {
      const parsed = JSON.parse(String(snap.data().value || '{}')) as CatalogSnapshotPayload;
      if (
        parsed &&
        String(parsed.catalogVersion) === expectedSnapshotVersion &&
        Array.isArray(parsed.donVi) &&
        parsed.donVi.length > 0 &&
        Array.isArray(parsed.lienDoi)
      ) {
        return parsed;
      }
    }
  } catch {
    // Fallback to legacy 4-collection fetch
  }

  return null;
}

/**
 * Tải danh mục tĩnh (donVi, lienDoi, config, sanChoi, confirmedNA_${schoolYear})
 * sử dụng bộ đệm bền vững theo version của cloudBootstrap + Edge Cache / 1-Doc Snapshot.
 */
async function loadStaticCatalogWithCache(
  activeSchoolYear: string,
  remoteVersion: string,
  forceRefresh: boolean,
  catalogVersion = '',
  snapshotVersion = ''
): Promise<{
  donVis: DonVi[];
  lienDois: LienDoi[];
  sanChois: SanChoiTW[];
  configs: ConfigEntry[];
  confirmedNA: ConfirmedNAMap | undefined;
  confirmedNAByYear: Record<string, ConfirmedNAMap>;
}> {
  if (forceRefresh) {
    invalidateCloudCatalogCache();
  }

  const cached = !forceRefresh ? readStoredCatalogCache() : null;
  const isCacheFresh =
    Boolean(cached) &&
    cached!.version === remoteVersion &&
    Date.now() - cached!.cachedAt < CATALOG_CACHE_MAX_AGE_MS &&
    cached!.donVi.length > 0 &&
    cached!.lienDoi.length > 0;

  if (isCacheFresh && cached) {
    catalogCacheHits += 1;
    let sanChoisForYear = cached.sanChoiByYear[activeSchoolYear];
    let cacheUpdated = false;

    if (!sanChoisForYear) {
      const scDocs = await fetchPaginatedDocs(
        collection(db, 'sanChoi'),
        [where('schoolYear', '==', activeSchoolYear)],
        200
      );
      sanChoisForYear = scDocs
        .map((d) => {
          const data = d.data();
          try {
            if (data.payloadJson) return JSON.parse(String(data.payloadJson)) as SanChoiTW;
          } catch {
            // ignore malformed
          }
          return null;
        })
        .filter((x): x is SanChoiTW => Boolean(x));
      cached.sanChoiByYear[activeSchoolYear] = sanChoisForYear;
      cacheUpdated = true;
    }

    let yearNA = cached.confirmedNAByYear[activeSchoolYear];
    if (yearNA === undefined) {
      try {
        const naSnap = await getDoc(doc(db, 'config', confirmedNAConfigId(activeSchoolYear)));
        if (naSnap.exists()) {
          yearNA = JSON.parse(String(naSnap.data().value || '{}')) as ConfirmedNAMap;
        } else if (activeSchoolYear === '2026-2027' && cached.legacyConfirmedNA) {
          yearNA = cached.legacyConfirmedNA;
        } else {
          yearNA = {};
        }
      } catch {
        yearNA = {};
      }
      cached.confirmedNAByYear[activeSchoolYear] = yearNA;
      cacheUpdated = true;
    }

    if (cacheUpdated) {
      writeStoredCatalogCache(cached);
    }

    return {
      donVis: cached.donVi,
      lienDois: cached.lienDoi,
      sanChois: sanChoisForYear,
      configs: cached.configs,
      confirmedNA: yearNA,
      confirmedNAByYear: { ...cached.confirmedNAByYear },
    };
  }

  catalogCacheMisses += 1;

  // Fast-path on Cold Cache Miss: Cloudflare Edge Cache (0 reads) or Single-Doc catalogSnapshot (1 read vs ~365 reads)
  const fastSnapshot = await tryLoadCatalogSnapshotFast(
    catalogVersion || remoteVersion,
    snapshotVersion
  );
  if (fastSnapshot) {
    const sanChoiByYear: Record<string, SanChoiTW[]> = {};
    (fastSnapshot.sanChoi || []).forEach((sc) => {
      const sy = normalizeSchoolYear(sc.schoolYear || activeSchoolYear);
      if (!sanChoiByYear[sy]) sanChoiByYear[sy] = [];
      sanChoiByYear[sy].push({ ...sc, schoolYear: sy });
    });
    if (!sanChoiByYear[activeSchoolYear]) {
      sanChoiByYear[activeSchoolYear] = [];
    }
    const confirmedNAByYear: Record<string, ConfirmedNAMap> = {
      ...(fastSnapshot.confirmedNAByYear || {}),
    };
    if (confirmedNAByYear[activeSchoolYear] === undefined) {
      confirmedNAByYear[activeSchoolYear] = {};
    }
    const nextCache: CloudCatalogCache = {
      version: remoteVersion,
      cachedAt: Date.now(),
      donVi: fastSnapshot.donVi,
      lienDoi: fastSnapshot.lienDoi,
      configs: Array.isArray(fastSnapshot.configs) ? fastSnapshot.configs : [],
      sanChoiByYear,
      confirmedNAByYear,
    };
    writeStoredCatalogCache(nextCache);
    return {
      donVis: nextCache.donVi,
      lienDois: nextCache.lienDoi,
      sanChois: sanChoiByYear[activeSchoolYear],
      configs: nextCache.configs,
      confirmedNA: confirmedNAByYear[activeSchoolYear],
      confirmedNAByYear: { ...confirmedNAByYear },
    };
  }

  const [dvDocs, ldDocs, scDocs, cfgDocs] = await Promise.all([
    fetchPaginatedDocs(collection(db, 'donVi'), [], DEFAULT_PAGE_SIZE),
    fetchPaginatedDocs(collection(db, 'lienDoi'), [], DEFAULT_PAGE_SIZE),
    fetchPaginatedDocs(collection(db, 'sanChoi'), [where('schoolYear', '==', activeSchoolYear)], 200),
    fetchPaginatedDocs(collection(db, 'config'), [], 200),
  ]);

  const donVis: DonVi[] = dvDocs
    .map((d) => {
      const data = d.data();
      try {
        if (data.payloadJson) return JSON.parse(String(data.payloadJson)) as DonVi;
      } catch {
        // fallback
      }
      return null;
    })
    .filter((x): x is DonVi => Boolean(x));

  const lienDois: LienDoi[] = ldDocs
    .map((d) => {
      const data = d.data();
      try {
        if (data.payloadJson) return JSON.parse(String(data.payloadJson)) as LienDoi;
      } catch {
        // fallback
      }
      return null;
    })
    .filter((x): x is LienDoi => Boolean(x));

  const sanChois: SanChoiTW[] = scDocs
    .map((d) => {
      const data = d.data();
      try {
        if (data.payloadJson) return JSON.parse(String(data.payloadJson)) as SanChoiTW;
      } catch {
        // fallback
      }
      return null;
    })
    .filter((x): x is SanChoiTW => Boolean(x));

  const configs: ConfigEntry[] = [];
  const confirmedNAByYear: Record<string, ConfirmedNAMap> = {};
  let legacyConfirmedNA: ConfirmedNAMap | undefined;

  cfgDocs.forEach((d) => {
    const data = d.data();
    if (d.id === 'cloudBootstrap' || d.id === 'catalogSnapshot') return;
    if (d.id.startsWith('confirmedNA_')) {
      const sy = normalizeSchoolYear(d.id.slice('confirmedNA_'.length));
      try {
        confirmedNAByYear[sy] = JSON.parse(String(data.value || '{}')) as ConfirmedNAMap;
      } catch {
        confirmedNAByYear[sy] = {};
      }
      return;
    }
    if (d.id === 'confirmedNA') {
      try {
        legacyConfirmedNA = JSON.parse(String(data.value || '{}')) as ConfirmedNAMap;
      } catch {
        // ignore malformed
      }
      return;
    }
    configs.push({
      configId: String(data.configId || d.id),
      group: 'SYSTEM',
      key: String(data.key || d.id),
      value: String(data.value || ''),
      description: '',
      isOfficial: Boolean(data.isOfficial),
      updatedBy: String(data.updatedBy || ''),
      updatedAt: new Date().toISOString(),
    });
  });

  if (confirmedNAByYear[activeSchoolYear] === undefined) {
    confirmedNAByYear[activeSchoolYear] =
      activeSchoolYear === '2026-2027' && legacyConfirmedNA ? legacyConfirmedNA : {};
  }

  const nextCache: CloudCatalogCache = {
    version: remoteVersion,
    cachedAt: Date.now(),
    donVi: donVis,
    lienDoi: lienDois,
    configs,
    sanChoiByYear: { [activeSchoolYear]: sanChois },
    confirmedNAByYear,
    legacyConfirmedNA,
  };
  writeStoredCatalogCache(nextCache);

  return {
    donVis,
    lienDois,
    sanChois,
    configs,
    confirmedNA: confirmedNAByYear[activeSchoolYear],
    confirmedNAByYear,
  };
}

function buildRecordsDeltaKey(uid: string, schoolYear: string): string {
  return `${RECORDS_DELTA_PREFIX}:${uid}:${schoolYear}`;
}

function readRecordsDeltaCache(uid: string, schoolYear: string): RecordsDeltaCachePayload | null {
  const key = buildRecordsDeltaKey(uid, schoolYear);
  const mem = memoryRecordsDeltaCache.get(key);
  if (mem) return mem;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RecordsDeltaCachePayload;
    if (
      parsed &&
      typeof parsed.syncedAtMs === 'number' &&
      parsed.syncedAtMs > 0 &&
      parsed.recordsById &&
      typeof parsed.recordsById === 'object'
    ) {
      memoryRecordsDeltaCache.set(key, parsed);
      return parsed;
    }
  } catch {
    // Ignore parse error
  }
  return null;
}

function writeRecordsDeltaCache(
  uid: string,
  schoolYear: string,
  recordsById: Record<string, Record<string, unknown>>,
  syncedAtMs: number
): void {
  const key = buildRecordsDeltaKey(uid, schoolYear);
  const payload: RecordsDeltaCachePayload = { syncedAtMs, recordsById };
  memoryRecordsDeltaCache.set(key, payload);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore storage quota error
  }
}

/**
 * Tải báo cáo (`reports`) và lịch sử chấm điểm (`scoringRuns`) theo đúng phạm vi RBAC
 * và hỗ trợ lazy-load khi người dùng mở tab Báo cáo / Chấm điểm (giảm mạnh tải lúc đăng nhập).
 */
export async function fetchCloudReportsAndScoring(
  binding: CloudUserBinding,
  schoolYear: string
): Promise<{ reports: BaoCaoRecord[]; scoringRuns: ScoringRunRecord[] }> {
  const fbUser = auth.currentUser;
  if (!fbUser) return { reports: [], scoringRuns: [] };

  const activeSchoolYear = normalizeSchoolYear(schoolYear);
  const isCityAdmin =
    (fbUser.emailVerified && (fbUser.email || '').trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL) ||
    binding.roles.includes('SUPER_ADMIN') ||
    binding.roles.includes('CITY_ADMIN');
  const isCityReader = isCityAdmin || binding.roles.includes('AUDITOR');
  const isDistrict = binding.roles.includes('DISTRICT_ADMIN') && !isCityAdmin;

  const fetchScopedReports = async (): Promise<BaoCaoRecord[]> => {
    const byId = new Map<string, BaoCaoRecord>();
    const ingestDocs = (docs: QueryDocumentSnapshot<DocumentData>[]) => {
      docs.forEach((d) => {
        const raw = d.data();
        if (raw.recordStatus === 'ARCHIVED') return;
        try {
          const parsed = JSON.parse(String(raw.payloadJson || '{}')) as BaoCaoRecord;
          if (parsed && parsed.baoCaoId && parsed.recordStatus !== 'ARCHIVED') {
            if (raw.status) parsed.status = raw.status as WorkflowStatus;
            if (raw.donViId && !parsed.donViId) parsed.donViId = String(raw.donViId);
            if (raw.lienDoiId && !parsed.lienDoiId) parsed.lienDoiId = String(raw.lienDoiId);
            byId.set(parsed.baoCaoId, parsed);
          }
        } catch {
          // ignore malformed
        }
      });
    };

    try {
      if (isCityReader) {
        const docs = await fetchPaginatedDocs(
          collection(db, 'reports'),
          [where('schoolYear', '==', activeSchoolYear)],
          DEFAULT_PAGE_SIZE
        );
        ingestDocs(docs);
      } else if (isDistrict && binding.donViIds.length > 0) {
        const dvQueries = binding.donViIds.slice(0, 15).map((dvId) =>
          fetchPaginatedDocs(
            collection(db, 'reports'),
            [where('donViId', '==', dvId), where('schoolYear', '==', activeSchoolYear)],
            200
          )
        );
        const ownQuery = fetchPaginatedDocs(
          collection(db, 'reports'),
          [where('createdBy', '==', fbUser.uid), where('schoolYear', '==', activeSchoolYear)],
          200
        );
        const [dvGroups, ownDocs] = await Promise.all([Promise.all(dvQueries), ownQuery]);
        dvGroups.forEach(ingestDocs);
        ingestDocs(ownDocs);
      } else if (binding.lienDoiIds.length > 0) {
        const ldQueries = binding.lienDoiIds.slice(0, 20).map((ldId) =>
          fetchPaginatedDocs(
            collection(db, 'reports'),
            [where('lienDoiId', '==', ldId), where('schoolYear', '==', activeSchoolYear)],
            200
          )
        );
        const ownQuery = fetchPaginatedDocs(
          collection(db, 'reports'),
          [where('createdBy', '==', fbUser.uid), where('schoolYear', '==', activeSchoolYear)],
          200
        );
        const [ldGroups, ownDocs] = await Promise.all([Promise.all(ldQueries), ownQuery]);
        ldGroups.forEach(ingestDocs);
        ingestDocs(ownDocs);
      }
    } catch (err) {
      console.warn('Scoped reports fetch warning:', err);
    }

    return Array.from(byId.values()).sort((a, b) =>
      (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
    );
  };

  const fetchScopedScoringRuns = async (): Promise<ScoringRunRecord[]> => {
    const byId = new Map<string, ScoringRunRecord>();
    const ingestDocs = (docs: QueryDocumentSnapshot<DocumentData>[]) => {
      docs.forEach((d) => {
        try {
          const parsed = JSON.parse(String(d.data().payloadJson || '{}')) as ScoringRunRecord;
          if (parsed && parsed.chamDiemId) {
            byId.set(parsed.chamDiemId, parsed);
          }
        } catch {
          // ignore malformed
        }
      });
    };

    try {
      if (isCityReader) {
        const docs = await fetchPaginatedDocs(
          collection(db, 'scoringRuns'),
          [where('schoolYear', '==', activeSchoolYear)],
          DEFAULT_PAGE_SIZE
        );
        ingestDocs(docs);
      } else if (isDistrict && binding.donViIds.length > 0) {
        const snaps = await Promise.all(
          binding.donViIds.slice(0, 15).map((dvId) =>
            fetchPaginatedDocs(
              collection(db, 'scoringRuns'),
              [where('scopeId', '==', dvId), where('schoolYear', '==', activeSchoolYear)],
              100
            )
          )
        );
        snaps.forEach(ingestDocs);
      } else if (binding.lienDoiIds.length > 0) {
        const snaps = await Promise.all(
          binding.lienDoiIds.slice(0, 20).map((ldId) =>
            fetchPaginatedDocs(
              collection(db, 'scoringRuns'),
              [where('scopeId', '==', ldId), where('schoolYear', '==', activeSchoolYear)],
              100
            )
          )
        );
        snaps.forEach(ingestDocs);
      }
    } catch (err) {
      console.warn('Scoped scoringRuns fetch warning:', err);
    }

    return Array.from(byId.values()).sort((a, b) =>
      (b.calculatedAt || '').localeCompare(a.calculatedAt || '')
    );
  };

  const [reports, scoringRuns] = await Promise.all([
    fetchScopedReports(),
    fetchScopedScoringRuns(),
  ]);

  return { reports, scoringRuns };
}

/**
 * Loads the cloud database scoped strictly to the signed-in user's RBAC binding
 * and activeSchoolYear, with in-flight deduplication, Delta Sync on `records`,
 * Edge/1-doc `catalogSnapshot` caching, and deferred lazy-loading of heavy reports.
 */
export async function fetchCloudDatabaseState(
  baseState: DatabaseState,
  binding: CloudUserBinding,
  options?: FetchCloudOptions
): Promise<{ state: DatabaseState; bootstrapped: boolean }> {
  const fbUser = auth.currentUser;
  if (!fbUser) return { state: baseState, bootstrapped: false };

  const activeSchoolYear = normalizeSchoolYear(options?.schoolYear || baseState.schoolYear);
  const forceRefresh = Boolean(options?.forceRefreshCatalog);
  const includeReports = Boolean(options?.includeReportsAndScoring);
  const inflightKey = `${fbUser.uid}:${activeSchoolYear}:${forceRefresh ? '1' : '0'}:${includeReports ? '1' : '0'}`;

  const existingInflight = inflightStatePromises.get(inflightKey);
  if (existingInflight) return existingInflight;

  const task = (async (): Promise<{ state: DatabaseState; bootstrapped: boolean }> => {
    const probe = await probeCloudBootstrap(forceRefresh);
    if (!probe.bootstrapped) {
      return { state: { ...baseState, schoolYear: activeSchoolYear }, bootstrapped: false };
    }

    const isCityAdmin =
      (fbUser.emailVerified && (fbUser.email || '').trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL) ||
      binding.roles.includes('SUPER_ADMIN') ||
      binding.roles.includes('CITY_ADMIN');
    const isCityReader = isCityAdmin || binding.roles.includes('AUDITOR');
    const isDistrict = binding.roles.includes('DISTRICT_ADMIN') && !isCityAdmin;

    // 1. Tải records với Delta Sync (`updatedAt > syncedAtMs - 60s`) giảm ~90% lượt đọc khi đăng nhập lại hàng tháng
    const fetchScopedRecords = async (): Promise<Array<Record<string, unknown>>> => {
      const deltaCache = !forceRefresh ? readRecordsDeltaCache(fbUser.uid, activeSchoolYear) : null;
      const sinceConstraint: QueryConstraint[] = deltaCache
        ? [where('updatedAt', '>', Timestamp.fromMillis(Math.max(0, deltaCache.syncedAtMs - 60_000)))]
        : [];
      const fetchStartMs = Date.now();
      const mergedById: Record<string, Record<string, unknown>> = deltaCache
        ? { ...deltaCache.recordsById }
        : {};

      if (isCityReader) {
        const docs = await fetchPaginatedDocs(
          collection(db, 'records'),
          [where('schoolYear', '==', activeSchoolYear), ...sinceConstraint],
          DEFAULT_PAGE_SIZE
        );
        docs.forEach((d) => {
          mergedById[d.id] = d.data();
        });
        writeRecordsDeltaCache(fbUser.uid, activeSchoolYear, mergedById, fetchStartMs);
        return Object.values(mergedById);
      }

      if (isDistrict && binding.donViIds.length > 0) {
        if (binding.donViIds.length <= 15) {
          const snaps = await Promise.all(
            binding.donViIds.map((dvId) =>
              fetchPaginatedDocs(
                collection(db, 'records'),
                [where('donViId', '==', dvId), where('schoolYear', '==', activeSchoolYear), ...sinceConstraint],
                DEFAULT_PAGE_SIZE
              )
            )
          );
          snaps.flat().forEach((d) => {
            mergedById[d.id] = d.data();
          });
        } else {
          for (let i = 0; i < binding.donViIds.length; i += 30) {
            const chunk = binding.donViIds.slice(i, i + 30);
            const docs = await fetchPaginatedDocs(
              collection(db, 'records'),
              [where('donViId', 'in', chunk), where('schoolYear', '==', activeSchoolYear)],
              DEFAULT_PAGE_SIZE
            );
            docs.forEach((d) => {
              mergedById[d.id] = d.data();
            });
          }
        }
        writeRecordsDeltaCache(fbUser.uid, activeSchoolYear, mergedById, fetchStartMs);
        return Object.values(mergedById);
      }

      if (binding.lienDoiIds.length > 0) {
        const snaps = await Promise.all(
          binding.lienDoiIds.slice(0, 20).map((ldId) =>
            fetchPaginatedDocs(
              collection(db, 'records'),
              [where('lienDoiId', '==', ldId), where('schoolYear', '==', activeSchoolYear), ...sinceConstraint],
              DEFAULT_PAGE_SIZE
            )
          )
        );
        snaps.flat().forEach((d) => {
          mergedById[d.id] = d.data();
        });
        writeRecordsDeltaCache(fbUser.uid, activeSchoolYear, mergedById, fetchStartMs);
        return Object.values(mergedById);
      }
      return [];
    };

    const [catalog, lazyReportsScoring, recordDocs, dispatches] = await Promise.all([
      loadStaticCatalogWithCache(
        activeSchoolYear,
        probe.version,
        forceRefresh,
        probe.catalogVersion,
        probe.snapshotVersion
      ),
      includeReports
        ? fetchCloudReportsAndScoring(binding, activeSchoolYear)
        : Promise.resolve(null),
      fetchScopedRecords(),
      fetchCloudDispatchesForBinding(binding, isCityReader, isDistrict, activeSchoolYear),
    ]);

    const { donVis, lienDois, sanChois, configs } = catalog;
    const confirmedNA = catalog.confirmedNA ?? {};
    const mergedConfirmedNAByYear: Record<string, ConfirmedNAMap> = {
      ...(baseState.confirmedNAByYear || {}),
      ...catalog.confirmedNAByYear,
      [activeSchoolYear]: confirmedNA,
    };

    const reports: BaoCaoRecord[] = lazyReportsScoring
      ? lazyReportsScoring.reports
      : baseState.BAO_CAO.filter((r) => !r.schoolYear || r.schoolYear === activeSchoolYear);

    const scoringRuns: ScoringRunRecord[] = lazyReportsScoring
      ? lazyReportsScoring.scoringRuns
      : baseState.CHAM_DIEM.filter((r) => !r.schoolYear || r.schoolYear === activeSchoolYear);

  const tables: Record<string, Array<Record<string, unknown>>> = {};
  BUSINESS_TABLES.forEach((t) => {
    tables[t] = [];
  });
  recordDocs.forEach((data) => {
    const tName = String(data.tableName || '');
    if (!tables[tName]) return;
    try {
      const parsed = JSON.parse(String(data.payloadJson || '{}')) as Record<string, unknown>;
      if (!parsed.schoolYear) parsed.schoolYear = String(data.schoolYear || activeSchoolYear);
      tables[tName].push(parsed);
    } catch {
      // skip corrupted record
    }
  });

  // Users (paginated full list for city admin — supports all ~345+ accounts without 500 cap; self only otherwise)
  let users = baseState.USERS;
  if (isCityAdmin) {
    const uDocs = await fetchPaginatedDocs(collection(db, 'users'), [], DEFAULT_PAGE_SIZE);
    if (uDocs.length > 0) {
      const localById = new Map(baseState.USERS.map((u) => [u.userId, u]));
      const cloudUsers: UserAccount[] = uDocs.map((d) => {
        const data = d.data();
        const existing = localById.get(String(data.userId || d.id));
        return {
          userId: String(data.userId || d.id),
          username: data.username ? String(data.username) : existing?.username,
          email: String(data.email || ''),
          fullName: String(data.fullName || ''),
          position: String(data.position || ''),
          roles: (Array.isArray(data.roles) ? data.roles : ['SCHOOL_ADMIN']) as RoleCode[],
          donViIds: Array.isArray(data.donViIds) ? data.donViIds : [],
          lienDoiIds: Array.isArray(data.lienDoiIds) ? data.lienDoiIds : [],
          active: data.active !== false,
          mustChangePassword: Boolean(data.mustChangePassword),
          lastLoginAt: data.lastLoginAt ? String(data.lastLoginAt) : existing?.lastLoginAt,
          passwordSalt: existing?.passwordSalt,
          passwordHash: existing?.passwordHash,
          createdAt: existing?.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      });
      const resolvedDonVis = donVis.length > 0 ? donVis : baseState.DON_VI;
      const resolvedLienDois = lienDois.length > 0 ? lienDois : baseState.LIEN_DOI;
      const withAdmins = ensureCityAdminAccounts(cloudUsers).users;
      const withWards = ensureWardAccounts(withAdmins, resolvedDonVis).users;
      const withSchools = ensureSchoolAccounts(withWards, resolvedDonVis, resolvedLienDois).users;
      users = withSchools;
    }
  } else {
    const selfSnap = await getDoc(doc(db, 'users', safeId(binding.userId)));
    if (selfSnap.exists()) {
      const data = selfSnap.data();
      const cloudSelf: UserAccount = {
        userId: String(data.userId || binding.userId),
        username: data.username ? String(data.username) : binding.username,
        email: String(data.email || ''),
        fullName: String(data.fullName || binding.username || binding.userId),
        position: String(data.position || ''),
        roles: binding.roles,
        donViIds: binding.donViIds,
        lienDoiIds: binding.lienDoiIds,
        active: Boolean(data.active),
        mustChangePassword: Boolean(data.mustChangePassword),
        lastLoginAt: data.lastLoginAt ? String(data.lastLoginAt) : undefined,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const others = baseState.USERS.filter((u) => u.userId !== cloudSelf.userId);
      users = [cloudSelf, ...others];
    }
  }

  // Audit logs (admin only)
  let auditLogs: AuditLogEntry[] = baseState.AUDIT_LOG;
  if (isCityAdmin) {
    try {
      const logSnap = await getDocs(query(collection(db, 'auditLogs'), limit(300)));
      auditLogs = logSnap.docs.map((d) => {
        const data = d.data();
        const ts =
          data.createdAt && typeof data.createdAt.toDate === 'function'
            ? data.createdAt.toDate().toISOString()
            : new Date().toISOString();
        return {
          logId: String(data.logId || d.id),
          timestamp: ts,
          userId: String(data.userId || ''),
          userEmail: '',
          userRole: 'CITY_ADMIN',
          action: (data.action || 'UPDATE') as AuditLogEntry['action'],
          tableName: String(data.tableName || ''),
          recordId: String(data.recordId || ''),
          summary: String(data.summary || ''),
        };
      });
    } catch {
      // keep existing audit logs
    }
  }

  const fallbackSanChois = baseState.SAN_CHOI_TW.filter((s) => s.schoolYear === activeSchoolYear);

  return {
    bootstrapped: true,
    state: {
      ...baseState,
      schoolYear: activeSchoolYear,
      USERS: users,
      DON_VI: donVis.length > 0 ? donVis : baseState.DON_VI,
      LIEN_DOI: lienDois.length > 0 ? lienDois : baseState.LIEN_DOI,
      SAN_CHOI_TW: sanChois.length > 0 ? sanChois : fallbackSanChois,
      CONFIG: configs.length > 0 ? configs : baseState.CONFIG,
      confirmedNA,
      confirmedNAByYear: mergedConfirmedNAByYear,
      TO_CHUC_DOI: tables.TO_CHUC_DOI as unknown as DatabaseState['TO_CHUC_DOI'],
      HOAT_DONG: tables.HOAT_DONG as unknown as DatabaseState['HOAT_DONG'],
      THAM_GIA: tables.THAM_GIA as unknown as DatabaseState['THAM_GIA'],
      THAM_GIA_SAN_CHOI: tables.THAM_GIA_SAN_CHOI as unknown as DatabaseState['THAM_GIA_SAN_CHOI'],
      REN_LUYEN: tables.REN_LUYEN as unknown as DatabaseState['REN_LUYEN'],
      HO_TRO: tables.HO_TRO as unknown as DatabaseState['HO_TRO'],
      QUYEN_TRE_EM: tables.QUYEN_TRE_EM as unknown as DatabaseState['QUYEN_TRE_EM'],
      BAO_VE_TRE_EM: tables.BAO_VE_TRE_EM as unknown as DatabaseState['BAO_VE_TRE_EM'],
      KIEM_TRA: tables.KIEM_TRA as unknown as DatabaseState['KIEM_TRA'],
      DOI_MOI: tables.DOI_MOI as unknown as DatabaseState['DOI_MOI'],
      BAO_CAO: reports,
      CHAM_DIEM: scoringRuns,
      AUDIT_LOG: auditLogs,
      VAN_BAN: dispatches,
    },
  };
  })();

  inflightStatePromises.set(inflightKey, task);
  try {
    return await task;
  } finally {
    inflightStatePromises.delete(inflightKey);
  }
}

async function fetchCloudDispatchesForBinding(
  binding: CloudUserBinding,
  isCityReader: boolean,
  isDistrict: boolean,
  activeSchoolYear: string
): Promise<VanBanRecord[]> {
  if (!auth.currentUser) return [];
  if (!isCityReader && !isDistrict) return [];

  const sy = normalizeSchoolYear(activeSchoolYear);
  const byId = new Map<string, VanBanRecord>();
  const ingest = (raw: Record<string, unknown>) => {
    try {
      const parsed = JSON.parse(String(raw.payloadJson || '{}')) as VanBanRecord;
      if (parsed && parsed.vanBanId) {
        if (!parsed.acks) parsed.acks = {};
        if (!parsed.schoolYear) parsed.schoolYear = String(raw.schoolYear || sy);
        byId.set(parsed.vanBanId, parsed);
      }
    } catch {
      // skip malformed dispatch payload
    }
  };

  try {
    if (isCityReader) {
      const docs = await fetchPaginatedDocs(
        collection(db, 'dispatches'),
        [where('schoolYear', '==', sy)],
        DEFAULT_PAGE_SIZE
      );
      docs.forEach((d) => ingest(d.data()));
    } else if (isDistrict && binding.donViIds.length > 0) {
      const dvList = binding.donViIds.slice(0, 15);
      const allWardsPromise = fetchPaginatedDocs(
        collection(db, 'dispatches'),
        [where('recipientScope', '==', 'ALL_WARDS'), where('schoolYear', '==', sy)],
        200
      );
      const targetedPromises = dvList.map((dvId) =>
        fetchPaginatedDocs(
          collection(db, 'dispatches'),
          [where('recipientDonViIds', 'array-contains', dvId), where('schoolYear', '==', sy)],
          200
        )
      );
      const sentPromises = dvList.map((dvId) =>
        fetchPaginatedDocs(
          collection(db, 'dispatches'),
          [where('senderDonViId', '==', dvId), where('schoolYear', '==', sy)],
          200
        )
      );
      const [allWardsDocs, targetedGroups, sentGroups] = await Promise.all([
        allWardsPromise,
        Promise.all(targetedPromises),
        Promise.all(sentPromises),
      ]);
      allWardsDocs.forEach((d) => ingest(d.data()));
      targetedGroups.flat().forEach((d) => ingest(d.data()));
      sentGroups.flat().forEach((d) => ingest(d.data()));
    }
  } catch (err) {
    console.warn('Could not load cloud dispatches:', err);
  }

  return Array.from(byId.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export async function fetchCloudDispatchReceipts(
  vanBanId: string
): Promise<Record<string, VanBanReceipt>> {
  const result: Record<string, VanBanReceipt> = {};
  if (!auth.currentUser) return result;
  const id = safeId(vanBanId);
  try {
    const docs = await fetchPaginatedDocs(collection(db, 'dispatches', id, 'receipts'), [], 200);
    docs.forEach((d) => {
      const data = d.data();
      result[d.id] = {
        donViId: String(data.donViId || d.id),
        donViName: String(data.donViName || d.id),
        status: (data.status || 'DA_XEM') as VanBanReceipt['status'],
        note: data.note ? String(data.note) : '',
        responseUrl: data.responseUrl ? String(data.responseUrl) : '',
        updatedBy: String(data.updatedBy || ''),
        updatedAt: new Date().toISOString(),
      };
    });
  } catch (err) {
    console.warn('Could not load dispatch receipts:', err);
  }
  return result;
}

export async function saveCloudDispatch(
  record: VanBanRecord,
  isUpdate = false
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const id = safeId(record.vanBanId);
  const sy = normalizeSchoolYear(record.schoolYear);
  const { acks: _acks, ...withoutAcks } = record;
  void _acks;
  const payloadJson = clip(JSON.stringify({ ...withoutAcks, schoolYear: sy, acks: {} }), 100000);
  const baseData = {
    vanBanId: id,
    soKyHieu: clip(record.soKyHieu || '', 80),
    trichYeu: clip(record.trichYeu || id, 300) || id,
    loaiVanBan: record.loaiVanBan,
    direction: record.direction,
    doKhan: record.doKhan,
    ngayBanHanh: clip(record.ngayBanHanh || new Date().toISOString().slice(0, 10), 20),
    recipientScope: record.recipientScope,
    recipientDonViIds: cleanStringArray(record.recipientDonViIds, 150),
    senderDonViId: safeId(record.senderDonViId || 'DV-TPCT'),
    senderDonViName: clip(record.senderDonViName || 'Hội đồng Đội TP Cần Thơ', 200),
    createdByUid: safeId(uid),
    schoolYear: clip(sy, 20),
    recordStatus: record.recordStatus === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE',
    payloadJson,
  };
  try {
    const ref = doc(db, 'dispatches', id);
    if (isUpdate) {
      await updateDoc(ref, {
        soKyHieu: baseData.soKyHieu,
        trichYeu: baseData.trichYeu,
        loaiVanBan: baseData.loaiVanBan,
        doKhan: baseData.doKhan,
        ngayBanHanh: baseData.ngayBanHanh,
        recipientScope: baseData.recipientScope,
        recipientDonViIds: baseData.recipientDonViIds,
        senderDonViName: baseData.senderDonViName,
        schoolYear: baseData.schoolYear,
        recordStatus: baseData.recordStatus,
        payloadJson: baseData.payloadJson,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...baseData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isUpdate ? OperationType.UPDATE : OperationType.CREATE,
      `dispatches/${id}`
    );
  }
}

export async function saveCloudDispatchReceipt(
  vanBanId: string,
  receipt: VanBanReceipt
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const dId = safeId(vanBanId);
  const rId = safeId(receipt.donViId);
  try {
    await setDoc(doc(db, 'dispatches', dId, 'receipts', rId), {
      donViId: rId,
      donViName: clip(receipt.donViName || rId, 200),
      status: receipt.status,
      note: clip(receipt.note || '', 2000),
      responseUrl: clip(receipt.responseUrl || '', 1000),
      updatedBy: safeId(uid),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `dispatches/${dId}/receipts/${rId}`);
  }
}

export async function saveCloudRecord(
  tableName: string,
  record: Record<string, unknown>,
  schoolYear: string,
  isUpdate: boolean
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const docData = toCloudModuleRecordDoc(tableName, record, uid, schoolYear);
  const path = `records/${docData.recordId}`;
  try {
    if (isUpdate) {
      await updateDoc(doc(db, 'records', docData.recordId), {
        summary: docData.summary,
        payloadJson: docData.payloadJson,
        status: docData.status,
        recordStatus: docData.recordStatus,
        version: docData.version,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'records', docData.recordId), docData);
    }
  } catch (error) {
    handleFirestoreError(error, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function saveCloudReport(report: BaoCaoRecord, isUpdate = false): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const docData = toCloudReportDoc(report, uid, report.schoolYear);
  const id = String(docData.baoCaoId);
  try {
    if (isUpdate) {
      await updateDoc(doc(db, 'reports', id), {
        title: docData.title,
        payloadJson: docData.payloadJson,
        status: docData.status,
        recordStatus: docData.recordStatus,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'reports', id), docData);
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isUpdate ? OperationType.UPDATE : OperationType.CREATE,
      `reports/${id}`
    );
  }
}

export async function deleteCloudReport(baoCaoId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const id = safeId(baoCaoId);
  try {
    await deleteDoc(doc(db, 'reports', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `reports/${id}`);
  }
}

export async function saveCloudScoringRun(run: ScoringRunRecord): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const docData = toCloudScoringRunDoc(run, uid, run.schoolYear);
  try {
    await setDoc(doc(db, 'scoringRuns', docData.runId), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `scoringRuns/${docData.runId}`);
  }
}

export async function saveCloudDonVi(d: DonVi): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const docData = toCloudDonViDoc(d, uid);
  try {
    await setDoc(doc(db, 'donVi', docData.donViId), docData);
    await bumpCloudCatalogVersion(undefined, (prev) => {
      const idx = prev.donVi.findIndex((x) => x.donViId === d.donViId);
      const nextDonVi = idx >= 0 ? prev.donVi.map((x, i) => (i === idx ? d : x)) : [...prev.donVi, d];
      return { ...prev, donVi: nextDonVi };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `donVi/${docData.donViId}`);
  }
}

export async function saveCloudLienDoi(l: LienDoi): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const docData = toCloudLienDoiDoc(l, uid);
  try {
    await setDoc(doc(db, 'lienDoi', docData.lienDoiId), docData);
    await bumpCloudCatalogVersion(undefined, (prev) => {
      const idx = prev.lienDoi.findIndex((x) => x.lienDoiId === l.lienDoiId);
      const nextLienDoi = idx >= 0 ? prev.lienDoi.map((x, i) => (i === idx ? l : x)) : [...prev.lienDoi, l];
      return { ...prev, lienDoi: nextLienDoi };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `lienDoi/${docData.lienDoiId}`);
  }
}

export async function saveCloudSystemConfig(
  configId: string,
  key: string,
  value: string,
  isOfficial = true
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const id = safeId(configId);
  try {
    await setDoc(doc(db, 'config', id), {
      configId: id,
      key: clip(key || id, 100) || id,
      value: clip(value, 20000),
      isOfficial: Boolean(isOfficial),
      updatedBy: safeId(uid),
      updatedAt: serverTimestamp(),
    });
    await bumpCloudCatalogVersion(undefined, (prev) => {
      const entry: ConfigEntry = {
        configId: id,
        group: 'SYSTEM',
        key: clip(key || id, 100) || id,
        value: clip(value, 20000),
        description: '',
        isOfficial: Boolean(isOfficial),
        updatedBy: safeId(uid),
        updatedAt: new Date().toISOString(),
      };
      const idx = prev.configs.findIndex((c) => c.configId === id || c.key === entry.key);
      const nextConfigs = idx >= 0 ? prev.configs.map((c, i) => (i === idx ? entry : c)) : [...prev.configs, entry];
      return { ...prev, configs: nextConfigs };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `config/${id}`);
  }
}

export async function saveCloudConfirmedNA(
  confirmedNA: DatabaseState['confirmedNA'],
  schoolYear = '2026-2027'
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const sy = normalizeSchoolYear(schoolYear);
  const cfgId = confirmedNAConfigId(sy);
  try {
    await setDoc(doc(db, 'config', cfgId), {
      configId: cfgId,
      key: cfgId,
      value: clip(JSON.stringify(confirmedNA || {}), 20000),
      isOfficial: true,
      updatedBy: safeId(uid),
      updatedAt: serverTimestamp(),
    });
    await bumpCloudCatalogVersion(undefined, (prev) => ({
      ...prev,
      confirmedNAByYear: {
        ...(prev.confirmedNAByYear || {}),
        [sy]: confirmedNA || {},
      },
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `config/${cfgId}`);
  }
}

export async function saveCloudUserAndBinding(u: UserAccount): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  try {
    const profileId = safeId(u.userId);
    const profileRef = doc(db, 'users', profileId);
    const existingProfile = await getDoc(profileRef);
    if (existingProfile.exists()) {
      await updateDoc(profileRef, toCloudUserProfileUpdateDoc(u));
    } else {
      await setDoc(profileRef, toCloudUserProfileDoc(u));
    }
    const q = query(collection(db, 'userBindings'), where('userId', '==', profileId), limit(1));
    const snap = await getDocs(q);
    if (!snap.empty) {
      const bDoc = snap.docs[0];
      await updateDoc(doc(db, 'userBindings', bDoc.id), {
        username: clip(u.username ? normalizeUsername(u.username) : '', 80),
        roles: cleanStringArray(u.roles, 5),
        donViIds: cleanStringArray(u.donViIds, 150),
        lienDoiIds: cleanStringArray(u.lienDoiIds, 20),
        active: Boolean(u.active),
        boundBy: uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${u.userId}`);
  }
}

export async function deleteCloudUser(userId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  try {
    await deleteDoc(doc(db, 'users', safeId(userId)));
    const q = query(collection(db, 'userBindings'), where('userId', '==', safeId(userId)), limit(1));
    const snap = await getDocs(q);
    if (!snap.empty) {
      await deleteDoc(doc(db, 'userBindings', snap.docs[0].id));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${userId}`);
  }
}

export async function changeOwnCloudPassword(
  currentPassword: string,
  newPassword: string,
  userId: string
): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.email) {
    throw new Error('Không tìm thấy phiên đăng nhập Firebase.');
  }
  const cred = EmailAuthProvider.credential(fbUser.email, currentPassword);
  await reauthenticateWithCredential(fbUser, cred);
  await updatePassword(fbUser, newPassword);
  try {
    await updateDoc(doc(db, 'users', safeId(userId)), {
      mustChangePassword: false,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if profile doc not yet bootstrapped
  }
}

/**
 * Hoãn ghi `lastLoginAt` 5 giây sau khi Dashboard hiển thị và tiết lưu tối đa 1 lần / 12 giờ / user
 * để 400 người dùng đăng nhập đồng thời tạo 0 lượt ghi tranh chấp ở giây cao điểm.
 */
export function markCloudLastLogin(userId: string, previousLastLoginAt?: string): void {
  if (!auth.currentUser) return;
  const cleanId = safeId(userId);
  const touchKey = `${LAST_LOGIN_TOUCH_PREFIX}:${cleanId}`;

  if (previousLastLoginAt) {
    const prevMs = Date.parse(previousLastLoginAt);
    if (Number.isFinite(prevMs) && Date.now() - prevMs < LAST_LOGIN_WRITE_THROTTLE_MS) {
      return;
    }
  }
  if (typeof window !== 'undefined') {
    try {
      const lastTouch = Number(window.localStorage.getItem(touchKey) || '0');
      if (lastTouch > 0 && Date.now() - lastTouch < LAST_LOGIN_WRITE_THROTTLE_MS) {
        return;
      }
      window.localStorage.setItem(touchKey, String(Date.now()));
    } catch {
      // Ignore storage error
    }
  }

  const runDeferred = () => {
    if (!auth.currentUser) return;
    void updateDoc(doc(db, 'users', cleanId), {
      lastLoginAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    }).catch(() => {
      // Non-fatal
    });
  };

  if (typeof window !== 'undefined') {
    window.setTimeout(() => {
      const idle = (window as unknown as { requestIdleCallback?: (cb: () => void) => void })
        .requestIdleCallback;
      if (typeof idle === 'function') idle(runDeferred);
      else runDeferred();
    }, 5000);
  } else {
    runDeferred();
  }
}

/**
 * Ghi nhật ký hệ thống sử dụng Auto-ID ngẫu nhiên phân tán đều của Firestore
 * (thay cho tiền tố thời gian tuần tự `LOG-${Date.now()}`) để chống Bigtable hotspotting ở 400 CCU.
 */
export async function writeCloudAuditLog(
  action: string,
  tableName: string,
  recordId: string,
  summary: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const logRef = doc(collection(db, 'auditLogs'));
  const logId = logRef.id;
  try {
    await setDoc(logRef, {
      logId,
      userId: safeId(uid),
      action,
      tableName: clip(tableName, 64),
      recordId: clip(recordId, 128),
      summary: clip(summary, 1000),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Avoid interrupting user workflow on non-critical audit log failure
  }
}
