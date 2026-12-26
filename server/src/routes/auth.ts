import { Router, type Response } from 'express';
import {
  type AuthedRequest,
  createEvalUserAndToken,
  deleteSession,
  loginUser,
  requireAuth,
  signupUser,
  updateUserProfile,
} from '../auth.js';
import { SUPPORTED_CITIES } from '../config.js';
import { toPublicUser } from '../db.js';
import { GuardrailError } from '../guardrails.js';

export const authRouter = Router();

function sendError(res: Response, err: unknown) {
  if (err instanceof GuardrailError) {
    res.status(err.statusCode).json({ error: err.code, message: err.message, details: err.details });
    return;
  }
  res.status(500).json({
    error: 'INTERNAL_ERROR',
    message: err instanceof Error ? err.message : 'Unexpected server error',
  });
}

authRouter.post('/auth/signup', (req, res) => {
  try {
    const result = signupUser(req.body || {});
    res.status(201).json(result);
  } catch (err) {
    sendError(res, err);
  }
});

authRouter.post('/auth/login', (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      res.status(400).json({ error: 'MISSING_FIELDS', message: 'Email and password are required.' });
      return;
    }
    const result = loginUser(String(email), String(password));
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

authRouter.post('/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.bearerToken) deleteSession(req.bearerToken);
  res.json({ ok: true });
});

authRouter.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: toPublicUser(req.user!), supported_cities: SUPPORTED_CITIES });
});

authRouter.put('/auth/profile', requireAuth, (req: AuthedRequest, res) => {
  try {
    const user = updateUserProfile(req.user!, req.body || {});
    res.json({ user });
  } catch (err) {
    sendError(res, err);
  }
});

/**
 * REQUIRED CONTRACT for automated evaluators:
 * POST /api/eval/token
 * Body: { "diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": [...], "city": "...", "budget": 500 }
 * Returns: { "token": "...", "user": { ... } }
 */
authRouter.post('/eval/token', (req, res) => {
  try {
    const result = createEvalUserAndToken(req.body || {});
    res.status(201).json(result);
  } catch (err) {
    sendError(res, err);
  }
});
