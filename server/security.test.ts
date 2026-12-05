import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  SlidingWindowRateLimiter,
  buildPasswordResetUrl,
  generateSecureToken,
  hashResetToken,
  hashSessionToken,
  isSafeWebhookUrl,
  isWeakOrPlaceholderSecret,
  resolveAuthSecret,
  signWebhookPayload,
  validateAppPasscode,
  validateEmailAddress,
  validateNewPassword,
  validateOfficerPin,
  verifyEnvPasscode,
} from './security.ts';

test('resolveAuthSecret menggunakan AUTH_SECRET env jika valid dan menolak placeholder/pendek', () => {
  assert.equal(isWeakOrPlaceholderSecret('pendek'), true);
  assert.equal(isWeakOrPlaceholderSecret('isi_secret_acak_anda_yang_panjang_sekali_12345'), true);

  const validEnv = 'K9mP2xQ8vL4nR7tW1zY6bC3fH5jN0sD2aE8gU4iO9pM1q';
  const res = resolveAuthSecret({ envSecret: validEnv });
  assert.equal(res.source, 'env');
  assert.equal(res.isConfiguredInEnv, true);
  assert.equal(res.secret, validEnv);
});

test('resolveAuthSecret membuat keyfile acak CSPRNG lokal jika AUTH_SECRET belum diisi', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nha-sec-'));
  const keyFile = path.join(tmpDir, '.auth_secret');
  try {
    const first = resolveAuthSecret({ envSecret: '', secretFilePath: keyFile });
    assert.equal(first.source, 'local-keyfile');
    assert.equal(first.isConfiguredInEnv, false);
    assert.ok(first.secret.length >= 48);

    const second = resolveAuthSecret({ envSecret: '', secretFilePath: keyFile });
    assert.equal(second.secret, first.secret);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Token sesi dan token reset di-hash dengan HMAC-SHA256 sehingga tidak pernah sama dengan plaintext', () => {
  const raw = generateSecureToken(32);
  const secretA = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0';
  const secretB = 'Z9y8X7w6V5u4T3s2R1q0P9o8N7m6L5k4J3i2H1g0';

  const sessHash = hashSessionToken(raw, secretA);
  const resetHash = hashResetToken(raw, secretA);

  assert.notEqual(sessHash, raw);
  assert.notEqual(resetHash, raw);
  assert.notEqual(sessHash, resetHash);
  assert.notEqual(hashResetToken(raw, secretB), resetHash);
});

test('Validasi kata sandi baru mewajibkan minimal 8 karakter dengan kombinasi huruf dan angka', () => {
  assert.ok(validateNewPassword('1234567'));
  assert.ok(validateNewPassword('abcdefgh'));
  assert.ok(validateNewPassword('12345678'));
  assert.ok(validateNewPassword('Aman1234', 'Beda1234'));
  assert.equal(validateNewPassword('Aman1234', 'Aman1234'), null);
});

test('SlidingWindowRateLimiter membatasi request berlebih dan pulih setelah jendela waktu berlalu', () => {
  const limiter = new SlidingWindowRateLimiter();
  assert.equal(limiter.checkAndConsume('ip:1', 2, 60_000, 1000).allowed, true);
  assert.equal(limiter.checkAndConsume('ip:1', 2, 60_000, 2000).allowed, true);
  const blocked = limiter.checkAndConsume('ip:1', 2, 60_000, 3000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 58);

  // Setelah melewati window 60 detik
  assert.equal(limiter.checkAndConsume('ip:1', 2, 60_000, 62_000).allowed, true);
});

test('Validasi email, URL webhook HTTPS, tanda tangan HMAC, dan URL reset kata sandi', () => {
  assert.equal(validateEmailAddress('bendahara@pondok.example'), true);
  assert.equal(validateEmailAddress('bukan-email'), false);

  assert.equal(isSafeWebhookUrl('https://hook.example.com/reset', false), true);
  assert.equal(isSafeWebhookUrl('http://hook.example.com/reset', false), false);
  assert.equal(isSafeWebhookUrl('https://169.254.169.254/latest/meta-data/', false), false);
  assert.equal(isSafeWebhookUrl('https://127.0.0.1/hook', false), false);
  assert.equal(isSafeWebhookUrl('http://localhost:4000/hook', true), true);

  const sig = signWebhookPayload('{"event":"PASSWORD_RESET_REQUESTED"}', 'secret-key-test');
  assert.ok(sig.startsWith('sha256='));

  assert.equal(
    buildPasswordResetUrl('https://pondok.example.run.app/', 'abc+123'),
    'https://pondok.example.run.app/?reset_token=abc%2B123'
  );
});

test('Validasi dan verifikasi constant-time untuk kata sandi kunci aplikasi', () => {
  assert.ok(validateAppPasscode('12345'));
  assert.ok(validateAppPasscode('123456', '654321'));
  assert.equal(validateAppPasscode('123456', '123456'), null);

  assert.equal(verifyEnvPasscode('RahasiaPondok123', 'RahasiaPondok123'), true);
  assert.equal(verifyEnvPasscode('Salah123', 'RahasiaPondok123'), false);
  assert.equal(verifyEnvPasscode('', 'RahasiaPondok123'), false);
});

test('Validasi PIN petugas mewajibkan minimal 4 karakter dan konfirmasi cocok', () => {
  assert.ok(validateOfficerPin('123'));
  assert.ok(validateOfficerPin('   '));
  assert.ok(validateOfficerPin('1234', '5678'));
  assert.equal(validateOfficerPin('1234', '1234'), null);
  assert.equal(validateOfficerPin('123456', '123456'), null);
});
