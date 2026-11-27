import React, { useState } from 'react';
import { Pressable, Share, TextInput, View } from 'react-native';
import * as FS from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { C, F } from './theme';
import { Btn, Cap, Chip, Field, Linkbox, Pop, Seg, Sheet, T, TileIc, Title } from './kit';
import { Icon } from './Icon';
import { abs, api } from '../api/client';
import type { JobStatus, ProjectDetail, Share as ShareT } from '../api/types';
import { adoptJob, refreshProjects } from '../state/actions';
import { toast } from '../state/store';
import { copyText } from './page';
import { money } from '../lib/format';

function PriceInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <TextInput
      value={value} onChangeText={(t) => onChange(t.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" placeholder="0" placeholderTextColor={C.mute2}
      accessibilityLabel="Price in US dollars"
      style={{ flex: 1, padding: 0, fontFamily: F.b, fontSize: 44, letterSpacing: -0.05 * 44, color: C.ink }}
    />
  );
}

export function SendSheet({ visible, projectId, onClose, onSent }: { visible: boolean; projectId: string; onClose: () => void; onSent: (s: ShareT) => void }) {
  const [mode, setMode] = useState<'free' | 'price'>('free');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const p = parseFloat(price);
  const go = async () => {
    if (mode === 'price' && !(p > 0)) return;
    setBusy(true);
    try {
      const s = await api<ShareT>('POST', `/api/projects/${projectId}/share`, { priceUsd: mode === 'price' ? p : 0 });
      refreshProjects().catch(() => {});
      onSent(s);
    } catch (e) { toast((e as Error).message); }
    setBusy(false);
  };
  return (
    <Sheet visible={visible} title="Send to client" onClose={onClose}>
      <Seg style={{ marginTop: 6, marginBottom: 4 }} value={mode} onChange={setMode} items={[{ k: 'free', label: 'No cost' }, { k: 'price', label: 'Set a price' }]} />
      {mode === 'price' ? (
        <View>
          <T w="s" size={13} color={C.mute} style={{ marginTop: 18, marginBottom: 8 }}>Price in USD</T>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, paddingVertical: 12, paddingHorizontal: 18, borderRadius: 20, backgroundColor: C.fill }}>
            <T w="b" size={34} color={C.mute2} ls={-0.04}>$</T>
            <PriceInput value={price} onChange={setPrice} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>{['50', '100', '250', '500'].map((v) => <Chip key={v} label={`$${v}`} onPress={() => setPrice(v)} />)}</View>
          <T size={14} color={C.mute} style={{ marginTop: 12, lineHeight: 20 }}>Your client reviews a watermarked preview first. They pay in USDC, and nothing moves until they fund it.</T>
        </View>
      ) : (
        <T size={14} color={C.mute} style={{ marginTop: 12, lineHeight: 20 }}>Your client can review and download for free. You can still add a price later by sending again.</T>
      )}
      <Btn style={{ marginTop: 18 }} label="Send to client" busy={busy} disabled={mode === 'price' && !(p > 0)} onPress={go} />
    </Sheet>
  );
}

export function SentPop({ share, onClose, onBooth }: { share: ShareT | null; onClose: () => void; onBooth: () => void }) {
  return (
    <Pop visible={!!share} onClose={onClose}>
      <TileIc icon="check" tint={C.a2} size={56} round />
      <Title text={'Sent to *Booth*'} size={38} accent={C.a2} />
      {share ? (
        <>
          <Cap size={15}>{share.priceUsd > 0 ? `Your client reviews a preview first, then pays $${money(share.priceUsd, 0)} in USDC.` : 'Your client can review and download at no cost.'} Share this link:</Cap>
          <Linkbox tint={C.fill} text={share.url} onCopy={() => copyText(share.url, 'Link copied')} />
          <Btn label="View in Booth" onPress={onBooth} />
          <Pressable onPress={() => Share.share({ message: share.url })} style={{ alignItems: 'center', minHeight: 44, justifyContent: 'center' }}><T w="m" size={17}>Share link</T></Pressable>
          <Pressable onPress={onClose} style={{ alignItems: 'center', minHeight: 44, justifyContent: 'center' }}><T w="m" size={17} color={C.mute}>Done</T></Pressable>
        </>
      ) : null}
    </Pop>
  );
}

export function DownloadSheet({ visible, onClose, detail }: { visible: boolean; onClose: () => void; detail: ProjectDetail | null }) {
  const [busy, setBusy] = useState(false);
  const v = detail?.versions.length ? detail.versions[detail.versions.length - 1] : null;
  const go = async () => {
    if (!v || !detail) return;
    setBusy(true);
    try {
      const name = detail.project.name.replace(/[^a-z0-9]+/gi, '_') + `_v${v.n}.mp4`;
      const url = abs(v.videoUrl)!;
      const res = await FS.downloadAsync(url, (FS.cacheDirectory ?? '') + name);
      if (res.status >= 400) throw new Error('Download failed');
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(res.uri, { mimeType: 'video/mp4', dialogTitle: 'Save or share your video' });
      else toast('Saved to ' + res.uri);
    } catch (e) { toast((e as Error).message || 'Download failed'); }
    setBusy(false);
  };
  return (
    <Sheet visible={visible} title="Download" onClose={onClose}>
      <Pressable onPress={go} disabled={busy || !v} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingVertical: 8 }}>
        <TileIc icon="film" tint={C.a1} />
        <View style={{ flex: 1 }}><T w="s" size={17} ls={-0.01}>MP4</T><T size={14} color={C.mute} style={{ marginTop: 2 }}>{busy ? 'Downloading…' : '1080 × 1920 · full quality'}</T></View>
        <Icon name="dl" size={18} />
      </Pressable>
      <T size={14} color={C.mute} style={{ marginTop: 12, lineHeight: 20 }}>Your file is full quality with no watermark. Clients only ever see the preview.</T>
    </Sheet>
  );
}

export function ReviseSheet({ visible, onClose, projectId, projectName, onQueued }: { visible: boolean; onClose: () => void; projectId: string; projectName: string; onQueued?: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!text.trim()) { toast('Tell ChainCut what to change'); return; }
    setBusy(true);
    try {
      const r = await api<{ job: JobStatus }>('POST', `/api/projects/${projectId}/revise`, { instructions: text.trim() });
      adoptJob(r.job, projectId, projectName, 'revise');
      setText(''); onClose(); onQueued?.();
    } catch (e) { toast((e as Error).message); }
    setBusy(false);
  };
  return (
    <Sheet visible={visible} title="Edit" onClose={onClose}>
      <T size={14} color={C.mute} style={{ lineHeight: 20 }}>Tell ChainCut what to change. It re-edits from your original footage and keeps this version.</T>
      <Field multiline style={{ marginTop: 12 }} value={text} onChangeText={setText} placeholder="Make the intro shorter and the captions bigger." />
      <T w="s" size={13} color={C.mute} style={{ marginTop: 18, marginBottom: 8 }}>Quick adds</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{['Tighten the pacing', 'Bigger captions', 'Different music', 'Fewer zooms'].map((s) => <Chip key={s} label={s} onPress={() => setText((t) => (t ? t + '\n' : '') + s)} />)}</View>
      <Btn style={{ marginTop: 18 }} label="Re-edit with ChainCut" busy={busy} onPress={go} />
    </Sheet>
  );
}
