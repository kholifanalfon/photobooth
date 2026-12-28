import colors from 'tailwindcss/colors';

// One accent, taken from the velvet curtain of a photo booth (see public/samples).
// `rose` and `pink` share it so older gradient utilities render flat.
const curtain = {
  50: '#fbf1f0', 100: '#f6dedc', 200: '#ecbdba', 300: '#dc918d', 400: '#c4605c',
  500: '#a3302f', 600: '#8c2427', 700: '#741d20', 800: '#5c181b', 900: '#471416', 950: '#2b0a0c'
};

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        rose: curtain,
        pink: curtain,
        slate: colors.zinc,
        indigo: colors.zinc,
        purple: colors.zinc
      },
      fontFamily: {
        sans: ['"Figtree Variable"', 'system-ui', 'sans-serif'],
        display: ['"Bricolage Grotesque Variable"', '"Figtree Variable"', 'system-ui', 'sans-serif']
      },
      borderRadius: { xl: '0.5rem', '2xl': '0.625rem', '3xl': '0.875rem' }
    },
  },
  plugins: [],
};
