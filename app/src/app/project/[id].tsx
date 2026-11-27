import React, { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, Share, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '../../ui/theme';
import { Banner, Btn, Cap, Linkbox, Meter, Screen, T, Title } from '../../ui/kit';
import { Icon } from '../../ui/Icon';
import { PageNav, copyText } from '../../ui/page';
import { VideoBox } from '../../ui/VideoBox';
import { DownloadSheet, ReviseSheet, SendSheet, SentPop } from '../../ui/ProjectSheets';
import { api, abs } from '../../api/client';
import type { ProjectDetail, Share as ShareT } from '../../api/types';
import { fmt, money, shortAddr, whenLabel } from '../../lib/format';
import { seedOf } from '../../lib/project';
import { kvGet } from '../../lib/db';
import { explorerTx } from '../../wallet/chain';
import { toast, useApp } from '../../state/store';

export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const job = useApp((s) => s.job);
  const draft = useApp((s) => s.draft);
  const [d, setD] = useState<ProjectDetail | null>(null);
  const [err, setErr] = useState('');
  const [sheet, setSheet] = useState<null | 'send' | 'dl' | 'edit'>(null);
  const [sent, setSent] = useState<ShareT | null>(null);
  const [tx, setTx] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { const x = await api<ProjectDetail>('GET', `/api/projects/${id}`); setD(x); setErr(''); } catch (e) { setErr((e as Error).message); }
  }, [id]);
  useEffect(() => { load(); kvGet<string>(`paytx:${id}`).then(setTx); }, [load, id]);
  // refresh when the tracked job for this project finishes
  useEffect(() => { if (job?.projectId === id && job.phase === 'done') load(); }, [job?.phase, job?.projectId, id, load]);

  const p = d?.project;
  const share = d?.share ?? null;
  const latest = d?.versions.length ? d.versions[d.versions.length - 1] : null;
  const paymentTx = d?.job?.paymentTx ?? tx ?? (job?.projectId === id ? job.paymentTx : null);
  const live = job?.projectId === id && (job.phase === 'running' || job.phase === 'uploading' || job.phase === 'paying');
  const openCount = d ? d.comments.filter((c) => !c.resolved).length : 0;

  const sharePage = (s: ShareT) => Share.share({ message: s.url });

  return (
    <>
      <Screen header={<PageNav back="Projects" to="/projects" />} onRefresh={load}>
        {!p ? <Cap style={{ marginTop: 20 }}>{err || 'Loading…'}</Cap> : (
          <View>
            <Title text={p.name} size={40} accent={C.a2} style={{ marginTop: 10 }} />
            {p.status === 'done' ? (
              <T w="m" size={15} color={C.mute} style={{ marginTop: 8 }}>{fmt(latest?.durationSec ?? p.durationSec ?? 0)} · 9:16 · Completed {whenLabel(p.updatedAt).toLowerCase()}{p.description ? ' · ' + p.description : ''}{d!.versions.length > 1 ? ` · Version ${d!.versions.length}` : ''}</T>
            ) : p.status === 'processing' ? (
              <T w="m" size={15} color={C.mute} style={{ marginTop: 8 }}>ChainCut is editing this project.</T>
            ) : (
              <T w="m" size={15} color={C.mute} style={{ marginTop: 8 }}>Draft · {whenLabel(p.updatedAt)}{p.description ? ' · ' + p.description : ''}</T>
            )}

            <View style={{ marginTop: 20 }}>
              <VideoBox url={p.status === 'done' ? abs(latest?.videoUrl ?? latest?.previewUrl) : null} seed={seedOf(p.id)} />
            </View>

            <View style={{ marginTop: 22 }}>
              {p.status === 'done' ? (
                <View>
                  {share ? (
                    <Banner kind={share.status === 'changes' ? 'fix' : share.status === 'paid' ? 'paid' : share.status === 'free' ? 'free' : 'a1'}>
                      <T w="s" size={17} ls={-0.01} color={share.status === 'changes' ? '#fff' : C.ink}>
                        {share.status === 'changes' ? `${share.clientName ?? 'Your client'} asked for changes` : share.status === 'paid' ? `Paid · $${money(share.priceUsd, 0)}` : share.status === 'free' ? 'In Booth · No cost' : share.status === 'approved' ? `Approved · $${money(share.priceUsd, 0)} awaiting payment` : `In Booth · $${money(share.priceUsd, 0)} · Client reviewing`}
                      </T>
                      {share.status === 'changes' ? (
                        <>
                          <Cap size={14} color="#fff" style={{ opacity: 0.65 }}>{openCount} of {d!.comments.length} corrections still open · Version {share.round}</Cap>
                          <Btn tone="a2" label="See corrections" onPress={() => router.push({ pathname: '/corrections/[id]', params: { id: p.id } })} />
                        </>
                      ) : null}
                      <Linkbox text={share.url.replace(/^https?:\/\//, '')} onCopy={() => copyText(share.url, 'Link copied')} />
                    </Banner>
                  ) : null}
                  <View style={{ gap: 10, marginTop: 16 }}>
                    {share ? <Btn label="Open in Booth" onPress={() => router.push('/booth')} /> : <Btn icon="send" label="Send to client" onPress={() => setSheet('send')} />}
                    {share ? <Btn soft icon="send" label="Share link" onPress={() => sharePage(share)} /> : null}
                    <Btn soft icon="dl" label="Download" onPress={() => setSheet('dl')} />
                    <Btn soft icon="pen" label="Edit" onPress={() => setSheet('edit')} />
                  </View>
                  {!share ? <T size={14} color={C.mute} style={{ marginTop: 12 }}>Only videos you send appear in the Booth.</T> : null}
                  {d!.versions.length ? (
                    <View style={{ marginTop: 22, borderRadius: 24, backgroundColor: C.fill, padding: 18, gap: 10 }}>
                      <T w="s" size={15}>Activity</T>
                      {paymentTx ? (
                        <Pressable onPress={() => Linking.openURL(explorerTx(paymentTx))} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                          <View style={{ flex: 1 }}><T w="s" size={15}>Edit paid with x402</T><T mono size={12} color={C.mute}>tx {shortAddr(paymentTx, 8, 8)}</T></View>
                          <Icon name="chev" size={14} color={C.mute2} />
                        </Pressable>
                      ) : <Cap size={14}>Edit included in your plan.</Cap>}
                      {d!.versions.map((v) => (
                        <View key={v.n} style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T size={14}>Version {v.n}</T><T size={14} color={C.mute} num>{fmt(v.durationSec)} · {whenLabel(v.createdAt)}</T></View>
                      ))}
                      {latest?.changesSummary ? <Cap size={14}>{latest.changesSummary}</Cap> : null}
                    </View>
                  ) : null}
                </View>
              ) : p.status === 'processing' ? (
                <View>
                  <Banner kind="a1">
                    <T w="s" size={17}>{live ? `Working · ${Math.round(job?.status?.progress ?? job?.uploadPct ?? 0)}%` : 'Editing'}</T>
                    <Meter pct={live ? job?.status?.progress ?? job?.uploadPct ?? 0 : 55} />
                  </Banner>
                  <View style={{ marginTop: 16 }}><Btn label="Open progress" onPress={() => (live ? router.push('/working') : toast('This edit is already running in the background'))} /></View>
                </View>
              ) : (
                <View>
                  <Banner kind="free"><T w="s" size={17}>Not started</T><Cap size={14}>Add footage and extras, then let ChainCut cut it.</Cap></Banner>
                  <View style={{ marginTop: 16 }}><Btn label="Continue setup" onPress={() => router.push(draft.projectId === p.id && draft.clips.length ? '/list' : draft.name ? '/new' : '/new')} /></View>
                </View>
              )}
            </View>
            <View style={{ height: 28 }} />
          </View>
        )}
      </Screen>
      {p ? (
        <>
          <SendSheet visible={sheet === 'send'} projectId={p.id} onClose={() => setSheet(null)} onSent={(s) => { setSheet(null); setSent(s); load(); }} />
          <DownloadSheet visible={sheet === 'dl'} onClose={() => setSheet(null)} detail={d} />
          <ReviseSheet visible={sheet === 'edit'} onClose={() => setSheet(null)} projectId={p.id} projectName={p.name} onQueued={() => { toast('Revision queued. Find it under In process'); router.replace({ pathname: '/projects', params: { tab: 'process' } }); }} />
          <SentPop share={sent} onClose={() => setSent(null)} onBooth={() => { setSent(null); router.push('/booth'); }} />
        </>
      ) : null}
    </>
  );
}
