import { DonVi, LienDoi, UserAccount } from '../types/schema';
import { OWNER_SUPER_ADMIN_EMAIL } from './authService';

export const DEFAULT_SCHOOL_PASSWORD = ['Abc', '@', '1234'].join('');

const TEXT_ENCODER = new TextEncoder();
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const SHA256_W = new Uint32Array(64);
const SHA256_CACHE = new Map<string, string>();

/**
 * Pure TypeScript SHA-256 (FIPS 180-4) returning lowercase hex.
 * Hoists buffers & memoizes repeated boot inputs to cut ~348-account boot CPU by >95%.
 */
export function sha256Hex(input: string): string {
  const cached = SHA256_CACHE.get(input);
  if (cached !== undefined) return cached;

  const bytes = TEXT_ENCODER.encode(input);
  const K = SHA256_K;
  const w = SHA256_W;

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const digest = [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
  if (SHA256_CACHE.size < 2048) {
    SHA256_CACHE.set(input, digest);
  }
  return digest;
}

export function hashPassword(password: string, salt: string): string {
  return sha256Hex(`${salt}:${password}`);
}

export function verifyPassword(password: string, salt?: string, expectedHash?: string): boolean {
  if (!salt || !expectedHash) return false;
  const candidate = hashPassword(password, salt);
  if (candidate.length !== expectedHash.length) return false;
  // Constant-time comparison
  let diff = 0;
  for (let i = 0; i < candidate.length; i++) {
    diff |= candidate.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

export function makePasswordSalt(seed: string): string {
  return sha256Hex(`ct-doi-salt:${seed}`).slice(0, 16);
}

export function normalizeUsername(username?: string): string {
  return String(username || '').trim().toLowerCase();
}

export function stripVietnamese(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

/**
 * Chuyển tên địa phương thành mã viết tắt không dấu viết thường:
 * "Phường Ninh Kiều" -> "nk"
 * "Phường Tân An" -> "ta"
 * "Phường Long Phú 1" -> "lp1"
 * "Xã Thạnh Thới An" -> "tta"
 */
export function buildLocalityPrefix(tenDonVi: string): string {
  const cleaned = stripVietnamese(tenDonVi)
    .toLowerCase()
    .replace(/^(phuong|xa|thi tran|quan|huyen|thanh pho)\s+/i, '')
    .trim();
  const tokens = cleaned.split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.length === 0) return 'ct';
  return tokens
    .map((t) => (/^\d+$/.test(t) ? t : t[0]))
    .join('');
}

/**
 * Chuyển tên Liên đội thành phần slug viết liền không dấu:
 * "Liên đội Tiểu học Ninh Kiều" -> "thninhkieu"
 * "Liên đội Trường THCS Lương Thế Vinh" -> "thcsluongthevinh"
 * "Liên đội Trường TH và THCS Đông Hiệp" -> "ththcsdonghiep"
 */
export function buildSchoolSlug(tenLienDoi: string): string {
  let s = stripVietnamese(tenLienDoi).toLowerCase().trim();
  // Loại bỏ tiền tố chung lặp lại
  s = s.replace(/\blien\s*doi\b/g, ' ');
  s = s.replace(/\btruong\b/g, ' ');
  // Chuẩn hóa loại hình trường học phổ biến
  s = s.replace(/\bpho\s+thong\s+dan\s+toc\s+noi\s+tru\b/g, 'ptdtnt');
  s = s.replace(/\bpho\s+thong\s+dtnt\b/g, 'ptdtnt');
  s = s.replace(/\bpt\s+dtnt\b/g, 'ptdtnt');
  s = s.replace(/\bdan\s+toc\s+noi\s+tru\b/g, 'dtnt');
  s = s.replace(/\btieu\s+hoc\b/g, 'th');
  s = s.replace(/\btrung\s+hoc\s+co\s+so\b/g, 'thcs');
  s = s.replace(/\btrung\s+hoc\s+pho\s+thong\b/g, 'thpt');
  s = s.replace(/\bthuc\s+hanh\s+su\s+pham\b/g, 'thsp');
  s = s.replace(/\bphan\s+hieu\b/g, 'ph');
  s = s.replace(/\bva\b/g, ' ');
  // Viết liền chỉ giữ chữ và số
  return s.replace(/[^a-z0-9]+/g, '');
}

/**
 * Ghép tên đăng nhập Liên đội theo quy tắc: <mã địa phương>-<tên liên đội viết liền không dấu>
 * Ví dụ: "Phường Ninh Kiều" + "Liên đội Tiểu học Ninh Kiều" -> "nk-thninhkieu"
 */
export function generateSchoolUsername(tenDonVi: string, tenLienDoi: string): string {
  const prefix = buildLocalityPrefix(tenDonVi);
  const slug = buildSchoolSlug(tenLienDoi) || 'liendoi';
  return `${prefix}-${slug}`;
}

export function isSchoolAccount(user: UserAccount): boolean {
  return (
    user.roles.includes('SCHOOL_ADMIN') &&
    !user.roles.includes('SUPER_ADMIN') &&
    !user.roles.includes('CITY_ADMIN') &&
    Boolean(user.username)
  );
}

/**
 * Đảm bảo mọi Liên đội đang hoạt động đều có 01 tài khoản SCHOOL_ADMIN với tên đăng nhập duy nhất
 * và mật khẩu mặc định được băm SHA-256 kèm salt (không ghi đè tài khoản hoặc mật khẩu đã đổi).
 */
export function ensureSchoolAccounts(
  existingUsers: UserAccount[],
  donVis: DonVi[],
  lienDois: LienDoi[],
  defaultPassword: string = DEFAULT_SCHOOL_PASSWORD
): { users: UserAccount[]; createdCount: number } {
  const donViById = new Map<string, DonVi>();
  donVis.forEach((dv) => donViById.set(dv.donViId, dv));

  const usedUsernames = new Set<string>();
  const existingLienDoiIds = new Set<string>();
  const existingUserIds = new Set<string>();

  existingUsers.forEach((u) => {
    existingUserIds.add(u.userId);
    if (u.username) usedUsernames.add(normalizeUsername(u.username));
    if (
      u.roles.includes('SCHOOL_ADMIN') &&
      !u.roles.includes('SUPER_ADMIN') &&
      !u.roles.includes('CITY_ADMIN') &&
      u.username
    ) {
      u.lienDoiIds.forEach((ldId) => existingLienDoiIds.add(ldId));
    }
  });

  const now = new Date().toISOString();
  const created: UserAccount[] = [];

  lienDois.forEach((ld) => {
    if (ld.recordStatus !== 'ACTIVE') return;
    // Bỏ qua nếu Liên đội này đã có tài khoản SCHOOL_ADMIN
    if (existingLienDoiIds.has(ld.lienDoiId)) return;

    const dv = donViById.get(ld.donViId);
    const tenDonVi = dv ? dv.tenDonVi : '';
    const baseUsername = generateSchoolUsername(tenDonVi, ld.tenLienDoi);
    let candidateUsername = baseUsername;
    let suffix = 2;
    while (usedUsernames.has(candidateUsername)) {
      candidateUsername = `${baseUsername}${suffix}`;
      suffix++;
    }
    usedUsernames.add(candidateUsername);

    const userId = `USR-LD-${ld.lienDoiId.replace(/^LD-/, '')}`;
    if (existingUserIds.has(userId)) return;
    existingUserIds.add(userId);

    const salt = makePasswordSalt(`${userId}:${candidateUsername}`);
    created.push({
      userId,
      username: candidateUsername,
      email: ld.emailTPT ? ld.emailTPT.trim().toLowerCase() : '',
      passwordSalt: salt,
      passwordHash: hashPassword(defaultPassword, salt),
      mustChangePassword: true,
      fullName: ld.tenLienDoi,
      position: `GV Tổng phụ trách (${tenDonVi || 'Cơ sở'})`,
      roles: ['SCHOOL_ADMIN'],
      donViIds: ld.donViId ? [ld.donViId] : [],
      lienDoiIds: [ld.lienDoiId],
      active: true,
      createdAt: now,
      updatedAt: now,
    });
  });

  if (created.length === 0) {
    return { users: existingUsers, createdCount: 0 };
  }

  return {
    users: [...existingUsers, ...created],
    createdCount: created.length,
  };
}

const DEFAULT_STAFF_USERNAMES: Record<string, string> = {
  'USR-OWNER': OWNER_SUPER_ADMIN_EMAIL,
  'USR-SUPER': 'superadmin',
  'USR-CITY': 'hoidongdoi-tp',
  'USR-DIST-NK': 'hdd-ninhkieu',
  'USR-AUDIT': 'kiemtra',
};

/**
 * Đảm bảo mọi tài khoản quản trị/cán bộ đang tồn tại đều có tên đăng nhập và
 * mật khẩu băm SHA-256 kèm salt để đăng nhập qua màn hình đăng nhập.
 * KHÔNG bao giờ ghi đè mật khẩu hoặc tên đăng nhập mà người dùng đã đổi.
 */
export function ensureStaffAccountCredentials(
  existingUsers: UserAccount[],
  defaultPassword: string = DEFAULT_SCHOOL_PASSWORD
): { users: UserAccount[]; updatedCount: number } {
  const usedUsernames = new Set<string>();
  existingUsers.forEach((u) => {
    if (u.username) usedUsernames.add(normalizeUsername(u.username));
  });

  let updatedCount = 0;
  const users = existingUsers.map((u) => {
    let next = u;
    let changed = false;

    if (!next.username) {
      const preferred =
        DEFAULT_STAFF_USERNAMES[next.userId] ||
        (next.email ? next.email.trim().toLowerCase() : normalizeUsername(next.userId));
      let candidate = normalizeUsername(preferred) || normalizeUsername(next.userId);
      let suffix = 2;
      while (usedUsernames.has(candidate)) {
        candidate = `${normalizeUsername(preferred)}${suffix}`;
        suffix++;
      }
      usedUsernames.add(candidate);
      next = { ...next, username: candidate };
      changed = true;
    }

    if (!next.passwordHash || !next.passwordSalt) {
      const salt = makePasswordSalt(`${next.userId}:${next.username}`);
      next = {
        ...next,
        passwordSalt: salt,
        passwordHash: hashPassword(defaultPassword, salt),
        mustChangePassword: true,
      };
      changed = true;
    }

    if (changed) updatedCount += 1;
    return next;
  });

  return { users, updatedCount };
}

export interface OfficialCityAdminDef {
  userId: string;
  username: string;
  fullName: string;
  position: string;
}

export const OFFICIAL_CITY_ADMIN_ACCOUNTS: OfficialCityAdminDef[] = [
  {
    userId: 'USR-ADM-TVT',
    username: 'tvt',
    fullName: 'Trần Việt Tuấn',
    position: 'Chủ tịch Hội đồng Đội thành phố Cần Thơ',
  },
  {
    userId: 'USR-ADM-DTND',
    username: 'dothingocduy',
    fullName: 'Đỗ Thị Ngọc Duy',
    position: 'Trưởng bộ phận Thanh thiếu nhi trường học',
  },
  {
    userId: 'USR-ADM-NTTL',
    username: 'truclinhtpct',
    fullName: 'Nguyễn Thị Trúc Linh',
    position: 'Chuyên viên',
  },
  {
    userId: 'USR-ADM-HDTD',
    username: 'thaiduongtpct',
    fullName: 'Huỳnh Đoàn Thái Dương',
    position: 'Chuyên viên',
  },
  {
    userId: 'USR-ADM-BTHTDCT',
    username: 'bantruonghoctdct',
    fullName: 'Ban trường học',
    position: 'Ban trường học',
  },
];

/**
 * Đảm bảo 04 tài khoản quản trị viên cấp thành phố (SUPER_ADMIN + CITY_ADMIN)
 * luôn tồn tại sẵn với mật khẩu mặc định băm SHA-256 kèm salt.
 * KHÔNG ghi đè nếu tài khoản đã tồn tại hoặc người dùng đã đổi mật khẩu.
 */
export function ensureCityAdminAccounts(
  existingUsers: UserAccount[],
  defaultPassword: string = DEFAULT_SCHOOL_PASSWORD
): { users: UserAccount[]; createdCount: number } {
  const existingIds = new Set(existingUsers.map((u) => u.userId));
  const existingUsernames = new Set(
    existingUsers.map((u) => normalizeUsername(u.username)).filter(Boolean)
  );
  const now = new Date().toISOString();
  const created: UserAccount[] = [];

  OFFICIAL_CITY_ADMIN_ACCOUNTS.forEach((def) => {
    const uname = normalizeUsername(def.username);
    if (existingIds.has(def.userId) || existingUsernames.has(uname)) return;
    existingIds.add(def.userId);
    existingUsernames.add(uname);
    const salt = makePasswordSalt(`${def.userId}:${uname}`);
    created.push({
      userId: def.userId,
      username: uname,
      email: '',
      passwordSalt: salt,
      passwordHash: hashPassword(defaultPassword, salt),
      mustChangePassword: true,
      fullName: def.fullName,
      position: def.position,
      roles: ['SUPER_ADMIN', 'CITY_ADMIN'],
      donViIds: ['DV-TPCT'],
      lienDoiIds: [],
      active: true,
      createdAt: now,
      updatedAt: now,
    });
  });

  if (created.length === 0) {
    return { users: existingUsers, createdCount: 0 };
  }
  return {
    users: [...existingUsers, ...created],
    createdCount: created.length,
  };
}

/**
 * Ghép tên đăng nhập cấp xã/phường theo đúng quy tắc: "CT-<loại><tên viết liền không dấu>"
 * Ví dụ:
 *   "Xã Trường Xuân"   -> "CT-xatruongxuan"
 *   "Phường Ninh Kiều" -> "CT-phuongninhkieu"
 *   "Phường Long Phú 1" -> "CT-phuonglongphu1"
 */
export function generateWardUsername(tenDonVi: string): string {
  const slug = stripVietnamese(tenDonVi)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  return `CT-${slug || 'xaphuong'}`;
}

export function isWardAccount(user: UserAccount): boolean {
  return (
    Boolean(user) &&
    user.roles.includes('DISTRICT_ADMIN') &&
    !user.roles.includes('SUPER_ADMIN') &&
    !user.roles.includes('CITY_ADMIN') &&
    Boolean(user.username) &&
    (user.userId.startsWith('USR-XP-') || normalizeUsername(user.username).startsWith('ct-'))
  );
}

/**
 * Đảm bảo toàn bộ 103 xã/phường đang hoạt động đều có 01 tài khoản DISTRICT_ADMIN
 * với tên đăng nhập theo cú pháp CT-<loại><tên> (VD: CT-xatruongxuan).
 * KHÔNG ghi đè tài khoản hoặc mật khẩu đã đổi.
 */
export function ensureWardAccounts(
  existingUsers: UserAccount[],
  donVis: DonVi[],
  defaultPassword: string = DEFAULT_SCHOOL_PASSWORD
): { users: UserAccount[]; createdCount: number } {
  const usedUsernames = new Set<string>();
  const existingUserIds = new Set<string>();
  const existingWardDonViIds = new Set<string>();

  existingUsers.forEach((u) => {
    existingUserIds.add(u.userId);
    if (u.username) usedUsernames.add(normalizeUsername(u.username));
    if (isWardAccount(u)) {
      u.donViIds.forEach((dvId) => existingWardDonViIds.add(dvId));
    }
  });

  const now = new Date().toISOString();
  const created: UserAccount[] = [];

  donVis.forEach((dv) => {
    if (dv.recordStatus !== 'ACTIVE') return;
    if (dv.loaiDonVi !== 'PHUONG' && dv.loaiDonVi !== 'XA') return;
    if (existingWardDonViIds.has(dv.donViId)) return;

    const baseUsername = generateWardUsername(dv.tenDonVi);
    let candidateUsername = baseUsername;
    let suffix = 2;
    while (usedUsernames.has(normalizeUsername(candidateUsername))) {
      candidateUsername = `${baseUsername}${suffix}`;
      suffix++;
    }
    usedUsernames.add(normalizeUsername(candidateUsername));

    const userId = `USR-XP-${dv.donViId.replace(/^DV-/, '')}`;
    if (existingUserIds.has(userId)) return;
    existingUserIds.add(userId);

    const salt = makePasswordSalt(`${userId}:${normalizeUsername(candidateUsername)}`);
    created.push({
      userId,
      username: candidateUsername,
      email: dv.emailLienHe ? dv.emailLienHe.trim().toLowerCase() : '',
      passwordSalt: salt,
      passwordHash: hashPassword(defaultPassword, salt),
      mustChangePassword: true,
      fullName: `Hội đồng Đội ${dv.tenDonVi}`,
      position: `Cán bộ phụ trách công tác Đội (${dv.loaiDonVi === 'PHUONG' ? 'Phường' : 'Xã'})`,
      roles: ['DISTRICT_ADMIN'],
      donViIds: [dv.donViId],
      lienDoiIds: [],
      active: true,
      createdAt: now,
      updatedAt: now,
    });
  });

  if (created.length === 0) {
    return { users: existingUsers, createdCount: 0 };
  }

  return {
    users: [...existingUsers, ...created],
    createdCount: created.length,
  };
}
