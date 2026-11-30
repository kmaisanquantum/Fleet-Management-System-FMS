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
          300: "rgb(var(--color-ink-300) / <alpha-value>)",
          500: "rgb(var(--color-ink-500) / <alpha-value>)",
        },
        amber: {
          400: "#F5A623",
          500: "#E0921A",
        },
        signal: {
          green: "#2DD4A7",
          yellow: "#F5A623",
          red: "#EF4B4B",
          grey: "#5B6B85",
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
