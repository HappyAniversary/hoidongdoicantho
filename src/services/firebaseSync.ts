import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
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
}

function safeId(raw: string): string {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `ID_${Date.now().toString(36).toUpperCase()}`;
}

function clip(val: unknown, max: number): string {
  return String(val ?? '').slice(0, max);
}

function normalizeSchoolYear(sy?: string): string {
  const s = String(sy || '').trim();
  return /^\d{4}-\d{4}$/.test(s) ? s : '2026-2027';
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

function toCloudSanChoiDoc(sc: SanChoiTW) {
  return {
    sanChoiId: safeId(sc.sanChoiId),
    maSanChoi: clip(sc.maSanChoi || '', 64),
    tenSanChoi: clip(sc.tenSanChoi || sc.sanChoiId || 'San choi', 300) || 'San choi',
    schoolYear: clip(sc.schoolYear || '2026-2027', 20) || '2026-2027',
    recordStatus: normalizeRecordStatus(sc.recordStatus),
    payloadJson: clip(JSON.stringify(sc), 10000),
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
  const summaryRaw =
    record.tenHoatDong || record.tenMoHinh || record.noiDungKiemTra || record.ghiChu || `${tableName} ${recordId}`;
  return {
    recordId,
    tableName,
    lienDoiId: safeId(String(record.lienDoiId || 'LD-UNKNOWN')),
    donViId: safeId(String(record.donViId || 'DV-TPCT')),
    ownerUid: safeId(ownerUid),
    schoolYear: normalizeSchoolYear(String(record.schoolYear || fallbackSchoolYear)),
    status: st,
    recordStatus: normalizeRecordStatus(String(record.recordStatus || 'ACTIVE')),
    summary: clip(summaryRaw, 2000),
    payloadJson: clip(JSON.stringify(record), 100000),
    version: Math.max(1, Number(record.version) || 1),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function toCloudReportDoc(r: BaoCaoRecord, ownerUid: string) {
  return {
    baoCaoId: safeId(r.baoCaoId),
    title: clip(r.tieuDe || r.baoCaoId, 300),
    loaiBaoCao: clip(r.loaiBaoCao, 64),
    phamVi: r.phamVi,
    schoolYear: clip(r.schoolYear || '2026-2027', 20),
    payloadJson: clip(JSON.stringify(r), 200000),
    createdBy: safeId(ownerUid),
    createdAt: serverTimestamp(),
  };
}

function toCloudScoringRunDoc(r: ScoringRunRecord, ownerUid: string) {
  return {
    runId: safeId(r.chamDiemId),
    scopeType: r.phamVi,
    scopeId: safeId(r.lienDoiId || r.donViId || 'DV-TPCT'),
    schoolYear: clip(r.schoolYear || '2026-2027', 20),
    totalScore: Number(r.finalScore100) || 0,
    payloadJson: clip(JSON.stringify(r), 200000),
    createdBy: safeId(ownerUid),
    createdAt: serverTimestamp(),
  };
}

/**
 * Resolves the signed-in Firebase Auth user's RBAC binding from Firestore.
 * For the verified owner (phu.tanan59@gmail.com), auto-bootstraps their own binding.
 */
export async function getOrBootstrapUserBinding(
  fallbackUsers: UserAccount[]
): Promise<CloudUserBinding | null> {
  const fbUser = auth.currentUser;
  if (!fbUser) return null;

  const uid = fbUser.uid;
  const email = (fbUser.email || '').trim().toLowerCase();
  const isOwner = fbUser.emailVerified && email === OWNER_SUPER_ADMIN_EMAIL;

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
      // Owner is authenticated via verified Google token even if bootstrap write hits transient error
      console.warn('Owner binding bootstrap warning:', error);
    }
    return bindingDoc;
  }

  return null;
}

export async function isCloudBootstrapped(): Promise<boolean> {
  if (!auth.currentUser) return false;
  try {
    const snap = await getDoc(doc(db, 'config', 'cloudBootstrap'));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function syncCatalogAndDataToCloud(
  state: DatabaseState,
  onProgress?: (label: string) => void
): Promise<CloudSyncSummary> {
  const actorUid = auth.currentUser?.uid;
  if (!actorUid) {
    throw new Error('Bạn cần đăng nhập tài khoản Google Chủ sở hữu trước khi đồng bộ lên Cloud.');
  }

  const summary: CloudSyncSummary = {
    donVi: 0,
    lienDoi: 0,
    sanChoi: 0,
    users: 0,
    config: 0,
    records: 0,
    reports: 0,
    scoringRuns: 0,
  };

  type WriteOp = {
    collection: string;
    id: string;
    ref: ReturnType<typeof doc>;
    createData: Record<string, unknown>;
    updateData: Record<string, unknown>;
  };

  const fetchExistingIds = async (colName: string, maxDocs: number): Promise<Set<string>> => {
    try {
      const snap = await getDocs(query(collection(db, colName), limit(maxDocs)));
      return new Set(snap.docs.map((d) => d.id));
    } catch {
      return new Set<string>();
    }
  };

  onProgress?.('Đang kiểm tra dữ liệu hiện có trên Cloud...');
  const [
    existingDonVi,
    existingLienDoi,
    existingSanChoi,
    existingConfig,
    existingUsers,
    existingRecords,
    existingReports,
    existingScoringRuns,
  ] = await Promise.all([
    fetchExistingIds('donVi', 500),
    fetchExistingIds('lienDoi', 1000),
    fetchExistingIds('sanChoi', 200),
    fetchExistingIds('config', 200),
    fetchExistingIds('users', 1000),
    fetchExistingIds('records', 2000),
    fetchExistingIds('reports', 500),
    fetchExistingIds('scoringRuns', 500),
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
  };

  const ops: WriteOp[] = [];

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
    const full = toCloudSanChoiDoc(sc);
    const { sanChoiId: _ignore, ...upd } = full;
    void _ignore;
    ops.push({ collection: 'sanChoi', id, ref: doc(db, 'sanChoi', id), createData: full, updateData: upd });
    summary.sanChoi += 1;
  });

  state.CONFIG.forEach((c) => {
    const id = safeId(c.configId);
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

  const confirmedNaVal = clip(JSON.stringify(state.confirmedNA || {}), 20000);
  ops.push({
    collection: 'config',
    id: 'confirmedNA',
    ref: doc(db, 'config', 'confirmedNA'),
    createData: {
      configId: 'confirmedNA',
      key: 'confirmedNA',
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

  state.USERS.forEach((u) => {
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
      const full = toCloudModuleRecordDoc(tableName, row, actorUid, state.schoolYear);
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
    const full = toCloudReportDoc(r, actorUid);
    ops.push({
      collection: 'reports',
      id: full.baoCaoId,
      ref: doc(db, 'reports', full.baoCaoId),
      createData: full,
      updateData: {
        title: full.title,
        payloadJson: full.payloadJson,
      },
    });
    summary.reports += 1;
  });

  state.CHAM_DIEM.forEach((r) => {
    const full = toCloudScoringRunDoc(r, actorUid);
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

  const applySingleOp = async (op: WriteOp) => {
    const isUpdate = existingByCol[op.collection]?.has(op.id) ?? false;
    if (isUpdate) {
      await updateDoc(op.ref, op.updateData);
    } else {
      await setDoc(op.ref, op.createData);
    }
  };

  // Group into collection-scoped batches <= 200 writes for fast sync & precise error reporting
  const collectionOrder = ['donVi', 'lienDoi', 'sanChoi', 'config', 'users', 'records', 'reports', 'scoringRuns'];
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
        // Identify the exact failing document and operation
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

  // Write sentinel after everything succeeds (idempotent create vs update)
  const sentinelRef = doc(db, 'config', 'cloudBootstrap');
  const sentinelValue = JSON.stringify({ syncedAt: new Date().toISOString(), ...summary });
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

  // Skip the verified Google owner account itself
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
        error: `${user.username || authEmail}: ${rateLimited ? 'Đã chạm giới hạn tạo tài khoản/giờ của Firebase Auth (100 TK/giờ/IP). Hãy chờ khoảng 1 giờ rồi bấm lại — các TK đã tạo sẽ được giữ nguyên.' : mapFirebaseAuthError(err)}`,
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

  // Pre-fetch already-provisioned user IDs so re-runs only process missing accounts
  const alreadyProvisioned = new Set<string>();
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(500)));
    snap.docs.forEach((d) => {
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
          result.errors.push(`Còn ${remaining} tài khoản chưa tạo do chạm giới hạn tạm thời của Firebase Auth.`);
        }
        break;
      }
    }
    // Small pacing delay to reduce Firebase Auth rate throttling
    if (i < users.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
  }
  onProgress?.(users.length, users.length, 'Hoàn tất');
  return result;
}

/**
 * Loads the cloud database scoped strictly to the signed-in user's RBAC binding
 * so Firestore security rules and quota limits are respected on every read.
 */
export async function fetchCloudDatabaseState(
  baseState: DatabaseState,
  binding: CloudUserBinding
): Promise<{ state: DatabaseState; bootstrapped: boolean }> {
  const fbUser = auth.currentUser;
  if (!fbUser) return { state: baseState, bootstrapped: false };

  const bootstrapped = await isCloudBootstrapped();
  if (!bootstrapped) return { state: baseState, bootstrapped: false };

  const isCityAdmin =
    (fbUser.emailVerified && (fbUser.email || '').trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL) ||
    binding.roles.includes('SUPER_ADMIN') ||
    binding.roles.includes('CITY_ADMIN');
  const isCityReader = isCityAdmin || binding.roles.includes('AUDITOR');
  const isDistrict = binding.roles.includes('DISTRICT_ADMIN') && !isCityAdmin;

  // Directory collections (simple bounded queries matching Firestore list rules)
  const [dvSnap, ldSnap, scSnap, cfgSnap, rpSnap, srSnap] = await Promise.all([
    getDocs(query(collection(db, 'donVi'), limit(300))),
    getDocs(query(collection(db, 'lienDoi'), limit(500))),
    getDocs(query(collection(db, 'sanChoi'), limit(100))),
    getDocs(query(collection(db, 'config'), limit(100))),
    getDocs(query(collection(db, 'reports'), limit(200))),
    getDocs(query(collection(db, 'scoringRuns'), limit(100))),
  ]);

  const donVis: DonVi[] = dvSnap.docs
    .map((d) => {
      const data = d.data();
      try {
        if (data.payloadJson) return JSON.parse(data.payloadJson) as DonVi;
      } catch {
        // fallback below
      }
      return null;
    })
    .filter((x): x is DonVi => Boolean(x));

  const lienDois: LienDoi[] = ldSnap.docs
    .map((d) => {
      const data = d.data();
      try {
        if (data.payloadJson) return JSON.parse(data.payloadJson) as LienDoi;
      } catch {
        // fallback below
      }
      return null;
    })
    .filter((x): x is LienDoi => Boolean(x));

  const sanChois: SanChoiTW[] = scSnap.docs
    .map((d) => {
      const data = d.data();
      try {
        if (data.payloadJson) return JSON.parse(data.payloadJson) as SanChoiTW;
      } catch {
        // fallback below
      }
      return null;
    })
    .filter((x): x is SanChoiTW => Boolean(x));

  const configs: ConfigEntry[] = [];
  let confirmedNA = baseState.confirmedNA;
  cfgSnap.docs.forEach((d) => {
    const data = d.data();
    if (d.id === 'cloudBootstrap') return;
    if (d.id === 'confirmedNA') {
      try {
        confirmedNA = JSON.parse(String(data.value || '{}'));
      } catch {
        // keep default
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

  const reports: BaoCaoRecord[] = rpSnap.docs
    .map((d) => {
      try {
        return JSON.parse(String(d.data().payloadJson || '{}')) as BaoCaoRecord;
      } catch {
        return null;
      }
    })
    .filter((x): x is BaoCaoRecord => Boolean(x && x.baoCaoId));

  const scoringRuns: ScoringRunRecord[] = srSnap.docs
    .map((d) => {
      try {
        return JSON.parse(String(d.data().payloadJson || '{}')) as ScoringRunRecord;
      } catch {
        return null;
      }
    })
    .filter((x): x is ScoringRunRecord => Boolean(x && x.chamDiemId));

  // Scoped records query matching Firestore rules exactly
  let recordDocs: Array<Record<string, unknown>> = [];
  if (isCityReader) {
    const recSnap = await getDocs(query(collection(db, 'records'), limit(1000)));
    recordDocs = recSnap.docs.map((d) => d.data());
  } else if (isDistrict && binding.donViIds.length > 0) {
    const recSnap = await getDocs(
      query(
        collection(db, 'records'),
        where('donViId', 'in', binding.donViIds.slice(0, 30)),
        limit(500)
      )
    );
    recordDocs = recSnap.docs.map((d) => d.data());
  } else if (binding.lienDoiIds.length > 0) {
    const recSnap = await getDocs(
      query(
        collection(db, 'records'),
        where('lienDoiId', 'in', binding.lienDoiIds.slice(0, 30)),
        limit(300)
      )
    );
    recordDocs = recSnap.docs.map((d) => d.data());
  }

  const tables: Record<string, Array<Record<string, unknown>>> = {};
  BUSINESS_TABLES.forEach((t) => {
    tables[t] = [];
  });
  recordDocs.forEach((data) => {
    const tName = String(data.tableName || '');
    if (!tables[tName]) return;
    try {
      const parsed = JSON.parse(String(data.payloadJson || '{}')) as Record<string, unknown>;
      tables[tName].push(parsed);
    } catch {
      // skip corrupted record
    }
  });

  // Users (full list for city admin; self only otherwise)
  let users = baseState.USERS;
  if (isCityAdmin) {
    const uSnap = await getDocs(query(collection(db, 'users'), limit(500)));
    if (!uSnap.empty) {
      const localById = new Map(baseState.USERS.map((u) => [u.userId, u]));
      const cloudUsers: UserAccount[] = uSnap.docs.map((d) => {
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
      const logSnap = await getDocs(query(collection(db, 'auditLogs'), limit(200)));
      auditLogs = logSnap.docs.map((d) => {
        const data = d.data();
        return {
          logId: String(data.logId || d.id),
          timestamp: new Date().toISOString(),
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

  return {
    bootstrapped: true,
    state: {
      ...baseState,
      USERS: users,
      DON_VI: donVis.length > 0 ? donVis : baseState.DON_VI,
      LIEN_DOI: lienDois.length > 0 ? lienDois : baseState.LIEN_DOI,
      SAN_CHOI_TW: sanChois.length > 0 ? sanChois : baseState.SAN_CHOI_TW,
      CONFIG: configs.length > 0 ? configs : baseState.CONFIG,
      confirmedNA,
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
      VAN_BAN: await fetchCloudDispatchesForBinding(binding, isCityReader, isDistrict),
    },
  };
}

async function fetchCloudDispatchesForBinding(
  binding: CloudUserBinding,
  isCityReader: boolean,
  isDistrict: boolean
): Promise<VanBanRecord[]> {
  if (!auth.currentUser) return [];
  if (!isCityReader && !isDistrict) return [];

  const byId = new Map<string, VanBanRecord>();
  const ingest = (raw: Record<string, unknown>) => {
    try {
      const parsed = JSON.parse(String(raw.payloadJson || '{}')) as VanBanRecord;
      if (parsed && parsed.vanBanId) {
        if (!parsed.acks) parsed.acks = {};
        byId.set(parsed.vanBanId, parsed);
      }
    } catch {
      // skip malformed dispatch payload
    }
  };

  try {
    if (isCityReader) {
      const snap = await getDocs(query(collection(db, 'dispatches'), limit(300)));
      snap.docs.forEach((d) => ingest(d.data()));
    } else if (isDistrict && binding.donViIds.length > 0) {
      const dvSlice = binding.donViIds.slice(0, 30);
      const [allWardsSnap, targetedSnap, sentSnap] = await Promise.all([
        getDocs(query(collection(db, 'dispatches'), where('recipientScope', '==', 'ALL_WARDS'), limit(200))),
        getDocs(query(collection(db, 'dispatches'), where('recipientDonViIds', 'array-contains-any', dvSlice), limit(200))),
        getDocs(query(collection(db, 'dispatches'), where('senderDonViId', 'in', dvSlice), limit(200))),
      ]);
      allWardsSnap.docs.forEach((d) => ingest(d.data()));
      targetedSnap.docs.forEach((d) => ingest(d.data()));
      sentSnap.docs.forEach((d) => ingest(d.data()));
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
    const snap = await getDocs(query(collection(db, 'dispatches', id, 'receipts'), limit(200)));
    snap.docs.forEach((d) => {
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
  const { acks: _acks, ...withoutAcks } = record;
  void _acks;
  const payloadJson = clip(JSON.stringify({ ...withoutAcks, acks: {} }), 100000);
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
    schoolYear: clip(record.schoolYear || '2026-2027', 20),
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

export async function saveCloudReport(report: BaoCaoRecord): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const docData = toCloudReportDoc(report, uid);
  try {
    await setDoc(doc(db, 'reports', docData.baoCaoId), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reports/${docData.baoCaoId}`);
  }
}

export async function saveCloudScoringRun(run: ScoringRunRecord): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const docData = toCloudScoringRunDoc(run, uid);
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
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `lienDoi/${docData.lienDoiId}`);
  }
}

export async function saveCloudConfirmedNA(
  confirmedNA: DatabaseState['confirmedNA']
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  try {
    await setDoc(doc(db, 'config', 'confirmedNA'), {
      configId: 'confirmedNA',
      key: 'confirmedNA',
      value: clip(JSON.stringify(confirmedNA || {}), 20000),
      isOfficial: true,
      updatedBy: safeId(uid),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'config/confirmedNA');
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
    // Also update existing binding if we know its UID (stored as userId query)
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

export async function markCloudLastLogin(userId: string): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await updateDoc(doc(db, 'users', safeId(userId)), {
      lastLoginAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal
  }
}

export async function writeCloudAuditLog(
  action: string,
  tableName: string,
  recordId: string,
  summary: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const logId = `LOG-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1000)}`;
  try {
    await setDoc(doc(db, 'auditLogs', logId), {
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
