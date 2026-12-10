import { type Request, type Response, type NextFunction } from 'express';
import { PlatformToggleService } from '../services/platformToggle.js';
import { RoleService } from '../services/roles.js';
import type { AuthenticatedRequest } from './auth.js';

export async function requirePlatformEnabled(_req: Request, res: Response, next: NextFunction) {
  const enabled = await PlatformToggleService.isEffectivelyEnabled();
  if (!enabled) {
    return res.status(503).json({ error: 'App Platform is not available' });
  }
  next();
}

export async function requirePlatformEnabledForUsers(req: Request, res: Response, next: NextFunction) {
  const user = (req as AuthenticatedRequest).user;
  if (user?.role === 'admin') {
    return next();
  }

  const enabled = await PlatformToggleService.isEffectivelyEnabled();
  if (!enabled) {
    return res.status(503).json({ error: 'App Platform is not available' });
  }
  next();
}

export function requirePlatformPermission(permission: Parameters<typeof RoleService.checkPermission>[2]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.user?.id;
    const organizationId = authReq.user?.organizationId || req.params.organizationId || req.body.organizationId;

    if (!userId || !organizationId) {
      return res.status(401).json({ error: 'Authentication and organization context required' });
    }

    const hasPermission = await RoleService.checkPermission(userId, organizationId, permission);
    if (!hasPermission) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    next();
  };
}
