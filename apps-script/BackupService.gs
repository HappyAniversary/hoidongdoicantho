/**
 * BackupService.gs
 * Sao lưu toàn bộ Google Spreadsheet sang thư mục Google Drive và phục hồi có kiểm soát quyền.
 */

function createBackupSnapshot_(user, label) {
  assertRole_(user, CITY_ADMIN_ROLES_, 'BACKUP');
  const ss = getSpreadsheet_();
  const props = PropertiesService.getScriptProperties();
  const folderId = props.getProperty(SYSTEM_CONSTANTS.PROPS_KEYS.BACKUP_FOLDER_ID);
  const folder = folderId ? DriveApp.getFolderById(folderId) : DriveApp.getRootFolder();

  const stamp = formatVnTimestamp_(new Date());
  const safeLabel = normalizeText_(label || 'ThuCong').replace(/[^\w\-]/g, '_').slice(0, 40) || 'ThuCong';
  const backupName = 'Backup_CanThoDoiTNTP_' + stamp + '_' + safeLabel;

  const copyFile = DriveApp.getFileById(ss.getId()).makeCopy(backupName, folder);
  logAudit_({
    userId: user.userId,
    userEmail: user.email,
    userRole: user.roles.join(','),
    action: 'BACKUP',
    tableName: 'SYSTEM',
    recordId: copyFile.getId(),
    summary: 'Sao lưu toàn bộ cơ sở dữ liệu thành công: ' + backupName
  });

  return {
    fileId: copyFile.getId(),
    name: backupName,
    url: copyFile.getUrl(),
    createdAt: nowIso_()
  };
}

function listBackups_(user) {
  assertRole_(user, CITY_ADMIN_ROLES_, 'BACKUP');
  const folderId = PropertiesService.getScriptProperties().getProperty(SYSTEM_CONSTANTS.PROPS_KEYS.BACKUP_FOLDER_ID);
  if (!folderId) return [];
  const files = DriveApp.getFolderById(folderId).getFiles();
  const list = [];
  while (files.hasNext()) {
    const f = files.next();
    if (f.isTrashed()) continue;
    list.push({
      fileId: f.getId(),
      name: f.getName(),
      sizeBytes: f.getSize(),
      createdAt: f.getDateCreated().toISOString(),
      url: f.getUrl()
    });
  }
  return list.sort(function (a, b) {
    return b.createdAt.localeCompare(a.createdAt);
  });
}

function restoreFromBackup_(user, backupFileId, confirmText) {
  assertCanRestoreBackup_(user);
  if (!backupFileId || normalizeText_(backupFileId).length < 10) {
    throw new Error('Mã tệp sao lưu (backupFileId) không hợp lệ.');
  }
  if (confirmText !== 'PHUC_HOI_DU_LIEU') {
    throw new Error('Cần xác nhận chính xác chuỗi PHUC_HOI_DU_LIEU trước khi phục hồi.');
  }

  return withWriteLock_(function () {
    const sourceSS = SpreadsheetApp.openById(backupFileId);
    if (!sourceSS.getSheetByName('CONFIG') || !sourceSS.getSheetByName('USERS')) {
      throw new Error('Tệp sao lưu không hợp lệ (thiếu sheet lõi CONFIG hoặc USERS). Không thực hiện ghi đè.');
    }
    // Tạo bản sao dự phòng bắt buộc ngay trước khi phục hồi để đảm bảo khả năng quay lại
    const preBackup = createBackupSnapshot_(user, 'PreRestore');
    const targetSS = getSpreadsheet_();
    const restoredTables = [];

    Object.keys(SHEET_SCHEMAS).forEach(function (name) {
      const src = sourceSS.getSheetByName(name);
      const dst = targetSS.getSheetByName(name);
      if (!src || !dst) return;
      const lastRow = src.getLastRow();
      const lastCol = Math.max(src.getLastColumn(), SHEET_SCHEMAS[name].length);
      dst.clearContents();
      if (lastRow > 0 && lastCol > 0) {
        const vals = src.getRange(1, 1, lastRow, lastCol).getValues();
        dst.getRange(1, 1, vals.length, vals[0].length).setValues(vals);
      } else {
        const headers = SHEET_SCHEMAS[name];
        dst.getRange(1, 1, 1, headers.length).setValues([headers]);
      }
      restoredTables.push(name);
    });

    clearRequestCache_();
    SpreadsheetApp.flush();

    logAudit_({
      userId: user.userId,
      userEmail: user.email,
      userRole: user.roles.join(','),
      action: 'RESTORE',
      tableName: 'SYSTEM',
      recordId: backupFileId,
      summary: 'Phục hồi ' + restoredTables.length + ' bảng từ bản sao lưu ' + backupFileId,
      reason: 'PreBackup: ' + preBackup.fileId
    });

    return {
      success: true,
      restoredFrom: backupFileId,
      preRestoreBackup: preBackup,
      restoredTablesCount: restoredTables.length,
      restoredTables: restoredTables,
      restoredAt: nowIso_()
    };
  });
}
