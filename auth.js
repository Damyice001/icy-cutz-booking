// auth.js – barber login.
//
// Two ways to run it, picked automatically:
//   • Supabase Auth, when the Supabase keys are in .env (for the live site)
//   • Local accounts in data/barbers.json, created with `npm run add-barber`
//     (works straight away, no sign-up anywhere)
//
// Either way the dashboard gets an access token to send with every admin
// request ("Authorization: Bearer <token>") and a refresh token to get a new
// one when it expires. requireBarber() checks the token on every request.

const { createClient } = require("@supabase/supabase-js");
const local = require("./auth-local");

const { SUPABASE_URL, SUPABASE_SECRET_KEY, SUPABASE_PUBLISHABLE_KEY } = process.env;
const useSupabase = Boolean(SUPABASE_URL && SUPABASE_SECRET_KEY && SUPABASE_PUBLISHABLE_KEY);

// Supabase mode: only these emails may use the dashboard, even if someone
// else manages to create a Supabase account. Comma-separated in .env.
const barberEmails = (process.env.BARBER_EMAILS || "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = useSupabase ? createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, clientOptions) : null;

// A fresh client per login, so one barber's session never leaks into another request.
const publicClient = () => createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, clientOptions);

const isAllowed = (email) => barberEmails.includes((email || "").toLowerCase());

const supabaseSession = (session) => ({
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

// "supabase", "local" (accounts exist) or "none" (nothing set up yet).
function mode() {
  if (useSupabase) return "supabase";
  return local.hasAccounts() ? "local" : "none";
}
const isEnabled = () => mode() !== "none";

// Brute-force guard: 10 login attempts per IP per 15 minutes.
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
  const m = mode();
  if (m === "none") throw new AuthError(503, "No barber accounts yet. Run `npm run add-barber` on the server.");
  if (m === "supabase" && barberEmails.length === 0) {
    throw new AuthError(503, "No barbers configured. Add BARBER_EMAILS to .env.");
  }
}

async function login(email, password, ip) {
  assertEnabled();
  checkRateLimit(ip);
  if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
    throw new AuthError(400, "Enter your email and password.");
  }

  // Same message for "wrong password", "no such account" and "not a barber",
  // so the page doesn't reveal which emails exist.
  const WRONG = "Wrong email or password.";

  if (mode() === "local") {
    const who = local.checkPassword(email, password);
    if (!who) throw new AuthError(401, WRONG);
    return local.issueSession(who);
  }

  const { data, error } = await publicClient().auth.signInWithPassword({ email: email.trim(), password });
  if (error || !isAllowed(data.user?.email)) throw new AuthError(401, WRONG);
  return supabaseSession(data.session);
}

async function refresh(refreshToken) {
  assertEnabled();
  if (typeof refreshToken !== "string" || !refreshToken) throw new AuthError(400, "Missing refresh token.");

  if (mode() === "local") {
    const who = local.readToken(refreshToken, "refresh");
    if (!who) throw new AuthError(401, "Please log in again.");
    return local.issueSession(who);
  }

  const { data, error } = await publicClient().auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data.session || !isAllowed(data.user?.email)) throw new AuthError(401, "Please log in again.");
  return supabaseSession(data.session);
}

// Express middleware for admin routes.
async function requireBarber(req, res, next) {
  try {
    assertEnabled();
    const header = req.get("Authorization") || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) throw new AuthError(401, "Please log in.");

    if (mode() === "local") {
      const who = local.readToken(token, "access");
      if (!who) throw new AuthError(401, "Your session has expired. Please log in again.");
      req.barber = { email: who };
      return next();
    }

    const { data, error } = await admin.auth.getUser(token);
    if (error || !data.user) throw new AuthError(401, "Your session has expired. Please log in again.");
    if (!isAllowed(data.user.email)) throw new AuthError(403, "This account can't use the dashboard.");
    req.barber = { id: data.user.id, email: data.user.email };
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { mode, isEnabled, login, refresh, requireBarber, AuthError };
