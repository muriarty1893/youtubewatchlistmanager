// The phone panel's look: the PhoneBox page the user styled (AMOLED black, orange accent), so the
// Watch Later page sits with the rest. Exposed to Mantine and as --p-* CSS variables.

import { createTheme, type CSSVariablesResolver, type MantineColorsTuple } from '@mantine/core';

export const tokens = {
  bg: '#000000',
  card: '#111113',
  raised: '#1a1a1d',
  border: '#26262b',
  hover: '#222226',
  text: '#f4f4f5',
  text2: '#a1a1aa',
  text3: '#71717a',
  accent: '#ff6a1a',
  accent2: '#ff4d1a',
  purple: '#8b7cf6',
  red: '#ff6b6b',
  green: '#4ade80',
} as const;

const orange: MantineColorsTuple = ['#fff1e8', '#ffdcc7', '#ffbf99', '#ffa06b', '#ff8645', '#ff7630', '#ff6a1a', '#e65a0e', '#cc4d08', '#b34000'];

export const phoneTheme = createTheme({
  primaryColor: 'orange',
  colors: { orange },
  fontFamily: 'Roboto, system-ui, sans-serif',
  defaultRadius: 'lg',
});

export const phoneCssVars: CSSVariablesResolver = () => ({
  variables: Object.fromEntries(Object.entries(tokens).map(([k, v]) => [`--p-${k}`, v])),
  light: {},
  dark: { '--mantine-color-body': tokens.bg, '--mantine-color-text': tokens.text },
});
