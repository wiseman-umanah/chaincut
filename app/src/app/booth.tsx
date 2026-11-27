import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { C } from '../ui/theme';
import { Empty, Group, Notice, Screen, SecH, T, Tag, Thumb, Title } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { MiniCard, Tri } from '../ui/misc';
import { PageNav, copyText } from '../ui/page';
import { api, abs } from '../api/client';
import type { Booth as BoothT } from '../api/types';
import { moneyC, money } from '../lib/format';
import { seedOf } from '../lib/project';
import { useApp } from '../state/store';

export default function Booth() {
  const router = useRouter();
  const me = useApp((s) => s.me);
  const [b, setB] = useState<BoothT | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => { setRefreshing(true); try { setB(await api<BoothT>('GET', '/api/booth')); } catch { /* keep */ } setRefreshing(false); }, []);
  useEffect(() => { load(); }, [load]);
  const att = me?.attention;
  const st = (s: string) => (s === 'changes' ? 'Changes asked' : s === 'paid' ? 'Paid' : s === 'free' ? 'Free' : s === 'approved' ? 'Approved' : 'Reviewing');
  const tint = (s: string) => (s === 'changes' ? C.ink : s === 'paid' ? C.a2 : s === 'free' ? C.fill2 : C.a1);

  return (
    <Screen onRefresh={load} refreshing={refreshing} header={<PageNav />}>
      <Title text={'Your\n*booth*'} size={52} accent={C.a1} style={{ marginTop: 10 }} />
      <T w="m" size={15} color={C.mute} style={{ marginTop: 10, maxWidth: 340 }}>Clients review a watermarked preview here, then pay in USDC. The money goes straight to your wallet.</T>
      <Tri>
        <MiniCard label="Reviewing" value={String(b?.stats.reviewing ?? 0)} tint={C.a1} />
        <MiniCard label="Pending" value={'$' + moneyC(b?.stats.pendingUsd ?? 0)} />
        <MiniCard label="Paid" value={'$' + moneyC(b?.stats.paidUsd ?? 0)} tint={C.a2} />
      </Tri>
      {att ? <Notice title={`${att.projectName} needs changes`} sub={`${att.clientName} left ${att.total} corrections${att.open < att.total ? ` · ${att.open} open` : ''}`} onPress={() => router.push({ pathname: '/corrections/[id]', params: { id: att.projectId } })} /> : null}
      <Group>
        {b && b.items.length ? b.items.map((it, i) => (
          <View key={it.id} style={{ flexDirection: 'row', alignItems: 'center', borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
            <Pressable onPress={() => router.push({ pathname: '/project/[id]', params: { id: it.projectId } })} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingLeft: 14 }}>
              <Thumb seed={seedOf(it.projectId)} url={abs(it.thumbUrl)} />
              <View style={{ flex: 1, gap: 5 }}><T w="s" size={16} ls={-0.01}>{it.projectName}</T><Tag label={st(it.status)} tint={tint(it.status)} /><T size={14} color={C.mute} num>{it.priceUsd > 0 ? '$' + money(it.priceUsd, 0) : 'No cost'}</T></View>
            </Pressable>
            <Pressable onPress={() => copyText(it.url, 'Link copied')} accessibilityLabel={`Copy link for ${it.projectName}`} style={{ width: 52, height: 52, alignItems: 'center', justifyContent: 'center' }}><View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: C.fill2, alignItems: 'center', justifyContent: 'center' }}><Icon name="copy" size={14} /></View></Pressable>
          </View>
        )) : <Empty title={'Nothing\nsent *yet*'} sub="Send a completed project to a client and it shows up here." cta="Open projects" onCta={() => router.push('/projects')} />}
      </Group>
      <SecH>How the booth works</SecH>
      <View style={{ marginTop: 8, borderRadius: 24, backgroundColor: C.fill, paddingVertical: 6, paddingHorizontal: 18 }}>
        {[['Finish a project', 'Completed videos wait inside Projects. Download, edit, or send.'], ['Send to your client', 'Pick no cost or a USD price. Only sent videos appear in the Booth.'], ['Client reviews, then pays', 'They watch the preview first. Nothing moves until they fund it.']].map(([t, s], i) => (
          <View key={t} style={{ flexDirection: 'row', gap: 12, paddingVertical: 14, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
            <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' }}><T w="b" size={13} color="#fff">{i + 1}</T></View>
            <View style={{ flex: 1 }}><T w="s" size={16} ls={-0.01}>{t}</T><T size={14} color={C.mute} style={{ marginTop: 2 }}>{s}</T></View>
          </View>
        ))}
      </View>
      <View style={{ height: 28 }} />
    </Screen>
  );
}
