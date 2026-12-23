# Security Specification (Phase 0 — Payload-First TDD)

## 1. Data Invariants

1. **Users (`/users/{userId}`)**: A user can only read their own profile (`isOwner`) unless `isAdmin()`. Users cannot self-assign `role: "admin"` during creation or escalate their `role` on update. Only `khokonh819@gmail.com` with `email_verified == true` is bootstrapped as admin.
2. **Leads (`/leads/{leadId}`)**: Public visitors on `/book-appointment` may create a lead only with `status: "New"`, `followUpOptOut: false`, valid email/phone/string lengths, `leadId == {leadId}`, and `createdAt == request.time`. Public visitors can never read, list, update, or delete leads (zero PII leakage).
3. **Appointments (`/appointments/{appointmentId}`)**: Every appointment must reference an existing or atomically created parent lead (`exists` or `existsAfter`). Public intake appointments must have `status: "Requested"`, `bookingConfirmed: false`, and `calendarEventId: ""`. An appointment can only have `bookingConfirmed: true` if `calendarEventId` is non-empty.
4. **Conversations (`/conversations/{conversationId}`)**: Conversation messages array is strictly bounded (`<= 40` items). Public visitors may create a conversation record, while reading, listing, and updating require `isStaff()`.
5. **Follow-ups (`/followups/{followupId}`)**: Only `isStaff()` may read, list, create, or update follow-ups. Every follow-up must link to an existing lead. Only `isAdmin()` may delete.
6. **Automation Logs (`/automationLogs/{executionId}`)**: Public intake may log a webhook execution attempt with bounded fields and `createdAt == request.time`. Reading and listing logs require `isStaff()`.
7. **Settings (`/settings/public` & `/settings/business`)**: Public visitors may `get` only `/settings/public` (non-PII catalog, hours, FAQs, policies). `/settings/business` requires `isStaff()` to read and `isAdmin()` to update.

## 2. The "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)

1. **Self-Admin Escalation**: Unprivileged user creates `/users/{uid}` with `role: "admin"` and non-bootstrapped email.
2. **Role Tampering on Update**: Staff user updates their own `/users/{uid}` changing `role` from `"staff"` to `"admin"`.
3. **Email Spoofing Attack**: Request claims `email: "khokonh819@gmail.com"` with `email_verified: false` reading `/leads`.
4. **Public Lead PII Read**: Unauthenticated visitor executes `get` or `list` on `/leads`.
5. **Forged Booked Lead Intake**: Unauthenticated visitor creates `/leads/lead_1` with `status: "Booked"`.
6. **Shadow Field Injection**: Visitor creates `/leads/lead_2` with extra ghost field `isVerified: true`.
7. **Orphaned Appointment**: Visitor creates `/appointments/appt_1` referencing non-existent `leadId: "missing_lead"`.
8. **Fake Calendar Confirmation**: Visitor creates `/appointments/appt_2` with `bookingConfirmed: true` and `calendarEventId: ""`.
9. **ID Poisoning**: Visitor creates `/leads/${'a'.repeat(200)}` exceeding `isValidId` 128-char boundary.
10. **Timestamp Spoofing**: Visitor creates `/leads/lead_3` with forged `createdAt` timestamp instead of `request.time`.
11. **Unbounded Message Array**: Visitor creates `/conversations/conv_1` with 100 items in `messages`.
12. **Private Settings Leak**: Unauthenticated visitor attempts `get` on `/settings/business` or `list` on `/settings`.
