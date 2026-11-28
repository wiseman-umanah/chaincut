import React from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { C } from '../ui/theme';
import { Btn, Brand, ChainLoader, Nav, Screen, T, Title } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { useApp } from '../state/store';

export default function Welcome() {
  const router = useRouter();
  const onboarding = useApp((s) => s.onboarding);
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
      {/* Product preview: a caption from an edit and a payment landing. (The character illustration was removed.) */}
      <View style={{ flex: 1, minHeight: 140, justifyContent: 'center', gap: 14 }}>
        <View style={{ alignSelf: 'flex-start', paddingVertical: 10, paddingHorizontal: 16, borderRadius: 20, borderBottomLeftRadius: 6, backgroundColor: '#fff', elevation: 4 }}>
          <View style={{ flexDirection: 'row' }}><T w="x" size={17} ls={-0.02}>Why </T><View style={{ backgroundColor: C.a2, paddingHorizontal: 6, borderRadius: 6 }}><T w="x" size={17} ls={-0.02}>Lagos</T></View><T w="x" size={17}>?</T></View>
        </View>
        <View style={{ alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, paddingRight: 16, borderRadius: 20, backgroundColor: '#fff', elevation: 4 }}>
          <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: C.a2, alignItems: 'center', justifyContent: 'center' }}><Icon name="check" size={16} /></View>
          <View><T w="b" size={14} ls={-0.02}>+120.00 USDC</T><T size={12} color={C.mute}>Paid by Chidi O.</T></View>
        </View>
      </View>
      {onboarding !== 'none' && onboarding !== 'done' ? null : null}
    </Screen>
  );
}
