/**
 * WorkflowService.gs
 * Quản lý quy trình 06 trạng thái nghiệp vụ:
 * DRAFT -> SUBMITTED -> UNDER_REVIEW -> NEED_REVISION -> APPROVED -> LOCKED
 * Không cho phép sửa bản ghi LOCKED nếu chưa mở khóa có lý do rõ ràng.
 */

const ALLOWED_TRANSITIONS_ = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['UNDER_REVIEW', 'NEED_REVISION', 'APPROVED'],
  UNDER_REVIEW: ['NEED_REVISION', 'APPROVED'],
  NEED_REVISION: ['DRAFT', 'SUBMITTED'],
  APPROVED: ['LOCKED', 'NEED_REVISION'],
  LOCKED: []
};

const WORKFLOW_TABLES_ = [
  'TO_CHUC_DOI', 'HOAT_DONG', 'THAM_GIA', 'THAM_GIA_SAN_CHOI',
  'REN_LUYEN', 'HO_TRO', 'QUYEN_TRE_EM', 'BAO_VE_TRE_EM',
  'KIEM_TRA', 'DOI_MOI', 'BAO_CAO'
];

function isWorkflowTable_(tableName) {
  return WORKFLOW_TABLES_.indexOf(tableName) >= 0;
}

function mapStatusToAuditAction_(targetStatus) {
  switch (targetStatus) {
    case 'SUBMITTED': return 'SUBMIT';
    case 'NEED_REVISION': return 'REQUEST_REVISION';
    case 'APPROVED': return 'APPROVE';
    case 'LOCKED': return 'LOCK';
    default: return 'UPDATE';
  }
}

function applySingleTransition_(user, tableName, rec, targetStatus, note) {
  if (!rec) {
    throw new Error('Không tìm thấy bản ghi trong bảng ' + tableName + '.');
  }
  if (rec.recordStatus && rec.recordStatus !== 'ACTIVE') {
    throw new Error('Chỉ được chuyển trạng thái đối với bản ghi đang hoạt động (ACTIVE).');
  }
  if (rec.status === 'LOCKED') {
    throw new Error('Bản ghi đã khóa số liệu (LOCKED). Không thể thay đổi trạng thái khi chưa mở khóa có lý do.');
  }

  const allowedNext = ALLOWED_TRANSITIONS_[rec.status] || [];
  if (allowedNext.indexOf(targetStatus) < 0) {
    throw new Error('Không thể chuyển trạng thái từ ' + rec.status + ' sang ' + targetStatus + '.');
  }

  const pk = TABLE_PRIMARY_KEYS[tableName];
  const recordId = rec[pk] || '';
  const cleanNote = normalizeText_(note);

  if (targetStatus === 'SUBMITTED' || targetStatus === 'DRAFT') {
    assertWriteLienDoi_(user, rec.lienDoiId || '', rec.donViId || '', tableName);
  }
  if (['UNDER_REVIEW', 'NEED_REVISION', 'APPROVED'].indexOf(targetStatus) >= 0) {
    assertCanReviewOrApprove_(user, rec.donViId || '', tableName, recordId);
  }
  if (targetStatus === 'NEED_REVISION' && cleanNote.length < 5) {
    throw new Error('Khi yêu cầu bổ sung (NEED_REVISION), bắt buộc nhập nhận xét tối thiểu 5 ký tự.');
  }
  if (targetStatus === 'LOCKED') {
    assertCanLockOrUnlock_(user, tableName, recordId);
  }

  const oldSnap = clonePlain_(rec);
  const now = nowIso_();
  rec.status = targetStatus;
  rec.updatedBy = user.email;
  rec.updatedAt = now;
  rec.version = toNumber_(rec.version, 1) + 1;

  if (targetStatus === 'SUBMITTED') {
    rec.submittedAt = now;
  }
  if (targetStatus === 'UNDER_REVIEW' || targetStatus === 'NEED_REVISION') {
    rec.reviewedBy = user.email;
    rec.reviewNote = cleanNote;
  }
  if (targetStatus === 'APPROVED') {
    rec.approvedBy = user.email;
    rec.approvedAt = now;
    if (cleanNote) rec.reviewNote = cleanNote;
  }
  if (targetStatus === 'LOCKED') {
    rec.lockedBy = user.email;
    rec.lockedAt = now;
  }

  return { oldSnap: oldSnap, newRec: rec, recordId: recordId, cleanNote: cleanNote };
}

function transitionRecordStatus_(user, tableName, recordId, targetStatus, note) {
  if (!isWorkflowTable_(tableName)) {
    throw new Error('Bảng ' + tableName + ' không áp dụng quy trình 06 trạng thái.');
  }
  return withWriteLock_(function () {
    const found = dbFindById_(tableName, recordId);
    if (!found) {
      throw new Error('Không tìm thấy bản ghi ' + recordId + ' trong bảng ' + tableName + '.');
    }
    const tx = applySingleTransition_(user, tableName, found.record, targetStatus, note);
    dbUpsert_(tableName, tx.newRec);
    logAuditChange_(
      user,
      mapStatusToAuditAction_(targetStatus),
      tableName,
      tx.recordId,
      tx.oldSnap,
      tx.newRec,
      tx.cleanNote,
      'Chuyển trạng thái ' + tx.oldSnap.status + ' -> ' + targetStatus
    );
    return tx.newRec;
  });
}

function batchTransitionWorkflow_(user, tableName, recordIds, targetStatus, note) {
  if (!isWorkflowTable_(tableName)) {
    throw new Error('Bảng ' + tableName + ' không áp dụng quy trình 06 trạng thái.');
  }
  const uniqueIds = uniqueStrings_(recordIds);
  if (uniqueIds.length === 0) {
    throw new Error('Danh sách bản ghi cần chuyển trạng thái không được để trống.');
  }
  if (uniqueIds.length > 200) {
    throw new Error('Mỗi lần chỉ hỗ trợ chuyển trạng thái hàng loạt tối đa 200 bản ghi.');
  }
  const cleanNote = normalizeText_(note);
  if (targetStatus === 'NEED_REVISION' && cleanNote.length < 5) {
    throw new Error('Khi yêu cầu bổ sung (NEED_REVISION), bắt buộc nhập nhận xét tối thiểu 5 ký tự.');
  }

  return withWriteLock_(function () {
    const pk = TABLE_PRIMARY_KEYS[tableName];
    const allRows = dbReadAll_(tableName, true);
    const byId = {};
    allRows.forEach(function (r) { byId[String(r[pk])] = r; });

    const updated = [];
    const skipped = [];
    const auditPairs = [];

    uniqueIds.forEach(function (id) {
      const rec = byId[id];
      if (!rec) {
        skipped.push({ recordId: id, reason: 'Không tìm thấy bản ghi.' });
        return;
      }
      try {
        const tx = applySingleTransition_(user, tableName, clonePlain_(rec), targetStatus, cleanNote);
        updated.push(tx.newRec);
        auditPairs.push(tx);
      } catch (err) {
        skipped.push({ recordId: id, reason: formatErrorMessage_(err) });
      }
    });

    if (updated.length > 0) {
      dbBatchUpsert_(tableName, updated);
      auditPairs.forEach(function (tx) {
        logAuditChange_(
          user,
          mapStatusToAuditAction_(targetStatus),
          tableName,
          tx.recordId,
          tx.oldSnap,
          tx.newRec,
          tx.cleanNote,
          'Chuyển trạng thái hàng loạt ' + tx.oldSnap.status + ' -> ' + targetStatus
        );
      });
    }

    return {
      tableName: tableName,
      targetStatus: targetStatus,
      requestedCount: uniqueIds.length,
      updatedCount: updated.length,
      skippedCount: skipped.length,
      skipped: skipped,
      updatedIds: updated.map(function (r) { return r[pk]; })
    };
  });
}

function unlockLockedRecord_(user, tableName, recordId, reason) {
  if (!isWorkflowTable_(tableName)) {
    throw new Error('Bảng ' + tableName + ' không hỗ trợ khóa/mở khóa số liệu.');
  }
  assertCanLockOrUnlock_(user, tableName, recordId);
  const cleanReason = normalizeText_(reason);
  if (cleanReason.length < 10) {
    throw new Error('Mở khóa số liệu bắt buộc nhập lý do rõ ràng (tối thiểu 10 ký tự).');
  }
  return withWriteLock_(function () {
    const found = dbFindById_(tableName, recordId);
    if (!found) {
      throw new Error('Không tìm thấy bản ghi ' + recordId + ' trong bảng ' + tableName + '.');
    }
    const rec = found.record;
    if (rec.status !== 'LOCKED') {
      throw new Error('Bản ghi hiện chưa bị khóa (trạng thái: ' + rec.status + ').');
    }
    const oldSnap = clonePlain_(rec);
    rec.status = 'APPROVED';
    rec.unlockReason = cleanReason;
    rec.updatedBy = user.email;
    rec.updatedAt = nowIso_();
    rec.version = toNumber_(rec.version, 1) + 1;

    dbUpsert_(tableName, rec);
    logAuditChange_(
      user,
      'UNLOCK',
      tableName,
      recordId,
      oldSnap,
      rec,
      cleanReason,
      'Mở khóa số liệu để điều chỉnh (LOCKED -> APPROVED)'
    );
    return rec;
  });
}
