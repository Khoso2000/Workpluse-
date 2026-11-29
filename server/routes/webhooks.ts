import crypto from 'node:crypto';
import express, { Router } from 'express';
import { serverConfig } from '../config/env.ts';
import { createRateLimiter } from '../middleware/security.ts';
import { processMetaWebhookStatuses, verifyMetaWebhookSignature } from '../services/whatsappOtp.ts';

export const webhooksRouter = Router();

const webhookLimiter = createRateLimiter(180, 60_000);

webhooksRouter.get('/whatsapp', webhookLimiter, (req, res) => {
  if (!serverConfig.whatsapp.webhookVerifyTokenConfigured) {
    res.status(503).json({
      error: 'WEBHOOK_VERIFY_TOKEN_PENDING',
      message: 'WHATSAPP_WEBHOOK_VERIFY_TOKEN is not configured yet.',
    });
    return;
  }

  const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : '';
  const token = typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : '';
  const challenge = typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';

  const expectedBuf = Buffer.from(serverConfig.whatsapp.webhookVerifyToken, 'utf8');
  const providedBuf = Buffer.from(token, 'utf8');
  const matches =
    mode === 'subscribe' &&
    expectedBuf.length > 0 &&
    expectedBuf.length === providedBuf.length &&
    crypto.timingSafeEqual(expectedBuf, providedBuf);

  if (!matches || !challenge) {
    res.status(403).json({ error: 'WEBHOOK_VERIFICATION_FAILED', message: 'Invalid Meta webhook verification token.' });
    return;
  }

  res.status(200).type('text/plain').send(challenge);
});

webhooksRouter.post(
  '/whatsapp',
  webhookLimiter,
  express.raw({ type: 'application/json', limit: '512kb' }),
  async (req, res) => {
    const rawBuffer = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}), 'utf8');

    const signature = typeof req.headers['x-hub-signature-256'] === 'string'
      ? req.headers['x-hub-signature-256']
      : undefined;

    if (!verifyMetaWebhookSignature(rawBuffer, signature)) {
      res.status(403).json({ error: 'INVALID_WEBHOOK_SIGNATURE', message: 'Meta X-Hub-Signature-256 check failed.' });
      return;
    }

    try {
      const parsed = JSON.parse(rawBuffer.toString('utf8'));
      const updatedCount = await processMetaWebhookStatuses(parsed);
      res.status(200).json({ ok: true, processedStatuses: updatedCount });
    } catch {
      res.status(400).json({ error: 'INVALID_WEBHOOK_PAYLOAD', message: 'Malformed webhook JSON payload.' });
    }
  }
);
