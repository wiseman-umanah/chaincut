import React, { forwardRef, useEffect, useImperativeHandle } from 'react';
import { View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { C } from './theme';
import { Art } from './kit';

export interface VideoBoxHandle { seek: (t: number) => void }

/**
 * 9:16 player with native controls; falls back to the placeholder art when there is no video yet.
 * Fills the available width by default (capped and centred on tablets); pass `width` for a compact player.
 */
export const VideoBox = forwardRef<VideoBoxHandle, { url: string | null; seed: number; width?: number; children?: React.ReactNode }>(function VideoBox({ url, seed, width, children }, ref) {
  const player = useVideoPlayer(url ? { uri: url } : null, (p) => { p.loop = false; });
  useImperativeHandle(ref, () => ({ seek: (t: number) => { try { player.currentTime = t; player.play(); } catch { /* not ready */ } } }), [player]);
  useEffect(() => () => { try { player.pause(); } catch { /* released */ } }, [player]);
  return (
    <View style={{ width: width ?? '100%', maxWidth: width ? '100%' : 520, alignSelf: 'center', aspectRatio: 9 / 16, borderRadius: 26, overflow: 'hidden', backgroundColor: C.fill }}>
      {url ? <VideoView player={player} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} nativeControls contentFit="cover" /> : <Art seed={seed} />}
      {children}
    </View>
  );
});
