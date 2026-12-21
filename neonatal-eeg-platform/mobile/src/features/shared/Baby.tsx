/**
 * A baby's record: the add/edit form, and the tabbed record that the parent and
 * the assigned doctor both see (details, EEG, reports, care notes, prescriptions).
 */

import { router } from 'expo-router';
import * as React from 'react';
import { StyleSheet, View } from 'react-native';

import { api, openServerFile } from '@/api/client';
import { useAuth } from '@/auth/AuthProvider';
import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Inputs';
import { Actions, Avatar, Choice, Facts, Feedback, Muted, Panel, PhoneField, Row, Segments, Tick } from '@/components/Kit';
import { ErrorState, LoadingState } from '@/components/States';
import { at, clock, day, isDate, today, useAction, useApi } from '@/lib/server';
import { spacing } from '@/theme/tokens';
import type { Baby, DocumentRow, History } from '../types';
import { REPORT_LABEL } from './Records';

export const APPOINTMENT_KIND: Record<string, string> = {
  clinic: 'Clinic visit',
  video: 'Video consultation',
  eeg: 'EEG recording',
  follow_up: 'Follow-up',
};
export const APPOINTMENT_STATUS: Record<string, [string, 'warning' | 'success' | 'danger' | 'neutral']> = {
  requested: ['Pending', 'warning'],
  scheduled: ['Confirmed', 'success'],
  declined: ['Declined', 'danger'],
  cancelled: ['Cancelled', 'neutral'],
  completed: ['Completed', 'success'],
};

export function useBabies(everyMs = 30000) {
  return useApi<Baby[]>('/babies', everyMs);
}

const TEXT_FIELDS: [keyof Baby, string][] = [
  ['hospital_name', 'Hospital'],
  ['hospital_unit', 'Unit'],
  ['emergency_contact_name', 'Emergency contact name'],
];
const AREAS: [keyof Baby, string][] = [
  ['allergies', 'Known allergies'],
  ['current_medications', 'Current medicines'],
  ['medical_history', 'Medical history'],
  ['pregnancy_birth_notes', 'Pregnancy or birth notes'],
];
const NUMBERS: [keyof Baby, string][] = [
  ['gestational_age_weeks', 'Weeks of pregnancy at birth'],
  ['gestational_age_days', 'Extra days (0 to 6)'],
  ['birth_weight_kg', 'Birth weight in kg'],
  ['birth_length_cm', 'Length in cm'],
  ['head_circumference_cm', 'Head circumference in cm'],
];
const pairs = (list: string[]): [string, string][] => list.map((v) => [v, v]);

/** Add a baby (no `baby`) or edit one. A doctor may leave more fields empty than a parent. */
export function BabyForm({ baby, onSaved }: { baby?: Baby | null; onSaved: (b: Baby) => void }) {
  const { session } = useAuth();
  const must = session?.role === 'parent';
  const [v, setV] = React.useState<Record<string, string>>(() => {
    const start: Record<string, string> = {};
    if (baby) Object.entries(baby).forEach(([k, x]) => (start[k] = x === null || x === undefined ? '' : String(x)));
    return start;
  });
  const [phone, setPhone] = React.useState('');
  const act = useAction();
  const set = (k: string) => (x: string) => setV((old) => ({ ...old, [k]: x }));
  const text = (k: keyof Baby, label: string, multiline = false) => (
    <TextField key={k} label={label} value={v[k] ?? ''} onChangeText={set(k)} multiline={multiline} error={act.fields[k]} />
  );

  const save = () =>
    act.run(async () => {
      if (!v.full_name?.trim()) throw new Error("Enter the baby's name.");
      if (v.date_of_birth && !isDate(v.date_of_birth)) throw new Error('Write the date of birth as YYYY-MM-DD, for example 2026-12-01.');
      if (must && (!v.date_of_birth || !v.sex || !v.parent_relationship)) {
        throw new Error('Fill in the date of birth, the gender and your relationship to the baby.');
      }
      const json: Record<string, unknown> = {};
      [
        'full_name', 'date_of_birth', 'sex', 'blood_group', 'birth_type', 'birth_status', 'hospital_name', 'hospital_unit',
        'parent_relationship', 'emergency_contact_name', 'allergies', 'current_medications', 'medical_history', 'pregnancy_birth_notes',
      ].forEach((k) => (json[k] = (v[k] ?? '').trim()));
      if (!json.date_of_birth) json.date_of_birth = null;
      json.emergency_contact_phone = phone;
      NUMBERS.forEach(([k]) => (json[k] = v[k as string]?.trim() ? Number(v[k as string]) : null));
      const saved = await api<Baby>(baby ? `/babies/${baby.id}` : '/babies', { method: baby ? 'PUT' : 'POST', json });
      onSaved(saved);
    }, baby ? 'Changes saved.' : 'Baby added.');

  return (
    <View style={styles.gap}>
      <Panel title="Basic details" note="The circle with the first letter is made automatically. No photo is needed.">
        {text('full_name', 'Baby name')}
        <TextField
          label="Date of birth"
          placeholder="YYYY-MM-DD"
          value={v.date_of_birth ?? ''}
          onChangeText={set('date_of_birth')}
          hint={`For example ${today()}`}
          error={act.fields.date_of_birth}
        />
        <Choice label="Gender" value={v.sex ?? ''} options={pairs(['Female', 'Male', 'Intersex', 'Prefer not to say'])} onChange={set('sex')} />
        <Choice
          label={must ? 'Your relationship to the baby' : "Parent's relationship to the baby"}
          value={v.parent_relationship ?? ''}
          options={pairs(['Mother', 'Father', 'Guardian', 'Other caregiver'])}
          onChange={set('parent_relationship')}
        />
        <Choice label="Blood group" value={v.blood_group ?? ''} options={pairs(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'])} onChange={set('blood_group')} />
      </Panel>
      <Panel title="Birth">
        {NUMBERS.map(([k, label]) => (
          <TextField key={k} label={label} value={v[k] ?? ''} onChangeText={set(k)} keyboardType="decimal-pad" error={act.fields[k]} />
        ))}
        <Choice label="Birth type" value={v.birth_type ?? ''} options={pairs(['Vaginal delivery', 'Caesarean section', 'Assisted delivery'])} onChange={set('birth_type')} />
        <Choice label="After birth" value={v.birth_status ?? ''} options={pairs(['Stayed with mother', 'Special care nursery', 'NICU admission'])} onChange={set('birth_status')} />
      </Panel>
      <Panel title="Hospital and emergency contact">
        {TEXT_FIELDS.map(([k, label]) => text(k, label))}
        <PhoneField label="Emergency contact phone" initial={baby?.emergency_contact_phone ?? ''} onChange={setPhone} error={act.fields.emergency_contact_phone} />
      </Panel>
      <Panel title="Health information">{AREAS.map(([k, label]) => text(k, label, true))}</Panel>
      <Feedback act={act} />
      <Button label={baby ? 'Save changes' : 'Add baby'} icon="checkmark-outline" loading={act.busy} onPress={save} />
    </View>
  );
}

function NoteForm({ id, onSaved }: { id: string; onSaved: () => void }) {
  const [text, setText] = React.useState('');
  const [follow, setFollow] = React.useState('');
  const [shared, setShared] = React.useState(false);
  const act = useAction();
  return (
    <View style={styles.gap}>
      <TextField label="Care note" value={text} onChangeText={setText} multiline error={act.fields.text} />
      <TextField label="Follow-up date (optional)" placeholder="YYYY-MM-DD" value={follow} onChangeText={setFollow} error={act.fields.follow_up_date} />
      <Tick checked={shared} onChange={setShared}>Share this note with the parent. Leave it empty to keep the note private.</Tick>
      <Feedback act={act} />
      <Button
        label="Save note"
        variant="secondary"
        loading={act.busy}
        onPress={() =>
          act.run(async () => {
            if (follow && !isDate(follow)) throw new Error('Write the follow-up date as YYYY-MM-DD.');
            await api(`/babies/${id}/notes`, { json: { text, shared, follow_up_date: follow || null } });
            setText('');
            setFollow('');
            setShared(false);
            onSaved();
          }, 'Care note saved.')
        }
      />
    </View>
  );
}

type Tab = 'details' | 'eeg' | 'reports' | 'care' | 'prescriptions';

/** One baby's record, the same for the parent and the assigned doctor. */
export function BabyRecord({
  baby,
  actions,
  extra,
}: {
  baby: Baby;
  actions?: React.ReactNode;
  extra?: React.ReactNode;
}) {
  const { session } = useAuth();
  const doctor = session?.role === 'doctor';
  const [history, error, reload] = useApi<History>(`/babies/${baby.id}/history`, 30000);
  const [docs] = useApi<DocumentRow[]>('/documents');
  const [tab, setTab] = React.useState<Tab>('details');
  const act = useAction();
  const b = baby;
  const own = (docs ?? []).filter((d) => d.baby_id === b.id);
  const facts: [string, string | null | undefined][] = [
    ['Date of birth', day(b.date_of_birth)],
    ['Gender', b.sex],
    ['Parent', b.parent_name && `${b.parent_name}${b.parent_relationship ? `, ${b.parent_relationship.toLowerCase()}` : ''}`],
    ['Doctor', b.link?.status === 'active' ? b.link.doctor_name : b.link ? `Waiting for ${b.link.doctor_name}` : 'Not connected'],
    ['Blood group', b.blood_group],
    ['Gestational age at birth', b.gestational_age_weeks ? `${b.gestational_age_weeks} weeks ${b.gestational_age_days || 0} days` : ''],
    ['Birth weight', b.birth_weight_kg ? `${b.birth_weight_kg} kg` : ''],
    ['Length', b.birth_length_cm ? `${b.birth_length_cm} cm` : ''],
    ['Head circumference', b.head_circumference_cm ? `${b.head_circumference_cm} cm` : ''],
    ['Birth type', b.birth_type],
    ['After birth', b.birth_status],
    ['Hospital', [b.hospital_name, b.hospital_unit].filter(Boolean).join(', ')],
    ['Emergency contact', [b.emergency_contact_name, b.emergency_contact_phone].filter(Boolean).join(', ')],
    ['Allergies', b.allergies],
    ['Current medicines', b.current_medications],
    ['Medical history', b.medical_history],
    ['Pregnancy and birth', b.pregnancy_birth_notes],
  ];
  const list = <T,>(rows: T[] | undefined, empty: string, show: (r: T) => React.ReactNode) =>
    !history ? (
      error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />
    ) : !rows?.length ? (
      <Muted>{empty}</Muted>
    ) : (
      <View style={styles.gap}>{rows.map(show)}</View>
    );

  return (
    <View style={styles.gap}>
      <Panel>
        <View style={styles.person}>
          <Avatar name={b.full_name} size={64} />
          <View style={styles.flex}>
            <AppText variant="h2">{b.full_name}</AppText>
            <Muted>
              Patient ID {b.patient_id}. Born {day(b.date_of_birth) || 'date not given'}.
            </Muted>
            <AppText variant="caption" tone="faint">
              Entered by the {b.entered_by}, not checked against hospital records.
            </AppText>
          </View>
        </View>
        {actions ? <Actions>{actions}</Actions> : null}
      </Panel>
      <Segments<Tab>
        value={tab}
        onChange={setTab}
        options={[
          ['details', 'Details'],
          ['eeg', 'EEG'],
          ['reports', 'Reports'],
          ['care', 'Care notes'],
          ['prescriptions', 'Prescriptions'],
        ]}
      />
      {tab === 'details' ? (
        <>
          {extra}
          <Panel title="Birth details and medical history">
            <Facts rows={facts} />
          </Panel>
          {own.length ? (
            <Panel title={doctor ? 'Documents from the parent' : 'Your documents'}>
              <Feedback act={act} />
              {own.map((d) => (
                <Row key={d.id} title={d.title || d.filename} lines={[at(d.created_at)]}>
                  <Button
                    label="Open"
                    variant="secondary"
                    size="sm"
                    fullWidth={false}
                    onPress={() => act.run(() => openServerFile(`/documents/${d.id}/download`, d.filename, d.content_type))}
                  />
                </Row>
              ))}
            </Panel>
          ) : null}
        </>
      ) : null}
      {tab === 'eeg' ? (
        <Panel
          title="EEG recording history"
          right={doctor ? <Button label="Upload" size="sm" fullWidth={false} onPress={() => router.push({ pathname: '/eeg', params: { patientId: b.id } })} /> : null}
        >
          {list(history?.recordings, 'No EEG recordings yet.', (r) => (
            <Row
              key={r.id}
              title={r.filename}
              lines={[`${clock(r.duration_seconds)} long, added ${at(r.created_at)}`]}
              onPress={doctor ? () => router.push({ pathname: '/analysis', params: { recordingId: r.id } }) : undefined}
            />
          ))}
        </Panel>
      ) : null}
      {tab === 'reports' ? (
        <Panel title="Report history">
          {list(history?.reports, 'No reports yet.', (r) => (
            <Row
              key={r.id}
              title={`${r.report_no}, version ${r.version}`}
              lines={[`${r.doctor_name}, ${at(r.approved_at || r.created_at)}`]}
              badge={{ label: REPORT_LABEL[r.status]?.[0] ?? r.status, tone: REPORT_LABEL[r.status]?.[1] }}
              onPress={() => router.push((doctor ? `/reports/${r.id}` : `/family-reports/${r.id}`) as never)}
            />
          ))}
        </Panel>
      ) : null}
      {tab === 'care' ? (
        <>
          <Panel title="Care notes" note={doctor ? 'Private notes are visible only to the assigned doctor.' : 'Notes your doctor has shared with you.'}>
            {list(history?.notes, 'No care notes yet.', (n) => (
              <Row
                key={n.id}
                title={`${n.doctor_name}, ${at(n.created_at)}`}
                lines={[n.text, n.follow_up_date && `Follow-up: ${day(n.follow_up_date)}`]}
                badge={doctor ? { label: n.shared ? 'Shared' : 'Private', tone: n.shared ? 'success' : 'neutral' } : undefined}
              />
            ))}
            {doctor ? <NoteForm id={b.id} onSaved={reload} /> : null}
          </Panel>
          <Panel title="Follow-up and appointment history">
            {list(history?.appointments, 'No appointments yet.', (a) => (
              <Row
                key={a.id}
                title={APPOINTMENT_KIND[a.kind] ?? a.kind}
                lines={[`${at(a.starts_at)}, ${a.doctor_name}`]}
                badge={{ label: APPOINTMENT_STATUS[a.status]?.[0] ?? a.status, tone: APPOINTMENT_STATUS[a.status]?.[1] }}
              />
            ))}
          </Panel>
        </>
      ) : null}
      {tab === 'prescriptions' ? (
        <Panel title="Prescription history">
          {list(history?.prescriptions, 'No prescriptions yet.', (r) => (
            <Row
              key={r.id}
              title={r.rx_no}
              lines={[`${r.doctor_name}, ${at(r.issued_at || r.created_at)}`]}
              badge={{
                label: { issued: 'Active', draft: 'Draft', cancelled: 'Cancelled', replaced: 'Replaced' }[r.status] ?? r.status,
                tone: r.status === 'issued' ? 'success' : r.status === 'draft' ? 'warning' : r.status === 'cancelled' ? 'danger' : 'neutral',
              }}
              onPress={() => router.push((doctor ? '/care?tab=prescriptions' : '/prescriptions') as never)}
            />
          ))}
        </Panel>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing.md },
  flex: { flex: 1, gap: 2 },
  person: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
});
