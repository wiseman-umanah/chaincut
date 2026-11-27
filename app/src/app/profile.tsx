import React, { useEffect, useState } from 'react';
import { Share, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Updates from 'expo-updates';
import Constants from 'expo-constants';
import { C } from '../ui/theme';
import { Btn, Cap, Group, ListPick, Screen, SecH, Sheet, Switch, T, TextBtn } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { MiniCard, ReviewItem, Tri } from '../ui/misc';
import { PageNav } from '../ui/page';
import { PinEntry } from '../ui/auth';
import { api } from '../api/client';
import type { CreatorPage } from '../api/types';
import { signOut, savePasscode, setFace, setNotif } from '../state/actions';
import { confirmAction, getState, toast, useApp } from '../state/store';
import { biometricPrompt, biometricsAvailable, setPasscode } from '../wallet/keystore';
import { shortAddr } from '../lib/format';

export default function Profile() {
  const router = useRouter();
  const me = useApp((s) => s.me);
  const address = useApp((s) => s.address) ?? '';
  const faceOn = useApp((s) => s.faceOn);
  const notifOn = useApp((s) => s.notifOn);
  const apiUrl = useApp((s) => s.apiUrl);
  const [page, setPage] = useState<CreatorPage | null>(null);
  const [pc, setPc] = useState<null | 'new' | 'confirm'>(null);
  const [first, setFirst] = useState('');
  const [shake, setShake] = useState(0);
  const [updMsg, setUpdMsg] = useState('');
  useEffect(() => { api<CreatorPage>('GET', '/api/reviews').then(setPage).catch(() => {}); }, []);

  const u = me?.user;
  const st = me?.stats;
  const planLine = u?.plan === 'monthly' ? `Monthly · $${getState().config?.monthlyPriceUsd ?? 15} a month` : `Pay per video · $${(getState().config?.editPriceUsd ?? 3.5).toFixed(2)} each`;

  const toggleFace = async (on: boolean) => {
    if (on) {
      if (!(await biometricsAvailable())) { toast('Set up a fingerprint or face on this phone first'); return; }
      if (!(await biometricPrompt('Turn on Face ID for ChainCut'))) { toast('Face ID was not turned on'); return; }
    }
    await setFace(on);
  };
  const changePass = async () => {
    const ok = await confirmAction({ title: 'Change passcode', rows: [['Action', 'Set a new passcode']], cta: 'Enter your current passcode' });
    if (ok) { setFirst(''); setPc('new'); }
  };
  const pinDone = async (pin: string) => {
    if (pc === 'new') { setFirst(pin); setPc('confirm'); return; }
    if (pin !== first) { setFirst(''); setPc('new'); setShake((s) => s + 1); toast('Those did not match. Start again.'); return; }
    await setPasscode(pin); setPc(null); toast('Passcode updated');
  };
  const checkUpdates = async () => {
    if (__DEV__ || !Updates.isEnabled) { setUpdMsg('Updates are only available in installed builds'); return; }
    setUpdMsg('Checking…');
    try {
      const r = await Updates.checkForUpdateAsync();
      if (!r.isAvailable) { setUpdMsg('You are up to date'); return; }
      setUpdMsg('Downloading…'); await Updates.fetchUpdateAsync(); setUpdMsg('Restarting…'); await Updates.reloadAsync();
    } catch (e) { setUpdMsg('Could not check: ' + (e as Error).message); }
  };
  const out = async () => { await signOut(); router.replace('/signin'); };

  return (
    <Screen header={<PageNav />}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 14 }}>
        <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: C.a2, alignItems: 'center', justifyContent: 'center' }}><T w="b" size={34} ls={-0.04}>{(u?.name ?? 'C').charAt(0).toUpperCase()}</T></View>
        <View style={{ flex: 1 }}>
          <T w="b" size={30} ls={-0.04} style={{ lineHeight: 32 }}>{u?.name ?? 'Your profile'}</T>
          <Cap size={15} style={{ marginTop: 6 }}>{u?.city ? u.city + ' · ' : ''}{shortAddr(address, 6, 4)}</Cap>
        </View>
      </View>
      <Tri>
        <MiniCard label="Projects" value={String(st?.projects ?? 0)} tint={C.a1} />
        <MiniCard label="Rating" value={st?.rating?.toFixed(1) ?? '–'} onPress={() => router.push('/reviews')} />
        <MiniCard label="Earned" value={'$' + Math.round(st?.earnedThisMonthUsd ?? 0)} tint={C.a2} />
      </Tri>
      <View style={{ marginTop: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Cap color={C.mute} style={{ fontFamily: 'Inter_600SemiBold' }}>Reviews from clients</Cap>
        <TextBtn label="See all" onPress={() => router.push('/reviews')} />
      </View>
      <Group style={{ marginTop: 8 }}>
        {page?.reviews.length ? page.reviews.slice(0, 3).map((r, i) => <View key={r.tx} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}><ReviewItem r={r} /></View>) : <View style={{ padding: 18 }}><Cap size={15}>No reviews yet. They arrive with each client payment.</Cap></View>}
      </Group>
      <Btn soft style={{ marginTop: 12 }} label="Share your review page" onPress={() => page ? Share.share({ message: page.pageUrl }) : toast('Review page not ready yet')} />

      <SecH>Settings</SecH>
      <Group style={{ marginTop: 8 }}>
        <ListPick first title="Wallet" desc="Balances, address and activity" onPress={() => router.push('/wallet')} />
        <ListPick title="Subscription" desc={planLine} onPress={() => router.push('/subscription')} />
        <ListPick title="Passcode" desc="Unlocks ChainCut and protects every payment" onPress={changePass} />
        <ListPick title="Face ID" desc="Confirm payments and sends with biometrics" right={<Switch on={faceOn} onChange={toggleFace} label="Face ID" />} />
        <ListPick title="Notifications" desc="Client reviews and payments (this phone only)" right={<Switch on={notifOn} onChange={setNotif} label="Notifications" />} />
        <ListPick title="Check for updates" desc={updMsg || `Version ${Constants.expoConfig?.version ?? '1.0.0'} · ${Updates.updateId ? Updates.updateId.slice(0, 8) : 'embedded'}`} onPress={checkUpdates} />
        <ListPick title="Server URL" desc={apiUrl} onPress={() => router.push('/server')} />
      </Group>
      <Group style={{ marginBottom: 28 }}><ListPick first title="Sign out" right={<View />} onPress={out} /></Group>

      <Sheet visible={pc !== null} title={pc === 'confirm' ? 'Confirm new passcode' : 'New passcode'} onClose={() => setPc(null)} closeLabel="Cancel">
        <Cap size={15} align="center" style={{ marginTop: 6 }}>{pc === 'confirm' ? 'Enter the same 6 digits again' : 'Enter a new 6 digit passcode'}</Cap>
        <PinEntry onDone={pinDone} shake={shake} />
      </Sheet>
    </Screen>
  );
}
