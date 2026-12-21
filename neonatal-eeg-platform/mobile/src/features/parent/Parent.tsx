/**
 * Everything a parent does: the overview, babies and choosing a doctor, reports
 * and documents, alerts, prescriptions, reminders and the word assistant.
 */

import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import * as React from 'react';
import { StyleSheet, View } from 'react-native';

import { api, openServerFile, PickedFile, postForm } from '@/api/client';
import { AppText } from '@/components/AppText';
import { NoticeBox } from '@/components/Banner';
import { Button } from '@/components/Button';
import { StatCard } from '@/components/Card';
import { SearchInput, TextField } from '@/components/Inputs';
import { Actions, Avatar, Choice, Feedback, Muted, Panel, Row, Tick } from '@/components/Kit';
import { ErrorState, LoadingState } from '@/components/States';
import { ask, at, day, useAction, useApi } from '@/lib/server';
import { spacing } from '@/theme/tokens';
import { BabyForm, BabyRecord, useBabies } from '../shared/Baby';
import { PrescriptionCard, ReportBody } from '../shared/Records';
import type { Alert, Baby, Conversation, DocumentRow, Notifications, Prescription, Reminder, Report, ReportRow } from '../types';

/** With several babies, the parent can look at one of them everywhere. */
const PickContext = React.createContext<{ babyId: string; pick: (id: string) => void }>({ babyId: '', pick: () => undefined });
export function PickProvider({ children }: { children: React.ReactNode }) {
  const [babyId, pick] = React.useState('');
  const value = React.useMemo(() => ({ babyId, pick }), [babyId]);
  return <PickContext.Provider value={value}>{children}</PickContext.Provider>;
}
function useBaby() {
  return React.useContext(PickContext);
}
const forBaby = <T extends { baby_id: string }>(rows: T[] | null, id: string) => (rows ?? []).filter((r) => !id || r.baby_id === id);

function BabyPicker() {
  const [babies] = useBabies();
  const { babyId, pick } = useBaby();
  if (!babies || babies.length < 2) return null;
  return (
    <Choice
      label="Show information for"
      value={babyId || 'all'}
      options={[['all', 'All babies'], ...babies.map((b) => [b.id, b.full_name] as [string, string])]}
      onChange={(v) => pick(v === 'all' ? '' : v)}
    />
  );
}

export function ParentHome() {
  const [babies, error, reload] = useBabies();
  const [notes] = useApi<Notifications>('/notifications', 15000);
  const [chats] = useApi<Conversation[]>('/conversations', 15000);
  const [reminders] = useApi<Reminder[]>('/reminders', 30000);
  const { babyId } = useBaby();
  if (!babies) return error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />;
  if (!babies.length) {
    return (
      <Panel title="Welcome">
        <AppText variant="body">1. Add your baby with the birth details you know.</AppText>
        <AppText variant="body">2. Choose a doctor and give permission.</AppText>
        <AppText variant="body">3. Stay in touch: reports, messages and appointments appear here.</AppText>
        <Button label="Add your baby" icon="add-outline" onPress={() => router.push('/baby-form' as never)} />
      </Panel>
    );
  }
  const unread = forBaby(chats, babyId).reduce((n, c) => n + c.unread, 0);
  const due = forBaby(reminders, babyId).flatMap((r) => r.events.filter((e) => !e.done_at)).length;
  return (
    <View style={styles.gap}>
      <BabyPicker />
      {notes?.urgent?.map((n) => (
        <Row key={n.id} title={`Urgent alert from ${n.doctor_name}`} lines={[n.reason, at(n.created_at)]} highlight="danger">
          <Button label="Read it now" variant="danger" size="sm" fullWidth={false} onPress={() => router.push('/alerts' as never)} />
        </Row>
      ))}
      {babies
        .filter((b) => !babyId || b.id === babyId)
        .map((b) => (
          <Panel
            key={b.id}
            title={b.full_name}
            note={`Born ${day(b.date_of_birth) || 'date not given'}`}
            right={<Avatar name={b.full_name} size={44} />}
          >
            <Row
              title="Doctor"
              lines={[b.link?.status === 'active' ? b.link.doctor_name : b.link ? `Request sent to ${b.link.doctor_name}` : 'Choose a doctor']}
              onPress={() => router.push(`/babies/${b.id}` as never)}
            />
            <Row title="EEG recording" lines={[b.recording_status]} onPress={() => router.push(`/babies/${b.id}` as never)} />
            <Row
              title="Latest report"
              lines={[b.latest_report ? `Approved ${at(b.latest_report.approved_at)}` : 'None yet']}
              onPress={() => router.push((b.latest_report ? `/family-reports/${b.latest_report.id}` : '/family-reports') as never)}
            />
            <Row
              title="Next appointment"
              lines={[b.next_appointment ? at(b.next_appointment.starts_at) : 'None']}
              onPress={() => router.push('/appointments' as never)}
            />
          </Panel>
        ))}
      <View style={styles.tiles}>
        <StatCard icon="chatbubbles-outline" label="Unread messages" value={String(unread)} onPress={() => router.push('/inbox' as never)} style={styles.tile} />
        <StatCard icon="alarm-outline" label="Reminders due" value={String(due)} onPress={() => router.push('/reminders' as never)} style={styles.tile} />
      </View>
      <Panel title="Latest activity" right={<Button label="See all" variant="ghost" size="sm" fullWidth={false} onPress={() => router.push('/notifications' as never)} />}>
        {!notes ? (
          <LoadingState />
        ) : !notes.items.length ? (
          <Muted>Nothing yet.</Muted>
        ) : (
          notes.items
            .filter((n) => !babyId || n.baby_id === babyId)
            .slice(0, 5)
            .map((n) => <Row key={n.id} title={n.title} lines={[n.body, at(n.created_at)]} />)
        )}
      </Panel>
    </View>
  );
}

export function BabyList() {
  const [babies, error, reload] = useBabies();
  if (!babies) return error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />;
  return (
    <View style={styles.gap}>
      <Button label="Add a baby" icon="add-outline" onPress={() => router.push('/baby-form' as never)} />
      {!babies.length ? <Muted>No babies added yet. Add your baby&apos;s details, then connect with a doctor.</Muted> : null}
      {babies.map((b) => (
        <Row
          key={b.id}
          title={b.full_name}
          avatar={b.full_name}
          lines={[`Born ${day(b.date_of_birth) || 'date not given'}`, b.patient_id]}
          badge={{
            label: b.link?.status === 'active' ? b.link.doctor_name : b.link ? 'Request sent' : 'No doctor yet',
            tone: b.link?.status === 'active' ? 'success' : 'warning',
          }}
          onPress={() => router.push(`/babies/${b.id}` as never)}
        />
      ))}
    </View>
  );
}

function FindDoctor({ baby, onSent }: { baby: Baby; onSent: () => void }) {
  const [doctors, error, reload] = useApi<{ id: string; name: string; specialty?: string; clinic_name?: string }[]>('/doctors');
  const [doctor, setDoctor] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [consent, setConsent] = React.useState(false);
  const act = useAction();
  return (
    <Panel title="Connect with a doctor" note="The doctor sees the record only after accepting your request.">
      {!doctors ? (
        error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />
      ) : !doctors.length ? (
        <Muted>
          No doctor has joined yet. Your account works without one. You can add babies and upload documents now. You will get a notification when a
          doctor joins.
        </Muted>
      ) : (
        <>
          <Choice
            label="Doctor"
            value={doctor}
            options={doctors.map((d) => [d.id, [d.name, d.specialty, d.clinic_name].filter(Boolean).join(', ')] as [string, string])}
            onChange={setDoctor}
          />
          <TextField label="Reason (optional)" value={reason} onChangeText={setReason} multiline maxLength={600} />
          <Tick checked={consent} onChange={setConsent}>
            I allow this doctor to see this baby&apos;s details, documents and EEG records. I can end this at any time.
          </Tick>
          <Feedback act={act} />
          <Button
            label="Send request"
            loading={act.busy}
            onPress={() =>
              act.run(async () => {
                if (!doctor) throw new Error('Choose a doctor.');
                if (!consent) throw new Error('Your permission is needed before a doctor can see the record.');
                await api(`/babies/${baby.id}/request-doctor`, { json: { doctor_id: doctor, reason, consent } });
                onSent();
              }, 'Request sent.')
            }
          />
        </>
      )}
    </Panel>
  );
}

export function ParentBaby({ id }: { id: string }) {
  const [babies, error, reload] = useBabies();
  const [editing, setEditing] = React.useState(false);
  const act = useAction();
  const b = babies?.find((x) => x.id === id);
  if (!babies) return error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />;
  if (!b) return <ErrorState title="Baby not found" description="Go back to the list." />;
  if (editing) {
    return (
      <View style={styles.gap}>
        <Button label="Cancel" variant="secondary" onPress={() => setEditing(false)} />
        <BabyForm
          baby={b}
          onSaved={() => {
            setEditing(false);
            reload();
          }}
        />
      </View>
    );
  }
  const end = async () => {
    const requested = b.link?.status === 'requested';
    if (
      !(await ask(
        requested ? 'Withdraw this request?' : `End ${b.link?.doctor_name}'s access?`,
        requested
          ? 'You can send a new request afterwards.'
          : 'The doctor can no longer open this record, and open appointments are cancelled. Your own records stay.',
        requested ? 'Withdraw request' : 'End access',
        true,
      ))
    )
      return;
    act.run(async () => {
      await api(`/babies/${b.id}/end-link`, { method: 'POST' });
      reload();
    }, 'Done.');
  };
  return (
    <View style={styles.gap}>
      <Feedback act={act} />
      <BabyRecord
        baby={b}
        extra={!b.link ? <FindDoctor baby={b} onSent={reload} /> : null}
        actions={
          <>
            <Button label="Edit details" variant="secondary" size="sm" fullWidth={false} onPress={() => setEditing(true)} />
            {b.link ? (
              <Button
                label={b.link.status === 'requested' ? 'Withdraw request' : 'End doctor access'}
                variant="danger"
                size="sm"
                fullWidth={false}
                disabled={act.busy}
                onPress={end}
              />
            ) : null}
          </>
        }
      />
    </View>
  );
}

export function FamilyReports() {
  const [babies] = useBabies();
  const [rows, error, reload] = useApi<ReportRow[]>('/reports', 30000);
  const [docs, , reloadDocs] = useApi<DocumentRow[]>('/documents');
  const { babyId } = useBaby();
  const [query, setQuery] = React.useState('');
  const [docBaby, setDocBaby] = React.useState('');
  const [title, setTitle] = React.useState('');
  const [file, setFile] = React.useState<PickedFile | null>(null);
  const act = useAction();
  const mine = forBaby(rows, babyId).filter((r) => `${r.baby_name} ${r.report_no} ${r.doctor_name}`.toLowerCase().includes(query.trim().toLowerCase()));
  const kept = forBaby(docs, babyId);
  const pick = async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], copyToCacheDirectory: true });
    const asset = !result.canceled ? result.assets[0] : null;
    if (asset) setFile({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType, webFile: asset.file });
  };
  return (
    <View style={styles.gap}>
      <BabyPicker />
      <Panel title="Reports from your doctor" note="Only reports that a doctor has approved appear here.">
        <SearchInput value={query} onChangeText={setQuery} placeholder="Search reports" />
        {!rows ? (
          error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />
        ) : !mine.length ? (
          <Muted>No reports yet. You will be notified when your doctor shares one.</Muted>
        ) : (
          mine.map((r) => (
            <Row
              key={r.id}
              title={`${r.baby_name}, ${r.report_no}`}
              avatar={r.baby_name}
              lines={[`Version ${r.version}, ${r.doctor_name}, ${at(r.approved_at)}`]}
              badge={{ label: r.status === 'approved' ? 'Current' : 'Older version', tone: r.status === 'approved' ? 'success' : 'neutral' }}
              onPress={() => router.push(`/family-reports/${r.id}` as never)}
            />
          ))
        )}
      </Panel>
      <Panel title="Your own documents" note="Keep copies of earlier reports here. Your baby's connected doctor can see them.">
        <Feedback act={act} />
        {kept.map((d) => (
          <Row key={d.id} title={d.title || d.filename} avatar={d.baby_name} lines={[`${d.baby_name}, ${at(d.created_at)}`]}>
            <Button
              label="Open"
              variant="secondary"
              size="sm"
              fullWidth={false}
              onPress={() => act.run(() => openServerFile(`/documents/${d.id}/download`, d.filename, d.content_type))}
            />
          </Row>
        ))}
        {babies?.length ? (
          <>
            <Choice label="Baby" value={docBaby || babies[0].id} options={babies.map((b) => [b.id, b.full_name] as [string, string])} onChange={setDocBaby} />
            <TextField label="Title (optional)" value={title} onChangeText={setTitle} maxLength={180} />
            <Actions>
              <Button label={file ? `Chosen: ${file.name}` : 'Choose PDF or picture'} icon="attach-outline" variant="secondary" size="sm" fullWidth={false} onPress={pick} />
              <Button
                label="Upload"
                size="sm"
                fullWidth={false}
                loading={act.busy}
                onPress={() =>
                  act.run(async () => {
                    if (!file) throw new Error('Choose a PDF or picture first (up to 10 MB).');
                    await postForm('/documents', { baby_id: docBaby || babies[0].id, title }, file);
                    setFile(null);
                    setTitle('');
                    reloadDocs();
                  }, 'Document uploaded.')
                }
              />
            </Actions>
          </>
        ) : (
          <Muted>Add your baby first.</Muted>
        )}
      </Panel>
    </View>
  );
}

export function FamilyReport({ id }: { id: string }) {
  const [report, error, reload] = useApi<Report>(`/reports/${id}`);
  const act = useAction();
  if (!report) return error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />;
  return (
    <View style={styles.gap}>
      <Muted>
        {report.report_no}, version {report.version}, from {report.doctor_name}
      </Muted>
      {report.status === 'superseded' ? <NoticeBox tone="warning">A newer version of this report has replaced this one.</NoticeBox> : null}
      <Feedback act={act} />
      <Actions>
        <Button
          label="Open PDF"
          icon="document-outline"
          size="sm"
          fullWidth={false}
          loading={act.busy}
          onPress={() => act.run(() => openServerFile(`/reports/${report.id}/pdf`, `${report.report_no}_v${report.version}.pdf`))}
        />
        {report.status === 'approved' ? (
          <Button
            label="Explain this report"
            variant="secondary"
            size="sm"
            fullWidth={false}
            onPress={() => router.push({ pathname: '/assistant', params: { reportId: report.id } } as never)}
          />
        ) : null}
        <Button label="Ask the doctor" variant="secondary" size="sm" fullWidth={false} onPress={() => router.push('/inbox' as never)} />
      </Actions>
      <Panel>
        <ReportBody report={report} />
      </Panel>
    </View>
  );
}

export function ParentAlerts() {
  const [alerts, error, reload] = useApi<Alert[]>('/alerts', 20000);
  const { babyId } = useBaby();
  const act = useAction();
  const mine = forBaby(alerts, babyId);
  return (
    <View style={styles.gap}>
      <BabyPicker />
      <Feedback act={act} />
      {!alerts ? (
        error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />
      ) : !mine.length ? (
        <Muted>No alerts. Messages that need your attention will appear here.</Muted>
      ) : (
        mine.map((a) => (
          <Row
            key={a.id}
            title={a.reason}
            avatar={a.baby_name}
            lines={[`${a.doctor_name}, about ${a.baby_name}, ${at(a.created_at)}`, a.instructions]}
            badge={{
              label: { urgent: 'Urgent', important: 'Important', normal: 'Normal' }[a.priority] ?? a.priority,
              tone: a.priority === 'urgent' ? 'danger' : a.priority === 'important' ? 'warning' : 'neutral',
            }}
            highlight={a.priority === 'urgent' && !a.acknowledged_at ? 'danger' : undefined}
          >
            {a.acknowledged_at ? (
              <Muted>You confirmed this on {at(a.acknowledged_at)}.</Muted>
            ) : (
              <Button
                label="I have read this"
                size="sm"
                fullWidth={false}
                disabled={act.busy}
                onPress={() =>
                  act.run(async () => {
                    await api(`/alerts/${a.id}/acknowledge`, { method: 'POST' });
                    reload();
                  }, 'Your doctor can now see that you read this.')
                }
              />
            )}
          </Row>
        ))
      )}
    </View>
  );
}

export function ParentPrescriptions() {
  const [rows, error, reload] = useApi<Prescription[]>('/prescriptions', 20000);
  const { babyId } = useBaby();
  const act = useAction();
  const mine = forBaby(rows, babyId);
  const active = mine.filter((r) => r.status === 'issued');
  const old = mine.filter((r) => r.status !== 'issued');
  return (
    <View style={styles.gap}>
      <BabyPicker />
      <Feedback act={act} />
      <Panel title="Active prescriptions" note="Only your doctor can change a prescription.">
        {!rows ? (
          error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />
        ) : !active.length ? (
          <Muted>No active prescriptions.</Muted>
        ) : (
          active.map((r) => (
            <PrescriptionCard key={r.id} rx={r}>
              {!r.received_at ? (
                <Button
                  label="I received this"
                  size="sm"
                  fullWidth={false}
                  disabled={act.busy}
                  onPress={() =>
                    act.run(async () => {
                      await api(`/prescriptions/${r.id}/received`, { method: 'POST' });
                      reload();
                    }, 'Receipt confirmed.')
                  }
                />
              ) : null}
            </PrescriptionCard>
          ))
        )}
      </Panel>
      {old.length ? (
        <Panel title="Previous prescriptions">
          {old.map((r) => (
            <PrescriptionCard key={r.id} rx={r} />
          ))}
        </Panel>
      ) : null}
    </View>
  );
}

export function ParentReminders() {
  const [rows, error, reload] = useApi<Reminder[]>('/reminders', 20000);
  const { babyId } = useBaby();
  const act = useAction();
  const mine = forBaby(rows, babyId);
  const events = mine.flatMap((r) => r.events.map((e) => ({ ...e, r })));
  const due = events.filter((e) => !e.done_at);
  const done = events.filter((e) => e.done_at).sort((a, b) => (a.due_at < b.due_at ? 1 : -1));
  return (
    <View style={styles.gap}>
      <BabyPicker />
      <Feedback act={act} />
      <Panel title="Due now" note="A medicine reminder comes only from a prescription your doctor has approved. Always follow the prescription itself.">
        {!rows ? (
          error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />
        ) : !due.length ? (
          <Muted>Nothing is due now.</Muted>
        ) : (
          due.map((e) => (
            <Row
              key={e.id}
              title={e.r.title}
              avatar={e.r.baby_name}
              lines={[`${e.r.baby_name}, due ${at(e.due_at)}`, e.r.note, !e.r.active && 'This plan was stopped. Ask your doctor before following it.']}
            >
              <Button
                label="Mark as done"
                size="sm"
                fullWidth={false}
                disabled={act.busy}
                onPress={() =>
                  act.run(async () => {
                    await api(`/reminder-events/${e.id}/done`, { method: 'POST' });
                    reload();
                  }, 'Marked as done.')
                }
              />
            </Row>
          ))
        )}
      </Panel>
      <Panel title="Reminder plans">
        {!mine.length ? (
          <Muted>Your doctor has not set any reminders.</Muted>
        ) : (
          mine.map((r) => (
            <Row
              key={r.id}
              title={r.title}
              avatar={r.baby_name}
              lines={[`${r.times.join(', ')} each day, ${day(r.start_date)} to ${day(r.end_date)}, set by ${r.doctor_name}`]}
              badge={{ label: r.active ? 'Active' : 'Stopped', tone: r.active ? 'success' : 'neutral' }}
            />
          ))
        )}
      </Panel>
      {done.length ? (
        <Panel title="Done">
          {done.slice(0, 30).map((e) => (
            <Row key={e.id} title={e.r.title} lines={[`Due ${at(e.due_at)}, done ${at(e.done_at)}`]} />
          ))}
        </Panel>
      ) : null}
    </View>
  );
}

interface AssistantState {
  model_available: boolean;
  consent: boolean;
  terms: string[];
  history: { id: string; question: string; parts: { kind: string; title: string; text: string }[] }[];
}

export function Assistant({ reportId }: { reportId?: string }) {
  const [state, error, reload] = useApi<AssistantState>('/assistant');
  const [reports] = useApi<ReportRow[]>('/reports');
  const [report, setReport] = React.useState(reportId ?? '');
  const [question, setQuestion] = React.useState('');
  const [showTerms, setShowTerms] = React.useState(false);
  const act = useAction();
  const current = (reports ?? []).filter((r) => r.status === 'approved');
  const askIt = (text: string, about = report) =>
    act.run(async () => {
      if (text.trim().length < 2) throw new Error('Write your question.');
      await api('/assistant', { json: { question: text, report_id: about || null } });
      setQuestion('');
      reload();
    });
  return (
    <View style={styles.gap}>
      <NoticeBox tone="info">
        It explains medical words and reports that your doctor has approved. It cannot diagnose your baby, advise on medicines, or replace your doctor.
      </NoticeBox>
      {!state ? (
        error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />
      ) : (
        <>
          {state.model_available ? (
            <Tick
              checked={state.consent}
              onChange={(allowed) =>
                act.run(async () => {
                  await api('/profile/assistant', { method: 'PUT', json: { allowed } });
                  reload();
                })
              }
            >
              Use Anthropic&apos;s Claude for fuller answers. Your question and the chosen report&apos;s text are then sent to Anthropic. The name, birth
              date and patient ID fields are not sent, but names typed inside the text would be.
            </Tick>
          ) : null}
          {state.history.map((h) => (
            <Panel key={h.id} title={h.question}>
              {h.parts.map((p, i) => (
                <View key={i} style={styles.answer}>
                  <AppText variant="bodyStrong">{p.title}</AppText>
                  <AppText variant="body">{p.text}</AppText>
                </View>
              ))}
            </Panel>
          ))}
          <Panel title="Ask a question">
            <Choice
              label="Report"
              value={report || 'none'}
              options={[['none', 'General question'], ...current.map((r) => [r.id, `${r.baby_name}, ${r.report_no}`] as [string, string])]}
              onChange={(v) => setReport(v === 'none' ? '' : v)}
            />
            <TextField label="Your question" value={question} onChangeText={setQuestion} placeholder="e.g. What does background activity mean?" maxLength={1000} />
            <Feedback act={act} />
            <Actions>
              <Button label="Ask" size="sm" fullWidth={false} loading={act.busy} onPress={() => askIt(question)} />
              {report ? <Button label="Explain the whole report" variant="secondary" size="sm" fullWidth={false} disabled={act.busy} onPress={() => askIt('Explain my report')} /> : null}
              <Button label="Ask the doctor instead" variant="ghost" size="sm" fullWidth={false} onPress={() => router.push('/inbox' as never)} />
            </Actions>
          </Panel>
          <Button label={showTerms ? 'Hide the word list' : 'Words it can explain'} variant="secondary" onPress={() => setShowTerms(!showTerms)} />
          {showTerms ? (
            <View style={styles.terms}>
              {state.terms.map((t) => (
                <Button key={t} label={t} variant="secondary" size="sm" fullWidth={false} disabled={act.busy} onPress={() => askIt(`What does ${t} mean?`, '')} />
              ))}
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

export function AddBaby() {
  return <BabyForm onSaved={(b) => router.replace(`/babies/${b.id}` as never)} />;
}

const styles = StyleSheet.create({
  gap: { gap: spacing.md },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tile: { flexBasis: '47%', flexGrow: 1 },
  answer: { gap: 2 },
  terms: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
