/**
 * Database.gs
 * Tầng truy xuất Google Sheets tối ưu đọc/ghi theo LÔ (batch arrays),
 * khóa ghi đồng thời bằng LockService, bộ nhớ đệm trong 1 request,
 * khử tiêm công thức bảng tính, kiểm tra chống trùng và lưu trữ mềm (soft archive).
 */

const REQUEST_CACHE_ = {};

function clearRequestCache_(tableName) {
  if (tableName) {
    delete REQUEST_CACHE_[tableName];
  } else {
    Object.keys(REQUEST_CACHE_).forEach(function (k) { delete REQUEST_CACHE_[k]; });
  }
}

function getSpreadsheet_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(SYSTEM_CONSTANTS.PROPS_KEYS.SPREADSHEET_ID);
  if (id) {
    return SpreadsheetApp.openById(id);
  }
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) {
    props.setProperty(SYSTEM_CONSTANTS.PROPS_KEYS.SPREADSHEET_ID, active.getId());
    return active;
  }
  throw new Error('Chưa cấu hình SPREADSHEET_ID trong Script Properties.');
}

function getSheetOrThrow_(tableName) {
  if (!SHEET_SCHEMAS[tableName]) {
    throw new Error('Bảng không hợp lệ: ' + tableName);
  }
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName(tableName);
  if (!sheet) {
    throw new Error('Chưa khởi tạo sheet ' + tableName + '. Vui lòng chạy setupSystem().');
  }
  return sheet;
}

/**
 * Thực thi thao tác ghi an toàn dưới LockService.getScriptLock().
 */
function withWriteLock_(fn) {
  const lock = LockService.getScriptLock();
  const acquired = lock.tryLock(SYSTEM_CONSTANTS.MAX_LOCK_WAIT_MS);
  if (!acquired) {
    throw new Error('Hệ thống đang có người dùng khác cập nhật dữ liệu. Vui lòng thử lại sau vài giây.');
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function objToRow_(headers, obj) {
  return headers.map(function (h) {
    const val = obj[h];
    if (val === undefined || val === null) return '';
    if (typeof val === 'object') return JSON.stringify(val);
    return sanitizeSheetCell_(val);
  });
}

function rowToObj_(headers, row) {
  const obj = {};
  for (let i = 0; i < headers.length; i++) {
    obj[headers[i]] = row[i];
  }
  return obj;
}

/**
 * Đọc toàn bộ bảng trong MỘT lần gọi getValues(), cache theo request.
 */
function dbReadAll_(tableName, bypassCache) {
  if (!bypassCache && REQUEST_CACHE_[tableName]) {
    return REQUEST_CACHE_[tableName];
  }
  const sheet = getSheetOrThrow_(tableName);
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    REQUEST_CACHE_[tableName] = [];
    return [];
  }
  const headers = SHEET_SCHEMAS[tableName];
  const values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  const records = values.map(function (row) { return rowToObj_(headers, row); });
  REQUEST_CACHE_[tableName] = records;
  return records;
}

function dbFindById_(tableName, idValue) {
  const pk = TABLE_PRIMARY_KEYS[tableName];
  const all = dbReadAll_(tableName, true);
  for (let i = 0; i < all.length; i++) {
    if (String(all[i][pk]) === String(idValue)) {
      return { rowIndex: i + 2, record: all[i] };
    }
  }
  return null;
}

/**
 * Ghi nối thêm nhiều dòng theo lô bằng MỘT lệnh setValues().
 */
function dbBatchInsert_(tableName, objects) {
  if (!objects || objects.length === 0) return 0;
  const sheet = getSheetOrThrow_(tableName);
  const headers = SHEET_SCHEMAS[tableName];
  const rows = objects.map(function (o) { return objToRow_(headers, o); });
  const startRow = Math.max(2, sheet.getLastRow() + 1);
  sheet.getRange(startRow, 1, rows.length, headers.length).setValues(rows);
  clearRequestCache_(tableName);
  return rows.length;
}

/**
 * Thêm hoặc cập nhật MỘT bản ghi. Phải gọi bên trong withWriteLock_() khi có ghi đồng thời.
 */
function dbUpsert_(tableName, recordObj) {
  const pk = TABLE_PRIMARY_KEYS[tableName];
  const headers = SHEET_SCHEMAS[tableName];
  const sheet = getSheetOrThrow_(tableName);
  const idVal = recordObj[pk];
  if (!idVal) {
    throw new Error('Thiếu khóa chính ' + pk + ' khi lưu bảng ' + tableName);
  }
  const existing = dbFindById_(tableName, idVal);
  const rowData = objToRow_(headers, recordObj);
  if (existing) {
    sheet.getRange(existing.rowIndex, 1, 1, headers.length).setValues([rowData]);
    clearRequestCache_(tableName);
    return { action: 'UPDATE', oldRecord: existing.record, newRecord: recordObj };
  }
  const nextRow = Math.max(2, sheet.getLastRow() + 1);
  sheet.getRange(nextRow, 1, 1, headers.length).setValues([rowData]);
  clearRequestCache_(tableName);
  return { action: 'CREATE', oldRecord: null, newRecord: recordObj };
}

/**
 * Ghi theo lô (batch upsert): đọc toàn bộ 1 lần, cập nhật các dòng tồn tại và ghi thêm các dòng mới
 * chỉ với 01 lệnh setValues() cho vùng dữ liệu.
 */
function dbBatchUpsert_(tableName, records) {
  if (!records || records.length === 0) return { created: 0, updated: 0 };
  const pk = TABLE_PRIMARY_KEYS[tableName];
  const headers = SHEET_SCHEMAS[tableName];
  const sheet = getSheetOrThrow_(tableName);
  const existingAll = dbReadAll_(tableName, true);
  const indexMap = {};
  existingAll.forEach(function (rec, idx) {
    indexMap[String(rec[pk])] = idx;
  });

  const workingRows = existingAll.map(function (rec) { return objToRow_(headers, rec); });
  let created = 0;
  let updated = 0;

  records.forEach(function (rec) {
    const idVal = String(rec[pk] || '');
    if (!idVal) throw new Error('Thiếu khóa chính ' + pk + ' trong batch upsert.');
    const rowArr = objToRow_(headers, rec);
    if (indexMap[idVal] !== undefined) {
      workingRows[indexMap[idVal]] = rowArr;
      updated++;
    } else {
      indexMap[idVal] = workingRows.length;
      workingRows.push(rowArr);
      created++;
    }
  });

  if (workingRows.length > 0) {
    sheet.getRange(2, 1, workingRows.length, headers.length).setValues(workingRows);
  }
  clearRequestCache_(tableName);
  return { created: created, updated: updated, totalRows: workingRows.length };
}

function dbSoftArchive_(tableName, recordId, userEmail) {
  const found = dbFindById_(tableName, recordId);
  if (!found) throw new Error('Không tìm thấy bản ghi ' + recordId + ' trong ' + tableName);
  if (found.record.status === 'LOCKED') {
    throw new Error('Không thể lưu trữ/xóa bản ghi đã khóa số liệu (LOCKED).');
  }
  const oldCopy = clonePlain_(found.record);
  found.record.recordStatus = 'ARCHIVED';
  found.record.updatedBy = userEmail;
  found.record.updatedAt = nowIso_();
  found.record.version = toNumber_(found.record.version, 1) + 1;
  dbUpsert_(tableName, found.record);
  return { oldRecord: oldCopy, newRecord: found.record };
}

/**
 * Kiểm tra đầy đủ quy tắc chống trùng nghiệp vụ cho toàn bộ các bảng.
 */
function dbCheckDuplicate_(tableName, candidate) {
  const pk = TABLE_PRIMARY_KEYS[tableName];
  const all = dbReadAll_(tableName, true);
  for (let i = 0; i < all.length; i++) {
    const r = all[i];
    if (String(r[pk]) === String(candidate[pk])) continue;
    if (r.recordStatus === 'ARCHIVED') continue;

    if (tableName === 'CONFIG' && r.group === candidate.group && r.key === candidate.key) {
      return 'Cấu hình (' + candidate.group + ' / ' + candidate.key + ') đã tồn tại.';
    }
    if (tableName === 'USERS' && normalizeEmail_(candidate.email) && normalizeEmail_(r.email) === normalizeEmail_(candidate.email)) {
      return 'Email Google đã tồn tại trong hệ thống.';
    }
    if (tableName === 'USERS' && String(candidate.username || '').trim() && String(r.username || '').trim().toLowerCase() === String(candidate.username || '').trim().toLowerCase()) {
      return 'Tên đăng nhập đã tồn tại trong hệ thống.';
    }
    if (tableName === 'DON_VI' && normalizeKey_(r.maDonVi) === normalizeKey_(candidate.maDonVi)) {
      return 'Mã đơn vị đã tồn tại.';
    }
    if (tableName === 'LIEN_DOI' && normalizeKey_(r.maLienDoi) === normalizeKey_(candidate.maLienDoi)) {
      return 'Mã Liên đội đã tồn tại.';
    }
    if (
      ['TO_CHUC_DOI', 'THAM_GIA', 'REN_LUYEN', 'HO_TRO', 'QUYEN_TRE_EM', 'BAO_VE_TRE_EM'].indexOf(tableName) >= 0 &&
      r.lienDoiId === candidate.lienDoiId &&
      r.schoolYear === candidate.schoolYear &&
      r.kyBaoCao === candidate.kyBaoCao
    ) {
      return 'Liên đội đã có bản ghi báo cáo cho kỳ ' + candidate.kyBaoCao + ' năm học ' + candidate.schoolYear + '.';
    }
    if (
      tableName === 'HOAT_DONG' &&
      r.lienDoiId === candidate.lienDoiId &&
      normalizeKey_(r.tenHoatDong) === normalizeKey_(candidate.tenHoatDong) &&
      String(r.ngayBatDau) === String(candidate.ngayBatDau)
    ) {
      return 'Hoạt động bị trùng tên và ngày bắt đầu trong cùng Liên đội.';
    }
    if (
      tableName === 'SAN_CHOI_TW' &&
      normalizeKey_(r.maSanChoi) === normalizeKey_(candidate.maSanChoi) &&
      String(r.schoolYear) === String(candidate.schoolYear)
    ) {
      return 'Mã sân chơi Trung ương đã tồn tại trong năm học ' + candidate.schoolYear + '.';
    }
    if (
      tableName === 'KIEM_TRA' &&
      r.lienDoiId === candidate.lienDoiId &&
      String(r.ngayKiemTra) === String(candidate.ngayKiemTra) &&
      String(r.loaiKiemTra) === String(candidate.loaiKiemTra)
    ) {
      return 'Đã có biên bản kiểm tra cùng loại và cùng ngày cho Liên đội này.';
    }
    if (
      tableName === 'DOI_MOI' &&
      r.lienDoiId === candidate.lienDoiId &&
      r.schoolYear === candidate.schoolYear &&
      normalizeKey_(r.tenMoHinh) === normalizeKey_(candidate.tenMoHinh)
    ) {
      return 'Mô hình đổi mới bị trùng tên trong cùng Liên đội và năm học.';
    }
    if (
      tableName === 'BAO_CAO' &&
      r.loaiBaoCao === candidate.loaiBaoCao &&
      r.schoolYear === candidate.schoolYear &&
      r.phamVi === candidate.phamVi &&
      String(r.donViId || '') === String(candidate.donViId || '') &&
      String(r.lienDoiId || '') === String(candidate.lienDoiId || '')
    ) {
      return 'Đã tồn tại báo cáo cùng loại, năm học và phạm vi.';
    }
  }
  return null;
}

function getConfigValue_(key, fallbackValue) {
  const rows = dbReadAll_('CONFIG');
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].key === key) {
      return rows[i].value;
    }
  }
  return fallbackValue;
}

function setConfigValue_(key, value, userEmail, groupName, description, isOfficial) {
  const rows = dbReadAll_('CONFIG', true);
  const now = nowIso_();
  const strVal = typeof value === 'object' ? JSON.stringify(value) : String(value);
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].key === key) {
      rows[i].value = strVal;
      rows[i].updatedBy = userEmail;
      rows[i].updatedAt = now;
      if (typeof isOfficial === 'boolean') rows[i].isOfficial = isOfficial;
      return dbUpsert_('CONFIG', rows[i]);
    }
  }
  return dbUpsert_('CONFIG', {
    configId: generateId_('CFG'),
    group: groupName || 'SYSTEM',
    key: key,
    value: strVal,
    description: description || 'Cấu hình cập nhật qua API',
    isOfficial: Boolean(isOfficial),
    updatedBy: userEmail,
    updatedAt: now
  });
}
