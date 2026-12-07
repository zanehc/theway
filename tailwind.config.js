/** @type {import('tailwindcss').Config} */

// 색상은 app/tailwind.css 의 CSS 변수(VS Code Light Modern / Dark Modern)를 참조한다.
const token = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;
const scale = (name, shades) =>
  Object.fromEntries(shades.map((shade) => [shade, token(`${name}-${shade}`)]));

module.exports = {
  content: [
    "./app/**/*.{js,jsx,ts,tsx}",
    "./app/**/*.css",
  ],
  theme: {
    extend: {
      colors: {
        // 표면
        canvas: token('canvas'),
        'surface-soft': token('surface-soft'),
        'surface-card': token('surface-card'),
        field: token('field'),
        'secondary-bg': token('secondary-bg'),
        'secondary-pressed': token('secondary-pressed'),
        'surface-dark': token('surface-dark'),
        charcoal: token('charcoal'),
        hairline: token('hairline'),
        'hairline-soft': token('hairline-soft'),
        // 글자
        ink: token('ink'),
        'ink-soft': token('ink'),
        body: token('body'),
        mute: token('mute'),
        ash: token('ash'),
        stone: token('stone'),
        // 강조
        primary: token('primary'),
        'primary-pressed': token('primary-pressed'),
        link: token('link'),
        'focus-outer': token('focus'),
        // 상태 — 흰 글자를 올리는 단색 버튼용
        danger: token('danger'),
        'danger-pressed': token('danger-pressed'),
        success: token('success'),
        'success-pressed': token('success-pressed'),
        error: token('error'),
        // 상태 팔레트 — 옅은 배경/테두리/글자. 테마에 따라 명암이 뒤집힌다.
        red: scale('red', [50, 100, 200, 300, 400, 500, 600, 700, 800]),
        green: scale('green', [50, 100, 200, 400, 500, 600, 700, 800]),
        blue: scale('blue', [50, 100, 200, 400, 700, 800]),
        yellow: scale('yellow', [50, 100, 200, 700, 800]),
      },
      fontFamily: {
        sans: ['Paperlogy', 'Pretendard', '-apple-system', 'BlinkMacSystemFont', 'Apple SD Gothic Neo', 'Malgun Gothic', 'Segoe UI', 'Roboto', 'sans-serif'],
        display: ['Paperlogy', 'Pretendard', '-apple-system', 'BlinkMacSystemFont', 'Apple SD Gothic Neo', 'Malgun Gothic', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      fontSize: {
        'xs': ['0.75rem', { lineHeight: '1rem' }],
        'sm': ['0.875rem', { lineHeight: '1.25rem' }],
        'base': ['1rem', { lineHeight: '1.5rem' }],
        'lg': ['1.125rem', { lineHeight: '1.75rem' }],
        'xl': ['1.25rem', { lineHeight: '1.75rem' }],
        '2xl': ['1.5rem', { lineHeight: '2rem' }],
        '3xl': ['1.875rem', { lineHeight: '2.25rem' }],
        '4xl': ['2.25rem', { lineHeight: '2.5rem' }],
        '5xl': ['3rem', { lineHeight: '1' }],
        '6xl': ['3.75rem', { lineHeight: '1' }],
      },
      // A bare `border` / `border-b` follows the theme instead of Tailwind's fixed light gray.
      borderColor: {
        DEFAULT: token('hairline'),
      },
      boxShadow: {
        'soft': 'none',
        'medium': 'none',
        'large': '0 16px 48px -24px rgba(0, 0, 0, 0.35)',
        'wine': 'none',
        'ivory': 'none',
      },
      borderRadius: {
        'xl': '1rem',
        '2xl': '1rem',
        '3xl': '2rem',
      },
      animation: {
        'fade-in': 'fadeIn 0.5s ease-in-out',
        'slide-up': 'slideUp 0.3s ease-out',
        'slide-down': 'slideDown 0.3s ease-out',
        'slide-in-right': 'slideInRight 0.3s ease-out',
        'scale-in': 'scaleIn 0.2s ease-out',
        'bounce-soft': 'bounceSoft 0.6s ease-in-out',
        'pulse-soft': 'pulseSoft 2s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { transform: 'translateY(10px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        slideDown: {
          '0%': { transform: 'translateY(-10px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        slideInRight: {
          '0%': { transform: 'translateX(100%)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        scaleIn: {
          '0%': { transform: 'scale(0.95)', opacity: '0' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        bounceSoft: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-5px)' },
        },
        pulseSoft: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.8' },
        },
      },
      backgroundImage: {
        'gradient-radial': 'radial-gradient(var(--tw-gradient-stops))',
        'gradient-conic': 'conic-gradient(from 180deg at 50% 50%, var(--tw-gradient-stops))',
      },
      backdropBlur: {
        xs: '2px',
      },
    },
  },
  plugins: [],
};
