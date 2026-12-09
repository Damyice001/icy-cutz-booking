// db/index.js – picks where bookings are stored.
// Supabase if SUPABASE_URL and SUPABASE_SECRET_KEY are set in .env,
// otherwise the local JSON file.

const useSupabase = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);

module.exports = useSupabase ? require("./supabase") : require("./file");
