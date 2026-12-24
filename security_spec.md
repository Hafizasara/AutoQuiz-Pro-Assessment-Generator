# AutoQuiz Pro Firestore Security Specification

## 1. Data Invariants
1. **Default-Deny Catch-All**: Every undefined collection path returns `PERMISSION_DENIED`.
2. **Email Verification Gate**: All authenticated writes require `request.auth.token.email_verified == true`.
3. **Tenant Isolation**: Users belonging to University A can never read or write subcollections under `/universities/{uniB}` unless they are an active verified Super Admin.
4. **University Admin Hard Cap (Max 5)**: A University document maintains `activeAdminCount` (`<= 5`). Creating an active `university_admin` updates `activeAdminCount` atomically in a transaction/batch and fails if `activeAdminCount > 5`.
5. **No Self-Assigned Privileged Roles**: A user registering their own `/users/{uid}` document can only set `role: 'student'` and `status: 'pending'`, never `super_admin` or `university_admin`.
6. **Private Lecture Material Isolation**: Lecture materials with `visibility == 'private'` cannot be read by Students; Students may only read materials where `visibility == 'shared'`.
7. **Subscription Entitlements**: Plan 1 (`plan_management`) does not expose Study Hub or AI Assessment features; Plan 2 (`plan_study_hub`) unlocks Study Hub; Plan 3 (`plan_all_inclusive`) unlocks Study Hub + Teacher AI Assessment Suite.
8. **Immutable Ownership & Temporal Integrity**: `createdAt` must equal `request.time` on creation and never change on update. `studentUid` / `uploadedByUid` / `createdByUid` must equal `request.auth.uid` on create and remain immutable.

## 2. The "Dirty Dozen" Adversarial Payloads
1. Unverified email attempting to create a university (`email_verified: false`). -> `PERMISSION_DENIED`
2. Student trying to create `/users/{uid}` with `role: "super_admin"`. -> `PERMISSION_DENIED`
3. Student trying to update their own `/users/{uid}` `role` to `"university_admin"`. -> `PERMISSION_DENIED`
4. University Admin A trying to read `/universities/uni_b/materials/mat_1`. -> `PERMISSION_DENIED`
5. Student trying to read a `LectureMaterial` where `visibility == "private"`. -> `PERMISSION_DENIED`
6. University Admin trying to increment `activeAdminCount` to `6`. -> `PERMISSION_DENIED`
7. Shadow Update injecting `isSuperAdmin: true` into a `CourseModule` update. -> `PERMISSION_DENIED`
8. Spoofed `uploadedByUid` on `LectureMaterial` create (`uploadedByUid != request.auth.uid`). -> `PERMISSION_DENIED`
9. Client forging `createdAt` timestamp in the past on `QuizAttempt`. -> `PERMISSION_DENIED`
10. Document ID poisoning (`1500`-char string ID on `/universities/{id}`). -> `PERMISSION_DENIED`
11. Student deleting an immutable `AuditLog` or `BillingTransaction`. -> `PERMISSION_DENIED`
12. Cross-tenant `allow list` scraping `/users` without owning/admin scope. -> `PERMISSION_DENIED`
