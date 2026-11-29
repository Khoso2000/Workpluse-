# Security Summary

**Reviewed Files**: 22
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Department Manager PII & Salary Exposure | `server/routes/org.ts` | 183 | `GET /api/v1/org/employees` returned `basicSalaryPkr`, `houseAllowancePkr`, `medicalAllowancePkr`, `cnicMasked`, and `phoneMasked` to Department Managers. | High | Fixed | Stripped all compensation, CNIC, and phone fields before sending team employee records to `department_manager` actors. |
| Cross-Tenant File Path Traversal | `server/routes/org.ts` | 530 | `POST /api/v1/org/files` stored client-supplied `storagePath` without verifying tenant prefix or blocking `..` traversal, and allowed non-admins to tag `company_doc`. | High | Fixed | Enforced `tenants/${tenantId}/` prefix confinement, rejected `..` segments, and restricted `company_doc` uploads to `super_admin` and `hr_admin`. |
| Unvalidated Role & Document ID Parameters | `server/routes/org.ts` | 97 | Route `:departmentId`, `:employeeId`, and `role` inputs were passed to Firestore lookups or writes without strict validation. | Medium | Fixed | Added `isValidDocId()` checks on route IDs across `org.ts`, `attendance.ts`, and `operations.ts`, plus strict `VALID_COMPANY_ROLES` validation on employee create/update. |
| Unrevoked Sessions on Deactivation | `server/routes/org.ts` | 471 | Deactivating an employee updated Firestore status without immediately invalidating existing Firebase Auth refresh tokens. | Medium | Fixed | Added `getAdminAuth().revokeRefreshTokens(existing.uid)` whenever an employee is set to `inactive`, paired with `verifyIdToken(token, true)` revocation checks. |
| Broad Approval Visibility for Managers | `server/routes/operations.ts` | 577 | `GET /api/v1/ops/approvals` and `PATCH /approvals/:requestId/decision` needed strict department scoping for `department_manager` actors. | Medium | Fixed | Filtered approval listings and enforced `FORBIDDEN_OTHER_DEPARTMENT` checks on cross-department approval decisions. |
| Missing Server-Only Webhook Delivery Rules | `firestore.rules` | 157 | `whatsappDeliveries` and `notificationPreferences` needed explicit deny-by-default and self-scoped Firestore security rules. | Medium | Fixed | Set `whatsappDeliveries` to `allow read, write: if false` (server-only) and constrained `notificationPreferences/{uid}` to active tenant owners with schema validation. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| WhatsApp OTP & HMAC Pepper | `server/services/whatsappOtp.ts` | Generates 6-digit OTPs via `crypto.randomInt`, stores HMAC-SHA256 hashes (never plaintext), enforces 5-minute expiry, 60s resend cooldown, 5-attempt lockouts, and constant-time comparison. Fails closed (`503`) if Meta credentials are missing. |
| Meta Webhook Verification | `server/routes/webhooks.ts` | Uses `crypto.timingSafeEqual` for `GET` hub challenge verification and validates `X-Hub-Signature-256` against raw request bytes (`express.raw`) using `WHATSAPP_APP_SECRET`. |
| Multi-Tenant RBAC & Subscription Enforcement | `server/middleware/auth.ts` | Verifies Firebase ID tokens with revocation checking (`verifyIdToken(token, true)`), resolves role/tenant solely from Firestore `members` docs, and blocks expired tenants past grace period (`403 FORBIDDEN_TENANT_SUBSCRIPTION_EXPIRED`). |
| Firestore Rules & Emulator Enforcement | `firestore.rules` | Global deny-by-default fallback, strict `isActiveMember(tenantId)` and role helpers, immutable server-only `pfLedger` / `payslips` / `whatsappDeliveries` / `otpChallenges`, verified by 16/16 passing emulator rules tests. |
| Dependency Security Audit | `package.json` / `bun.lock` | `bun audit` reported 0 direct app secret/injection issues and 4 transitive advisories inside SDK/build tooling (`@grpc/grpc-js` under `firebase`/`firebase-admin`, and `glob`/`minimatch` under `eslint`/`vite-plugin-pwa`/`@firebase/eslint-plugin-security-rules`); tracked for upstream SDK updates. |

---

## PoC Verification

### 1. Department Manager Compensation & Identity Field Redaction
#### Summary
| Field | Value |
|---|---|
| Issue Type | Sensitive Field Exposure (Compensation & CNIC) |
| Impact | High |
| Affected File | `server/routes/org.ts:183` |
| Test Scenario | Authenticated `department_manager` (`Bilal Qureshi`) calls `GET /api/v1/org/employees` to list Engineering team members. |

#### How It Was Fixed
Before returning employee objects from `GET /api/v1/org/employees`, the handler checks `actor.role === 'department_manager'` and destructures away `basicSalaryPkr`, `houseAllowancePkr`, `medicalAllowancePkr`, `cnicMasked`, and `phoneMasked`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request with `department_manager` bearer token hits `GET /api/v1/org/employees` | `requireAuth` resolves `actor.role = 'department_manager'` and `actor.departmentId` from Firestore |
| 2 | Firestore query at `server/routes/org.ts:175` filters employees to `actor.departmentId` | Only same-department team members are fetched |
| 3 | Response mapper at `server/routes/org.ts:183-193` strips salary, allowances, CNIC, and phone fields | Verified in integration test #4 (`expect(row.basicSalaryPkr).toBeUndefined()`, etc.) — **Handled Safely** |

#### Conclusion
**Fix Verified** - Department managers can manage their direct team without accessing confidential salary packages, CNIC numbers, or phone numbers.

---

### 2. Cross-Tenant Document Storage Path Confinement
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Tenant Storage Path Traversal |
| Impact | High |
| Affected File | `server/routes/org.ts:530` |
| Test Scenario | Tenant A employee submits `POST /api/v1/org/files` with `{ category: "resume", fileName: "cv.pdf", storagePath: "tenants/<tenantBId>/secret.pdf" }`. |

#### How It Was Fixed
Added strict path prefix validation requiring `storagePath` to begin with `tenants/${tenantId}/` and rejecting any `..` directory traversal segments, alongside role checks restricting `company_doc` metadata creation to `super_admin` and `hr_admin`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request arrives at `POST /api/v1/org/files` (`server/routes/org.ts:507`) | Authenticated `actor.tenantId` is resolved from Tenant A |
| 2 | Prefix and traversal check runs at `server/routes/org.ts:529-536` | `!normalizedPath.startsWith('tenants/' + tenantId + '/')` evaluates true |
| 3 | Handler aborts before Firestore write | Returns HTTP `400 INVALID_STORAGE_PATH` (verified in integration test #4) — **Handled Safely** |

#### Conclusion
**Fix Verified** - Authenticated users cannot register or reference Cloud Storage paths belonging to another tenant or parent directories.

---

### 3. Server-Only WhatsApp Delivery Logs & Self-Scoped Notification Preferences
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Firestore Collection Rules |
| Impact | Medium |
| Affected File | `firestore.rules:157` & `firestore.rules:452` |
| Test Scenario | Client SDK attempts to read/list `/whatsappDeliveries` as Platform Owner or Tenant Employee, or read/modify another employee's `/notificationPreferences/{uid}`. |

#### How It Was Fixed
Added `allow read, write: if false;` on `/whatsappDeliveries/{deliveryId}` and added schema-validated self-only rules (`request.auth.uid == uid` + `isActiveMember(tenantId)`) on `/tenants/{tenantId}/notificationPreferences/{uid}`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Client requests `getDocs(collection(ownerDb, 'whatsappDeliveries'))` or cross-user `notificationPreferences` update | Firestore Security Rules evaluate path match |
| 2 | Rules at `firestore.rules:157-159` and `firestore.rules:452-469` execute | Denied (`PERMISSION_DENIED`) for all non-owners / all clients on `whatsappDeliveries` |
| 3 | Rules deployed and verified | `npm run lint:rules` exited `0`; `npm run test:rules` passed 16/16 tests — **Handled Safely** |

#### Conclusion
**Fix Verified** - Provider message delivery records stay strictly backend-only and user notification preferences cannot be read or altered by other tenant members.
