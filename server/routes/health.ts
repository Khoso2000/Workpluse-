import { Router } from 'express';
import { getEnvironmentDiagnostics, serverConfig } from '../config/env.ts';
import { getAdminBoundaryStatus } from '../services/firebaseAdmin.ts';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  const now = new Date();
  const karachiFormatted = new Intl.DateTimeFormat('en-PK', {
    timeZone: serverConfig.timezone,
    dateStyle: 'medium',
    timeStyle: 'medium',
    hour12: true,
  }).format(now);

  const envDiag = getEnvironmentDiagnostics();

  res.json({
    status: 'ok',
    service: 'workpulse-api',
    phase: 6,
    timezone: serverConfig.timezone,
    serverTimeKarachi: karachiFormatted,
    serverIsoUtc: now.toISOString(),
    currency: serverConfig.currency,
    integrations: {
      firebaseProjectConfigured: Boolean(serverConfig.firebase.projectId),
      firestoreDatabaseId: serverConfig.firebase.firestoreDatabaseId,
      whatsappCloudApiConfigured:
        serverConfig.whatsapp.tokenConfigured && serverConfig.whatsapp.phoneNumberIdConfigured,
      whatsappBusinessAccountConfigured: serverConfig.whatsapp.businessAccountIdConfigured,
      whatsappWebhookConfigured: serverConfig.whatsapp.webhookVerifyTokenConfigured,
      otpPepperConfigured: serverConfig.otp.pepperConfigured,
      storageBucketConfigured: Boolean(serverConfig.firebase.storageBucket),
      emulatorMode: serverConfig.isEmulatorMode,
      missingProductionSecrets: envDiag.missingProductionSecrets,
      adminSdkBoundary: getAdminBoundaryStatus(),
    },
  });
});
