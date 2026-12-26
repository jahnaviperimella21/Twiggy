import type { Request, Response, NextFunction } from 'express';
import { CITY_CENTERS, DietType, resolveCity } from './config.js';
import { UserRecord, getDb, mapUserRow, toPublicUser } from './db.js';
import { GuardrailError, normalizeAllergens, normalizeDiet } from './guardrails.js';
import { generateId, generateToken, hashPassword, hashToken, verifyPassword } from './security.js';

export interface AuthedRequest extends Request {
  user?: UserRecord;
  bearerToken?: string;
}

const SESSION_TTL_DAYS = 30;

export function createSession(userId: string): string {
  const db = getDb();
  const token = generateToken('twg');
  const tokenHash = hashToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_DAYS * 86400 * 1000);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expiresAt.toISOString(), now.toISOString());
  return token;
}

export function deleteSession(token: string): void {
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

export function getUserByToken(token: string): UserRecord | null {
  if (!token) return null;
  const db = getDb();
  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT u.*, s.expires_at FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) return null;
  const expires = new Date(String(row.expires_at)).getTime();
  if (Date.now() > expires) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return mapUserRow(row);
}

export function getUserById(userId: string): UserRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;
  return row ? mapUserRow(row) : null;
}

export function signupUser(input: {
  email: string;
  password: string;
  name?: string;
  city?: string;
  address?: string;
  diet?: string;
  allergens?: string[];
  default_budget?: number;
  budget?: number;
}) {
  const email = input.email.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    throw new GuardrailError('INVALID_EMAIL', 'Please provide a valid email address.', 400);
  }
  if (!input.password || input.password.length < 6) {
    throw new GuardrailError(
      'WEAK_PASSWORD',
      'Password must be at least 6 characters long.',
      400
    );
  }

  const db = getDb();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    throw new GuardrailError('EMAIL_EXISTS', 'An account with this email already exists.', 409);
  }

  const city = resolveCity(input.city);
  const center = CITY_CENTERS[city];
  const diet: DietType = normalizeDiet(input.diet);
  const allergens = normalizeAllergens(input.allergens);
  const budget = Math.max(50, Number(input.default_budget ?? input.budget ?? 500));
  const id = generateId('usr', 8);
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO users
    (id, email, name, password_hash, city, address, lat, lng, diet, allergens_json, default_budget, is_eval, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    id,
    email,
    input.name?.trim() || email.split('@')[0],
    hashPassword(input.password),
    city,
    input.address?.trim() || center.defaultAddress,
    center.lat,
    center.lng,
    diet,
    JSON.stringify(allergens),
    budget,
    now
  );

  const user = getUserById(id)!;
  const token = createSession(user.id);
  return { token, user: toPublicUser(user) };
}

export function loginUser(emailRaw: string, password: string) {
  const email = emailRaw.trim().toLowerCase();
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new GuardrailError('INVALID_CREDENTIALS', 'Invalid email or password.', 401);
  }
  const user = mapUserRow(row);
  if (!verifyPassword(password, user.password_hash)) {
    throw new GuardrailError('INVALID_CREDENTIALS', 'Invalid email or password.', 401);
  }
  const token = createSession(user.id);
  return { token, user: toPublicUser(user) };
}

/**
 * Required automated evaluation contract:
 * POST /api/eval/token creates a fresh user with the specified profile
 * and returns { token, user } usable as the MCP Bearer token.
 */
export function createEvalUserAndToken(profile: {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number;
  address?: string;
  name?: string;
}) {
  const db = getDb();
  const city = resolveCity(profile.city);
  const center = CITY_CENTERS[city];
  const diet = normalizeDiet(profile.diet);
  const allergens = normalizeAllergens(profile.allergens);
  const budget =
    profile.budget !== undefined && Number.isFinite(Number(profile.budget))
      ? Math.max(50, Number(profile.budget))
      : 500;
  const id = generateId('eval', 8);
  const email = `${id}@eval.twiggy.local`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO users
    (id, email, name, password_hash, city, address, lat, lng, diet, allergens_json, default_budget, is_eval, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    id,
    email,
    profile.name?.trim() || `Eval User (${diet})`,
    hashPassword(generateToken('pwd')),
    city,
    profile.address?.trim() || center.defaultAddress,
    center.lat,
    center.lng,
    diet,
    JSON.stringify(allergens),
    budget,
    now
  );

  const user = getUserById(id)!;
  const token = createSession(user.id);
  return { token, user: toPublicUser(user) };
}

export function updateUserProfile(
  user: UserRecord,
  patch: {
    name?: string;
    city?: string;
    address?: string;
    lat?: number;
    lng?: number;
    diet?: string;
    allergens?: string[];
    default_budget?: number;
    budget?: number;
  }
) {
  const db = getDb();
  const city = patch.city ? resolveCity(patch.city) : user.city;
  const center = CITY_CENTERS[city];
  const cityChanged = city !== user.city;
  const diet = patch.diet !== undefined ? normalizeDiet(patch.diet) : user.diet;
  const allergens =
    patch.allergens !== undefined ? normalizeAllergens(patch.allergens) : user.allergens;
  const budgetRaw = patch.default_budget ?? patch.budget;
  const budget =
    budgetRaw !== undefined && Number.isFinite(Number(budgetRaw))
      ? Math.max(50, Math.min(50000, Number(budgetRaw)))
      : user.default_budget;
  const lat =
    patch.lat !== undefined && Number.isFinite(Number(patch.lat))
      ? Number(patch.lat)
      : cityChanged
        ? center.lat
        : user.lat;
  const lng =
    patch.lng !== undefined && Number.isFinite(Number(patch.lng))
      ? Number(patch.lng)
      : cityChanged
        ? center.lng
        : user.lng;
  const address =
    patch.address !== undefined && patch.address.trim()
      ? patch.address.trim()
      : cityChanged
        ? center.defaultAddress
        : user.address;
  const name = patch.name !== undefined && patch.name.trim() ? patch.name.trim() : user.name;

  db.prepare(`
    UPDATE users
    SET name = ?, city = ?, address = ?, lat = ?, lng = ?, diet = ?, allergens_json = ?, default_budget = ?
    WHERE id = ?
  `).run(name, city, address, lat, lng, diet, JSON.stringify(allergens), budget, user.id);

  return toPublicUser(getUserById(user.id)!);
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.toLowerCase().startsWith('bearer ')) {
    const t = header.slice(7).trim();
    if (t) return t;
  }
  // Also allow query token for EventSource SSE streams (browser API cannot set Authorization header)
  if (typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return null;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing Authorization Bearer token.' });
    return;
  }
  const user = getUserByToken(token);
  if (!user) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Invalid or expired Bearer token.' });
    return;
  }
  req.user = user;
  req.bearerToken = token;
  next();
}
