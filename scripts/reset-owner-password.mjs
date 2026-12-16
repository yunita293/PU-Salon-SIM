#!/usr/bin/env node
/**
 * Pemulihan darurat password Owner (tanpa perlu login).
 *
 * Skrip ini hanya MENGHITUNG hash PBKDF2-SHA256 dengan format yang sama
 * seperti worker, lalu mencetak perintah SQL untuk dijalankan pada D1.
 * Tidak ada kredensial yang disimpan di repo.
 *
 * Pemakaian:
 *   node scripts/reset-owner-password.mjs owner@salonanda.com "PasswordBaru123"
 *   node scripts/reset-owner-password.mjs owner@salonanda.com --random
 *
 * Setelah SQL dijalankan, semua sesi lama otomatis berakhir (token_version naik).
 */

import { webcrypto as crypto } from 'node:crypto';

const ITERATIONS = 100000;
const [emailArg, passwordArg] = process.argv.slice(2);

const fail = (message) => {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
};

if (!emailArg) {
  fail('Email akun wajib diisi.\nContoh: node scripts/reset-owner-password.mjs owner@salonanda.com "PasswordBaru123"');
}

const email = String(emailArg).trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Format email tidak valid.');

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

let password = passwordArg;
if (!password || password === '--random') {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  password = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  console.log('\n⚠ Password tidak diberikan — dibuat acak:');
  console.log(`  ${password}`);
}

if (password.length < 10) fail('Password minimal 10 karakter.');
if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
  fail('Password harus memuat huruf dan angka.');
}

const toBase64Url = (bytes) =>
  Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey(
  'raw',
  new TextEncoder().encode(password),
  'PBKDF2',
  false,
  ['deriveBits']
);
const bits = await crypto.subtle.deriveBits(
  { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
  key,
  256
);
const hash = `pbkdf2$${ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(new Uint8Array(bits))}`;

const escapedEmail = email.replace(/'/g, "''");
const escapedHash = hash.replace(/'/g, "''");

console.log('\nJalankan perintah berikut pada D1 produksi:\n');
console.log(
  `npx wrangler d1 execute pu-salon-db --remote --command "UPDATE users SET password_hash = '${escapedHash}', token_version = token_version + 1 WHERE lower(email) = '${escapedEmail}';"\n`
);
console.log('Catatan:');
console.log('  • Idempoten — jalankan ulang bila perlu.');
console.log('  • Semua sesi lama akun ini otomatis berakhir setelah password diganti.');
console.log('  • Setelah masuk, buat "Kode Pemulihan" di menu Akun & Staf agar bisa');
console.log('    memakai opsi Lupa Password tanpa bantuan operator.\n');
