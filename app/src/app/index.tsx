import React from 'react';
import { Redirect } from 'expo-router';
import { useApp } from '../state/store';

export default function Index() {
  const onboarding = useApp((s) => s.onboarding);
  const authed = useApp((s) => s.authed);
  if (authed) return <Redirect href="/home" />;
  switch (onboarding) {
    case 'done': return <Redirect href="/signin" />;
    case 'otp': return <Redirect href="/otp" />;
    case 'setup': return <Redirect href="/setup" />;
    case 'passcode': return <Redirect href="/passcode" />;
    case 'ready': return <Redirect href="/ready" />;
    default: return <Redirect href="/welcome" />;
  }
}
