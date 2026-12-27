# Security Specification — Hệ thống Quản lý Công tác Đội TP Cần Thơ (Firestore)

## 1. Data & Architectural Security Invariants
1. **Default Deny**: No document is readable or writable unless an explicit match rule allows it (`allow read, write: if false;` at root).
2. **Tiered Identity & Dual-Path RBAC (0-Lookup Fast Reads + Instant Live Write Revocation)**:
   - **Read Fast-Path (0 Firestore rule lookups for 400+ concurrent logins)**: `get` and `list` on catalog (`/donVi`, `/lienDoi`, `/sanChoi`, `/config`, `/scoringRuns`) and scoped business collections (`/records`, `/reports`, `/dispatches`, `/dispatches/{dispatchId}/receipts`) evaluate Firebase Auth JWT Custom Claims minted via Firebase Admin SDK (`ctActive == true`, `ctRoles`, `ctDonViIds`, `ctLienDoiIds`) with seamless fallback to `/userBindings/{uid}` and `/admins/{uid}` when claims are absent.
   - **Live Write & Sensitive-Collection Enforcement**: ALL `create`, `update`, and `delete` rules across EVERY collection—and ALL reads/writes on `/admins`, `/userBindings`, `/users`, and `/auditLogs`—strictly evaluate live Firestore documents (`isOwnerEmail()`, `isAdmin()`, `isDistrictAdmin()`, `isActiveBound()`, `isPureSchoolOwnerOf()`, `binding()`), ensuring locking an account (`active: false` in `/userBindings/{uid}`) immediately blocks all writes without waiting for JWT expiration.
3. **Owner & Admin Registry**: City-level admin privileges derive strictly from:
   - The bootstrapped verified owner Google email (`phu.tanan59@gmail.com` with `email_verified == true`), OR
   - Existence of `/admins/{request.auth.uid}` (only the verified owner can grant/revoke `/admins/{uid}`), OR
   - An active `/userBindings/{request.auth.uid}` containing `'SUPER_ADMIN'` or `'CITY_ADMIN'` (only the verified owner can grant/modify `SUPER_ADMIN` or `CITY_ADMIN` roles).
4. **PII Isolation**: `/users/{userId}` holds usernames, emails, and user metadata; reads are strictly restricted via live checks to the owning bound user (`binding().userId == userId`) or a verified City Admin (`isAdmin()`).
5. **No Self-Privilege Escalation**: Non-admins cannot create or mutate `roles`, `active`, `donViIds`, `lienDoiIds`, or `/admins/*`. Self-updates on `/users/{userId}` are restricted to `['mustChangePassword', 'lastLoginAt', 'updatedAt']`.
6. **Immutable Ownership & Timestamps**:
   - `ownerUid`, `lienDoiId`, `donViId`, `tableName`, `createdAt` on `/records/{recordId}` cannot be changed on update.
   - `baoCaoId`, `loaiBaoCao`, `phamVi`, `schoolYear`, `createdBy`, `createdAt` on `/reports/{reportId}` cannot be changed on update, and existing `status`, `recordStatus`, `updatedAt` fields cannot be deleted via `deleteField()`.
   - `createdAt == request.time` on create; `updatedAt == request.time` on update.
7. **Scoped Report RBAC & Terminal State Locking**:
   - Once a `/records/{recordId}` or `/reports/{reportId}` document reaches `APPROVED` or `LOCKED`, non-admins cannot modify or delete it (District Admins can review/approve non-`LOCKED` items within `binding().donViIds`; School users can only edit `DRAFT`/`SUBMITTED`/`NEED_REVISION` and delete `DRAFT`/`NEED_REVISION` items they created within their scope).
   - Cross-unit `donViId` / `lienDoiId` spoofing on `/reports/{reportId}` creation is blocked against `binding()` and `/lienDoi/{lienDoiId}`.
8. **Append-Only Audit Logs**: `/auditLogs/{logId}` allows create (with `userId == request.auth.uid` and `createdAt == request.time`) and live admin-only read; updates and deletes are unconditionally denied.
9. **Path Variable Hardening, Bounded Payloads & Strict Schemas**:
   - All document IDs match `^[a-zA-Z0-9_\-]+$` and `<= 128` chars.
   - Every string and list has explicit `.size()` caps; `/config/catalogSnapshot` permits `value` up to `600,000` chars (admin-only write, ID-pinned via `incoming().configId == configId`) for single-document merged catalog reads, while all other `/config/{configId}` documents enforce `<= 20,000` chars.
   - All creates AND updates enforce full domain validator blueprints (`keys().hasAll(...) && keys().hasOnly(...)`) plus `affectedKeys().hasOnly(...)` on updates.

## 2. Adversarial Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read of `/users/USR-OWNER` or `/reports/BC-001`**: `request.auth == null`.
2. **Unverified email spoofing as owner**: `email: "phu.tanan59@gmail.com"`, `email_verified: false`.
3. **Self-promotion in `/admins/{uid}` or `/userBindings/{uid}`**: non-owner attempts to grant `SUPER_ADMIN` or `CITY_ADMIN`.
4. **PII scraping (`list /users`)**: school or ward account (even with active custom claims) queries `/users`.
5. **Stale JWT write after account lock**: user holds unexpired JWT with `ctActive: true`, admin sets `/userBindings/{uid}.active = false`, user attempts `create`/`update`/`delete` on `/records` or `/reports`.
6. **Shadow field injection on `/records/{id}` or `/reports/{id}`**: payload includes unexpected `isApproved: true`.
7. **Cross-ward report injection on create**: School A (`LD-001` in Ward A) creates `/reports/{id}` with `lienDoiId: 'LD-001'` and spoofed `donViId: 'DV-WARD-B'`, or Ward A creates report with `lienDoiId` belonging to Ward B.
8. **Cross-unit report snooping**: School A attempts `get`/`list` on School B's report or a `DRAFT` City report.
9. **State-machine `deleteField()` bypass on `/reports/{id}`**: creator strips `status` from an `UNDER_REVIEW` report via `deleteField()` in order to `delete` it.
10. **Modifying a `LOCKED` record or report as non-admin**: updating `summary` or `payloadJson` while `status == 'LOCKED'`.
11. **Oversized config DoS outside `catalogSnapshot`**: admin or user attempts to write a 100 KB `value` to `/config/CFG-001`.
12. **Client timestamp forgery & `/auditLogs/{logId}` tampering**: setting `createdAt` to a past date instead of `request.time`, or attempting `update`/`delete` on an audit log.
