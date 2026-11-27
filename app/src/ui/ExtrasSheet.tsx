import React, { useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { C } from './theme';
import { Btn, Cap, Chip, Field, Seg, Sheet, Switch, T, TileIc } from './kit';
import { Icon, IconName } from './Icon';
import { Slider } from './Slider';
import { LocalExtras } from '../lib/db';
import { pickFiles } from '../lib/pickers';
import { toast } from '../state/store';

export type ExtraKey = 'audio' | 'look' | 'effects' | 'stickers' | 'note';
export const ORDER: ExtraKey[] = ['audio', 'look', 'effects', 'stickers', 'note'];
export const EXTRAS: Record<ExtraKey, { title: string; desc: string; tint: string }> = {
  audio: { title: 'Audio', desc: 'Your own tracks, or let ChainCut score it', tint: C.a1 },
  look: { title: 'Look', desc: 'Upload a LUT or a screenshot of the look', tint: C.a2 },
  effects: { title: 'Effects', desc: 'Zooms, shakes, dissolves, grain', tint: C.fill2 },
  stickers: { title: 'Stickers and icons', desc: 'Logos, icons, GIFs and short clips', tint: C.a1 },
  note: { title: 'Note for ChainCut', desc: 'Anything you want it to know', tint: C.a2 },
};
const MOODS = ['Uplifting', 'Calm', 'Cinematic', 'Punchy', 'None'] as const;
const FX: [keyof NonNullable<LocalExtras['effects']>['on'], string][] = [['zoom', 'Zoom on key lines'], ['push', 'Slow push-ins'], ['shake', 'Micro shake on emphasis'], ['dissolve', 'Dissolve between topics'], ['grain', 'Film grain and vignette']];
const SUGG = ['Keep the intro tight', 'Show the map when I say Nigeria', 'No music in the first 5 seconds', 'Highlight numbers in the captions'];

export function defaults(t: ExtraKey): NonNullable<LocalExtras[ExtraKey]> {
  if (t === 'audio') return { files: [], mood: 'Uplifting', sfx: true };
  if (t === 'look') return { lut: null, shot: null, strength: 70 };
  if (t === 'effects') return { on: { zoom: true, push: true, shake: false, dissolve: true, grain: true }, density: 'Low' };
  if (t === 'stickers') return { auto: true, tags: [], uploads: [] };
  return { text: '' };
}

export function summary(t: ExtraKey, x: LocalExtras): string {
  const p: string[] = [];
  if (t === 'audio' && x.audio) {
    const d = x.audio;
    if (d.files.length) p.push(d.files.length + (d.files.length === 1 ? ' file' : ' files'));
    if (d.mood !== 'None') p.push(d.mood + ' music');
    if (d.sfx) p.push('SFX');
    return p.join(' · ') || 'Nothing yet';
  }
  if (t === 'look' && x.look) {
    const d = x.look;
    if (d.lut) p.push('LUT'); if (d.shot) p.push('Reference');
    return p.length ? p.join(' + ') + ' · ' + d.strength + '%' : 'ChainCut picks a look';
  }
  if (t === 'effects' && x.effects) { const n = FX.filter((f) => x.effects!.on[f[0]]).length; return n + ' on · ' + x.effects.density + ' density'; }
  if (t === 'stickers' && x.stickers) {
    const d = x.stickers;
    if (d.auto) p.push('ChainCut decides');
    if (d.tags.length) p.push(d.tags.join(', '));
    if (d.uploads.length) p.push(d.uploads.length + (d.uploads.length === 1 ? ' upload' : ' uploads'));
    return p.join(' · ') || 'None';
  }
  if (t === 'note' && x.note) return x.note.text.trim() ? x.note.text.trim().split('\n')[0] : 'Empty';
  return '';
}

const Line = ({ label, right, first }: { label: string; right: React.ReactNode; first?: boolean }) => (
  <View style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, borderTopWidth: first ? 0 : 1, borderTopColor: C.line }}><T w="m" size={17} style={{ flex: 1 }}>{label}</T>{right}</View>
);
const Sec = ({ children }: { children: string }) => <T w="s" size={13} color={C.mute} style={{ marginTop: 18, marginBottom: 8 }}>{children}</T>;
const Note = ({ children }: { children: string }) => <T size={14} color={C.mute} style={{ marginTop: 12, lineHeight: 20 }}>{children}</T>;

function Drop({ icon, title, hint, file, onPress, wide }: { icon: IconName; title: string; hint: string; file?: { name: string; uri?: string } | null; onPress: () => void; wide?: boolean }) {
  return (
    <Pressable onPress={onPress} style={{ flex: wide ? undefined : 1, minHeight: wide ? 104 : 132, borderRadius: 20, backgroundColor: file ? C.a1 : C.fill, padding: 16, justifyContent: 'space-between', gap: 10, overflow: 'hidden', flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'center' : 'flex-start' }}>
      {file?.uri && /\.(png|jpe?g|webp|gif)$/i.test(file.name) ? <Image source={{ uri: file.uri }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.35 }} /> : null}
      <TileIc icon={icon} tint="#fff" size={44} />
      <View style={{ flexShrink: 1 }}><T w="s" size={16} ls={-0.01}>{title}</T><T size={13} color={C.mute} style={{ marginTop: 2 }} lines={2}>{file ? file.name : hint}</T></View>
    </Pressable>
  );
}

export function ExtrasSheet({ type, extras, onChange, onClose, onOpen }: {
  type: 'add' | ExtraKey | null; extras: LocalExtras; onChange: (fn: (x: LocalExtras) => LocalExtras) => void; onClose: () => void; onOpen: (t: ExtraKey) => void;
}) {
  const [tag, setTag] = useState('');
  if (!type) return <Sheet visible={false} title="" onClose={onClose} />;
  const title = type === 'add' ? 'Add to this edit' : EXTRAS[type].title;
  const set = <K extends ExtraKey>(k: K, fn: (d: NonNullable<LocalExtras[K]>) => NonNullable<LocalExtras[K]>) =>
    onChange((x) => ({ ...x, [k]: fn((x[k] ?? defaults(k)) as NonNullable<LocalExtras[K]>) }));
  const up = async (kind: 'audio' | 'lut' | 'shot' | 'stk') => {
    try {
      const files = await pickFiles(kind);
      if (!files.length) return;
      if (kind === 'audio') set('audio', (d) => ({ ...d, files: [...d.files, ...files.map(({ name, uri, mime }) => ({ name, uri, mime }))] }));
      if (kind === 'lut') set('look', (d) => ({ ...d, lut: { name: files[0].name, uri: files[0].uri, mime: files[0].mime } }));
      if (kind === 'shot') set('look', (d) => ({ ...d, shot: { name: files[0].name, uri: files[0].uri, mime: files[0].mime } }));
      if (kind === 'stk') set('stickers', (d) => ({ ...d, uploads: [...d.uploads, ...files] }));
    } catch (e) { toast((e as Error).message); }
  };

  let body: React.ReactNode = null;
  if (type === 'add') {
    body = ORDER.map((t, i) => (
      <Pressable key={t} onPress={() => onOpen(t)} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
        <TileIc icon={t} tint={EXTRAS[t].tint} />
        <View style={{ flex: 1 }}><T w="s" size={17} ls={-0.01}>{EXTRAS[t].title}</T><T size={14} color={C.mute} style={{ marginTop: 2 }}>{EXTRAS[t].desc}</T></View>
        <Cap>{extras[t] ? 'Added' : ''}</Cap>
      </Pressable>
    ));
  } else if (type === 'audio') {
    const d = (extras.audio ?? defaults('audio')) as NonNullable<LocalExtras['audio']>;
    body = (<View>
      <Sec>Let ChainCut score it</Sec>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{MOODS.map((m) => <Chip key={m} label={m} on={d.mood === m} onPress={() => set('audio', (x) => ({ ...x, mood: m }))} />)}</View>
      <View style={{ marginTop: 12 }}><Line first label="Sound effects" right={<Switch on={d.sfx} onChange={(v) => set('audio', (x) => ({ ...x, sfx: v }))} label="Sound effects" />} /></View>
      <Sec>Your own audio</Sec>
      {d.files.map((f, i) => (
        <View key={f.uri + i} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
          <T mono size={14} lines={1} style={{ flex: 1 }}>{f.name}</T>
          <Pressable onPress={() => set('audio', (x) => ({ ...x, files: x.files.filter((_, j) => j !== i) }))} accessibilityLabel={`Remove ${f.name}`} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: C.fill2, alignItems: 'center', justifyContent: 'center' }}><Icon name="minus" size={12} /></View></Pressable>
        </View>
      ))}
      <Chip icon="plus" label="Upload audio" onPress={() => up('audio')} style={{ marginTop: 6, alignSelf: 'flex-start' }} />
    </View>);
  } else if (type === 'look') {
    const d = (extras.look ?? defaults('look')) as NonNullable<LocalExtras['look']>;
    body = (<View>
      <Sec>Upload the look you want</Sec>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Drop icon="file" title="LUT file" hint=".cube or .3dl" file={d.lut} onPress={() => up('lut')} />
        <Drop icon="img" title="Screenshot" hint="A frame with the grade you like" file={d.shot} onPress={() => up('shot')} />
      </View>
      {d.lut || d.shot ? <Chip icon="x" label="Clear uploads" onPress={() => set('look', (x) => ({ ...x, lut: null, shot: null }))} style={{ marginTop: 10, alignSelf: 'flex-start' }} /> : null}
      <Note>No upload? ChainCut picks a grade that fits the footage. With a screenshot, it matches that look.</Note>
      <Sec>Strength</Sec>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 48 }}><Slider value={d.strength} onChange={(v) => set('look', (x) => ({ ...x, strength: v }))} /><T w="s" size={16} num style={{ minWidth: 44, textAlign: 'right' }}>{d.strength}%</T></View>
    </View>);
  } else if (type === 'effects') {
    const d = (extras.effects ?? defaults('effects')) as NonNullable<LocalExtras['effects']>;
    body = (<View>
      {FX.map((f, i) => <Line key={f[0]} first={!i} label={f[1]} right={<Switch on={d.on[f[0]]} onChange={(v) => set('effects', (x) => ({ ...x, on: { ...x.on, [f[0]]: v } }))} label={f[1]} />} />)}
      <Sec>How often</Sec>
      <Seg style={{ marginTop: 0 }} value={d.density} onChange={(k) => set('effects', (x) => ({ ...x, density: k }))} items={(['Low', 'Medium', 'High'] as const).map((k) => ({ k, label: k }))} />
    </View>);
  } else if (type === 'stickers') {
    const d = (extras.stickers ?? defaults('stickers')) as NonNullable<LocalExtras['stickers']>;
    const add = () => { const t = tag.trim(); if (!t) return; set('stickers', (x) => ({ ...x, tags: [...x.tags, t] })); setTag(''); };
    body = (<View>
      <Line first label="Let ChainCut decide" right={<Switch on={d.auto} onChange={(v) => set('stickers', (x) => ({ ...x, auto: v }))} label="Let ChainCut decide" />} />
      <Sec>Add your own</Sec>
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
        <Field style={{ flex: 1 }} value={tag} onChangeText={setTag} placeholder="Nigeria, Solana, a logo name" onSubmitEditing={add} />
        <Btn full={false} label="Add" onPress={add} style={{ minHeight: 50, paddingHorizontal: 20 }} />
      </View>
      {d.tags.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>{d.tags.map((t, i) => <Chip key={t + i} label={t} icon="x" onPress={() => set('stickers', (x) => ({ ...x, tags: x.tags.filter((_, j) => j !== i) }))} />)}</View> : null}
      <Sec>Upload</Sec>
      <Drop wide icon="plus" title="GIFs, images, short clips" hint="A funny reaction, a logo, a 3 second video" onPress={() => up('stk')} />
      {d.uploads.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          {d.uploads.map((u, i) => (
            <View key={u.uri + i} style={{ width: '31.5%', aspectRatio: 1, borderRadius: 14, backgroundColor: C.fill, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
              {u.kind === 'image' ? <Image source={{ uri: u.uri }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} /> : <Icon name="film" size={24} color={C.mute} />}
              <T size={10} w="s" color="#fff" lines={1} style={{ position: 'absolute', left: 6, right: 30, bottom: 5, textShadowColor: 'rgba(0,0,0,.7)', textShadowRadius: 3 }}>{u.name}</T>
              <Pressable onPress={() => set('stickers', (x) => ({ ...x, uploads: x.uploads.filter((_, j) => j !== i) }))} accessibilityLabel={`Remove ${u.name}`} style={{ position: 'absolute', top: 5, right: 5, width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(0,0,0,.6)', alignItems: 'center', justifyContent: 'center' }}><Icon name="x" size={10} color="#fff" /></Pressable>
            </View>
          ))}
        </View>
      ) : null}
    </View>);
  } else if (type === 'note') {
    const d = (extras.note ?? defaults('note')) as NonNullable<LocalExtras['note']>;
    body = (<View>
      <Field multiline value={d.text} onChangeText={(t) => set('note', () => ({ text: t }))} placeholder="Tell ChainCut what you want. For example: keep the intro tight and show the map when I say Lagos." />
      <Sec>Quick adds</Sec>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{SUGG.map((s) => <Chip key={s} label={s} onPress={() => set('note', (x) => ({ text: x.text ? x.text.replace(/\s+$/, '') + '\n' + s : s }))} />)}</View>
    </View>);
  }
  return <Sheet visible title={title} onClose={onClose}>{body}</Sheet>;
}
