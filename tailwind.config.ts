import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        background: "#09090B",
        surface: "#121215",
        card: "#18181B",
        line: "#27272A",
        ink: "#F4F4F5",
        muted: "#A1A1AA",
        brand: {
          DEFAULT: "#6366F1",
          soft: "#818CF8",
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      boxShadow: {
        focus: "0 0 0 1px rgba(99,102,241,0.35), 0 8px 40px -16px rgba(99,102,241,0.45)",
        card: "0 1px 0 0 rgba(255,255,255,0.055) inset, 0 14px 44px -26px rgba(0,0,0,0.95)",
      },
      keyframes: {
        "fade-up": {
          from: { opacity: "0", transform: "translateY(6px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        shake: {
          "0%,100%": { transform: "translateX(0)" },
          "20%": { transform: "translateX(-6px)" },
          "40%": { transform: "translateX(6px)" },
          "60%": { transform: "translateX(-4px)" },
          "80%": { transform: "translateX(4px)" },
        },
        "pulse-ring": {
          "0%": { opacity: "0.6", transform: "scale(0.96)" },
          "70%": { opacity: "0", transform: "scale(1.12)" },
          "100%": { opacity: "0", transform: "scale(1.12)" },
        },
      },
      animation: {
        "fade-up": "fade-up 0.28s ease-out both",
        shake: "shake 0.32s ease-in-out",
        "pulse-ring": "pulse-ring 1.4s ease-out infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
