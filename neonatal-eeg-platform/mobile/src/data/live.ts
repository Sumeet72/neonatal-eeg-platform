/**
 * Live repositories: the NeuroAI v4 server.
 *
 * Each function calls an endpoint that exists in backend/app (care.py,
 * recordings.py, reports.py) and converts the answer into the shapes in types.ts.
 * Doctors see only babies whose parents have given them permission; the server
 * enforces this on every request.
 */

import { api } from '@/api/client';
import type {
  AnalysisStatus,
  DashboardStats,
  PatientDetail,
  PatientSummary,
  RecordingSummary,
  ReportDetail,
  ReportSummary,
} from './types';

interface Baby {
  id: string;
  patient_id: string;
  full_name: string;
  date_of_birth: string | null;
  sex: string | null;
  gestational_age_weeks: number | null;
  gestational_age_days: number | null;
  birth_weight_kg: number | null;
  birth_type: string | null;
  birth_status: string | null;
  hospital_name: string | null;
  hospital_unit: string | null;
  medical_history: string | null;
  allergies: string | null;
  current_medications: string | null;
  parent_name: string | null;
  created_at: string;
  link: { status: string } | null;
}

interface Recording {
  id: string;
  baby_id: string;
  filename: string;
  size: number;
  channels: string[];
  sampling_rate: number;
  sample_count: number;
  duration_seconds: number;
  created_at: string;
}

interface Analysis {
  recording: Recording & { patient: string };
  status: string;
  error?: string | null;
  result?: {
    threshold: number;
    windows: { index: number; start_second: number; end_second: number; usable: boolean; probability: number | null; prediction: number | null }[];
    intervals: { start_second: number; end_second: number; max_probability: number; windows: number }[];
    summary: { windows_total: number; windows_scored: number; windows_unusable: number; windows_positive: number; flagged_seconds: number };
    model: { version: string; note: string };
    analyzed_at: string | null;
  } | null;
}

interface AnalysisRow {
  recording_id: string;
  baby_id: string;
  status: string;
  summary: { interval_count: number } | null;
  uploaded_at: string;
}

interface Report {
  id: string;
  report_no: string;
  version: number;
  status: string;
  created_at: string;
  approved_at: string | null;
  baby_name: string;
  patient_id: string;
  doctor_name: string;
  recording_id: string | null;
  sections?: Record<string, string>;
  section_titles?: Record<string, string>;
  facts?: { recording?: [string, string][] };
}

const LINK_STATUS: Record<string, string> = { active: 'Active', requested: 'Request', ended: 'Ended', declined: 'Declined' };

function ageInDays(date: string | null): number | null {
  if (!date) return null;
  const days = Math.floor((Date.now() - new Date(`${date}T00:00:00`).getTime()) / 86400000);
  return Number.isFinite(days) && days >= 0 ? days : null;
}

function summary(baby: Baby): PatientSummary {
  const weeks = baby.gestational_age_weeks;
  return {
    id: baby.id,
    patientId: baby.patient_id,
    name: baby.full_name,
    ageDays: ageInDays(baby.date_of_birth),
    gestationalAge: weeks ? `${weeks}+${baby.gestational_age_days ?? 0} weeks` : null,
    sex: baby.sex || null,
    hospitalUnit: [baby.hospital_name, baby.hospital_unit].filter(Boolean).join(', ') || null,
    admissionDate: null,
    status: baby.link ? LINK_STATUS[baby.link.status] ?? baby.link.status : 'No parent link',
  };
}

function recording(row: Recording, analysisStatus?: string): RecordingSummary {
  return {
    id: row.id,
    patientId: row.baby_id,
    filename: row.filename,
    format: 'EDF',
    samplingRateHz: row.sampling_rate,
    channels: row.channels,
    sampleCount: row.sample_count,
    durationSeconds: row.duration_seconds,
    createdAt: row.created_at,
    sizeBytes: row.size,
    signalQuality: [],
    analysisStatus,
  };
}

const REPORT_STATUS: Record<string, string> = { draft: 'Draft', approved: 'Approved', superseded: 'Older version' };

function reportSummary(row: Report): ReportSummary {
  return {
    id: row.id,
    title: `${row.report_no} · version ${row.version}`,
    patientName: row.baby_name,
    recordingFilename: '',
    createdAt: row.approved_at ?? row.created_at,
    status: REPORT_STATUS[row.status] ?? row.status,
  };
}

export const live = {
  async dashboard(): Promise<DashboardStats> {
    const [stats, babies, analyses] = await Promise.all([
      api<{ babies: number; recordings: number; requests: number; drafts: number; model: { available: boolean; version?: string; architecture?: string; message?: string } }>('/dashboard'),
      api<Baby[]>('/babies'),
      api<AnalysisRow[]>('/analyses'),
    ]);
    const done = analyses.filter((row) => row.status === 'completed');
    return {
      totalPatients: stats.babies,
      totalRecordings: stats.recordings,
      analysesCompleted: done.length,
      detectedSeizureEvents: done.reduce((sum, row) => sum + (row.summary?.interval_count ?? 0), 0),
      seizureEventsNote: 'Flagged intervals for review, not confirmed seizures.',
      recentPatients: [...babies].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5).map(summary),
      model: {
        available: stats.model.available,
        label: stats.model.available ? `Connected · ${(stats.model.architecture ?? 'model').toUpperCase()}` : 'Not available',
        message: stats.model.available
          ? `The trained model (${stats.model.version}) scores every 30-second window. Its output marks windows for your review; it is not a diagnosis.`
          : stats.model.message ?? 'The model file was not found on the server.',
      },
      pendingRequests: stats.requests,
      draftReports: stats.drafts,
    };
  },

  async patients(): Promise<PatientSummary[]> {
    return (await api<Baby[]>('/babies')).map(summary);
  },

  async patient(id: string): Promise<PatientDetail> {
    const [baby, history] = await Promise.all([
      api<Baby>(`/babies/${id}`),
      api<{ recordings: { id: string }[] }>(`/babies/${id}/history`),
    ]);
    const recordings = await Promise.all(
      history.recordings.map(async (row) => {
        const analysis = await api<Analysis>(`/analysis/${row.id}`);
        return recording(analysis.recording, analysis.status);
      }),
    );
    const notes = [
      baby.medical_history,
      baby.allergies ? `Allergies: ${baby.allergies}` : '',
      baby.current_medications ? `Current medicines: ${baby.current_medications}` : '',
      baby.parent_name ? `Parent: ${baby.parent_name}` : '',
    ].filter(Boolean);
    return {
      ...summary(baby),
      dateOfBirth: baby.date_of_birth,
      birthWeightKg: baby.birth_weight_kg,
      birthType: baby.birth_type || null,
      birthStatus: baby.birth_status || null,
      clinicalInformation: notes.length ? notes.join('\n') : null,
      recordings,
    };
  },

  async recording(id: string): Promise<RecordingSummary> {
    const analysis = await api<Analysis>(`/analysis/${id}`);
    return recording(analysis.recording, analysis.status);
  },

  async latestRecording(): Promise<RecordingSummary> {
    const rows = await api<AnalysisRow[]>('/analyses');
    if (!rows.length) throw new Error('No recordings yet. Upload an EEG first.');
    return live.recording(rows[0].recording_id);
  },

  async analysis(id: string): Promise<AnalysisStatus & { recordingId: string }> {
    const row = await api<Analysis>(`/analysis/${id}`);
    // While the model is still working the result has no window list yet.
    const r = row.status === 'completed' && row.result?.windows ? row.result : null;
    return {
      recordingId: id,
      status: row.status,
      available: row.status === 'completed',
      message: {
        not_run: 'This recording has not been analysed yet.',
        queued: 'The analysis is waiting to start.',
        running: 'The model is scoring the recording.',
        completed: 'The model has scored every usable 30-second window.',
        failed: row.error ?? 'The analysis failed.',
      }[row.status] ?? row.status,
      outputs: [],
      error: row.error ?? null,
      result: r
        ? {
            threshold: r.threshold,
            windows: r.windows.map((w) => ({
              index: w.index,
              startSecond: w.start_second,
              endSecond: w.end_second,
              usable: w.usable,
              probability: w.probability,
              flagged: w.prediction === 1,
            })),
            intervals: r.intervals.map((i) => ({
              startSecond: i.start_second,
              endSecond: i.end_second,
              maxProbability: i.max_probability,
              windows: i.windows,
            })),
            windowsTotal: r.summary.windows_total,
            windowsScored: r.summary.windows_scored,
            windowsUnusable: r.summary.windows_unusable,
            windowsFlagged: r.summary.windows_positive,
            flaggedSeconds: r.summary.flagged_seconds,
            modelVersion: r.model.version,
            modelNote: r.model.note,
            analysedAt: r.analyzed_at,
          }
        : null,
    };
  },

  async runAnalysis(id: string): Promise<void> {
    await api(`/analysis/${id}/run`, { method: 'POST' });
  },

  async signal(id: string, start: number, seconds: number) {
    return api<{ sampling_rate: number; channels: { name: string; low: number[]; high: number[] }[] }>(
      `/analysis/${id}/signal?start=${start}&seconds=${seconds}`,
    );
  },

  async reports(): Promise<ReportSummary[]> {
    return (await api<Report[]>('/reports')).map(reportSummary);
  },

  async report(id: string): Promise<ReportDetail> {
    const row = await api<Report>(`/reports/${id}`);
    const facts = Object.fromEntries(row.facts?.recording ?? []);
    const titles = row.section_titles ?? {};
    const sections = Object.entries(titles)
      .map(([key, heading]) => ({ heading, body: (row.sections?.[key] ?? '').trim() }))
      .filter((section) => section.body);
    return {
      ...reportSummary(row),
      recordingFilename: facts.File ?? '',
      patientId: row.patient_id,
      recordingInfo: [facts.Length && `Length ${facts.Length}`, facts['Sampling rate'], facts.Electrodes].filter(Boolean).join(' · '),
      modelStatus: facts['Software analysis'] ?? 'Not run',
      author: row.status === 'approved' ? `${row.doctor_name} (approved and signed)` : `${row.doctor_name} (draft, not approved)`,
      disclaimer:
        'Research prototype. The software marks parts of the recording for review; the findings are the doctor\u2019s. Not for diagnosis or treatment decisions.',
      sections,
    };
  },
};
