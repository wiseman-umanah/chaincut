import React, { useEffect, useState } from 'react';
import { Share, View } from 'react-native';
import { C } from '../ui/theme';
import { Banner, Cap, Group, Linkbox, Meter, Pill, Screen, SecH, Sheet, Stars, T, Chip } from '../ui/kit';
import { ReviewItem } from '../ui/misc';
import { PageNav, copyText } from '../ui/page';
import { api } from '../api/client';
import type { CreatorPage } from '../api/types';

export default function Reviews() {
  const [p, setP] = useState<CreatorPage | null>(null);
  const [sheet, setSheet] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { api<CreatorPage>('GET', '/api/reviews').then(setP).catch((e) => setErr(e.message)); }, []);
  const c = p?.creator;
  const dist = p?.stats.dist;
  const total = p?.stats.reviews ?? 0;
  const link = p?.pageUrl ?? '';
  return (
    <Screen header={<PageNav right={<Pill label="Share" onPress={() => p && setSheet(true)} />} />}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 14 }}>
        <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: C.a2, alignItems: 'center', justifyContent: 'center' }}><T w="b" size={34} ls={-0.04}>{c?.initial ?? 'C'}</T></View>
        <View style={{ flex: 1 }}><T w="b" size={30} ls={-0.04} style={{ lineHeight: 32 }}>{c?.name ?? ' '}</T><Cap size={15} style={{ marginTop: 6 }}>Video editor{c?.city ? ' · ' + c.city : ''}</Cap></View>
      </View>
      <View style={{ marginTop: 20, borderRadius: 28, backgroundColor: C.fill, padding: 20, paddingVertical: 22 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
          <T w="b" size={72} ls={-0.06} num style={{ lineHeight: 66 }}>{p?.stats.rating?.toFixed(1) ?? '–'}</T>
          <View style={{ alignItems: 'flex-end' }}><Stars n={p?.stats.rating ?? 0} size={20} /><Cap size={14} style={{ marginTop: 6 }}>{total} reviews</Cap></View>
        </View>
        <View style={{ gap: 8, marginTop: 16 }}>
          {(['5', '4', '3', '2', '1'] as const).map((n) => (
            <View key={n} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <T w="s" size={13} color={C.mute} style={{ width: 14 }}>{n}</T>
              <View style={{ flex: 1 }}><Meter pct={total ? ((dist?.[n] ?? 0) / total) * 100 : 0} /></View>
              <T w="s" size={13} num style={{ width: 24, textAlign: 'right' }}>{dist?.[n] ?? 0}</T>
            </View>
          ))}
        </View>
      </View>
      <View style={{ marginTop: 12 }}>
        <Banner kind="a1">
          <T w="s" size={17} ls={-0.01}>Your public review page</T>
          <Linkbox text={link.replace(/^https?:\/\//, '') || '…'} onCopy={() => copyText(link, 'Link copied')} />
          <Cap size={13} color={C.ink} style={{ opacity: 0.6 }}>Anyone with the link can see this page.</Cap>
        </Banner>
      </View>
      <SecH>What clients wrote</SecH>
      <Group style={{ marginTop: 8 }}>
        {p?.reviews.length ? p.reviews.map((r, i) => <View key={r.tx} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}><ReviewItem r={r} full /></View>) : <View style={{ padding: 18 }}><Cap size={15}>{err || 'No reviews yet.'}</Cap></View>}
      </Group>
      <T size={14} color={C.mute} style={{ marginTop: 12, marginBottom: 28, lineHeight: 20 }}>Every review is written to Solana when the client pays, so it can't be edited or removed.</T>
      <Sheet visible={sheet} title="Share your review page" onClose={() => setSheet(false)}>
        <T size={14} color={C.mute} style={{ lineHeight: 20 }}>Anyone with this link sees your rating and client reviews. Reviews come from real payments on Solana.</T>
        <View style={{ marginTop: 14 }}><Linkbox tint={C.fill} text={link.replace(/^https?:\/\//, '')} onCopy={() => copyText(link, 'Link copied')} /></View>
        <T w="s" size={13} color={C.mute} style={{ marginTop: 18, marginBottom: 8 }}>Share to</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}><Chip label="Share…" icon="send" onPress={() => Share.share({ message: link })} /></View>
      </Sheet>
    </Screen>
  );
}
