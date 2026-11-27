import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { C } from '../ui/theme';
import { Btn, Cap, Pop, Screen, T, TextBtn, TileIc, Title } from '../ui/kit';
import { AuthNav, PinEntry } from '../ui/auth';
import { savePasscode, setFace } from '../state/actions';
import { biometricPrompt, biometricsAvailable } from '../wallet/keystore';
import { toast } from '../state/store';

export default function Passcode() {
  const router = useRouter();
  const [stage, setStage] = useState<'create' | 'confirm'>('create');
  const [first, setFirst] = useState('');
  const [msg, setMsg] = useState('');
  const [shake, setShake] = useState(0);
  const [ask, setAsk] = useState(false);

  const done = async (pin: string) => {
    if (stage === 'create') { setFirst(pin); setStage('confirm'); setMsg(''); return; }
    if (pin === first) {
      await savePasscode(pin);
      if (await biometricsAvailable()) setAsk(true); else router.replace('/ready');
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setStage('create'); setFirst(''); setShake((s) => s + 1); setMsg('Those did not match. Start again.');
    }
  };
  const faceOn = async () => {
    const ok = await biometricPrompt('Turn on Face ID for ChainCut');
    if (ok) { await setFace(true); } else toast('Face ID was not turned on');
    setAsk(false); router.replace('/ready');
  };
  return (
    <Screen header={<AuthNav step="Step 4 of 4" back={false} />}>
      <Title text={stage === 'create' ? 'Create a\n*passcode*' : 'Confirm your\n*passcode*'} size={48} accent={C.a1} style={{ marginTop: 10 }} />
      <T w="m" size={15} color={msg ? C.err : C.mute} style={{ marginTop: 10 }}>{msg || (stage === 'create' ? 'You will use it to unlock ChainCut and approve payments and sends.' : 'Enter the same 6 digits again.')}</T>
      <View style={{ marginTop: 8 }}><PinEntry onDone={done} shake={shake} /></View>
      <Cap size={14} align="center" style={{ marginTop: 12 }}>Your passcode stays on this device.</Cap>
      <Pop visible={ask}>
        <TileIc icon="face" tint={C.a2} size={56} round />
        <Title text={'Use *Face ID* too?'} size={34} />
        <Cap size={15}>Approve payments and sends with a glance or a fingerprint. You can still use your passcode any time.</Cap>
        <Btn label="Turn on Face ID" onPress={faceOn} />
        <TextBtn label="Not now" onPress={() => { setAsk(false); router.replace('/ready'); }} style={{ alignSelf: 'center' }} />
      </Pop>
    </Screen>
  );
}
