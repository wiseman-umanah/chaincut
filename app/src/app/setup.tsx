import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { C, F } from '../ui/theme';
import { Btn, Field, Screen, T, Title } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { AuthNav } from '../ui/auth';
import { checkHandle, submitProfile } from '../state/actions';

const RESERVED = ['ada', 'admin', 'chaincut', 'support', 'help'];

export default function Setup() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [city, setCity] = useState('');
  const [avail, setAvail] = useState<null | boolean>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    setAvail(null);
    if (handle.length < 3 || RESERVED.includes(handle)) { if (RESERVED.includes(handle)) setAvail(false); return; }
    let live = true;
    const t = setTimeout(async () => { try { const a = await checkHandle(handle); if (live) setAvail(a); } catch { if (live) setAvail(null); } }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [handle]);

  const msg = !handle ? null : handle.length < 3 ? { bad: true, t: 'Use at least 3 characters' } : avail === false ? { bad: true, t: 'That handle is taken' } : avail === true ? { bad: false, t: `chaincut.app/r/${handle} is yours` } : { bad: false, t: 'Checking…' };
  const ok = avail === true && name.trim().length > 1;
  const go = async () => {
    setBusy(true); setErr('');
    try { await submitProfile({ name: name.trim(), handle, city: city.trim() || undefined }); router.replace('/passcode'); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  return (
    <Screen header={<AuthNav step="Step 3 of 4" back={false} />} dock={<Btn label="Continue" disabled={!ok} busy={busy} onPress={go} />}>
      <Title text={'Set up your\n*profile*'} size={48} accent={C.a1} style={{ marginTop: 10 }} />
      <T w="m" size={15} color={C.mute} style={{ marginTop: 10 }}>This is what clients see on your review page.</T>
      <T w="s" size={13} color={C.mute} style={{ marginTop: 18, marginBottom: 8 }}>Your name</T>
      <Field value={name} onChangeText={setName} placeholder="Ada Okafor" maxLength={40} autoComplete="name" />
      <T w="s" size={13} color={C.mute} style={{ marginTop: 18, marginBottom: 8 }}>Public handle</T>
      <View style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 16, backgroundColor: C.fill, paddingHorizontal: 16 }}>
        <T w="m" size={15} color={C.mute}>chaincut.app/r/</T>
        <Field value={handle} onChangeText={(t) => setHandle(t.toLowerCase().replace(/[^a-z0-9_]/g, ''))} placeholder="ada" maxLength={20} autoCapitalize="none" autoCorrect={false} style={{ flex: 1, backgroundColor: 'transparent', borderWidth: 0, paddingHorizontal: 0, fontFamily: F.s }} accessibilityLabel="Public handle" />
      </View>
      <View style={{ minHeight: 22, marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {msg && !msg.bad && avail === true ? <Icon name="check" size={15} /> : null}
        {msg ? <T w="s" size={14} color={msg.bad ? C.err : C.ink}>{msg.t}</T> : null}
      </View>
      <T w="s" size={13} color={C.mute} style={{ marginTop: 10, marginBottom: 8 }}>City <T size={13} color={C.mute2}>(optional)</T></T>
      <Field value={city} onChangeText={setCity} placeholder="Lagos" maxLength={40} />
      <View style={{ minHeight: 22, marginTop: 10 }}><T w="s" size={14} color={C.err}>{err}</T></View>
    </Screen>
  );
}
