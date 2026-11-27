import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { C } from '../ui/theme';
import { Btn, Cap, Field, Screen, T, Title } from '../ui/kit';
import { PageNav } from '../ui/page';
import { DEFAULT_API_URL, MOCK } from '../api/client';
import { ensureConfig, resetApiUrl, setApiUrl } from '../state/actions';
import { toast, useApp } from '../state/store';

/** Hidden developer setting: point a shipped build at a new server / tunnel URL. */
export default function ServerUrl() {
  const router = useRouter();
  const cur = useApp((s) => s.apiUrl);
  const [url, setUrl] = useState(cur);
  const [msg, setMsg] = useState('');
  const save = async () => {
    await setApiUrl(url);
    setMsg('Testing…');
    try { const c = await ensureConfig(); setMsg(`Connected · ${c.network} · edit $${c.editPriceUsd}`); toast('Server URL saved'); } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <Screen header={<PageNav back="Back" />}>
      <Title text={'Server\n*URL*'} size={48} accent={C.a1} style={{ marginTop: 10 }} />
      <T w="m" size={15} color={C.mute} style={{ marginTop: 10, lineHeight: 21 }}>The ChainCut API this app talks to. Change it when your tunnel URL changes. It is remembered on this phone.</T>
      {MOCK ? <T w="s" size={14} style={{ marginTop: 12 }}>Mock mode is on (EXPO_PUBLIC_MOCK=1). No server is used.</T> : null}
      <Field style={{ marginTop: 20 }} value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://your-tunnel.trycloudflare.com" />
      <View style={{ minHeight: 24, marginTop: 8 }}><T w="m" size={14} color={msg.startsWith('Connected') ? C.ink : C.mute}>{msg}</T></View>
      <View style={{ gap: 10, marginTop: 8 }}>
        <Btn label="Save and test" onPress={save} />
        <Btn soft label="Reset to default" onPress={async () => { await resetApiUrl(); setUrl(DEFAULT_API_URL); setMsg(''); }} />
      </View>
      <Cap size={13} style={{ marginTop: 16 }}>Default: {DEFAULT_API_URL}</Cap>
    </Screen>
  );
}
