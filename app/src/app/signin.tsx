import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { C } from '../ui/theme';
import { Btn, Cap, FaceCircle, Screen, T, TextBtn, Title } from '../ui/kit';
import { AuthNav, PinEntry } from '../ui/auth';
import { completeSignIn, unlockWithBiometrics, unlockWithPin } from '../state/actions';
import { hasWallet, biometricsAvailable } from '../wallet/keystore';
import { useApp } from '../state/store';

export default function SignIn() {
  const router = useRouter();
  const me = useApp((s) => s.me);
  const faceOn = useApp((s) => s.faceOn);
  const [has, setHas] = useState<boolean | null>(null);
  const [mode, setMode] = useState<'face' | 'pin'>('pin');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [scan, setScan] = useState(false);
  const [shake, setShake] = useState(0);
  const name = me?.user.name;

  const finish = async () => {
    setBusy(true); setMsg('');
    try { router.replace(await completeSignIn()); } catch (e) { setMsg((e as Error).message); setBusy(false); }
  };
  const face = async () => {
    setScan(true);
    const ok = await unlockWithBiometrics('Sign in to ChainCut');
    setScan(false);
    if (ok) finish(); else setMode('pin');
  };
  useEffect(() => {
    (async () => {
      const h = await hasWallet(); setHas(h);
      if (h && faceOn && (await biometricsAvailable())) { setMode('face'); face(); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pin = async (p: string) => {
    const r = await unlockWithPin(p);
    if (r.ok) finish();
    else { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}); setShake((s) => s + 1); setMsg(r.fails >= 5 ? 'Too many wrong tries. Use your recovery phrase if you forgot it.' : 'Wrong passcode. Try again.'); }
  };

  return (
    <Screen header={<AuthNav />}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 10 }}>
        <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: C.fill, alignItems: 'center', justifyContent: 'center' }}><T w="b" size={22}>{(name ?? 'C').charAt(0).toUpperCase()}</T></View>
        <View><Cap size={15}>{has === false ? 'No wallet on this device' : 'Welcome back'}</Cap><T w="b" size={20} ls={-0.03}>{name ?? (has ? 'Your account' : 'Sign in another way')}</T></View>
      </View>
      <Title text={'Sign *in*'} size={52} accent={C.a1} style={{ marginTop: 22 }} />
      {has === false ? (
        <View style={{ marginTop: 20, gap: 10 }}>
          <T w="m" size={15} color={C.mute} style={{ lineHeight: 21 }}>This device has no ChainCut wallet. Restore yours from the 12 word recovery phrase, or create a new account.</T>
          <Btn label="Restore from recovery phrase" onPress={() => router.push('/restore')} />
          <Btn soft label="Create account" onPress={() => router.replace('/signup')} />
        </View>
      ) : has ? (
        <View>
          {busy ? <Cap size={15} align="center" style={{ marginTop: 40 }}>Signing in…</Cap> : mode === 'face' ? (
            <View>
              <FaceCircle onPress={face} scanning={scan} />
              <Cap size={15} align="center" style={{ marginTop: 14 }}>{scan ? 'Checking…' : 'Sign in with Face ID'}</Cap>
              <View style={{ alignItems: 'center', marginTop: 4 }}><TextBtn label="Use passcode instead" onPress={() => setMode('pin')} /></View>
            </View>
          ) : (
            <View>
              <Cap size={15} align="center" style={{ marginTop: 14 }}>Enter your 6 digit passcode</Cap>
              <PinEntry onDone={pin} shake={shake} onFace={faceOn ? () => { setMode('face'); face(); } : undefined} />
            </View>
          )}
          <View style={{ minHeight: 22, marginTop: 8 }}><T w="s" size={14} color={C.err} align="center">{msg}</T></View>
          <View style={{ marginTop: 18, flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <TextBtn label="Forgot passcode?" onPress={() => router.push('/restore')} style={{ paddingHorizontal: 0 }} />
            <TextBtn label="Sign in another way" onPress={() => router.push('/restore')} style={{ paddingHorizontal: 0 }} />
          </View>
        </View>
      ) : null}
    </Screen>
  );
}
