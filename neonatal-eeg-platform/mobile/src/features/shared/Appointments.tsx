/**
 * Appointments for doctors and parents: what is coming up, booking or asking
 * for a time, the doctor's weekly hours, and the history.
 */

import { router } from 'expo-router';
import * as React from 'react';
import { StyleSheet, View } from 'react-native';

import { api } from '@/api/client';
import { useAuth } from '@/auth/AuthProvider';
import { AppText } from '@/components/AppText';
import { NoticeBox } from '@/components/Banner';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Inputs';
import { Actions, Choice, Feedback, Muted, Panel, Row, Segments } from '@/components/Kit';
import { ErrorState, LoadingState } from '@/components/States';
import { ask, at, isDate, isTime, today, useAction, useApi } from '@/lib/server';
import { spacing } from '@/theme/tokens';
import type { Appointment, Baby } from '../types';
import { APPOINTMENT_KIND, APPOINTMENT_STATUS, useBabies } from './Baby';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const time = (v: string) => new Date(v).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

interface Hours {
  weekday: number;
  start: string;
  end: string;
}

function HoursEditor() {
  const [data, error, reload] = useApi<{ hours: Hours[]; timezone: string }>('/availability');
  const [hours, setHours] = React.useState<Hours[] | null>(null);
  const act = useAction();
  const list = hours ?? data?.hours ?? null;
  const change = (i: number, k: 'start' | 'end', v: string) => setHours((list ?? []).map((h, j) => (j === i ? { ...h, [k]: v } : h)));
  return (
    <Panel
      title="Your availability"
      note={`Parents can book only inside these weekly hours. Without any hours, they can ask for any time. Times are for ${data?.timezone || 'your clinic'}.`}
    >
      {!list ? (
        error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />
      ) : (
        <>
          {DAYS.map((name, d) => (
            <View key={name} style={styles.day}>
              <AppText variant="bodyStrong">{name}</AppText>
              {list.map((h, i) =>
                h.weekday === d ? (
                  <View key={i} style={styles.hours}>
                    <View style={styles.flex}>
                      <TextField accessibilityLabel={`${name} from`} value={h.start} onChangeText={(v) => change(i, 'start', v)} placeholder="09:00" />
                    </View>
                    <AppText variant="small">to</AppText>
                    <View style={styles.flex}>
                      <TextField accessibilityLabel={`${name} until`} value={h.end} onChangeText={(v) => change(i, 'end', v)} placeholder="13:00" />
                    </View>
                    <Button label="Remove" variant="ghost" size="sm" fullWidth={false} onPress={() => setHours(list.filter((_, j) => j !== i))} />
                  </View>
                ) : null,
              )}
              <Button
                label="Add hours"
                variant="ghost"
                size="sm"
                fullWidth={false}
                onPress={() => {
                  // A second period on the same day starts an hour after the last one ends, so the two do not overlap.
                  const ends = list.filter((h) => h.weekday === d).map((h) => Number(h.end.slice(0, 2)));
                  const from = ends.length ? Math.max(...ends) + 1 : 10;
                  if (from > 22) return;
                  const pad = (n: number) => String(n).padStart(2, '0');
                  setHours([...list, { weekday: d, start: `${pad(from)}:00`, end: from + 3 > 23 ? '23:59' : `${pad(from + 3)}:00` }]);
                }}
              />
            </View>
          ))}
          <Feedback act={act} />
          <Button
            label="Save availability"
            loading={act.busy}
            onPress={() =>
              act.run(async () => {
                if (list.some((h) => !isTime(h.start) || !isTime(h.end))) throw new Error('Write every time as HH:MM, for example 09:30.');
                await api('/availability', { method: 'PUT', json: { hours: list } });
                setHours(null);
                reload();
              }, 'Availability saved.')
            }
          />
        </>
      )}
    </Panel>
  );
}

function Booking({ usable, onDone }: { usable: Baby[]; onDone: () => void }) {
  const { session } = useAuth();
  const doctor = session?.role === 'doctor';
  const [baby, setBaby] = React.useState(usable[0].id);
  const [kind, setKind] = React.useState('video');
  const [date, setDate] = React.useState(today(1));
  const [minutes, setMinutes] = React.useState('30');
  const [slot, setSlot] = React.useState('');
  const [clockTime, setClockTime] = React.useState('');
  const [note, setNote] = React.useState('');
  const act = useAction();
  const [free, freeError] = useApi<{ uses_hours: boolean; slots: string[]; weekdays: number[] }>(
    !doctor && isDate(date) ? `/babies/${baby}/slots?day=${date}&minutes=${minutes}` : null,
  );

  const send = () =>
    act.run(async () => {
      if (!isDate(date)) throw new Error('Write the date as YYYY-MM-DD.');
      let starts = slot;
      if (!free?.uses_hours) {
        if (!isTime(clockTime)) throw new Error('Write the time as HH:MM, for example 10:30.');
        starts = new Date(`${date}T${clockTime}:00`).toISOString();
      }
      if (!starts) throw new Error('Choose one of the free times.');
      if (new Date(starts) < new Date()) throw new Error('Choose a time in the future.');
      await api('/appointments', { json: { baby_id: baby, kind, minutes: Number(minutes), starts_at: starts, note } });
      setSlot('');
      setClockTime('');
      setNote('');
      onDone();
    }, doctor ? 'Appointment booked. The parent has been told.' : 'Request sent. Your doctor will confirm it.');

  return (
    <View style={styles.gap}>
      <Choice
        label="Baby"
        value={baby}
        options={usable.map((b) => [b.id, doctor ? b.full_name : `${b.full_name}, with ${b.link?.doctor_name}`] as [string, string])}
        onChange={(v) => {
          setBaby(v);
          setSlot('');
        }}
      />
      <Choice label="Type" value={kind} options={Object.entries(APPOINTMENT_KIND) as [string, string][]} onChange={setKind} />
      <TextField
        label="Appointment date"
        placeholder="YYYY-MM-DD"
        value={date}
        onChangeText={(v) => {
          setDate(v);
          setSlot('');
        }}
      />
      <Choice
        label="Length"
        value={minutes}
        options={[15, 30, 45, 60].map((m) => [String(m), `${m} min`] as [string, string])}
        onChange={(v) => {
          setMinutes(v);
          setSlot('');
        }}
      />
      {free?.uses_hours ? (
        free.slots.length ? (
          <Choice label="Free times" value={slot} options={free.slots.map((t) => [t, time(t)] as [string, string])} onChange={setSlot} />
        ) : (
          <Muted>No free times on this day. Your doctor sees patients on {free.weekdays.map((d) => DAYS[d]).join(', ')}.</Muted>
        )
      ) : (
        <TextField label="Appointment time" placeholder="HH:MM, for example 10:30" value={clockTime} onChangeText={setClockTime} />
      )}
      {freeError ? <NoticeBox tone="danger">{freeError}</NoticeBox> : null}
      <TextField label="Note (optional)" value={note} onChangeText={setNote} />
      <Muted>Both of you get a reminder a day and an hour before.</Muted>
      <Feedback act={act} />
      <Button label={doctor ? 'Book appointment' : 'Send request'} loading={act.busy} onPress={send} />
    </View>
  );
}

export function Appointments() {
  const { session } = useAuth();
  const doctor = session?.role === 'doctor';
  const [all, error, reload] = useApi<Appointment[]>('/appointments', 15000);
  const [babies] = useBabies();
  const [filter, setFilter] = React.useState('all');
  const [videoNote, setVideoNote] = React.useState(false);
  const act = useAction();
  const usable = (babies ?? []).filter((b) => b.link?.status === 'active' && b.parent_id);

  const change = async (a: Appointment, status: string, text: string) => {
    if (
      ['cancelled', 'declined'].includes(status) &&
      !(await ask(
        status === 'cancelled' ? 'Cancel this appointment?' : 'Decline this request?',
        `${APPOINTMENT_KIND[a.kind]} for ${a.baby_name}, ${at(a.starts_at)}. The other person will be told.`,
        status === 'cancelled' ? 'Cancel appointment' : 'Decline',
        true,
      ))
    )
      return;
    act.run(async () => {
      await api(`/appointments/${a.id}/status`, { json: { status } });
      reload();
    }, text);
  };

  const item = (a: Appointment) => (
    <Row
      key={a.id}
      title={`${APPOINTMENT_KIND[a.kind] ?? a.kind}, ${a.baby_name}`}
      avatar={a.baby_name}
      lines={[
        `${at(a.starts_at)}, with ${doctor ? a.parent_name : a.doctor_name}`,
        a.note,
        a.status_note,
        a.calls.filter((c) => c.ended_at).length
          ? a.calls
              .filter((c) => c.ended_at)
              .map((c) => `Call on ${at(c.started_at)}, ${Math.max(1, Math.round((+new Date(c.ended_at!) - +new Date(c.started_at)) / 60000))} min`)
              .join('; ')
          : null,
      ]}
      badge={{ label: APPOINTMENT_STATUS[a.status]?.[0] ?? a.status, tone: APPOINTMENT_STATUS[a.status]?.[1] }}
    >
      {a.can_join ? <Button label="Join video call" icon="videocam-outline" size="sm" fullWidth={false} onPress={() => setVideoNote(true)} /> : null}
      {doctor && a.status === 'requested' ? (
        <>
          <Button label="Confirm" size="sm" fullWidth={false} disabled={act.busy} onPress={() => change(a, 'scheduled', 'Appointment confirmed.')} />
          <Button label="Decline" variant="secondary" size="sm" fullWidth={false} disabled={act.busy} onPress={() => change(a, 'declined', 'Request declined.')} />
        </>
      ) : null}
      {doctor && a.status === 'scheduled' ? (
        <Button label="Mark completed" variant="secondary" size="sm" fullWidth={false} disabled={act.busy} onPress={() => change(a, 'completed', 'Marked as completed.')} />
      ) : null}
      {a.status === 'scheduled' || (!doctor && a.status === 'requested') ? (
        <Button label="Cancel" variant="secondary" size="sm" fullWidth={false} disabled={act.busy} onPress={() => change(a, 'cancelled', 'Appointment cancelled.')} />
      ) : null}
    </Row>
  );

  const open = (all ?? []).filter((a) => ['requested', 'scheduled'].includes(a.status)).reverse();
  const past = (all ?? []).filter((a) => !['requested', 'scheduled'].includes(a.status) && (filter === 'all' || a.status === filter));
  return (
    <View style={styles.gap}>
      {videoNote ? (
        <NoticeBox tone="warning" title="Video calls open in a web browser">
          The phone app cannot carry a video call yet. Join from the NeuroAI website in a browser that allows the camera: on the laptop, open the
          website and go to Appointments. Browsers allow the camera only on the laptop itself or on an https address, so a phone browser on the
          home Wi-Fi address cannot join.
        </NoticeBox>
      ) : null}
      <Feedback act={act} />
      <Panel title="Coming up">
        {!all ? (
          error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />
        ) : !open.length ? (
          <Muted>No upcoming appointments.</Muted>
        ) : (
          open.map(item)
        )}
      </Panel>
      <Panel title={doctor ? 'Book an appointment' : 'Ask for an appointment'} note={doctor ? 'The parent is told at once.' : 'Your doctor confirms or declines the request.'}>
        {!babies ? (
          <LoadingState />
        ) : !usable.length ? (
          <Actions>
            <Muted>{doctor ? 'No linked parents yet.' : 'Connect with a doctor first.'}</Muted>
            <Button
              label={doctor ? 'Go to patients' : 'Go to my babies'}
              variant="secondary"
              size="sm"
              fullWidth={false}
              onPress={() => router.push((doctor ? '/patients' : '/babies') as never)}
            />
          </Actions>
        ) : (
          <Booking usable={usable} onDone={reload} />
        )}
      </Panel>
      {doctor ? <HoursEditor /> : null}
      <Panel title="History">
        <Segments
          value={filter}
          onChange={setFilter}
          options={[
            ['all', 'All'],
            ['completed', 'Completed'],
            ['cancelled', 'Cancelled'],
            ['declined', 'Declined'],
          ]}
        />
        {!past.length ? <Muted>Nothing to show.</Muted> : past.map(item)}
      </Panel>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing.md },
  flex: { flex: 1 },
  day: { gap: 4 },
  hours: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
