import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { C } from '../ui/theme';
import { Brand, Cap, Nav, Notice, Screen, Stars, T, Title } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { fmt, money } from '../lib/format';
import { pStatus } from '../lib/project';
import { jobActive, loadMe, loadWallet, refreshProjects } from '../state/actions';
import { toast, useApp } from '../state/store';
import { startNewProject } from '../lib/nav';

const Chev = ({ small }: { small?: boolean }) => (
  <View style={{ width: small ? 22 : 28, height: small ? 22 : 28, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.55)', alignItems: 'center', justifyContent: 'center' }}><Icon name="chev" size={small ? 11 : 13} /></View>
);
const card = { borderRadius: 28, padding: 20, minHeight: 176, justifyContent: 'space-between' as const };

export default function Home() {
  const router = useRouter();
  const me = useApp((s) => s.me);
  const wallet = useApp((s) => s.wallet);
  const projects = useApp((s) => s.projects);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([loadMe().catch(() => {}), loadWallet(), refreshProjects().catch(() => {})]);
    setRefreshing(false);
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const usd = wallet?.usd ?? 0;
  const whole = Math.floor(usd), cents = Math.round((usd - whole) * 100);
  const st = me?.stats;
  const att = me?.attention;
  const newProject = () => { if (jobActive()) { toast('ChainCut is still working on your current edit'); return; } startNewProject(router); };

  return (
    <Screen
      onRefresh={refresh} refreshing={refreshing}
      header={<Nav left={<Brand />} right={<Pressable onPress={() => router.push('/profile')} accessibilityLabel="Profile" style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.fill, alignItems: 'center', justifyContent: 'center' }}><Icon name="user" size={18} /></Pressable>} />}
    >
      <View style={{ paddingTop: 26, paddingBottom: 22 }}>
        <Pressable onPress={() => router.push('/wallet')} accessibilityLabel="Open wallet">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Cap>Wallet balance</Cap><Icon name="chev" size={10} color={C.mute} stroke={3} /></View>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', marginTop: 6 }}>
            <T w="b" size={72} ls={-0.055} num lines={1} style={{ lineHeight: 72 * 0.98 }}>${whole.toLocaleString('en-US')}</T>
            <T w="s" size={72} color={C.mute2} ls={-0.055} num style={{ lineHeight: 72 * 0.98 }}>.{cents < 10 ? '0' : ''}{cents}</T>
          </View>
        </Pressable>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 }}>
          <T w="m" size={15} color={C.mute} num>+${money(st?.earnedThisWeekUsd ?? 0)} this week</T>
          <Pressable onPress={() => router.push('/receive')} style={{ minHeight: 32, paddingHorizontal: 14, borderRadius: 999, backgroundColor: C.fill, justifyContent: 'center' }}><T w="s" size={14}>Receive</T></Pressable>
        </View>
        {att ? <Notice title={`${att.projectName} needs changes`} sub={`${att.clientName} left ${att.total} corrections${att.open < att.total ? ` · ${att.open} open` : ''}`} onPress={() => router.push({ pathname: '/corrections/[id]', params: { id: att.projectId } })} /> : null}
      </View>

      <View style={{ gap: 10, paddingBottom: 28 }}>
        <Pressable onPress={newProject} accessibilityLabel="Add footage" style={({ pressed }) => ({ height: 132, borderRadius: 28, backgroundColor: C.ink, paddingLeft: 28, paddingRight: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', transform: [{ scale: pressed ? 0.975 : 1 }] })}>
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'baseline' }}><T w="b" size={36} ls={-0.05} color="#fff">Add </T><T serif size={40} color="#fff">footage</T></View>
            <T w="m" size={14} color="#fff" style={{ opacity: 0.55, marginTop: 10 }}>Up to 10 min in, 3 min out</T>
          </View>
          <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}><Icon name="plus" size={24} stroke={2.4} /></View>
        </Pressable>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable onPress={() => router.push('/booth')} style={{ flex: 6, backgroundColor: C.a1, ...card, paddingVertical: 18 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><T w="s" size={15}>Booth</T><Chev /></View>
            <View><T w="b" size={60} ls={-0.055} num style={{ lineHeight: 56 }}>{st?.boothReviewing ?? 0}</T><T w="m" size={14} style={{ opacity: 0.55, marginTop: 8 }}>clients reviewing</T></View>
          </Pressable>
          <Pressable onPress={() => router.push('/send')} style={{ flex: 4, backgroundColor: C.a2, ...card, paddingVertical: 18, paddingHorizontal: 16 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><T w="s" size={14}>Send</T><Chev small /></View>
            <View>
              <T w="b" size={23} ls={-0.04} style={{ lineHeight: 24 }}>USDC or</T>
              <T serif size={26} style={{ lineHeight: 26 }}>SOL</T>
              <T w="m" size={14} style={{ opacity: 0.55, marginTop: 8 }}>To any address</T>
            </View>
          </Pressable>
        </View>

        <Pressable onPress={() => router.push('/projects')} style={{ backgroundColor: C.fill, borderRadius: 28, padding: 20, gap: 6 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><T w="s" size={15}>Projects</T><T w="m" size={14} color={C.mute} style={{ opacity: 0.9 }} num>{projects.length} total</T></View>
          <View>
            {projects.slice(0, 3).map((p, i) => (
              <View key={p.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 48, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
                <T w="s" size={17} ls={-0.01} lines={1} style={{ flex: 1 }}>{p.name}</T>
                <T w="m" size={14} color={C.mute} num>{p.status === 'done' && p.durationSec ? fmt(p.durationSec) + ' · ' : ''}{pStatus(p)}</T>
              </View>
            ))}
          </View>
        </Pressable>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable onPress={() => router.push('/reviews')} style={{ flex: 1, backgroundColor: C.fill2, ...card }}>
            <T w="s" size={15}>Reviews</T>
            <View>
              <Stars n={5} />
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 6 }}><T w="s" size={46} ls={-0.04} num style={{ lineHeight: 48 }}>{st?.rating?.toFixed(1) ?? '–'}</T><T w="m" size={14} color={C.mute}>out of 5</T></View>
              <T w="m" size={14} style={{ opacity: 0.55, marginTop: 8 }}>{st?.reviews ?? 0} reviews, on-chain</T>
            </View>
          </Pressable>
          <Pressable onPress={() => router.push('/finance')} style={{ flex: 1, backgroundColor: C.fill, ...card }}>
            <T w="s" size={15}>Earned</T>
            <View><T w="b" size={60} ls={-0.055} num style={{ lineHeight: 56 }}>${Math.round(st?.earnedThisMonthUsd ?? 0)}</T><T w="m" size={14} style={{ opacity: 0.55, marginTop: 8 }}>This month</T></View>
          </Pressable>
        </View>
      </View>
    </Screen>
  );
}
