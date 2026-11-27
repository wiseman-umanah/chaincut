import * as DocumentPicker from 'expo-document-picker';
import type { LocalFile } from './db';

export type PickKind = 'audio' | 'lut' | 'shot' | 'stk';
const TYPES: Record<PickKind, string[] | string> = { audio: ['audio/*'], lut: '*/*', shot: ['image/*'], stk: ['image/*', 'video/*'] };

export async function pickFiles(kind: PickKind): Promise<(LocalFile & { kind: 'image' | 'video' })[]> {
  const res = await DocumentPicker.getDocumentAsync({ type: TYPES[kind], multiple: kind === 'audio' || kind === 'stk', copyToCacheDirectory: true });
  if (res.canceled) return [];
  return res.assets.map((a) => ({ name: a.name, uri: a.uri, mime: a.mimeType ?? undefined, kind: (a.mimeType ?? '').startsWith('image/') ? 'image' : 'video' }));
}
