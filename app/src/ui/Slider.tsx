import React, { useRef, useState } from 'react';
import { PanResponder, View } from 'react-native';
import { C } from './theme';

export function Slider({ value, onChange, min = 0, max = 100 }: { value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  const [w, setW] = useState(1);
  const wRef = useRef(1);
  const cb = useRef(onChange); cb.current = onChange;
  const setFromX = (x: number) => { const r = Math.max(0, Math.min(1, x / wRef.current)); cb.current(Math.round(min + r * (max - min))); };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => setFromX(e.nativeEvent.locationX), onPanResponderMove: (e) => setFromX(e.nativeEvent.locationX),
  })).current;
  const pct = (value - min) / (max - min);
  return (
    <View style={{ flex: 1, height: 40, justifyContent: 'center' }} onLayout={(e) => { wRef.current = e.nativeEvent.layout.width; setW(e.nativeEvent.layout.width); }} {...pan.panHandlers}>
      <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: C.fill2 }}><View style={{ width: `${pct * 100}%`, height: 4, borderRadius: 2, backgroundColor: C.ink }} /></View>
      <View pointerEvents="none" style={{ position: 'absolute', left: Math.max(0, pct * w - 14), width: 28, height: 28, borderRadius: 14, backgroundColor: '#fff', elevation: 3, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } }} />
    </View>
  );
}
