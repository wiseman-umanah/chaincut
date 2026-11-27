import React, { useEffect } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { C } from '../ui/theme';
import { BackBtn, Btn, Cap, ChainLoader, Nav, Screen, T, TextBtn, Title } from '../ui/kit';
import { jobLabel } from '../ui/overlays';
import { dismissJob, jobActive, startEdit } from '../state/actions';
import { toast, useApp } from '../state/store';
import { explorerTx } from '../wallet/chain';
import { shortAddr } from '../lib/format';
import { startNewProject } from '../lib/nav';

export default function Working() {
  const router = useRouter();
  const job = useApp((s) => s.job);
  useEffect(() => { if (!job) router.replace('/home'); }, [job, router]);
  if (!job) return null;
  const { text, pct } = jobLabel(job);
  const done = job.phase === 'done';
  const err = job.phase === 'error';
  const label = job.kind === 'render' ? 'Step 4 of 4' : '';
  const open = () => { const id = job.projectId; dismissJob(); if (id) router.replace({ pathname: '/project/[id]', params: { id } }); else router.replace('/projects'); };
  return (
    <Screen
      header={<Nav left={<BackBtn label="Minimize" onPress={() => router.replace('/home')} />} right={label ? <Cap>{label}</Cap> : undefined} />}
      dock={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {err ? <Btn label="Try again" onPress={() => startEdit()} style={{ flex: 1 }} /> : <Btn label="Open project" disabled={!done} onPress={open} style={{ flex: 1 }} />}
          <TextBtn label={err ? 'Back home' : 'New edit'} onPress={() => { if (err) { dismissJob(); router.replace('/home'); } else if (jobActive()) toast('ChainCut is still working on your current edit'); else { dismissJob(); startNewProject(router); } }} />
        </View>
      }
    >
      <Title text={done ? 'Ready\n*to review*' : err ? 'Something\nwent *wrong*' : 'Working\n*on it*'} size={52} accent={C.a2} style={{ marginTop: 10 }} />
      <Cap size={15} style={{ marginTop: 8 }}>{job.subtitle}</Cap>
      <View style={{ marginTop: 26, opacity: done ? 0.6 : 1 }}>
        <ChainLoader h={56} accent={C.a1} color="#bdbdbd" dur={2.8} />
        <ChainLoader h={44} accent={C.a2} color="#cacaca" dur={1.7} reverse />
        <ChainLoader h={56} accent={C.fill2} color="#d6d6d6" dur={2.2} />
      </View>
      {err ? (
        <T w="m" size={16} color={C.err} align="center" style={{ marginTop: 24, lineHeight: 22 }}>{job.error}</T>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 10, marginTop: 24 }}>
          <T w="s" size={22} ls={-0.025} align="center" style={{ flexShrink: 1 }}>{text}</T>
          <T w="m" size={22} color={C.mute} num>{pct}%</T>
        </View>
      )}
      {job.paymentTx ? (
        <Pressable onPress={() => Linking.openURL(explorerTx(job.paymentTx!))} style={{ marginTop: 18, alignSelf: 'center' }}>
          <Cap size={13} align="center">Paid with x402 · tx {shortAddr(job.paymentTx, 6, 6)} <T w="s" size={13} color={C.ink} style={{ textDecorationLine: 'underline' }}>View</T></Cap>
        </Pressable>
      ) : null}
    </Screen>
  );
}
