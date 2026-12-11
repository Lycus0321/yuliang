import { BlurView } from 'expo-blur';
import type { PropsWithChildren } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { colors, shadow, useIsDarkTheme } from '../theme';

type Props = PropsWithChildren<{
  style?: ViewStyle | ViewStyle[];
}>;

export function GlassPanel({ children, style }: Props) {
  const dark = useIsDarkTheme();
  return (
    <View style={[styles.outer, style]}>
      <BlurView intensity={34} style={StyleSheet.absoluteFill} tint={dark ? 'dark' : 'light'} />
      <View style={styles.tint}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    backgroundColor: colors.glass,
    borderColor: colors.glassBorder,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    ...shadow,
  },
  tint: {
    backgroundColor: colors.control,
    width: '100%',
  },
});
