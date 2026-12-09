// auth.js – barber login, using Supabase Auth (email + password).
//
// How it works:
// 1. The dashboard sends email + password to POST /api/auth/login.
// 2. The server asks Supabase to check them and gets back an access token
//    (valid ~1 hour) and a refresh token (used to get a new access token).
// 3. The dashboard sends the access token with every admin request
//    ("Authorization: Bearer <token>"). requireBarber() checks it with
//    Supabase and makes sure the email is in BARBER_EMAILS.

const { createClient } = require("@supabase/supabase-js");

const { SUPABASE_URL, SUPABASE_SECRET_KEY, SUPABASE_PUBLISHABLE_KEY } = process.env;
const enabled = Boolean(SUPABASE_URL && SUPABASE_SECRET_KEY && SUPABASE_PUBLISHABLE_KEY);

// Only these emails may use the dashboard, even if someone else manages
// to create a Supabase account. Comma-separated in .env.
const barberEmails = (process.env.BARBER_EMAILS || "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = enabled ? createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, clientOptions) : null;

// A fresh client per login, so one barber's session never leaks into
// another request.
const publicClient = () => createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, clientOptions);

const isBarber = (email) => barberEmails.includes((email || "").toLowerCase());

const sessionResponse = (session) => ({
  accessToken: session.access_token,
  refreshToken: session.refresh_token,
  expiresAt: session.expires_at, // seconds since 1970
  email: session.user.email,
});

class AuthError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Very small brute-force guard: 10 login attempts per IP per 15 minutes.
// (Supabase also rate-limits on its side.)
const attempts = new Map();
function checkRateLimit(ip) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const recent = (attempts.get(ip) || []).filter((t) => now - t < windowMs);
  recent.push(now);
  attempts.set(ip, recent);
  if (recent.length > 10) throw new AuthError(429, "Too many login attempts. Try again in 15 minutes.");
}

function assertEnabled() {
  if (!enabled) throw new AuthError(503, "Barber login isn't set up yet. Add the Supabase keys to .env.");
  if (barberEmails.length === 0) throw new AuthError(503, "No barbers configured. Add BARBER_EMAILS to .env.");
}

async function login(email, password, ip) {
  assertEnabled();
  checkRateLimit(ip);
  if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
    throw new AuthError(400, "Enter your email and password.");
  }
  const { data, error } = await publicClient().auth.signInWithPassword({ email: email.trim(), password });
  // Same message for "wrong password" and "not a barber", so the page
  // doesn't reveal which emails exist.
  if (error || !isBarber(data.user?.email)) throw new AuthError(401, "Wrong email or password.");
  return sessionResponse(data.session);
}

async function refresh(refreshToken) {
  assertEnabled();
  if (typeof refreshToken !== "string" || !refreshToken) throw new AuthError(400, "Missing refresh token.");
  const { data, error } = await publicClient().auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data.session || !isBarber(data.user?.email)) throw new AuthError(401, "Please log in again.");
  return sessionResponse(data.session);
}

// Express middleware for admin routes.
async function requireBarber(req, res, next) {
  try {
    assertEnabled();
    const header = req.get("Authorization") || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) throw new AuthError(401, "Please log in.");

    const { data, error } = await admin.auth.getUser(token);
    if (error || !data.user) throw new AuthError(401, "Your session has expired. Please log in again.");
    if (!isBarber(data.user.email)) throw new AuthError(403, "This account can't use the dashboard.");

    req.barber = { id: data.user.id, email: data.user.email };
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { enabled, login, refresh, requireBarber, AuthError };
