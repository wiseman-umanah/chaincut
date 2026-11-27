import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconName =
  | 'audio' | 'look' | 'effects' | 'stickers' | 'note' | 'plus' | 'x' | 'minus' | 'chev' | 'dl' | 'pen' | 'send'
  | 'copy' | 'check' | 'film' | 'file' | 'img' | 'play' | 'face' | 'back' | 'del' | 'user' | 'up' | 'down' | 'mail' | 'star'
  | 'receive' | 'key' | 'scan';

interface P { name: IconName; size?: number; color?: string; stroke?: number; opacity?: number }

export function Icon({ name, size = 24, color = '#0b0b0b', stroke, opacity }: P) {
  const common = { fill: 'none', stroke: color, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  let body: React.ReactNode = null;
  let sw = stroke ?? 2;
  switch (name) {
    case 'audio':
      body = (<><Path d="M9 18V5l11-2v13" /><Circle cx={6.5} cy={18} r={2.5} /><Circle cx={17.5} cy={16} r={2.5} /></>);
      break;
    case 'look':
      body = (<><Circle cx={12} cy={12} r={9} /><Path d="M12 3a9 9 0 0 1 0 18z" fill={color} /></>);
      break;
    case 'effects':
      body = (<><Path d="M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8z" /><Path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></>);
      break;
    case 'stickers':
      body = (<><Rect x={4} y={4} width={16} height={16} rx={5} /><Path d="M8.5 14c1 1.6 2.3 2.4 3.5 2.4s2.5-.8 3.5-2.4" /><Circle cx={9} cy={10} r={0.7} fill={color} /><Circle cx={15} cy={10} r={0.7} fill={color} /></>);
      break;
    case 'note':
      body = <Path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4 3v-3H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />;
      break;
    case 'plus': sw = stroke ?? 2.4; body = <Path d="M12 5v14M5 12h14" />; break;
    case 'x': sw = stroke ?? 3; body = <Path d="M6 6l12 12M18 6 6 18" />; break;
    case 'minus': sw = stroke ?? 3; body = <Path d="M5 12h14" />; break;
    case 'chev': sw = stroke ?? 2.6; body = <Path d="M9 5l7 7-7 7" />; break;
    case 'up': sw = stroke ?? 2.6; body = <Path d="M6 15l6-6 6 6" />; break;
    case 'down': sw = stroke ?? 3; body = <Path d="M6 9l6 6 6-6" />; break;
    case 'dl': body = <Path d="M12 4v11M7 11l5 5 5-5M5 20h14" />; break;
    case 'receive': body = <Path d="M12 4v11M7 11l5 5 5-5M5 20h14" />; break;
    case 'pen': body = <Path d="M4 20l4-1 11-11a2.1 2.1 0 0 0-3-3L5 16z" />; break;
    case 'send': body = <Path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />; break;
    case 'copy':
      body = (<><Rect x={8} y={8} width={12} height={12} rx={3} /><Path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>);
      break;
    case 'check': sw = stroke ?? 2.6; body = <Path d="M5 12.5l4.5 4.5L19 7.5" />; break;
    case 'film':
      body = (<><Rect x={3} y={5} width={18} height={14} rx={3} /><Path d="M10 9.5v5l4.5-2.5z" fill={color} /></>);
      break;
    case 'file':
      body = (<><Path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" /><Path d="M14 3v5h5" /></>);
      break;
    case 'img':
      body = (<><Rect x={3} y={4} width={18} height={16} rx={3} /><Circle cx={9} cy={10} r={1.6} /><Path d="M4 18l5-5 4 4 3-3 4 4" /></>);
      break;
    case 'play':
      return (<Svg width={size} height={size} viewBox="0 0 24 24" opacity={opacity}><Path d="M7 4.5v15l13-7.5z" fill={color} /></Svg>);
    case 'star':
      return (<Svg width={size} height={size} viewBox="0 0 24 24" opacity={opacity}><Path d="M12 2.8l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.6 6.1 20.8l1.2-6.5L2.5 9.7l6.6-.9z" fill={color} /></Svg>);
    case 'face':
      sw = stroke ?? 1.8;
      body = (<><Path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" /><Path d="M9 10v1.5M15 10v1.5M12 10v3.5h-1M9 16c1.7 1.2 4.3 1.2 6 0" /></>);
      break;
    case 'back': sw = stroke ?? 2.6; body = <Path d="M15 5l-7 7 7 7" />; break;
    case 'del':
      body = (<><Path d="M20 6H9l-6 6 6 6h11a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1z" /><Path d="M14 10l4 4M18 10l-4 4" /></>);
      break;
    case 'user':
      body = (<><Circle cx={12} cy={8} r={4} /><Path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></>);
      break;
    case 'mail':
      body = (<><Rect x={3} y={5} width={18} height={14} rx={3} /><Path d="M4 7.5l8 6 8-6" /></>);
      break;
    case 'key':
      body = (<><Circle cx={8} cy={15} r={4} /><Path d="M11 12l9-9M16 7l3 3M14 9l2 2" /></>);
      break;
    case 'scan':
      body = (<><Path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" /><Path d="M4 12h16" /></>);
      break;
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" opacity={opacity} {...common} strokeWidth={sw}>
      {body}
    </Svg>
  );
}
