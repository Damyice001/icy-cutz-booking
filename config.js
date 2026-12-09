// config.js – shop settings. The server is the single source of truth;
// the pages load these from GET /api/config.

// ---------- Shop details ----------
// Leave a field as "" and its section or button is simply hidden.
const SHOP = {
  name: "icy_cutz Studio",
  tagline: "Fresh cuts. Gold standard.",

  address: "", // e.g. "123 Main Street, Springfield" (shows the map + directions)
  phone: "", // e.g. "+1 555 123 4567" (shows a Call button)
  whatsapp: "", // number with country code, digits only, e.g. "15551234567"
  instagram: "", // handle without @, e.g. "icy_cutz"

  about: {
    name: "", // the barber's name, e.g. "Jay"
    text: "", // a few sentences about the barber / shop
    photo: "", // image in public/, e.g. "barber.jpg"
  },
};
// Gallery: drop photos (.jpg, .png, .webp) into public/gallery/ and they
// appear on the booking page automatically.

// ---------- Services ----------
const SERVICES = [
  { id: "haircut", name: "Haircut", minutes: 30, price: 30 },
  { id: "fade", name: "Skin Fade", minutes: 45, price: 30 },
  { id: "beard", name: "Beard Trim", minutes: 15, price: 15 },
  { id: "combo", name: "Haircut + Beard", minutes: 45, price: 35 },
  { id: "kids", name: "Kids Cut (under 12)", minutes: 30, price: 18 },
];

// Opening hours per weekday (0 = Sunday). null = closed.
const HOURS = {
  0: null,
  1: { open: "09:00", close: "18:00" },
  2: { open: "09:00", close: "18:00" },
  3: { open: "09:00", close: "18:00" },
  4: { open: "09:00", close: "20:00" },
  5: { open: "09:00", close: "20:00" },
  6: { open: "08:00", close: "16:00" },
};

const SLOT_MINUTES = 30; // a new slot starts every 30 minutes
const DAYS_AHEAD = 30; // how far ahead customers can book

module.exports = { SHOP, SERVICES, HOURS, SLOT_MINUTES, DAYS_AHEAD };
