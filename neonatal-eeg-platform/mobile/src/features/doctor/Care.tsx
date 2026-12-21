/**
 * The doctor's care tools: alerts and recommendations to parents, prescriptions
 * (draft, sign, change, cancel) and reminders.
 */

import { router } from 'expo-router';
import * as React from 'react';
import { StyleSheet, View } from 'react-native';

import { api } from '@/api/client';
import { useAuth } from '@/auth/AuthProvider';
import { AppText } from '@/components/AppText';
import { Badge } from '@/components/Badge';
import { NoticeBox } from '@/components/Banner';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Inputs';
import { Actions, Choice, Feedback, Muted, Panel, Row, Segments } from '@/components/Kit';
import { LoadingState } from '@/components/States';
import { ask, at, day, isDate, isTime, today, useAction, useApi } from '@/lib/server';
import { spacing } from '@/theme/tokens';
import { useBabies } from '../shared/Baby';
import { PrescriptionCard, SignForm } from '../shared/Records';
import type { Alert, Baby, Prescription, Reminder, RxItem } from '../types';

const MAIL: Record<string, string> = {
  sent: 'Email sent',
  failed: 'Email failed',
  not_configured: 'Email is not set up',
  sending: 'Email is being sent',
  not_requested: 'No email',
};
const KINDS: [string, string][] = [
  ['medication', 'Medicine from a prescription'],
  ['follow_up', 'Follow-up visit'],
  ['eeg', 'EEG appointment'],
  ['assessment', 'Assessment'],
  ['consultation', 'Consultation'],
];
const EMPTY: RxItem = { medicine: '', dosage: '', route: '', frequency: '', duration: '', instructions: '' };
const MEDICINE: [keyof RxItem, string][] = [
  ['medicine', 'Medicine'],
  ['dosage', 'Dose'],
  ['route', 'Route'],
  ['frequency', 'How often'],
  ['duration', 'For how long'],
  ['instructions', 'Instructions (optional)'],
];

function BabyChoice({ babies, value, onChange }: { babies: Baby[]; value: string; onChange: (v: string) => void }) {
  return <Choice label="Baby" value={value} options={babies.map((b) => [b.id, b.full_name] as [string, string])} onChange={onChange} />;
}

function Alerts({ usable }: { usable: Baby[] }) {
  const [alerts, , reload] = useApi<Alert[]>('/alerts', 15000);
  const [baby, setBaby] = React.useState(usable[0]?.id ?? '');
  const [priority, setPriority] = React.useState('normal');
  const [reason, setReason] = React.useState('');
  const [instructions, setInstructions] = React.useState('');
  const act = useAction();
  const send = async () => {
    if (
      priority === 'urgent' &&
      !(await ask(
        'Send this as an urgent alert?',
        "It is shown at the top of the parent's page until they confirm it. If it cannot wait, call the family as well.",
        'Send urgent alert',
        true,
      ))
    )
      return;
    act.run(async () => {
      await api('/alerts', { json: { baby_id: baby, priority, reason, instructions } });
      setReason('');
      setInstructions('');
      reload();
    }, 'Sent to the parent.');
  };
  return (
    <>
      <Panel
        title="Send to a parent"
        note="The parent sees it in the app at once. An email without medical details follows. If it cannot wait, call the family as well."
      >
        <BabyChoice babies={usable} value={baby} onChange={setBaby} />
        <Choice
          label="Priority"
          value={priority}
          options={[
            ['normal', 'Normal'],
            ['important', 'Important'],
            ['urgent', 'Urgent'],
          ]}
          onChange={setPriority}
        />
        <TextField label="Reason" value={reason} onChangeText={setReason} placeholder="e.g. Please book an urgent follow-up" error={act.fields.reason} />
        <TextField label="Instructions" value={instructions} onChangeText={setInstructions} multiline error={act.fields.instructions} />
        <Feedback act={act} />
        <Button label="Send" icon="send-outline" loading={act.busy} onPress={send} />
      </Panel>
      <Panel title="Sent">
        {!alerts ? (
          <LoadingState />
        ) : !alerts.length ? (
          <Muted>Nothing sent yet.</Muted>
        ) : (
          alerts.map((a) => (
            <Row
              key={a.id}
              title={a.reason}
              avatar={a.baby_name}
              lines={[`${a.baby_name}, ${at(a.created_at)}`, a.instructions]}
              badge={{ label: a.priority, tone: a.priority === 'urgent' ? 'danger' : a.priority === 'important' ? 'warning' : 'neutral' }}
            >
              <Badge label="In the parent's account" tone="success" />
              <Badge label={MAIL[a.email_status ?? ''] ?? 'No email'} tone={a.email_status === 'sent' ? 'success' : 'warning'} />
              <Badge label={a.viewed_at ? `Seen ${at(a.viewed_at)}` : 'Not seen yet'} tone={a.viewed_at ? 'success' : 'warning'} />
              <Badge label={a.acknowledged_at ? `Confirmed ${at(a.acknowledged_at)}` : 'Not confirmed'} tone={a.acknowledged_at ? 'success' : 'warning'} />
            </Row>
          ))
        )}
      </Panel>
    </>
  );
}

function Prescriptions({ usable }: { usable: Baby[] }) {
  const { session } = useAuth();
  const [rxs, , reload] = useApi<Prescription[]>('/prescriptions', 15000);
  const [items, setItems] = React.useState<RxItem[]>([{ ...EMPTY }]);
  const [replaces, setReplaces] = React.useState<Prescription | null>(null);
  const [baby, setBaby] = React.useState(usable[0]?.id ?? '');
  const [follow, setFollow] = React.useState('');
  const [precautions, setPrecautions] = React.useState('');
  const [signing, setSigning] = React.useState('');
  const [cancelling, setCancelling] = React.useState('');
  const [reason, setReason] = React.useState('');
  const act = useAction();
  const babies = replaces ? usable.filter((b) => b.id === replaces.baby_id) : usable;

  const draft = () =>
    act.run(async () => {
      if (follow && !isDate(follow)) throw new Error('Write the follow-up date as YYYY-MM-DD.');
      await api('/prescriptions', {
        json: { baby_id: replaces?.baby_id ?? baby, precautions, follow_up_date: follow || null, items, replaces: replaces?.id ?? null },
      });
      setItems([{ ...EMPTY }]);
      setReplaces(null);
      setFollow('');
      setPrecautions('');
      reload();
    }, 'Draft saved. Review and issue it below.');

  return (
    <>
      <Panel
        title={replaces ? `Replace ${replaces.rx_no}` : 'New prescription'}
        note="The system does not check doses, allergies or interactions. Check them yourself before you issue it."
      >
        <BabyChoice babies={babies} value={replaces?.baby_id ?? baby} onChange={setBaby} />
        <TextField label="Follow-up date (optional)" placeholder="YYYY-MM-DD" value={follow} onChangeText={setFollow} />
        {items.map((m, i) => (
          <View key={i} style={styles.medicine}>
            <AppText variant="bodyStrong">Medicine {i + 1}</AppText>
            {MEDICINE.map(([k, label]) => (
              <TextField
                key={k}
                label={label}
                value={m[k]}
                onChangeText={(v) => setItems(items.map((x, j) => (j === i ? { ...x, [k]: v } : x)))}
              />
            ))}
            {items.length > 1 ? (
              <Button label="Remove this medicine" variant="ghost" size="sm" fullWidth={false} onPress={() => setItems(items.filter((_, j) => j !== i))} />
            ) : null}
          </View>
        ))}
        <TextField label="Precautions (optional)" value={precautions} onChangeText={setPrecautions} multiline />
        <Feedback act={act} />
        <Actions>
          <Button label="Save draft" size="sm" fullWidth={false} loading={act.busy} onPress={draft} />
          <Button
            label="Add another medicine"
            variant="secondary"
            size="sm"
            fullWidth={false}
            disabled={items.length > 11}
            onPress={() => setItems([...items, { ...EMPTY }])}
          />
          {replaces ? (
            <Button
              label="Cancel change"
              variant="ghost"
              size="sm"
              fullWidth={false}
              onPress={() => {
                setReplaces(null);
                setItems([{ ...EMPTY }]);
              }}
            />
          ) : null}
        </Actions>
      </Panel>
      <Panel title="All prescriptions">
        {!rxs ? (
          <LoadingState />
        ) : !rxs.length ? (
          <Muted>None yet.</Muted>
        ) : (
          rxs.map((r) => (
            <PrescriptionCard key={r.id} rx={r}>
              {r.status === 'draft' && signing !== r.id ? (
                <>
                  <Button label="Review and issue" size="sm" fullWidth={false} onPress={() => setSigning(r.id)} />
                  <Button
                    label="Delete draft"
                    variant="danger"
                    size="sm"
                    fullWidth={false}
                    onPress={async () => {
                      if (!(await ask('Delete this draft?', `${r.rx_no} for ${r.baby_name}`, 'Delete draft', true))) return;
                      act.run(async () => {
                        await api(`/prescriptions/${r.id}`, { method: 'DELETE' });
                        reload();
                      }, 'Draft deleted.');
                    }}
                  />
                </>
              ) : null}
              {r.status === 'draft' && signing === r.id ? (
                <View style={styles.full}>
                  <SignForm
                    what="prescription"
                    name={session?.user?.name ?? ''}
                    onSign={async (body) => {
                      await api(`/prescriptions/${r.id}/issue`, { json: body });
                      setSigning('');
                      reload();
                    }}
                  />
                </View>
              ) : null}
              {r.status === 'issued' && cancelling !== r.id ? (
                <>
                  <Button
                    label="Change"
                    variant="secondary"
                    size="sm"
                    fullWidth={false}
                    onPress={() => {
                      setReplaces(r);
                      setItems(r.items.map((m) => ({ ...m })));
                      setPrecautions(r.precautions ?? '');
                    }}
                  />
                  <Button label="Cancel prescription" variant="danger" size="sm" fullWidth={false} onPress={() => setCancelling(r.id)} />
                </>
              ) : null}
              {cancelling === r.id ? (
                <View style={styles.full}>
                  <TextField label="Reason, shown to the parent" value={reason} onChangeText={setReason} />
                  <Actions>
                    <Button
                      label="Cancel prescription"
                      variant="danger"
                      size="sm"
                      fullWidth={false}
                      loading={act.busy}
                      onPress={() =>
                        act.run(async () => {
                          if (reason.trim().length < 3) throw new Error('Write a reason for the parent.');
                          await api(`/prescriptions/${r.id}/cancel`, { json: { reason } });
                          setCancelling('');
                          setReason('');
                          reload();
                        }, 'Prescription cancelled. The parent is told and its reminders stop.')
                      }
                    />
                    <Button label="Keep it" variant="ghost" size="sm" fullWidth={false} onPress={() => setCancelling('')} />
                  </Actions>
                </View>
              ) : null}
            </PrescriptionCard>
          ))
        )}
      </Panel>
    </>
  );
}

function Reminders({ usable }: { usable: Baby[] }) {
  const [reminders, , reload] = useApi<Reminder[]>('/reminders', 15000);
  const [rxs] = useApi<Prescription[]>('/prescriptions', 30000);
  const [kind, setKind] = React.useState('medication');
  const [choice, setChoice] = React.useState('');
  const [baby, setBaby] = React.useState(usable[0]?.id ?? '');
  const [title, setTitle] = React.useState('');
  const [note, setNote] = React.useState('');
  const [start, setStart] = React.useState(today());
  const [end, setEnd] = React.useState(today());
  const [times, setTimes] = React.useState('');
  const act = useAction();
  const choices = (rxs ?? [])
    .filter((r) => r.status === 'issued')
    .flatMap((r) =>
      r.items.map((m, i) => ({ key: `${r.id}:${i}`, baby: r.baby_id, label: `${r.baby_name}: ${m.medicine}, ${m.dosage}, ${m.frequency} (${r.rx_no})` })),
    );
  const add = () =>
    act.run(async () => {
      const list = times
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      if (!list.length || list.some((t) => !isTime(t))) throw new Error('Use 24-hour times separated by commas, for example 08:00, 20:00.');
      if (!isDate(start) || !isDate(end)) throw new Error('Write the days as YYYY-MM-DD.');
      if (end < start) throw new Error('The last day must be on or after the first day.');
      const json: Record<string, unknown> = { kind, times: list, start_date: start, end_date: end };
      if (kind === 'medication') {
        const c = choices.find((x) => x.key === choice);
        if (!c) throw new Error('Choose the medicine.');
        const [rx, i] = c.key.split(':');
        Object.assign(json, { prescription_id: rx, item: Number(i), baby_id: c.baby });
      } else Object.assign(json, { baby_id: baby, title, note });
      await api('/reminders', { json });
      setTimes('');
      setTitle('');
      setNote('');
      reload();
    }, 'Reminder set.');
  return (
    <>
      <Panel title="New reminder" note="A medicine reminder copies its wording from an issued prescription. You set the times.">
        <Choice label="Type" value={kind} options={KINDS} onChange={setKind} />
        {kind === 'medication' ? (
          choices.length ? (
            <Choice label="Medicine" value={choice} options={choices.map((c) => [c.key, c.label] as [string, string])} onChange={setChoice} />
          ) : (
            <Muted>Issue a prescription first. Medicine reminders come only from issued prescriptions.</Muted>
          )
        ) : (
          <>
            <BabyChoice babies={usable} value={baby} onChange={setBaby} />
            <TextField label="Title" value={title} onChangeText={setTitle} error={act.fields.title} />
            <TextField label="Note (optional)" value={note} onChangeText={setNote} />
          </>
        )}
        <TextField label="First day" placeholder="YYYY-MM-DD" value={start} onChangeText={setStart} />
        <TextField label="Last day" placeholder="YYYY-MM-DD" value={end} onChangeText={setEnd} />
        <TextField label="Times each day" placeholder="08:00, 20:00" hint="24-hour times, separated by commas" value={times} onChangeText={setTimes} />
        <Feedback act={act} />
        <Button label="Set reminder" loading={act.busy} disabled={kind === 'medication' && !choices.length} onPress={add} />
      </Panel>
      <Panel title="Reminders">
        {!reminders ? (
          <LoadingState />
        ) : !reminders.length ? (
          <Muted>None yet.</Muted>
        ) : (
          reminders.map((r) => (
            <Row
              key={r.id}
              title={r.title}
              avatar={r.baby_name}
              lines={[
                `${r.baby_name}, ${r.times.join(', ')}, ${day(r.start_date)} to ${day(r.end_date)}`,
                `${r.events.filter((e) => e.done_at).length} of ${r.events.length} recent reminders marked as done`,
              ]}
              badge={{ label: r.active ? 'Active' : 'Stopped', tone: r.active ? 'success' : 'neutral' }}
            >
              {r.active ? (
                <Button
                  label="Stop"
                  variant="secondary"
                  size="sm"
                  fullWidth={false}
                  onPress={() =>
                    act.run(async () => {
                      await api(`/reminders/${r.id}/stop`, { method: 'POST' });
                      reload();
                    }, 'Reminder stopped.')
                  }
                />
              ) : null}
            </Row>
          ))
        )}
      </Panel>
    </>
  );
}

type Tab = 'alerts' | 'prescriptions' | 'reminders';

export function DoctorCare({ first }: { first?: string }) {
  const [babies] = useBabies();
  const [tab, setTab] = React.useState<Tab>(first === 'prescriptions' || first === 'reminders' ? first : 'alerts');
  const usable = (babies ?? []).filter((b) => b.parent_id && b.link?.status === 'active');
  if (!babies) return <LoadingState />;
  if (!usable.length) {
    return (
      <NoticeBox title="No linked parents yet" tone="info">
        Alerts, prescriptions and reminders need a baby whose parent is linked to you. Accept a parent&apos;s request on the Patients tab first.
      </NoticeBox>
    );
  }
  return (
    <View style={styles.gap}>
      <Segments
        value={tab}
        onChange={setTab}
        options={[
          ['alerts', 'Alerts'],
          ['prescriptions', 'Prescriptions'],
          ['reminders', 'Reminders'],
        ]}
      />
      {tab === 'alerts' ? <Alerts usable={usable} /> : null}
      {tab === 'prescriptions' ? <Prescriptions usable={usable} /> : null}
      {tab === 'reminders' ? <Reminders usable={usable} /> : null}
      <Button label="Go to patients" variant="ghost" onPress={() => router.push('/patients')} />
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing.md },
  full: { width: '100%', gap: spacing.sm },
  medicine: { gap: spacing.sm, paddingVertical: spacing.sm },
});
