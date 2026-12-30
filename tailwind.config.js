/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#070b14",
          900: "#0b1220",
          850: "#0f172a",
          800: "#131c31",
          700: "#1b2740",
          600: "#263553",
        },
        accent: {
          DEFAULT: "#38bdf8",
          soft: "#7dd3fc",
          green: "#34d399",
          amber: "#fbbf24",
          red: "#f87171",
          violet: "#a78bfa",
        },
      },
      fontFamily: {
        sans: ["Inter", "Segoe UI", "system-ui", "sans-serif"],
        mono: ["Cascadia Code", "Consolas", "monospace"],
      },
    },
  },
  plugins: [],
};
