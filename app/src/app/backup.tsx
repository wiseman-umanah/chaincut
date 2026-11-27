import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '../ui/theme';
import { BackBtn, Banner, Btn, Cap, Field, Nav, Screen, T, Title } from '../ui/kit';
import { confirmAction, setState, toast } from '../state/store';
import { readMnemonic } from '../wallet/keystore';
import { kvSet } from '../lib/db';
import { SvgXml } from 'react-native-svg';
import { SECURITY_SVG } from '../ui/illustrations';

export default function Backup() {
  const router = useRouter();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const [words, setWords] = useState<string[] | null>(null);
  const [step, setStep] = useState<'show' | 'confirm'>('show');
  const [answers, setAnswers] = useState<string[]>(['', '', '']);
  const [err, setErr] = useState('');
  const idx = useMemo(() => { const all = Array.from({ length: 12 }, (_, i) => i); all.sort(() => Math.random() - 0.5); return all.slice(0, 3).sort((a, b) => a - b); }, []);

  useEffect(() => {
    (async () => {
      // Coming from "You're in" the user has just set the passcode; from Settings we ask again.
      if (from !== 'ready') { const ok = await confirmAction({ title: 'Show recovery phrase', rows: [['Action', 'Reveal 12 words']] }); if (!ok) { router.back(); return; } }
      const m = await readMnemonic();
      if (!m) { toast('No recovery phrase on this device'); router.back(); return; }
      setWords(m.split(' '));
    })();
  }, [from, router]);

  const verify = async () => {
    const ok = idx.every((i, k) => answers[k].trim().toLowerCase() === words![i]);
    if (!ok) { setErr('Those words do not match. Check your backup and try again.'); return; }
    await kvSet('backedUp', true); setState({ pendingMnemonic: null });
    toast('Wallet backed up');
    if (from === 'ready') router.replace('/home'); else router.back();
  };

  return (
    <Screen header={<Nav left={<BackBtn onPress={() => router.back()} label={from === 'ready' ? 'Skip' : 'Back'} />} />}
      dock={words ? (step === 'show' ? <Btn label="I have written it down" onPress={() => setStep('confirm')} /> : <Btn label="Confirm backup" disabled={answers.some((a) => !a.trim())} onPress={verify} />) : undefined}>
      <Title text={step === 'show' ? 'Back up\n*wallet*' : 'Confirm\n*backup*'} size={48} accent={C.a2} style={{ marginTop: 10 }} />
      {!words ? <Cap style={{ marginTop: 20 }}>Unlocking…</Cap> : step === 'show' ? (
        <View>
          <View style={{ alignItems: 'center', marginTop: 4 }}><SvgXml xml={SECURITY_SVG} width={190} height={190} /></View>
          <T w="m" size={15} color={C.mute} style={{ marginTop: 10, lineHeight: 21 }}>Write these 12 words down in order and keep them somewhere safe. Anyone with them controls your wallet. ChainCut cannot recover them for you.</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 20 }}>
            {words.map((w, i) => (
              <View key={i} style={{ width: '31.5%', borderRadius: 14, backgroundColor: C.fill, paddingVertical: 12, paddingHorizontal: 12, flexDirection: 'row', gap: 6, alignItems: 'baseline' }}>
                <T size={12} color={C.mute} num>{i + 1}</T><T w="s" size={16}>{w}</T>
              </View>
            ))}
          </View>
          <View style={{ marginTop: 16 }}><Banner kind="free"><T w="s" size={15}>Do not screenshot or share this phrase.</T><Cap size={14} color={C.ink} style={{ opacity: 0.65 }}>You can import it into Phantom or Solflare with the same address.</Cap></Banner></View>
        </View>
      ) : (
        <View>
          <T w="m" size={15} color={C.mute} style={{ marginTop: 10 }}>Enter the words you wrote down to prove the backup works.</T>
          {idx.map((i, k) => (
            <View key={i} style={{ marginTop: 16 }}>
              <T w="s" size={13} color={C.mute} style={{ marginBottom: 8 }}>Word {i + 1}</T>
              <Field value={answers[k]} onChangeText={(t) => setAnswers((a) => a.map((x, j) => (j === k ? t : x)))} autoCapitalize="none" autoCorrect={false} placeholder={`Word ${i + 1}`} />
            </View>
          ))}
          <View style={{ minHeight: 22, marginTop: 10 }}><T w="s" size={14} color={C.err}>{err}</T></View>
        </View>
      )}
    </Screen>
  );
}
