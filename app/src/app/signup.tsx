import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { C } from '../ui/theme';
import { Btn, Cap, Field, Screen, T, Title } from '../ui/kit';
import { AuthNav } from '../ui/auth';
import { signupStart } from '../state/actions';
import { setState } from '../state/store';

export default function Signup() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const valid = /^\S+@\S+\.\S+$/.test(email.trim());
  const go = async () => {
    setBusy(true); setErr('');
    try {
      const dev = await signupStart(email.trim());
      setState({ toast: null });
      router.push({ pathname: '/otp', params: dev ? { dev } : {} });
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  return (
    <Screen header={<AuthNav step="Step 1 of 4" />} dock={<Btn label="Continue" disabled={!valid} busy={busy} onPress={go} />}>
      <Title text={'Create your\n*account*'} size={48} accent={C.a1} style={{ marginTop: 10 }} />
      <T w="m" size={15} color={C.mute} style={{ marginTop: 10 }}>Use your email. We create a wallet for you on this device, so there is nothing to connect.</T>
      <Field style={{ marginTop: 24 }} value={email} onChangeText={setEmail} placeholder="you@email.com" keyboardType="email-address" autoCapitalize="none" autoComplete="email" autoCorrect={false} accessibilityLabel="Email" returnKeyType="go" onSubmitEditing={() => valid && go()} />
      <View style={{ minHeight: 22, marginTop: 8 }}><T w="s" size={14} color={C.err}>{err}</T></View>
      <Cap style={{ marginTop: 16, fontSize: 14, lineHeight: 20 }}>Your wallet keys are generated and kept on this device. You will get a 12 word recovery phrase to back it up.</Cap>
    </Screen>
  );
}
