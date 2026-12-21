/**
 * Doctor and parent messages: the list of conversations (one per baby and
 * doctor) and one conversation with text and an optional PDF or picture.
 */

import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import * as React from 'react';
import { StyleSheet, View } from 'react-native';

import { api, openServerFile, PickedFile, postForm } from '@/api/client';
import { useAuth } from '@/auth/AuthProvider';
import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Inputs';
import { Actions, Feedback, Muted, Panel, Row } from '@/components/Kit';
import { EmptyState, ErrorState, LoadingState } from '@/components/States';
import { at, useAction, useApi } from '@/lib/server';
import { radius, spacing } from '@/theme/tokens';
import { useTokens } from '@/theme/ThemeProvider';
import type { Conversation, Message } from '../types';

export function ConversationList() {
  const { session } = useAuth();
  const [chats, error, reload] = useApi<Conversation[]>('/conversations', 15000);
  if (!chats) return error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />;
  if (!chats.length) {
    return (
      <EmptyState
        icon="chatbubbles-outline"
        title="No conversations yet"
        description={
          session?.role === 'doctor'
            ? 'A conversation opens when you accept a parent’s request for a baby.'
            : 'A conversation opens when a doctor accepts your baby’s request.'
        }
      />
    );
  }
  return (
    <View style={styles.gap}>
      {chats.map((c) => (
        <Row
          key={c.id}
          title={c.with}
          avatar={c.baby_name}
          lines={[`About ${c.baby_name}${c.open ? '' : ' (closed)'}`, c.last_message_at && `Last message ${at(c.last_message_at)}`]}
          badge={c.unread ? { label: `${c.unread} new`, tone: 'info' } : undefined}
          onPress={() => router.push(`/messages/${c.id}` as never)}
        />
      ))}
    </View>
  );
}

export function ConversationView({ id }: { id: string }) {
  const { session } = useAuth();
  const { colors } = useTokens();
  const me = session?.user?.id;
  const [chats] = useApi<Conversation[]>('/conversations', 30000);
  const [data, error, reload] = useApi<{ open: boolean; more: boolean; messages: Message[] }>(`/conversations/${id}/messages`, 4000);
  const [older, setOlder] = React.useState<Message[]>([]);
  const [more, setMore] = React.useState<boolean | null>(null);
  const [text, setText] = React.useState('');
  const [file, setFile] = React.useState<PickedFile | null>(null);
  const act = useAction();
  const chat = chats?.find((c) => c.id === id);
  const shown = data ? [...older.filter((m) => !data.messages.some((x) => x.id === m.id)), ...data.messages] : [];

  const pick = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
      multiple: false,
      copyToCacheDirectory: true,
    });
    const asset = !result.canceled ? result.assets[0] : null;
    if (asset) setFile({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType, webFile: asset.file });
  };
  const send = () =>
    act.run(async () => {
      if (!text.trim() && !file) throw new Error('Write a message or attach a file.');
      await postForm(`/conversations/${id}/messages`, { text }, file);
      setText('');
      setFile(null);
      reload();
    });
  const earlier = () =>
    act.run(async () => {
      const d = await api<{ messages: Message[]; more: boolean }>(
        `/conversations/${id}/messages?before=${encodeURIComponent(shown[0].created_at)}`,
      );
      setOlder([...d.messages, ...older]);
      setMore(d.more);
    });

  return (
    <View style={styles.gap}>
      {chat ? (
        <Muted>
          With {chat.with}, about {chat.baby_name}.
        </Muted>
      ) : null}
      {!data ? (
        error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />
      ) : (
        <View style={styles.log}>
          {(more ?? data.more) ? <Button label="Load earlier messages" variant="ghost" size="sm" onPress={earlier} /> : null}
          {!shown.length ? <Muted>No messages yet. Say hello.</Muted> : null}
          {shown.map((m) => {
            const mine = m.sender_id === me;
            return (
              <View
                key={m.id}
                style={[
                  styles.bubble,
                  mine
                    ? { alignSelf: 'flex-end', backgroundColor: colors.primaryPressed }
                    : { alignSelf: 'flex-start', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
                ]}
              >
                {!mine ? (
                  <AppText variant="caption" tone="muted">
                    {m.sender_name}
                  </AppText>
                ) : null}
                {m.text ? (
                  <AppText variant="body" tone={mine ? 'onPrimary' : 'default'}>
                    {m.text}
                  </AppText>
                ) : null}
                {m.report_id ? (
                  <Button
                    label="Open report"
                    variant="secondary"
                    size="sm"
                    fullWidth={false}
                    onPress={() => router.push((session?.role === 'parent' ? `/family-reports/${m.report_id}` : `/reports/${m.report_id}`) as never)}
                  />
                ) : null}
                {m.attachment ? (
                  <Button
                    label={`Open ${m.attachment.filename}`}
                    icon="attach-outline"
                    variant="secondary"
                    size="sm"
                    fullWidth={false}
                    onPress={() =>
                      act.run(() => openServerFile(`/messages/${m.id}/file`, m.attachment!.filename, m.attachment!.content_type || 'application/octet-stream'))
                    }
                  />
                ) : null}
                <AppText variant="caption" style={{ color: mine ? colors.onPrimary : colors.textFaint, opacity: 0.85 }}>
                  {at(m.created_at)}
                  {mine ? (m.read ? ' · Read' : ' · Sent') : ''}
                </AppText>
              </View>
            );
          })}
        </View>
      )}
      {data && !data.open ? (
        <Muted>This conversation is closed. You can still read it.</Muted>
      ) : (
        <Panel>
          <TextField label="Message" value={text} onChangeText={setText} multiline maxLength={4000} placeholder="Write a message" />
          {file ? <Muted>Attached: {file.name}</Muted> : null}
          <Feedback act={act} />
          <Actions>
            <Button label={file ? 'Change file' : 'Attach PDF or picture'} icon="attach-outline" variant="secondary" size="sm" fullWidth={false} onPress={pick} />
            {file ? <Button label="Remove file" variant="ghost" size="sm" fullWidth={false} onPress={() => setFile(null)} /> : null}
            <Button label="Send" icon="send-outline" size="sm" fullWidth={false} loading={act.busy} onPress={send} />
          </Actions>
        </Panel>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing.md },
  log: { gap: spacing.sm },
  bubble: { maxWidth: '86%', padding: spacing.sm + 2, borderRadius: radius.md, gap: 4 },
});
