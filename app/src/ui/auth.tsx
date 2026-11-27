import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { BackBtn, Cap, Nav } from './kit';

export function AuthNav({ step, back = true }: { step?: string; back?: boolean }) {
  const router = useRouter();
  return <Nav left={back ? <BackBtn onPress={() => (router.canGoBack() ? router.back() : router.replace('/welcome'))} /> : <View />} right={step ? <Cap>{step}</Cap> : undefined} />;
}

import { Dots, Pad } from './kit';
/** Controlled 6 digit entry: calls onDone(pin) when full and resets. */
export function PinEntry({ onDone, onFace, shake }: { onDone: (pin: string) => void; onFace?: () => void; shake?: number }) {
  const [pin, setPin] = React.useState('');
  React.useEffect(() => { setPin(''); }, [shake]);
  const key = (k: string) => {
    if (k === 'del') { setPin((p) => p.slice(0, -1)); return; }
    const n = (pin + k).slice(0, 6);
    setPin(n);
    if (n.length === 6) setTimeout(() => { onDone(n); setPin(''); }, 120);
  };
  return (<View><Dots n={pin.length} /><Pad onKey={key} onFace={onFace} /></View>);
}
