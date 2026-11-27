import React from 'react';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { BackBtn, Nav } from './kit';
import { toast } from '../state/store';

export function PageNav({ back = 'Home', to = '/home', right, center }: { back?: string; to?: string; right?: React.ReactNode; center?: React.ReactNode }) {
  const router = useRouter();
  return <Nav left={<BackBtn label={back} onPress={() => (router.canGoBack() ? router.back() : router.replace(to as any))} />} right={right} center={center} />;
}
export async function copyText(text: string, msg = 'Copied') {
  await Clipboard.setStringAsync(text);
  toast(msg);
}
