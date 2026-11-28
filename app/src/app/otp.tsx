import React, { useEffect, useRef, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { C, F } from '../ui/theme';
import { Cap, Screen, T, Title } from '../ui/kit';
import { AuthNav } from '../ui/auth';
import { resendCode, verifyOtp } from '../state/actions';
import { toast, useApp } from '../state/store';

export default function Otp() {
  const router = useRouter();
  const params = useLocalSearchParams<{ dev?: string }>();
  const email = useApp((s) => s.email);
  const [code, setCode] = useState('');
  const [secs, setSecs] = useState(30);
  const [msg, setMsg] = useState('');
  const [dev, setDev] = useState<string | undefined>(params.dev);
  const input = useRef<React.ElementRef<typeof TextInput>>(null);

  useEffect(() => { if (secs <= 0) return; const t = setTimeout(() => setSecs((s) => s - 1), 1000); return () => clearTimeout(t); }, [secs]);
  // Until email sending is set up, the server returns the code and we fill it in for the user, one digit at a
  // time so it reads as "filling in" rather than a jump, then submit. (Server: OTP_AUTOFILL / RESEND_API_KEY.)
  const [filling, setFilling] = useState(false);
  useEffect(() => {
    if (!dev || !/^\d{6}$/.test(dev)) { const t = setTimeout(() => input.current?.focus(), 300); return () => clearTimeout(t); }
    setFilling(true); setMsg(''); setCode('');
    const timers = dev.split('').map((_, i) => setTimeout(() => {
      const v = dev.slice(0, i + 1);
      setCode(v);
      if (v.length === 6) { setFilling(false); submit(v); }
    }, 500 + i * 110));
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dev]);

  const submit = async (c: string) => {
    setMsg('Checking…');
    try { await verifyOtp(c); router.replace('/setup'); } catch (e) { setMsg((e as Error).message); setCode(''); }
  };
  const onChange = (t: string) => { const v = t.replace(/\D/g, '').slice(0, 6); setCode(v); if (v.length === 6) submit(v); };
  const resend = async () => { try { setDev(await resendCode()); setSecs(30); toast('A new code is on its way'); } catch (e) { setMsg((e as Error).message); } };

  return (
    <Screen header={<AuthNav step="Step 2 of 4" />}>
      <Title text={'Check your\n*inbox*'} size={48} accent={C.a1} style={{ marginTop: 10 }} />
      <T w="m" size={15} color={C.mute} style={{ marginTop: 10 }}>{dev ? `Verifying ${email || 'your email'}. Your code is filled in for you.` : `We sent a 6 digit code to ${email || 'you'}.`}</T>
      <Pressable onPress={() => input.current?.focus()} style={{ marginTop: 26 }}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {Array.from({ length: 6 }).map((_, i) => (
            <View key={i} style={{ flex: 1, aspectRatio: 1 / 1.15, borderRadius: 16, backgroundColor: i === code.length ? '#fff' : C.fill, borderWidth: 2, borderColor: i === code.length ? C.ink : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
              <T w="b" size={28} ls={-0.03}>{code[i] ?? ''}</T>
            </View>
          ))}
        </View>
        <TextInput ref={input} value={code} onChangeText={onChange} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" textContentType="oneTimeCode" style={{ position: 'absolute', opacity: 0, height: 1, width: 1 }} accessibilityLabel="6 digit code" />
      </Pressable>
      <View style={{ minHeight: 26, marginTop: 18, alignItems: 'center' }}>
        {msg ? <T w="m" size={15} color={msg === 'Checking…' ? C.mute : C.err} align="center">{msg}</T> : secs > 0 ? <Cap size={15}>Resend code in 0:{secs < 10 ? '0' : ''}{secs}</Cap> : <Pressable onPress={resend}><T w="s" size={15} style={{ textDecorationLine: 'underline' }}>Resend code</T></Pressable>}
      </View>
      {filling ? <T size={14} color={C.mute} align="center" style={{ marginTop: 14 }}>Filling in your code…</T> : null}
    </Screen>
  );
}
