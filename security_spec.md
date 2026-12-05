# Spesifikasi Keamanan Firestore (Phase 0 — Payload-First Security TDD)

## 1. Data Invariants
1. **Default Deny Global**: Seluruh path yang tidak diizinkan secara eksplisit ditolak (`allow read, write: if false`).
2. **Verified Identity**: Seluruh operasi baca/tulis pengguna mewajibkan `request.auth != null && request.auth.token.email_verified == true`.
3. **PII Isolation (Split Collection)**: Profil publik `users/{userId}` tidak boleh menyimpan `email`, `phone`, atau `address`. Email terverifikasi diisolasi di `users/{userId}/private/{docId}` yang hanya dapat dibaca/ditulis oleh pemilik (`userId == request.auth.uid`) atau Administrator terverifikasi.
4. **Anti-Self-Escalation**: Pengguna biasa dilarang menetapkan `roleLabel == 'ADMIN'` pada `users/{userId}` dan dilarang menulis ke koleksi `admins/{userId}`.
5. **Immutable Ownership & Timestamps**: `ownerUid`, `id`, dan `createdAt` bersifat kekal (*immutable*) setelah dibuat; `createdAt` dan `updatedAt` harus sama dengan `request.time`.
6. **Master Gate & Atomicity**: `users/{userId}/private/{docId}` dan `cloudBackups/{backupId}/revisions/{revisionId}` wajib memeriksa keberadaan dokumen induk (`exists` / `existsAfter`).
7. **Terminal State Locking**: Dokumen `cloudBackups/{backupId}` dengan `status == 'ARCHIVED'` tidak dapat diubah oleh non-admin.
8. **Secure List Queries**: `allow list` pada `cloudBackups` dan `revisions` wajib mengevaluasi `resource.data.ownerUid == request.auth.uid` / `resource.data.authorUid == request.auth.uid` (atau `isAdmin()`) tanpa `get()`/`exists()` di dalam aturan `list`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Ghost Field / Shadow Update (`cloudBackups` create)**: Menyisipkan field liar `isVerified: true` ke payload create -> DITOLAK oleh `keys().hasOnly(...)`.
2. **Privilege Escalation (`users` create)**: Pengguna non-admin mencoba membuat profil dengan `roleLabel: "ADMIN"` -> DITOLAK.
3. **Admin Collection Poisoning (`admins` write)**: Pengguna non-admin mencoba menulis `admins/{uid}` untuk mengangkat dirinya menjadi admin -> DITOLAK (`allow write: if false`).
4. **Identity Spoofing (`cloudBackups` create)**: User A mengirim `ownerUid: "userB_uid"` -> DITOLAK (`data.ownerUid == request.auth.uid`).
5. **Unverified Email Spoof (`isAdmin`)**: Token memiliki `email: "admin-pondok@example.com"` tetapi `email_verified: false` -> DITOLAK oleh `isVerifiedUser()` & `isAdmin()`.
6. **Oversized Path ID Poisoning**: ID dokumen sepanjang 300 karakter atau mengandung `/` / spasi -> DITOLAK oleh `isValidId()`.
7. **Timestamp Forgery (`createdAt`)**: Klien mengirim tanggal palsu `2020-01-01` alih-alih `request.time` -> DITOLAK (`data.createdAt == request.time`).
8. **Immutable Field Tampering (`update`)**: Pemilik mencoba mengganti `ownerUid` saat update -> DITOLAK (`incoming().ownerUid == existing().ownerUid` & `affectedKeys().hasOnly(...)`).
9. **Terminal State Bypass (`update` on `ARCHIVED`)**: Pemilik non-admin mencoba mengubah `note` pada snapshot yang sudah berstatus `ARCHIVED` -> DITOLAK.
10. **PII Cross-Read (`users/{otherUid}/private/info`)**: User A mencoba membaca email privat User B -> DITOLAK (`isOwner(userId) || isAdmin()`).
11. **Unbounded Array / Invalid Element (`highlights`)**: Mengirim array `highlights` sebanyak 25 item atau elemen angka `[123]` -> DITOLAK oleh Total Array Guarding (`size() <= 20 && highlights[0] is string`).
12. **Blanket List Scraping (`cloudBackups` list without owner filter)**: Query `collection(db, 'cloudBackups')` tanpa filter `where('ownerUid', '==', uid)` oleh non-admin -> DITOLAK karena `allow list` mewajibkan `resource.data.ownerUid == request.auth.uid`.
