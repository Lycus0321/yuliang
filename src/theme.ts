import {
  DynamicColorIOS,
  Platform,
  PlatformColor,
  useColorScheme,
} from 'react-native';

const lightColors = {
  background: '#F5F5F7',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  ink: '#1D1D1F',
  muted: 'rgba(29, 29, 31, 0.60)',
  line: 'rgba(29, 29, 31, 0.09)',
  primary: '#236B55',
  primaryPressed: '#1A5744',
  buttonPrimary: '#236B55',
  buttonPrimaryPressed: '#1A5744',
  mint: '#E7F2ED',
  mintStrong: '#C7E1D7',
  orange: '#C95F3D',
  orangeSoft: '#F8E8E1',
  danger: '#B94137',
  dangerSoft: '#F9E4E1',
  white: '#FFFFFF',
  black: '#000000',
  overlay: 'rgba(20, 24, 22, 0.28)',
  glass: 'rgba(255, 255, 255, 0.55)',
  glassStrong: 'rgba(255, 255, 255, 0.86)',
  glassBorder: 'rgba(255, 255, 255, 0.78)',
  control: 'rgba(29, 29, 31, 0.045)',
  controlStrong: 'rgba(29, 29, 31, 0.075)',
};

const darkColors = {
  background: '#101311',
  surface: '#171A18',
  surfaceElevated: '#1E2320',
  ink: '#F1F4F1',
  muted: 'rgba(241, 244, 241, 0.62)',
  line: 'rgba(241, 244, 241, 0.10)',
  primary: '#478F72',
  primaryPressed: '#3B7D63',
  buttonPrimary: '#347D61',
  buttonPrimaryPressed: '#2B6A51',
  mint: '#203128',
  mintStrong: '#2D483A',
  orange: '#E0A074',
  orangeSoft: '#34241C',
  danger: '#EC8F87',
  dangerSoft: '#35201E',
  white: '#FFFFFF',
  black: '#000000',
  overlay: 'rgba(0, 0, 0, 0.56)',
  glass: 'rgba(23, 26, 24, 0.82)',
  glassStrong: 'rgba(30, 35, 32, 0.94)',
  glassBorder: 'rgba(255, 255, 255, 0.08)',
  control: 'rgba(255, 255, 255, 0.06)',
  controlStrong: 'rgba(255, 255, 255, 0.10)',
};

type ThemeName = keyof typeof lightColors;

function themedColor(name: ThemeName) {
  if (Platform.OS === 'android') {
    const resourceName = name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
    return PlatformColor(`@color/yuliang_${resourceName}`, {
      fallback: lightColors[name],
    });
  }
  if (Platform.OS === 'ios') {
    return DynamicColorIOS({
      light: lightColors[name],
      dark: darkColors[name],
    });
  }
  return lightColors[name];
}

export const colors = {
  background: themedColor('background'),
  surface: themedColor('surface'),
  surfaceElevated: themedColor('surfaceElevated'),
  ink: themedColor('ink'),
  muted: themedColor('muted'),
  line: themedColor('line'),
  primary: themedColor('primary'),
  primaryPressed: themedColor('primaryPressed'),
  buttonPrimary: themedColor('buttonPrimary'),
  buttonPrimaryPressed: themedColor('buttonPrimaryPressed'),
  mint: themedColor('mint'),
  mintStrong: themedColor('mintStrong'),
  orange: themedColor('orange'),
  orangeSoft: themedColor('orangeSoft'),
  danger: themedColor('danger'),
  dangerSoft: themedColor('dangerSoft'),
  white: '#FFFFFF',
  black: '#000000',
  overlay: themedColor('overlay'),
  glass: themedColor('glass'),
  glassStrong: themedColor('glassStrong'),
  glassBorder: themedColor('glassBorder'),
  control: themedColor('control'),
  controlStrong: themedColor('controlStrong'),
};

export function useIsDarkTheme() {
  const scheme = useColorScheme();
  // Web uses the light palette in themedColor, regardless of the system preference.
  return Platform.OS !== 'web' && scheme === 'dark';
}

export const radii = {
  small: 6,
  medium: 8,
  control: 10,
  input: 12,
  pill: 999,
};

export const shadow = Platform.select({
  web: {
    boxShadow: '0 12px 34px rgba(0, 0, 0, 0.16)',
  },
  default: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.24,
    shadowRadius: 24,
    elevation: 8,
  },
});

export const type = {
  display: {
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '700' as const,
    letterSpacing: 0,
  },
  title: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700' as const,
    letterSpacing: 0,
  },
  body: {
    fontSize: 15,
    lineHeight: 24,
    fontWeight: '400' as const,
    letterSpacing: 0,
  },
  label: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '600' as const,
    letterSpacing: 0,
  },
};

export function rgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(clean)) return `rgba(104, 114, 108, ${alpha})`;
  const value = Number.parseInt(clean, 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}
