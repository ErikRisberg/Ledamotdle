import type { Ledamot } from "./types";
import type { StatsData } from "./stats";
import { PARTY_COLORS, PARTY_ORDER, partyLogoUrl, partyName, partyShort } from "./parties";

export type StatsViewOptions = {
  /** Members/parties with fewer guesses are left out of rankings (too noisy). */
  minMemberGuesses: number;
  minPartyGuesses: number;
  emptyText: string;
};

type Counts = Record<string, number>;
type MemberRow = { member: Ledamot; counts: Counts; total: number; correct: number; accuracy: number };
type SortMode = "hard" | "easy" | "most";

const PAGE_SIZE = 20;
const nf = new Intl.NumberFormat("sv-SE");

const sum = (c: Counts | undefined) => Object.values(c ?? {}).reduce((a, b) => a + b, 0);
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

function color(p: string): string {
  return PARTY_COLORS[p] ?? "#64748B";
}

function logo(p: string, size = "w-5 h-5"): string {
  const url = partyLogoUrl(p);
  return url ? `<img src="${url}" alt="" class="${size} object-contain shrink-0" />` : "";
}

function dot(p: string): string {
  return `<span class="inline-block w-2 h-2 rounded-full shrink-0" style="background:${color(p)}"></span>`;
}

/** Guesses sorted by count, with the correct party always first so bars line up. */
function orderedGuesses(counts: Counts, correct: string): [string, number][] {
  return Object.entries(counts)
    .filter(([, n]) => n > 0)
    .sort(([a, x], [b, y]) => (a === correct ? -1 : b === correct ? 1 : y - x));
}

function stackedBar(counts: Counts, correct: string): string {
  const total = sum(counts);
  const entries = orderedGuesses(counts, correct);
  const label = entries.map(([p, n]) => `${partyName(p)} ${pct(n, total)}%`).join(", ");
  const segments = entries
    .map(([p, n]) => {
      const w = (n / total) * 100;
      return `<div class="h-full" style="width:${w}%;background:${color(p)}" title="${escapeHtml(partyName(p))}: ${pct(n, total)}% (${nf.format(n)})"></div>`;
    })
    .join("");
  return `<div class="flex h-2.5 w-full rounded-full overflow-hidden bg-slate-800" role="img" aria-label="Gissningar: ${escapeHtml(label)}">${segments}</div>`;
}

function wrongGuessesText(counts: Counts, correct: string, max = 3): string {
  const total = sum(counts);
  const wrong = orderedGuesses(counts, correct).filter(([p]) => p !== correct).slice(0, max);
  if (wrong.length === 0) return `<span class="text-emerald-400">Alltid rätt hittills</span>`;
  return (
    `<span class="text-slate-500">Gissas som</span> ` +
    wrong
      .map(
        ([p, n]) =>
          `<span class="inline-flex items-center gap-1 whitespace-nowrap">${dot(p)}${escapeHtml(partyShort(p))} ${pct(n, total)}%</span>`
      )
      .join(" ")
  );
}

function accuracyClass(acc: number): string {
  if (acc >= 75) return "text-emerald-400";
  if (acc >= 50) return "text-amber-300";
  return "text-rose-400";
}

function card(inner: string, extra = ""): string {
  return `<section class="rounded-2xl bg-slate-900 ring-1 ring-white/10 p-4 ${extra}">${inner}</section>`;
}

function renderSummary(data: StatsData, opts: StatsViewOptions): string {
  let correct = 0;
  for (const [party, counts] of Object.entries(data.parties)) correct += counts[party] ?? 0;
  const acc = pct(correct, data.totalGuesses);

  const confusions: { actual: string; guessed: string; share: number }[] = [];
  for (const [actual, counts] of Object.entries(data.parties)) {
    const total = sum(counts);
    if (total < opts.minPartyGuesses) continue;
    for (const [guessed, n] of Object.entries(counts)) {
      if (guessed !== actual) confusions.push({ actual, guessed, share: n / total });
    }
  }
  confusions.sort((a, b) => b.share - a.share);

  const confusionList = confusions.length
    ? confusions
        .slice(0, 5)
        .map(
          (c) => `
        <li class="flex items-center gap-2 text-sm">
          ${logo(c.actual)}<span class="font-semibold">${escapeHtml(partyShort(c.actual))}</span>
          <span class="text-slate-500">gissas som</span>
          ${logo(c.guessed)}<span class="font-semibold">${escapeHtml(partyShort(c.guessed))}</span>
          <span class="ml-auto tabular-nums text-slate-300">${Math.round(c.share * 100)}%</span>
        </li>`
        )
        .join("")
    : `<li class="text-sm text-slate-500">För lite data än.</li>`;

  return `
    <div class="grid grid-cols-2 gap-3">
      ${card(`<div class="text-xs text-slate-400">Gissningar</div><div class="text-2xl font-semibold tabular-nums">${nf.format(data.totalGuesses)}</div>`)}
      ${card(`<div class="text-xs text-slate-400">Andel rätt</div><div class="text-2xl font-semibold tabular-nums ${accuracyClass(acc)}">${acc}%</div>`)}
    </div>
    ${card(`
      <h3 class="text-sm font-semibold text-slate-300 mb-3">Vanligaste förväxlingarna</h3>
      <ul class="space-y-2">${confusionList}</ul>
    `)}
  `;
}

function renderParties(data: StatsData): string {
  const parties = PARTY_ORDER.filter((p) => sum(data.parties[p]) > 0);
  const cards = parties
    .map((p) => {
      const counts = data.parties[p];
      const total = sum(counts);
      const acc = pct(counts[p] ?? 0, total);
      return `
      <div class="space-y-2">
        <div class="flex items-center gap-2">
          ${logo(p)}
          <span class="font-semibold">${escapeHtml(partyName(p))}</span>
          <span class="ml-auto font-semibold tabular-nums ${accuracyClass(acc)}">${acc}% rätt</span>
        </div>
        ${stackedBar(counts, p)}
        <div class="flex items-start justify-between gap-3 text-xs">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1">${wrongGuessesText(counts, p)}</div>
          <span class="text-slate-500 tabular-nums whitespace-nowrap">${nf.format(total)} st</span>
        </div>
      </div>`;
    })
    .join(`<hr class="border-white/5" />`);

  return card(`
    <h3 class="text-sm font-semibold text-slate-300 mb-1">Per parti</h3>
    <p class="text-xs text-slate-500 mb-4">Vad gissar man när ledamoten tillhör partiet?</p>
    <div class="space-y-4">${cards}</div>
  `);
}

function memberRowHtml(row: MemberRow): string {
  const { member, counts, total, accuracy } = row;
  return `
    <li class="flex gap-3 py-3">
      <img src="${escapeHtml(member.imageLocal)}" alt="" loading="lazy" decoding="async"
        class="w-12 h-16 rounded-lg object-cover bg-slate-800 shrink-0" />
      <div class="min-w-0 flex-1 space-y-1.5">
        <div class="flex items-baseline gap-2">
          <span class="font-semibold truncate">${escapeHtml(member.namn)}</span>
          <span class="ml-auto font-semibold tabular-nums ${accuracyClass(accuracy)}">${accuracy}%</span>
        </div>
        <div class="flex items-center gap-1.5 text-xs text-slate-400">
          ${logo(member.party, "w-4 h-4")}${escapeHtml(partyName(member.party))}
          <span class="ml-auto tabular-nums whitespace-nowrap">${nf.format(total)} ${total === 1 ? "gissning" : "gissningar"}</span>
        </div>
        ${stackedBar(counts, member.party)}
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">${wrongGuessesText(counts, member.party)}</div>
      </div>
    </li>`;
}

function mountMemberList(host: HTMLElement, data: StatsData, members: Ledamot[], opts: StatsViewOptions) {
  const rows: MemberRow[] = [];
  for (const member of members) {
    const counts = data.members[member.id];
    const total = sum(counts);
    if (!counts || total === 0) continue;
    const correct = counts[member.party] ?? 0;
    rows.push({ member, counts, total, correct, accuracy: pct(correct, total) });
  }

  host.innerHTML = card(`
    <h3 class="text-sm font-semibold text-slate-300 mb-1">Per ledamot</h3>
    ${
      opts.minMemberGuesses > 1
        ? `<p class="text-xs text-slate-500">Svårast och lättast kräver minst ${opts.minMemberGuesses} gissningar.</p>`
        : ""
    }
    <div class="flex gap-2 mt-3 mb-1">
      <input data-role="search" type="search" placeholder="Sök namn…" aria-label="Sök ledamot"
        class="min-w-0 flex-1 rounded-lg bg-slate-800 ring-1 ring-white/10 px-3 py-2 text-sm placeholder:text-slate-500 focus:outline-none focus:ring-slate-400" />
      <select data-role="sort" aria-label="Sortering"
        class="rounded-lg bg-slate-800 ring-1 ring-white/10 px-2 py-2 text-sm focus:outline-none focus:ring-slate-400">
        <option value="hard">Svårast</option>
        <option value="easy">Lättast</option>
        <option value="most">Flest gissningar</option>
      </select>
    </div>
    <ul data-role="list" class="divide-y divide-white/5"></ul>
    <button data-role="more" type="button"
      class="hidden w-full mt-2 rounded-xl px-3 py-2 text-sm font-medium bg-slate-800 hover:bg-slate-700 ring-1 ring-white/10">
      Visa fler
    </button>
  `);

  const search = host.querySelector<HTMLInputElement>('[data-role="search"]')!;
  const sort = host.querySelector<HTMLSelectElement>('[data-role="sort"]')!;
  const list = host.querySelector<HTMLUListElement>('[data-role="list"]')!;
  const more = host.querySelector<HTMLButtonElement>('[data-role="more"]')!;
  let limit = PAGE_SIZE;

  function visibleRows(): MemberRow[] {
    const mode = sort.value as SortMode;
    const q = search.value.trim().toLocaleLowerCase("sv-SE");
    let result = q ? rows.filter((r) => r.member.namn.toLocaleLowerCase("sv-SE").includes(q)) : [...rows];
    // When searching, show the member regardless of sample size.
    if (!q && mode !== "most") result = result.filter((r) => r.total >= opts.minMemberGuesses);
    const byTotal = (a: MemberRow, b: MemberRow) => b.total - a.total;
    if (mode === "hard") result.sort((a, b) => a.accuracy - b.accuracy || byTotal(a, b));
    else if (mode === "easy") result.sort((a, b) => b.accuracy - a.accuracy || byTotal(a, b));
    else result.sort(byTotal);
    return result;
  }

  function render() {
    const all = visibleRows();
    list.innerHTML = all.length
      ? all.slice(0, limit).map(memberRowHtml).join("")
      : `<li class="py-6 text-center text-sm text-slate-500">Inga ledamöter att visa än.</li>`;
    more.classList.toggle("hidden", all.length <= limit);
  }

  search.addEventListener("input", () => {
    limit = PAGE_SIZE;
    render();
  });
  sort.addEventListener("change", () => {
    limit = PAGE_SIZE;
    render();
  });
  more.addEventListener("click", () => {
    limit += PAGE_SIZE;
    render();
  });
  render();
}

export function renderStats(container: HTMLElement, data: StatsData, members: Ledamot[], opts: StatsViewOptions) {
  if (data.totalGuesses === 0) {
    container.innerHTML = `<p class="py-16 text-center text-slate-400">${escapeHtml(opts.emptyText)}</p>`;
    return;
  }
  container.innerHTML = `
    <div class="space-y-4">
      ${renderSummary(data, opts)}
      ${renderParties(data)}
      <div data-role="members"></div>
    </div>`;
  mountMemberList(container.querySelector<HTMLElement>('[data-role="members"]')!, data, members, opts);
}
