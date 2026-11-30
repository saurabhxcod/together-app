import React from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ActivityIndicator, ScrollView,
  StyleSheet, ViewStyle, StyleProp, TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, font } from './theme';

export const Screen: React.FC<{ children: React.ReactNode; scroll?: boolean; style?: StyleProp<ViewStyle> }> = ({ children, scroll = true, style }) => (
  <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
    {scroll ? (
      <ScrollView contentContainerStyle={[{ padding: 20, paddingBottom: 48 }, style]} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    ) : (
      <View style={[{ flex: 1, padding: 20 }, style]}>{children}</View>
    )}
  </SafeAreaView>
);

export const Card: React.FC<{ children: React.ReactNode; style?: StyleProp<ViewStyle> }> = ({ children, style }) => (
  <View style={[s.card, style]}>{children}</View>
);

export const Button: React.FC<{
  title: string; onPress: () => void; loading?: boolean; disabled?: boolean;
  variant?: 'primary' | 'ghost' | 'danger'; style?: StyleProp<ViewStyle>;
}> = ({ title, onPress, loading, disabled, variant = 'primary', style }) => {
  const bg = variant === 'primary' ? colors.primary : variant === 'danger' ? colors.danger : 'transparent';
  const bd = variant === 'ghost' ? colors.border : 'transparent';
  const tc = variant === 'ghost' ? colors.text : colors.white;
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      disabled={disabled || loading}
      style={[s.btn, { backgroundColor: bg, borderColor: bd, borderWidth: variant === 'ghost' ? 1 : 0, opacity: disabled ? 0.5 : 1 }, style]}>
      {loading ? <ActivityIndicator color={tc} /> : <Text style={{ color: tc, fontWeight: '700', fontSize: 15 }}>{title}</Text>}
    </TouchableOpacity>
  );
};

export const Input: React.FC<{
  label?: string; value: string; onChangeText: (t: string) => void;
  placeholder?: string; secureTextEntry?: boolean; keyboardType?: any;
  autoCapitalize?: any; autoFocus?: boolean; maxLength?: number; style?: StyleProp<TextStyle>;
}> = (p) => (
  <View style={{ marginBottom: 14 }}>
    {p.label ? <Text style={[font.label, { marginBottom: 6 }]}>{p.label.toUpperCase()}</Text> : null}
    <TextInput
      style={[s.input, p.style]}
      placeholderTextColor={colors.textFaint}
      value={p.value}
      onChangeText={p.onChangeText}
      placeholder={p.placeholder}
      secureTextEntry={p.secureTextEntry}
      keyboardType={p.keyboardType}
      autoCapitalize={p.autoCapitalize ?? 'none'}
      autoCorrect={false}
      autoFocus={p.autoFocus}
      maxLength={p.maxLength}
    />
  </View>
);

export const Progress: React.FC<{ value: number; color?: string }> = ({ value, color = colors.primary }) => (
  <View style={s.track}>
    <View style={[s.fill, { width: `${Math.max(0, Math.min(100, value * 100))}%`, backgroundColor: color }]} />
  </View>
);

export const Pill: React.FC<{ text: string; color: string }> = ({ text, color }) => (
  <View style={{ alignSelf: 'flex-start', backgroundColor: color + '22', borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 }}>
    <Text style={{ color, fontSize: 12, fontWeight: '700' }}>{text}</Text>
  </View>
);

export const Banner: React.FC<{ text: string; tone?: 'info' | 'error' | 'success' }> = ({ text, tone = 'info' }) => {
  const c = tone === 'error' ? colors.danger : tone === 'success' ? colors.accent : colors.primary;
  return (
    <View style={{ backgroundColor: c + '1A', borderColor: c + '55', borderWidth: 1, borderRadius: radius.md, padding: 12, marginBottom: 14 }}>
      <Text style={{ color: c, fontSize: 13.5, fontWeight: '500' }}>{text}</Text>
    </View>
  );
};

export const H1: React.FC<{ children: React.ReactNode }> = ({ children }) => <Text style={[font.h1, { marginBottom: 6 }]}>{children}</Text>;
export const H2: React.FC<{ children: React.ReactNode }> = ({ children }) => <Text style={[font.h2, { marginBottom: 6 }]}>{children}</Text>;
export const Sub: React.FC<{ children: React.ReactNode }> = ({ children }) => <Text style={[font.dim, { marginBottom: 18, lineHeight: 21 }]}>{children}</Text>;

export function fmtDuration(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 18, borderWidth: 1, borderColor: colors.border, marginBottom: 14 },
  btn: { height: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' },
  input: { backgroundColor: colors.surfaceAlt, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, color: colors.text, paddingHorizontal: 14, height: 50, fontSize: 15 },
  track: { height: 8, borderRadius: 999, backgroundColor: colors.surfaceAlt, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 999 },
});
