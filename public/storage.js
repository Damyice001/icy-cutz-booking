// storage.js – talks to the Express API.
// Week 1 kept everything in localStorage. Now bookings live on the server,
// and the browser only remembers the IDs of the bookings *you* made, so
// "Your bookings" shows yours and not everyone else's.

const API = "/api";
const MY_IDS_KEY = "my-booking-ids";

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(API + path, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
  } catch {
    throw new Error("Can't reach the server. Is it running?");
  }
  if (res.status === 204) return null;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return body;
}

const myIds = {
  get: () => {
    try {
      return JSON.parse(localStorage.getItem(MY_IDS_KEY)) || [];
    } catch {
      return [];
    }
  },
  set: (ids) => localStorage.setItem(MY_IDS_KEY, JSON.stringify(ids)),
};

const BookingStore = {
  getConfig() {
    return request("/config");
  },

  // Photo paths from public/gallery/
  getGallery() {
    return request("/gallery");
  },

  // Taken time on a date (bookings and time off): [{ time, minutes }]
  getByDate(date) {
    return request(`/bookings?date=${encodeURIComponent(date)}`);
  },

  // Full details of the bookings made in this browser.
  async getMine() {
    const ids = myIds.get();
    const results = await Promise.all(
      ids.map((id) =>
        request(`/bookings/${encodeURIComponent(id)}`).catch((err) => {
          if (err.status === 404) return null; // cancelled or removed
          throw err;
        })
      )
    );
    const found = results.filter(Boolean);
    myIds.set(found.map((b) => b.id)); // forget IDs that no longer exist
    return found;
  },

  async create(booking) {
    const saved = await request("/bookings", { method: "POST", body: JSON.stringify(booking) });
    myIds.set([...myIds.get(), saved.id]);
    return saved;
  },

  async remove(id) {
    await request(`/bookings/${encodeURIComponent(id)}`, { method: "DELETE" });
    myIds.set(myIds.get().filter((x) => x !== id));
  },
};
