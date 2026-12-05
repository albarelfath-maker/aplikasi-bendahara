import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface AuthSecretResolution {
  secret: string;
  source: 'env' | 'local-keyfile';
  isConfiguredInEnv: boolean;
}

const PLACEHOLDER_PATTERNS = [
  'isi_secret',
  'your_secret',
  'changeme',
  'change_me',
  'default',
  'example',
  'placeholder',
  'secret123',
  'my_auth_secret',
];

export function isWeakOrPlaceholderSecret(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 32) return true;
  const lower = trimmed.toLowerCase();
  return PLACEHOLDER_PATTERNS.some((pattern) => lower.includes(pattern));
}

export function resolveAuthSecret(options?: {
  envSecret?: string;
  secretFilePath?: string;
}): AuthSecretResolution {
  const rawEnv = (options?.envSecret ?? process.env.AUTH_SECRET ?? '').trim();
  if (rawEnv && !isWeakOrPlaceholderSecret(rawEnv)) {
    return {
      secret: rawEnv,
      source: 'env',
      isConfiguredInEnv: true,
    };
  }

  const keyFilePath =
    options?.secretFilePath ?? path.resolve(process.cwd(), 'data', '.auth_secret');
  const dir = path.dirname(keyFilePath);
  fs.mkdirSync(dir, { recursive: true });

  if (fs.existsSync(keyFilePath)) {
    const stored = fs.readFileSync(keyFilePath, 'utf-8').trim();
    if (!isWeakOrPlaceholderSecret(stored)) {
      return {
        secret: stored,
        source: 'local-keyfile',
        isConfiguredInEnv: false,
      };
    }
  }

  const generated = crypto.randomBytes(48).toString('base64url');
  fs.writeFileSync(keyFilePath, generated, { encoding: 'utf-8', mode: 0o600 });
  return {
    secret: generated,
    source: 'local-keyfile',
    isConfiguredInEnv: false,
  };
}

export function generateSecureToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

export function hashSessionToken(rawToken: string, authSecret: string): string {
  return crypto.createHmac('sha256', authSecret).update(`session:${rawToken}`).digest('hex');
}

export function hashResetToken(rawToken: string, authSecret: string): string {
  return crypto.createHmac('sha256', authSecret).update(`reset:${rawToken}`).digest('hex');
}

export function signWebhookPayload(payloadJson: string, authSecret: string): string {
  const digest = crypto.createHmac('sha256', authSecret).update(payloadJson).digest('hex');
  return `sha256=${digest}`;
}

export function validateEmailAddress(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function validateOfficerPin(pin: string, confirmPin?: string): string | null {
  if (typeof pin !== 'string' || pin.trim().length < 4 || pin.length < 4) {
    return 'PIN petugas minimal 4 angka atau karakter.';
  }
  if (pin.length > 32) {
    return 'PIN petugas maksimal 32 karakter.';
  }
  if (confirmPin !== undefined && pin !== confirmPin) {
    return 'Konfirmasi PIN petugas tidak cocok.';
  }
  return null;
}

export function validateAppPasscode(passcode: string, confirmPasscode?: string): string | null {
  if (typeof passcode !== 'string' || passcode.length < 6) {
    return 'Kata sandi / PIN kunci aplikasi minimal 6 karakter.';
  }
  if (passcode.length > 128) {
    return 'Kata sandi / PIN kunci aplikasi maksimal 128 karakter.';
  }
  if (confirmPasscode !== undefined && passcode !== confirmPasscode) {
    return 'Konfirmasi kata sandi kunci aplikasi tidak cocok.';
  }
  return null;
}

export function verifyEnvPasscode(candidate: string, envPasscode: string): boolean {
  if (!candidate || !envPasscode) return false;
  const a = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  const b = crypto.createHash('sha256').update(envPasscode, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function validateNewPassword(password: string, confirmPassword?: string): string | null {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Kata sandi baru minimal 8 karakter.';
  }
  if (password.length > 128) {
    return 'Kata sandi maksimal 128 karakter.';
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Kata sandi baru harus mengandung kombinasi huruf dan angka.';
  }
  if (confirmPassword !== undefined && password !== confirmPassword) {
    return 'Konfirmasi kata sandi baru tidak cocok.';
  }
  return null;
}

function isPrivateOrMetadataHost(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return true;
  if (
    clean === 'localhost' ||
    clean === '0.0.0.0' ||
    clean === '::' ||
    clean === '::1' ||
    clean.endsWith('.local') ||
    clean.endsWith('.internal') ||
    clean.startsWith('fe80:') ||
    clean.startsWith('fc') ||
    clean.startsWith('fd')
  ) {
    return true;
  }
  const ipv4Match = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4Match) return false;
  const [, a, b] = ipv4Match.map(Number);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function isSafeWebhookUrl(rawUrl: string, allowLocalHttp = false): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (
      allowLocalHttp &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    if (parsed.protocol !== 'https:') return false;
    return !isPrivateOrMetadataHost(parsed.hostname);
  } catch {
    return false;
  }
}

export function buildPasswordResetUrl(baseUrl: string, rawToken: string): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  return `${cleanBase}/?reset_token=${encodeURIComponent(rawToken)}`;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export class SlidingWindowRateLimiter {
  private buckets = new Map<string, number[]>();

  checkAndConsume(
    key: string,
    maxRequests: number,
    windowMs: number,
    nowMs = Date.now()
  ): RateLimitResult {
    const cutoff = nowMs - windowMs;
    const prev = this.buckets.get(key) || [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= maxRequests) {
      const oldest = active[0] ?? nowMs;
      const retryAfterMs = Math.max(1000, oldest + windowMs - nowMs);
      this.buckets.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    active.push(nowMs);
    this.buckets.set(key, active);

    // Opportunistic cleanup so long-lived servers don't accumulate stale keys
    if (this.buckets.size > 2000) {
      for (const [k, list] of this.buckets.entries()) {
        if (list.every((ts) => ts <= cutoff)) {
          this.buckets.delete(k);
        }
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - active.length),
      retryAfterSeconds: 0,
    };
  }

  reset(key?: string): void {
    if (key) {
      this.buckets.delete(key);
    } else {
      this.buckets.clear();
    }
  }
}
