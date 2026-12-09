// app.js – customer booking page.

// ---- Shop settings, loaded from GET /api/config in init() ----
let SHOP = {};
let SERVICES = [];
let HOURS = {};
let SLOT_MINUTES = 30;
let DAYS_AHEAD = 30;

// ---- State ----
const state = { serviceId: null, date: null, time: null };
let slotsRequest = 0;

// ---- Elements ----
const $ = (id) => document.getElementById(id);
const servicesEl = $("services");
const dateEl = $("date");
const dayChipsEl = $("day-chips");
const dateHint = $("date-hint");
const slotsEl = $("slots");
const summaryEl = $("summary");
const errorEl = $("form-error");
const form = $("booking-form");
const confirmationEl = $("confirmation");
const bookingsList = $("bookings-list");

// ---- Icons (simple line drawings, coloured by CSS) ----
const svg = (body) =>
  `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICONS = {
  // scissors
  haircut: svg('<circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/><path d="M8.1 16 18 3M15.9 16 6 3"/>'),
  // clippers
  fade: svg('<rect x="7" y="7" width="10" height="15" rx="3"/><path d="M7 7h10M8 4v3M10.7 4v3M13.3 4v3M16 4v3M10 12h4"/>'),
  // straight razor
  beard: svg('<path d="M3 15 15 3l3 3L6 18z"/><path d="M15 15l6 6M12.5 12.5 15 15"/>'),
  // scissors + razor
  combo: svg('<circle cx="5" cy="19" r="2.5"/><circle cx="12" cy="19" r="2.5"/><path d="M6.7 17.3 13 8M10.3 17.3 4 8"/><path d="M14 10 21 3l1.5 1.5L15.5 11.5z"/>'),
  // star
  kids: svg('<path d="m12 3 2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6-4.5-4.2 6.1-.7z"/>'),
};
const iconFor = (id) => ICONS[id] || ICONS.haircut;

// ---- Helpers ----
const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const toHHMM = (mins) =>
  `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;

// Format "YYYY-MM-DD" in local time (toISOString would shift to UTC).
const localISODate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseLocalDate = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const prettyTime = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  return m === 0 ? `${((h + 11) % 12) + 1} ${suffix}` : `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${suffix}`;
};
const prettyDate = (iso) =>
  parseLocalDate(iso).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
const getService = (id) => SERVICES.find((s) => s.id === id);
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// ---- Progress bar ----
function updateProgress() {
  const done = [Boolean(state.serviceId), Boolean(state.date && state.time), Boolean(form.name.value.trim() && form.email.value.trim())];
  const current = done.indexOf(false);
  [1, 2, 3].forEach((n) => {
    const li = $(`prog-${n}`);
    li.classList.toggle("done", done[n - 1]);
    li.classList.toggle("active", n - 1 === current);
  });
}

// ---- Services ----
function renderServices() {
  servicesEl.innerHTML = "";
  for (const s of SERVICES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "service-card";
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", state.serviceId === s.id);
    btn.innerHTML = `
      <span class="service-icon">${iconFor(s.id)}</span>
      <span class="service-text">
        <span class="service-name"></span>
        <span class="service-meta">${s.minutes} min</span>
      </span>
      <span class="service-price">$${s.price}</span>`;
    btn.querySelector(".service-name").textContent = s.name;
    btn.addEventListener("click", () => {
      state.serviceId = s.id;
      state.time = null; // length changed, so re-check which slots fit
      renderServices();
      renderSlots();
    });
    servicesEl.appendChild(btn);
  }
  updateProgress();
}

// ---- Day chips: the next 7 open days ----
function nextOpenDays(count) {
  const days = [];
  const d = new Date();
  for (let i = 0; i <= DAYS_AHEAD && days.length < count; i++) {
    const iso = localISODate(d);
    const hours = HOURS[d.getDay()];
    // Skip today once it's past the last possible start time.
    const nowMins = new Date().getHours() * 60 + new Date().getMinutes();
    if (hours && !(i === 0 && nowMins >= toMinutes(hours.close) - SLOT_MINUTES)) days.push(iso);
    d.setDate(d.getDate() + 1);
  }
  return days;
}

function renderDayChips() {
  const today = localISODate(new Date());
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  dayChipsEl.innerHTML = "";
  for (const iso of nextOpenDays(7)) {
    const d = parseLocalDate(iso);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "day-chip";
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", state.date === iso);
    const top = iso === today ? "Today" : iso === localISODate(tomorrow) ? "Tomorrow" : d.toLocaleDateString(undefined, { weekday: "short" });
    btn.innerHTML = `<span class="chip-top">${top}</span><span class="chip-day">${d.getDate()}</span><span class="chip-month">${d.toLocaleDateString(undefined, { month: "short" })}</span>`;
    btn.addEventListener("click", () => selectDate(iso));
    dayChipsEl.appendChild(btn);
  }
}

function selectDate(iso) {
  state.date = iso;
  state.time = null;
  dateEl.value = iso || "";
  renderDayChips();
  renderSlots();
}

// ---- Time slots ----
async function renderSlots() {
  slotsEl.innerHTML = "";
  dateHint.textContent = "";
  renderSummary();
  updateProgress();

  if (!state.date) {
    dateHint.textContent = "Choose a day to see open times.";
    return;
  }

  const day = parseLocalDate(state.date);
  const hours = HOURS[day.getDay()];
  if (!hours) {
    dateHint.textContent = "We're closed that day. Please pick another date.";
    return;
  }

  const service = getService(state.serviceId);
  const duration = service ? service.minutes : SLOT_MINUTES;

  // If the user clicks fast, an older request can finish after a newer one.
  // Only the latest call is allowed to draw.
  const token = ++slotsRequest;
  let taken;
  try {
    taken = await BookingStore.getByDate(state.date);
  } catch (err) {
    if (token === slotsRequest) dateHint.textContent = err.message;
    return;
  }
  if (token !== slotsRequest) return;

  const busy = taken.map((b) => {
    const start = toMinutes(b.time);
    return [start, start + b.minutes];
  });

  const now = new Date();
  const isToday = localISODate(now) === state.date;
  const nowMins = now.getHours() * 60 + now.getMinutes();

  let shown = 0;
  for (let t = toMinutes(hours.open); t + duration <= toMinutes(hours.close); t += SLOT_MINUTES) {
    const end = t + duration;
    const overlaps = busy.some(([bs, be]) => t < be && end > bs);
    const past = isToday && t <= nowMins;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "slot";
    btn.textContent = prettyTime(toHHMM(t));
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", state.time === toHHMM(t));
    if (overlaps || past) {
      btn.disabled = true;
      btn.title = overlaps ? "Not available" : "This time has passed";
    } else {
      shown++;
      btn.addEventListener("click", () => {
        state.time = toHHMM(t);
        renderSlots();
      });
    }
    slotsEl.appendChild(btn);
  }

  if (!service) dateHint.textContent = "Pick a service first so we can show times that fit.";
  else if (shown === 0) dateHint.textContent = "No open times left that day. Try another day.";
  else dateHint.textContent = `${shown} time${shown === 1 ? "" : "s"} available`;
}

function renderSummary() {
  const service = getService(state.serviceId);
  if (service && state.date && state.time) {
    summaryEl.innerHTML = `<strong></strong> on ${prettyDate(state.date)} at
      ${prettyTime(state.time)} · ${service.minutes} min · <strong>$${service.price}</strong>`;
    summaryEl.querySelector("strong").textContent = service.name;
  } else {
    summaryEl.textContent = "";
  }
}

// ---- Customer's own bookings ----
async function renderBookings() {
  const today = localISODate(new Date());
  let mine;
  try {
    mine = await BookingStore.getMine();
  } catch (err) {
    bookingsList.innerHTML = "";
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = err.message;
    bookingsList.appendChild(li);
    return;
  }
  const all = mine
    .filter((b) => b.date >= today)
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

  bookingsList.innerHTML = "";
  if (all.length === 0) {
    bookingsList.innerHTML = `<li class="empty">No upcoming bookings yet.</li>`;
    return;
  }

  for (const b of all) {
    const service = getService(b.serviceId);
    const li = document.createElement("li");
    li.className = "booking-item";

    const icon = document.createElement("span");
    icon.className = "service-icon small-icon";
    icon.innerHTML = iconFor(b.serviceId);

    const info = document.createElement("div");
    info.className = "booking-info";
    const title = document.createElement("strong");
    title.textContent = service ? service.name : b.serviceId;
    const when = document.createElement("span");
    when.textContent = `${prettyDate(b.date)} at ${prettyTime(b.time)} · ${b.name}`;
    info.append(title, document.createElement("br"), when);

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn-link";
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", async () => {
      if (!confirm("Cancel this booking?")) return;
      try {
        await BookingStore.remove(b.id);
      } catch (err) {
        alert(err.message);
      }
      await renderBookings();
      await renderSlots();
    });

    li.append(icon, info, cancel);
    bookingsList.appendChild(li);
  }
}

// ---- Form ----
function validate() {
  if (!state.serviceId) return "Please pick a service.";
  if (!state.date) return "Please pick a day.";
  if (!state.time) return "Please pick a time.";
  if (!form.name.value.trim()) return "Please enter your name.";
  if (!/^\S+@\S+\.\S+$/.test(form.email.value.trim())) return "Please enter a valid email.";
  return null;
}

form.addEventListener("input", updateProgress);

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  errorEl.textContent = "";

  const problem = validate();
  if (problem) {
    errorEl.textContent = problem;
    return;
  }

  const btn = $("submit-btn");
  btn.disabled = true;
  btn.textContent = "Booking…";
  try {
    const booking = await BookingStore.create({
      serviceId: state.serviceId,
      date: state.date,
      time: state.time,
      name: form.name.value.trim(),
      email: form.email.value.trim(),
      phone: form.phone.value.trim(),
    });
    showConfirmation(booking);
  } catch (err) {
    errorEl.textContent = err.message;
    if (err.status === 409) state.time = null; // that slot is gone, unselect it
    await renderSlots();
  } finally {
    btn.disabled = false;
    btn.textContent = "Book appointment";
  }
});

// Calendar file so the customer can add the appointment to their phone.
function calendarLink(b, service) {
  const start = parseLocalDate(b.date);
  const [h, m] = b.time.split(":").map(Number);
  start.setHours(h, m, 0, 0);
  const end = new Date(start.getTime() + b.minutes * 60000);
  const fmt = (d) =>
    `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}00`;
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//icy_cutz//booking//EN",
    "BEGIN:VEVENT",
    `UID:${b.id}@icy_cutz`,
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:${service.name} at ${SHOP.name || "icy_cutz"}`,
    SHOP.address ? `LOCATION:${SHOP.address.replace(/[,;]/g, (c) => "\\" + c)}` : "",
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .filter(Boolean)
    .join("\r\n");
  return URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
}

function showConfirmation(b) {
  const service = getService(b.serviceId);
  confirmationEl.innerHTML = `
    <div class="check" aria-hidden="true">✓</div>
    <h2>You're booked!</h2>
    <p><strong class="conf-service"></strong></p>
    <p>${prettyDate(b.date)} at ${prettyTime(b.time)}</p>
    <p class="hint">Booking ID: ${b.id.slice(0, 8)}</p>
    <div class="conf-actions">
      <a class="btn-ghost" id="add-calendar" download="icy_cutz-appointment.ics">Add to calendar</a>
      <button type="button" class="btn-primary btn-inline" id="book-another">Book another</button>
    </div>`;
  confirmationEl.querySelector(".conf-service").textContent = service.name;
  $("add-calendar").href = calendarLink(b, service);
  confirmationEl.hidden = false;
  form.hidden = true;
  document.querySelector(".progress").hidden = true;
  confirmationEl.scrollIntoView({ behavior: "smooth", block: "center" });

  $("book-another").addEventListener("click", () => {
    state.time = null;
    form.reset();
    confirmationEl.hidden = true;
    form.hidden = false;
    document.querySelector(".progress").hidden = false;
    renderSlots();
  });

  renderBookings();
}

// ---- Hero: name, tagline, open now ----
function renderHero() {
  document.title = `${SHOP.name || "icy_cutz"} – Book an Appointment`;
  $("shop-name").textContent = SHOP.name || "icy_cutz";
  $("footer-name").textContent = SHOP.name || "icy_cutz";
  $("shop-tagline").textContent = SHOP.tagline || "";

  const now = new Date();
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const today = HOURS[now.getDay()];
  let text, open = false;
  if (today && nowMins >= toMinutes(today.open) && nowMins < toMinutes(today.close)) {
    open = true;
    text = `Open now · until ${prettyTime(today.close)}`;
  } else {
    // Find the next opening time.
    for (let i = 0; i < 8; i++) {
      const d = new Date();
      d.setDate(d.getDate() + i);
      const h = HOURS[d.getDay()];
      if (!h || (i === 0 && nowMins >= toMinutes(h.open))) continue;
      const when = i === 0 ? "today" : i === 1 ? "tomorrow" : DAY_NAMES[d.getDay()];
      text = `Closed · opens ${when} at ${prettyTime(h.open)}`;
      break;
    }
  }
  if (text) {
    $("open-status").hidden = false;
    $("open-status").classList.toggle("is-open", open);
    $("open-status-text").textContent = text;
  }

  if (SHOP.phone) {
    $("hero-call").hidden = false;
    $("hero-call").href = `tel:${SHOP.phone.replace(/[^\d+]/g, "")}`;
  }
  if (SHOP.instagram) {
    $("hero-instagram").hidden = false;
    $("hero-instagram").href = `https://instagram.com/${encodeURIComponent(SHOP.instagram)}`;
  }
}

// ---- Hours table ----
function renderHours() {
  const rows = $("hours-rows");
  rows.innerHTML = "";
  const todayIdx = new Date().getDay();
  // Monday first
  for (const i of [1, 2, 3, 4, 5, 6, 0]) {
    const h = HOURS[i];
    const tr = document.createElement("tr");
    if (i === todayIdx) tr.className = "today";
    tr.innerHTML = `<th>${DAY_NAMES[i]}${i === todayIdx ? ' <span class="today-tag">Today</span>' : ""}</th>
      <td>${h ? `${prettyTime(h.open)} – ${prettyTime(h.close)}` : '<span class="closed">Closed</span>'}</td>`;
    rows.appendChild(tr);
  }
}

// ---- Gallery ----
async function renderGallery() {
  let photos = [];
  try {
    photos = await BookingStore.getGallery();
  } catch {
    return;
  }
  if (!photos.length) return;
  showSection("gallery");
  const grid = $("gallery-grid");
  grid.innerHTML = "";
  photos.slice(0, 12).forEach((src, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "gallery-item";
    btn.setAttribute("aria-label", `Open photo ${i + 1}`);
    const img = document.createElement("img");
    img.src = src;
    img.alt = `Haircut photo ${i + 1}`;
    img.loading = "lazy";
    btn.appendChild(img);
    btn.addEventListener("click", () => {
      $("lightbox-img").src = src;
      $("lightbox-img").alt = img.alt;
      $("lightbox").showModal();
    });
    grid.appendChild(btn);
  });
}
$("lightbox").addEventListener("click", (e) => {
  if (e.target.id !== "lightbox-img") $("lightbox").close();
});

// ---- About ----
function renderAbout() {
  const about = SHOP.about || {};
  if (!about.text) return;
  showSection("about");
  $("about-title").textContent = about.name ? `Meet ${about.name}` : "About us";
  $("about-text").textContent = about.text;
  if (about.photo) {
    $("about-photo").src = about.photo;
    $("about-photo").alt = about.name ? `${about.name}, barber` : "Our barber";
    $("about-photo").hidden = false;
  }
}

// ---- Visit / contact ----
function renderVisit() {
  const buttons = [];
  const add = (label, href, icon, external) => buttons.push({ label, href, icon, external });
  const ICON = {
    map: svg('<path d="M12 21s-7-6.3-7-12a7 7 0 0 1 14 0c0 5.7-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>'),
    phone: svg('<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2"/>'),
    chat: svg('<path d="M4 20l1.5-4A8 8 0 1 1 9 19.5z"/>'),
    camera: svg('<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="0.8"/>'),
  };

  if (SHOP.address) {
    add("Directions", `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(SHOP.address)}`, ICON.map, true);
  }
  if (SHOP.phone) add("Call", `tel:${SHOP.phone.replace(/[^\d+]/g, "")}`, ICON.phone);
  if (SHOP.whatsapp) add("WhatsApp", `https://wa.me/${SHOP.whatsapp.replace(/\D/g, "")}`, ICON.chat, true);
  if (SHOP.instagram) add("Instagram", `https://instagram.com/${encodeURIComponent(SHOP.instagram)}`, ICON.camera, true);
  if (!SHOP.address && !buttons.length) return;

  showSection("visit");
  if (SHOP.address) {
    $("visit-address").hidden = false;
    $("visit-address").textContent = SHOP.address;
    const iframe = document.createElement("iframe");
    iframe.title = `Map showing ${SHOP.address}`;
    iframe.loading = "lazy";
    iframe.referrerPolicy = "no-referrer-when-downgrade";
    iframe.src = `https://www.google.com/maps?q=${encodeURIComponent(SHOP.address)}&output=embed`;
    $("map-wrap").appendChild(iframe);
    $("map-wrap").hidden = false;
  }
  const wrap = $("contact-buttons");
  for (const b of buttons) {
    const a = document.createElement("a");
    a.className = "contact-btn";
    a.href = b.href;
    if (b.external) {
      a.target = "_blank";
      a.rel = "noopener";
    }
    a.innerHTML = b.icon;
    a.append(b.label);
    wrap.appendChild(a);
  }
}

function showSection(name) {
  $(name).hidden = false;
  document.querySelector(`.section-nav [data-section="${name}"]`).hidden = false;
  observeReveal($(name));
}

// ---- Animations: fade sections in as they scroll into view ----
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const revealer =
  "IntersectionObserver" in window && !reduceMotion
    ? new IntersectionObserver(
        (entries) =>
          entries.forEach((e) => {
            if (e.isIntersecting) {
              e.target.classList.add("visible");
              revealer.unobserve(e.target);
            }
          }),
        { threshold: 0.12 }
      )
    : null;
function observeReveal(el) {
  if (revealer) revealer.observe(el);
  else el.classList.add("visible");
}

// Floating "Book now" on phones when the form is off screen.
function setupFloatingButton() {
  const fab = $("floating-book");
  if (!("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver(([e]) => {
    fab.hidden = e.isIntersecting || !confirmationEl.hidden;
  });
  io.observe($("book"));
}

// ---- Init ----
async function init() {
  document.querySelectorAll(".reveal").forEach(observeReveal);
  try {
    const config = await BookingStore.getConfig();
    SHOP = config.shop || {};
    SERVICES = config.services;
    HOURS = config.hours;
    SLOT_MINUTES = config.slotMinutes;
    DAYS_AHEAD = config.daysAhead;
  } catch (err) {
    errorEl.textContent = err.message;
    return;
  }

  const today = new Date();
  const max = new Date();
  max.setDate(today.getDate() + DAYS_AHEAD);
  dateEl.min = localISODate(today);
  dateEl.max = localISODate(max);
  dateEl.addEventListener("change", () => selectDate(dateEl.value || null));

  renderHero();
  renderServices();
  renderDayChips();
  renderSlots();
  renderBookings();
  renderHours();
  renderGallery();
  renderAbout();
  renderVisit();
  setupFloatingButton();
}

init();
