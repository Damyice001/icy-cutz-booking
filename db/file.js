// db/file.js – keeps bookings in data/bookings.json.
// Used when Supabase isn't set up (handy for local development).
// Has exactly the same functions as db/supabase.js.
//
// A row is either a customer booking (kind "booking") or time the barber
// blocked off (kind "block"). Both take up time, so neither can overlap.

const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const FILE = path.join(__dirname, "..", "data", "bookings.json");

async function readAll() {
  try {
    return JSON.parse(await fs.readFile(FILE, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return []; // no file yet = no bookings
    throw err;
  }
}

async function writeAll(rows) {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  // Write to a temp file, then rename, so a crash never leaves half a file.
  const tmp = FILE + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(rows, null, 2));
  await fs.rename(tmp, FILE);
}

// Run changes one at a time. Without this, two requests arriving together
// could both read the file, both see a free slot, and both book it.
let queue = Promise.resolve();
function exclusive(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const sortRows = (a, b) => (a.date + a.time).localeCompare(b.date + b.time);

module.exports = {
  name: "file",

  // Every row with from <= date <= to, sorted by date and time.
  async listRange(from, to) {
    return (await readAll()).filter((b) => b.date >= from && b.date <= to).sort(sortRows);
  },

  async findById(id) {
    return (await readAll()).find((b) => b.id === id) || null;
  },

  // data: { kind, serviceId, date, time, minutes, price, name, email, phone }
  // Returns the saved row, or null if it overlaps another one.
  create(data) {
    return exclusive(async () => {
      const all = await readAll();
      const start = toMinutes(data.time);
      const end = start + data.minutes;
      const clash = all.some((b) => {
        if (b.date !== data.date) return false;
        const bs = toMinutes(b.time);
        return start < bs + b.minutes && end > bs;
      });
      if (clash) return null;

      const row = {
        id: crypto.randomUUID(),
        status: "booked",
        ...data,
        createdAt: new Date().toISOString(),
      };
      all.push(row);
      await writeAll(all);
      return row;
    });
  },

  // status: "booked" or "no_show". Returns the updated row or null.
  setStatus(id, status) {
    return exclusive(async () => {
      const all = await readAll();
      const row = all.find((b) => b.id === id);
      if (!row) return null;
      row.status = status;
      await writeAll(all);
      return row;
    });
  },

  remove(id) {
    return exclusive(async () => {
      const all = await readAll();
      const rest = all.filter((b) => b.id !== id);
      if (rest.length === all.length) return false;
      await writeAll(rest);
      return true;
    });
  },
};
