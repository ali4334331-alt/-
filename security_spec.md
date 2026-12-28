# Security Specification (`security_spec.md`)

## 1. Data Invariants
1. A `UserProfile` document at `/users/{userId}` belongs strictly to `userId` and contains private PII (`email`, `teacherPhone`). No other user can read, list, create, update, or delete it.
2. A `TeacherDirectoryEntry` at `/teachers/{teacherId}` is keyed strictly by normalized phone digits (`^[0-9]{10,15}$`), stores no email or private PII, and can only be created, updated, or deleted by `ownerUid == request.auth.uid`. Blanket listing is forbidden.
3. A `HomeworkSubmission` at `/submissions/{submissionId}` must be created with `studentUid == request.auth.uid`, `status == 'pending_review'`, valid normalized `teacherPhone`, bounded `questions` array (`<= 25` items), and server timestamps (`createdAt == request.time`, `updatedAt == request.time`).
4. Only the submitting student or the matching teacher (via `teacherUid == request.auth.uid` or verified `users/{uid}.teacherPhone == teacherPhone`) can read or list a submission.
5. Only the matching teacher can transition `status` to `'verified'` or `'needs_revision'`, adjust `score`/`percentage`/`gradeLabel`, and write `teacherNote`. Students cannot verify their own homework.
6. Once a submission reaches terminal status `'verified'`, it cannot be modified further or deleted.
7. All writes require verified Google authentication (`request.auth != null && request.auth.token.email_verified == true`).
8. All document IDs are validated against `^[a-zA-Z0-9_\-]+$` (max 128 chars) or `^[0-9]{10,15}$` for teacher phones.

## 2. The "Dirty Dozen" Attack Payloads
1. **Identity Spoofing on Submission Create**: `{ studentUid: "victim_uid", ... }` -> DENIED (`studentUid == request.auth.uid` fails).
2. **Self-Verification on Create**: `{ status: "verified", ... }` -> DENIED (`status == 'pending_review'` fails).
3. **Shadow / Ghost Field Injection**: `{ ..., isAdmin: true }` -> DENIED (`hasOnly` rejects unknown keys).
4. **Student Verifies Own Submission on Update**: student sends `{ status: "verified", score: 100 }` -> DENIED (teacher check fails).
5. **Teacher Reassigns Ownership**: teacher sends `{ studentUid: "other_uid", teacherPhone: "201000000000" }` -> DENIED (`affectedKeys().hasOnly` rejects immutable fields).
6. **Mutating Verified Terminal State**: teacher sends `{ score: 50, teacherNote: "late change" }` when `existing().status == 'verified'` -> DENIED (terminal lock fails).
7. **Unverified Email Spoofing**: `request.auth.token.email_verified == false` -> DENIED (`isVerifiedUser()` fails).
8. **Blanket User Profile Read / PII Leak**: User B reads `/users/userA` or lists `/users` -> DENIED.
9. **Blanket Teacher Directory Scrape**: User lists `/teachers` -> DENIED (`allow list: if false`).
10. **ID Poisoning**: Creating `/submissions/../../bad$id` or 200-char ID -> DENIED (`isValidId` fails).
11. **Oversized Array / Denial of Wallet**: Sending `questions` with 50 items or `overallFeedback` of 50KB -> DENIED (`size()` bounds fail).
12. **Forged Client Timestamp**: Sending `createdAt` in the past instead of `serverTimestamp()` -> DENIED (`createdAt == request.time` fails).
