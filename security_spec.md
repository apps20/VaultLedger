# VaultLedger Security Specification

## 1. Data Invariants

1. **Vault Ownership & PII Isolation (`/users/{userId}`)**:
   - Only the authenticated, email-verified user whose `request.auth.uid == userId` may read, create, or update their own `/users/{userId}` document.
   - `uid` is immutable and must always equal `request.auth.uid`.
   - `createdAt` is immutable and must equal `request.time` on creation.
   - `updatedAt` must equal `request.time` on both creation and updates.
   - No shadow/arbitrary fields are permitted (`hasAll` + `hasOnly` on create; `affectedKeys().hasOnly(...)` on update).

2. **Master Gate & Zero-Knowledge Entry Integrity (`/users/{userId}/entries/{entryId}`)**:
   - An encrypted entry cannot exist without a valid parent `/users/{userId}` vault document (`exists()` check on create and read/update).
   - `ownerId` must equal `request.auth.uid` and `userId`, and is immutable on update.
   - Only AES-256-GCM ciphertext (`ciphertext`, `iv`, `keyVersion`) and timestamps are stored; all string fields have strict `.size()` bounds.

3. **Encrypted Share Snapshot Integrity (`/sharedEntries/{shareId}`)**:
   - A shared entry snapshot can only be created by an authenticated, email-verified owner who owns the referenced `/users/$(request.auth.uid)/entries/$(entryId)` document (`exists()` check).
   - `list` queries on `/sharedEntries` are strictly gated to `isSignedIn() && resource.data.ownerId == request.auth.uid` so no user can enumerate or scrape shares created by others.
   - `get` on `/sharedEntries/{shareId}` requires a valid `shareId` (`isValidId(shareId)`), and exposes only opaque ciphertext (no PII; decryption key lives exclusively in the client URL `#key=` fragment).
   - Only the owner (`resource.data.ownerId == request.auth.uid`) may delete/revoke a shared snapshot. Updates to `sharedEntries` are completely disabled (`allow update: if false`).

## 2. The "Dirty Dozen" Attack Payloads

1. **Cross-User Vault Read/Write**: User B attempts `get` or `create` on `/users/userA`.
2. **Unverified Email Bypass**: Authenticated user with `email_verified: false` attempts to create `/users/userA` or an entry.
3. **UID Spoofing on Vault Create**: User A writes `/users/userA` with `uid: "userB"`.
4. **Shadow/Ghost Field Injection**: User A creates `/users/userA/entries/e1` with an extra `{ isAdmin: true }` field.
5. **Client Timestamp Forgery**: User A creates an entry with `createdAt` set to a past client timestamp instead of `request.serverTimestamp()`.
6. **Immutable `ownerId` Tampering**: User A updates an existing entry trying to reassign `ownerId` to `"userB"`.
7. **Immutable `createdAt` Tampering**: User A updates an entry or vault trying to modify `createdAt`.
8. **Orphaned Entry Creation**: User A tries to create `/users/userA/entries/e1` before `/users/userA` vault exists.
9. **ID Poisoning / Resource Exhaustion**: User A uses a 500-character or invalid-character document ID (`../admin` or `a`.repeat(500)) or a 1MB `ciphertext` string.
10. **Share Scraping (`list` Abuse)**: User B runs `getDocs(collection(db, 'sharedEntries'))` without filtering by their own `ownerId`.
11. **Orphaned / Forged Share Creation**: User B tries to create `/sharedEntries/s1` referencing User A's `entryId` or setting `ownerId: "userA"`.
12. **Unauthorized Share Revocation / Mutation**: User B tries to `delete` or `update` User A's `/sharedEntries/s1` document.
