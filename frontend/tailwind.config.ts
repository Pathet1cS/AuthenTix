import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        obsidian: {
          DEFAULT: "#07060C",
          dark: "#07060C",
          card: "#100E1B",
          elevated: "#171426",
          border: "rgba(255, 255, 255, 0.14)",
        },
        accent: {
          lime: "#D8F658",
          "lime-hover": "#C5E83A",
          cyan: "#43CAE8",
          emerald: "#4ADE80",
          purple: "#4E319F",
          indigo: "#492D93",
        },
      },
      fontFamily: {
        display: ["var(--font-syne)", "system-ui", "-apple-system", "sans-serif"],
        sans: ["var(--font-dm-sans)", "system-ui", "-apple-system", "sans-serif"],
        mono: ["var(--font-ibm-plex-mono)", "ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
    },
  },
  plugins: [],
};
export default config;
