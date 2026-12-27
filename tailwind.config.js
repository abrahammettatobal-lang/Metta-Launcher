/** @type {import('tailwindcss').Config} */
// Todos los colores salen de src/styles/theme.css, que tiene la versión de día
// y la de noche. Aquí solo se les da nombre.
const v = (name) => `rgb(var(--${name}-c) / <alpha-value>)`;
const status = (name) => ({
  100: v(`${name}-ink`),
  200: v(`${name}-ink`),
  300: v(`${name}-ink`),
  400: v(name),
  500: v(name),
  800: v(name),
  900: v(`${name}-bg`),
  950: v(`${name}-bg`),
});

export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Rubik Variable", "Segoe UI", "system-ui", "sans-serif"],
        display: ['"Jersey 15"', "Rubik Variable", "sans-serif"],
        mono: ["Geist Mono Variable", "Consolas", "monospace"],
      },
      colors: {
        canvas: {
          deep: v("well"),
          DEFAULT: v("base"),
          secondary: v("panel"),
          raised: v("panel-2"),
          card: v("panel"),
          lift: v("panel-3"),
        },
        ink: {
          DEFAULT: v("ink"),
          soft: v("soft"),
          muted: v("muted"),
          faint: v("faint"),
          dim: v("line-strong"),
        },
        line: {
          subtle: v("line"),
          DEFAULT: v("line"),
          strong: v("line-strong"),
          gold: v("line-strong"),
        },
        // Los tonos claros son para texto; los medios, el amarillo de relleno.
        gold: {
          50: v("link"),
          100: v("link"),
          200: v("link"),
          300: v("link"),
          400: v("accent"),
          500: v("accent"),
          600: v("accent-edge"),
          700: v("sel"),
          haze: v("sel"),
        },
        red: status("bad"),
        amber: status("warn"),
        emerald: status("ok"),
        xp: v("xp"),
        mineral: { lapis: v("link") },
      },
      // Nada se redondea: las esquinas van recortadas en píxeles (ver --notch).
      borderRadius: { none: "0", sm: "0", DEFAULT: "0", md: "0", lg: "0", xl: "0", "2xl": "0", "3xl": "0", full: "0" },
      boxShadow: { innerline: "none", plate: "none", floating: "0 8px 0 rgb(10 16 45 / 0.18)" },
      transitionTimingFunction: { soft: "cubic-bezier(.16,1,.3,1)" },
    },
  },
  plugins: [],
};
