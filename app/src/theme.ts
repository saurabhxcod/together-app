// Minimal-modern design tokens. Calm, premium, high-contrast.
export const colors = {
  bg: '#0E1116',
  surface: '#171B22',
  surfaceAlt: '#1F242D',
  border: '#2A303A',
  primary: '#7C6CF0',
  primarySoft: '#2A2550',
  accent: '#51D1A4',
  danger: '#F2606A',
  warn: '#F0B35E',
  text: '#F4F6FB',
  textDim: '#A3ABBA',
  textFaint: '#6B7483',
  white: '#FFFFFF',
};

export const radius = { sm: 10, md: 16, lg: 22, pill: 999 };
export const space = (n: number) => n * 4;

export const font = {
  h1: { fontSize: 30, fontWeight: '700' as const, color: colors.text, letterSpacing: -0.5 },
  h2: { fontSize: 22, fontWeight: '700' as const, color: colors.text, letterSpacing: -0.3 },
  h3: { fontSize: 17, fontWeight: '600' as const, color: colors.text },
  body: { fontSize: 15, fontWeight: '400' as const, color: colors.text },
  dim: { fontSize: 14, fontWeight: '400' as const, color: colors.textDim },
  small: { fontSize: 12, fontWeight: '500' as const, color: colors.textFaint },
  label: { fontSize: 12, fontWeight: '600' as const, color: colors.textDim, letterSpacing: 0.4 },
};
