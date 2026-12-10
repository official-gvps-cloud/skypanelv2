import express, { Response } from 'express';
import { authenticateToken, AuthenticatedRequest } from '../middleware/auth.js';
import { authenticateSSE } from '../middleware/sseAuth.js';
import { query } from '../lib/database.js';
import { notificationService, Notification } from '../services/notificationService.js';
import { sendSafeErrorResponse } from '../lib/errorHandling.js';
import { tokenBlacklistService } from '../services/tokenBlacklistService.js';
import { AUTH_COOKIE_NAME } from '../lib/authCookies.js';

const router = express.Router();

// authenticateSSE lives in middleware/sseAuth.ts (shared with admin + support
// ticket stream routes). It authenticates via the HttpOnly skypanel_auth_token
// cookie because EventSource cannot send custom Authorization headers, and we
// intentionally do not accept a ?token= query string (would leak into proxy/CDN
// logs).

// All notification endpoints require authentication (except SSE which uses custom auth)
router.use((req, res, next) => {
  if (req.path === '/stream') {
    return next(); // SSE uses its own auth
  }
  return authenticateToken(req as AuthenticatedRequest, res, next);
});

// Server-Sent Events endpoint for real-time notifications
router.get('/stream', authenticateSSE, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user;
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (!user.organizationId) {
    return res.status(403).json({ error: 'Organization membership required' });
  }

  // Keep cookie token for mid-stream revocation checks (logout / password reset).
  const token = (req.cookies?.[AUTH_COOKIE_NAME] as string | undefined) || req.auth?.token;
  if (!token) {
    return res.status(401).json({ error: 'Authentication token required' });
  }
  
  // Set headers for SSE
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Disable buffering in nginx

  // Send initial connection message
  res.write(`data: ${JSON.stringify({ type: 'connected', message: 'Notification stream connected' })}\n\n`);

  let streamClosed = false;
  let heartbeatInterval: NodeJS.Timeout | null = null;

  const closeStream = () => {
    if (streamClosed) return;
    streamClosed = true;
    if (heartbeatInterval) {
      clearInterval(heartbeatInterval);
      heartbeatInterval = null;
    }
    notificationService.off('notification', notificationHandler);
    try {
      res.end();
    } catch {
      // Client already gone
    }
  };

  // Handler for new notifications — re-check revocation before writing.
  const notificationHandler = async (notification: Notification) => {
    // Only send notifications for this user AND current organization
    if (notification.user_id !== user.id || notification.organization_id !== user.organizationId) {
      return;
    }
    try {
      const revoked = await tokenBlacklistService.isRevoked(token);
      if (revoked) {
        closeStream();
        return;
      }
      if (streamClosed) return;
      res.write(`data: ${JSON.stringify({ 
        type: 'notification', 
        data: notification 
      })}\n\n`);
    } catch {
      closeStream();
    }
  };

  // Subscribe to notifications
  notificationService.on('notification', notificationHandler);

  // Send heartbeat every 30 seconds; end stream if token was revoked.
  heartbeatInterval = setInterval(async () => {
    try {
      const revoked = await tokenBlacklistService.isRevoked(token);
      if (revoked) {
        closeStream();
        return;
      }
      if (streamClosed) return;
      res.write(`:heartbeat\n\n`);
    } catch {
      closeStream();
    }
  }, 30000);

  // Cleanup on client disconnect
  req.on('close', () => {
    closeStream();
  });
});

// Get unread notification count
router.get('/unread-count', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user;
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    if (!user.organizationId) {
      return res.status(403).json({ error: 'Organization membership required' });
    }

    const result = await query(
      `SELECT COUNT(*) as count
       FROM activity_logs
       WHERE user_id = $1 AND organization_id = $2 AND is_read = FALSE`,
      [user.id, user.organizationId]
    );

    const count = parseInt(result.rows[0]?.count || '0', 10);
    res.json({ count });
  } catch (err) {
    console.error('Error fetching unread count:', err);
    sendSafeErrorResponse(res, err, 500, { fallbackMessage: 'Failed to fetch unread count' });
  }
});

// Get recent unread notifications
router.get('/unread', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user;
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    if (!user.organizationId) {
      return res.status(403).json({ error: 'Organization membership required' });
    }
    
    const limit = Math.min(Number(req.query.limit) || 20, 100);

    const result = await query(
      `SELECT id, user_id, organization_id, event_type, entity_type, entity_id, 
              message, status, metadata, created_at, is_read, read_at
       FROM activity_logs
       WHERE user_id = $1 AND organization_id = $2 AND is_read = FALSE
       ORDER BY created_at DESC
       LIMIT $3`,
      [user.id, user.organizationId, limit]
    );

    res.json({ notifications: result.rows || [] });
  } catch (err) {
    console.error('Error fetching unread notifications:', err);
    sendSafeErrorResponse(res, err, 500, { fallbackMessage: 'Failed to fetch unread notifications' });
  }
});

// Get all notifications (read and unread)
router.get('/', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user;
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    if (!user.organizationId) {
      return res.status(403).json({ error: 'Organization membership required' });
    }
    
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    const result = await query(
      `SELECT id, user_id, organization_id, event_type, entity_type, entity_id, 
              message, status, metadata, created_at, is_read, read_at
       FROM activity_logs
       WHERE user_id = $1 AND organization_id = $2
       ORDER BY created_at DESC
       LIMIT $3 OFFSET $4`,
      [user.id, user.organizationId, limit, offset]
    );

    // Get total count
    const countResult = await query(
      `SELECT COUNT(*) as total FROM activity_logs WHERE user_id = $1 AND organization_id = $2`,
      [user.id, user.organizationId]
    );
    const total = parseInt(countResult.rows[0]?.total || '0', 10);

    res.json({ 
      notifications: result.rows || [],
      pagination: {
        total,
        limit,
        offset,
        page: Math.floor(offset / limit) + 1,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (err) {
    console.error('Error fetching notifications:', err);
    sendSafeErrorResponse(res, err, 500, { fallbackMessage: 'Failed to fetch notifications' });
  }
});

// Mark a specific notification as read
router.patch('/:id/read', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user;
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    if (!user.organizationId) {
      return res.status(403).json({ error: 'Organization membership required' });
    }
    
    const notificationId = req.params.id;

    // First verify the notification belongs to the user's organization
    const ownershipCheck = await query(
      `SELECT id FROM activity_logs 
       WHERE id = $1 AND organization_id = $2`,
      [notificationId, user.organizationId]
    );

    if (ownershipCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Notification not found' });
    }

    const result = await query(
      `SELECT mark_notification_read($1, $2) as success`,
      [notificationId, user.id]
    );

    const success = result.rows[0]?.success || false;

    if (success) {
      res.json({ success: true, message: 'Notification marked as read' });
    } else {
      res.status(404).json({ error: 'Notification not found or already read' });
    }
  } catch (err) {
    console.error('Error marking notification as read:', err);
    sendSafeErrorResponse(res, err, 500, { fallbackMessage: 'Failed to mark notification as read' });
  }
});

// Mark all notifications as read
router.patch('/read-all', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user;
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    if (!user.organizationId) {
      return res.status(403).json({ error: 'Organization membership required' });
    }

    const result = await query(
      `SELECT mark_all_notifications_read($1, $2) as count`,
      [user.id, user.organizationId]
    );

    const count = result.rows[0]?.count || 0;

    res.json({ 
      success: true, 
      message: `${count} notification(s) marked as read`,
      count 
    });
  } catch (err) {
    console.error('Error marking all notifications as read:', err);
    sendSafeErrorResponse(res, err, 500, { fallbackMessage: 'Failed to mark all notifications as read' });
  }
});

export default router;
