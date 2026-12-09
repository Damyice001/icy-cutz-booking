// dashboard.js – barber login, day view, week view, insights and time off.

const $ = (id) => document.getElementById(id);
const SESSION_KEY = "icy-barber-session";

// sessionStorage (not localStorage): the login is forgotten when the tab
// closes, which is safer on a shared shop computer.
const session = {
  get: () => {
    try {
      return JSON.parse(sessionStorage.getItem(SESSION_KEY));
    } catch {
      return null;
    }
  },
  set: (s) => sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)),
  clear: () => sessionStorage.removeItem(SESSION_KEY),
};

let config = null;
let currentDay = null;
let currentTab = "day";

// ---------- helpers ----------
const localISODate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseLocalDate = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (iso, n) => {
  const d = parseLocalDate(iso);
  d.setDate(d.getDate() + n);
  return localISODate(d);
};
const todayISO = () => localISODate(new Date());
const mondayOf = (iso) => {
  const d = parseLocalDate(iso);
  return addDays(iso, -((d.getDay() + 6) % 7));
};
const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const prettyTime = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};
const shortTime = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}${m ? ":" + String(m).padStart(2, "0") : ""}${h >= 12 ? "p" : "a"}`;
};
const addMinutes = (hhmm, mins) => {
  const t = toMinutes(hhmm) + mins;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};
const getService = (id) => config?.services.find((s) => s.id === id);
const priceOf = (b) => b.price ?? getService(b.serviceId)?.price ?? 0;
const money = (n) => `$${Math.round(n).toLocaleString()}`;
const isBooking = (b) => b.kind !== "block";
const counts = (b) => isBooking(b) && b.status !== "no_show"; // counts toward takings
// Has this appointment already finished?
const isPast = (b) => {
  const now = new Date();
  const today = todayISO();
  if (b.date !== today) return b.date < today;
  return toMinutes(b.time) + b.minutes <= now.getHours() * 60 + now.getMinutes();
};
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// ---------- API ----------
async function api(path, options = {}, retried = false) {
  const s = session.get();
  const res = await fetch("/api" + path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(s ? { Authorization: `Bearer ${s.accessToken}` } : {}),
    },
  });

  // Access token expired: swap the refresh token for a new one, try once more.
  if (res.status === 401 && s?.refreshToken && !retried) {
    const r = await fetch("/api/auth/refresh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: s.refreshToken }),
    });
    if (r.ok) {
      session.set(await r.json());
      return api(path, options, true);
    }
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

// Wraps an admin request: on 401/403 go back to the login screen.
async function adminCall(path, options) {
  try {
    return await api(path, options);
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      showLogin(err.message);
      return undefined;
    }
    throw err;
  }
}
const range = (from, to) => adminCall(`/admin/bookings?from=${from}&to=${to}`);

// ---------- views ----------
function showLogin(message) {
  session.clear();
  $("dash-view").hidden = true;
  $("logout-btn").hidden = true;
  $("who").textContent = "";
  $("login-view").hidden = false;
  $("login-error").textContent = message || "";
  $("email").focus();
}

function showDashboard() {
  $("login-view").hidden = true;
  $("dash-view").hidden = false;
  $("logout-btn").hidden = false;
  $("who").textContent = session.get()?.email || "";
  currentDay = currentDay || todayISO();
  showTab(currentTab);
}

function showTab(name) {
  currentTab = name;
  document.querySelectorAll(".tab").forEach((t) => t.setAttribute("aria-selected", t.dataset.tab === name));
  document.querySelectorAll("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== name));
  $("dash-error").textContent = "";
  ({ day: loadDay, week: loadWeek, insights: loadInsights, timeoff: loadTimeOff })[name]();
}

const showError = (err) => ($("dash-error").textContent = err.message);

// ---------- Day ----------
function setDay(iso) {
  currentDay = iso;
  loadDay();
}

async function loadDay() {
  const day = currentDay;
  $("day").value = day;
  const date = parseLocalDate(day);
  $("day-label").textContent = date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const hours = config.hours[date.getDay()];
  $("hours-label").textContent = hours ? `Open ${prettyTime(hours.open)} – ${prettyTime(hours.close)}` : "Closed";

  let rows;
  try {
    rows = await range(day, day);
  } catch (err) {
    return showError(err);
  }
  if (rows === undefined || day !== currentDay) return;
  renderDay(rows);
}

function renderDay(rows) {
  const tbody = $("rows");
  tbody.innerHTML = "";
  $("empty").hidden = rows.length > 0;

  const bookings = rows.filter(isBooking);
  let minutes = 0;
  let revenue = 0;
  for (const b of bookings) {
    if (b.status === "no_show") continue;
    minutes += b.minutes;
    revenue += priceOf(b);
  }

  for (const b of rows) {
    const tr = document.createElement("tr");
    const cell = (text, className) => {
      const td = document.createElement("td");
      if (className) td.className = className;
      td.textContent = text;
      tr.appendChild(td);
      return td;
    };
    const timeText = `${prettyTime(b.time)}–${prettyTime(addMinutes(b.time, b.minutes))}`;
    const actions = document.createElement("div");
    actions.className = "row-actions";
    const action = (label, fn) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn-link";
      btn.textContent = label;
      btn.addEventListener("click", fn);
      actions.appendChild(btn);
    };

    if (!isBooking(b)) {
      tr.className = "is-block";
      cell(timeText, "time");
      const what = cell("Time off");
      const badge = document.createElement("span");
      badge.className = "badge block";
      badge.textContent = "Blocked";
      what.appendChild(badge);
      cell(b.name);
      cell("");
      action("Remove", async () => {
        if (!confirm("Remove this time off? Customers will be able to book it again.")) return;
        await removeRow(b.id);
      });
    } else {
      const service = getService(b.serviceId);
      if (b.status === "no_show") tr.className = "is-no-show";
      cell(timeText, "time");
      const svc = cell(`${service?.name || b.serviceId} · ${money(priceOf(b))}`);
      if (b.status === "no_show") {
        const badge = document.createElement("span");
        badge.className = "badge no-show";
        badge.textContent = "No-show";
        svc.appendChild(badge);
      }
      cell(b.name);

      const contact = cell("");
      const mail = document.createElement("a");
      mail.href = `mailto:${b.email}`;
      mail.textContent = b.email;
      contact.appendChild(mail);
      if (b.phone) {
        contact.appendChild(document.createElement("br"));
        const tel = document.createElement("a");
        tel.href = `tel:${b.phone.replace(/[^\d+]/g, "")}`;
        tel.textContent = b.phone;
        contact.appendChild(tel);
      }

      // No-show only makes sense once the appointment time has started.
      const started = b.date < todayISO() || (b.date === todayISO() && toMinutes(b.time) <= new Date().getHours() * 60 + new Date().getMinutes());
      if (started) {
        action(b.status === "no_show" ? "Undo no-show" : "No-show", async () => {
          try {
            await adminCall(`/admin/bookings/${b.id}`, {
              method: "PATCH",
              body: JSON.stringify({ status: b.status === "no_show" ? "booked" : "no_show" }),
            });
          } catch (err) {
            showError(err);
          }
          loadDay();
        });
      }
      action("Cancel", async () => {
        if (!confirm(`Cancel ${b.name}'s ${service?.name || "appointment"} at ${prettyTime(b.time)}?`)) return;
        await removeRow(b.id);
      });
    }

    const td = document.createElement("td");
    td.appendChild(actions);
    tr.appendChild(td);
    tbody.appendChild(tr);
  }

  const live = bookings.filter((b) => b.status !== "no_show");
  $("stat-count").textContent = live.length;
  $("stat-hours").textContent = `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}`;
  $("stat-revenue").textContent = money(revenue);

  // "Next up" only makes sense for today.
  let next = "–";
  if (currentDay === todayISO()) {
    const nowMins = new Date().getHours() * 60 + new Date().getMinutes();
    const upcoming = live.find((b) => toMinutes(b.time) >= nowMins);
    if (upcoming) next = prettyTime(upcoming.time);
  }
  $("stat-next").textContent = next;
}

async function removeRow(id) {
  try {
    await adminCall(`/admin/bookings/${id}`, { method: "DELETE" });
  } catch (err) {
    showError(err);
  }
  showTab(currentTab);
}

// ---------- Week ----------
async function loadWeek() {
  const start = mondayOf(currentDay);
  const end = addDays(start, 6);
  const fmt = (iso) => parseLocalDate(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  $("week-label").textContent = `${fmt(start)} – ${fmt(end)}`;

  let rows;
  try {
    rows = await range(start, end);
  } catch (err) {
    return showError(err);
  }
  if (rows === undefined) return;

  const grid = $("week-grid");
  grid.innerHTML = "";
  let total = 0;
  let count = 0;
  let busiest = null;
  for (let i = 0; i < 7; i++) {
    const iso = addDays(start, i);
    const dayRows = rows.filter((r) => r.date === iso);
    const dayBookings = dayRows.filter(counts);
    const dayTotal = dayBookings.reduce((s, b) => s + priceOf(b), 0);
    total += dayTotal;
    count += dayBookings.length;
    if (dayBookings.length && (!busiest || dayBookings.length > busiest.n)) busiest = { iso, n: dayBookings.length };

    const col = document.createElement("div");
    col.className = "week-day" + (iso === todayISO() ? " today" : "");
    const head = document.createElement("button");
    head.type = "button";
    head.className = "week-day-head";
    const d = parseLocalDate(iso);
    const closed = !config.hours[d.getDay()];
    head.innerHTML = `<strong>${DAY_SHORT[d.getDay()]} ${d.getDate()}</strong><span>${closed ? "Closed" : `${dayBookings.length} booked`}</span>`;
    head.addEventListener("click", () => {
      currentDay = iso;
      showTab("day");
    });
    col.appendChild(head);

    for (const r of dayRows) {
      const chip = document.createElement("span");
      chip.className = "chip" + (isBooking(r) ? (r.status === "no_show" ? " no-show" : "") : " block");
      chip.textContent = isBooking(r)
        ? `${shortTime(r.time)} ${r.name}`
        : `${shortTime(r.time)}–${shortTime(addMinutes(r.time, r.minutes))} ${r.name}`;
      chip.title = isBooking(r) ? `${prettyTime(r.time)} · ${getService(r.serviceId)?.name || ""} · ${r.name}` : r.name;
      col.appendChild(chip);
    }
    if (dayTotal) {
      const t = document.createElement("div");
      t.className = "week-total";
      t.textContent = money(dayTotal);
      col.appendChild(t);
    }
    grid.appendChild(col);
  }
  $("week-count").textContent = count;
  $("week-revenue").textContent = money(total);
  $("week-busy").textContent = busiest ? DAY_SHORT[parseLocalDate(busiest.iso).getDay()] : "–";
}

// ---------- Insights ----------
async function loadInsights() {
  const today = todayISO();
  const now = new Date();
  const monthStart = localISODate(new Date(now.getFullYear(), now.getMonth(), 1));
  const lastMonthStart = localISODate(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const lastMonthEnd = addDays(monthStart, -1);
  const ninetyAgo = addDays(today, -90);
  const from = lastMonthStart < ninetyAgo ? lastMonthStart : ninetyAgo;
  const to = addDays(today, 30);

  let rows;
  try {
    rows = await range(from, to);
  } catch (err) {
    return showError(err);
  }
  if (rows === undefined) return;

  const bookings = rows.filter(isBooking);
  const earned = (a, b) => bookings.filter((x) => counts(x) && isPast(x) && x.date >= a && x.date <= b).reduce((s, x) => s + priceOf(x), 0);
  const weekStart = mondayOf(today);

  $("ins-week").textContent = money(earned(weekStart, today));
  $("ins-month").textContent = money(earned(monthStart, today));
  $("ins-last-month").textContent = money(earned(lastMonthStart, lastMonthEnd));
  $("ins-upcoming").textContent = money(
    bookings.filter((x) => counts(x) && !isPast(x) && x.date <= to).reduce((s, x) => s + priceOf(x), 0)
  );

  const recent = bookings.filter((x) => x.date >= ninetyAgo && isPast(x));
  const recentDone = recent.filter((x) => x.status !== "no_show");
  $("ins-count").textContent = recentDone.length;
  $("ins-avg").textContent = recentDone.length
    ? money(recentDone.reduce((s, x) => s + priceOf(x), 0) / recentDone.length)
    : "$0";
  $("ins-noshow").textContent = recent.length
    ? `${Math.round((100 * (recent.length - recentDone.length)) / recent.length)}%`
    : "0%";

  // Charts use last 90 days + next 30, not counting no-shows.
  const sample = bookings.filter((x) => x.date >= ninetyAgo && x.status !== "no_show");

  // Busiest hours: from the earliest opening to the latest closing.
  const opens = Object.values(config.hours).filter(Boolean);
  const firstHour = Math.min(...opens.map((h) => Math.floor(toMinutes(h.open) / 60)));
  const lastHour = Math.max(...opens.map((h) => Math.ceil(toMinutes(h.close) / 60))) - 1;
  const hourCounts = [];
  for (let h = firstHour; h <= lastHour; h++) {
    hourCounts.push({ label: `${((h + 11) % 12) + 1}${h >= 12 ? "p" : "a"}`, value: sample.filter((x) => Math.floor(toMinutes(x.time) / 60) === h).length });
  }
  drawBars($("bars-hours"), hourCounts);

  // Busiest days, Monday first.
  const dayCounts = [1, 2, 3, 4, 5, 6, 0].map((d) => ({
    label: DAY_SHORT[d],
    value: sample.filter((x) => parseLocalDate(x.date).getDay() === d).length,
  }));
  drawBars($("bars-days"), dayCounts);

  // Top services by number of bookings.
  const list = $("top-services");
  list.innerHTML = "";
  const byService = config.services
    .map((s) => {
      const n = sample.filter((x) => x.serviceId === s.id);
      return { name: s.name, n: n.length, total: n.reduce((t, x) => t + priceOf(x), 0) };
    })
    .sort((a, b) => b.n - a.n);
  for (const s of byService) {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = s.name;
    const val = document.createElement("strong");
    val.textContent = `${s.n} · ${money(s.total)}`;
    li.append(name, val);
    list.appendChild(li);
  }
}

function drawBars(el, data) {
  el.innerHTML = "";
  const max = Math.max(1, ...data.map((d) => d.value));
  for (const d of data) {
    const col = document.createElement("div");
    col.className = "bar-col" + (d.value === max && d.value > 0 ? " peak" : "");
    col.title = `${d.label}: ${d.value}`;
    col.innerHTML = `<span class="bar-value">${d.value || ""}</span><div class="bar" style="height:${(d.value / max) * 100}%"></div><span class="bar-label">${d.label}</span>`;
    el.appendChild(col);
  }
}

// ---------- Time off ----------
async function loadTimeOff() {
  const today = todayISO();
  $("block-date").min = today;
  if (!$("block-date").value) $("block-date").value = today;

  let rows;
  try {
    rows = await range(today, addDays(today, 180));
  } catch (err) {
    return showError(err);
  }
  if (rows === undefined) return;

  const blocks = rows.filter((r) => !isBooking(r));
  const list = $("block-list");
  list.innerHTML = "";
  $("block-empty").hidden = blocks.length > 0;
  for (const b of blocks) {
    const li = document.createElement("li");
    const info = document.createElement("span");
    const hours = config.hours[parseLocalDate(b.date).getDay()];
    const allDay = hours && b.time === hours.open && addMinutes(b.time, b.minutes) === hours.close;
    const when = parseLocalDate(b.date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    info.textContent = `${when} · ${allDay ? "All day" : `${prettyTime(b.time)}–${prettyTime(addMinutes(b.time, b.minutes))}`} · ${b.name}`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-link";
    btn.textContent = "Remove";
    btn.addEventListener("click", async () => {
      if (!confirm("Remove this time off?")) return;
      await removeRow(b.id);
    });
    li.append(info, btn);
    list.appendChild(li);
  }
}

$("block-allday").addEventListener("change", () => {
  $("block-from").disabled = $("block-to").disabled = $("block-allday").checked;
});

$("block-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("block-error").textContent = "";
  $("block-btn").disabled = true;
  try {
    const body = {
      date: $("block-date").value,
      reason: $("block-reason").value,
      ...($("block-allday").checked ? { allDay: true } : { from: $("block-from").value, to: $("block-to").value }),
    };
    const saved = await adminCall("/admin/blocks", { method: "POST", body: JSON.stringify(body) });
    if (saved) {
      $("block-reason").value = "";
      loadTimeOff();
    }
  } catch (err) {
    $("block-error").textContent = err.message;
  } finally {
    $("block-btn").disabled = false;
  }
});

// ---------- events ----------
$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("login-error").textContent = "";
  $("login-btn").disabled = true;
  try {
    const s = await api("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: $("email").value, password: $("password").value }),
    });
    session.set(s);
    $("password").value = "";
    showDashboard();
  } catch (err) {
    $("login-error").textContent = err.message;
  } finally {
    $("login-btn").disabled = false;
  }
});

$("logout-btn").addEventListener("click", () => showLogin());
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => showTab(t.dataset.tab)));

$("prev-day").addEventListener("click", () => setDay(addDays(currentDay, -1)));
$("next-day").addEventListener("click", () => setDay(addDays(currentDay, 1)));
$("today-btn").addEventListener("click", () => setDay(todayISO()));
$("refresh-btn").addEventListener("click", loadDay);
$("day").addEventListener("change", () => $("day").value && setDay($("day").value));

$("prev-week").addEventListener("click", () => {
  currentDay = addDays(currentDay, -7);
  loadWeek();
});
$("next-week").addEventListener("click", () => {
  currentDay = addDays(currentDay, 7);
  loadWeek();
});
$("this-week").addEventListener("click", () => {
  currentDay = todayISO();
  loadWeek();
});

// ---------- start ----------
(async function init() {
  try {
    const [cfg, status] = await Promise.all([api("/config"), api("/auth/status")]);
    config = cfg;
    if (!status.loginEnabled) {
      showLogin();
      $("setup-msg").hidden = false;
      $("setup-msg").innerHTML =
        "No barber accounts yet. On the computer running the server, open a terminal in the project folder and run <code>npm run add-barber</code>, then refresh this page.";
      $("login-form").hidden = true;
      return;
    }
  } catch {
    showLogin("Can't reach the server. Is it running?");
    return;
  }
  if (session.get()) showDashboard();
  else showLogin();
})();
