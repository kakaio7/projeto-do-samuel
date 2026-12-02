/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#15263b',
        muted: '#64748b',
        canvas: '#f4f7fb',
        brand: '#246b62',
      },
      boxShadow: {
        panel: '0 12px 40px rgba(21, 38, 59, 0.06)',
      },
    },
  },
  plugins: [],
}
