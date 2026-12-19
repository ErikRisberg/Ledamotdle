# Ledamotdle

A daily guessing game about the Swedish Riksdag: you're shown a member of parliament (*riksdagsledamot*) and have to guess which party they belong to.

Live at **[ledamotdle.se](https://ledamotdle.se/)**.

## Features

- **📅 Daily**: the same 10 members for every player each day (seeded from the UTC date), with a countdown to the next one and a Wordle-style 🟩🟥 share text.
- **♾️ Endless**: random members with no repeats until you've seen everyone. Tracks score, accuracy and streaks.
- **📊 Statistik**:
  - **Mina**: your own guesses, saved in the browser (localStorage).
  - **Alla spelare**: every player's guesses, collected by the stats server.
  - Both tabs show:
    - the most common party mix-ups ("L gissas som C 18%")
    - a per-party breakdown of what people guess
    - a searchable per-member list sorted by hardest, easiest or most guessed

## Tech stack

- **Frontend:** Vite, TypeScript and Tailwind CSS v4. No framework.
- **Backend:** one dependency-free Node script (`server/server.js`) that uses Node's built-in `http` and `node:sqlite` modules.
- **Data:** member data and portraits come from the Riksdag's open data. Photos: Sveriges riksdag.

```
ledamotdle/
├── public/
│   ├── ledamoter.json        # members: id, name, party, image path
│   └── images/               # portraits (webp) and party logos
├── server/server.js          # stats API + static file server
└── src/
    ├── main.ts               # game logic and layout
    ├── parties.ts            # party names, logos, colours
    ├── stats.ts              # local stats + API client
    └── statsView.ts          # statistics page rendering
```

## Running locally

Requires **Node.js 22.13 or newer**, because the server uses the built-in SQLite module.

```sh
cd ledamotdle
npm ci
npm run dev:server   # stats API on http://127.0.0.1:8787
npm run dev          # Vite dev server; forwards /api to the stats API
```

The game still works without the stats server. Guesses just won't be recorded globally, and the "Alla spelare" tab will show an error.

## Deploying

Build the frontend, then start the server:

```sh
cd ledamotdle
npm ci
npm run build        # outputs to dist/
npm start            # serves dist/ and the /api endpoints on port 8787
```

The server can host the whole site by itself, but it listens only on `127.0.0.1` by default. Expose it through a reverse proxy, or set `HOST=0.0.0.0`.

### Configuration

| Variable      | Default          | Description                                                                 |
|---------------|------------------|-----------------------------------------------------------------------------|
| `PORT`        | `8787`           | Port to listen on                                                           |
| `HOST`        | `127.0.0.1`      | Interface to bind to; `0.0.0.0` listens on all interfaces                   |
| `STATIC_DIR`  | `dist/`          | Directory with the built site                                               |
| `DB_PATH`     | `data/stats.db`  | SQLite database file; the folder is created automatically                   |
| `TRUST_PROXY` | unset            | Set to `1` behind a reverse proxy so rate limiting uses `X-Forwarded-For` |

### Behind nginx or Caddy

If a reverse proxy already serves `dist/`, only forward the API:

```nginx
location /api/ {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

Then run the server with `TRUST_PROXY=1`.

### Keep it running (systemd)

```ini
# /etc/systemd/system/ledamotdle.service
[Unit]
Description=Ledamotdle
After=network.target

[Service]
WorkingDirectory=/path/to/Ledamotdle/ledamotdle
ExecStart=/usr/bin/node server/server.js
Environment=TRUST_PROXY=1
Restart=on-failure
User=ledamotdle

[Install]
WantedBy=multi-user.target
```

```sh
sudo systemctl enable --now ledamotdle
```

### Updating

```sh
git pull
cd ledamotdle && npm ci && npm run build
sudo systemctl restart ledamotdle   # needed when server/ or ledamoter.json changed
```

## Stats API

| Method | Path         | Body / response                                                            |
|--------|--------------|----------------------------------------------------------------------------|
| `POST` | `/api/guess` | `{ "memberId": "<uuid>", "guess": "M", "mode": "daily" \| "endless" }` → `204` |
| `GET`  | `/api/stats` | `{ totalGuesses, parties: { actual: { guessed: n } }, members: { id: { guessed: n } } }` |

Each guess is stored as one row in the `guesses` table:

| Column                       | Meaning                                  |
|------------------------------|------------------------------------------|
| `member_id`                  | Which member was shown                   |
| `actual_party`               | The member's real party                  |
| `guessed_party`              | The party the player picked              |
| `mode`                       | `daily` or `endless`                     |
| `created_at`                 | Time of the guess (ms since epoch)       |

Because every guess is kept, you can run your own queries later:

```sh
sqlite3 data/stats.db "SELECT actual_party, guessed_party, COUNT(*) FROM guesses GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 10;"
```

## Good to know

- **The server decides what's correct.** It looks up each member's party in its own copy of `ledamoter.json` and ignores what the browser claims. Unknown members or parties are rejected.
- **Rate limit:** each IP can record at most 60 guesses per minute. A real player makes about 30, since each round takes at least 2 seconds.
- **Stats are cached:** `/api/stats` is cached for 30 seconds, so new guesses take up to half a minute to show up.
- **Minimum sample size:** in "Alla spelare", a member needs at least 5 guesses to appear under hardest or easiest. A party needs at least 20 before it's counted among the most common mix-ups.
- **Daily replays count twice.** Refreshing and replaying the daily records those guesses again; the daily isn't locked after it's finished yet.
- **Party changes are kept as they were.** If a member switches party and `ledamoter.json` is updated, older guesses keep the party the member had at the time. The per-party view stays historically correct.
- **Backups:** the database is a single file in WAL mode. Back it up with `sqlite3 data/stats.db ".backup backup.db"` rather than copying the file while the server runs.
- **Personal stats stay in the browser.** "Mina" uses localStorage, so it's per device and is lost if site data is cleared.
- **Large portraits:** the per-member list loads full-size portraits (about 150 KB each) lazily as you scroll. Generating small thumbnails would make it faster.
