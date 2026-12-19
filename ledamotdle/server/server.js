// Ledamotdle stats server.
//
// Zero dependencies: uses Node's built-in http + SQLite (requires Node >= 22.13).
//   POST /api/guess  { memberId, guess, mode }  -> 204   (records one guess)
//   GET  /api/stats                             -> aggregated guess counts
// Anything else is served as a static file from STATIC_DIR (the Vite build),
// so one process can host the whole site. If a reverse proxy (nginx, Caddy…)
// already serves the static files, just proxy /api/ to this process.
//
// Environment variables:
//   PORT         default 8787
//   HOST         default 127.0.0.1 (set to 0.0.0.0 to listen on all interfaces)
//   STATIC_DIR   default ../dist
//   DB_PATH      default ../data/stats.db
//   TRUST_PROXY  set to 1 when behind a reverse proxy, so rate limiting uses X-Forwarded-For

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? "127.0.0.1";
const STATIC_DIR = path.resolve(process.env.STATIC_DIR ?? path.join(APP_ROOT, "dist"));
const DB_PATH = path.resolve(process.env.DB_PATH ?? path.join(APP_ROOT, "data", "stats.db"));
const TRUST_PROXY = process.env.TRUST_PROXY === "1";

const STATS_CACHE_MS = 30_000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 60; // a round takes >= 2 s, so a real player makes at most ~30/min
const MAX_BODY_BYTES = 1024;
const MODES = new Set(["daily", "endless"]);

// --- Members: the server's own copy decides the correct party, never the client. ---

function loadMembers() {
  const candidates = [path.join(STATIC_DIR, "ledamoter.json"), path.join(APP_ROOT, "public", "ledamoter.json")];
  const file = candidates.find((f) => fs.existsSync(f));
  if (!file) throw new Error(`ledamoter.json not found in: ${candidates.join(", ")}`);
  const list = JSON.parse(fs.readFileSync(file, "utf8"));
  const partyById = new Map(list.filter((m) => m?.id && m?.party).map((m) => [m.id, m.party]));
  console.log(`Loaded ${partyById.size} members from ${file}`);
  return partyById;
}

const partyById = loadMembers();
const validParties = new Set(partyById.values());

// --- Database ---

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS guesses (
    id            INTEGER PRIMARY KEY,
    member_id     TEXT    NOT NULL,
    actual_party  TEXT    NOT NULL,
    guessed_party TEXT    NOT NULL,
    mode          TEXT    NOT NULL,
    created_at    INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS guesses_member ON guesses (member_id, guessed_party);
`);

const insertGuess = db.prepare(
  "INSERT INTO guesses (member_id, actual_party, guessed_party, mode, created_at) VALUES (?, ?, ?, ?, ?)"
);
const memberCounts = db.prepare(
  "SELECT member_id AS key, guessed_party AS guess, COUNT(*) AS n FROM guesses GROUP BY member_id, guessed_party"
);
const partyCounts = db.prepare(
  "SELECT actual_party AS key, guessed_party AS guess, COUNT(*) AS n FROM guesses GROUP BY actual_party, guessed_party"
);

function nest(rows) {
  const out = {};
  for (const { key, guess, n } of rows) (out[key] ??= {})[guess] = Number(n);
  return out;
}

let statsCache = null;
let statsCachedAt = 0;

function getStats() {
  const now = Date.now();
  if (statsCache && now - statsCachedAt < STATS_CACHE_MS) return statsCache;
  const parties = nest(partyCounts.all());
  let totalGuesses = 0;
  for (const counts of Object.values(parties)) for (const n of Object.values(counts)) totalGuesses += n;
  statsCache = JSON.stringify({ totalGuesses, parties, members: nest(memberCounts.all()) });
  statsCachedAt = now;
  return statsCache;
}

// --- Rate limiting (in memory, per IP, fixed window) ---

const hits = new Map();

function clientIp(req) {
  if (TRUST_PROXY) {
    const fwd = req.headers["x-forwarded-for"];
    if (typeof fwd === "string" && fwd) return fwd.split(",")[0].trim();
  }
  return req.socket.remoteAddress ?? "unknown";
}

function rateLimited(ip) {
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || now - entry.start > RATE_LIMIT_WINDOW_MS) {
    hits.set(ip, { start: now, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_LIMIT_MAX;
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of hits) if (now - entry.start > RATE_LIMIT_WINDOW_MS) hits.delete(ip);
}, RATE_LIMIT_WINDOW_MS).unref();

// --- HTTP helpers ---

function send(res, status, body = "", headers = {}) {
  res.writeHead(status, headers);
  res.end(body);
}

function sendJson(res, status, json, headers = {}) {
  send(res, status, json, { "Content-Type": "application/json; charset=utf-8", ...headers });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function handleGuess(req, res) {
  if (rateLimited(clientIp(req))) return sendJson(res, 429, '{"error":"Too many requests"}');

  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch {
    return sendJson(res, 400, '{"error":"Invalid JSON"}');
  }

  const { memberId, guess, mode } = body ?? {};
  const actual = typeof memberId === "string" ? partyById.get(memberId) : undefined;
  if (!actual || !validParties.has(guess) || !MODES.has(mode)) {
    return sendJson(res, 400, '{"error":"Invalid guess"}');
  }

  insertGuess.run(memberId, actual, guess, mode, Date.now());
  send(res, 204);
}

// --- Static files ---

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

function cacheControl(urlPath) {
  if (urlPath.startsWith("/assets/")) return "public, max-age=31536000, immutable"; // hashed by Vite
  if (urlPath.startsWith("/images/")) return "public, max-age=604800";
  return "no-cache";
}

function serveStatic(req, res, urlPath) {
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method Not Allowed");

  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return send(res, 400, "Bad Request");
  }
  let file = path.join(STATIC_DIR, path.normalize(decoded));
  if (file !== STATIC_DIR && !file.startsWith(STATIC_DIR + path.sep)) return send(res, 403, "Forbidden");

  fs.stat(file, (err, stat) => {
    if (!err && stat.isDirectory()) {
      file = path.join(file, "index.html");
    } else if (err) {
      return send(res, 404, "Not Found");
    }
    fs.stat(file, (err2, st) => {
      if (err2 || !st.isFile()) return send(res, 404, "Not Found");
      res.writeHead(200, {
        "Content-Type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream",
        "Content-Length": st.size,
        "Cache-Control": cacheControl(urlPath),
      });
      if (req.method === "HEAD") return res.end();
      fs.createReadStream(file).pipe(res);
    });
  });
}

// --- Server ---

const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? "/", "http://localhost");
  try {
    if (pathname === "/api/guess") {
      if (req.method !== "POST") return send(res, 405, "", { Allow: "POST" });
      return await handleGuess(req, res);
    }
    if (pathname === "/api/stats") {
      if (req.method !== "GET") return send(res, 405, "", { Allow: "GET" });
      return sendJson(res, 200, getStats(), { "Cache-Control": "public, max-age=30" });
    }
    if (pathname.startsWith("/api/")) return sendJson(res, 404, '{"error":"Not found"}');
    serveStatic(req, res, pathname);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) sendJson(res, 500, '{"error":"Internal error"}');
    else res.destroy();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Ledamotdle server on http://${HOST}:${PORT} (static: ${STATIC_DIR}, db: ${DB_PATH})`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  server.closeIdleConnections();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
