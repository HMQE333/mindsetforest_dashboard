import type { Config } from "tailwindcss";

// Palette from MindsetForest (deep navy, violet -> magenta, category hues);
// form follows Apple: few borders, generous space, quiet type.
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["Inter", "-apple-system", "BlinkMacSystemFont", "system-ui", "sans-serif"] },
      colors: {
        bg: "hsl(var(--bg) / <alpha-value>)",
        surface: "hsl(var(--surface) / <alpha-value>)",
        raised: "hsl(var(--raised) / <alpha-value>)",
        line: "hsl(var(--line) / <alpha-value>)",
        ink: "hsl(var(--ink) / <alpha-value>)",
        dim: "hsl(var(--dim) / <alpha-value>)",
        faint: "hsl(var(--faint) / <alpha-value>)",
        violet: "hsl(var(--violet) / <alpha-value>)",
        magenta: "hsl(var(--magenta) / <alpha-value>)",
        cyan: "hsl(var(--cyan) / <alpha-value>)",
        mint: "hsl(var(--mint) / <alpha-value>)",
        amber: "hsl(var(--amber) / <alpha-value>)",
        coral: "hsl(var(--coral) / <alpha-value>)",
        indigo: "hsl(var(--indigo) / <alpha-value>)",
      },
      borderRadius: { card: "22px" },
      boxShadow: {
        card: "0 1px 0 0 hsl(0 0% 100% / 0.04) inset, 0 12px 32px -18px hsl(230 60% 2% / 0.9)",
        lift: "0 1px 0 0 hsl(0 0% 100% / 0.06) inset, 0 24px 48px -20px hsl(230 60% 2% / 0.95)",
      },
    },
  },
  plugins: [],
} satisfies Config;
