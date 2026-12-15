# Security Specification & Payload-First TDD — Bahrain Malayali

## 1. Data Invariants
1. **PII Isolation**: User email and phone numbers live exclusively in `userPrivate/{uid}` and are readable only by the owner (`uid == request.auth.uid`) or a verified admin.
2. **Identity Integrity**: Every created `posts`, `comments`, `likes`, `reports`, `blocks`, and `messages` document must have `authorId`/`senderId`/`reporterId`/`blockerId == request.auth.uid`.
3. **Banned User Gate**: Users with `isBanned == true` on their `users/{uid}` profile are blocked from creating posts, comments, likes, or chat messages.
4. **Immutable Ownership & Timestamps**: `createdAt == request.time` on creation, `updatedAt == request.time` on update, and `authorId`, `numericId`, `createdAt` cannot be modified after creation.
5. **Anti-Privilege Escalation**: Non-admin users cannot create or modify `admins/{uid}`, `keywords`, `categories`, `settings`, `announcements`, or set `isBanned: false` / `strikes: 0` / `level` arbitrarily on someone else's account.
6. **Private Chat Isolation**: Only the two participants (`request.auth.uid in resource.data.participants`) can read or write a private `chats/{chatId}` room or its `messages`. Admins cannot read unflagged private chats.
7. **Block Enforcement**: A user cannot create a comment on a post if the post author has a block document against them (`blocks/{authorId}_{uid}`), nor send a message in a chat if blocked.
8. **Strict Key & Size Bounds**: Every `create` validates `keys().hasAll(...)` and `keys().hasOnly(...)`; every `update` uses `affectedKeys().hasOnly(...)` combined with `isValid[Entity]()`; every string enforces `.size()` bounds.

## 2. The "Dirty Dozen" Attack Payloads
1. **Identity Spoofing on Post**: `authorId: "other_uid"` when signed in as `attacker_uid` -> `PERMISSION_DENIED`.
2. **Shadow Field Injection on Signup**: `users/{uid}` create payload with extra `isAdmin: true` or `role: "admin"` -> `PERMISSION_DENIED`.
3. **Unverified Email Write**: Creating a post with `email_verified: false` -> `PERMISSION_DENIED`.
4. **PII Scraping**: Reading `/userPrivate/{victimUid}` as `attacker_uid` -> `PERMISSION_DENIED`.
5. **Private Chat Eavesdropping**: Listing or reading `/chats/{victimChatId}/messages/{msgId}` as a non-participant (even an admin) -> `PERMISSION_DENIED`.
6. **Self-Unban / Strike Reset**: Updating `/users/{attackerUid}` with `isBanned: false, strikes: 0` -> `PERMISSION_DENIED`.
7. **Resource Exhaustion (ID Poisoning)**: Writing `/posts/${'a'.repeat(500)}` -> `PERMISSION_DENIED` via `isValidId()`.
8. **Payload Bloat (1MB String)**: Creating a post with `description: 'x'.repeat(20000)` -> `PERMISSION_DENIED` via `size() <= 3000`.
9. **Timestamp Forgery**: Creating a post with backdated `createdAt` != `request.time` -> `PERMISSION_DENIED`.
10. **Ghost Post Status**: Creating a post with `status: "approved_fake"` -> `PERMISSION_DENIED`.
11. **Admin Keyword Tampering**: Non-admin attempting to delete `/keywords/{id}` -> `PERMISSION_DENIED`.
12. **Comment While Blocked**: Blocked user writing `/posts/{postId}/comments/{cid}` -> `PERMISSION_DENIED`.
