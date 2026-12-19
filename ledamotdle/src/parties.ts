export const PARTY_LABELS: Record<string, string> = {
  S: "Socialdemokraterna",
  M: "Moderaterna",
  SD: "Sverigedemokraterna",
  C: "Centerpartiet",
  V: "Vänsterpartiet",
  KD: "Kristdemokraterna",
  MP: "Miljöpartiet",
  L: "Liberalerna",
  "-": "Oberoende",
};

export const PARTY_LOGOS: Record<string, string> = {
  S: "s_logo",
  M: "m_logo",
  SD: "sd_logo",
  C: "c_logo",
  V: "v_logo",
  KD: "kd_logo",
  MP: "mp_logo",
  L: "l_logo",
};

// Based on each party's brand colour, nudged apart so they stay distinguishable
// on the dark background (S/V are both red, M/KD/L are all blue).
export const PARTY_COLORS: Record<string, string> = {
  S: "#ED1B34",
  M: "#7DD3FC",
  SD: "#F5D90A",
  C: "#00A651",
  V: "#9F1239",
  KD: "#6D5BD0",
  MP: "#84CC16",
  L: "#2563EB",
  "-": "#94A3B8",
};

export const PARTY_ORDER = ["S", "M", "SD", "C", "V", "KD", "MP", "L", "-"];

export function partyName(p: string): string {
  return PARTY_LABELS[p] ?? p;
}

export function partyShort(p: string): string {
  return p === "-" ? "Obero." : p;
}

export function partyLogoUrl(p: string): string | null {
  return PARTY_LOGOS[p] ? `/images/partier/${PARTY_LOGOS[p]}.png` : null;
}
