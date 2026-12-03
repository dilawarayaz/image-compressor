/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}", "./components/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        brand: { 50: "#eef7f0", 100: "#d7ecdc", 500: "#0e7a3d", 600: "#0b6331", 700: "#084d27" }
      }
    }
  },
  plugins: []
};
