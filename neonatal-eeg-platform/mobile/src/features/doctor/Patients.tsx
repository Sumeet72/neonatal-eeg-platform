/** The doctor's patients on the server: requests to answer, the list, and one record. */

import { router } from 'expo-router';
import * as React from 'react';

import { api } from '@/api/client';
import { Button } from '@/components/Button';
import { NoticeBox } from '@/components/Banner';
import { SearchInput } from '@/components/Inputs';
import { Feedback, Muted, Panel, Row } from '@/components/Kit';
import { Screen } from '@/components/Screen';
import { ErrorState, LoadingState } from '@/components/States';
import { ask, day, useAction, useApi } from '@/lib/server';
import { BabyForm, BabyRecord, useBabies } from '../shared/Baby';

interface LinkRequest {
  id: string;
  baby_name: string;
  parent_name: string;
  date_of_birth?: string;
  hospital_name?: string;
  reason?: string;
}

export function LivePatients() {
  const [babies, error, reload] = useBabies(20000);
  const [requests, , reloadRequests] = useApi<LinkRequest[]>('/link-requests', 20000);
  const [query, setQuery] = React.useState('');
  const [adding, setAdding] = React.useState(false);
  const act = useAction();

  const decide = async (r: LinkRequest, accept: boolean) => {
    if (!accept && !(await ask(`Decline ${r.parent_name}'s request?`, 'The parent is told and can choose another doctor.', 'Decline', true))) return;
    act.run(async () => {
      await api(`/link-requests/${r.id}/decide`, { json: { accept } });
      reloadRequests();
      reload();
    }, accept ? 'Request accepted. The baby is now in your list.' : 'Request declined.');
  };

  if (adding) {
    return (
      <Screen showBack={false} eyebrow="PATIENTS" title="Add a baby">
        <NoticeBox tone="info">
          Use this only when no parent account exists yet. Reports, alerts and prescriptions need a linked parent, who adds the baby from their own
          account.
        </NoticeBox>
        <Button label="Cancel" variant="secondary" onPress={() => setAdding(false)} />
        <BabyForm
          onSaved={(b) => {
            setAdding(false);
            reload();
            router.push(`/patients/${b.id}` as never);
          }}
        />
      </Screen>
    );
  }

  const shown = (babies ?? []).filter((b) =>
    `${b.full_name} ${b.patient_id} ${b.parent_name ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <Screen eyebrow="PATIENTS" title="Patients" subtitle="Babies whose parents chose you, and requests waiting for your answer.">
      <Feedback act={act} />
      {requests?.length ? (
        <Panel title="Waiting for your answer" accent="highlight">
          {requests.map((r) => (
            <Row
              key={r.id}
              title={r.baby_name}
              avatar={r.baby_name}
              lines={[`From ${r.parent_name}. Born ${day(r.date_of_birth)}${r.hospital_name ? `, ${r.hospital_name}` : ''}`, r.reason]}
            >
              <Button label="Accept" size="sm" fullWidth={false} disabled={act.busy} onPress={() => decide(r, true)} />
              <Button label="Decline" variant="secondary" size="sm" fullWidth={false} disabled={act.busy} onPress={() => decide(r, false)} />
            </Row>
          ))}
        </Panel>
      ) : null}
      <Panel
        title="Babies in your care"
        right={<Button label="Add without a parent" variant="secondary" size="sm" fullWidth={false} onPress={() => setAdding(true)} />}
      >
        <SearchInput value={query} onChangeText={setQuery} placeholder="Search by name, patient ID or parent" />
        {!babies ? (
          error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />
        ) : !babies.length ? (
          <Muted>No babies yet. Parents choose you from their account and you accept here.</Muted>
        ) : (
          shown.map((b) => (
            <Row
              key={b.id}
              title={b.full_name}
              avatar={b.full_name}
              lines={[`${b.patient_id}, born ${day(b.date_of_birth) || 'date not given'}`, b.parent_name ? `Parent: ${b.parent_name}` : 'No parent account']}
              onPress={() => router.push(`/patients/${b.id}` as never)}
            />
          ))
        )}
      </Panel>
    </Screen>
  );
}

export function LivePatient({ id }: { id: string }) {
  const [babies, error, reload] = useBabies();
  const act = useAction();
  const baby = babies?.find((b) => b.id === id);
  const end = async () => {
    if (!baby) return;
    if (!(await ask(`End your link with ${baby.full_name}?`, 'You lose access to this record at once, and open appointments are cancelled.', 'End link', true))) return;
    const ok = await act.run(() => api(`/babies/${baby.id}/end-link`, { method: 'POST' }), 'The link has ended.');
    if (ok) router.replace('/patients');
  };
  return (
    <Screen showBack eyebrow="PATIENT RECORD" title={baby?.full_name ?? 'Patient'}>
      <Feedback act={act} />
      {!babies ? (
        error ? <ErrorState title="Could not load" description={error} actionLabel="Try again" onAction={reload} /> : <LoadingState />
      ) : !baby ? (
        <ErrorState title="Baby not found" description="The record is not in your list any more." />
      ) : (
        <BabyRecord
          baby={baby}
          actions={
            <>
              <Button label="Upload EEG" icon="cloud-upload-outline" size="sm" fullWidth={false} onPress={() => router.push({ pathname: '/eeg', params: { patientId: baby.id } })} />
              {baby.parent_id ? (
                <>
                  <Button label="Message parent" variant="secondary" size="sm" fullWidth={false} onPress={() => router.push('/messages' as never)} />
                  <Button label="Alert or prescription" variant="secondary" size="sm" fullWidth={false} onPress={() => router.push('/care' as never)} />
                </>
              ) : null}
              <Button label="End link" variant="danger" size="sm" fullWidth={false} disabled={act.busy} onPress={end} />
            </>
          }
        />
      )}
    </Screen>
  );
}
