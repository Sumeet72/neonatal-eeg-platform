/**
 * NeuroAI mobile design tokens.
 *
 * Visual identity: bright, airy and optimistic — a near-white blue-tinted
 * canvas (#F8FAFF) with cobalt blue (#4263EB) as the primary action colour,
 * teal (#18B6A4) as the caring accent and coral (#FF9478) as the warm
 * highlight, all anchored by deep navy text (#14284B). The dark theme is a
 * refined deep-navy counterpart using the same role assignments.
 * Token names are semantic and palette-agnostic (primary / accent /
 * highlight) so the brand palette can evolve without touching screens.
 *
 * Contrast notes (light): text on background ≈ 15:1, primaryPressed on
 * surface ≈ 7.5:1, white on primaryPressed ≈ 8.5:1, accentText on
 * accentSoft ≈ 5.6:1, highlightText on highlightSoft ≈ 5.4:1.
 * Contrast notes (dark): text on background ≈ 15:1, accentText on
 * accentSoft ≈ 8:1.
 *
 * Amber marks demonstration content. Green/red appear only as semantic
 * status colours (success / danger), never as primary UI colours.
 *
 * This file contains design tokens ONLY. No clinical meaning is attached
 * to any colour, label, or value defined here.
 */

import { Platform, TextStyle, ViewStyle } from 'react-native';

export type ThemeName = 'light' | 'dark';

/** User preference: follow the OS, or force one theme. */
export type ThemePreference = 'system' | ThemeName;

export interface ThemeColors {
  /** App background behind all content. */
  background: string;
  /** Default card / sheet surface. */
  surface: string;
  /** Slightly tinted surface for nested blocks. */
  surfaceAlt: string;
  /** Recessed surface (input fills, code blocks). */
  surfaceSunken: string;

  border: string;
  borderStrong: string;

  text: string;
  textMuted: string;
  textFaint: string;

  /** Cobalt blue — primary actions and identity accents. */
  primary: string;
  /** Deeper cobalt for button fills and primary text (AA on surfaces). */
  primaryPressed: string;
  /** Content rendered on top of primary fills. */
  onPrimary: string;

  /** Teal accent: focus rings, accent borders, icon tints. */
  accent: string;
  /** Soft teal surface for icon/avatar backgrounds and info notices. */
  accentSoft: string;
  /** Text/icon colour that sits on accentSoft (AA verified). */
  accentText: string;

  /** Coral — warm highlight, used sparingly. */
  highlight: string;
  highlightSoft: string;
  highlightText: string;

  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;

  /** Amber used exclusively to mark demonstration (mock) content. */
  mock: string;
  mockSoft: string;
  mockBorder: string;

  /** Waveform + chart strokes. */
  chartGrid: string;
  chartTrace: string;
  chartTraceAlt: string;

  shadowColor: string;
  /** Scrim behind modals / tab bar presses. */
  overlay: string;
}

export const lightColors: ThemeColors = {
  background: '#F8FAFF',
  surface: '#FFFFFF',
  surfaceAlt: '#EDF2FF',
  surfaceSunken: '#E4EBFA',

  border: '#D8E2F6',
  borderStrong: '#BECDEC',

  text: '#14284B',
  textMuted: '#46597E',
  textFaint: '#6E80A3',

  primary: '#4263EB',
  primaryPressed: '#2B47C8',
  onPrimary: '#FFFFFF',

  accent: '#18B6A4',
  accentSoft: '#D9F5F0',
  accentText: '#0A6B5F',

  highlight: '#FF9478',
  highlightSoft: '#FFE8E0',
  highlightText: '#A63D22',

  success: '#0F7A52',
  successSoft: '#DCF4E8',
  warning: '#A15C00',
  warningSoft: '#FBEEDA',
  danger: '#C92A2A',
  dangerSoft: '#FBE3E3',

  mock: '#8F5B00',
  mockSoft: '#FAEFD6',
  mockBorder: '#E0C288',

  chartGrid: '#DCE5F7',
  chartTrace: '#4263EB',
  chartTraceAlt: '#18B6A4',

  shadowColor: '#14284B',
  overlay: 'rgba(20, 40, 75, 0.45)',
};

export const darkColors: ThemeColors = {
  background: '#0D1424',
  surface: '#16203A',
  surfaceAlt: '#1C2844',
  surfaceSunken: '#111A30',

  border: '#2A3757',
  borderStrong: '#3C4B70',

  text: '#ECF1FE',
  textMuted: '#A6B4D2',
  textFaint: '#7A88A8',

  primary: '#7C9BFF',
  primaryPressed: '#5F81F5',
  onPrimary: '#0B1226',

  accent: '#2FD3BD',
  accentSoft: '#0F3733',
  accentText: '#66E2D0',

  highlight: '#FFA98F',
  highlightSoft: '#3E2318',
  highlightText: '#FFC2AC',

  success: '#4BD1A0',
  successSoft: '#0C3325',
  warning: '#F2B65C',
  warningSoft: '#3A2A0D',
  danger: '#FF8A80',
  dangerSoft: '#3E1714',

  mock: '#F3C66B',
  mockSoft: '#372A0F',
  mockBorder: '#6E5623',

  chartGrid: '#2A3757',
  chartTrace: '#8FA8FF',
  chartTraceAlt: '#3FD9C2',

  shadowColor: '#000000',
  overlay: 'rgba(3, 7, 18, 0.6)',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radius = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 26,
  pill: 999,
} as const;

/**
 * Type scale. The app uses the platform system font to avoid bundling font
 * assets. Sizes, weights and letter-spacing create the typographic
 * hierarchy: tight display headings, comfortable body, restrained captions.
 */
export const typography = {
  display: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  h1: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  h2: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  h3: {
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '700',
  },
  body: {
    fontSize: 15,
    lineHeight: 23,
    fontWeight: '400',
  },
  bodyStrong: {
    fontSize: 15,
    lineHeight: 23,
    fontWeight: '600',
  },
  small: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '400',
  },
  caption: {
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: '500',
  },
  eyebrow: {
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 2,
  },
} satisfies Record<string, TextStyle>;

export type TypographyVariant = keyof typeof typography;

/** Deliberately restrained shadows — borders carry most of the structure. */
export const shadows = {
  card: Platform.select<ViewStyle>({
    ios: {
      shadowColor: lightColors.shadowColor,
      shadowOpacity: 0.05,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 6 },
    },
    android: { elevation: 1 },
    default: {},
  }) as ViewStyle,
  raised: Platform.select<ViewStyle>({
    ios: {
      shadowColor: lightColors.shadowColor,
      shadowOpacity: 0.1,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
    },
    android: { elevation: 3 },
    default: {},
  }) as ViewStyle,
} as const;

export interface Theme {
  name: ThemeName;
  colors: ThemeColors;
  spacing: typeof spacing;
  radius: typeof radius;
  typography: typeof typography;
  shadows: typeof shadows;
}

export const themes: Record<ThemeName, Theme> = {
  light: { name: 'light', colors: lightColors, spacing, radius, typography, shadows },
  dark: { name: 'dark', colors: darkColors, spacing, radius, typography, shadows },
};
