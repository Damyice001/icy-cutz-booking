# icy_cutz – Barber Booking App

Customers pick a service and a time slot and book an appointment. Barbers log in to a dashboard to see and manage the day's appointments.

## Status: Week 3 (Supabase database + barber dashboard)

- **Front end:** plain HTML, CSS and JavaScript in `public/`, styled black and gold to match the logo.
- **Back end:** Node.js + Express.
- **Database:** Supabase (Postgres). If the Supabase keys aren't set, bookings fall back to `data/bookings.json` so the app still runs locally.
- **Barber login:** works straight away with local accounts (`npm run add-barber`). Once Supabase is set up it switches to Supabase Auth automatically, and only emails in `BARBER_EMAILS` can get in.
- **No double-booking:** the database itself refuses overlapping appointments and time off (a Postgres exclusion constraint), so two customers can never get the same time, even if they click at the same moment.

## Features

**Booking page**
- A hero section with the 3D logo, a gold shimmer on the shop name, a live "Open now / Closed" status, and Book / Call / Instagram buttons
- A sticky section menu, progress steps (Service → Time → Details) and fade-in animations (switched off for people who turn off motion on their device)
- Service cards with icons and prices
- Quick-pick chips for the next 7 open days, plus a calendar for other dates
- A confirmation screen with an "Add to calendar" file
- Sections for opening hours, gallery (with a photo viewer), about the barber, and contact/map. Each one appears only when its details are filled in
- A floating "Book now" button on phones
- Light and dark mode

**Barber dashboard**
- **Day:** appointments, contact links, stats, cancel, and mark as **no-show**
- **Week:** a 7-day grid with daily takings. Click a day to open it
- **Insights:** earnings this week, this month and last month, money booked ahead, average per appointment, no-show rate, and charts of the busiest hours, busiest days and top services
- **Time off:** block a few hours or a whole day. Customers can't book those times

## Your shop details

Edit `SHOP` at the top of [`config.js`](config.js). Any field left as `""` hides its button or section.

| Field | What it shows |
|-------|---------------|
| `name`, `tagline` | Hero heading and subtitle |
| `address` | "Visit us" section with a map and a Directions button |
| `phone` | Call buttons |
| `whatsapp` | WhatsApp button (number with country code, digits only) |
| `instagram` | Instagram buttons (handle without @) |
| `about.name`, `about.text`, `about.photo` | "Meet the barber" section (put the photo in `public/`) |

**Gallery:** create a `public/gallery/` folder and drop photos in (`.jpg`, `.png`, `.webp`). The newest 12 appear automatically.

Services, prices and opening hours are in the same file.

## Run it

Needs Node.js 20 or newer.

```bash
npm install
npm run dev      # restarts when you edit a file
```

- Booking page: http://localhost:3000
- Barber dashboard: http://localhost:3000/dashboard.html

Without a `.env` file everything runs locally: bookings go to `data/bookings.json` and barber accounts to `data/barbers.json`.

## Barber login

Create a login for each barber. Type the password when asked; it's hidden as you type:

```bash
npm run add-barber                                 # add a barber, or change their password
npm run add-barber -- --list                       # list barber emails
npm run add-barber -- --remove someone@example.com # remove a barber (they're logged out straight away)
```

Then open http://localhost:3000/dashboard.html (or tap **Barber login** at the top of the booking page).

How it's kept safe:
- Passwords are stored only as salted scrypt hashes in `data/barbers.json`, which is never committed
- Logins use signed tokens: 8 hours for the session, renewed automatically for up to 30 days
- The same "Wrong email or password" message is shown for unknown emails and wrong passwords, and both take the same time to check
- 10 login attempts per IP every 15 minutes
- The token-signing secret is created automatically in `data/session-secret`. On a live server, set `SESSION_SECRET` in `.env` instead

When you set up Supabase (below), the app uses Supabase's login instead of these local accounts.

## Supabase setup (one time, about 10 minutes)

1. **Create a project.** Sign up at [supabase.com](https://supabase.com) (free plan), click **New project**, and pick a name, database password and region close to the shop.
2. **Create the table.** Open **SQL Editor → New query**, paste everything from [`supabase/schema.sql`](supabase/schema.sql) and click **Run**.
3. **Add a barber account.** Go to **Authentication → Users → Add user → Create new user**. Enter the barber's email and a strong password, and tick **Auto Confirm User**.
4. **Turn off public sign-ups.** Go to **Authentication → Sign In / Providers** and switch off **Allow new users to sign up**, so only accounts you create can exist.
5. **Add your keys.** Copy `.env.example` to `.env` and fill it in from **Project Settings → API Keys** (and **Data API** for the project URL):
   - `SUPABASE_URL` is the project URL
   - `SUPABASE_PUBLISHABLE_KEY` is the publishable key (older projects call it `anon`)
   - `SUPABASE_SECRET_KEY` is a secret key (older projects call it `service_role`). **Keep this private.** It can read and change everything, so it only ever lives in `.env` on the server.
   - `BARBER_EMAILS` is the barber email(s) from step 3, separated by commas
6. **Restart** `npm run dev`. The terminal should say `Bookings stored in: Supabase` and `Barber login: on`.

## Files

| File | What it does |
|------|--------------|
| `server.js` | Express app: serves `public/`, the booking API and the admin API, and validates bookings |
| `auth.js` | Barber login and refresh (Supabase Auth or local accounts) and `requireBarber` middleware for admin routes |
| `auth-local.js` | Local barber accounts: password hashing and signed session tokens |
| `scripts/add-barber.js` | `npm run add-barber`: create, list or remove barber logins |
| `config.js` | Shop details, services, prices, opening hours, slot length and booking window |
| `db/index.js` | Chooses Supabase or file storage depending on `.env` |
| `db/supabase.js` | Reads and writes the `bookings` table in Supabase |
| `db/file.js` | Same functions, but stores bookings in `data/bookings.json` |
| `supabase/schema.sql` | Table (bookings + time off), overlap rule and Row Level Security |
| `.env.example` | Template for your Supabase keys |
| `public/index.html`, `app.js`, `storage.js` | Customer booking page |
| `public/dashboard.html`, `dashboard.js` | Barber dashboard: day, week, insights, time off |
| `public/theme.js` | Light/dark mode switch |
| `public/style.css`, `logo-3d.png` | Styling and the 3D logo (`logo.jpg` is the untouched original) |

## API

### Public

| Method | Path | What it does |
|--------|------|--------------|
| `GET` | `/api/config` | Shop details, services, opening hours and booking settings |
| `GET` | `/api/gallery` | Photo paths from `public/gallery/`, newest first |
| `GET` | `/api/bookings?date=YYYY-MM-DD` | Taken time on that date (bookings and time off): `[{ time, minutes }]`. No customer details |
| `GET` | `/api/bookings/:id` | One booking, with full details (the customer's browser keeps its own IDs) |
| `POST` | `/api/bookings` | Create a booking. Body: `{ serviceId, date, time, name, email, phone? }` |
| `DELETE` | `/api/bookings/:id` | Cancel a booking |

### Barber login

| Method | Path | What it does |
|--------|------|--------------|
| `GET` | `/api/auth/status` | Whether login is set up (`loginMode`: `supabase`, `local` or `none`) and which storage is in use |
| `POST` | `/api/auth/login` | Body `{ email, password }`. Returns `{ accessToken, refreshToken, expiresAt, email }` |
| `POST` | `/api/auth/refresh` | Body `{ refreshToken }`. Returns a new session |

### Admin (send `Authorization: Bearer <accessToken>`)

| Method | Path | What it does |
|--------|------|--------------|
| `GET` | `/api/admin/bookings?date=YYYY-MM-DD` | Everything that day, with customer details |
| `GET` | `/api/admin/bookings?from=…&to=…` | Everything in a date range (up to one year) |
| `PATCH` | `/api/admin/bookings/:id` | Body `{ status: "no_show" }` or `{ status: "booked" }` |
| `DELETE` | `/api/admin/bookings/:id` | Cancel a booking or remove time off |
| `POST` | `/api/admin/blocks` | Block off time. Body `{ date, allDay: true, reason? }` or `{ date, from: "HH:MM", to: "HH:MM", reason? }` |

Each row has `kind` (`"booking"` or `"block"`), `status` (`"booked"` or `"no_show"`) and `price` (the price at the time of booking, so later price changes don't rewrite past earnings).

Errors come back as `{ "error": "message" }` with status `400` (bad input), `401`/`403` (not logged in / not a barber), `404` (not found), `409` (slot taken), `429` (too many login attempts) or `503` (login not set up).

## Security notes

- Row Level Security is on for `bookings` with no policies, so the public key can't read or change any booking. Everything goes through the Express server.
- The public slot list never includes names, emails or phone numbers.
- Barber sessions are kept in `sessionStorage`, so they're forgotten when the tab closes.
- Login is limited to 10 attempts per IP every 15 minutes.

## Roadmap

- [x] Week 1: booking page, bookings saved in the browser
- [x] Week 2: Node + Express API
- [x] Week 3: Supabase database + barber login and dashboard (plus week view, insights, no-shows, time off)
- [ ] Week 4: Email confirmations, deploy, README polish, add to portfolio
