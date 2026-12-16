// Cloudflare Worker — API state D1 dengan autentikasi produksi.
//
// Model keamanan:
// - Akun user disimpan di tabel `users` (D1) dengan password ter-hash
//   PBKDF2-SHA256 + salt acak. Tidak ada kredensial hardcoded.
// - Semua endpoint /api/* (kecuali /api/health, /api/auth/status,
//   /api/auth/login, /api/auth/setup) wajib `Authorization: Bearer <token>`.
// - Token HMAC-SHA256 (AUTH_SECRET), berisi uid/role/versi token. Setiap
//   request memverifikasi ulang ke D1 sehingga user nonaktif / ganti role /
//   reset password langsung kehilangan akses.
// - Otorisasi per modul dicek di server. Staf tidak bisa menulis modul
//   keuangan/inventaris, dan PII pelanggan dimasking di server.
// - Setiap mutasi dicatat di `audit_logs`.
// - `app_state` memakai kolom `version` untuk mendeteksi konflik tulis.

const ALLOWED_KEYS = new Set([
  'staff',
  'services',
  'priceCategoryImages',
  'products',
  'batches',
  'customers',
  'appointments',
  'transactions',
  'suppliers',
  'pos',
  'finances',
  'movements',
  'warehouses',
  'warehouseStock',
  'requisitions',
  'goodsReceipts',
  'stockTransfers',
  'stockAdjustments',
  'purchaseReturns'
]);

// Modul yang boleh ditulis oleh role `staff`.
const STAFF_WRITABLE = new Set(['appointments', 'transactions', 'customers']);

// Modul yang tidak boleh dibaca role `staff`.
const STAFF_READ_BLOCKED = new Set(['finances']);

// Field PII pelanggan yang disamarkan untuk role `staff`.
const PII_FIELDS = ['phone', 'address', 'birthDate', 'notes'];

const ROLES = new Set(['owner', 'admin', 'staff']);

const TOKEN_TTL_SECONDS = 12 * 60 * 60;
const DEFAULT_PBKDF2_ITERATIONS = 100000;
const MIN_PASSWORD_LENGTH = 10;
const LOGIN_WINDOW_MINUTES = 15;
const LOGIN_MAX_EMAIL_FAILURES = 8;
const LOGIN_MAX_IP_FAILURES = 40;

const encoder = new TextEncoder();

const jsonResponse = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store'
    }
  });

const toBase64Url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

const fromBase64Url = (value) => {
  const normalized = String(value).replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};

const encodeJson = (payload) => toBase64Url(encoder.encode(JSON.stringify(payload)));
const decodeJson = (value) => JSON.parse(new TextDecoder().decode(fromBase64Url(value)));

const normalizeEmail = (value) => String(value || '').trim().toLowerCase();

const isManager = (session) => session?.role === 'owner' || session?.role === 'admin';
const isOwner = (session) => session?.role === 'owner';

/* ------------------------------------------------------------------ *
 * Password hashing (PBKDF2-SHA256)
 * ------------------------------------------------------------------ */

async function derivePasswordHash(password, salt, iterations) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256
  );
  return new Uint8Array(bits);
}

async function hashPassword(password, iterations = DEFAULT_PBKDF2_ITERATIONS) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePasswordHash(password, salt, iterations);
  return `pbkdf2$${iterations}$${toBase64Url(salt)}$${toBase64Url(hash)}`;
}

const timingSafeEqual = (a, b) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
};

async function verifyPassword(password, stored) {
  try {
    const [scheme, iterationsRaw, saltRaw, hashRaw] = String(stored).split('$');
    if (scheme !== 'pbkdf2') return false;
    const iterations = Number(iterationsRaw);
    if (!Number.isFinite(iterations) || iterations < 1000) return false;
    const salt = fromBase64Url(saltRaw);
    const expected = fromBase64Url(hashRaw);
    const actual = await derivePasswordHash(password, salt, iterations);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ *
 * Kode pemulihan (opsi "Lupa Password")
 *
 * Kode dibuat acak, hanya ditampilkan sekali ke pengguna, dan disimpan
 * sebagai hash PBKDF2 (sama seperti password). Berguna saat Owner lupa
 * password dan tidak ada akun lain yang bisa mereset.
 * ------------------------------------------------------------------ */

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // tanpa I, O, 0, 1
const RECOVERY_GROUPS = 4;
const RECOVERY_GROUP_LENGTH = 4;

const normalizeRecoveryCode = (value) =>
  String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

const formatRecoveryCode = (raw) => {
  const normalized = normalizeRecoveryCode(raw);
  return normalized.match(/.{1,4}/g)?.join('-') || '';
};

function generateRecoveryCode() {
  const bytes = crypto.getRandomValues(
    new Uint8Array(RECOVERY_GROUPS * RECOVERY_GROUP_LENGTH)
  );
  let out = '';
  for (const byte of bytes) out += RECOVERY_ALPHABET[byte % RECOVERY_ALPHABET.length];
  return formatRecoveryCode(out);
}

/* ------------------------------------------------------------------ *
 * Token HMAC
 * ------------------------------------------------------------------ */

async function importKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

async function signPayload(secret, payloadB64) {
  const key = await importKey(secret);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64));
  return toBase64Url(signature);
}

async function createToken(secret, user) {
  const payloadB64 = encodeJson({
    sub: user.email,
    uid: user.id,
    role: user.role,
    tv: user.token_version,
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS
  });
  const signature = await signPayload(secret, payloadB64);
  return `${payloadB64}.${signature}`;
}

async function verifyToken(secret, token) {
  if (!token || typeof token !== 'string') return null;
  const [payloadB64, signature] = token.split('.');
  if (!payloadB64 || !signature) return null;

  try {
    const key = await importKey(secret);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      fromBase64Url(signature),
      encoder.encode(payloadB64)
    );
    if (!valid) return null;

    const payload = decodeJson(payloadB64);
    if (!payload?.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ *
 * Skema (idempotent — pengaman bila migrasi belum dijalankan)
 * ------------------------------------------------------------------ */

async function ensureSchema(db) {
  await db.batch([
    db.prepare(`
      CREATE TABLE IF NOT EXISTS app_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action TEXT NOT NULL,
        entity TEXT NOT NULL,
        details TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'staff')),
        password_hash TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        token_version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_login_at TEXT
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS login_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL,
        ip TEXT,
        success INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `)
  ]);

  const columns = await db.prepare('PRAGMA table_info(app_state)').all();
  const hasVersion = (columns.results || []).some((col) => col.name === 'version');
  if (!hasVersion) {
    await db.prepare('ALTER TABLE app_state ADD COLUMN version INTEGER NOT NULL DEFAULT 1').run();
  }

  // Kode pemulihan (lupa password) — kolom ditambahkan otomatis pada DB lama.
  const userColumns = await db.prepare('PRAGMA table_info(users)').all();
  const userColumnNames = new Set((userColumns.results || []).map((col) => col.name));
  if (!userColumnNames.has('recovery_hash')) {
    await db.prepare('ALTER TABLE users ADD COLUMN recovery_hash TEXT').run();
  }
  if (!userColumnNames.has('recovery_created_at')) {
    await db.prepare('ALTER TABLE users ADD COLUMN recovery_created_at TEXT').run();
  }
}

/* ------------------------------------------------------------------ *
 * Sesi
 * ------------------------------------------------------------------ */

async function readSession(env, request) {
  const authHeader = request.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) return { error: 401 };

  const payload = await verifyToken(env.AUTH_SECRET, bearer);
  if (!payload?.uid) return { error: 401 };

  const user = await env.DB.prepare(
    'SELECT id, email, name, role, is_active, token_version FROM users WHERE id = ?'
  )
    .bind(payload.uid)
    .first();

  if (!user || !user.is_active) return { error: 401 };
  if (Number(user.token_version) !== Number(payload.tv)) return { error: 401 };
  if (user.role !== payload.role) return { error: 401 };

  return {
    session: {
      uid: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      tokenVersion: user.token_version
    }
  };
}

/* ------------------------------------------------------------------ *
 * Audit
 * ------------------------------------------------------------------ */

async function writeAudit(db, session, action, entity, details) {
  try {
    await db
      .prepare('INSERT INTO audit_logs (action, entity, details) VALUES (?, ?, ?)')
      .bind(
        action,
        entity,
        JSON.stringify({
          actor: session?.email || 'system',
          role: session?.role || 'system',
          ...details
        }).slice(0, 2000)
      )
      .run();
  } catch {
    // Audit tidak boleh menggagalkan operasi utama.
  }
}

/* ------------------------------------------------------------------ *
 * Otorisasi
 * ------------------------------------------------------------------ */

const canReadKey = (session, key) => {
  if (!session) return false;
  if (session.role === 'owner' || session.role === 'admin') return true;
  return !STAFF_READ_BLOCKED.has(key);
};

const canWriteKey = (session, key) => {
  if (!session) return false;
  if (session.role === 'owner' || session.role === 'admin') return true;
  return STAFF_WRITABLE.has(key);
};

/* ------------------------------------------------------------------ *
 * Masking PII (server-side)
 * ------------------------------------------------------------------ */

const maskPhone = (value) => {
  const digits = String(value || '').replace(/\s+/g, '');
  if (!digits) return '';
  if (digits.length <= 4) return '••••';
  return `${'•'.repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
};

const maskCustomer = (customer) => {
  const masked = { ...customer };
  PII_FIELDS.forEach((field) => {
    if (masked[field]) masked[field] = field === 'phone' ? maskPhone(masked[field]) : '••••••';
  });
  return { ...masked, piiMasked: true };
};

// Saat staf menyimpan daftar customers, PII milik pelanggan lama dikembalikan
// dari database supaya nilai yang tersamarkan tidak menimpa data asli.
const mergeStaffCustomers = (incoming, existing) => {
  const byId = new Map((existing || []).map((item) => [item.id, item]));
  return (Array.isArray(incoming) ? incoming : []).map((customer) => {
    const previous = byId.get(customer?.id);
    if (!previous) return customer;
    const merged = { ...customer };
    PII_FIELDS.forEach((field) => {
      merged[field] = previous[field] ?? '';
    });
    delete merged.piiMasked;
    return merged;
  });
};

const applyReadPolicy = (session, state, blockedKeys = []) => {
  if (session.role !== 'staff') return { state, restricted: [] };

  const filtered = { ...state };
  const restricted = [...blockedKeys];

  STAFF_READ_BLOCKED.forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(filtered, key)) {
      delete filtered[key];
      if (!restricted.includes(key)) restricted.push(key);
    }
  });

  if (Array.isArray(filtered.customers)) {
    filtered.customers = filtered.customers.map(maskCustomer);
  }

  return { state: filtered, restricted };
};

/* ------------------------------------------------------------------ *
 * Validasi
 * ------------------------------------------------------------------ */

const validatePassword = (password) => {
  const value = String(password || '');
  if (value.length < MIN_PASSWORD_LENGTH) {
    return `Password minimal ${MIN_PASSWORD_LENGTH} karakter.`;
  }
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) {
    return 'Password harus memuat huruf dan angka.';
  }
  return null;
};

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const clientIp = (request) =>
  request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown';

async function countRecentFailures(db, field, value) {
  if (!value || value === 'unknown') return 0;
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS total FROM login_attempts
       WHERE success = 0
         AND created_at > datetime('now', ?)
         AND ${field} = ?`
    )
    .bind(`-${LOGIN_WINDOW_MINUTES} minutes`, value)
    .first();
  return Number(row?.total || 0);
}

async function recordLoginAttempt(db, email, ip, success) {
  await db.batch([
    db.prepare('INSERT INTO login_attempts (email, ip, success) VALUES (?, ?, ?)').bind(
      email,
      ip,
      success ? 1 : 0
    ),
    db.prepare("DELETE FROM login_attempts WHERE created_at < datetime('now', '-1 day')")
  ]);
}

/* ------------------------------------------------------------------ *
 * Route
 * ------------------------------------------------------------------ */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (!url.pathname.startsWith('/api/')) {
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response('Not Found', { status: 404 });
    }

    if (!env.DB) {
      return jsonResponse({ ok: false, error: 'D1 database binding (DB) is not configured' }, 500);
    }

    if (!env.AUTH_SECRET) {
      return jsonResponse({ ok: false, error: 'AUTH_SECRET belum dikonfigurasi di server.' }, 500);
    }

    const secret = env.AUTH_SECRET;
    const method = request.method;
    const passwordIterations = Number(env.PBKDF2_ITERATIONS) || DEFAULT_PBKDF2_ITERATIONS;

    try {
      await ensureSchema(env.DB);

      /* ---------------- publik ---------------- */

      if (url.pathname === '/api/health' && method === 'GET') {
        const [row, users] = await env.DB.batch([
          env.DB.prepare('SELECT COUNT(*) AS keysCount FROM app_state'),
          env.DB.prepare('SELECT COUNT(*) AS usersCount FROM users')
        ]);
        return jsonResponse({
          ok: true,
          database: 'pu-salon-db',
          keysCount: row.results?.[0]?.keysCount ?? 0,
          usersCount: users.results?.[0]?.usersCount ?? 0
        });
      }

      if (url.pathname === '/api/auth/status' && method === 'GET') {
        const row = await env.DB.prepare('SELECT COUNT(*) AS total FROM users').first();
        const total = Number(row?.total || 0);
        return jsonResponse({
          ok: true,
          hasUsers: total > 0,
          setupRequired: total === 0
        });
      }

      // Setup awal: hanya bisa dipakai saat belum ada user sama sekali.
      if (url.pathname === '/api/auth/setup' && method === 'POST') {
        const row = await env.DB.prepare('SELECT COUNT(*) AS total FROM users').first();
        if (Number(row?.total || 0) > 0) {
          return jsonResponse({ ok: false, error: 'Setup sudah dilakukan.' }, 403);
        }

        const body = await request.json().catch(() => ({}));
        const name = String(body?.name || '').trim();
        const email = normalizeEmail(body?.email);
        const password = String(body?.password || '');

        if (!name) return jsonResponse({ ok: false, error: 'Nama wajib diisi.' }, 400);
        if (!isValidEmail(email)) {
          return jsonResponse({ ok: false, error: 'Format email tidak valid.' }, 400);
        }
        const passwordError = validatePassword(password);
        if (passwordError) return jsonResponse({ ok: false, error: passwordError }, 400);

        const id = crypto.randomUUID();
        const recoveryCode = generateRecoveryCode();
        await env.DB.prepare(
          `INSERT INTO users (id, email, name, role, password_hash, is_active, token_version,
             recovery_hash, recovery_created_at)
           VALUES (?, ?, ?, 'owner', ?, 1, 1, ?, datetime('now'))`
        )
          .bind(
            id,
            email,
            name,
            await hashPassword(password, passwordIterations),
            await hashPassword(normalizeRecoveryCode(recoveryCode), passwordIterations)
          )
          .run();

        const user = { id, email, name, role: 'owner', token_version: 1 };
        await writeAudit(env.DB, { email, role: 'owner' }, 'SETUP', 'users', { email });

        return jsonResponse({
          ok: true,
          token: await createToken(secret, user),
          expiresIn: TOKEN_TTL_SECONDS,
          recoveryCode,
          user: { id, email, name, role: 'owner' }
        });
      }

      if (url.pathname === '/api/auth/login' && method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const email = normalizeEmail(body?.email);
        const password = String(body?.password || '');
        const ip = clientIp(request);

        if (!email || !password) {
          return jsonResponse({ ok: false, error: 'Email dan password wajib diisi.' }, 400);
        }

        const failures = await countRecentFailures(env.DB, 'email', email);
        const ipFailures = await countRecentFailures(env.DB, 'ip', ip);
        if (failures >= LOGIN_MAX_EMAIL_FAILURES || ipFailures >= LOGIN_MAX_IP_FAILURES) {
          return jsonResponse(
            {
              ok: false,
              error: `Terlalu banyak percobaan masuk. Coba lagi dalam ${LOGIN_WINDOW_MINUTES} menit.`
            },
            429
          );
        }

        const user = await env.DB.prepare(
          'SELECT id, email, name, role, password_hash, is_active, token_version FROM users WHERE email = ?'
        )
          .bind(email)
          .first();

        const valid = user && user.is_active
          ? await verifyPassword(password, user.password_hash)
          : false;

        await recordLoginAttempt(env.DB, email, ip, Boolean(valid));

        if (!valid) {
          return jsonResponse({ ok: false, error: 'Email atau password tidak sesuai.' }, 401);
        }

        await env.DB.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?")
          .bind(user.id)
          .run();

        await writeAudit(env.DB, { email: user.email, role: user.role }, 'LOGIN', 'users', {
          email: user.email
        });

        return jsonResponse({
          ok: true,
          token: await createToken(secret, user),
          expiresIn: TOKEN_TTL_SECONDS,
          user: { id: user.id, email: user.email, name: user.name, role: user.role }
        });
      }

      // Lupa password: verifikasi kode pemulihan, lalu pasang password baru.
      if (url.pathname === '/api/auth/recover' && method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const email = normalizeEmail(body?.email);
        const recoveryCode = normalizeRecoveryCode(body?.recoveryCode);
        const newPassword = String(body?.newPassword || '');
        const ip = clientIp(request);

        if (!email || !recoveryCode) {
          return jsonResponse({ ok: false, error: 'Email dan kode pemulihan wajib diisi.' }, 400);
        }
        const passwordError = validatePassword(newPassword);
        if (passwordError) return jsonResponse({ ok: false, error: passwordError }, 400);

        const failures = await countRecentFailures(env.DB, 'email', email);
        const ipFailures = await countRecentFailures(env.DB, 'ip', ip);
        if (failures >= LOGIN_MAX_EMAIL_FAILURES || ipFailures >= LOGIN_MAX_IP_FAILURES) {
          return jsonResponse(
            {
              ok: false,
              error: `Terlalu banyak percobaan. Coba lagi dalam ${LOGIN_WINDOW_MINUTES} menit.`
            },
            429
          );
        }

        const user = await env.DB.prepare(
          'SELECT id, email, name, role, recovery_hash, is_active FROM users WHERE email = ?'
        )
          .bind(email)
          .first();

        const valid =
          user?.is_active && user?.recovery_hash
            ? await verifyPassword(recoveryCode, user.recovery_hash)
            : false;

        await recordLoginAttempt(env.DB, email, ip, Boolean(valid));

        if (!valid) {
          return jsonResponse(
            { ok: false, error: 'Email atau kode pemulihan tidak sesuai.' },
            401
          );
        }

        const nextRecoveryCode = generateRecoveryCode();
        await env.DB.prepare(
          `UPDATE users
             SET password_hash = ?, recovery_hash = ?, recovery_created_at = datetime('now'),
                 token_version = token_version + 1
           WHERE id = ?`
        )
          .bind(
            await hashPassword(newPassword, passwordIterations),
            await hashPassword(normalizeRecoveryCode(nextRecoveryCode), passwordIterations),
            user.id
          )
          .run();

        await writeAudit(
          env.DB,
          { email: user.email, role: user.role },
          'RECOVER_PASSWORD',
          'users',
          { userId: user.id }
        );

        return jsonResponse({ ok: true, recoveryCode: nextRecoveryCode });
      }

      /* ---------------- wajib login ---------------- */

      const { session, error } = await readSession(env, request);
      if (error) return jsonResponse({ ok: false, error: 'Unauthorized' }, 401);

      if (url.pathname === '/api/auth/me' && method === 'GET') {
        return jsonResponse({
          ok: true,
          user: { id: session.uid, email: session.email, name: session.name, role: session.role },
          expiresIn: TOKEN_TTL_SECONDS
        });
      }

      if (url.pathname === '/api/auth/logout' && method === 'POST') {
        return jsonResponse({ ok: true });
      }

      // Ganti password sendiri: token lama otomatis tidak berlaku.
      if (url.pathname === '/api/auth/password' && method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const currentPassword = String(body?.currentPassword || '');
        const newPassword = String(body?.newPassword || '');
        const passwordError = validatePassword(newPassword);
        if (passwordError) return jsonResponse({ ok: false, error: passwordError }, 400);

        const row = await env.DB.prepare('SELECT password_hash FROM users WHERE id = ?')
          .bind(session.uid)
          .first();
        const valid = row ? await verifyPassword(currentPassword, row.password_hash) : false;
        if (!valid) {
          return jsonResponse({ ok: false, error: 'Password saat ini tidak sesuai.' }, 400);
        }

        await env.DB.prepare(
          `UPDATE users
             SET password_hash = ?, token_version = token_version + 1
           WHERE id = ?`
        )
          .bind(await hashPassword(newPassword, passwordIterations), session.uid)
          .run();

        await writeAudit(env.DB, session, 'CHANGE_PASSWORD', 'users', { userId: session.uid });
        return jsonResponse({ ok: true, reLogin: true });
      }

      /* ---------------- state ---------------- */

      if (url.pathname === '/api/state' && method === 'GET') {
        const { results } = await env.DB.prepare(
          'SELECT key, value, version, updated_at FROM app_state'
        ).all();

        const state = {};
        const versions = {};
        const blocked = [];
        for (const row of results || []) {
          if (!ALLOWED_KEYS.has(row.key)) continue;
          if (!canReadKey(session, row.key)) {
            blocked.push(row.key);
            continue;
          }
          try {
            state[row.key] = JSON.parse(row.value);
          } catch {
            state[row.key] = row.value;
          }
          versions[row.key] = row.version;
        }

        const policy = applyReadPolicy(session, state, blocked);
        return jsonResponse({
          ok: true,
          state: policy.state,
          versions,
          restricted: policy.restricted
        });
      }

      if (url.pathname === '/api/state/bulk' && method === 'POST') {
        if (!isManager(session)) {
          return jsonResponse({ ok: false, error: 'Forbidden: hanya Owner/Admin.' }, 403);
        }

        const body = await request.json().catch(() => ({}));
        const entries = Object.entries(body?.entries || {}).filter(([key]) =>
          ALLOWED_KEYS.has(key)
        );

        if (entries.length === 0) {
          return jsonResponse({ ok: false, error: 'Tidak ada data valid untuk disimpan.' }, 400);
        }

        const statements = entries.map(([key, value]) =>
          env.DB.prepare(
            `INSERT INTO app_state (key, value, version, updated_at)
             VALUES (?, ?, 1, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET
               value = excluded.value,
               version = app_state.version + 1,
               updated_at = excluded.updated_at`
          ).bind(key, JSON.stringify(value))
        );

        await env.DB.batch(statements);
        await writeAudit(env.DB, session, 'BULK_WRITE', 'app_state', {
          keys: entries.map(([key]) => key)
        });

        return jsonResponse({ ok: true, updated: statements.length });
      }

      if (url.pathname === '/api/state/reset' && method === 'POST') {
        if (!isOwner(session)) {
          return jsonResponse({ ok: false, error: 'Forbidden: hanya Owner.' }, 403);
        }

        const body = await request.json().catch(() => ({}));
        const entries = Object.entries(body?.entries || {}).filter(([key]) =>
          ALLOWED_KEYS.has(key)
        );

        const statements = [env.DB.prepare('DELETE FROM app_state')];
        entries.forEach(([key, value]) => {
          statements.push(
            env.DB.prepare(
              'INSERT INTO app_state (key, value, version, updated_at) VALUES (?, ?, 1, datetime(\'now\'))'
            ).bind(key, JSON.stringify(value))
          );
        });

        await env.DB.batch(statements);
        await writeAudit(env.DB, session, 'RESET', 'app_state', {
          keys: entries.map(([key]) => key),
          seeded: entries.length
        });

        return jsonResponse({ ok: true });
      }

      if (url.pathname.startsWith('/api/state/') && method === 'PUT') {
        const key = decodeURIComponent(url.pathname.slice('/api/state/'.length));
        if (!ALLOWED_KEYS.has(key)) {
          return jsonResponse({ ok: false, error: `Invalid state key: ${key}` }, 400);
        }
        if (!canWriteKey(session, key)) {
          return jsonResponse(
            { ok: false, error: `Forbidden: role ${session.role} tidak boleh mengubah ${key}.` },
            403
          );
        }

        const body = await request.json().catch(() => ({}));
        const current = await env.DB.prepare(
          'SELECT value, version FROM app_state WHERE key = ?'
        )
          .bind(key)
          .first();

        const baseVersion = Number(body?.baseVersion);
        if (
          current &&
          Number.isFinite(baseVersion) &&
          baseVersion > 0 &&
          baseVersion !== Number(current.version)
        ) {
          let latest = null;
          try {
            latest = JSON.parse(current.value);
          } catch {
            latest = current.value;
          }
          return jsonResponse(
            {
              ok: false,
              error: 'Konflik: data sudah diubah pengguna lain.',
              code: 'VERSION_CONFLICT',
              version: current.version,
              value: latest
            },
            409
          );
        }

        let value = body?.value ?? null;

        // Staf: lindungi PII pelanggan lama dari tertimpa nilai tersamarkan.
        if (key === 'customers' && session.role === 'staff') {
          let existing = [];
          if (current) {
            try {
              existing = JSON.parse(current.value);
            } catch {
              existing = [];
            }
          }
          value = mergeStaffCustomers(value, existing);
        }

        const nextVersion = Number(current?.version || 0) + 1;
        await env.DB.prepare(
          `INSERT INTO app_state (key, value, version, updated_at)
           VALUES (?, ?, 1, datetime('now'))
           ON CONFLICT(key) DO UPDATE SET
             value = excluded.value,
             version = app_state.version + 1,
             updated_at = excluded.updated_at`
        )
          .bind(key, JSON.stringify(value))
          .run();

        const saved = await env.DB.prepare('SELECT version FROM app_state WHERE key = ?')
          .bind(key)
          .first();

        await writeAudit(env.DB, session, 'WRITE', key, {
          version: saved?.version ?? nextVersion,
          size: JSON.stringify(value)?.length ?? 0
        });

        return jsonResponse({ ok: true, key, version: saved?.version ?? nextVersion });
      }

      /* ---------------- manajemen user ---------------- */

      if (url.pathname === '/api/users' && method === 'GET') {
        if (!isManager(session)) {
          return jsonResponse({ ok: false, error: 'Forbidden.' }, 403);
        }
        const { results } = await env.DB.prepare(
          `SELECT id, email, name, role, is_active, created_at, last_login_at,
             CASE WHEN recovery_hash IS NULL THEN 0 ELSE 1 END AS has_recovery
           FROM users ORDER BY created_at ASC`
        ).all();
        return jsonResponse({ ok: true, users: results || [] });
      }

      if (url.pathname === '/api/users' && method === 'POST') {
        if (!isOwner(session)) {
          return jsonResponse({ ok: false, error: 'Forbidden: hanya Owner.' }, 403);
        }
        const body = await request.json().catch(() => ({}));
        const name = String(body?.name || '').trim();
        const email = normalizeEmail(body?.email);
        const role = String(body?.role || '').trim();
        const password = String(body?.password || '');

        if (!name) return jsonResponse({ ok: false, error: 'Nama wajib diisi.' }, 400);
        if (!isValidEmail(email)) {
          return jsonResponse({ ok: false, error: 'Format email tidak valid.' }, 400);
        }
        if (!ROLES.has(role)) {
          return jsonResponse({ ok: false, error: 'Role tidak valid.' }, 400);
        }
        const passwordError = validatePassword(password);
        if (passwordError) return jsonResponse({ ok: false, error: passwordError }, 400);

        const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?')
          .bind(email)
          .first();
        if (existing) {
          return jsonResponse({ ok: false, error: 'Email sudah terdaftar.' }, 409);
        }

        const id = crypto.randomUUID();
        await env.DB.prepare(
          `INSERT INTO users (id, email, name, role, password_hash, is_active, token_version)
           VALUES (?, ?, ?, ?, ?, 1, 1)`
        )
          .bind(id, email, name, role, await hashPassword(password, passwordIterations))
          .run();

        await writeAudit(env.DB, session, 'CREATE', 'users', { email, role });
        return jsonResponse({ ok: true, user: { id, email, name, role, is_active: 1 } });
      }

      if (url.pathname.startsWith('/api/users/') && method === 'PATCH') {
        if (!isOwner(session)) {
          return jsonResponse({ ok: false, error: 'Forbidden: hanya Owner.' }, 403);
        }
        const id = decodeURIComponent(url.pathname.slice('/api/users/'.length));
        const body = await request.json().catch(() => ({}));

        const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
        if (!target) return jsonResponse({ ok: false, error: 'User tidak ditemukan.' }, 404);

        const nextRole = body?.role !== undefined ? String(body.role) : target.role;
        if (!ROLES.has(nextRole)) {
          return jsonResponse({ ok: false, error: 'Role tidak valid.' }, 400);
        }

        const nextEmail = body?.email !== undefined ? normalizeEmail(body.email) : target.email;
        if (!isValidEmail(nextEmail)) {
          return jsonResponse({ ok: false, error: 'Format email tidak valid.' }, 400);
        }
        if (nextEmail !== target.email) {
          const duplicate = await env.DB.prepare(
            'SELECT id FROM users WHERE email = ? AND id <> ?'
          )
            .bind(nextEmail, id)
            .first();
          if (duplicate) {
            return jsonResponse({ ok: false, error: 'Email sudah digunakan akun lain.' }, 409);
          }
        }

        const nextActive =
          body?.is_active !== undefined ? (body.is_active ? 1 : 0) : target.is_active;
        if (target.id === session.uid && nextActive === 0) {
          return jsonResponse({ ok: false, error: 'Tidak bisa menonaktifkan akun sendiri.' }, 400);
        }

        if (target.role === 'owner' && nextRole !== 'owner') {
          const owners = await env.DB.prepare(
            "SELECT COUNT(*) AS total FROM users WHERE role = 'owner' AND is_active = 1"
          ).first();
          if (Number(owners?.total || 0) <= 1) {
            return jsonResponse({ ok: false, error: 'Minimal harus ada satu Owner aktif.' }, 400);
          }
        }

        const nextName = body?.name !== undefined ? String(body.name).trim() : target.name;
        const bumpVersion = nextRole !== target.role || nextActive !== target.is_active;

        await env.DB.prepare(
          `UPDATE users SET email = ?, name = ?, role = ?, is_active = ?,
             token_version = token_version + ?
           WHERE id = ?`
        )
          .bind(nextEmail, nextName, nextRole, nextActive, bumpVersion ? 1 : 0, id)
          .run();

        await writeAudit(env.DB, session, 'UPDATE', 'users', {
          userId: id,
          email: nextEmail,
          role: nextRole,
          isActive: nextActive
        });
        return jsonResponse({
          ok: true,
          user: { id, email: nextEmail, name: nextName, role: nextRole, is_active: nextActive }
        });
      }

      if (url.pathname.endsWith('/password') && url.pathname.startsWith('/api/users/') && method === 'POST') {
        if (!isOwner(session)) {
          return jsonResponse({ ok: false, error: 'Forbidden: hanya Owner.' }, 403);
        }
        const id = decodeURIComponent(
          url.pathname.slice('/api/users/'.length, url.pathname.length - '/password'.length)
        );
        const body = await request.json().catch(() => ({}));
        const password = String(body?.password || '');
        const passwordError = validatePassword(password);
        if (passwordError) return jsonResponse({ ok: false, error: passwordError }, 400);

        const target = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(id).first();
        if (!target) return jsonResponse({ ok: false, error: 'User tidak ditemukan.' }, 404);

        await env.DB.prepare(
          `UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?`
        )
          .bind(await hashPassword(password, passwordIterations), id)
          .run();

        await writeAudit(env.DB, session, 'RESET_PASSWORD', 'users', { userId: id });
        return jsonResponse({ ok: true });
      }

      // Buat / ganti kode pemulihan akun (khusus Owner). Kode hanya tampil sekali.
      if (
        url.pathname.endsWith('/recovery-code') &&
        url.pathname.startsWith('/api/users/') &&
        method === 'POST'
      ) {
        if (!isOwner(session)) {
          return jsonResponse({ ok: false, error: 'Forbidden: hanya Owner.' }, 403);
        }
        const id = decodeURIComponent(
          url.pathname.slice('/api/users/'.length, url.pathname.length - '/recovery-code'.length)
        );
        const target = await env.DB.prepare('SELECT id, email FROM users WHERE id = ?')
          .bind(id)
          .first();
        if (!target) return jsonResponse({ ok: false, error: 'User tidak ditemukan.' }, 404);

        const recoveryCode = generateRecoveryCode();
        await env.DB.prepare(
          `UPDATE users SET recovery_hash = ?, recovery_created_at = datetime('now') WHERE id = ?`
        )
          .bind(
            await hashPassword(normalizeRecoveryCode(recoveryCode), passwordIterations),
            id
          )
          .run();

        await writeAudit(env.DB, session, 'GENERATE_RECOVERY_CODE', 'users', { userId: id });
        return jsonResponse({ ok: true, recoveryCode });
      }

      if (url.pathname.startsWith('/api/users/') && method === 'DELETE') {
        if (!isOwner(session)) {
          return jsonResponse({ ok: false, error: 'Forbidden: hanya Owner.' }, 403);
        }
        const id = decodeURIComponent(url.pathname.slice('/api/users/'.length));
        if (id === session.uid) {
          return jsonResponse({ ok: false, error: 'Tidak bisa menghapus akun sendiri.' }, 400);
        }

        const target = await env.DB.prepare('SELECT role FROM users WHERE id = ?').bind(id).first();
        if (!target) return jsonResponse({ ok: false, error: 'User tidak ditemukan.' }, 404);

        if (target.role === 'owner') {
          const owners = await env.DB.prepare(
            "SELECT COUNT(*) AS total FROM users WHERE role = 'owner' AND is_active = 1"
          ).first();
          if (Number(owners?.total || 0) <= 1) {
            return jsonResponse({ ok: false, error: 'Minimal harus ada satu Owner aktif.' }, 400);
          }
        }

        await env.DB.prepare(
          'UPDATE users SET is_active = 0, token_version = token_version + 1 WHERE id = ?'
        )
          .bind(id)
          .run();

        await writeAudit(env.DB, session, 'DEACTIVATE', 'users', { userId: id });
        return jsonResponse({ ok: true });
      }

      return jsonResponse({ ok: false, error: 'API endpoint not found' }, 404);
    } catch (err) {
      return jsonResponse({ ok: false, error: err?.message || 'Internal server error' }, 500);
    }
  }
};
