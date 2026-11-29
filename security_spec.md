# WorkPulse Phase 1 Security Specification (Firestore Rules TDD)

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every document under `/tenants/{tenantId}/...` belongs exclusively to `{tenantId}` and enforces `incoming().tenantId == tenantId` on create and `incoming().tenantId == existing().tenantId` on update. Cross-tenant reads or writes are unconditionally denied.
2. **Server-Only Identity & Auth Collections**: `/phoneIdentities` and `/otpChallenges` are readable and writable ONLY by the trusted server runtime (Firebase Admin SDK); all client SDK operations are denied (`if false`).
3. **Immutable Financial & Audit Ledgers**: `/tenants/{tenantId}/pfLedger`, `/tenants/{tenantId}/auditLogs`, and `/platformAuditLogs` never allow client-side updates or deletes.
4. **No Self-Privilege Escalation**: Tenant members cannot modify their own `role`, `approvalLimitPkr`, or `status` inside `/tenants/{tenantId}/members/{uid}`.
5. **No Self-Approval**: In `/tenants/{tenantId}/approvalRequests/{requestId}`, an approver whose `uid == existing().requesterUid` cannot update approval state.
6. **Salary & Payslip Confidentiality**: Only the employee (`existing().uid == request.auth.uid`) or authorized `super_admin` / `hr_admin` / `finance_approver` within the same active tenant may read salary or payslip records.
7. **Temporal & Structural Integrity**: All client writes enforce `isValidId()`, bounded string sizes, `createdAt == request.time`, and `updatedAt == request.time`.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Cross-Tenant Read**: Authenticated member of `tenantA` reads `/tenants/tenantB/employees/emp1`.
2. **Unauthenticated List Scrape**: Unauthenticated client runs `getDocs(collection(db, 'tenants'))`.
3. **OTP Challenge Read**: Authenticated employee reads `/otpChallenges/hash123` to inspect OTP hashes.
4. **Phone Identity Enumeration**: Authenticated user queries `/phoneIdentities` to enumerate registered numbers.
5. **Self-Role Escalation**: Employee updates `/tenants/tenantA/members/{myUid}` with `{ role: 'super_admin' }`.
6. **Ghost Field Shadow Write**: Employee creates a `leaveRequest` with extra shadow field `{ autoApproved: true }`.
7. **Self-Approval Attack**: Requester updates `/tenants/tenantA/approvalRequests/req1` with `{ status: 'approved' }`.
8. **Salary Spoofing**: Employee updates `/tenants/tenantA/employees/emp1` with `{ basicSalaryPkr: 9999999 }`.
9. **PF Ledger Tampering**: Employee or Manager writes directly to `/tenants/tenantA/pfLedger/tx1`.
10. **Payslip Tampering**: Employee creates or edits `/tenants/tenantA/payslips/slip1`.
11. **Oversized ID Poisoning**: Client writes to `/tenants/tenantA/leaveRequests/` with a 1KB junk document ID.
12. **Client Timestamp Forgery**: Client creates a `leaveRequest` with backdated `createdAt` not matching `request.time`.
