// auth-local.js – barber accounts without Supabase.
//
// Accounts live in data/barbers.json (never committed). Passwords are stored
// only as scrypt hashes: a slow, salted one-way scramble, so even someone who
// reads the file can't get the password back.
//
// After login the server hands out signed tokens (like a tamper-proof
// wristband): the browser sends them back, and the server checks the
// signature with a secret only it knows.
//
// Create accounts with: npm run add-barber

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const DATA_DIR = path.join(__dirname, "data");
const ACCOUNTS_FILE = path.join(DATA_DIR, "barbers.json");
const SECRET_FILE = path.join(DATA_DIR, "session-secret");

const ACCESS_SECONDS = 8 * 60 * 60; // a working day
const REFRESH_SECONDS = 30 * 24 * 60 * 60; // 30 days

// ---------- accounts ----------
function loadAccounts() {
  try {
    const list = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf8"));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveAccounts(list) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(list, null, 2), { mode: 0o600 });
}

const findAccount = (email) =>
  loadAccounts().find((a) => a.email === String(email || "").trim().toLowerCase()) || null;

function hashPassword(password, salt = crypto.randomBytes(16)) {
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return { salt: salt.toString("base64"), hash: hash.toString("base64") };
}

// Adds a barber, or changes their password if the email already exists.
function upsertAccount(email, password) {
  const clean = String(email).trim().toLowerCase();
  const list = loadAccounts().filter((a) => a.email !== clean);
  list.push({ email: clean, ...hashPassword(password), createdAt: new Date().toISOString() });
  saveAccounts(list);
  return clean;
}

function removeAccount(email) {
  const clean = String(email).trim().toLowerCase();
  const list = loadAccounts();
  const rest = list.filter((a) => a.email !== clean);
  saveAccounts(rest);
  return rest.length !== list.length;
}

// A fixed fake account so a wrong email takes as long to check as a wrong
// password (otherwise response times would reveal which emails exist).
const DUMMY = hashPassword("not-a-real-password");

function checkPassword(email, password) {
  const account = findAccount(email);
  const { salt, hash } = account || DUMMY;
  const attempt = crypto.scryptSync(String(password), Buffer.from(salt, "base64"), 64, { N: 16384, r: 8, p: 1 });
  const ok = crypto.timingSafeEqual(attempt, Buffer.from(hash, "base64"));
  return ok && account ? account.email : null;
}

// ---------- signed tokens ----------
let cachedSecret = null;
function secret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (cachedSecret) return cachedSecret;
  try {
    cachedSecret = fs.readFileSync(SECRET_FILE, "utf8").trim();
  } catch {
    // First run: make a random secret and keep it, so logins survive restarts.
    cachedSecret = crypto.randomBytes(32).toString("base64url");
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SECRET_FILE, cachedSecret, { mode: 0o600 });
  }
  return cachedSecret;
}

const sign = (body) => crypto.createHmac("sha256", secret()).update(body).digest("base64url");

function makeToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

// Returns the email inside a valid, unexpired token of the right type, else null.
function readToken(token, type) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(sig || "");
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  let data;
  try {
    data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (data.typ !== type || typeof data.exp !== "number" || data.exp < Date.now() / 1000) return null;
  // Deleted accounts lose access straight away.
  return findAccount(data.sub) ? data.sub : null;
}

function issueSession(email) {
  const now = Math.floor(Date.now() / 1000);
  return {
    accessToken: makeToken({ sub: email, typ: "access", exp: now + ACCESS_SECONDS }),
    refreshToken: makeToken({ sub: email, typ: "refresh", exp: now + REFRESH_SECONDS }),
    expiresAt: now + ACCESS_SECONDS,
    email,
  };
}

module.exports = {
  hasAccounts: () => loadAccounts().length > 0,
  upsertAccount,
  removeAccount,
  listEmails: () => loadAccounts().map((a) => a.email),
  checkPassword,
  issueSession,
  readToken,
};
