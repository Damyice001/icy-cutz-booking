// db/supabase.js – keeps bookings in a Supabase (Postgres) table.
// Table setup is in supabase/schema.sql. Same functions as db/file.js.

const { createClient } = require("@supabase/supabase-js");

// The secret key bypasses Row Level Security, so it must only ever live on
// the server (in .env), never in anything sent to the browser.
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const TABLE = "bookings";
const COLUMNS =
  "id, kind, service_id, date, time, duration_minutes, price, status, name, email, phone, created_at";

// Database rows use snake_case; the rest of the app uses camelCase.
const fromRow = (r) => ({
  id: r.id,
  kind: r.kind,
  serviceId: r.service_id,
  date: r.date,
  time: r.time.slice(0, 5), // "10:00:00" -> "10:00"
  minutes: r.duration_minutes,
  price: r.price,
  status: r.status,
  name: r.name,
  email: r.email,
  phone: r.phone,
  createdAt: r.created_at,
});

function fail(error) {
  const err = new Error(`Supabase: ${error.message}`);
  err.cause = error;
  throw err;
}

module.exports = {
  name: "supabase",

  async listRange(from, to) {
    const { data, error } = await supabase
      .from(TABLE)
      .select(COLUMNS)
      .gte("date", from)
      .lte("date", to)
      .order("date")
      .order("time");
    if (error) fail(error);
    return data.map(fromRow);
  },

  async findById(id) {
    const { data, error } = await supabase.from(TABLE).select(COLUMNS).eq("id", id).maybeSingle();
    if (error) fail(error);
    return data ? fromRow(data) : null;
  },

  async create(b) {
    const { data, error } = await supabase
      .from(TABLE)
      .insert({
        kind: b.kind,
        service_id: b.serviceId,
        date: b.date,
        time: b.time,
        duration_minutes: b.minutes,
        price: b.price,
        name: b.name,
        email: b.email,
        phone: b.phone,
      })
      .select(COLUMNS)
      .single();

    // 23P01 = exclusion_violation: the no_overlapping_bookings rule fired.
    if (error?.code === "23P01") return null;
    if (error) fail(error);
    return fromRow(data);
  },

  async setStatus(id, status) {
    const { data, error } = await supabase
      .from(TABLE)
      .update({ status })
      .eq("id", id)
      .select(COLUMNS)
      .maybeSingle();
    if (error) fail(error);
    return data ? fromRow(data) : null;
  },

  async remove(id) {
    const { data, error } = await supabase.from(TABLE).delete().eq("id", id).select("id");
    if (error) fail(error);
    return data.length > 0;
  },
};
