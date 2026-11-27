import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { C } from './theme';
import { Cap, ChainLoader, Dots, FaceCircle, Group, Pad, Sheet, T, TextBtn } from './kit';
import { Icon } from './Icon';
import { useApp } from '../state/store';
import { biometricsAvailable } from '../wallet/keystore';
import { unlockWithBiometrics, unlockWithPin } from '../state/actions';

export function ToastHost() {
  const t = useApp((s) => s.toast);
  const ins = useSafeAreaInsets();
  if (!t) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 16, right: 16, bottom: 24 + ins.bottom, alignItems: 'center', zIndex: 100 }}>
      <View style={{ backgroundColor: C.ink, paddingVertical: 12, paddingHorizontal: 18, borderRadius: 999, maxWidth: '100%' }}>
        <T w="m" size={14} color="#fff" align="center">{t}</T>
      </View>
    </View>
  );
}

export const STAGE_LABELS = ['Listening to your footage', 'Deciding what stays', 'Cutting and grading'];
export function jobLabel(j: NonNullable<ReturnType<typeof useJobSel>>): { text: string; pct: number } {
  if (j.phase === 'uploading') return { text: j.uploadLabel || 'Uploading your footage', pct: j.uploadPct };
  if (j.phase === 'paying') return { text: 'Paying from your wallet', pct: 100 };
  if (j.phase === 'error') return { text: 'Something went wrong', pct: j.status?.progress ?? 0 };
  const st = j.status;
  if (j.phase === 'done' || st?.stage === 'done') return { text: 'Ready to review', pct: 100 };
  const sp = st?.stageProgress ?? [0, 0, 0];
  const idx = sp[0] < 100 ? 0 : sp[1] < 100 ? 1 : 2;
  return { text: st?.stage === 'queued' || !st ? 'Starting' : STAGE_LABELS[idx], pct: Math.round(st?.progress ?? 0) };
}
const useJobSel = () => useApp((s) => s.job);

export function MiniPill() {
  const job = useJobSel();
  const path = usePathname();
  const router = useRouter();
  const ins = useSafeAreaInsets();
  if (!job || path === '/working') return null;
  const { text, pct } = jobLabel(job);
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: ins.top + 6, left: 16, right: 16, zIndex: 50 }}>
      <Pressable onPress={() => router.push('/working')} accessibilityLabel="Open the running edit"
        style={{ minHeight: 52, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 18, backgroundColor: C.glass, borderWidth: 1, borderColor: C.line, flexDirection: 'row', alignItems: 'center', gap: 12, elevation: 6, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 22, shadowOffset: { width: 0, height: 6 } }}>
        <View style={{ width: 64 }}><ChainLoader h={16} accent={C.a1} color="#c4c4c4" dur={1.8} boxWidth={64} /></View>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <T w="s" size={15} ls={-0.01} lines={1} style={{ flexShrink: 1 }}>{text}</T>
          <T w="m" size={15} color={C.mute} num>{pct}%</T>
        </View>
        <Icon name="up" size={18} color={C.mute} />
      </Pressable>
    </View>
  );
}

/** Global passcode / biometric confirmation sheet driven by confirmAction(). */
export function ConfirmHost() {
  const gate = useApp((s) => s.gate);
  const faceOn = useApp((s) => s.faceOn);
  const [pin, setPin] = useState('');
  const [mode, setMode] = useState<'face' | 'pin'>('pin');
  const [msg, setMsg] = useState('');
  const [scan, setScan] = useState(false);
  const busy = useRef(false);

  const tryFace = useCallback(async () => {
    if (busy.current) return;
    busy.current = true; setScan(true);
    const ok = await unlockWithBiometrics('Confirm with your fingerprint or face');
    setScan(false); busy.current = false;
    if (ok) { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); gate?.resolve(true); }
    else setMode('pin');
  }, [gate]);

  useEffect(() => {
    if (!gate) return;
    setPin(''); setMsg('');
    (async () => {
      if (faceOn && (await biometricsAvailable())) { setMode('face'); tryFace(); } else setMode('pin');
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gate]);

  const key = async (k: string) => {
    if (k === 'del') { setPin((p) => p.slice(0, -1)); return; }
    const next = (pin + k).slice(0, 6);
    setPin(next);
    if (next.length === 6) {
      const r = await unlockWithPin(next);
      if (r.ok) { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); gate?.resolve(true); }
      else { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}); setPin(''); setMsg(r.fails >= 5 ? 'Too many wrong tries. Take a moment, then try again.' : 'Wrong passcode. Try again.'); }
    }
  };

  return (
    <Sheet visible={!!gate} title={gate?.title ?? 'Confirm'} closeLabel="Cancel" onClose={() => gate?.resolve(false)}>
      {gate ? (
        <View>
          <Group style={{ marginTop: 0 }}>
            {gate.rows.map(([k, v], i) => (
              <View key={k} style={{ minHeight: 50, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
                <T w="m" size={16} color={C.mute}>{k}</T>
                <T w="s" size={16} style={{ flexShrink: 1, textAlign: 'right' }} lines={1}>{v}</T>
              </View>
            ))}
          </Group>
          {mode === 'face' ? (
            <View>
              <FaceCircle onPress={tryFace} scanning={scan} />
              <Cap size={15} align="center" style={{ marginTop: 14 }}>{scan ? 'Checking…' : 'Confirm with biometrics'}</Cap>
              <View style={{ alignItems: 'center', marginTop: 4 }}><TextBtn label="Use passcode instead" onPress={() => setMode('pin')} /></View>
            </View>
          ) : (
            <View>
              <Cap size={15} align="center" style={{ marginTop: 18 }}>{gate.cta ?? 'Enter your 6 digit passcode'}</Cap>
              <Dots n={pin.length} />
              <View style={{ minHeight: 20 }}><T w="m" size={13} color={C.err} align="center">{msg}</T></View>
              <Pad onKey={key} onFace={faceOn ? () => { setMode('face'); tryFace(); } : undefined} />
            </View>
          )}
        </View>
      ) : null}
    </Sheet>
  );
}
