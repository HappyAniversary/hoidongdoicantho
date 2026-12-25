/**
 * Utils.gs
 * Các hàm tiện ích thuần túy dùng chung cho toàn bộ backend Google Apps Script V8.
 * Không chứa trạng thái toàn cục và không gọi trực tiếp SpreadsheetApp.
 */

function nowIso_() {
  return new Date().toISOString();
}

function formatVnTimestamp_(dateObj) {
  const d = dateObj || new Date();
  return Utilities.formatDate(d, 'Asia/Ho_Chi_Minh', 'yyyyMMdd_HHmmss');
}

function generateId_(prefix) {
  const cleanPrefix = String(prefix || 'ID').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'ID';
  const ts = Date.now().toString(36).toUpperCase();
  const rnd = Utilities.getUuid().replace(/-/g, '').slice(0, 6).toUpperCase();
  return cleanPrefix + '-' + ts + '-' + rnd;
}

function safeJsonParse_(value, fallbackValue) {
  if (value === null || value === undefined || value === '') return fallbackValue;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(String(value));
  } catch (e) {
    return fallbackValue;
  }
}

function parseJsonArray_(val) {
  if (Array.isArray(val)) return val;
  if (val === null || val === undefined || val === '') return [];
  const parsed = safeJsonParse_(val, null);
  if (Array.isArray(parsed)) return parsed;
  return String(val)
    .split(',')
    .map(function (s) { return s.trim(); })
    .filter(Boolean);
}

function toBoolean_(val) {
  if (typeof val === 'boolean') return val;
  const s = String(val || '').trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes' || s === 'có';
}

function toNumber_(val, fallback) {
  const n = Number(val);
  return isFinite(n) ? n : (fallback === undefined ? 0 : fallback);
}

function round1_(n) {
  return Math.round(toNumber_(n, 0) * 10) / 10;
}

function round2_(n) {
  return Math.round(toNumber_(n, 0) * 100) / 100;
}

function clamp_(val, minVal, maxVal) {
  return Math.max(minVal, Math.min(maxVal, toNumber_(val, 0)));
}

function normalizeText_(val) {
  return String(val === null || val === undefined ? '' : val)
    .trim()
    .replace(/\s+/g, ' ');
}

function normalizeKey_(val) {
  return normalizeText_(val).toLowerCase();
}

function normalizeEmail_(email) {
  return String(email || '').trim().toLowerCase();
}

function isValidEmail_(email) {
  const e = normalizeEmail_(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

function isValidIsoDate_(dateStr) {
  if (!dateStr) return false;
  const s = String(dateStr).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function isValidSchoolYear_(yearStr) {
  const s = String(yearStr || '').trim();
  if (!/^\d{4}-\d{4}$/.test(s)) return false;
  const parts = s.split('-');
  return Number(parts[1]) === Number(parts[0]) + 1;
}

function isSafeHttpUrl_(urlStr) {
  if (!urlStr) return true;
  const s = String(urlStr).trim();
  return /^https:\/\/[^\s]+$/i.test(s) || /^http:\/\/[^\s]+$/i.test(s);
}

/**
 * Ngăn lỗi tiêm công thức (CSV / Spreadsheet Formula Injection) khi ghi chuỗi từ người dùng vào Google Sheets.
 */
function sanitizeSheetCell_(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (typeof val === 'object') return JSON.stringify(val);
  const str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    return "'" + str;
  }
  return str;
}

/**
 * Loại bỏ các trường nội bộ / nhạy cảm trước khi trả object về client nếu cần.
 */
function clonePlain_(obj) {
  return safeJsonParse_(JSON.stringify(obj), {});
}

function groupBy_(arr, keyFn) {
  const out = {};
  (arr || []).forEach(function (item) {
    const k = String(keyFn(item));
    if (!out[k]) out[k] = [];
    out[k].push(item);
  });
  return out;
}

function sumBy_(arr, valFn) {
  return (arr || []).reduce(function (acc, item) {
    return acc + toNumber_(valFn(item), 0);
  }, 0);
}

function uniqueStrings_(arr) {
  const seen = {};
  const out = [];
  (arr || []).forEach(function (v) {
    const s = String(v || '').trim();
    if (s && !seen[s]) {
      seen[s] = true;
      out.push(s);
    }
  });
  return out;
}

function formatErrorMessage_(err) {
  if (!err) return 'Đã xảy ra lỗi không xác định.';
  if (typeof err === 'string') return err;
  return err.message ? String(err.message) : String(err);
}

function buildSuccess_(data) {
  return { ok: true, data: data, serverTime: nowIso_() };
}

function buildError_(err) {
  return { ok: false, error: formatErrorMessage_(err), serverTime: nowIso_() };
}

/**
 * Tạo chuỗi tóm tắt thay đổi giữa bản ghi cũ và bản ghi mới (dùng cho AUDIT_LOG).
 */
function computeDiffSummary_(oldObj, newObj, ignoreKeys) {
  if (!oldObj) return 'Tạo mới bản ghi.';
  const ignored = {};
  (ignoreKeys || ['updatedAt', 'updatedBy', 'version']).forEach(function (k) { ignored[k] = true; });
  const changed = [];
  Object.keys(newObj || {}).forEach(function (k) {
    if (ignored[k]) return;
    const a = oldObj[k] === undefined || oldObj[k] === null ? '' : String(oldObj[k]);
    const b = newObj[k] === undefined || newObj[k] === null ? '' : String(newObj[k]);
    if (a !== b) {
      changed.push(k + ': "' + a.slice(0, 40) + '" -> "' + b.slice(0, 40) + '"');
    }
  });
  return changed.length > 0 ? changed.slice(0, 10).join('; ') : 'Không có trường dữ liệu thay đổi.';
}
