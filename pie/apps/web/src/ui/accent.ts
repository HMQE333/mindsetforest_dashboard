import type { Accent } from "@/core/types";

/** Tailwind needs literal class names, so every accent is spelled out. */
export const accentText: Record<Accent, string> = {
  violet: "text-violet", magenta: "text-magenta", cyan: "text-cyan", mint: "text-mint",
  amber: "text-amber", coral: "text-coral", indigo: "text-indigo", neutral: "text-dim",
};
export const accentBg: Record<Accent, string> = {
  violet: "bg-violet", magenta: "bg-magenta", cyan: "bg-cyan", mint: "bg-mint",
  amber: "bg-amber", coral: "bg-coral", indigo: "bg-indigo", neutral: "bg-dim",
};
export const accentSoft: Record<Accent, string> = {
  violet: "bg-violet/15", magenta: "bg-magenta/15", cyan: "bg-cyan/15", mint: "bg-mint/15",
  amber: "bg-amber/15", coral: "bg-coral/15", indigo: "bg-indigo/15", neutral: "bg-raised",
};
export const accentThumb: Record<Accent, string> = {
  violet: "from-violet/70 to-magenta/50", magenta: "from-magenta/70 to-coral/40", cyan: "from-cyan/60 to-indigo/50",
  mint: "from-mint/60 to-cyan/40", amber: "from-amber/70 to-coral/50", coral: "from-coral/70 to-magenta/40",
  indigo: "from-indigo/70 to-violet/50", neutral: "from-raised to-line",
};
export const ACCENTS: Accent[] = ["violet", "magenta", "cyan", "mint", "amber", "coral", "indigo", "neutral"];
