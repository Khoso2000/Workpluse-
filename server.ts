import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { getEnvironmentDiagnostics, serverConfig } from './server/config/env.ts';
import {
  apiRateLimiter,
  attachRequestId,
  enforceHttpsInProduction,
  securityHeaders,
  strictCorsMiddleware,
} from './server/middleware/security.ts';
import { healthRouter } from './server/routes/health.ts';
import { architectureRouter } from './server/routes/architecture.ts';
import { authRouter } from './server/routes/auth.ts';
import { platformRouter } from './server/routes/platform.ts';
import { orgRouter } from './server/routes/org.ts';
import { attendanceRouter } from './server/routes/attendance.ts';
import { leaveRouter } from './server/routes/leave.ts';
import { pfRouter } from './server/routes/pf.ts';
import { payrollRouter } from './server/routes/payroll.ts';
import { operationsRouter } from './server/routes/operations.ts';
import { webhooksRouter } from './server/routes/webhooks.ts';

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(enforceHttpsInProduction);
  app.use(securityHeaders);
  app.use(attachRequestId);
  app.use(strictCorsMiddleware);

  // Mount Meta WhatsApp Cloud API webhook before express.json() so raw HMAC signature verification sees exact body bytes
  app.use('/api/v1/webhooks', webhooksRouter);

  app.use(express.json({ limit: '1mb' }));
  app.use('/api/v1', apiRateLimiter);

  app.use('/api/v1/health', healthRouter);
  app.use('/api/v1/architecture', architectureRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/platform', platformRouter);
  app.use('/api/v1/org', orgRouter);
  app.use('/api/v1/attendance', attendanceRouter);
  app.use('/api/v1/leave', leaveRouter);
  app.use('/api/v1/pf', pfRouter);
  app.use('/api/v1/payroll', payrollRouter);
  app.use('/api/v1/ops', operationsRouter);

  app.use('/api/*', (_req, res) => {
    res.status(404).json({
      error: 'NOT_FOUND',
      message: 'API endpoint not found.',
    });
  });

  if (serverConfig.nodeEnv !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: hmrDisabled ? false : { server: httpServer },
        hmr: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });

    if (hmrDisabled) {
      const noHmrClientJs = `import "/node_modules/vite/dist/client/env.mjs";
const sheetsMap = new Map();
function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
const dataMap = new Map();
function createHotContext(ownerPath) {
  if (!dataMap.has(ownerPath)) dataMap.set(ownerPath, {});
  return {
    get data() { return dataMap.get(ownerPath); },
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? "&" + search.slice(1) : ""}\${hash || ""}\`;
}
class ErrorOverlay extends HTMLElement {}
export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`;
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(noHmrClientJs);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output missing. Run npm run build.');
      }
    });
  }

  const diag = getEnvironmentDiagnostics();
  httpServer.listen(serverConfig.port, '0.0.0.0', () => {
    console.log(
      `WorkPulse server listening on http://0.0.0.0:${serverConfig.port} (${serverConfig.timezone}) | env=${diag.nodeEnv} | whatsappReady=${diag.readyForLiveWhatsAppOtp}`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start WorkPulse server:', err);
  process.exit(1);
});
