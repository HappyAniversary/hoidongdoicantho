/**
 * Script quản trị (Node.js + Firebase Admin SDK) khởi tạo & đồng bộ hàng loạt ~345 tài khoản
 * (Quản trị & Cán bộ cấp TP, 103 Xã/Phường, 239 Liên đội) lên Firebase Authentication & Cloud Firestore.
 *
 * Ưu điểm:
 * - Chạy qua Firebase Admin SDK nên KHÔNG bị giới hạn 100 tài khoản/giờ/IP của Client SDK.
 * - Không ghi đè mật khẩu của các tài khoản đã tồn tại (trừ khi truyền cờ --reset-passwords).
 * - Đồng bộ đồng thời /userBindings/{uid}, /users/{userId} và /admins/{uid} đúng chuẩn firestore.rules.
 *
 * Cách chạy:
 *   1) Kiểm tra thử danh sách tài khoản (không ghi lên Cloud):
 *      npm run provision:accounts -- --dry-run
 *
 *   2) Chạy thật với Service Account Key JSON:
 *      GOOGLE_APPLICATION_CREDENTIALS=./serviceAccountKey.json npm run provision:accounts
 *      hoặc:
 *      npm run provision:accounts -- --service-account ./serviceAccountKey.json --sync-catalog
 *
 *   Tùy chọn:
 *      --scope all|city|wards|schools   Phạm vi tài khoản cần đồng bộ (mặc định: all)
 *      --password <mat_khau>            Mật khẩu khởi tạo cho tài khoản tạo mới (mặc định: Abc@1234)
 *      --reset-passwords                Đặt lại mật khẩu cho cả tài khoản đã tồn tại trên Auth
 *      --sync-catalog                   Đồng bộ luôn danh mục 103 xã/phường, 239 Liên đội, cấu hình lên Firestore
 *      --project-id <id>                Ghi đè Firebase Project ID
 *      --database-id <id>               Ghi đè Firestore Database ID (mặc định đọc từ firebase-applet-config.json)
 *      --concurrency <so_luong>         Số luồng tạo Auth song song (mặc định: 10)
 *      --export-csv <duong_dan.csv>     Xuất danh sách tài khoản (không kèm mật khẩu thô) ra CSV
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, getApps, initializeApp, ServiceAccount } from 'firebase-admin/app';
import { Auth, getAuth, UserRecord } from 'firebase-admin/auth';
import { FieldValue, Firestore, getFirestore } from 'firebase-admin/firestore';
import { createOfficialDirectoryDatabaseState } from '../src/data/officialDirectory';
import { OWNER_SUPER_ADMIN_EMAIL, isAdminRoles } from '../src/services/authService';
import {
  DEFAULT_SCHOOL_PASSWORD,
  ensureCityAdminAccounts,
  ensureSchoolAccounts,
  ensureStaffAccountCredentials,
  ensureWardAccounts,
  isWardAccount,
  normalizeUsername,
} from '../src/services/schoolAccounts';
import { ConfigEntry, DonVi, LienDoi, SanChoiTW, UserAccount } from '../src/types/schema';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

type ProvisionScope = 'all' | 'city' | 'wards' | 'schools';

interface CliOptions {
  dryRun: boolean;
  serviceAccountPath: string;
  projectId: string;
  databaseId: string;
  authEmailDomain: string;
  scope: ProvisionScope;
  initialPassword: string;
  resetPasswords: boolean;
  syncCatalog: boolean;
  concurrency: number;
  exportCsvPath: string;
}

function readAppletConfig(): { projectId: string; firestoreDatabaseId: string } {
  const cfgPath = path.join(PROJECT_ROOT, 'firebase-applet-config.json');
  if (!fs.existsSync(cfgPath)) {
    return { projectId: '', firestoreDatabaseId: '(default)' };
  }
  const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
    projectId?: string;
    firestoreDatabaseId?: string;
  };
  return {
    projectId: raw.projectId || '',
    firestoreDatabaseId: raw.firestoreDatabaseId || '(default)',
  };
}

function parseArgs(argv: string[]): CliOptions {
  const applet = readAppletConfig();
  const opts: CliOptions = {
    dryRun: false,
    serviceAccountPath:
      process.env.GOOGLE_APPLICATION_CREDENTIALS ||
      process.env.FIREBASE_SERVICE_ACCOUNT_PATH ||
      '',
    projectId: process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || applet.projectId,
    databaseId:
      process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
      process.env.FIRESTORE_DATABASE_ID ||
      applet.firestoreDatabaseId ||
      '(default)',
    authEmailDomain: process.env.VITE_AUTH_EMAIL_DOMAIN || 'doi-cantho.local',
    scope: 'all',
    initialPassword: process.env.FIREBASE_INITIAL_PASSWORD || DEFAULT_SCHOOL_PASSWORD,
    resetPasswords: false,
    syncCatalog: false,
    concurrency: 10,
    exportCsvPath: '',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--reset-passwords') opts.resetPasswords = true;
    else if (arg === '--sync-catalog') opts.syncCatalog = true;
    else if (arg === '--service-account' && argv[i + 1]) {
      opts.serviceAccountPath = argv[++i];
    } else if (arg === '--project-id' && argv[i + 1]) {
      opts.projectId = argv[++i];
    } else if (arg === '--database-id' && argv[i + 1]) {
      opts.databaseId = argv[++i];
    } else if (arg === '--scope' && argv[i + 1]) {
      const s = argv[++i].toLowerCase();
      if (s === 'all' || s === 'city' || s === 'wards' || s === 'schools') {
        opts.scope = s;
      } else {
        throw new Error(`Giá trị --scope không hợp lệ: ${s} (chấp nhận: all | city | wards | schools)`);
      }
    } else if (arg === '--password' && argv[i + 1]) {
      opts.initialPassword = argv[++i];
    } else if (arg === '--concurrency' && argv[i + 1]) {
      opts.concurrency = Math.max(1, Math.min(25, Number(argv[++i]) || 10));
    } else if (arg === '--export-csv' && argv[i + 1]) {
      opts.exportCsvPath = argv[++i];
    }
  }

  if (opts.initialPassword.length < 8) {
    throw new Error('Mật khẩu khởi tạo (--password) phải có tối thiểu 8 ký tự.');
  }

  return opts;
}

function safeId(raw: string): string {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `ID_${Date.now().toString(36).toUpperCase()}`;
}

function clip(val: unknown, max: number): string {
  return String(val ?? '').slice(0, max);
}

function toAuthEmail(identifier: string, domain: string): string {
  const clean = String(identifier || '').trim().toLowerCase();
  if (!clean) return '';
  if (clean.includes('@')) return clean;
  return `${clean}@${domain}`;
}

function classifyAccount(u: UserAccount): 'OWNER' | 'CITY_STAFF' | 'WARD' | 'SCHOOL' {
  if ((u.email || '').trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL) return 'OWNER';
  if (isWardAccount(u)) return 'WARD';
  if (u.roles.includes('SCHOOL_ADMIN') && !isAdminRoles(u.roles) && !isWardAccount(u)) return 'SCHOOL';
  return 'CITY_STAFF';
}

function buildCanonicalRoster() {
  const state = createOfficialDirectoryDatabaseState();
  const withAdmins = ensureCityAdminAccounts(state.USERS);
  const withWards = ensureWardAccounts(withAdmins.users, state.DON_VI);
  const withSchools = ensureSchoolAccounts(withWards.users, state.DON_VI, state.LIEN_DOI);
  const withCreds = ensureStaffAccountCredentials(withSchools.users);
  return {
    state: { ...state, USERS: withCreds.users },
    users: withCreds.users,
  };
}

function exportAccountsToCsv(csvPath: string, users: UserAccount[], donVis: DonVi[], domain: string) {
  const donViMap = new Map(donVis.map((d) => [d.donViId, d.tenDonVi]));
  const esc = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
  const header = [
    'Nhom',
    'Ma tai khoan',
    'Ten dang nhap',
    'Auth Email (Firebase)',
    'Ho ten / Don vi',
    'Chuc vu',
    'Vai tro',
    'Xa/Phuong',
    'Ma Lien doi',
  ];
  const lines = [
    header.map(esc).join(','),
    ...users.map((u) => {
      const group = classifyAccount(u);
      const loginKey = u.username ? normalizeUsername(u.username) : (u.email || '').trim().toLowerCase();
      const authEmail = toAuthEmail(loginKey, domain);
      const wardNames = (u.donViIds || []).map((id) => donViMap.get(id) || id).join('; ');
      return [
        group,
        u.userId,
        u.username || '',
        authEmail,
        u.fullName,
        u.position,
        u.roles.join('|'),
        wardNames,
        (u.lienDoiIds || []).join('; '),
      ]
        .map(esc)
        .join(',');
    }),
  ];
  const resolved = path.resolve(process.cwd(), csvPath);
  fs.writeFileSync(resolved, '\uFEFF' + lines.join('\n'), 'utf8');
  console.log(`[CSV] Đã xuất danh sách ${users.length} tài khoản ra: ${resolved}`);
}

function initAdminServices(opts: CliOptions): { adminAuth: Auth; adminDb: Firestore } {
  if (!opts.serviceAccountPath) {
    throw new Error(
      'Thiếu thông tin xác thực Admin SDK. Hãy đặt biến môi trường GOOGLE_APPLICATION_CREDENTIALS=/path/to/serviceAccountKey.json hoặc truyền --service-account <path>.'
    );
  }
  const resolvedKeyPath = path.resolve(process.cwd(), opts.serviceAccountPath);
  if (!fs.existsSync(resolvedKeyPath)) {
    throw new Error(`Không tìm thấy tệp Service Account JSON tại: ${resolvedKeyPath}`);
  }
  const serviceAccount = JSON.parse(fs.readFileSync(resolvedKeyPath, 'utf8')) as ServiceAccount & {
    project_id?: string;
  };
  const projectId = opts.projectId || serviceAccount.projectId || serviceAccount.project_id || '';

  const app =
    getApps()[0] ||
    initializeApp({
      credential: cert(serviceAccount),
      ...(projectId ? { projectId } : {}),
    });

  const adminAuth = getAuth(app);
  const dbId = opts.databaseId.trim();
  const adminDb = !dbId || dbId === '(default)' ? getFirestore(app) : getFirestore(app, dbId);
  return { adminAuth, adminDb };
}

async function syncStaticCatalogViaAdmin(
  adminDb: Firestore,
  donVis: DonVi[],
  lienDois: LienDoi[],
  sanChois: SanChoiTW[],
  configs: ConfigEntry[],
  schoolYear: string
) {
  console.log(`[Catalog] Đang đồng bộ ${donVis.length} đơn vị, ${lienDois.length} Liên đội và gói gộp catalogSnapshot lên Firestore...`);
  const actorTag = 'ADMIN_SDK_SCRIPT';
  type DocWrite = { col: string; id: string; data: Record<string, unknown> };
  const writes: DocWrite[] = [];

  donVis.forEach((d) => {
    const id = safeId(d.donViId);
    writes.push({
      col: 'donVi',
      id,
      data: {
        donViId: id,
        maDonVi: clip(d.maDonVi || id, 64),
        tenDonVi: clip(d.tenDonVi || id, 200),
        loaiDonVi: d.loaiDonVi,
        parentId: clip(d.parentId || '', 128),
        soLienDoiKeHoach: Number(d.soLienDoiKeHoach) || 0,
        recordStatus: d.recordStatus || 'ACTIVE',
        ghiChu: clip(d.ghiChu || '', 1000),
        payloadJson: clip(JSON.stringify(d), 10000),
        updatedBy: actorTag,
        updatedAt: FieldValue.serverTimestamp(),
      },
    });
  });

  lienDois.forEach((l) => {
    const id = safeId(l.lienDoiId);
    writes.push({
      col: 'lienDoi',
      id,
      data: {
        lienDoiId: id,
        maLienDoi: clip(l.maLienDoi || id, 64),
        donViId: safeId(l.donViId),
        tenLienDoi: clip(l.tenLienDoi || id, 240),
        tenTruong: clip(l.tenTruong || l.tenLienDoi || '', 240),
        capHoc: l.capHoc,
        tongSoHocSinh: Number(l.tongSoHocSinh) || 0,
        tongSoThieuNhi: Number(l.tongSoThieuNhi) || 0,
        recordStatus: l.recordStatus || 'ACTIVE',
        payloadJson: clip(JSON.stringify(l), 10000),
        updatedBy: actorTag,
        updatedAt: FieldValue.serverTimestamp(),
      },
    });
  });

  const naCfgId = `confirmedNA_${schoolYear}`;
  writes.push({
    col: 'config',
    id: naCfgId,
    data: {
      configId: naCfgId,
      key: naCfgId,
      value: '{}',
      isOfficial: true,
      updatedBy: actorTag,
      updatedAt: FieldValue.serverTimestamp(),
    },
  });

  writes.push({
    col: 'config',
    id: 'CFG-001',
    data: {
      configId: 'CFG-001',
      key: 'CURRENT_SCHOOL_YEAR',
      value: schoolYear,
      isOfficial: true,
      updatedBy: actorTag,
      updatedAt: FieldValue.serverTimestamp(),
    },
  });

  const nextCatalogVer = String(Date.now());
  const cleanConfigs = (configs || []).filter((c) => {
    const cid = safeId(c.configId);
    return (
      cid !== 'cloudBootstrap' &&
      cid !== 'catalogSnapshot' &&
      cid !== 'confirmedNA' &&
      !cid.startsWith('confirmedNA_')
    );
  });

  // Đọc giữ nguyên cấu hình miễn trừ N/A hiện có trên Cloud (nếu đã từng duyệt N/A) để nhúng vào catalogSnapshot
  let existingNaForYear: Record<string, unknown> = {};
  try {
    const prevNaSnap = await adminDb.collection('config').doc(naCfgId).get();
    if (prevNaSnap.exists) {
      existingNaForYear = JSON.parse(String(prevNaSnap.data()?.value || '{}')) as Record<string, unknown>;
    }
  } catch {
    existingNaForYear = {};
  }

  const catalogSnapshotJson = JSON.stringify({
    catalogVersion: nextCatalogVer,
    donVi: donVis,
    lienDoi: lienDois,
    configs: cleanConfigs,
    sanChoi: sanChois || [],
    confirmedNAByYear: {
      [schoolYear]: existingNaForYear,
    },
  });

  if (catalogSnapshotJson.length <= 580000) {
    writes.push({
      col: 'config',
      id: 'catalogSnapshot',
      data: {
        configId: 'catalogSnapshot',
        key: 'catalogSnapshot',
        value: catalogSnapshotJson,
        isOfficial: true,
        updatedBy: actorTag,
        updatedAt: FieldValue.serverTimestamp(),
      },
    });
  }

  writes.push({
    col: 'config',
    id: 'cloudBootstrap',
    data: {
      configId: 'cloudBootstrap',
      key: 'cloudBootstrap',
      value: JSON.stringify({
        syncedAt: new Date().toISOString(),
        catalogVersion: nextCatalogVer,
        snapshotVersion: catalogSnapshotJson.length <= 580000 ? nextCatalogVer : '',
        donVi: donVis.length,
        lienDoi: lienDois.length,
      }),
      isOfficial: true,
      updatedBy: actorTag,
      updatedAt: FieldValue.serverTimestamp(),
    },
  });

  const chunkSize = 200;
  for (let i = 0; i < writes.length; i += chunkSize) {
    const batch = adminDb.batch();
    const slice = writes.slice(i, i + chunkSize);
    slice.forEach((w) => {
      const ref = adminDb.collection(w.col).doc(w.id);
      if (w.id.startsWith('confirmedNA_')) {
        batch.set(ref, w.data, { merge: true });
      } else {
        batch.set(ref, w.data);
      }
    });
    await batch.commit();
  }
  console.log(`[Catalog] Hoàn tất đồng bộ ${writes.length} tài liệu danh mục & cấu hình.`);
}

async function runPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { state, users } = buildCanonicalRoster();

  const activeWards = state.DON_VI.filter((d) => d.recordStatus === 'ACTIVE' && d.loaiDonVi !== 'THANH_PHO');
  const activeSchools = state.LIEN_DOI.filter((l) => l.recordStatus === 'ACTIVE');

  const ownerAccounts = users.filter((u) => classifyAccount(u) === 'OWNER');
  const cityAccounts = users.filter((u) => classifyAccount(u) === 'CITY_STAFF');
  const wardAccounts = users.filter((u) => classifyAccount(u) === 'WARD');
  const schoolAccounts = users.filter((u) => classifyAccount(u) === 'SCHOOL');

  const selectedTargets = users.filter((u) => {
    if (!u.active) return false;
    const cls = classifyAccount(u);
    if (cls === 'OWNER') return opts.scope === 'all' || opts.scope === 'city';
    if (opts.scope === 'city') return cls === 'CITY_STAFF';
    if (opts.scope === 'wards') return cls === 'WARD';
    if (opts.scope === 'schools') return cls === 'SCHOOL';
    return true;
  });

  // Kiểm tra chống trùng authEmail tuyệt đối trước khi chạy
  const seenEmails = new Map<string, string>();
  const duplicates: string[] = [];
  selectedTargets.forEach((u) => {
    const cls = classifyAccount(u);
    const loginKey =
      cls === 'OWNER'
        ? OWNER_SUPER_ADMIN_EMAIL
        : u.username
        ? normalizeUsername(u.username)
        : (u.email || '').trim().toLowerCase();
    const authEmail = toAuthEmail(loginKey, opts.authEmailDomain);
    if (seenEmails.has(authEmail)) {
      duplicates.push(`${authEmail} (${seenEmails.get(authEmail)} vs ${u.userId})`);
    } else {
      seenEmails.set(authEmail, u.userId);
    }
  });

  console.log('======================================================================');
  console.log(' KHỞI TẠO / ĐỒNG BỘ HÀNG LOẠT TÀI KHOẢN — HỘI ĐỒNG ĐỘI TP CẦN THƠ');
  console.log('======================================================================');
  console.log(`- Project ID          : ${opts.projectId || '(từ Service Account)'}`);
  console.log(`- Firestore Database  : ${opts.databaseId}`);
  console.log(`- Auth Email Domain   : @${opts.authEmailDomain}`);
  console.log(`- Danh mục chính thức : ${activeWards.length} Xã/Phường · ${activeSchools.length} Liên đội`);
  console.log(
    `- Cơ cấu tài khoản    : Tổng ${users.length} (Chủ sở hữu: ${ownerAccounts.length}, Quản trị/Cán bộ TP: ${cityAccounts.length}, Xã/Phường: ${wardAccounts.length}, Liên đội: ${schoolAccounts.length})`
  );
  console.log(`- Phạm vi chạy (--scope): ${opts.scope} (${selectedTargets.length} tài khoản)`);
  console.log(`- Chế độ              : ${opts.dryRun ? 'DRY-RUN (chỉ kiểm tra, không ghi Cloud)' : 'PRODUCTION EXECUTION'}`);
  console.log(`- Ghi đè mật khẩu cũ  : ${opts.resetPasswords ? 'CÓ (--reset-passwords)' : 'KHÔNG (bảo toàn mật khẩu user đã đổi)'}`);
  console.log('----------------------------------------------------------------------');

  if (duplicates.length > 0) {
    throw new Error(`Phát hiện trùng lặp Auth Email:\n${duplicates.join('\n')}`);
  }
  console.log(`[OK] Kiểm tra tính duy nhất Auth Email: 0 trùng lặp trên ${selectedTargets.length} tài khoản.`);

  if (opts.exportCsvPath) {
    exportAccountsToCsv(opts.exportCsvPath, selectedTargets, state.DON_VI, opts.authEmailDomain);
  }

  if (opts.dryRun) {
    console.log('\nMẫu tài khoản theo từng nhóm:');
    const samples = [
      ...ownerAccounts.slice(0, 1),
      ...cityAccounts.slice(0, 2),
      ...wardAccounts.slice(0, 3),
      ...schoolAccounts.slice(0, 3),
    ];
    samples.forEach((s) => {
      const cls = classifyAccount(s);
      const loginKey = cls === 'OWNER' ? OWNER_SUPER_ADMIN_EMAIL : normalizeUsername(s.username) || s.email;
      console.log(
        `  [${cls.padEnd(10)}] ${(s.username || s.email).padEnd(28)} -> ${toAuthEmail(loginKey, opts.authEmailDomain).padEnd(44)} | ${s.fullName}`
      );
    });
    console.log('\n[DRY-RUN HOÀN TẤT] Sẵn sàng chạy thật với GOOGLE_APPLICATION_CREDENTIALS.');
    return;
  }

  const { adminAuth, adminDb } = initAdminServices(opts);

  if (opts.syncCatalog) {
    await syncStaticCatalogViaAdmin(
      adminDb,
      state.DON_VI,
      state.LIEN_DOI,
      state.SAN_CHOI_TW,
      state.CONFIG,
      state.schoolYear
    );
  }

  let createdCount = 0;
  let existingCount = 0;
  let ownerLinkedCount = 0;
  let failedCount = 0;
  const errors: string[] = [];

  type SyncedAccount = {
    user: UserAccount;
    uid: string;
    authEmail: string;
    isNewAuth: boolean;
    cls: ReturnType<typeof classifyAccount>;
  };

  console.log(`\n[Auth] Đang đồng bộ ${selectedTargets.length} tài khoản lên Firebase Auth (luồng song song: ${opts.concurrency})...`);

  const syncedResults = await runPool(selectedTargets, opts.concurrency, async (u, idx) => {
    const cls = classifyAccount(u);
    const loginKey =
      cls === 'OWNER'
        ? OWNER_SUPER_ADMIN_EMAIL
        : u.username
        ? normalizeUsername(u.username)
        : (u.email || '').trim().toLowerCase();
    const authEmail = toAuthEmail(loginKey, opts.authEmailDomain);

    try {
      // Tài khoản Chủ sở hữu dùng Google OAuth: chỉ gắn binding & Custom Claims nếu đã đăng nhập Google trước đó
      if (cls === 'OWNER') {
        try {
          const ownerRec = await adminAuth.getUserByEmail(OWNER_SUPER_ADMIN_EMAIL);
          await adminAuth.setCustomUserClaims(ownerRec.uid, {
            ctActive: true,
            ctUserId: safeId(u.userId),
            ctUsername: OWNER_SUPER_ADMIN_EMAIL,
            ctRoles: ['SUPER_ADMIN', 'CITY_ADMIN'],
            ctDonViIds: ['DV-TPCT'],
            ctLienDoiIds: [],
          });
          ownerLinkedCount += 1;
          return { user: u, uid: ownerRec.uid, authEmail: OWNER_SUPER_ADMIN_EMAIL, isNewAuth: false, cls } as SyncedAccount;
        } catch {
          console.log(
            `  [INFO] Chủ sở hữu (${OWNER_SUPER_ADMIN_EMAIL}) chưa đăng nhập Google lần đầu; hệ thống sẽ tự bootstrap khi đăng nhập.`
          );
          return null;
        }
      }

      let authRecord: UserRecord | null = null;
      let isNewAuth = false;

      try {
        authRecord = await adminAuth.getUserByEmail(authEmail);
        existingCount += 1;
        if (opts.resetPasswords || authRecord.disabled !== !u.active) {
          await adminAuth.updateUser(authRecord.uid, {
            displayName: clip(u.fullName, 120),
            disabled: !u.active,
            ...(opts.resetPasswords ? { password: opts.initialPassword } : {}),
          });
        }
      } catch (err) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/user-not-found') {
          authRecord = await adminAuth.createUser({
            email: authEmail,
            emailVerified: false,
            password: opts.initialPassword,
            displayName: clip(u.fullName, 120),
            disabled: !u.active,
          });
          createdCount += 1;
          isNewAuth = true;
        } else {
          throw err;
        }
      }

      // Gắn JWT Custom Claims (0-read RBAC fast-path cho 400 concurrent users)
      await adminAuth.setCustomUserClaims(authRecord.uid, {
        ctActive: Boolean(u.active),
        ctUserId: safeId(u.userId),
        ctUsername: clip(u.username ? normalizeUsername(u.username) : '', 64),
        ctRoles: (u.roles || []).slice(0, 5),
        ctDonViIds: (u.donViIds || []).slice(0, 25),
        ctLienDoiIds: (u.lienDoiIds || []).slice(0, 10),
      });

      if ((idx + 1) % 50 === 0 || idx + 1 === selectedTargets.length) {
        console.log(`  Tiến độ Auth: ${idx + 1}/${selectedTargets.length} tài khoản...`);
      }

      return {
        user: u,
        uid: authRecord.uid,
        authEmail,
        isNewAuth,
        cls,
      } as SyncedAccount;
    } catch (err) {
      failedCount += 1;
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${u.username || authEmail}: ${msg}`);
      return null;
    }
  });

  const validSynced = syncedResults.filter((x): x is SyncedAccount => Boolean(x));

  // Đọc trước danh sách users hiện có trên Firestore để bảo toàn createdAt / mustChangePassword / lastLoginAt
  console.log(`\n[Firestore] Đang ghi phân quyền RBAC (/userBindings, /users, /admins) cho ${validSynced.length} tài khoản...`);
  const existingProfilesSnap = await adminDb.collection('users').get();
  const existingProfiles = new Map<string, FirebaseFirestore.DocumentData>();
  existingProfilesSnap.docs.forEach((d) => existingProfiles.set(d.id, d.data()));

  const boundByTag = 'ADMIN_SDK_PROVISIONER';
  type FsOp = { ref: FirebaseFirestore.DocumentReference; data: Record<string, unknown>; merge?: boolean };
  const fsOps: FsOp[] = [];

  validSynced.forEach(({ user: u, uid, authEmail, isNewAuth }) => {
    const profileId = safeId(u.userId);
    const prevProfile = existingProfiles.get(profileId);

    // 1. /userBindings/{uid} (khớp schema isValidUserBinding trong firestore.rules)
    fsOps.push({
      ref: adminDb.collection('userBindings').doc(uid),
      data: {
        uid,
        userId: profileId,
        username: clip(u.username ? normalizeUsername(u.username) : '', 80),
        authEmail: clip(authEmail, 200),
        roles: (u.roles || []).slice(0, 5),
        donViIds: (u.donViIds || []).slice(0, 150),
        lienDoiIds: (u.lienDoiIds || []).slice(0, 20),
        active: Boolean(u.active),
        boundBy: boundByTag,
        updatedAt: FieldValue.serverTimestamp(),
      },
    });

    // 2. /admins/{uid} cho SUPER_ADMIN / CITY_ADMIN (khớp schema isValidAdminGrant trong firestore.rules)
    if (isAdminRoles(u.roles)) {
      const adminRole = u.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : 'CITY_ADMIN';
      fsOps.push({
        ref: adminDb.collection('admins').doc(uid),
        data: {
          uid,
          email: clip(authEmail, 200),
          role: adminRole,
          grantedBy: boundByTag,
          createdAt: FieldValue.serverTimestamp(),
        },
        merge: true,
      });
    }

    // 3. /users/{userId} (khớp schema isValidUserProfile trong firestore.rules)
    const mustChange = opts.resetPasswords
      ? true
      : isNewAuth
      ? true
      : prevProfile && typeof prevProfile.mustChangePassword === 'boolean'
      ? prevProfile.mustChangePassword
      : Boolean(u.mustChangePassword);

    const profilePayload: Record<string, unknown> = {
      userId: profileId,
      ownerUid: uid,
      username: clip(u.username ? normalizeUsername(u.username) : '', 80),
      authEmail: clip(authEmail, 200),
      email: clip((u.email || '').trim().toLowerCase(), 200),
      fullName: clip(u.fullName || u.username || u.userId, 200),
      position: clip(u.position || '', 200),
      roles: (u.roles || []).slice(0, 5),
      donViIds: (u.donViIds || []).slice(0, 150),
      lienDoiIds: (u.lienDoiIds || []).slice(0, 20),
      active: Boolean(u.active),
      mustChangePassword: mustChange,
      authProvisioned: true,
      createdAt: prevProfile?.createdAt || FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (prevProfile?.lastLoginAt) {
      profilePayload.lastLoginAt = clip(String(prevProfile.lastLoginAt), 64);
    }

    fsOps.push({
      ref: adminDb.collection('users').doc(profileId),
      data: profilePayload,
    });
  });

  const batchLimit = 200;
  for (let i = 0; i < fsOps.length; i += batchLimit) {
    const batch = adminDb.batch();
    const slice = fsOps.slice(i, i + batchLimit);
    slice.forEach((op) => {
      if (op.merge) batch.set(op.ref, op.data, { merge: true });
      else batch.set(op.ref, op.data);
    });
    await batch.commit();
    console.log(`  Đã ghi Firestore batch: ${Math.min(i + slice.length, fsOps.length)}/${fsOps.length} tài liệu.`);
  }

  console.log('\n======================================================================');
  console.log(' KẾT QUẢ ĐỒNG BỘ TÀI KHOẢN FIREBASE ADMIN SDK');
  console.log('======================================================================');
  console.log(`- Tạo mới trên Firebase Auth : ${createdCount}`);
  console.log(`- Đã tồn tại (gắn lại RBAC)  : ${existingCount}`);
  console.log(`- Chủ sở hữu Google đã gắn   : ${ownerLinkedCount}`);
  console.log(`- Lỗi                        : ${failedCount}`);
  if (errors.length > 0) {
    console.error('\nChi tiết lỗi:');
    errors.slice(0, 20).forEach((e) => console.error(`  - ${e}`));
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('\n[LỖI NGHIÊM TRỌNG]', err instanceof Error ? err.message : err);
  process.exit(1);
});
