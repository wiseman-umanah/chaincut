import React from 'react';
import { Linking, Pressable, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { C } from '../ui/theme';
import { Btn, Cap, Group, Screen, SecH, T, TileIc, Title } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { PageNav, copyText } from '../ui/page';
import { claimWelcome } from '../state/actions';
import { useApp } from '../state/store';

export default function Receive() {
  const address = useApp((s) => s.address) ?? '';
  const me = useApp((s) => s.me);
  const claimed = me?.user.welcomeGranted ?? true;
  return (
    <Screen header={<PageNav />}>
      <Title text={'*Receive*'} size={52} accent={C.a1} style={{ marginTop: 10 }} />
      <View style={{ alignSelf: 'center', marginTop: 18, padding: 14, borderRadius: 24, backgroundColor: C.fill }}>
        <View style={{ backgroundColor: '#fff', padding: 10, borderRadius: 14 }}>{address ? <QRCode value={address} size={196} color={C.ink} backgroundColor="#fff" /> : null}</View>
      </View>
      <View style={{ marginTop: 16, borderRadius: 18, backgroundColor: C.fill, padding: 14, paddingHorizontal: 16, gap: 10 }}>
        <Cap>Your Solana address</Cap>
        <T mono size={13} style={{ lineHeight: 19 }}>{address}</T>
        <Btn soft label="Copy address" onPress={() => copyText(address, 'Address copied')} />
      </View>
      <T size={14} color={C.mute} style={{ marginTop: 12, lineHeight: 20 }}>Send USDC or SOL on Solana devnet to this address. Other networks or tokens sent here can be lost.</T>

      <SecH>Get devnet funds</SecH>
      <Group style={{ marginTop: 8 }}>
        {[['SOL faucet', 'faucet.solana.com · for network fees', 'https://faucet.solana.com'], ['USDC faucet', 'faucet.circle.com · pick Solana devnet', 'https://faucet.circle.com']].map(([t, d, u], i) => (
          <Pressable key={t} onPress={() => Linking.openURL(u)} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, paddingHorizontal: 18, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
            <TileIc text={t.slice(0, 1)} tint={i ? C.a1 : C.a2} size={40} round />
            <View style={{ flex: 1 }}><T w="s" size={16} ls={-0.01}>{t}</T><T size={13} color={C.mute} style={{ marginTop: 1 }}>{d}</T></View>
            <Icon name="chev" size={14} color={C.mute2} />
          </Pressable>
        ))}
        {!claimed ? (
          <View style={{ padding: 18, gap: 10, borderTopWidth: 1, borderTopColor: C.line }}>
            <T w="s" size={16} ls={-0.01}>Welcome grant</T>
            <T size={13} color={C.mute}>A little devnet USDC and SOL from ChainCut to get you started. One time only.</T>
            <Btn label="Claim welcome grant" onPress={claimWelcome} />
          </View>
        ) : null}
      </Group>
      <View style={{ height: 28 }} />
    </Screen>
  );
}
