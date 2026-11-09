import { DEFAULT_THEME, getContrastColor, mergeMantineTheme } from '@mantine/core';
import { expect, test } from 'vitest';
import { contrastRatio } from '../../src/manager/color';
import { theme, tokens } from '../../src/manager/theme';

test('contrastRatio matches WCAG reference values', () => {
  expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 1);
  expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
});

const surfaces = ['bg', 'rail', 'card', 'raised'] as const;
const texts = ['text', 'text2', 'text3', 'teal', 'red', 'amber'] as const;
test.each(surfaces.flatMap((s) => texts.map((t) => [t, s] as const)))('%s text on %s is at least 4.5:1', (t, s) => {
  expect(contrastRatio(tokens[t], tokens[s])).toBeGreaterThanOrEqual(4.5);
});

test('filled teal and red buttons get dark text that reads at 4.5:1', () => {
  const t = mergeMantineTheme(DEFAULT_THEME, theme);
  for (const color of ['teal', 'red']) {
    expect(getContrastColor({ color, theme: t, autoContrast: true })).toBe('var(--mantine-color-black)');
    expect(contrastRatio(t.black, t.colors[color]![6]!)).toBeGreaterThanOrEqual(4.5);
  }
});
