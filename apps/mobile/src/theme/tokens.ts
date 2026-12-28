import { BRAND_CONFIG } from '../../../../packages/shared/src/index.ts';

export const MOBILE_COLORS = {
  ...BRAND_CONFIG.colors,
  primary: BRAND_CONFIG.colors.tealDeep,
  secondary: BRAND_CONFIG.colors.greenPrimary,
  coral: BRAND_CONFIG.colors.coralAction,
  background: BRAND_CONFIG.colors.canvasBg,
  white: '#FFFFFF',
  tealMuted: '#0C383B',
  successBg: '#E8F3EE',
  successText: '#134E52',
  warningBg: '#FFFDF8',
  warningBorder: '#EFE2C6',
  warningText: '#8A5A14',
  errorBg: '#FDF2F2',
  errorBorder: '#F3D1D1',
  errorText: '#B84141',
  coralSoft: '#FDEEEB',
  inputBg: '#FAFBFB',
} as const;

export const MOBILE_METRICS = {
  minTouchTarget: 48,
  radiusCard: 16,
  radiusButton: 14,
  radiusInput: 12,
  spacingXs: 6,
  spacingSm: 10,
  spacingMd: 16,
  spacingLg: 20,
  tabBarHeight: 68,
} as const;
