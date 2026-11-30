/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'], urdu: ['"Noto Nastaliq Urdu"', '"Jameel Noori Nastaleeq"', 'serif'] },
      colors: {
        brand: { 50: '#eef6ff', 100: '#d9eaff', 200: '#bcdaff', 300: '#8ec2ff', 400: '#599fff', 500: '#337bfc', 600: '#1d5cf1', 700: '#1647de', 800: '#183bb4', 900: '#1a378e', 950: '#152356' },
        ink: { 50: '#f7f8fa', 100: '#eef0f4', 200: '#dde1e8', 300: '#c3c9d4', 400: '#8f99a8', 500: '#677285', 600: '#4b5567', 700: '#394252', 800: '#252c38', 900: '#161b24', 950: '#0d1017' },
      },
      boxShadow: { card: '0 1px 2px rgba(16,24,40,.04), 0 1px 3px rgba(16,24,40,.06)' },
    },
  },
  plugins: [],
};
