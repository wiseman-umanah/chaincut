import React, { useEffect, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { C } from '../ui/theme';
import { Cap, Group, Screen, SecH, Seg, T, Title } from '../ui/kit';
import { MiniCard, Tri } from '../ui/misc';
import { PageNav } from '../ui/page';
import { api } from '../api/client';
import type { Finance as FinanceT } from '../api/types';
import { dateShort, money, moneyC } from '../lib/format';
import { explorerTx } from '../wallet/chain';

type P = 'm0' | 'm1' | 'm3';

export default function Finance() {
  const [period, setPeriod] = useState<P>('m0');
  const [f, setF] = useState<FinanceT | null>(null);
  useEffect(() => { setF(null); api<FinanceT>('GET', `/api/finance?period=${period}`).then(setF).catch(() => {}); }, [period]);
  const out = f ? f.transactions.filter((t) => t.usd < 0).reduce((a, t) => a - t.usd, 0) : 0;
  const mx = f ? Math.max(1, ...f.bars.map((b) => b.usd)) : 1;
  const totalIn = f ? f.paidIn.reduce((a, x) => a + x.usd, 0) : 0;
  return (
    <Screen header={<PageNav />}>
      <Title text={'Finance\n*report*'} size={52} accent={C.a2} style={{ marginTop: 10 }} />
      <Seg style={{ marginTop: 22, marginBottom: 0 }} value={period} onChange={setPeriod} items={[{ k: 'm0', label: 'This month' }, { k: 'm1', label: 'Last month' }, { k: 'm3', label: '90 days' }]} />
      <Tri>
        <MiniCard label="Earned" value={'$' + moneyC(f?.earnedUsd ?? 0)} tint={C.a2} />
        <MiniCard label="Sent out" value={'$' + moneyC(out)} />
        <MiniCard label="Payments" value={String(f?.transactions.filter((t) => t.usd > 0).length ?? 0)} />
      </Tri>
      <View style={{ borderRadius: 24, backgroundColor: C.fill, padding: 18, marginTop: 14 }}>
        <T w="s" size={15}>Earned</T>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, height: 170, marginTop: 18 }}>
          {(f?.bars ?? []).map((b) => (
            <View key={b.label} style={{ flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center', gap: 6 }}>
              <T w="s" size={12} num lines={1}>{b.usd ? '$' + Math.round(b.usd) : ''}</T>
              <View style={{ width: '100%', height: `${(b.usd / mx) * 78}%`, minHeight: 4, borderRadius: 12, backgroundColor: b.usd === mx ? C.ink : C.a1 }} />
              <T w="s" size={12} color={C.mute}>{b.label}</T>
            </View>
          ))}
        </View>
      </View>
      <View style={{ borderRadius: 24, backgroundColor: C.fill, padding: 18, marginTop: 14 }}>
        <T w="s" size={15}>Paid in</T>
        <View style={{ flexDirection: 'row', gap: 2, height: 14, borderRadius: 7, overflow: 'hidden', marginTop: 14 }}>
          {(f?.paidIn ?? []).map((x) => <View key={x.asset} style={{ flex: Math.max(x.usd, 0.01), backgroundColor: C.ink }} />)}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 12 }}>
          {(f?.paidIn ?? []).map((x) => <View key={x.asset} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: C.ink }} /><T w="s" size={13}>{x.asset} {totalIn ? Math.round((x.usd / totalIn) * 100) : 0}%</T></View>)}
        </View>
      </View>
      <SecH>Transactions</SecH>
      <Group style={{ marginTop: 8, marginBottom: 28 }}>
        {f?.transactions.length ? f.transactions.map((t, i) => {
          const neg = t.usd < 0;
          return (
            <Pressable key={i} disabled={!t.tx} onPress={() => t.tx && Linking.openURL(explorerTx(t.tx))} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 18, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
              <View style={{ flex: 1 }}><T w="s" size={16} ls={-0.01}>{t.title}</T><Cap size={13} style={{ marginTop: 2 }}>{t.who ? t.who + ' · ' : ''}{dateShort(t.at)} · {neg ? 'to ' : 'paid in '}{t.asset}</Cap></View>
              <T w="s" size={17} ls={-0.02} num color={neg ? C.mute : C.ink}>{neg ? '−' : '+'}${money(Math.abs(t.usd))}</T>
            </Pressable>
          );
        }) : <View style={{ padding: 18 }}><Cap size={15}>No transactions in this period.</Cap></View>}
      </Group>
    </Screen>
  );
}
