import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { C, F } from '../../ui/theme';
import { Btn, Cap, Group, Meter, Screen, T, Title } from '../../ui/kit';
import { Icon } from '../../ui/Icon';
import { PageNav } from '../../ui/page';
import { VideoBox, VideoBoxHandle } from '../../ui/VideoBox';
import { ReviseSheet } from '../../ui/ProjectSheets';
import { api, abs } from '../../api/client';
import type { Comment, JobStatus, ProjectDetail, Share } from '../../api/types';
import { fmt, money, whenLabel } from '../../lib/format';
import { seedOf } from '../../lib/project';
import { adoptJob, loadMe, refreshProjects } from '../../state/actions';
import { toast, useApp } from '../../state/store';
import { TextInput } from 'react-native';

export default function Corrections() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const job = useApp((s) => s.job);
  const [d, setD] = useState<ProjectDetail | null>(null);
  const [sel, setSel] = useState(0);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(false);
  const player = useRef<VideoBoxHandle>(null);

  const load = useCallback(async () => { try { setD(await api<ProjectDetail>('GET', `/api/projects/${id}`)); } catch (e) { toast((e as Error).message); } }, [id]);
  useEffect(() => { load(); }, [load]);
  const fixing = job?.kind === 'fixes' && job.projectId === id && (job.phase === 'running' || job.phase === 'uploading');
  useEffect(() => { if (job?.kind === 'fixes' && job.projectId === id && job.phase === 'done') { load(); toast('All corrections applied'); } }, [job?.phase, job?.kind, job?.projectId, id, load]);

  if (!d) return <Screen header={<PageNav back="Project" />}><Cap style={{ marginTop: 20 }}>Loading…</Cap></Screen>;
  const share = d.share as Share | null;
  const vn = Math.max(0, ...d.comments.map((c) => c.versionN));
  const fixes: Comment[] = d.comments.filter((c) => c.versionN === vn).sort((a, b) => (a.tSec ?? 0) - (b.tSec ?? 0));
  const n = fixes.length;
  const done = fixes.filter((c) => c.resolved).length;
  const all = n > 0 && done === n;
  const cur = fixes[Math.min(sel, Math.max(0, n - 1))];
  const dur = d.versions.length ? d.versions[d.versions.length - 1].durationSec : d.project.durationSec ?? 1;
  const latest = d.versions.length ? d.versions[d.versions.length - 1] : null;
  const client = share?.clientName ?? 'your client';

  const tap = (i: number) => { setSel(i); const t = fixes[i].tSec; if (t != null) player.current?.seek(t); };
  const tick = async (c: Comment) => {
    setD((x) => (x ? { ...x, comments: x.comments.map((k) => (k.id === c.id ? { ...k, resolved: !k.resolved } : k)) } : x));
    try { await api('PATCH', `/api/comments/${c.id}`, { resolved: !c.resolved }); loadMe().catch(() => {}); } catch (e) { toast((e as Error).message); load(); }
  };
  const apply = async () => {
    setBusy(true);
    try { const r = await api<{ job: JobStatus }>('POST', `/api/projects/${id}/fixes/apply`, {}); adoptJob(r.job, id!, d.project.name, 'fixes'); } catch (e) { toast((e as Error).message); }
    setBusy(false);
  };
  const sendVersion = async () => {
    setBusy(true);
    try {
      await api<Share>('POST', `/api/projects/${id}/share/send-version`, { note: note.trim() || undefined });
      refreshProjects().catch(() => {}); loadMe().catch(() => {});
      toast(`Version ${(share?.round ?? 1) + 1} sent. ${client} was notified`);
      router.replace('/booth');
    } catch (e) { toast((e as Error).message); }
    setBusy(false);
  };

  return (
    <>
      <Screen header={<PageNav back="Project" />} onRefresh={load}>
        <Title text={'Client\n*corrections*'} size={42} accent={C.a2} style={{ marginTop: 10 }} />
        <T w="m" size={15} color={C.mute} style={{ marginTop: 8 }}>{d.project.name} · Version {share?.round ?? vn} · {client} asked for changes {whenLabel(share?.updatedAt ?? new Date().toISOString()).toLowerCase()}</T>

        <View style={{ marginTop: 20 }}>
          <VideoBox ref={player} width={260} url={abs(latest?.previewUrl ?? latest?.videoUrl)} seed={seedOf(id!)}>
            {cur ? (
              <View style={{ position: 'absolute', left: 10, right: 10, bottom: 56, padding: 10, paddingHorizontal: 12, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.55)' }}>
                <T w="s" size={14} color="#fff" style={{ lineHeight: 19 }}><T w="s" size={14} color={C.a2} num>{cur.tSec != null ? fmt(cur.tSec) : '–'}  </T>{cur.text}</T>
              </View>
            ) : null}
          </VideoBox>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: C.fill2, marginTop: 18, width: 260, maxWidth: '100%' }}>
            {fixes.map((c, i) => c.tSec != null ? (
              <View key={c.id} style={{ position: 'absolute', top: -3, left: `${Math.min(100, (c.tSec / Math.max(1, dur)) * 100)}%`, marginLeft: -6, width: 12, height: 12, borderRadius: 6, backgroundColor: c.resolved ? C.a2 : C.ink, borderWidth: c.resolved ? 2 : 0, borderColor: C.ink, transform: [{ scale: i === sel ? 1.6 : 1 }] }} />
            ) : null)}
          </View>
        </View>

        <View style={{ marginTop: 22, flexDirection: 'row', gap: 12, padding: 16, paddingHorizontal: 18, borderRadius: 22, backgroundColor: C.fill }}>
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.a1, alignItems: 'center', justifyContent: 'center' }}><T w="b" size={15}>{(share?.clientName ?? 'C').charAt(0)}</T></View>
          <View style={{ flex: 1 }}>
            <T size={16} style={{ lineHeight: 22 }}>{d.clientNote || 'Please fix the notes below.'}</T>
            <Cap style={{ marginTop: 4 }}>{share?.clientName ?? 'Client'} · {whenLabel(share?.updatedAt ?? new Date().toISOString())}</Cap>
          </View>
        </View>

        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 20, marginBottom: 8 }}>
          <T w="s" size={15}>{all ? 'All fixed' : `${done} of ${n} fixed`}</T><T w="m" size={15} color={C.mute}>Tap a note to see the moment</T>
        </View>
        <Meter pct={n ? (done / n) * 100 : 0} />
        <Group style={{ marginTop: 14 }}>
          {fixes.map((c, i) => (
            <View key={c.id} style={{ flexDirection: 'row', borderTopWidth: i ? 1 : 0, borderTopColor: C.line, backgroundColor: i === sel ? C.fill2 : 'transparent' }}>
              <Pressable onPress={() => tap(i)} style={{ flex: 1, flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 16, paddingLeft: 18, paddingRight: 4 }}>
                <View style={{ minHeight: 26, paddingHorizontal: 9, borderRadius: 13, backgroundColor: '#fff', justifyContent: 'center' }}><T w="b" size={13} num>{c.tSec != null ? fmt(c.tSec) : 'Note'}</T></View>
                <T size={16} color={c.resolved ? C.mute : C.ink} style={{ flex: 1, lineHeight: 22, textDecorationLine: c.resolved ? 'line-through' : 'none' }}>{c.text}</T>
              </Pressable>
              <Pressable onPress={() => tick(c)} accessibilityRole="checkbox" accessibilityState={{ checked: c.resolved }} accessibilityLabel={`Mark correction at ${c.tSec != null ? fmt(c.tSec) : 'general'} as fixed`} style={{ width: 56, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: C.ink, backgroundColor: c.resolved ? C.a2 : 'transparent', alignItems: 'center', justifyContent: 'center' }}>{c.resolved ? <Icon name="check" size={14} /> : null}</View>
              </Pressable>
            </View>
          ))}
        </Group>

        {fixing ? (
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center', padding: 16, paddingHorizontal: 18, borderRadius: 22, backgroundColor: C.a1, marginTop: 16 }}>
            <ActivityIndicator color={C.ink} />
            <View style={{ flex: 1 }}><T w="s" size={16}>ChainCut is applying {n - done} correction{n - done === 1 ? '' : 's'}</T><T size={14} style={{ opacity: 0.65 }}>Re-cutting only the moments flagged.  {Math.round(job?.status?.progress ?? 0)}%</T></View>
          </View>
        ) : all ? (
          <View>
            <TextInput value={note} onChangeText={setNote} multiline placeholder={`Add a note for ${client} (optional)`} placeholderTextColor={C.mute} style={{ marginTop: 16, minHeight: 84, padding: 14, paddingHorizontal: 16, borderRadius: 20, backgroundColor: C.fill, fontFamily: F.r, fontSize: 16, color: C.ink, textAlignVertical: 'top' }} />
            <View style={{ gap: 10, marginTop: 16 }}><Btn icon="send" label={`Send Version ${(share?.round ?? 1) + 1} to ${client}`} busy={busy} onPress={sendVersion} /></View>
            <T size={14} color={C.mute} style={{ marginTop: 12 }}>The price stays ${money(share?.priceUsd ?? 0, 0)}.</T>
          </View>
        ) : (
          <View>
            <View style={{ gap: 10, marginTop: 16 }}>
              <Btn label="Let ChainCut apply the fixes" busy={busy} onPress={apply} />
              <Btn soft icon="pen" label="Fix it myself" onPress={() => setEdit(true)} />
            </View>
            <T size={14} color={C.mute} style={{ marginTop: 12 }}>You can also tick each correction off as you go.</T>
          </View>
        )}
        <View style={{ height: 28 }} />
      </Screen>
      <ReviseSheet visible={edit} onClose={() => setEdit(false)} projectId={id!} projectName={d.project.name} onQueued={() => toast('Revision queued. Find it under In process')} />
    </>
  );
}
