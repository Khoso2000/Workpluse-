# WorkPulse — Setup, Security Testing & Production Cloud Run Deployment Guide

## 1. Architecture Overview
- **Frontend**: React 19, TypeScript, Tailwind CSS v4 (light/dark themes, RTL-ready Urdu architecture), Progressive Web App (`vite-plugin-pwa`), `jspdf` PKR payslip & summary PDF exports, Firebase Cloud Messaging (`firebase/messaging`).
- **Backend**: Node.js + Express (`server.ts` + `server/`) on port `3000`, using `firebase-admin` (Auth + Firestore + FCM) with strict server-side RBAC, transactional financial ledgers, dynamic approval chains, and Meta WhatsApp Cloud API OTP & webhook integration.
- **Database & Storage**: Cloud Firestore (`firebase-blueprint.json`, `firestore.rules`, `firestore.indexes.json`) and Cloud Storage (`storage.rules`) enforcing `/tenants/{tenantId}/...` multi-tenant isolation and deny-by-default rules.
- **Regional Defaults**: `Asia/Karachi` (UTC+05:00), `PKR` currency, English UI with Urdu (`ur`) localization structure.

---

## 2. Production Secrets & Secret Manager Setup
Never store private credentials in source files or client-side `VITE_*` variables. Provision these secrets in Google Cloud Secret Manager and mount them into Cloud Run:

1. **Meta WhatsApp Cloud API & OTP Secrets**:
   - `WHATSAPP_CLOUD_API_TOKEN` — Permanent System User access token from Meta Business Manager
   - `WHATSAPP_PHONE_NUMBER_ID` — Meta WhatsApp Phone Number ID
   - `WHATSAPP_BUSINESS_ACCOUNT_ID` — Meta WhatsApp Business Account ID
   - `WHATSAPP_OTP_TEMPLATE_NAME` — Approved Meta `AUTHENTICATION` template name (default: `workpulse_login_otp`)
   - `WHATSAPP_NOTIFICATION_TEMPLATE_NAME` — Approved Meta alert template name (default: `workpulse_alert`)
   - `WHATSAPP_WEBHOOK_VERIFY_TOKEN` — Random secret token configured in Meta Webhooks settings
   - `WHATSAPP_APP_SECRET` — Meta App Secret used to verify `X-Hub-Signature-256` webhook payloads
   - `OTP_PEPPER_SECRET` — 32+ byte random HMAC pepper (`openssl rand -hex 32`)

2. **Browser Push & CORS Variables**:
   - `CORS_ALLOWED_ORIGINS` — Comma-separated HTTPS origin allowlist (e.g., `https://workpulse.example.com`)
   - `VITE_FIREBASE_VAPID_KEY` — Public Web Push certificate key from Firebase Console -> Project Settings -> Cloud Messaging (injected at `vite build` time)

3. **Create Secrets in Google Cloud Secret Manager**:
```bash
for SECRET in \
  WHATSAPP_CLOUD_API_TOKEN \
  WHATSAPP_PHONE_NUMBER_ID \
  WHATSAPP_BUSINESS_ACCOUNT_ID \
  WHATSAPP_OTP_TEMPLATE_NAME \
  WHATSAPP_WEBHOOK_VERIFY_TOKEN \
  WHATSAPP_APP_SECRET \
  OTP_PEPPER_SECRET; do
  gcloud secrets create "$SECRET" --replication-policy="automatic"
  # Add secret version securely via stdin:
  # printf '%s' "<VALUE>" | gcloud secrets versions add "$SECRET" --data-file=-
done
```

4. **Cloud Run Runtime Service Account IAM Roles**:
   - `roles/datastore.user` (Firestore read/write)
   - `roles/firebaseauth.admin` (Custom Token minting, token revocation & user management)
   - `roles/iam.serviceAccountTokenCreator` (Firebase Custom Token signing)
   - `roles/secretmanager.secretAccessor` (Access Secret Manager secrets)

---

## 3. Meta WhatsApp Cloud API Webhook Setup
1. In **Meta for Developers -> WhatsApp -> Configuration -> Webhook**:
   - **Callback URL**: `https://<YOUR_CLOUD_RUN_DOMAIN>/api/v1/webhooks/whatsapp`
   - **Verify Token**: Exact value stored in `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
2. Click **Verify and Save** (`GET /api/v1/webhooks/whatsapp` verifies `hub.mode=subscribe` & `hub.verify_token` using `crypto.timingSafeEqual`).
3. Subscribe to the **`messages`** webhook field so Meta delivers message status transitions (`sent`, `delivered`, `read`, `failed`).
4. `POST /api/v1/webhooks/whatsapp` validates `X-Hub-Signature-256` against the raw request body using `WHATSAPP_APP_SECRET` before updating server-only `/whatsappDeliveries/{messageId}` records.

---

## 4. Deploy Firestore Rules, Composite Indexes & Storage Rules
```bash
# 1. Deploy Firestore security rules
firebase deploy --only firestore:rules

# 2. Deploy Firestore composite indexes
firebase deploy --only firestore:indexes

# 3. Deploy Firebase Cloud Storage rules
firebase deploy --only storage
```

---

## 5. Firestore Daily Backups & Point-in-Time Recovery (PITR)
Enable 7-day Point-in-Time Recovery and automated daily backups on your production Firestore database (`ai-studio-8efe1ebc-d40d-4f6f-a06e-eda3efe64e59`):

```bash
# Enable Point-in-Time Recovery (PITR)
gcloud firestore databases update \
  --database="ai-studio-8efe1ebc-d40d-4f6f-a06e-eda3efe64e59" \
  --enable-pitr

# Create daily scheduled backup (14-day retention)
gcloud firestore backups schedules create \
  --database="ai-studio-8efe1ebc-d40d-4f6f-a06e-eda3efe64e59" \
  --recurrence=daily \
  --retention=14d
```

---

## 6. Automated Testing & Emulator Verification
WorkPulse includes automated Firestore Security Rules tests (`firestore.rules.test.ts`) and end-to-end backend integration tests (`tests/workpulse.integration.test.ts`) running against live Firebase Auth & Firestore Emulators (no production auth bypass):

```bash
npm run lint              # TypeScript type-checking
npm run lint:rules        # ESLint Firebase security rules audit
npm run test:rules        # 16 Firestore Security Rules tests (Emulator)
npm run test:integration  # Auth, RBAC, Provisioning, Payroll, PF, Webhooks & Workflows (Emulator)
npm run build             # Production Vite bundle -> dist/
```

---

## 7. Production Deployment (Google Cloud Run)
```bash
# Build frontend assets (pass VITE_FIREBASE_VAPID_KEY if using browser push)
npm run build

# Deploy to Cloud Run (port 3000)
gcloud run deploy workpulse-saas \
  --source . \
  --region asia-northeast1 \
  --platform managed \
  --port 3000 \
  --allow-unauthenticated \
  --set-env-vars="NODE_ENV=production,CORS_ALLOWED_ORIGINS=https://your-domain.run.app,FIRESTORE_DATABASE_ID=ai-studio-8efe1ebc-d40d-4f6f-a06e-eda3efe64e59" \
  --set-secrets="WHATSAPP_CLOUD_API_TOKEN=WHATSAPP_CLOUD_API_TOKEN:latest,WHATSAPP_PHONE_NUMBER_ID=WHATSAPP_PHONE_NUMBER_ID:latest,WHATSAPP_BUSINESS_ACCOUNT_ID=WHATSAPP_BUSINESS_ACCOUNT_ID:latest,WHATSAPP_OTP_TEMPLATE_NAME=WHATSAPP_OTP_TEMPLATE_NAME:latest,WHATSAPP_WEBHOOK_VERIFY_TOKEN=WHATSAPP_WEBHOOK_VERIFY_TOKEN:latest,WHATSAPP_APP_SECRET=WHATSAPP_APP_SECRET:latest,OTP_PEPPER_SECRET=OTP_PEPPER_SECRET:latest"
```
