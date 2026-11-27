import React, { useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { C } from '../ui/theme';
import { BackBtn, Btn, Cap, Empty, Group, Meter, Nav, Screen, T, TextBtn, Thumb, TileIc, Title } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { ExtraKey, EXTRAS, ExtrasSheet, defaults, ORDER, summary } from '../ui/ExtrasSheet';
import { fmt, shortAddr } from '../lib/format';
import { loadWallet, startEdit, updateDraft } from '../state/actions';
import { confirmAction, toast, useApp } from '../state/store';
import { MOCK } from '../api/client';

export default function List() {
  const router = useRouter();
  const d = useApp((s) => s.draft);
  const me = useApp((s) => s.me);
  const cfg = useApp((s) => s.config);
  const address = useApp((s) => s.address);
  const [sheet, setSheet] = useState<'add' | ExtraKey | null>(null);
  const total = d.clips.reduce((a, c) => a + (c.kind === 'video' ? c.durationSec : 0), 0);
  const price = cfg?.editPriceUsd ?? 3.5;
  const monthly = me?.user.plan === 'monthly' && (!me.user.planRenewsAt || new Date(me.user.planRenewsAt) > new Date());

  const openEditor = (t: ExtraKey) => {
    if (!d.extras[t]) updateDraft((x) => ({ ...x, extras: { ...x.extras, [t]: defaults(t) } }));
    setSheet(t);
  };

  const go = async () => {
    if (!monthly) {
      const w = await loadWallet();
      if (!MOCK && w && Number(w.usdcMicro) < price * 1e6) { toast('Not enough USDC. Open Receive for the devnet faucet.'); return; }
      const ok = await confirmAction({
        title: `Start edit · $${price.toFixed(2)} USDC from your wallet`,
        rows: [['Edit', d.name || 'Untitled project'], ['Cost', `$${price.toFixed(2)} USDC`], ['From', address ? shortAddr(address, 4, 4) : 'Your wallet'], ['Network fee', 'Paid by ChainCut']],
        cta: 'Enter your passcode to pay',
      });
      if (!ok) return;
    }
    startEdit();
    router.replace('/working');
  };

  return (
    <>
      <Screen
        header={<Nav left={<BackBtn label="Gallery" onPress={() => router.back()} />} right={<Cap>Step 3 of 4</Cap>} />}
        dock={<View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><Btn label={monthly ? 'Continue · included in Monthly' : `Continue · $${price.toFixed(2)}`} disabled={!d.clips.length} onPress={go} style={{ flex: 1 }} /><TextBtn label="Add more" onPress={() => router.back()} /></View>}
      >
        <Cap size={15} style={{ marginTop: 10 }}>{d.name || 'Untitled project'}</Cap>
        <Title text={'Your\n*footage*'} size={52} accent={C.a1} style={{ marginTop: 6 }} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 10 }}>
          <Cap size={15}>{d.clips.length} {d.clips.length === 1 ? 'clip' : 'clips'}</Cap><Cap size={15} num>{fmt(total)} of 10:00</Cap>
        </View>
        <Meter pct={(total / 600) * 100} style={{ marginTop: 10 }} />
        <Group>
          {!d.clips.length ? <Empty title={'Nothing\nadded *yet*'} cta="Open gallery" onCta={() => router.back()} /> : (
            <View>
              {d.clips.map((c, i) => (
                <View key={c.key} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingLeft: 14, paddingRight: 6, gap: 14, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
                  <View style={{ width: 52, height: 52, borderRadius: 12, overflow: 'hidden' }}>
                    {c.thumb ? <Image source={{ uri: c.thumb }} style={{ width: 52, height: 52 }} /> : <Thumb seed={i + 3} />}
                  </View>
                  <View style={{ flex: 1 }}>
                    <T w="s" size={16} ls={-0.01}>{c.kind === 'video' ? 'Video' : 'Photo'}</T>
                    <T mono size={12} color={C.mute} lines={1}>{c.name}</T>
                    <T size={14} color={C.mute} num style={{ marginTop: 2 }}>{c.kind === 'video' ? fmt(c.durationSec) : 'Still image'}</T>
                  </View>
                  <Pressable onPress={() => updateDraft((x) => ({ ...x, clips: x.clips.filter((cc) => cc.key !== c.key) }))} accessibilityLabel={`Remove ${c.name}`} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: C.fill2, alignItems: 'center', justifyContent: 'center' }}><Icon name="minus" size={12} /></View></Pressable>
                </View>
              ))}
              {ORDER.filter((t) => d.extras[t]).map((t) => (
                <View key={t} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingLeft: 14, paddingRight: 6, gap: 14, borderTopWidth: 1, borderTopColor: C.line }}>
                  <Pressable onPress={() => openEditor(t)} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                    <TileIc icon={t} tint={EXTRAS[t].tint} />
                    <View style={{ flex: 1 }}><T w="s" size={16} ls={-0.01}>{EXTRAS[t].title}</T><T size={14} color={C.mute} lines={2} style={{ marginTop: 2 }}>{summary(t, d.extras)}</T></View>
                  </Pressable>
                  <Pressable onPress={() => updateDraft((x) => { const e = { ...x.extras }; delete e[t]; return { ...x, extras: e }; })} accessibilityLabel={`Remove ${EXTRAS[t].title}`} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: C.fill2, alignItems: 'center', justifyContent: 'center' }}><Icon name="minus" size={12} /></View></Pressable>
                </View>
              ))}
              <Pressable onPress={() => setSheet('add')} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingLeft: 14, paddingRight: 14, gap: 14, borderTopWidth: 1, borderTopColor: C.line }}>
                <TileIc icon="plus" tint={C.a1} />
                <View style={{ flex: 1 }}><T w="s" size={16} ls={-0.01}>Add to this edit</T><T size={14} color={C.mute} style={{ marginTop: 2 }}>Audio, look, effects, stickers, notes</T></View>
                <Icon name="chev" size={14} color={C.mute2} />
              </Pressable>
            </View>
          )}
        </Group>
        <T size={14} color={C.mute} style={{ marginTop: 14, lineHeight: 20 }}>{monthly ? 'Included in your Monthly plan.' : `Starting the edit charges $${price.toFixed(2)} USDC from your wallet (x402). You confirm with your passcode first.`}</T>
      </Screen>
      <ExtrasSheet type={sheet} extras={d.extras} onChange={(fn) => updateDraft((x) => ({ ...x, extras: fn(x.extras) }))} onClose={() => setSheet(null)} onOpen={openEditor} />
    </>
  );
}
