# Security Specification & Red Team Audit — PagePulse

## 1. Data Invariants
1. Every `/pages/{pageId}` document belongs strictly to a single authenticated and email-verified user (`ownerId == request.auth.uid`).
2. Every `/dailyReports/{reportId}` document must reference an existing `/pages/{pageId}` document owned by the same user (`ownerId == request.auth.uid`).
3. `ownerId` and `createdAt` are immutable after document creation.
4. `pageId` and `date` on `/dailyReports/{reportId}` are immutable after creation; `date` must match `^\d{4}-\d{2}-\d{2}$`.
5. Numeric counters (`chatCount`, `commentCount`, `dailyChatTarget`, `dailyCommentTarget`) are strictly bounded integers (`>= 0`), preventing negative numbers or float/string poisoning.
6. All strings (`name`, `category`, `pageHandle`, `pageName`, `note`, `actorName`, `message`, `permalinkUrl`) enforce strict `.size()` bounds to prevent Denial of Wallet storage exhaustion.
7. Every `/pageInteractions/{interactionId}` document must belong to `ownerId == request.auth.uid`, reference an existing parent `/pages/{pageId}` owned by the same user, and keep `ownerId`, `pageId`, `externalId`, `date`, and `createdAt` immutable.
8. List queries (`allow list`) require `existing().ownerId == request.auth.uid` so unauthorized scraping is rejected at the rule level.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Write**: Creating a `pages` doc with `request.auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: Creating a `pages` doc with `request.auth.token.email_verified == false` -> `PERMISSION_DENIED`.
3. **Identity Spoofing (Owner Hijack)**: Creating a `pages` doc where `ownerId != request.auth.uid` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: Creating a `dailyReports` doc with extra ghost field `isVerified: true` -> `PERMISSION_DENIED` (`hasOnly` check).
5. **Orphaned Report Write**: Creating a `dailyReports` doc with non-existent `pageId` -> `PERMISSION_DENIED` (`exists()` check).
6. **Cross-Tenant Parent Reference**: Creating a `dailyReports` doc referencing a `pageId` owned by another user -> `PERMISSION_DENIED` (`get().data.ownerId == request.auth.uid`).
7. **ID Poisoning**: Creating `/pages/invalid$id!with*badchars` or >128 char doc ID -> `PERMISSION_DENIED` (`isValidId` check).
8. **Type / Value Poisoning**: Setting `chatCount: -5` or `chatCount: "100"` or `chatCount: 99999999` -> `PERMISSION_DENIED`.
9. **String Exhaustion**: Setting `note` to a 5,000-character string or `name` to empty `""` -> `PERMISSION_DENIED`.
10. **Client Timestamp Forgery**: Setting `createdAt` or `updatedAt` to a past/future client timestamp instead of `request.time` -> `PERMISSION_DENIED`.
11. **Immortal Field Mutation**: Updating `ownerId`, `pageId`, `date`, or `createdAt` on an existing `dailyReports` doc -> `PERMISSION_DENIED`.
12. **Blanket List Scraping**: Querying `/dailyReports` without `where('ownerId', '==', uid)` -> `PERMISSION_DENIED` (`existing().ownerId == request.auth.uid`).

## 3. Red Team Audit Summary
- **Shadow Update Test**: Passed — both `create` (`hasOnly`) and `update` (`affectedKeys().hasOnly`) reject unexpected fields.
- **Email Spoofing Test**: Passed — all writes require `request.auth.token.email_verified == true`.
- **PII Isolation Test**: Passed — no PII collection exposed; all reads (`get` and `list`) require `existing().ownerId == request.auth.uid`.
- **Query Trust Test**: Passed — `allow list` explicitly validates `existing().ownerId == request.auth.uid`.
- **Conflict Report**: Zero logic leaks found.
