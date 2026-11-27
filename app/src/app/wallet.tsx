import React, { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { C } from '../ui/theme';
import { Cap, Group, ListPick, Screen, SecH, Switch, T, TextBtn, Title } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { PageNav, copyText } from '../ui/page';
import { SymbolDot } from '../ui/misc';
import { loadWallet, setFace } from '../state/actions';
import { toast, useApp } from '../state/store';
import { biometricPrompt, biometricsAvailable } from '../wallet/keystore';
import { dateShort, lamportsToSol, microToUsd, money, shortAddr } from '../lib/format';
import { explorerTx } from '../wallet/chain';

export default function Wallet() {
  const router = useRouter();
  const w = useApp((s) => s.wallet);
  const address = useApp((s) => s.address) ?? '';
  const faceOn = useApp((s) => s.faceOn);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => { setRefreshing(true); await loadWallet(); setRefreshing(false); }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const usdc = w ? microToUsd(w.usdcMicro) : 0;
  const sol = w ? lamportsToSol(w.solLamports) : 0;
  const solUsd = sol * (w?.solUsd ?? 150);
  const total = w?.usd ?? usdc + solUsd;
  const whole = Math.floor(total), cents = Math.round((total - whole) * 100);
  const hold = [{ sym: 'USDC', name: 'USD Coin', usd: usdc, amt: money(usdc), each: 1, bg: C.ink, fg: '#fff' }, { sym: 'SOL', name: 'Solana', usd: solUsd, amt: sol.toFixed(4), each: w?.solUsd ?? 150, bg: C.sol, fg: C.ink }];

  const toggleFace = async (on: boolean) => {
    if (on) {
      if (!(await biometricsAvailable())) { toast('Set up a fingerprint or face on this phone first'); return; }
      if (!(await biometricPrompt('Turn on Face ID for ChainCut'))) return;
    }
    await setFace(on);
  };

  return (
    <Screen header={<PageNav />} onRefresh={refresh} refreshing={refreshing}>
      <Title text={'Your\n*wallet*'} size={52} accent={C.a1} style={{ marginTop: 10 }} />
      <View style={{ marginTop: 20, borderRadius: 32, backgroundColor: C.a1, padding: 24, paddingBottom: 20 }}>
        <Cap color={C.ink} style={{ opacity: 0.6 }}>Total balance</Cap>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', marginTop: 6 }}>
          <T w="b" size={56} ls={-0.055} num lines={1} style={{ lineHeight: 56 }}>${whole.toLocaleString('en-US')}</T>
          <T w="s" size={56} color={C.mute2} ls={-0.055} num style={{ lineHeight: 56 }}>.{cents < 10 ? '0' : ''}{cents}</T>
        </View>
        <T w="m" size={15} num style={{ opacity: 0.65, marginTop: 8 }}>{money(usdc)} USDC · {sol.toFixed(4)} SOL · devnet</T>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 22 }}>
          {[['Receive', 'receive', '/receive'], ['Send', 'send', '/send']].map(([l, ic, to]) => (
            <Pressable key={l} onPress={() => router.push(to as any)} style={({ pressed }) => ({ flex: 1, minHeight: 78, borderRadius: 20, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', gap: 8, transform: [{ scale: pressed ? 0.95 : 1 }] })}>
              <Icon name={ic as any} size={20} /><T w="s" size={14}>{l}</T>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={{ borderRadius: 24, backgroundColor: C.fill, padding: 18, marginTop: 14 }}>
        <T w="s" size={15}>Holdings</T>
        <View style={{ flexDirection: 'row', gap: 2, height: 14, borderRadius: 7, overflow: 'hidden', marginTop: 14 }}>{hold.map((h) => <View key={h.sym} style={{ flex: Math.max(h.usd, 0.01), backgroundColor: h.bg }} />)}</View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 12 }}>{hold.map((h) => <View key={h.sym} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: h.bg }} /><T w="s" size={13}>{h.sym} {total ? Math.round((h.usd / total) * 100) : 0}%</T></View>)}</View>
      </View>
      <SecH>Assets</SecH>
      <Group style={{ marginTop: 8 }}>
        {hold.map((h, i) => (
          <View key={h.sym} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 18, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
            <SymbolDot sym={h.sym} bg={h.bg} fg={h.fg} />
            <View style={{ flex: 1 }}><T w="s" size={16} ls={-0.01}>{h.name}</T><Cap size={13} num style={{ marginTop: 2 }}>${money(h.each)} each</Cap></View>
            <View style={{ alignItems: 'flex-end' }}><T w="s" size={16} ls={-0.01} num>${money(h.usd)}</T><Cap size={13} num style={{ marginTop: 2 }}>{h.amt} {h.sym}</Cap></View>
          </View>
        ))}
      </Group>

      <SecH>Your Solana address</SecH>
      <View style={{ marginTop: 8, borderRadius: 24, backgroundColor: C.fill, padding: 18, gap: 10 }}>
        <Cap>Made on this phone · Protected by your passcode</Cap>
        <T mono size={14} style={{ lineHeight: 20 }}>{address}</T>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable onPress={() => copyText(address, 'Address copied')} style={{ minHeight: 32, paddingHorizontal: 14, borderRadius: 999, backgroundColor: '#fff', justifyContent: 'center' }}><T w="s" size={14}>Copy address</T></Pressable>
          <Pressable onPress={() => router.push('/receive')} style={{ minHeight: 32, paddingHorizontal: 14, borderRadius: 999, backgroundColor: '#fff', justifyContent: 'center' }}><T w="s" size={14}>Show QR</T></Pressable>
        </View>
      </View>

      <View style={{ marginTop: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Cap style={{ fontFamily: 'Inter_600SemiBold' }}>Recent activity</Cap><TextBtn label="See all" onPress={() => router.push('/finance')} /></View>
      <Group style={{ marginTop: 8 }}>
        {w?.activity.length ? w.activity.slice(0, 6).map((a, i) => {
          const usdcAmt = a.amountMicro ? microToUsd(a.amountMicro) : 0;
          const solAmt = a.lamports ? lamportsToSol(a.lamports) : 0;
          const val = a.asset === 'USDC' ? usdcAmt : solAmt;
          const neg = val < 0;
          return (
            <Pressable key={i} disabled={!a.tx} onPress={() => a.tx && Linking.openURL(explorerTx(a.tx))} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 18, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
              <View style={{ flex: 1 }}><T w="s" size={16} ls={-0.01} lines={1}>{a.label}</T><Cap size={13} style={{ marginTop: 2 }}>{dateShort(a.at)} · {a.asset}</Cap></View>
              <T w="s" size={17} ls={-0.02} num color={neg ? C.mute : C.ink}>{neg ? '−' : '+'}{a.asset === 'USDC' ? '$' + money(Math.abs(val)) : Math.abs(val).toFixed(3) + ' SOL'}</T>
            </Pressable>
          );
        }) : <View style={{ padding: 18 }}><Cap size={15}>No activity yet.</Cap></View>}
      </Group>

      <SecH>Security</SecH>
      <Group style={{ marginTop: 8, marginBottom: 28 }}>
        <ListPick first title="Passcode" desc="Change it in Profile settings" onPress={() => router.push('/profile')} />
        <ListPick title="Face ID" desc="Confirm payments and sends with biometrics" right={<Switch on={faceOn} onChange={toggleFace} label="Face ID" />} />
        <ListPick title="Back up wallet" desc="12 word recovery phrase" onPress={() => router.push('/backup')} />
      </Group>
    </Screen>
  );
}
