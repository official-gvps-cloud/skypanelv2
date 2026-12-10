/**
 * Public AI support chat routes (Z.AI GLM).
 * Mounted at /api/support before the ticket router so mutation rate limits
 * on tickets do not apply to chat SSE — escalate has its own limiter.
 */
import express, { type Request, type Response } from 'express';
import { body, validationResult } from 'express-validator';
import crypto from 'crypto';
import {
  authenticateToken,
  optionalAuth,
  requireOrganization,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import {
  createCustomRateLimiter,
  supportChatDailyRateLimiter,
  supportChatRateLimiter,
} from '../middleware/rateLimiting.js';
import { query } from '../lib/database.js';
import { RoleService } from '../services/roles.js';
import { computeTicketDueBy } from '../lib/ticketLifecycle.js';
import { generateGuestTicketToken } from '../services/supportDeskService.js';
import { sendSafeErrorResponse } from '../lib/errorHandling.js';
import {
  SUPPORT_CHAT_SESSION_COOKIE,
  getSupportChatSessionCookieOptions,
} from '../lib/authCookies.js';
import {
  buildEscalateTicketPayload,
  normalizeChatHistory,
  streamSupportChat,
  type ChatMessage,
} from '../services/supportChatService.js';
import { SupportChatToggleService } from '../services/supportChatToggle.js';
import {
  appendAssistantMessage,
  appendUserMessage,
  getSupportChatTranscript,
} from '../services/supportChatTranscriptService.js';

const router = express.Router();

/** Same budget as ticket mutations (90 / 10 min per authenticated user). */
const supportChatEscalateRateLimiter = createCustomRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 90,
  userType: 'authenticated',
});

const SESSION_TOKEN_RE = /^[a-f0-9]{32,128}$/i;

function writeSse(res: Response, event: unknown): void {
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

function readSupportChatSession(req: Request): string | null {
  const raw = (req as any).cookies?.[SUPPORT_CHAT_SESSION_COOKIE];
  if (typeof raw !== 'string') return null;
  const token = raw.trim();
  if (!SESSION_TOKEN_RE.test(token)) return null;
  return token;
}

function issueSupportChatSession(req: Request, res: Response): string {
  const existing = readSupportChatSession(req);
  if (existing) {
    // Refresh maxAge on each status poll so active visitors keep a valid jar.
    res.cookie(SUPPORT_CHAT_SESSION_COOKIE, existing, getSupportChatSessionCookieOptions());
    return existing;
  }
  const token = crypto.randomBytes(32).toString('hex');
  res.cookie(SUPPORT_CHAT_SESSION_COOKIE, token, getSupportChatSessionCookieOptions());
  return token;
}

/**
 * Prefer the last client user message; ignore client assistant content for trust.
 */
function extractLastUserMessage(messages: ChatMessage[]): string | null {
  const cleaned = normalizeChatHistory(messages);
  for (let i = cleaned.length - 1; i >= 0; i--) {
    if (cleaned[i].role === 'user' && cleaned[i].content.trim()) {
      return cleaned[i].content.trim();
    }
  }
  return null;
}

/**
 * GET /api/support/chat/status
 * Public — whether the floating widget should render.
 * Also issues/refreshes the anonymous support-chat session cookie required
 * before POST /chat is accepted (abuse gate).
 */
router.get('/chat/status', async (req: Request, res: Response) => {
  issueSupportChatSession(req, res);
  let enabled = false;
  try {
    enabled = await SupportChatToggleService.isEffectivelyEnabled();
  } catch (error) {
    console.error('[SupportChat] Failed to resolve runtime toggle status:', error);
    enabled = false;
  }
  res.json({ enabled });
});

/**
 * POST /api/support/chat
 * Public (optional auth) — SSE stream of assistant tokens grounded on docs/FAQ.
 * Requires a prior GET /chat/status cookie so unauthenticated scrapers cannot
 * burn Z.AI quota with bare POSTs.
 *
 * Transcript is server-owned (session cookie). Client assistant messages are
 * never trusted for the model prompt.
 */
router.post(
  '/chat',
  supportChatRateLimiter,
  supportChatDailyRateLimiter,
  optionalAuth,
  [
    body('messages')
      .isArray({ min: 1, max: 40 })
      .withMessage('messages must be a non-empty array'),
    body('messages.*.role')
      .isIn(['user', 'assistant'])
      .withMessage('Invalid message role'),
    body('messages.*.content')
      .isString()
      .isLength({ min: 1, max: 4000 })
      .withMessage('Invalid message content'),
  ],
  async (req: Request, res: Response) => {
    const session = readSupportChatSession(req);
    if (!session) {
      res.status(403).json({
        error: 'Support chat session required',
        message: 'Refresh the page and try again.',
        code: 'support_chat_session_required',
      });
      return;
    }

    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ errors: errors.array() });
      return;
    }

    let supportChatEnabled = false;
    try {
      supportChatEnabled = await SupportChatToggleService.isEffectivelyEnabled();
    } catch (error) {
      console.error('[SupportChat] Failed to resolve runtime toggle status:', error);
    }
    if (!supportChatEnabled) {
      res.status(503).json({
        error: 'Support chat unavailable',
        message: 'The AI support assistant is not available.',
      });
      return;
    }

    const lastUser = extractLastUserMessage(req.body.messages as ChatMessage[]);
    if (!lastUser) {
      res.status(400).json({
        error: 'Please send a message to continue.',
      });
      return;
    }

    let history: ChatMessage[];
    try {
      history = await appendUserMessage(session, lastUser);
    } catch (err) {
      console.error('[SupportChat] Failed to persist user turn:', err);
      res.status(500).json({
        error: 'Support chat unavailable',
        message: 'The support assistant is temporarily unavailable.',
      });
      return;
    }

    const user = (req as AuthenticatedRequest).user;
    const isAuthenticated = Boolean(user?.id);

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof (res as any).flushHeaders === 'function') {
      (res as any).flushHeaders();
    }

    const ac = new AbortController();
    req.on('close', () => ac.abort());

    let fullAssistant = '';

    try {
      for await (const event of streamSupportChat({
        messages: history,
        isAuthenticated,
        signal: ac.signal,
      })) {
        if (ac.signal.aborted || res.writableEnded) break;
        if (event.type === 'token' && event.delta) {
          fullAssistant += event.delta;
        }
        writeSse(res, event);
        if (event.type === 'error' || event.type === 'done') break;
      }

      if (fullAssistant.trim() && !ac.signal.aborted) {
        try {
          await appendAssistantMessage(session, fullAssistant);
        } catch (err) {
          console.warn('[SupportChat] Failed to persist assistant turn:', err);
        }
      }
    } catch (err) {
      console.error('[SupportChat] Stream failed:', err);
      if (!res.writableEnded) {
        writeSse(res, {
          type: 'error',
          message: 'The support assistant is temporarily unavailable.',
        });
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  },
);

/**
 * POST /api/support/chat/escalate
 * Authenticated — create a support ticket from the server chat transcript.
 */
router.post(
  '/chat/escalate',
  authenticateToken,
  requireOrganization,
  supportChatEscalateRateLimiter,
  [
    body('messages')
      .optional()
      .isArray({ min: 0, max: 40 })
      .withMessage('messages must be an array'),
    body('messages.*.role')
      .optional()
      .isIn(['user', 'assistant'])
      .withMessage('Invalid message role'),
    body('messages.*.content')
      .optional()
      .isString()
      .isLength({ min: 1, max: 4000 })
      .withMessage('Invalid message content'),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const user = (req as AuthenticatedRequest).user!;
      const organizationId = user.organizationId!;

      const hasTicketsCreatePermission = await RoleService.checkPermission(
        user.id,
        organizationId,
        'tickets_create',
      );
      if (!hasTicketsCreatePermission) {
        res.status(403).json({
          error: 'Insufficient permissions',
          required: 'tickets_create',
        });
        return;
      }

      let supportChatEnabled = false;
      try {
        supportChatEnabled = await SupportChatToggleService.isEffectivelyEnabled();
      } catch (error) {
        console.error('[SupportChat] Failed to resolve runtime toggle status:', error);
      }
      if (!supportChatEnabled) {
        res.status(503).json({
          error: 'Support chat unavailable',
          message: 'The AI support assistant is not available.',
        });
        return;
      }

      const session = readSupportChatSession(req);
      let transcript: ChatMessage[] = [];
      if (session) {
        transcript = await getSupportChatTranscript(session);
      }

      // Never trust client assistant lines. Fallback: user-only from body.
      if (transcript.length === 0) {
        const clientMsgs = Array.isArray(req.body.messages)
          ? (req.body.messages as ChatMessage[])
          : [];
        transcript = normalizeChatHistory(clientMsgs).filter(
          (m) => m.role === 'user',
        );
      }

      if (transcript.length === 0) {
        res.status(400).json({
          error: 'No chat transcript to escalate',
          message: 'Send a message in support chat first, then try again.',
        });
        return;
      }

      const payload = buildEscalateTicketPayload(transcript);
      const dueBy = computeTicketDueBy(payload.priority);
      const guestToken = generateGuestTicketToken();

      const result = await query(
        `INSERT INTO support_tickets (
           organization_id, created_by, subject, message, priority, category, status, due_by, guest_access_token
         ) VALUES ($1, $2, $3, $4, $5, $6, 'open', $7, $8)
         RETURNING id, organization_id, created_by, subject, message, priority, category, status, due_by, created_at, updated_at`,
        [
          organizationId,
          user.id,
          payload.subject,
          payload.message,
          payload.priority,
          payload.category,
          dueBy,
          guestToken,
        ],
      );

      const ticket = result.rows[0];
      res.status(201).json({ ticket });
    } catch (err) {
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: 'Failed to create support ticket',
      });
    }
  },
);

export default router;
