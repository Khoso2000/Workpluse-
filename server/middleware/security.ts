import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { serverConfig } from '../config/env.ts';

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

export function isValidDocId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=()');
  if (serverConfig.nodeEnv === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

export function enforceHttpsInProduction(req: Request, res: Response, next: NextFunction): void {
  if (serverConfig.nodeEnv !== 'production') {
    next();
    return;
  }
  if (req.path === '/api/v1/health') {
    next();
    return;
  }
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'http') {
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    if (typeof host === 'string' && host.length > 0) {
      res.redirect(301, `https://${host}${req.originalUrl}`);
      return;
    }
  }
  next();
}

export function strictCorsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  res.setHeader('Vary', 'Origin');

  if (!origin || typeof origin !== 'string') {
    next();
    return;
  }

  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const sameHostOrigins =
    typeof host === 'string' && host.length > 0
      ? [`https://${host}`, `http://${host}`]
      : [];

  const isLocalDev =
    serverConfig.nodeEnv !== 'production' &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);

  const isAllowed =
    serverConfig.allowedOrigins.includes(origin) ||
    sameHostOrigins.includes(origin) ||
    isLocalDev;

  if (!isAllowed) {
    res.status(403).json({
      error: 'CORS_ORIGIN_DENIED',
      message: 'Origin is not permitted by WorkPulse CORS policy.',
    });
    return;
  }

  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type,X-Requested-With');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}

export function attachRequestId(_req: Request, res: Response, next: NextFunction): void {
  const id = crypto.randomUUID();
  res.locals.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}

export function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      typeof forwarded === 'string'
        ? forwarded.split(',')[0].trim()
        : req.socket.remoteAddress || 'unknown';
    const key = `${req.baseUrl}${req.path}:${clientIp}`;
    const now = Date.now();
    const existing = rateBuckets.get(key);

    if (rateBuckets.size > 10_000) {
      for (const [k, b] of rateBuckets.entries()) {
        if (b.resetAt <= now) rateBuckets.delete(k);
      }
    }

    if (!existing || existing.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please wait before retrying.',
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }

    existing.count += 1;
    next();
  };
}

export const apiRateLimiter = createRateLimiter(120, 60_000);
