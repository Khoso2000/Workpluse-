import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { PHASE_ROADMAP, RBAC_MATRIX, SUBSCRIPTION_TIERS } from '../types/domain.ts';

export const architectureRouter = Router();

interface BlueprintFile {
  entities?: Record<string, { title?: string; description?: string; required?: string[] }>;
  firestore?: Record<string, { schema?: { $ref?: string } | string; description?: string }>;
}

architectureRouter.get('/overview', (_req, res) => {
  const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
  let collections: Array<{
    path: string;
    scope: 'platform' | 'tenant';
    entity: string;
    description: string;
  }> = [];

  if (fs.existsSync(blueprintPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as BlueprintFile;
      const firestoreMap = parsed.firestore || {};
      collections = Object.entries(firestoreMap).map(([colPath, def]) => {
        const ref = typeof def.schema === 'string' ? def.schema : def.schema?.$ref || '';
        const entity = ref.replace('#/entities/', '');
        return {
          path: colPath,
          scope: colPath.startsWith('/tenants/{tenantId}/') || colPath === '/tenants/{tenantId}'
            ? 'tenant'
            : 'platform',
          entity,
          description: def.description || '',
        };
      });
    } catch {
      collections = [];
    }
  }

  res.json({
    phase: 1,
    timezone: 'Asia/Karachi',
    currency: 'PKR',
    totalCollections: collections.length,
    platformCollectionsCount: collections.filter((c) => c.scope === 'platform').length,
    tenantCollectionsCount: collections.filter((c) => c.scope === 'tenant').length,
    collections,
    subscriptionTiers: SUBSCRIPTION_TIERS,
    rbacMatrix: RBAC_MATRIX,
    roadmap: PHASE_ROADMAP,
  });
});
