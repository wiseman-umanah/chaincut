import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '../ui/theme';
import { Btn, Empty, Group, Screen, Seg, Tag, T, TextBtn, Thumb, Title } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { PageNav } from '../ui/page';
import { fmt, whenLabel } from '../lib/format';
import { pStatus, pTint, seedOf } from '../lib/project';
import { refreshProjects } from '../state/actions';
import { toast, useApp } from '../state/store';
import { jobActive } from '../state/actions';
import { startNewProject } from '../lib/nav';
import { abs } from '../api/client';

type Tab = 'draft' | 'process' | 'done';

export default function Projects() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const projects = useApp((s) => s.projects);
  const draft = useApp((s) => s.draft);
  const [tab, setTab] = useState<Tab>((params.tab as Tab) || 'done');
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => { if (params.tab) setTab(params.tab as Tab); }, [params.tab]);
  const refresh = useCallback(async () => { setRefreshing(true); await refreshProjects().catch(() => {}); setRefreshing(false); }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const key = (p: { status: string }) => (p.status === 'processing' ? 'process' : p.status);
  const count = (k: Tab) => projects.filter((p) => key(p) === k).length + (k === 'draft' && draft.name ? 1 : 0);
  const list = projects.filter((p) => key(p) === tab);
  const showLocal = tab === 'draft' && !!draft.name;
  const newProject = () => { if (jobActive()) { toast('ChainCut is still working on your current edit'); return; } startNewProject(router); };

  const Row = ({ onPress, thumbSeed, thumb, name, tag, tint, meta }: { onPress: () => void; thumbSeed: number; thumb?: string | null; name: string; tag: string; tint: string; meta: string }) => (
    <Pressable onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingLeft: 14, paddingRight: 8 }}>
      <Thumb seed={thumbSeed} url={thumb} />
      <View style={{ flex: 1, gap: 5 }}>
        <T w="s" size={16} ls={-0.01}>{name}</T>
        <Tag label={tag} tint={tint} />
        <T size={14} color={C.mute} num>{meta}</T>
      </View>
      <View style={{ width: 28, alignItems: 'center' }}><Icon name="chev" size={14} color={C.mute2} /></View>
    </Pressable>
  );

  return (
    <Screen onRefresh={refresh} refreshing={refreshing} header={<PageNav right={<TextBtn label="New" onPress={newProject} />} />}>
      <Title text={'Your\n*projects*'} size={52} accent={C.a1} style={{ marginTop: 10 }} />
      <Seg style={{ marginTop: 22, marginBottom: 0 }} value={tab} onChange={setTab} items={[{ k: 'draft', label: `Drafts ${count('draft')}` }, { k: 'process', label: `In process ${count('process')}` }, { k: 'done', label: `Completed ${count('done')}` }]} />
      <Group>
        {showLocal ? (
          <Row onPress={() => router.push(draft.clips.length ? '/list' : '/new')} thumbSeed={7} name={draft.name} tag="Draft" tint={C.fill2} meta={`On this phone · ${draft.clips.length} ${draft.clips.length === 1 ? 'clip' : 'clips'}`} />
        ) : null}
        {list.map((p, i) => (
          <View key={p.id} style={{ borderTopWidth: i || showLocal ? 1 : 0, borderTopColor: C.line }}>
            <Row onPress={() => router.push({ pathname: '/project/[id]', params: { id: p.id } })} thumbSeed={seedOf(p.id)} thumb={abs(p.thumbUrl)} name={p.name} tag={pStatus(p)} tint={pTint(p)} meta={p.status === 'done' && p.durationSec ? `${fmt(p.durationSec)} · ${whenLabel(p.updatedAt)}` : whenLabel(p.updatedAt)} />
          </View>
        ))}
        {!list.length && !showLocal ? <Empty title={'Nothing\nhere *yet*'} cta="New project" onCta={newProject} /> : null}
      </Group>
      <View style={{ height: 28 }} />
    </Screen>
  );
}
