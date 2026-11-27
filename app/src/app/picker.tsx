import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Linking, Pressable, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import * as ML from 'expo-media-library/legacy';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from '../ui/theme';
import { Art, Btn, Cap, Meter, Nav, Seg, T, TextBtn } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { fmt } from '../lib/format';
import { updateDraft } from '../state/actions';
import { toast, useApp } from '../state/store';
import { MOCK } from '../api/client';

const LIMIT = 600;
type Filter = 'all' | 'video' | 'photo';
interface Item { id: string; uri: string; name: string; kind: 'video' | 'photo'; dur: number }

// Mock mode / emulators without media: synthetic grid so the screen can still be exercised.
const FAKE: Item[] = Array.from({ length: 24 }, (_, i) => ({ id: 'fake' + i, uri: '', name: (i % 4 === 3 ? 'img_' : 'clip_') + (4100 + i * 7) + (i % 4 === 3 ? '.jpg' : '.mov'), kind: i % 4 === 3 ? 'photo' : 'video', dur: i % 4 === 3 ? 0 : 25 + ((i * 37) % 190) }));

export default function Picker() {
  const router = useRouter();
  const ins = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const clips = useApp((s) => s.draft.clips);
  const [filter, setFilter] = useState<Filter>('all');
  const [items, setItems] = useState<Item[]>([]);
  const [perm, setPerm] = useState<'ask' | 'ok' | 'denied'>('ask');
  const [loading, setLoading] = useState(false);
  const cursor = useRef<string | undefined>(undefined);
  const more = useRef(true);
  const tile = (width - 32 - 9) / 4;

  const load = useCallback(async (reset: boolean, f: Filter) => {
    if (loading && !reset) return;
    if (reset) { cursor.current = undefined; more.current = true; }
    if (!more.current) return;
    setLoading(true);
    try {
      const mediaType = f === 'all' ? ['video', 'photo'] : f === 'video' ? ['video'] : ['photo'];
      const res = await ML.getAssetsAsync({ first: 60, after: cursor.current, mediaType: mediaType as any, sortBy: [[ML.SortBy.creationTime, false]] as any });
      cursor.current = res.endCursor; more.current = res.hasNextPage;
      const next: Item[] = res.assets.map((a) => ({ id: a.id, uri: a.uri, name: a.filename, kind: a.mediaType === 'video' ? 'video' : 'photo', dur: a.mediaType === 'video' ? a.duration : 0 }));
      setItems((prev) => (reset ? next : [...prev, ...next]));
    } catch { more.current = false; }
    setLoading(false);
  }, [loading]);

  useEffect(() => {
    (async () => {
      if (MOCK) { setPerm('ok'); setItems(FAKE); return; }
      const p = await ML.requestPermissionsAsync(false, ['photo', 'video']);
      if (!p.granted) { setPerm('denied'); return; }
      setPerm('ok');
      load(true, 'all');
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeFilter = (f: Filter) => { setFilter(f); if (MOCK) return; setItems([]); load(true, f); };
  const shown = MOCK ? items.filter((i) => filter === 'all' || i.kind === filter) : items;
  const total = clips.reduce((a, c) => a + (c.kind === 'video' ? c.durationSec : 0), 0);

  const toggle = (it: Item) => {
    const k = clips.findIndex((c) => c.key === it.id);
    if (k > -1) { updateDraft((d) => ({ ...d, clips: d.clips.filter((c) => c.key !== it.id) })); return; }
    if (it.kind === 'video' && total + it.dur > LIMIT) { toast('10:00 max across all clips'); return; }
    updateDraft((d) => ({ ...d, clips: [...d.clips, { key: it.id, uri: it.uri || 'mock://' + it.name, name: it.name, kind: it.kind, durationSec: it.dur, thumb: it.uri || undefined }] }));
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: ins.top + 4 }}>
      <Nav left={<TextBtn label="Cancel" onPress={() => router.replace('/home')} />} center={<View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><T w="s" size={17}>Recent</T><Icon name="down" size={12} color={C.mute} /></View>} right={<Cap>Step 2 of 4</Cap>} />
      <View style={{ paddingHorizontal: 16 }}>
        <Seg value={filter} onChange={changeFilter} items={[{ k: 'all', label: 'All' }, { k: 'video', label: 'Videos' }, { k: 'photo', label: 'Photos' }]} />
      </View>
      {perm === 'denied' ? (
        <View style={{ padding: 24, gap: 14 }}>
          <T w="s" size={17}>ChainCut needs access to your videos</T>
          <Cap size={15}>Allow photo and video access so you can choose footage from your gallery.</Cap>
          <Btn full={false} label="Open settings" onPress={() => Linking.openSettings()} />
        </View>
      ) : (
        <FlatList
          data={shown} numColumns={4} keyExtractor={(i) => i.id} style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16, gap: 3 }} columnWrapperStyle={{ gap: 3 }}
          onEndReached={() => !MOCK && load(false, filter)} onEndReachedThreshold={0.6}
          ListFooterComponent={loading ? <ActivityIndicator style={{ margin: 16 }} color={C.ink} /> : undefined}
          ListEmptyComponent={perm === 'ok' && !loading ? <Cap style={{ padding: 20 }}>No {filter === 'all' ? 'media' : filter + 's'} found on this device.</Cap> : undefined}
          renderItem={({ item, index }) => {
            const k = clips.findIndex((c) => c.key === item.id);
            const on = k > -1;
            return (
              <Pressable onPress={() => toggle(item)} accessibilityLabel={`${item.name}, ${item.kind === 'video' ? 'video ' + fmt(item.dur) : 'photo'}`} accessibilityState={{ selected: on }}
                style={{ width: tile, height: tile, borderRadius: 8, overflow: 'hidden', backgroundColor: C.fill }}>
                {item.uri ? <Image source={{ uri: item.uri }} style={{ width: tile, height: tile }} /> : <Art seed={index + 3} photo={item.kind === 'photo'} />}
                {on ? <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.4)' }} /> : null}
                <View style={{ position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#fff', backgroundColor: on ? C.a1 : 'rgba(0,0,0,0.22)', alignItems: 'center', justifyContent: 'center' }}>
                  {on ? <T w="b" size={12} num>{k + 1}</T> : null}
                </View>
                {item.kind === 'video' ? <T w="s" size={11} color="#fff" num style={{ position: 'absolute', right: 6, bottom: 5, textShadowColor: 'rgba(0,0,0,.55)', textShadowRadius: 3 }}>{fmt(item.dur)}</T> : null}
              </Pressable>
            );
          }}
        />
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingTop: 12, paddingBottom: Math.max(ins.bottom, 14), backgroundColor: C.glass, borderTopWidth: 1, borderTopColor: C.line }}>
        <View style={{ flex: 1, gap: 6 }}>
          <T w="s" size={17} ls={-0.01}>{clips.length} selected</T>
          <Meter pct={(total / LIMIT) * 100} />
          <Cap num>{fmt(total)} of 10:00</Cap>
        </View>
        <Btn full={false} label={clips.length ? `Add (${clips.length})` : 'Add'} disabled={!clips.length} onPress={() => router.push('/list')} />
      </View>
    </View>
  );
}
