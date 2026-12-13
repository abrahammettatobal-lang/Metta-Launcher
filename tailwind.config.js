/** @type {import('tailwindcss').Config} */
// Gabinete de minerales: basalto neutro, cobre del logo como único acento de
// marca y minerales planos que solo codifican loader y estado.
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        sans: ["Geist Variable", "Segoe UI", "system-ui", "sans-serif"],
        display: ["Geist Variable", "Segoe UI", "system-ui", "sans-serif"],
        mono: ["Geist Mono Variable", "Consolas", "monospace"],
      },
      colors: {
        canvas: {
          deep: "#0e0f10",
          DEFAULT: "#131415",
          secondary: "#17181a",
          raised: "#202123",
          card: "#1a1b1d",
          lift: "#28292c",
        },
        ink: {
          DEFAULT: "#ecebe8",
          soft: "#d2d1cd",
          muted: "#aaa9a5",
          faint: "#92918d",
          dim: "#686763",
        },
        line: {
          subtle: "#222325",
          DEFAULT: "#2c2d30",
          strong: "#45464a",
          gold: "#6a3a24",
        },
        // "gold" es el nombre histórico del acento: ahora es el cobre del logo.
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
          glow: "#472516",
          haze: "#271a13",
        },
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
        // Contenedores cuadrados, controles redondeados.
        sm: "2px",
        DEFAULT: "2px",
        md: "6px",
        lg: "8px",
        xl: "2px",
        "2xl": "3px",
        "3xl": "3px",
        pill: "999px",
      },
      boxShadow: {
        innerline: "none",
        plate: "none",
        ambient: "0 8px 24px #0004",
        floating: "0 12px 32px #0006",
        "gold-soft": "none",
      },
      transitionTimingFunction: { soft: "cubic-bezier(.16,1,.3,1)" },
    },
  },
  plugins: [],
};
