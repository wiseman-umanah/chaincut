import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SvgXml } from 'react-native-svg';
import { C } from '../ui/theme';
import { Btn, Brand, ChainLoader, Nav, Screen, T, Title } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { WELCOME_SVG } from '../ui/illustrations';
import { useApp } from '../state/store';

export default function Welcome() {
  const router = useRouter();
  const onboarding = useApp((s) => s.onboarding);
  const [artH, setArtH] = useState(0);
  useEffect(() => {}, []);
  return (
    <Screen
      scroll={false}
      header={<Nav left={<Pressable onLongPress={() => router.push('/server')} delayLongPress={600} accessibilityLabel="ChainCut"><Brand /></Pressable>} />}
      dock={
        <View style={{ gap: 10 }}>
          <Btn label="Get started" onPress={() => router.push('/signup')} />
          <Btn label="Sign in" soft onPress={() => router.push('/signin')} />
          <T size={14} color={C.mute} align="center" style={{ marginTop: 4, lineHeight: 20 }}>By continuing you agree to the Terms and Privacy Policy.</T>
        </View>
      }
    >
      <View style={{ marginTop: 14 }}>
        <Title text={'Edit once.\nGet paid *anywhere*'} size={46} accent={C.a2} />
        <T w="m" size={15} color={C.mute} style={{ marginTop: 10, maxWidth: 340, lineHeight: 21 }}>
          Turn raw talking-head footage into a finished video, send it to your client, and get paid in USDC on Solana.
        </T>
      </View>
      <View style={{ marginTop: 18 }}>
        <ChainLoader h={44} accent={C.a1} color="#bdbdbd" dur={2.8} />
        <ChainLoader h={34} accent={C.a2} color="#cacaca" dur={1.7} reverse />
      </View>
      <View style={{ flex: 1, minHeight: 120, overflow: 'hidden', justifyContent: 'flex-end', alignItems: 'center' }} onLayout={(e) => setArtH(e.nativeEvent.layout.height)}>
        {artH > 0 ? <SvgXml xml={WELCOME_SVG} width="100%" height={Math.min(artH, 340)} preserveAspectRatio="xMidYMax meet" /> : null}
        <View style={{ position: 'absolute', left: 0, top: '8%', paddingVertical: 10, paddingHorizontal: 16, borderRadius: 20, borderBottomLeftRadius: 6, backgroundColor: '#fff', elevation: 4 }}>
          <View style={{ flexDirection: 'row' }}><T w="x" size={17} ls={-0.02}>Why </T><View style={{ backgroundColor: C.a2, paddingHorizontal: 6, borderRadius: 6 }}><T w="x" size={17} ls={-0.02}>Lagos</T></View><T w="x" size={17}>?</T></View>
        </View>
        <View style={{ position: 'absolute', right: 0, top: '30%', flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, paddingRight: 16, borderRadius: 20, backgroundColor: '#fff', elevation: 4 }}>
          <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: C.a2, alignItems: 'center', justifyContent: 'center' }}><Icon name="check" size={16} /></View>
          <View><T w="b" size={14} ls={-0.02}>+120.00 USDC</T><T size={12} color={C.mute}>Paid by Chidi O.</T></View>
        </View>
      </View>
      {onboarding !== 'none' && onboarding !== 'done' ? null : null}
    </Screen>
  );
}
