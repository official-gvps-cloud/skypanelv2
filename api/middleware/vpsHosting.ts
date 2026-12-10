import { type Request, type Response, type NextFunction } from 'express';
import { LinodeToggleService } from '../services/linodeToggle.js';
import { PlatformToggleService } from '../services/platformToggle.js';
import type { AuthenticatedRequest } from './auth.js';

export async function requireVpsEnabled(_req: Request, res: Response, next: NextFunction) {
  const enabled = await LinodeToggleService.isEffectivelyEnabled();
  if (!enabled) {
    return res.status(503).json({ error: 'VPS service is not available' });
  }
  next();
}

export async function requireVpsEnabledForUsers(req: Request, res: Response, next: NextFunction) {
  const user = (req as AuthenticatedRequest).user;
  if (user?.role === 'admin') {
    return next();
  }

  const enabled = await LinodeToggleService.isEffectivelyEnabled();
  if (!enabled) {
    return res.status(503).json({ error: 'VPS service is not available' });
  }
  next();
}

/** Org-level egress credits cover VPS and App Platform Linodes. */
export async function requireEgressEnabledForUsers(req: Request, res: Response, next: NextFunction) {
  const user = (req as AuthenticatedRequest).user;
  if (user?.role === 'admin') {
    return next();
  }

  const [vpsEnabled, platformEnabled] = await Promise.all([
    LinodeToggleService.isEffectivelyEnabled(),
    PlatformToggleService.isEffectivelyEnabled(),
  ]);
  if (!vpsEnabled && !platformEnabled) {
    return res.status(503).json({ error: 'Egress credits are not available' });
  }
  next();
}

/** SSH and similar Linode-backed tools used by VPS and App Platform. */
export async function requireLinodeProductForUsers(req: Request, res: Response, next: NextFunction) {
  const user = (req as AuthenticatedRequest).user;
  if (user?.role === 'admin') {
    return next();
  }

  const [vpsEnabled, platformEnabled] = await Promise.all([
    LinodeToggleService.isEffectivelyEnabled(),
    PlatformToggleService.isEffectivelyEnabled(),
  ]);
  if (!vpsEnabled && !platformEnabled) {
    return res.status(503).json({ error: 'This service is not available' });
  }
  next();
}
