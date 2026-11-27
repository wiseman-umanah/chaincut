import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { C } from '../ui/theme';
import { Banner, Btn, Cap, Pop, Screen, T, Tag, TileIc, Title } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { PageNav } from '../ui/page';
import { api } from '../api/client';
import type { CreatorPage } from '../api/types';
import { subscribeMonthly, switchPerVideo, loadWallet } from '../state/actions';
import { confirmAction, toast, useApp } from '../state/store';
import { money, shortAddr } from '../lib/format';
import { MOCK } from '../api/client';

function Plan({ on, onPress, name, price, unit, lines, current, tint }: { on: boolean; onPress: () => void; name: string; price: string; unit: string; lines: string[]; current: boolean; tint: string }) {
  return (
    <Pressable onPress={onPress} style={{ marginTop: 12, borderRadius: 28, backgroundColor: on ? tint : C.fill, padding: 20, borderWidth: 2, borderColor: on ? C.ink : 'transparent' }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <T w="s" size={17}>{name}</T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {current ? <Tag label="Current" tint={C.ink} /> : null}
          <View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: on ? C.ink : C.mute2, backgroundColor: on ? C.ink : '#fff', alignItems: 'center', justifyContent: 'center' }}>{on ? <Icon name="check" size={13} color="#fff" /> : null}</View>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 10 }}><T w="b" size={52} ls={-0.055} num style={{ lineHeight: 54 }}>{price}</T><T w="m" size={15} color={C.mute}>{unit}</T></View>
      <View style={{ marginTop: 12, gap: 6 }}>{lines.map((l) => <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="check" size={14} /><T w="m" size={15}>{l}</T></View>)}</View>
    </Pressable>
  );
}

export default function Subscription() {
  const router = useRouter();
  const me = useApp((s) => s.me);
  const cfg = useApp((s) => s.config);
  const address = useApp((s) => s.address) ?? '';
  const plan = me?.user.plan === 'monthly' ? 'monthly' : 'per_video';
  const [sel, setSel] = useState<'per_video' | 'monthly'>(plan);
  const [busy, setBusy] = useState(false);
  const [vids, setVids] = useState<number | null>(null);
  const [pop, setPop] = useState<null | { title: string; text: string }>(null);
  const edit = cfg?.editPriceUsd ?? 3.5, month = cfg?.monthlyPriceUsd ?? 15;
  useEffect(() => { setSel(plan); }, [plan]);
  useEffect(() => { api<CreatorPage>('GET', '/api/reviews').then((p) => setVids(p.stats.videosThisMonth)).catch(() => {}); }, []);

  const go = async () => {
    if (sel === plan) return;
    setBusy(true);
    try {
      if (sel === 'monthly') {
        const w = await loadWallet();
        if (!MOCK && w && Number(w.usdcMicro) < month * 1e6) { toast('Not enough USDC. Open Receive for the devnet faucet.'); setBusy(false); return; }
        const ok = await confirmAction({ title: `Monthly · $${month} USDC from your wallet`, rows: [['Plan', 'Monthly'], ['Cost', `$${month.toFixed(2)} USDC`], ['From', shortAddr(address, 4, 4)], ['Network fee', 'Paid by ChainCut']], cta: 'Enter your passcode to pay' });
        if (!ok) { setBusy(false); return; }
        await subscribeMonthly();
        setPop({ title: 'You are on *Monthly*', text: `$${month.toFixed(2)} was taken from your wallet. Every video is included, and it renews in 30 days.` });
      } else {
        await switchPerVideo();
        setPop({ title: 'Pay *per video*', text: `$${edit.toFixed(2)} is charged from your wallet when each edit starts. Your monthly plan has ended.` });
      }
    } catch (e) { toast((e as Error).message); }
    setBusy(false);
  };

  const n = vids ?? 0, pay = n * edit;
  return (
    <Screen header={<PageNav back="Profile" to="/profile" />} dock={<Btn label={sel === plan ? 'Current plan' : sel === 'monthly' ? `Switch to Monthly · $${month}` : 'Switch to pay per video'} disabled={sel === plan} busy={busy} onPress={go} />}>
      <Title text={'Your\n*plan*'} size={52} accent={C.a2} style={{ marginTop: 10 }} />
      <T w="m" size={15} color={C.mute} style={{ marginTop: 10, maxWidth: 340 }}>Pick how you pay for ChainCut edits. You can switch any time.</T>
      {vids != null && vids > 0 ? (
        <View style={{ marginTop: 20 }}><Banner kind="free"><T w="s" size={17}>{n} videos this month</T><Cap size={14} color={C.ink} style={{ opacity: 0.65 }}>Pay per video would cost ${money(pay)}. Monthly costs ${money(month)}{pay > month ? `, so you would keep $${money(pay - month)}.` : '.'}</Cap></Banner></View>
      ) : null}
      <Plan on={sel === 'per_video'} onPress={() => setSel('per_video')} current={plan === 'per_video'} tint={C.a1} name="Pay per video" price={'$' + edit.toFixed(2)} unit="per video" lines={['Pay only when an edit starts', 'No monthly commitment', 'Best for a few videos a month']} />
      <Plan on={sel === 'monthly'} onPress={() => setSel('monthly')} current={plan === 'monthly'} tint={C.a2} name="Monthly" price={'$' + month} unit="per month" lines={['Every video included', 'Cancel any time', `Best from ${Math.max(2, Math.ceil(month / edit))} videos a month`]} />
      <T size={14} color={C.mute} style={{ marginTop: 12, lineHeight: 20 }}>Paid from your wallet in USDC with x402. Per-video edits are charged when you start them; monthly is charged once and renews every 30 days.</T>
      <Pop visible={!!pop} onClose={() => setPop(null)}>
        <TileIc icon="check" tint={C.a2} size={56} round />
        <Title text={pop?.title ?? ''} size={36} accent={C.a2} />
        <Cap size={15}>{pop?.text}</Cap>
        <Btn label="Done" onPress={() => { setPop(null); router.replace('/profile'); }} />
      </Pop>
    </Screen>
  );
}
