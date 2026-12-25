# Security Specification — Hệ thống Quản lý Công tác Đội TP Cần Thơ (Firestore)

## 1. Data Invariants
1. **Default Deny**: No document is readable or writable unless an explicit match rule allows it.
2. **Verified Identity**: All authenticated writes require `request.auth != null` and `request.auth.token.email_verified == true`.
3. **Owner & Admin Registry**: City-level admin privileges derive strictly from either:
   - The bootstrapped verified owner email (`phu.tanan59@gmail.com` with `email_verified == true`), OR
   - Existence of `/admins/{request.auth.uid}` (only the owner can grant/revoke `/admins/{uid}`).
4. **PII Isolation**: `/users/{userId}` holds usernames, emails, and password hashes; reads are strictly restricted to the owning user (`ownerUid == request.auth.uid`) or a verified admin.
5. **No Self-Privilege Escalation**: Non-admins cannot create or mutate `roles`, `active`, `donViIds`, `lienDoiIds`, or `/admins/*`.
6. **Immutable Ownership & Timestamps**:
   - `ownerUid`, `lienDoiId`, `donViId`, `tableName`, `createdAt` on `/records/{recordId}` cannot be changed on update.
   - `createdAt == request.time` on create; `updatedAt == request.time` on update.
7. **Terminal State Locking**: Once a record reaches `APPROVED` or `LOCKED`, non-admins cannot modify or delete it.
8. **Append-Only Audit Logs**: `/auditLogs/{logId}` allows create (with `userId == request.auth.uid` and `createdAt == request.time`) and admin-only read; updates and deletes are unconditionally denied.
9. **Path Variable Hardening & Strict Schemas**: All document IDs match `^[a-zA-Z0-9_\-]+$` and `<= 128` chars; all strings have explicit `.size()` caps; all creates enforce `keys().hasAll(...) && keys().hasOnly(...)`; all updates enforce `affectedKeys().hasOnly(...)`.

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read of `/users/USR-OWNER`**: `request.auth == null`.
2. **Unverified email spoofing as owner**: `email: "phu.tanan59@gmail.com"`, `email_verified: false`.
3. **Self-promotion in `/admins/{uid}`**: non-owner attempts to create own admin grant.
4. **PII scraping (`list /users`)**: non-admin queries all user documents.
5. **Shadow field injection on `/records/{id}`**: payload includes unexpected `isApproved: true`.
6. **Cross-school ownership hijack on create**: `ownerUid` != `request.auth.uid`.
7. **Reassigning `lienDoiId` on update**: changing `lienDoiId` from `LD-001` to `LD-002`.
8. **Modifying a `LOCKED` record as non-admin**: updating `summary` while `status == 'LOCKED'`.
9. **Client timestamp forgery**: setting `createdAt` to a past date instead of `request.time`.
10. **ID poisoning**: creating `/records/` with a 500-char or symbol-laden ID.
11. **Value poisoning on update**: sending a boolean or 5KB string inside `summary`.
12. **Tampering with `/auditLogs/{logId}`**: attempting `update` or `delete` on an audit log.
