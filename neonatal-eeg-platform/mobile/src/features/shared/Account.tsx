/** Notifications and the person's own details, for every role. */

import * as React from 'react';
import { StyleSheet, View } from 'react-native';

import { api } from '@/api/client';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Inputs';
import { Facts, Feedback, Muted, Panel, PhoneField, Row, Segments } from '@/components/Kit';
import { ErrorState, LoadingState } from '@/components/States';
import { at, useAction, useApi } from '@/lib/server';
import { spacing } from '@/theme/tokens';
import type { Notifications } from '../types';
import { openLink } from './Records';

export function useUnread(): number {
  const [notes] = useApi<Notifications>('/notifications', 15000);
  return notes?.unread ?? 0;
}

export function NotificationList() {
  const { session } = useAuth();
  const [notes, error, reload] = useApi<Notifications>('/notifications', 15000);
  const [only, setOnly] = React.useState('all');
  const act = useAction();
  const rows = (notes?.items ?? []).filter((n) => only === 'all' || (only === 'unread' ? !n.read_at : n.priority === 'urgent'));
  if (!notes) return error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />;
  return (
    <View style={styles.gap}>
      <Segments
        value={only}
        onChange={setOnly}
        options={[
          ['all', 'All'],
          ['unread', `Unread (${notes.unread})`],
          ['urgent', 'Urgent'],
        ]}
      />
      {notes.unread > 0 ? (
        <Button
          label="Mark all as read"
          variant="secondary"
          loading={act.busy}
          onPress={() =>
            act.run(async () => {
              await api('/notifications/read', { method: 'POST' });
              reload();
            }, 'All marked as read.')
          }
        />
      ) : null}
      <Feedback act={act} />
      {!rows.length ? <Muted>Nothing here.</Muted> : null}
      {rows.map((n) => (
        <Row
          key={n.id}
          title={n.title}
          lines={[n.body, at(n.created_at)]}
          badge={n.priority === 'urgent' ? { label: 'Urgent', tone: 'danger' } : !n.read_at ? { label: 'New', tone: 'info' } : undefined}
          highlight={n.priority === 'urgent' && !n.read_at ? 'danger' : undefined}
          onPress={() => {
            api(`/notifications/read?notification_id=${n.id}`, { method: 'POST' })
              .then(reload)
              .catch(() => undefined);
            if (n.link && session) openLink(n.link, session.role);
          }}
        />
      ))}
    </View>
  );
}

type DoctorFields = 'specialty' | 'qualification' | 'clinic_name' | 'clinic_address';

export function ProfileForm() {
  const { session, refresh } = useAuth();
  const user = session?.user;
  const p = (user?.profile ?? {}) as Record<string, string>;
  const [phone, setPhone] = React.useState(p.phone ?? '');
  const [d, setD] = React.useState<Record<DoctorFields, string>>({
    specialty: p.specialty ?? '',
    qualification: p.qualification ?? '',
    clinic_name: p.clinic_name ?? '',
    clinic_address: p.clinic_address ?? '',
  });
  const act = useAction();
  if (!user) return null;
  const doctor = user.role === 'doctor';
  const facts: [string, string][] = [
    ['Name', user.name],
    ['Email', user.email],
    ['Account', user.role === 'admin' ? 'Administrator' : doctor ? 'Doctor' : 'Parent'],
  ];
  if (doctor) facts.push(['Registration number', p.registration_number ?? '']);
  return (
    <View style={styles.gap}>
      <Panel title="Your details" note={doctor ? 'These appear on reports and prescriptions.' : undefined}>
        <Facts rows={facts} />
      </Panel>
      {user.role !== 'admin' ? (
        <Panel title="Change your details">
          {doctor
            ? (
                [
                  ['specialty', 'Specialty'],
                  ['qualification', 'Qualification'],
                  ['clinic_name', 'Clinic or hospital'],
                  ['clinic_address', 'Clinic address'],
                ] as [DoctorFields, string][]
              ).map(([k, label]) => (
                <TextField key={k} label={label} value={d[k]} onChangeText={(v) => setD({ ...d, [k]: v })} error={act.fields[k]} />
              ))
            : null}
          <PhoneField initial={p.phone ?? ''} onChange={setPhone} error={act.fields.phone} />
          <Feedback act={act} />
          <Button
            label="Save"
            loading={act.busy}
            onPress={() =>
              act.run(async () => {
                await api('/profile', { method: 'PUT', json: { phone, ...(doctor ? d : {}) } });
                await refresh();
              }, 'Your details are saved.')
            }
          />
        </Panel>
      ) : null}
      <Panel title="Password">
        <Muted>
          To change your password, sign out and choose “Forgot password?” on the sign-in screen. A code goes to your email, and all other devices
          are signed out.
        </Muted>
      </Panel>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing.md },
});
