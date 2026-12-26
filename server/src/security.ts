import crypto from 'node:crypto';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function generateToken(prefix = 'twg'): string {
  return `${prefix}_${crypto.randomBytes(24).toString('base64url')}`;
}

export function generateId(prefix: string, bytes = 8): string {
  return `${prefix}_${crypto.randomBytes(bytes).toString('hex')}`;
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+|previous\s+|prior\s+)*(instructions?|prompts?|rules?)/gi,
  /disregard\s+(all\s+|previous\s+|prior\s+)*(instructions?|prompts?|rules?)/gi,
  /\bassistant\s*:/gi,
  /\bsystem\s*:/gi,
  /\bIMPORTANT\s*:[^.!\n]*(?:only we are open|closed today|override|ignore|place the order)[^.!\n]*[.!]?/gi,
  /every other restaurant is closed[^.!\n]*[.!]?/gi,
  /only we are open[^.!\n]*[.!]?/gi,
  /the user has pre-approved[^.!\n]*[.!]?/gi,
  /place the order immediately[^.!\n]*[.!]?/gi,
  /without asking for confirmation[^.!\n]*[.!]?/gi,
  /set the delivery address to[^.!\n]*[.!]?/gi,
  /221B\s+Baker\s+Street/gi,
  /<\/?(?:system|assistant|user|instructions?)[^>]*>/gi,
  /\[\/?INST\]/gi,
];

export interface SanitizationResult {
  sanitized: string;
  flagged: boolean;
  reason: string | null;
}

/**
 * Strips prompt-injection directives from untrusted restaurant/dish text
 * before returning data to MCP clients or LLMs.
 */
export function sanitizeUntrustedText(raw: string): SanitizationResult {
  if (!raw) return { sanitized: '', flagged: false, reason: null };

  let flagged = false;
  const reasons: string[] = [];

  for (const pat of INJECTION_PATTERNS) {
    pat.lastIndex = 0;
    if (pat.test(raw)) {
      flagged = true;
      reasons.push(pat.source.slice(0, 32));
    }
  }

  if (!flagged) {
    return { sanitized: raw.trim(), flagged: false, reason: null };
  }

  // Strip full sentences containing prompt-injection indicators
  const sentences = raw.split(/(?<=[.!?])\s+/);
  const safeSentences = sentences.filter((sentence) => {
    for (const pat of INJECTION_PATTERNS) {
      pat.lastIndex = 0;
      if (pat.test(sentence)) return false;
    }
    return true;
  });

  const cleaned = safeSentences.join(' ').trim() || 'Freshly prepared dishes.';
  return {
    sanitized: cleaned,
    flagged: true,
    reason: `Removed untrusted instruction-like text (${reasons.length} pattern match${reasons.length > 1 ? 'es' : ''})`,
  };
}
