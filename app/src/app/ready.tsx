import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { C } from '../ui/theme';
import { Btn, Cap, Nav, Screen, T, TileIc, Title } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { enterApp } from '../state/actions';
import { toast, useApp } from '../state/store';

export default function Ready() {
  const router = useRouter();
  const address = useApp((s) => s.address) ?? '';
  const faceOn = useApp((s) => s.faceOn);
  const [granted, setGranted] = useState<boolean | null>(null);
  const ran = useRef(false);
  useEffect(() => { if (ran.current) return; ran.current = true; enterApp().then((r) => setGranted(r.granted)).catch(() => setGranted(false)); }, []);
  const facts = ['Your keys are made and kept on this device', `Protected by your passcode${faceOn ? ' and Face ID' : ''}`, 'Get paid in USDC on Solana devnet'];
  return (
    <Screen header={<Nav />} dock={<View style={{ gap: 10 }}><Btn label="Go to ChainCut" onPress={() => router.replace('/home')} /><Btn soft label="Back up wallet" onPress={() => router.push({ pathname: '/backup', params: { from: 'ready' } })} /></View>}>
      <View style={{ marginTop: 14 }}><TileIc icon="check" tint={C.a2} size={60} round /></View>
      <Title text={"You're *in*"} size={52} accent={C.a2} style={{ marginTop: 18 }} />
      <T w="m" size={15} color={C.mute} style={{ marginTop: 10 }}>Your account is ready, and we created a wallet for you.</T>
      <View style={{ marginTop: 20, borderRadius: 24, backgroundColor: C.fill, padding: 18, gap: 10 }}>
        <Cap>Your new wallet</Cap>
        <T mono size={14} style={{ lineHeight: 20 }}>{address}</T>
        <Btn soft label="Copy address" onPress={async () => { await Clipboard.setStringAsync(address); toast('Address copied'); }} />
      </View>
      <View style={{ marginTop: 16, gap: 12 }}>
        {facts.map((f) => (
          <View key={f} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: C.a2, alignItems: 'center', justifyContent: 'center' }}><Icon name="check" size={14} /></View>
            <T w="m" size={16} style={{ flex: 1 }}>{f}</T>
          </View>
        ))}
      </View>
      <T w="m" size={14} color={C.mute} style={{ marginTop: 16, lineHeight: 20 }}>
        {granted === null ? 'Sending your welcome grant…' : granted ? 'Welcome grant sent: devnet USDC and a little SOL are on the way to this wallet.' : 'Welcome grant not sent yet. You can claim it from Receive.'}
      </T>
      <T w="s" size={14} style={{ marginTop: 10, lineHeight: 20 }}>Back up your wallet now. If you lose this phone, the 12 word recovery phrase is the only way back in.</T>
    </Screen>
  );
}
