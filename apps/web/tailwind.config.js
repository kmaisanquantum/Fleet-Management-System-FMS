/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        base: {
          950: "rgb(var(--color-base-950) / <alpha-value>)",
          900: "rgb(var(--color-base-900) / <alpha-value>)",
          800: "rgb(var(--color-base-800) / <alpha-value>)",
          700: "rgb(var(--color-base-700) / <alpha-value>)",
          600: "rgb(var(--color-base-600) / <alpha-value>)",
          500: "rgb(var(--color-base-500) / <alpha-value>)",
        },
        ink: {
          100: "rgb(var(--color-ink-100) / <alpha-value>)",
          200: "rgb(var(--color-ink-200) / <alpha-value>)",
          300: "rgb(var(--color-ink-300) / <alpha-value>)",
          400: "rgb(var(--color-ink-400) / <alpha-value>)",
          500: "rgb(var(--color-ink-500) / <alpha-value>)",
          600: "rgb(var(--color-ink-600) / <alpha-value>)",
        },
        brand: {
          DEFAULT: "rgb(var(--color-brand) / <alpha-value>)",
          strong: "rgb(var(--color-brand-strong) / <alpha-value>)",
        },
        amber: {
          400: "#F5A623",
          500: "#E0921A",
        },
        signal: {
          green: "rgb(var(--color-signal-green) / <alpha-value>)",
          yellow: "rgb(var(--color-signal-yellow) / <alpha-value>)",
          red: "rgb(var(--color-signal-red) / <alpha-value>)",
          grey: "rgb(var(--color-signal-grey) / <alpha-value>)",
        },
        emerald: {
          300: "rgb(var(--color-emerald-300) / <alpha-value>)",
          400: "rgb(var(--color-emerald-400) / <alpha-value>)",
        },
        red: {
          300: "rgb(var(--color-red-300) / <alpha-value>)",
          400: "rgb(var(--color-red-400) / <alpha-value>)",
        },
        blue: {
          400: "rgb(var(--color-blue-400) / <alpha-value>)",
        },
        cyan: {
          400: "rgb(var(--color-cyan-400) / <alpha-value>)",
        },
        pink: {
          400: "rgb(var(--color-pink-400) / <alpha-value>)",
        },
        purple: {
          400: "rgb(var(--color-purple-400) / <alpha-value>)",
        },
        sky: {
          300: "rgb(var(--color-sky-300) / <alpha-value>)",
          400: "rgb(var(--color-sky-400) / <alpha-value>)",
        },
      },
      fontFamily: {
        display: ["'Space Grotesk'", "sans-serif"],
        body: ["'IBM Plex Sans'", "sans-serif"],
        data: ["'IBM Plex Mono'", "monospace"],
      },
      boxShadow: {
        panel: "0 1px 0 0 rgba(255,255,255,0.03) inset, 0 8px 24px -12px rgba(0,0,0,0.6)",
      },
    },
  },
  plugins: [],
};
