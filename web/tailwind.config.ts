import type { Config } from "tailwindcss";

// Gabinete de minerales: mismo mundo que el launcher de escritorio.
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-geist-sans)", "Segoe UI", "system-ui", "sans-serif"],
        display: ["var(--font-geist-sans)", "Segoe UI", "system-ui", "sans-serif"],
        mono: ["var(--font-geist-mono)", "Consolas", "monospace"],
      },
      colors: {
        canvas: {
          DEFAULT: "#131415",
          raised: "#1a1b1d",
          deep: "#0e0f10",
          lift: "#222326",
        },
        ink: {
          DEFAULT: "#ecebe8",
          soft: "#d2d1cd",
          muted: "#aaa9a5",
          faint: "#92918d",
        },
        line: "#2c2d30",
        "line-strong": "#45464a",
        gold: {
          50: "#fbefe7",
          100: "#f6dac8",
          200: "#efb894",
          300: "#e79868",
          400: "#de7a45",
          500: "#d4692f",
          600: "#b55522",
          700: "#8c411b",
          800: "#5c2b14",
          900: "#391c0f",
        },
        "gold-haze": "#271a13",
        mineral: {
          amethyst: "#8f6fd3",
          emerald: "#2f9e63",
          redstone: "#c4473d",
          gold: "#c49a37",
          lapis: "#4371c4",
          quartz: "#b8b3ab",
        },
      },
      borderRadius: {
        sm: "2px",
        DEFAULT: "2px",
        md: "6px",
        lg: "8px",
        xl: "2px",
        "2xl": "3px",
        "3xl": "3px",
      },
    },
  },
  plugins: [],
};

export default config;
