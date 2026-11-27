import React from 'react';
import { Linking, Pressable, View } from 'react-native';
import { C, F } from './theme';
import { Cap, Stars, T } from './kit';
import type { Review } from '../api/types';
import { dateShort } from '../lib/format';

export function MiniCard({ label, value, tint, onPress }: { label: string; value: string; tint?: string; onPress?: () => void }) {
  const Wrap: any = onPress ? Pressable : View;
  return (
    <Wrap onPress={onPress} style={{ flex: 1, borderRadius: 22, paddingVertical: 14, paddingHorizontal: 14, backgroundColor: tint ?? C.fill, minHeight: 92, justifyContent: 'space-between' }}>
      <T w="m" size={13} color={tint ? C.ink : C.mute} style={tint ? { opacity: 0.6 } : undefined}>{label}</T>
      <T w="b" size={28} ls={-0.045} num lines={1}>{value}</T>
    </Wrap>
  );
}
export const Tri = ({ children }: { children: React.ReactNode }) => <View style={{ flexDirection: 'row', gap: 10, marginTop: 22 }}>{children}</View>;

export function ReviewItem({ r, full }: { r: Review; full?: boolean }) {
  return (
    <View style={{ paddingVertical: 16, paddingHorizontal: 18, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}><Stars n={r.rating} /><Cap>{dateShort(r.at)}</Cap></View>
      <T w="m" size={16} ls={-0.01}>{r.text}</T>
      <Cap size={13}>{r.payerName ?? 'Client'} · {r.projectName}</Cap>
      {full ? (
        <Pressable onPress={() => Linking.openURL(r.explorerUrl)}><T mono size={12} color={C.mute}>Verified on Solana · tx {r.tx.slice(0, 4)}…{r.tx.slice(-4)}</T></Pressable>
      ) : null}
    </View>
  );
}

export function SymbolDot({ sym, bg, fg = C.ink }: { sym: string; bg: string; fg?: string }) {
  return <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}><T w="b" size={12} ls={-0.02} color={fg}>{sym}</T></View>;
}
export const font = F;
