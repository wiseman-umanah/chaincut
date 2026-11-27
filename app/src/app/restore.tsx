import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { C } from '../ui/theme';
import { Btn, Cap, Field, Screen, T, Title } from '../ui/kit';
import { AuthNav, PinEntry } from '../ui/auth';
import { restoreFromPhrase } from '../state/actions';
import { isValidMnemonic } from '../wallet/derive';

export default function Restore() {
  const router = useRouter();
  const [phrase, setPhrase] = useState('');
  const [stage, setStage] = useState<'phrase' | 'create' | 'confirm' | 'busy'>('phrase');
  const [first, setFirst] = useState('');
  const [err, setErr] = useState('');
  const [shake, setShake] = useState(0);
  const valid = isValidMnemonic(phrase);

  const done = async (pin: string) => {
    if (stage === 'create') { setFirst(pin); setStage('confirm'); setErr(''); return; }
    if (pin !== first) { setStage('create'); setFirst(''); setShake((s) => s + 1); setErr('Those did not match. Start again.'); return; }
    setStage('busy'); setErr('');
    try { router.replace(await restoreFromPhrase(phrase, pin)); } catch (e) { setErr((e as Error).message); setStage('phrase'); }
  };

  return (
    <Screen header={<AuthNav />} dock={stage === 'phrase' ? <Btn label="Continue" disabled={!valid} onPress={() => { setErr(''); setStage('create'); }} /> : undefined}>
      <Title text={'Restore your\n*wallet*'} size={46} accent={C.a1} style={{ marginTop: 10 }} />
      {stage === 'phrase' ? (
        <View>
          <T w="m" size={15} color={C.mute} style={{ marginTop: 10, lineHeight: 21 }}>Enter the 12 word recovery phrase you saved. It replaces any wallet on this device and signs you in with the same address.</T>
          <Field multiline style={{ marginTop: 20, minHeight: 120 }} value={phrase} onChangeText={setPhrase} autoCapitalize="none" autoCorrect={false} placeholder="word1 word2 word3 …" accessibilityLabel="Recovery phrase" />
          <View style={{ minHeight: 22, marginTop: 8 }}><T w="s" size={14} color={C.err}>{err || (phrase.trim().split(/\s+/).length >= 12 && !valid ? 'This is not a valid recovery phrase' : '')}</T></View>
        </View>
      ) : stage === 'busy' ? (
        <Cap size={15} style={{ marginTop: 30 }}>Restoring and signing in…</Cap>
      ) : (
        <View>
          <T w="m" size={15} color={err ? C.err : C.mute} style={{ marginTop: 10 }}>{err || (stage === 'create' ? 'Create a new 6 digit passcode for this device.' : 'Enter the same 6 digits again.')}</T>
          <PinEntry onDone={done} shake={shake} />
        </View>
      )}
    </Screen>
  );
}
