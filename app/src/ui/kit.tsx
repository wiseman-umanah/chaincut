import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Image, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleProp, Text, TextInput,
  TextInputProps, TextStyle, View, ViewStyle, useWindowDimensions,
} from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, Ellipse, LinearGradient as SvgGrad, Rect, Stop, Path, SvgXml } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { C, F, Weight } from './theme';
import { Icon, IconName } from './Icon';

// ---------- text ----------
interface TProps {
  children?: React.ReactNode; size?: number; w?: Weight; color?: string; ls?: number; lh?: number;
  style?: StyleProp<TextStyle>; num?: boolean; align?: 'left' | 'center' | 'right'; lines?: number; serif?: boolean; mono?: boolean;
}
export function T({ children, size = 17, w = 'r', color = C.ink, ls, lh, style, num, align, lines, serif, mono }: TProps) {
  return (
    <Text
      numberOfLines={lines}
      style={[
        { fontFamily: serif ? F.serif : mono ? F.mono : F[w], fontSize: size, color, letterSpacing: ls != null ? ls * size : undefined, lineHeight: lh ? lh * size : undefined, textAlign: align },
        num && { fontVariant: ['tabular-nums'] },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
export const Cap = ({ children, style, size = 13, color = C.mute, num, align }: { children?: React.ReactNode; style?: StyleProp<TextStyle>; size?: number; color?: string; num?: boolean; align?: 'left' | 'center' | 'right' }) => (
  <T size={size} w="m" color={color} style={style} num={num} align={align}>{children}</T>
);

/** Big title. Use "\n" for line breaks and *word* for the serif highlighted word. */
export function Title({ text, size = 52, accent = C.a1, style }: { text: string; size?: number; accent?: string; style?: StyleProp<ViewStyle> }) {
  const lines = text.split('\n');
  return (
    <View style={style}>
      {lines.map((line, li) => {
        const parts = line.split(/(\*[^*]+\*)/).filter(Boolean);
        return (
          <View key={li} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end' }}>
            {parts.map((p, pi) => {
              if (p.startsWith('*')) {
                const word = p.slice(1, -1);
                const s = size * 1.08;
                return (
                  <View key={pi} style={{ height: s, justifyContent: 'center', paddingHorizontal: 0.0 * size, marginRight: size * 0.02 }}>
                    <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: s * 0.4, backgroundColor: accent }} />
                    <T serif size={s} ls={-0.02} style={{ lineHeight: s }}>{word}</T>
                  </View>
                );
              }
              return p.split(/(\s+)/).filter((x) => x !== '').map((wd, wi) =>
                /^\s+$/.test(wd) ? <View key={pi + '-' + wi} style={{ width: size * 0.22 }} /> : (
                  <T key={pi + '-' + wi} w="b" size={size} ls={-0.045} style={{ lineHeight: size * 1.08 }}>{wd}</T>
                ),
              );
            })}
          </View>
        );
      })}
    </View>
  );
}

/** Inline brand wordmark. */
// branding/logo/chaincut-logo-mark.svg (the interlocking chain mark on the black rounded square).
const MARK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200" role="img" aria-label="ChainCut logo mark"><g transform="translate(0 0) scale(1)"><rect width="200" height="200" rx="46" fill="#0b0b0b"/><g transform="translate(100 100) scale(1.22) translate(-97 -100)"><rect x="34" y="70" width="84" height="60" rx="30" fill="none" stroke="#cfd8ff" stroke-width="14"/><path d="M160 114A30 30 0 0 1 136 130H112A30 30 0 0 1 112 70H136A30 30 0 0 1 160 86" fill="none" stroke="#e1f2ae" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/><clipPath id="lo"><rect x="78" y="101" width="50" height="40"/></clipPath><rect x="34" y="70" width="84" height="60" rx="30" fill="none" stroke="#cfd8ff" stroke-width="14" clip-path="url(#lo)"/></g></g></svg>';
export function Brand({ size = 22, mark = true }: { size?: number; mark?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: Math.round(size * 0.36) }}>
      {mark ? <SvgXml xml={MARK_SVG} width={Math.round(size * 1.3)} height={Math.round(size * 1.3)} accessibilityLabel="ChainCut" /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
        <T w="b" size={size} ls={-0.04}>chain</T>
        <T serif size={size * 1.1} ls={-0.01}>cut</T>
      </View>
    </View>
  );
}

// ---------- layout ----------
export function Screen({ children, dock, scroll = true, header, padBottom = 24, onRefresh, refreshing, bg = C.bg, contentStyle }: {
  children?: React.ReactNode; dock?: React.ReactNode; scroll?: boolean; header?: React.ReactNode; padBottom?: number;
  onRefresh?: () => void; refreshing?: boolean; bg?: string; contentStyle?: StyleProp<ViewStyle>;
}) {
  const ins = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: bg }} behavior="padding">
      <View style={{ flex: 1, paddingTop: ins.top + 4, backgroundColor: bg }}>
        {header}
        {scroll ? (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={[{ paddingHorizontal: 16, paddingBottom: padBottom, flexGrow: 1 }, contentStyle]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[{ flex: 1, paddingHorizontal: 16 }, contentStyle]}>{children}</View>
        )}
        {dock ? (
          <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: Math.max(ins.bottom, 14), backgroundColor: bg }}>{dock}</View>
        ) : (
          <View style={{ height: ins.bottom }} />
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

export function Nav({ left, center, right }: { left?: React.ReactNode; center?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 16 }}>
      <View style={{ flex: 1, alignItems: 'flex-start' }}>{left}</View>
      <View style={{ alignItems: 'center' }}>{center}</View>
      <View style={{ flex: 1, alignItems: 'flex-end' }}>{right}</View>
    </View>
  );
}

export function BackBtn({ label = 'Back', onPress }: { label?: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, marginLeft: -6 }} accessibilityRole="button">
      <Icon name="back" size={22} />
      <T w="m" size={17}>{label}</T>
    </Pressable>
  );
}
export function TextBtn({ label, onPress, color = C.ink, style }: { label: string; onPress: () => void; color?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={[{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 }, style]} accessibilityRole="button">
      <T w="m" size={17} color={color}>{label}</T>
    </Pressable>
  );
}

export function Btn({ label, onPress, soft, disabled, icon, style, busy, full = true, tone }: {
  label: string; onPress?: () => void; soft?: boolean; disabled?: boolean; icon?: IconName; style?: StyleProp<ViewStyle>; busy?: boolean; full?: boolean; tone?: 'a2';
}) {
  const bg = tone === 'a2' ? C.a2 : soft ? C.fill : C.ink;
  const fg = soft || tone ? C.ink : '#fff';
  return (
    <Pressable
      disabled={disabled || busy}
      onPress={() => { Haptics.selectionAsync().catch(() => {}); onPress?.(); }}
      accessibilityRole="button"
      style={({ pressed }) => [
        { minHeight: 52, paddingHorizontal: 24, borderRadius: 999, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10, opacity: disabled ? 0.25 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
        full && { alignSelf: 'stretch' },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={fg} /> : (
        <>
          {icon ? <Icon name={icon} size={18} color={fg} /> : null}
          <T w="s" size={17} ls={-0.01} color={fg}>{label}</T>
        </>
      )}
    </Pressable>
  );
}

export function Pill({ label, onPress, bg = C.fill }: { label: string; onPress?: () => void; bg?: string }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ minHeight: 32, paddingHorizontal: 14, borderRadius: 999, backgroundColor: bg, justifyContent: 'center', transform: [{ scale: pressed ? 0.95 : 1 }] })}>
      <T w="s" size={14}>{label}</T>
    </Pressable>
  );
}

export function Tag({ label, tint = C.fill2 }: { label: string; tint?: string }) {
  return (
    <View style={{ alignSelf: 'flex-start', minHeight: 26, paddingHorizontal: 10, borderRadius: 999, backgroundColor: tint, justifyContent: 'center' }}>
      <T w="s" size={13} color={tint === C.ink ? '#fff' : C.ink}>{label}</T>
    </View>
  );
}

export function Meter({ pct, style }: { pct: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ height: 4, borderRadius: 2, backgroundColor: C.fill2, overflow: 'hidden' }, style]}>
      <View style={{ height: 4, width: `${Math.max(0, Math.min(100, pct))}%`, backgroundColor: C.ink, borderRadius: 2 }} />
    </View>
  );
}

export function Seg<K extends string>({ items, value, onChange, style }: { items: { k: K; label: string }[]; value: K; onChange: (k: K) => void; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: 'row', backgroundColor: C.fill, borderRadius: 12, padding: 3, marginTop: 4, marginBottom: 14 }, style]}>
      {items.map((it) => {
        const on = it.k === value;
        return (
          <Pressable key={it.k} onPress={() => onChange(it.k)} style={[{ flex: 1, minHeight: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }, on && { backgroundColor: '#fff', elevation: 2, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } }]}>
            <T w="s" size={14} color={on ? C.ink : C.mute} lines={1}>{it.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chip({ label, on, onPress, icon, style }: { label: string; on?: boolean; onPress?: () => void; icon?: IconName; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable onPress={onPress} style={[{ minHeight: 40, paddingHorizontal: 15, borderRadius: 999, backgroundColor: on ? C.a1 : C.fill, flexDirection: 'row', alignItems: 'center', gap: 8 }, style]}>
      {icon ? <Icon name={icon} size={icon === 'x' ? 11 : 14} /> : null}
      <T w="s" size={15}>{label}</T>
    </Pressable>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  const x = useSharedValue(on ? 20 : 0);
  useEffect(() => { x.value = withTiming(on ? 20 : 0, { duration: 180 }); }, [on, x]);
  const st = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: on }} onPress={() => onChange(!on)}
      style={{ width: 52, height: 32, borderRadius: 16, backgroundColor: on ? C.ink : C.fill2, justifyContent: 'center' }}>
      <Animated.View style={[{ position: 'absolute', top: 2, left: 2, width: 28, height: 28, borderRadius: 14, backgroundColor: '#fff', elevation: 2 }, st]} />
    </Pressable>
  );
}

export function Group({ children, style, tint = C.fill }: { children?: React.ReactNode; style?: StyleProp<ViewStyle>; tint?: string }) {
  return <View style={[{ marginTop: 18, backgroundColor: tint, borderRadius: 24, overflow: 'hidden' }, style]}>{children}</View>;
}
export const Divider = () => <View style={{ height: 1, backgroundColor: C.line }} />;

export function Field({ style, big, ...rest }: TextInputProps & { big?: boolean }) {
  const [focus, setFocus] = useState(false);
  return (
    <TextInput
      placeholderTextColor={big ? C.mute2 : C.mute}
      {...rest}
      onFocus={(e) => { setFocus(true); rest.onFocus?.(e); }}
      onBlur={(e) => { setFocus(false); rest.onBlur?.(e); }}
      style={[
        big
          ? { borderRadius: 20, backgroundColor: C.fill, paddingHorizontal: 20, paddingVertical: 20, fontFamily: F.b, fontSize: 28, letterSpacing: -0.035 * 28, color: C.ink }
          : { borderRadius: 16, backgroundColor: focus ? '#fff' : C.fill, paddingHorizontal: 16, paddingVertical: 14, fontFamily: F.r, fontSize: 17, color: C.ink, borderWidth: 2, borderColor: focus ? C.ink : 'transparent' },
        rest.multiline && { minHeight: 132, textAlignVertical: 'top' },
        style,
      ]}
    />
  );
}

export function Notice({ title, sub, onPress }: { title: string; sub: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ marginTop: 16, padding: 16, paddingHorizontal: 18, borderRadius: 22, backgroundColor: C.a2, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1 }}>
        <T w="s" size={16} ls={-0.01}>{title}</T>
        <T size={14} style={{ opacity: 0.6, marginTop: 2 }}>{sub}</T>
      </View>
      <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' }}><Icon name="chev" size={12} color="#fff" /></View>
    </Pressable>
  );
}

export function Banner({ kind, children }: { kind?: 'free' | 'paid' | 'fix' | 'a1'; children?: React.ReactNode }) {
  const bg = kind === 'free' ? C.fill2 : kind === 'paid' ? C.a2 : kind === 'fix' ? C.ink : C.a1;
  return <View style={{ borderRadius: 22, paddingVertical: 16, paddingHorizontal: 18, backgroundColor: bg, gap: 12 }}>{children}</View>;
}

export function Linkbox({ text, onCopy, onDark, tint = 'rgba(255,255,255,0.7)' }: { text: string; onCopy: () => void; onDark?: boolean; tint?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingLeft: 14, paddingRight: 6, borderRadius: 14, backgroundColor: tint }}>
      <T mono size={13} lines={1} style={{ flex: 1 }}>{text}</T>
      <Pressable onPress={onCopy} style={{ minHeight: 36, paddingHorizontal: 14, borderRadius: 10, backgroundColor: C.ink, justifyContent: 'center' }}>
        <T w="s" size={14} color="#fff">Copy</T>
      </Pressable>
    </View>
  );
}

export function Stars({ n, size = 15 }: { n: number; size?: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: 2 }} accessibilityLabel={`${n} out of 5`}>
      {[0, 1, 2, 3, 4].map((i) => <Icon key={i} name="star" size={size} opacity={i < Math.round(n) ? 1 : 0.18} />)}
    </View>
  );
}

export function TileIc({ icon, tint = C.fill2, size = 52, round, text }: { icon?: IconName; tint?: string; size?: number; round?: boolean; text?: string }) {
  return (
    <View style={{ width: size, height: size, borderRadius: round ? size / 2 : 14, backgroundColor: tint, alignItems: 'center', justifyContent: 'center' }}>
      {icon ? <Icon name={icon} size={size > 50 ? 24 : 20} /> : <T w="b" size={20}>{text}</T>}
    </View>
  );
}

export function Empty({ title, sub, cta, onCta }: { title: string; sub?: string; cta?: string; onCta?: () => void }) {
  return (
    <View style={{ paddingVertical: 40, paddingHorizontal: 22, gap: 18, alignItems: 'flex-start' }}>
      <Title text={title} size={34} />
      {sub ? <Cap size={13}>{sub}</Cap> : null}
      {cta ? <Btn full={false} label={cta} onPress={onCta} /> : null}
    </View>
  );
}

export const Spinner = ({ size = 44 }: { size?: number }) => (
  <View style={{ alignItems: 'center', marginVertical: 18 }}><ActivityIndicator size={size > 40 ? 'large' : 'small'} color={C.ink} /></View>
);

export function SecH({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ marginTop: 26 }, style]}><Cap size={13} color={C.mute} style={{ fontFamily: F.s }}>{children}</Cap></View>;
}

export function ListPick({ title, desc, onPress, right, first }: { title: string; desc?: string; onPress?: () => void; right?: React.ReactNode; first?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8, paddingHorizontal: 18, borderTopWidth: first ? 0 : 1, borderTopColor: C.line }}>
      <View style={{ flex: 1 }}>
        <T w="s" size={16} ls={-0.01}>{title}</T>
        {desc ? <T size={13} color={C.mute} style={{ marginTop: 1 }}>{desc}</T> : null}
      </View>
      {right === undefined && onPress ? <Icon name="chev" size={14} color={C.mute2} /> : right}
    </Pressable>
  );
}

// ---------- sheet / pop ----------
export function Sheet({ visible, title, onClose, closeLabel = 'Done', children }: { visible: boolean; title: string; onClose: () => void; closeLabel?: string; children?: React.ReactNode }) {
  const ins = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end' }} behavior="padding">
        <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.scrim }} onPress={onClose} />
        <View style={{ backgroundColor: '#fff', borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: height * 0.88, paddingTop: 8, paddingHorizontal: 16 }}>
          <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: C.fill2, alignSelf: 'center', marginBottom: 6 }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 }}>
            <T w="b" size={22} ls={-0.035}>{title}</T>
            <TextBtn label={closeLabel} onPress={onClose} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 22 + ins.bottom }}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Pop({ visible, onClose, children }: { visible: boolean; onClose?: () => void; children?: React.ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 }}>
        <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.scrim }} onPress={onClose} />
        <View style={{ width: '100%', maxWidth: 400, backgroundColor: '#fff', borderRadius: 30, paddingTop: 26, paddingHorizontal: 22, paddingBottom: 18, gap: 14, elevation: 12 }}>{children}</View>
      </View>
    </Modal>
  );
}

// ---------- passcode ----------
export function Dots({ n, total = 6 }: { n: number; total?: number }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 14, marginTop: 16, marginBottom: 8 }}>
      {Array.from({ length: total }).map((_, i) => <View key={i} style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: i < n ? C.ink : C.fill2 }} />)}
    </View>
  );
}
export function Pad({ onKey, onFace }: { onKey: (k: string) => void; onFace?: () => void }) {
  // Four explicit rows of three equal keys. (A wrapping grid of 31.4%-wide keys plus gaps overflowed the
  // 300px max width and fell back to two keys per row.)
  const rows = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['face', '0', 'del']];
  return (
    <View style={{ width: '100%', maxWidth: 320, alignSelf: 'center', marginTop: 12, gap: 10 }}>
      {rows.map((row) => (
        <View key={row.join('')} style={{ flexDirection: 'row', gap: 10 }}>
          {row.map((k) => {
            const ghost = k === 'face' || k === 'del';
            const cell = { flex: 1, height: 60 };
            if (k === 'face' && !onFace) return <View key={k} style={cell} />;
            return (
              <Pressable key={k} onPress={() => { Haptics.selectionAsync().catch(() => {}); k === 'face' ? onFace?.() : onKey(k); }} accessibilityLabel={k === 'del' ? 'Delete' : k === 'face' ? 'Use biometrics' : k}
                style={({ pressed }) => [cell, { borderRadius: 18, backgroundColor: ghost ? 'transparent' : C.fill, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 0.94 : 1 }] }]}>
                {k === 'face' ? <Icon name="face" size={24} /> : k === 'del' ? <Icon name="del" size={24} /> : <T w="s" size={24}>{k}</T>}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
export function FaceCircle({ onPress, scanning }: { onPress: () => void; scanning?: boolean }) {
  const s = useSharedValue(1);
  useEffect(() => {
    if (scanning) s.value = withRepeat(withTiming(1.1, { duration: 450 }), -1, true); else { cancelAnimation(s); s.value = 1; }
  }, [scanning, s]);
  const st = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <Pressable onPress={onPress} accessibilityLabel="Use biometrics" style={{ alignSelf: 'center', marginTop: 22 }}>
      <Animated.View style={[{ width: 92, height: 92, borderRadius: 46, backgroundColor: C.a2, alignItems: 'center', justifyContent: 'center' }, st]}>
        <Icon name="face" size={44} />
      </Animated.View>
    </Pressable>
  );
}

// ---------- chain loader ----------
export function ChainLoader({ h, accent, color, dur, reverse, fade = true, boxWidth }: { h: number; accent: string; color: string; dur: number; reverse?: boolean; fade?: boolean; boxWidth?: number }) {
  const win = useWindowDimensions().width;
  const width = boxWidth ?? win;
  const s = h * 0.1, W = h * 1.45, P = h * 2.1, b = h * 0.3;
  const count = Math.ceil(width / P) + 3;
  const x = useSharedValue(0);
  useEffect(() => {
    x.value = reverse ? -P : 0;
    x.value = withRepeat(withTiming(reverse ? 0 : -P, { duration: dur * 1000, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(x);
  }, [P, dur, reverse, x]);
  const st = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const links = useMemo(() => {
    const out: React.ReactNode[] = [];
    for (let i = 0; i < count; i++) {
      const xx = i * P;
      out.push(
        <Rect key={'a' + i} x={xx + W - h * 0.325} y={(h - b) / 2} width={h * 1.3} height={b} rx={b / 2} fill={accent} stroke={color} strokeWidth={s * 0.7} />,
        <Rect key={'b' + i} x={xx + s / 2} y={s / 2} width={W - s} height={h - s} rx={(h - s) / 2} fill="none" stroke={color} strokeWidth={s} />,
      );
    }
    return out;
  }, [count, P, W, h, b, s, accent, color]);
  return (
    <View style={{ height: h, overflow: 'hidden', width: boxWidth ?? '100%' }}>
      <Animated.View style={[{ width: count * P, height: h }, st]}>
        <Svg width={count * P} height={h}>{links}</Svg>
      </Animated.View>
      {fade ? (
        <>
          <LinearGradient pointerEvents="none" colors={['#ffffff', '#ffffff00']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: '14%' }} />
          <LinearGradient pointerEvents="none" colors={['#ffffff00', '#ffffff']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: '14%' }} />
        </>
      ) : null}
    </View>
  );
}

// ---------- placeholder art (matches the prototype's generated thumbnails) ----------
function rng(seed: number) {
  let a = seed + 0x6d2b79f5;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hex = (n: number) => { const v = Math.max(0, Math.min(255, Math.round(n))); const h = v.toString(16).padStart(2, '0'); return '#' + h + h + h; };
export function Art({ seed, photo }: { seed: number; photo?: boolean }) {
  const r = rng(seed * 13 + 7);
  const t1 = 60 + r() * 150;
  const t2 = t1 + (r() < 0.5 ? -1 : 1) * (30 + r() * 50);
  const id = 'g' + seed;
  const fig = t1 > 120 ? t1 - 70 : t1 + 70;
  const cx = 50 + (r() - 0.5) * 24;
  const showBox = r() < 0.5;
  const bx = 6 + r() * 10;
  const [r1, r2, r3, r4] = [r(), r(), r(), r()];
  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice">
      <Defs><SvgGrad id={id} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={hex(t1)} /><Stop offset="1" stopColor={hex(t2)} /></SvgGrad></Defs>
      <Rect width={100} height={100} fill={`url(#${id})`} />
      {photo ? (
        <>
          <Rect y={55 + r1 * 15} width={100} height={50} fill={hex(t1 - 45)} />
          <Circle cx={20 + r2 * 60} cy={24 + r3 * 16} r={9} fill={hex(t1 + 70)} />
        </>
      ) : (
        <>
          {showBox ? <Rect x={bx} y={12} width={26} height={30} fill={hex((t1 + t2) / 2 + 30)} opacity={0.6} /> : null}
          <Ellipse cx={cx} cy={92} rx={32} ry={26} fill={hex(fig)} />
          <Circle cx={cx} cy={44} r={14} fill={hex(fig + 14)} />
        </>
      )}
      <Path d="" />
    </Svg>
  );
}
export function Thumb({ url, seed, size = 52, radius = 12 }: { url?: string | null; seed: number; size?: number; radius?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: radius, overflow: 'hidden', backgroundColor: C.fill }}>
      {url ? <Image source={{ uri: url }} style={{ width: size, height: size }} /> : <Art seed={seed} />}
    </View>
  );
}
