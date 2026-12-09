// server.js – Express API + static file server for icy_cutz.

const fs = require("node:fs/promises");
const path = require("node:path");
const express = require("express");
const db = require("./db");
const auth = require("./auth");
const { SHOP, SERVICES, HOURS, SLOT_MINUTES, DAYS_AHEAD } = require("./config");

const app = express();
const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");

app.use(express.json({ limit: "10kb" }));
app.use(express.static(PUBLIC_DIR));

// ---------- helpers ----------
const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const toHHMM = (mins) =>
  `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
const localISODate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseLocalDate = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const getService = (id) => SERVICES.find((s) => s.id === id);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL_RE = /^\S+@\S+\.\S+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A real calendar date, e.g. rejects 2026-02-31.
const isDate = (s) => typeof s === "string" && DATE_RE.test(s) && localISODate(parseLocalDate(s)) === s;
const isTime = (s) => typeof s === "string" && TIME_RE.test(s);

// Returns an error message, or null if the booking request is valid.
function validateBooking(body) {
  const { serviceId, date, time, name, email, phone } = body || {};
  const service = getService(serviceId);
  if (!service) return "Unknown service.";
  if (!isDate(date)) return "Date must look like YYYY-MM-DD.";
  if (!isTime(time)) return "Time must look like HH:MM.";
  if (typeof name !== "string" || !name.trim() || name.length > 100) return "Please enter your name.";
  if (typeof email !== "string" || !EMAIL_RE.test(email) || email.length > 200)
    return "Please enter a valid email.";
  if (phone != null && (typeof phone !== "string" || phone.length > 30)) return "Phone number is too long.";

  const now = new Date();
  const today = localISODate(now);
  const max = new Date();
  max.setDate(now.getDate() + DAYS_AHEAD);
  if (date < today) return "That date has passed.";
  if (date > localISODate(max)) return `You can book up to ${DAYS_AHEAD} days ahead.`;

  const hours = HOURS[parseLocalDate(date).getDay()];
  if (!hours) return "We're closed that day.";

  const start = toMinutes(time);
  const open = toMinutes(hours.open);
  if ((start - open) % SLOT_MINUTES !== 0) return "Please pick one of the listed times.";
  if (start < open || start + service.minutes > toMinutes(hours.close))
    return "That time is outside opening hours.";
  if (date === today && start <= now.getHours() * 60 + now.getMinutes()) return "That time has passed.";

  return null;
}

// Sends errors from async route handlers to the error handler at the bottom.
// Express 5 does this on its own; the wrapper makes it explicit (and keeps
// the code working on Express 4, which most tutorials still use).
const handle = (fn) => (req, res, next) => fn(req, res, next).catch(next);

// Booking IDs are UUIDs. Reject anything else before it reaches the database.
const checkId = (req, res, next, id) => {
  if (!UUID_RE.test(id)) return res.status(404).json({ error: "Booking not found." });
  next();
};
app.param("id", checkId);

// ---------- public routes ----------

// Shop details and settings for the pages.
app.get("/api/config", (req, res) => {
  res.json({ shop: SHOP, services: SERVICES, hours: HOURS, slotMinutes: SLOT_MINUTES, daysAhead: DAYS_AHEAD });
});

// Photos in public/gallery/, newest first.
app.get(
  "/api/gallery",
  handle(async (req, res) => {
    const dir = path.join(PUBLIC_DIR, "gallery");
    let files = [];
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      const images = entries.filter((e) => e.isFile() && /\.(jpe?g|png|webp|avif)$/i.test(e.name));
      const withTimes = await Promise.all(
        images.map(async (e) => ({ name: e.name, time: (await fs.stat(path.join(dir, e.name))).mtimeMs }))
      );
      files = withTimes.sort((a, b) => b.time - a.time).map((f) => `gallery/${encodeURIComponent(f.name)}`);
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }
    res.json(files);
  })
);

// Which times are taken on a date (bookings and time off).
// Only start + length, never customers' names or emails, because anyone can call this.
app.get(
  "/api/bookings",
  handle(async (req, res) => {
    const { date } = req.query;
    if (!isDate(date)) return res.status(400).json({ error: "Add ?date=YYYY-MM-DD" });
    const rows = await db.listRange(date, date);
    res.json(rows.map(({ time, minutes }) => ({ time, minutes })));
  })
);

// One booking, by its ID (the customer keeps the IDs of their own bookings).
app.get(
  "/api/bookings/:id",
  handle(async (req, res) => {
    const booking = await db.findById(req.params.id);
    if (!booking || booking.kind !== "booking") return res.status(404).json({ error: "Booking not found." });
    res.json(booking);
  })
);

// Create a booking.
app.post(
  "/api/bookings",
  handle(async (req, res) => {
    const problem = validateBooking(req.body);
    if (problem) return res.status(400).json({ error: problem });

    const { serviceId, date, time, name, email, phone } = req.body;
    const service = getService(serviceId);
    // db.create returns null if the time overlaps another booking or time off.
    const booking = await db.create({
      kind: "booking",
      serviceId,
      date,
      time,
      minutes: service.minutes,
      price: service.price,
      name: name.trim(),
      email: email.trim(),
      phone: (phone || "").trim(),
    });

    if (!booking) {
      return res.status(409).json({ error: "Sorry, that slot was just taken. Please pick another time." });
    }
    res.status(201).json(booking);
  })
);

// Cancel a booking (customer).
app.delete(
  "/api/bookings/:id",
  handle(async (req, res) => {
    const booking = await db.findById(req.params.id);
    if (!booking || booking.kind !== "booking") return res.status(404).json({ error: "Booking not found." });
    await db.remove(booking.id);
    res.status(204).end();
  })
);

// ---------- barber login ----------

// Lets the dashboard show a helpful message if Supabase isn't set up.
app.get("/api/auth/status", (req, res) => {
  res.json({ loginEnabled: auth.isEnabled(), loginMode: auth.mode(), storage: db.name });
});

app.post(
  "/api/auth/login",
  handle(async (req, res) => {
    const { email, password } = req.body || {};
    res.json(await auth.login(email, password, req.ip));
  })
);

app.post(
  "/api/auth/refresh",
  handle(async (req, res) => {
    res.json(await auth.refresh(req.body?.refreshToken));
  })
);

// ---------- barber dashboard (login required) ----------
const admin = express.Router();
admin.use(auth.requireBarber);
admin.param("id", checkId); // routers don't inherit app.param

// Everything between two dates (inclusive): ?from=YYYY-MM-DD&to=YYYY-MM-DD
// (or ?date=YYYY-MM-DD for a single day). At most 1 year at a time.
admin.get(
  "/bookings",
  handle(async (req, res) => {
    const from = req.query.from || req.query.date;
    const to = req.query.to || req.query.date;
    if (!isDate(from) || !isDate(to) || from > to) {
      return res.status(400).json({ error: "Add ?date=YYYY-MM-DD or ?from=…&to=…" });
    }
    if ((parseLocalDate(to) - parseLocalDate(from)) / 86400000 > 366) {
      return res.status(400).json({ error: "Ask for at most one year at a time." });
    }
    res.json(await db.listRange(from, to));
  })
);

// Mark a booking as a no-show (or undo it).
admin.patch(
  "/bookings/:id",
  handle(async (req, res) => {
    const { status } = req.body || {};
    if (status !== "booked" && status !== "no_show") {
      return res.status(400).json({ error: 'status must be "booked" or "no_show".' });
    }
    const existing = await db.findById(req.params.id);
    if (!existing || existing.kind !== "booking") return res.status(404).json({ error: "Booking not found." });
    res.json(await db.setStatus(existing.id, status));
  })
);

// Cancel any booking, or remove time off.
admin.delete(
  "/bookings/:id",
  handle(async (req, res) => {
    const removed = await db.remove(req.params.id);
    if (!removed) return res.status(404).json({ error: "Booking not found." });
    res.status(204).end();
  })
);

// Block off time: { date, allDay: true, reason } or { date, from: "HH:MM", to: "HH:MM", reason }
admin.post(
  "/blocks",
  handle(async (req, res) => {
    const { date, allDay, from, to, reason } = req.body || {};
    if (!isDate(date)) return res.status(400).json({ error: "Pick a date." });
    if (date < localISODate(new Date())) return res.status(400).json({ error: "That date has passed." });
    const hours = HOURS[parseLocalDate(date).getDay()];
    if (!hours) return res.status(400).json({ error: "The shop is already closed that day." });

    let start, end;
    if (allDay) {
      start = toMinutes(hours.open);
      end = toMinutes(hours.close);
    } else {
      if (!isTime(from) || !isTime(to)) return res.status(400).json({ error: "Pick a start and end time." });
      start = toMinutes(from);
      end = toMinutes(to);
      if (end <= start) return res.status(400).json({ error: "The end time must be after the start time." });
      if (end - start < 5) return res.status(400).json({ error: "Block at least 5 minutes." });
    }
    const label = typeof reason === "string" && reason.trim() ? reason.trim().slice(0, 100) : "Time off";

    const block = await db.create({
      kind: "block",
      serviceId: "block",
      date,
      time: toHHMM(start),
      minutes: end - start,
      price: 0,
      name: label,
      email: "",
      phone: "",
    });
    if (!block) {
      return res
        .status(409)
        .json({ error: "That time overlaps a booking or other time off. Cancel or move it first." });
    }
    res.status(201).json(block);
  })
);

app.use("/api/admin", admin);

// Unknown /api routes get JSON, not the HTML page.
app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));

// Bad JSON bodies, login errors and unexpected errors.
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON." });
  if (err instanceof auth.AuthError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: "Something went wrong on our side." });
});

app.listen(PORT, () => {
  console.log(`icy_cutz running at http://localhost:${PORT}`);
  console.log(`Bookings stored in: ${db.name === "supabase" ? "Supabase" : "data/bookings.json"}`);
  const loginMode = { supabase: "Supabase", local: "local accounts (data/barbers.json)", none: "no accounts yet (run npm run add-barber)" };
  console.log(`Barber login: ${loginMode[auth.mode()]}`);
});
