/**
 * AuditService.gs
 * Quản lý nhật ký hệ thống AUDIT_LOG theo nguyên tắc CHỈ GHI NỐI THÊM (append-only).
 * Tuyệt đối không cung cấp API sửa hoặc xóa dòng nhật ký đã ghi.
 */

const AUDIT_ACTIONS = [
  'CREATE', 'UPDATE', 'ARCHIVE', 'SUBMIT', 'REVIEW', 'REQUEST_REVISION',
  'APPROVE', 'LOCK', 'UNLOCK', 'SCORE_DRY_RUN', 'SCORE_LOCK', 'EXPORT',
  'BACKUP', 'RESTORE', 'ACCESS_DENIED', 'CONFIG_UPDATE', 'RUN_TESTS',
  'LOGIN', 'MERGE_UNIT', 'VALIDATION_FAILED', 'AI_DRAFT'
];

function logAudit_(entry) {
  try {
    const safeAction = AUDIT_ACTIONS.indexOf(entry.action) >= 0 ? entry.action : 'UPDATE';
    const record = {
      logId: generateId_('LOG'),
      timestamp: nowIso_(),
      userId: String(entry.userId || 'UNKNOWN'),
      userEmail: normalizeEmail_(entry.userEmail || 'unknown@local'),
      userRole: String(entry.userRole || 'NONE'),
      action: safeAction,
      tableName: String(entry.tableName || 'SYSTEM'),
      recordId: String(entry.recordId || '-'),
      summary: normalizeText_(entry.summary || '').slice(0, 500),
      oldValueJson: entry.oldValue ? JSON.stringify(entry.oldValue).slice(0, 4000) : '',
      newValueJson: entry.newValue ? JSON.stringify(entry.newValue).slice(0, 4000) : '',
      reason: normalizeText_(entry.reason || '').slice(0, 500)
    };
    dbBatchInsert_('AUDIT_LOG', [record]);
    return record;
  } catch (err) {
    console.error('Lỗi ghi AUDIT_LOG: ' + formatErrorMessage_(err));
    return null;
  }
}

function logAuditChange_(user, action, tableName, recordId, oldObj, newObj, reason, customSummary) {
  const diff = customSummary || computeDiffSummary_(oldObj, newObj);
  return logAudit_({
    userId: user ? user.userId : 'SYSTEM',
    userEmail: user ? user.email : 'system@local',
    userRole: user ? user.roles.join(',') : 'SYSTEM',
    action: action,
    tableName: tableName,
    recordId: recordId,
    summary: diff,
    oldValue: oldObj,
    newValue: newObj,
    reason: reason || ''
  });
}

function queryAuditLogs_(user, filters) {
  assertRole_(user, ['SUPER_ADMIN', 'CITY_ADMIN', 'AUDITOR'], 'AUDIT_LOG');
  const f = filters || {};
  const limit = clamp_(toNumber_(f.limit, 200), 1, 1000);
  const all = dbReadAll_('AUDIT_LOG');

  const filtered = all.filter(function (row) {
    if (f.action && f.action !== 'ALL' && row.action !== f.action) return false;
    if (f.tableName && f.tableName !== 'ALL' && row.tableName !== f.tableName) return false;
    if (f.userEmail && normalizeEmail_(row.userEmail).indexOf(normalizeEmail_(f.userEmail)) < 0) return false;
    if (f.recordId && String(row.recordId).indexOf(String(f.recordId)) < 0) return false;
    if (f.fromDate && String(row.timestamp).slice(0, 10) < String(f.fromDate)) return false;
    if (f.toDate && String(row.timestamp).slice(0, 10) > String(f.toDate)) return false;
    return true;
  });

  return filtered.reverse().slice(0, limit);
}

function getAuditSummaryStats_(user) {
  assertRole_(user, ['SUPER_ADMIN', 'CITY_ADMIN', 'AUDITOR'], 'AUDIT_LOG');
  const all = dbReadAll_('AUDIT_LOG');
  const byAction = {};
  let deniedCount = 0;
  let unlockCount = 0;
  all.forEach(function (r) {
    byAction[r.action] = (byAction[r.action] || 0) + 1;
    if (r.action === 'ACCESS_DENIED') deniedCount++;
    if (r.action === 'UNLOCK') unlockCount++;
  });
  return {
    totalLogs: all.length,
    deniedCount: deniedCount,
    unlockCount: unlockCount,
    byAction: byAction
  };
}
