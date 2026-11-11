// The manager's visual system: one set of color tokens, exposed to Mantine as its theme and to
// our own styles as --wlm-* CSS variables. Dark only.

import { createTheme, type CSSVariablesResolver, type MantineColorsTuple } from '@mantine/core';

export const tokens = {
  bg: '#0c0f14',
  rail: '#11151b',
  card: '#161b23',
  raised: '#1c222c',
  border: '#262e3a',
  hover: '#222a35',
  text: '#e8ecf2',
  text2: '#a3adbd',
  /** spec §4 named #7d8899; raised to keep 4.5:1 on raised surfaces */
  text3: '#8590a2',
  teal: '#2cc5b4',
  red: '#f2545b',
  amber: '#f2b54a',
  green: '#7ddc9a',
} as const;

/** Each list's color, by its place in the sidebar (cycling after eight). */
export const LIST_COLORS = ['#a78bfa', '#38bdf8', '#f472b6', '#fbbf24', '#34d399', '#fb923c', '#94a3b8', '#f87171'] as const;

/** The CSS color of the list at this sidebar index. */
export const listColor = (index: number) => `var(--wlm-list-${index % LIST_COLORS.length})`;

export const FONT_STACK = '"Plus Jakarta Sans", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';

const teal: MantineColorsTuple = ['#e6fbf8', '#c4f3ec', '#98e9de', '#6cdecf', '#47d3c2', '#34ccba', tokens.teal, '#20a596', '#178479', '#0f645c'];
const red: MantineColorsTuple = ['#ffe9ea', '#ffd1d3', '#fba3a7', '#f8797f', '#f5636a', '#f35a61', tokens.red, '#d8454c', '#c13b42', '#a82f35'];
// Mantine reads dark[0] as text, [2] dimmed, [4] borders, [5] hover, [6] default backgrounds, [7] the body.
const dark: MantineColorsTuple = [
  tokens.text,
  '#c4cbd6',
  tokens.text2,
  tokens.text3,
  tokens.border,
  tokens.hover,
  tokens.card,
  tokens.bg,
  tokens.rail,
  '#080a0e',
];

export const theme = createTheme({
  fontFamily: FONT_STACK,
  headings: { fontFamily: FONT_STACK },
  fontSizes: { xs: '11px', sm: '13px', md: '14px', lg: '16px', xl: '20px' },
  radius: { xs: '4px', sm: '6px', md: '8px', lg: '12px', xl: '16px' },
  defaultRadius: 'md',
  primaryColor: 'teal',
  primaryShade: { light: 6, dark: 6 },
  colors: { teal, red, dark },
  autoContrast: true,
  luminanceThreshold: 0.25,
  black: '#0b0d10',
  respectReducedMotion: true,
});

export const cssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {
    ...Object.fromEntries(Object.entries(tokens).map(([k, v]) => [`--wlm-${k}`, v])),
    '--wlm-teal-soft': 'rgba(44, 197, 180, 0.14)',
    '--wlm-red-soft': 'rgba(242, 84, 91, 0.14)',
    ...Object.fromEntries(LIST_COLORS.map((c, i) => [`--wlm-list-${i}`, c])),
  },
  light: {},
  dark: {},
});
