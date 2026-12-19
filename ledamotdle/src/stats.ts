import type { Ledamot } from "./types";

/** key (party or member id) -> guessed party -> number of guesses */
export type GuessCounts = Record<string, Record<string, number>>;

export type StatsData = {
  totalGuesses: number;
  /** actual party -> guessed party -> count */
  parties: GuessCounts;
  /** member id -> guessed party -> count */
  members: GuessCounts;
};

export type GameMode = "daily" | "endless";

const LOCAL_KEY = "ledamotdle:stats:v1";

function emptyStats(): StatsData {
  return { totalGuesses: 0, parties: {}, members: {} };
}

function isStatsData(x: unknown): x is StatsData {
  const s = x as StatsData;
  return (
    !!s &&
    typeof s.totalGuesses === "number" &&
    typeof s.parties === "object" &&
    typeof s.members === "object"
  );
}

export function loadLocalStats(): StatsData {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isStatsData(parsed)) return parsed;
    }
  } catch {
    // Storage blocked or corrupt — start fresh.
  }
  return emptyStats();
}

function saveLocalStats(stats: StatsData) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(stats));
  } catch {
    // Private mode / quota: personal stats just won't persist.
  }
}

function bump(counts: GuessCounts, key: string, guess: string) {
  const row = (counts[key] ??= {});
  row[guess] = (row[guess] ?? 0) + 1;
}

/** Records a guess locally and reports it to the server (fire-and-forget). */
export function recordGuess(member: Ledamot, guess: string, mode: GameMode) {
  const stats = loadLocalStats();
  stats.totalGuesses += 1;
  bump(stats.parties, member.party, guess);
  bump(stats.members, member.id, guess);
  saveLocalStats(stats);

  void fetch("/api/guess", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ memberId: member.id, guess, mode }),
    keepalive: true,
  }).catch(() => {
    // Offline or server down — the game keeps working without global stats.
  });
}

export async function fetchGlobalStats(): Promise<StatsData> {
  const res = await fetch("/api/stats");
  if (!res.ok) throw new Error(`Stats request failed: ${res.status}`);
  const data: unknown = await res.json();
  if (!isStatsData(data)) throw new Error("Malformed stats response");
  return data;
}
