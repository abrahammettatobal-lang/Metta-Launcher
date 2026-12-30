import type { Config } from "tailwindcss";

// Los colores de noche de la app (src/styles/theme.css).
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Rubik Variable"', "Segoe UI", "system-ui", "sans-serif"],
        display: ['"Jersey 15"', '"Rubik Variable"', "system-ui", "sans-serif"],
        mono: ['"Geist Mono Variable"', "Consolas", "monospace"],
      },
      colors: {
        canvas: {
          DEFAULT: "#151c42",
          raised: "#202a5c",
          deep: "#0e1433",
          lift: "#2c3873",
        },
        ink: {
          DEFAULT: "#f1f4ff",
          soft: "#d5dcf8",
          muted: "#b2bde6",
          faint: "#aeb9e4",
        },
        line: "#303c78",
        "line-strong": "#6575b5",
        gold: {
          50: "#fff8e1",
          100: "#ffefc0",
          200: "#ffe59b",
          300: "#ffd97a",
          400: "#ffd457",
          500: "#ffc526",
          600: "#cf8e00",
          700: "#b67a00",
          800: "#7a5600",
          900: "#3f2b00",
        },
        "gold-haze": "#5a4714",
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
