import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { C } from '../ui/theme';
import { Btn, Cap, Field, Nav, Screen, T, TextBtn, Title } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { resetDraft, updateDraft } from '../state/actions';
import { useApp } from '../state/store';

export default function NewProject() {
  const router = useRouter();
  const d = useApp((s) => s.draft);
  const dirty = !!(d.name || d.description || d.clips.length);
  return (
    <Screen
      header={<Nav left={<TextBtn label="Cancel" onPress={() => router.replace('/home')} />} right={<Cap>Step 1 of 4</Cap>} />}
      dock={<Btn label="Choose footage" icon={undefined} disabled={!d.name.trim()} onPress={() => router.push('/picker')} />}
    >
      <Title text={'Name your\n*project*'} size={52} accent={C.a1} style={{ marginTop: 10 }} />
      <T w="m" size={15} color={C.mute} style={{ marginTop: 10, maxWidth: 340 }}>You will find it under Projects, and your client sees it in the Booth.</T>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 26, marginBottom: 10 }}><T w="s" size={15}>Project name</T><Cap>Required</Cap></View>
      <Field big value={d.name} onChangeText={(t) => updateDraft((x) => ({ ...x, name: t }))} placeholder="Lagos pitch" maxLength={48} autoCorrect={false} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 26, marginBottom: 10 }}><T w="s" size={15}>Description</T><Cap>Optional</Cap></View>
      <Field multiline value={d.description} onChangeText={(t) => updateDraft((x) => ({ ...x, description: t }))} placeholder="Who is it for, and what should it say?" maxLength={240} />
      {dirty && d.clips.length ? <Cap size={14} style={{ marginTop: 16 }}>Draft saved on this phone · {d.clips.length} {d.clips.length === 1 ? 'clip' : 'clips'} selected</Cap> : null}
      {dirty ? <TextBtn label="Start over" color={C.mute} onPress={() => resetDraft()} style={{ alignSelf: 'flex-start', paddingHorizontal: 0 }} /> : null}
    </Screen>
  );
}
