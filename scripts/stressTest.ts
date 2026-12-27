/**
 * Công cụ Stress Test chịu tải 400+ người dùng đồng thời (CCU) cho Production:
 * - Lớp 1 (--target frontend): 400 CCU tải đồng thời SPA & tài nguyên tĩnh từ Cloudflare Pages.
 * - Lớp 2 (--target full): 400 phiên đăng nhập đồng thời (Xã/Phường + Liên đội, hỗ trợ đa phiên
 *   trên cùng đơn vị khi >342 CCU) xác thực Firebase Auth + đọc Cloud Firestore theo kiến trúc tối ưu:
 *   JWT Custom Claims (0-read binding) + Gói gộp `config/catalogSnapshot` (1 read thay vì 365 reads)
 *   + Truy vấn `records` cô lập RBAC & Năm học.
 *
 * Cách chạy:
 *   1) Stress test Frontend (Cloudflare Pages) với 400 người dùng đồng thời:
 *      npm run stress:test -- --target frontend --users 400 --url https://hoidongdoicantho.pages.dev
 *
 *   2) Stress test Full-stack (Cloudflare + Firebase Auth + Cloud Firestore) với 400 CCU:
 *      VITE_FIREBASE_API_KEY="AIzaSy..." \
 *      VITE_FIREBASE_PROJECT_ID="hoidongdoi-7a253" \
 *      npm run stress:test -- --target full --users 400 --ramp-ms 18000 --password "Abc@1234"
 */

import { createOfficialDirectoryDatabaseState } from '../src/data/officialDirectory';
import {
  DEFAULT_SCHOOL_PASSWORD,
  ensureSchoolAccounts,
  ensureWardAccounts,
  isWardAccount,
  normalizeUsername,
} from '../src/services/schoolAccounts';
import { UserAccount } from '../src/types/schema';

type TargetMode = 'frontend' | 'full';

interface StressOptions {
  target: TargetMode;
  users: number;
  url: string;
  rampMs: number;
  apiKey: string;
  projectId: string;
  databaseId: string;
  authEmailDomain: string;
  password: string;
  schoolYear: string;
  includeColdCatalog: boolean;
}

function parseArgs(argv: string[]): StressOptions {
  const opts: StressOptions = {
    target: 'frontend',
    users: 400,
    url: 'https://hoidongdoicantho.pages.dev',
    rampMs: 0,
    apiKey: process.env.VITE_FIREBASE_API_KEY || '',
    projectId: process.env.VITE_FIREBASE_PROJECT_ID || 'hoidongdoi-7a253',
    databaseId: process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || '(default)',
    authEmailDomain: process.env.VITE_AUTH_EMAIL_DOMAIN || 'doi-cantho.local',
    password: process.env.FIREBASE_INITIAL_PASSWORD || DEFAULT_SCHOOL_PASSWORD,
    schoolYear: process.env.VITE_CURRENT_SCHOOL_YEAR || '2026-2027',
    includeColdCatalog: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--target' && argv[i + 1]) {
      const t = argv[++i].toLowerCase();
      if (t === 'frontend' || t === 'full') opts.target = t;
      else throw new Error(`--target không hợp lệ: ${t} (chọn frontend | full)`);
    } else if (a === '--users' && argv[i + 1]) {
      opts.users = Math.max(1, Math.min(1000, Number(argv[++i]) || 400));
    } else if (a === '--url' && argv[i + 1]) {
      opts.url = argv[++i].replace(/\/+$/, '');
    } else if (a === '--ramp-ms' && argv[i + 1]) {
      opts.rampMs = Math.max(0, Number(argv[++i]) || 0);
    } else if (a === '--password' && argv[i + 1]) {
      opts.password = argv[++i];
    } else if (a === '--school-year' && argv[i + 1]) {
      opts.schoolYear = argv[++i];
    } else if (a === '--cold-catalog') {
      opts.includeColdCatalog = true;
    }
  }

  return opts;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runFrontendStressTest(opts: StressOptions) {
  console.log('======================================================================');
  console.log(` STRESS TEST LỚP 1 — CLOUDFLARE PAGES (${opts.users} NGƯỜI DÙNG ĐỒNG THỜI)`);
  console.log('======================================================================');
  console.log(`- URL mục tiêu  : ${opts.url}`);
  console.log(`- Số CCU        : ${opts.users} người dùng đồng thời`);
  console.log('----------------------------------------------------------------------');

  // Lấy danh sách file JS/CSS thực tế từ index.html
  const probeRes = await fetch(opts.url);
  if (!probeRes.ok) {
    throw new Error(`Không thể truy cập ${opts.url}: HTTP ${probeRes.status}`);
  }
  const html = await probeRes.text();
  const assetMatches = Array.from(html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)).map((m) => m[1]);
  const mainAssets = Array.from(new Set(assetMatches)).slice(0, 3);
  console.log(`- Phát hiện tài nguyên SPA: index.html + ${mainAssets.join(', ') || '(không có)'}`);

  const startedAt = performance.now();
  const latencies: number[] = [];
  let okUsers = 0;
  let failedUsers = 0;
  let totalHttpRequests = 0;
  const statusMap = new Map<number, number>();
  const errors: string[] = [];

  const tasks = Array.from({ length: opts.users }, async (_, i) => {
    if (opts.rampMs > 0) {
      await sleep(Math.floor((i / opts.users) * opts.rampMs));
    }
    const t0 = performance.now();
    try {
      // Mỗi user tải trang chủ + SPA fallback route + tài nguyên chính
      const urls = [opts.url, ...mainAssets.map((a) => `${opts.url}${a}`)];
      const responses = await Promise.all(urls.map((u) => fetch(u, { cache: 'no-store' })));
      let allOk = true;
      for (const r of responses) {
        totalHttpRequests += 1;
        statusMap.set(r.status, (statusMap.get(r.status) || 0) + 1);
        await r.arrayBuffer(); // Đọc hết body như trình duyệt thật
        if (!r.ok) allOk = false;
      }
      const elapsed = performance.now() - t0;
      latencies.push(elapsed);
      if (allOk) okUsers += 1;
      else failedUsers += 1;
    } catch (err) {
      failedUsers += 1;
      errors.push(err instanceof Error ? err.message : String(err));
    }
  });

  await Promise.all(tasks);
  const totalSec = (performance.now() - startedAt) / 1000;
  latencies.sort((a, b) => a - b);

  console.log('\nKẾT QUẢ STRESS TEST CLOUDFLARE PAGES:');
  console.log(`- Tổng thời gian chạy : ${totalSec.toFixed(2)}s`);
  console.log(`- Người dùng thành công: ${okUsers}/${opts.users} (${((okUsers / opts.users) * 100).toFixed(1)}%)`);
  console.log(`- Người dùng lỗi      : ${failedUsers}`);
  console.log(`- Tổng HTTP requests  : ${totalHttpRequests} (~${Math.round(totalHttpRequests / Math.max(0.01, totalSec))} req/s)`);
  console.log(
    `- Mã trạng thái HTTP  : ${Array.from(statusMap.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join(', ')}`
  );
  console.log(
    `- Độ trễ trọn trang   : p50=${percentile(latencies, 50)}ms | p95=${percentile(latencies, 95)}ms | p99=${percentile(latencies, 99)}ms | max=${Math.round(latencies[latencies.length - 1] || 0)}ms`
  );
  if (errors.length > 0) {
    console.log(`- Mẫu lỗi (tối đa 5)  : ${errors.slice(0, 5).join(' | ')}`);
  }
  console.log('======================================================================');
}

function buildTestUserPool(count: number): UserAccount[] {
  const base = createOfficialDirectoryDatabaseState();
  const withWards = ensureWardAccounts(base.USERS, base.DON_VI).users;
  const withSchools = ensureSchoolAccounts(withWards, base.DON_VI, base.LIEN_DOI).users;
  const wards = withSchools.filter((u) => isWardAccount(u) && u.active);
  const schools = withSchools.filter(
    (u) => u.roles.includes('SCHOOL_ADMIN') && !isWardAccount(u) && Boolean(u.username) && u.active
  );
  const uniqueRoster = [...wards, ...schools];
  if (uniqueRoster.length === 0) return [];
  if (count <= uniqueRoster.length) {
    const wardQuota = Math.min(wards.length, Math.round(count * 0.3));
    const schoolQuota = Math.min(schools.length, count - wardQuota);
    return [...wards.slice(0, wardQuota), ...schools.slice(0, schoolQuota)];
  }
  // Khi kiểm thử 400+ CCU (>342 đơn vị): mô phỏng thực tế nhiều cán bộ/thiết bị cùng đăng nhập
  const expanded: UserAccount[] = [];
  for (let i = 0; i < count; i += 1) {
    expanded.push(uniqueRoster[i % uniqueRoster.length]);
  }
  return expanded;
}

function hasJwtCustomClaimBinding(idToken: string): boolean {
  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return false;
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(json) as { ctActive?: boolean; ctRoles?: unknown };
    return payload.ctActive === true && Array.isArray(payload.ctRoles);
  } catch {
    return false;
  }
}

async function signInWithPasswordRest(
  apiKey: string,
  email: string,
  password: string
): Promise<{ idToken: string; localId: string }> {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    }
  );
  const data = (await res.json()) as {
    idToken?: string;
    localId?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.idToken || !data.localId) {
    throw new Error(data.error?.message || `HTTP_${res.status}`);
  }
  return { idToken: data.idToken, localId: data.localId };
}

async function firestoreGetDocRest(
  projectId: string,
  databaseId: string,
  idToken: string,
  docPath: string
): Promise<{ exists: boolean }> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/${docPath}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404) return { exists: false };
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`GET ${docPath} -> HTTP ${res.status}: ${txt.slice(0, 140)}`);
  }
  return { exists: true };
}

async function firestoreRunRecordsQueryRest(
  projectId: string,
  databaseId: string,
  idToken: string,
  field: 'donViId' | 'lienDoiId',
  value: string,
  schoolYear: string
): Promise<number> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents:runQuery`;
  const body = {
    structuredQuery: {
      from: [{ collectionId: 'records' }],
      where: {
        compositeFilter: {
          op: 'AND',
          filters: [
            {
              fieldFilter: {
                field: { fieldPath: field },
                op: 'EQUAL',
                value: { stringValue: value },
              },
            },
            {
              fieldFilter: {
                field: { fieldPath: 'schoolYear' },
                op: 'EQUAL',
                value: { stringValue: schoolYear },
              },
            },
          ],
        },
      },
      limit: 500,
    },
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`QUERY records -> HTTP ${res.status}: ${txt.slice(0, 140)}`);
  }
  const rows = (await res.json()) as Array<{ document?: unknown }>;
  return rows.filter((r) => Boolean(r.document)).length;
}

async function runFullStackStressTest(opts: StressOptions) {
  if (!opts.apiKey || !opts.projectId) {
    throw new Error(
      'Thiếu VITE_FIREBASE_API_KEY hoặc VITE_FIREBASE_PROJECT_ID. Hãy truyền biến môi trường khi chạy --target full.'
    );
  }

  const pool = buildTestUserPool(opts.users);
  const effectiveRamp = opts.rampMs > 0 ? opts.rampMs : 12000;

  console.log('======================================================================');
  console.log(` STRESS TEST LỚP 2 — FIREBASE AUTH + CLOUD FIRESTORE (${pool.length} CCU)`);
  console.log('======================================================================');
  console.log(`- Firebase Project    : ${opts.projectId} (DB: ${opts.databaseId})`);
  console.log(`- Năm học kiểm thử    : ${opts.schoolYear}`);
  console.log(`- Tổng tài khoản test : ${pool.length} (Xã/Phường + Liên đội thật)`);
  console.log(`- Thời gian rải login : ${effectiveRamp}ms (giảm false-positive chặn IP đơn)`);
  console.log(`- Chế độ Cache danh mục: ${opts.includeColdCatalog ? 'COLD (không cache)' : 'WARM (có cache phiên/version)'}`);
  console.log('----------------------------------------------------------------------');

  const startedAt = performance.now();
  const authLatencies: number[] = [];
  const fsLatencies: number[] = [];
  let authOk = 0;
  let authFail = 0;
  let fsOk = 0;
  let fsFail = 0;
  let totalDocReads = 0;
  const authErrorCounts = new Map<string, number>();
  const fsErrorCounts = new Map<string, number>();

  await Promise.all(
    pool.map(async (u, idx) => {
      await sleep(Math.floor((idx / pool.length) * effectiveRamp));
      const loginKey = normalizeUsername(u.username);
      const email = `${loginKey}@${opts.authEmailDomain}`;

      // 1. Firebase Auth Sign-In
      let authSession: { idToken: string; localId: string };
      const tAuth0 = performance.now();
      try {
        authSession = await signInWithPasswordRest(opts.apiKey, email, opts.password);
        authLatencies.push(performance.now() - tAuth0);
        authOk += 1;
      } catch (err) {
        authFail += 1;
        const msg = err instanceof Error ? err.message : String(err);
        authErrorCounts.set(msg, (authErrorCounts.get(msg) || 0) + 1);
        return;
      }

      // 2. Cloud Firestore RBAC + SchoolYear Read Flow (kiến trúc tối ưu 400 CCU)
      const tFs0 = performance.now();
      try {
        const hasClaimFastPath = hasJwtCustomClaimBinding(authSession.idToken);
        const docChecks: Array<Promise<{ exists: boolean }>> = [
          firestoreGetDocRest(opts.projectId, opts.databaseId, authSession.idToken, 'config/cloudBootstrap'),
          firestoreGetDocRest(opts.projectId, opts.databaseId, authSession.idToken, `users/${u.userId}`),
        ];
        if (!hasClaimFastPath) {
          docChecks.push(
            firestoreGetDocRest(
              opts.projectId,
              opts.databaseId,
              authSession.idToken,
              `userBindings/${authSession.localId}`
            )
          );
        }
        if (opts.includeColdCatalog) {
          // Cold-cache trên thiết bị mới tinh chỉ đọc 1 document gộp catalogSnapshot thay vì 365 docs
          docChecks.push(
            firestoreGetDocRest(opts.projectId, opts.databaseId, authSession.idToken, 'config/catalogSnapshot')
          );
        }
        await Promise.all(docChecks);
        totalDocReads += docChecks.length;

        // Truy vấn records đúng phạm vi RBAC + schoolYear
        const isWard = isWardAccount(u);
        const scopeField = isWard ? 'donViId' : 'lienDoiId';
        const scopeVal = isWard ? u.donViIds[0] : u.lienDoiIds[0];
        if (scopeVal) {
          const recCount = await firestoreRunRecordsQueryRest(
            opts.projectId,
            opts.databaseId,
            authSession.idToken,
            scopeField,
            scopeVal,
            opts.schoolYear
          );
          totalDocReads += Math.max(1, recCount);
        }

        fsLatencies.push(performance.now() - tFs0);
        fsOk += 1;
      } catch (err) {
        fsFail += 1;
        const msg = err instanceof Error ? err.message : String(err);
        fsErrorCounts.set(msg, (fsErrorCounts.get(msg) || 0) + 1);
      }
    })
  );

  const totalSec = (performance.now() - startedAt) / 1000;
  authLatencies.sort((a, b) => a - b);
  fsLatencies.sort((a, b) => a - b);

  console.log('\nKẾT QUẢ STRESS TEST FIREBASE AUTH + FIRESTORE:');
  console.log(`- Tổng thời gian chạy  : ${totalSec.toFixed(2)}s`);
  console.log(`- Auth thành công      : ${authOk}/${pool.length} (lỗi: ${authFail})`);
  console.log(
    `- Độ trễ Firebase Auth : p50=${percentile(authLatencies, 50)}ms | p95=${percentile(authLatencies, 95)}ms | p99=${percentile(authLatencies, 99)}ms`
  );
  console.log(`- Firestore thành công : ${fsOk}/${authOk} (lỗi: ${fsFail})`);
  console.log(
    `- Độ trễ Cloud Firestore: p50=${percentile(fsLatencies, 50)}ms | p95=${percentile(fsLatencies, 95)}ms | p99=${percentile(fsLatencies, 99)}ms`
  );
  console.log(`- Ước tính lượt đọc FS : ~${totalDocReads} reads (trung bình ~${(totalDocReads / Math.max(1, fsOk)).toFixed(1)} reads/user có cache)`);
  if (authErrorCounts.size > 0) {
    console.log('- Thống kê lỗi Auth:');
    authErrorCounts.forEach((cnt, msg) => console.log(`    ${msg}: ${cnt}`));
  }
  if (fsErrorCounts.size > 0) {
    console.log('- Thống kê lỗi Firestore:');
    fsErrorCounts.forEach((cnt, msg) => console.log(`    ${msg}: ${cnt}`));
  }
  console.log('======================================================================');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.target === 'frontend') {
    await runFrontendStressTest(opts);
  } else {
    await runFrontendStressTest(opts);
    console.log('');
    await runFullStackStressTest(opts);
  }
}

main().catch((err) => {
  console.error('[STRESS TEST ERROR]', err instanceof Error ? err.message : err);
  process.exit(1);
});
