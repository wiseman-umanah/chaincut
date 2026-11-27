export const C = {
  bg: '#ffffff',
  ink: '#0b0b0b',
  mute: '#8a8a8a',
  mute2: '#b8b8b8',
  line: 'rgba(0,0,0,0.08)',
  fill: '#f4f4f4',
  fill2: '#ebebeb',
  a1: '#cfd8ff',
  a2: '#e1f2ae',
  glass: 'rgba(255,255,255,0.86)',
  err: '#b3261e',
  white: '#ffffff',
  scrim: 'rgba(0,0,0,0.32)',
  sol: '#8fa2ff',
  lime: '#b9d96a',
};

export const F = {
  r: 'Inter_400Regular',
  m: 'Inter_500Medium',
  s: 'Inter_600SemiBold',
  b: 'Inter_700Bold',
  x: 'Inter_800ExtraBold',
  serif: 'InstrumentSerif_400Regular_Italic',
  mono: 'monospace',
} as const;

export type Weight = 'r' | 'm' | 's' | 'b' | 'x';
