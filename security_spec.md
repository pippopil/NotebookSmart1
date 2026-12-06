# NotebookSmart Multi-Device Sync Security Specification

## 1. Data Invariants
1. **Strict Single-User Isolation**: Every document in `/users/{userId}`, `/users/{userId}/notes/{noteId}`, and `/users/{userId}/devices/{deviceId}` is strictly private to the authenticated user whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. **Master Gate Parent Existence**: Notes (`/users/{userId}/notes/{noteId}`) and Devices (`/users/{userId}/devices/{deviceId}`) cannot be created or accessed unless the parent `/users/{userId}` document exists and its `ownerId == request.auth.uid`.
3. **Zero-PII Firestore Storage**: No email addresses, phone numbers, or street addresses are persisted in Firestore documents; user identity display uses Firebase Auth memory tokens only.
4. **Temporal & Ownership Immutability**: `ownerId`, `id`, and `createdAt` are immutable after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
5. **Bounded Payload & Array Safety**: Every string field enforces strict `.size() <= MAX` limits synchronized verbatim with `firebase-blueprint.json`. `tags` is strictly bounded to `<= 25` elements and validates element type/length.
6. **Action-Based Updates & Strict Keys**: No shadow/ghost fields are accepted on create (`hasAll` + `hasOnly`) or update (`affectedKeys().hasOnly(...)` + full `isValid*()` blueprint validation).
7. **Secure List Queries**: Every `allow list` verifies `isVerifiedOwner(userId)` AND `resource.data.ownerId == request.auth.uid`, never delegating authorization to the client.

## 2. The "Dirty Dozen" Attack Payloads (All Must Be Denied)
1. **Unauthenticated Note Read**: `auth = null` attempting `get` or `list` on `/users/u1/notes`.
2. **Cross-User Note Theft**: User `u2` (`email_verified: true`) attempting `get` or `list` on `/users/u1/notes/note-1`.
3. **Unverified Email Write**: User `u1` with `email_verified: false` attempting `create` on `/users/u1/notes/note-1`.
4. **Identity Spoofing on Create**: User `u1` creating `/users/u1/notes/note-1` with `{ ownerId: "u2", ... }`.
5. **Shadow / Ghost Field Injection (Create)**: User `u1` creating `/users/u1/notes/note-1` with extra key `{ isAdmin: true }`.
6. **Shadow / Ghost Field Injection (Update)**: User `u1` updating `/users/u1/notes/note-1` with `{ role: "superadmin" }`.
7. **Immutable Field Tampering (`ownerId` / `createdAt`)**: User `u1` updating `/users/u1/notes/note-1` to change `createdAt` or `ownerId`.
8. **Client Timestamp Forgery**: User `u1` creating a note with `createdAt` or `updatedAt` different from `request.time`.
9. **ID Poisoning Attack**: User `u1` writing to `/users/u1/notes/bad..id$with!junk` or an ID exceeding 128 chars.
10. **Oversized Content / Resource Exhaustion**: User `u1` writing `title` > 300 chars or `content` > 100000 chars or `tags.size()` > 25.
11. **Array Type Poisoning**: User `u1` writing `tags: [12345]` (non-string first element) or oversized tag > 60 chars.
12. **Orphaned Subcollection Write**: User `u1` creating `/users/u1/notes/note-1` when parent `/users/u1` does not exist.
