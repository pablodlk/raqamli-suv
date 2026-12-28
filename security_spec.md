# Security Specification — Oqava va Sug‘orish Suv Ta’minoti

## 1. Data Invariants
1. **Default-Deny Gate:** Every Firestore path not explicitly matched is rejected for both read and write.
2. **Verified Identity:** Standard write operations require `request.auth != null` and `request.auth.token.email_verified == true`.
3. **Zero Self-Assigned Privileges:** Users creating `/users/{userId}` can only set `role == 'operator'`. Only a trusted admin (`jemchug1701@gmail.com` verified or listed in `/admins/{uid}`) can grant `'dispatcher'` or `'admin'`.
4. **PII Isolation:** `email` and `phone` live exclusively in `/users/{userId}/private/info`, accessible only to `userId` or admins.
5. **Immutable Field Logs:** `/waterActions/{actionId}` and `/photoProofs/{proofId}` and `/auditLogs/{logId}` are append-only for operators; clients cannot tamper with timestamps, GPS coordinates, or `operatorUid` after creation.
6. **Field Size & Shape Guards:** Every document enforces `hasAll` / `hasOnly` on create, `affectedKeys().hasOnly(...)` on update, explicit string `.size()` bounds, numeric sanity checks, and `isValidId()` on single-document IDs.

## 2. Dirty Dozen Adversarial Payloads
1. **Privilege Escalation (create `/users/u1`):** `{ uid: "u1", role: "admin", ... }` -> DENIED (`role` must be `'operator'`).
2. **Role Tampering (update `/users/u1`):** `{ role: "dispatcher" }` -> DENIED (not in operator's `affectedKeys`).
3. **Shadow Field Injection (create `/farmers/f1`):** `{ ..., isVerified: true }` -> DENIED (`hasOnly` rejects unknown key).
4. **Operator Spoofing (create `/waterActions/a1`):** `{ operatorUid: "victim_uid", ... }` -> DENIED (`operatorUid == request.auth.uid`).
5. **Action Tampering (update `/waterActions/a1`):** `{ volumeM3: 0 }` -> DENIED (immutable log).
6. **ID Poisoning (create `/farmers/<200-char-id>`):** -> DENIED (`isValidId` max 128 chars + regex).
7. **Huge Photo Blob (create `/photoProofs/p1`):** `{ dataUrl: "<300KB>" }` -> DENIED (`size <= 220000`).
8. **Cross-User PII Read (`get /users/victim/private/info`):** -> DENIED (`isOwner || isAdmin`).
9. **Unauthorized Tariff Change (update `/settings/config`):** `{ baseTariff: 1 }` -> DENIED (admin-only).
10. **Fake Billing Status (update `/billingInvoices/inv1`):** `{ status: "paid", paidAmount: 0 }` -> DENIED (admin/dispatcher only).
11. **Unverified Admin Email Spoof:** `email: "jemchug1701@gmail.com", email_verified: false` -> DENIED (`email_verified == true`).
12. **Blanket Farmer List Scrape (operator querying all farmers without owner filter):** -> DENIED (`resource.data.assignedOperatorUid == request.auth.uid`).
