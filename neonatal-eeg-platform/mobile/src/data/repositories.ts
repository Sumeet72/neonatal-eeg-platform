/**
 * Repositories — the single access point for screen data.
 *
 * Demo session: the labelled fixtures in '@/data/mock' (no network).
 * Real session: the NeuroAI v4 server ('@/data/live').
 */

import { live } from './live';
import {
  MOCK_ANALYSIS_STATUS,
  MOCK_DASHBOARD,
  MOCK_PATIENTS,
  MOCK_RECORDINGS,
  MOCK_REPORTS,
  toPatientSummary,
} from './mock/fixtures';
import { getDataSource } from './source';
import type {
  AnalysisStatus,
  DashboardStats,
  PatientDetail,
  PatientSummary,
  RecordingSummary,
  ReportDetail,
  ReportSummary,
} from './types';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Simulated latency so loading/empty/error states can be seen in demo mode. */
const LATENCY_MS = 450;
const isLive = () => getDataSource() === 'live';

function notFound(what: string): Error {
  return new Error(`No ${what} exists in the demonstration dataset.`);
}

export const repositories = {
  dashboard: {
    async get(): Promise<DashboardStats> {
      if (isLive()) return live.dashboard();
      await delay(LATENCY_MS);
      return MOCK_DASHBOARD;
    },
  },

  patients: {
    async list(): Promise<PatientSummary[]> {
      if (isLive()) return live.patients();
      await delay(LATENCY_MS);
      return MOCK_PATIENTS.map(toPatientSummary);
    },

    async get(patientId: string): Promise<PatientDetail> {
      if (isLive()) return live.patient(patientId);
      await delay(LATENCY_MS);
      const patient = MOCK_PATIENTS.find((row) => row.id === patientId);
      if (!patient) throw notFound('patient');
      return { ...patient };
    },
  },

  recordings: {
    async get(recordingId: string): Promise<RecordingSummary> {
      if (isLive()) return live.recording(recordingId);
      await delay(LATENCY_MS);
      const recording = MOCK_RECORDINGS.find((row) => row.id === recordingId);
      if (!recording) throw notFound('recording');
      return { ...recording };
    },
  },

  analysis: {
    async get(recordingId: string): Promise<AnalysisStatus & { recordingId: string }> {
      if (isLive()) return live.analysis(recordingId);
      await delay(LATENCY_MS);
      if (!MOCK_RECORDINGS.some((row) => row.id === recordingId)) throw notFound('recording');
      return { ...MOCK_ANALYSIS_STATUS, recordingId };
    },

    async run(recordingId: string): Promise<void> {
      if (!isLive()) throw new Error('Analysis needs the server. Sign in with a doctor account.');
      await live.runAnalysis(recordingId);
    },

    async latestRecording(): Promise<RecordingSummary> {
      if (isLive()) return live.latestRecording();
      await delay(LATENCY_MS);
      const latest = [...MOCK_RECORDINGS].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      if (!latest) throw notFound('recording');
      return { ...latest };
    },
  },

  reports: {
    async list(): Promise<ReportSummary[]> {
      if (isLive()) return live.reports();
      await delay(LATENCY_MS);
      return MOCK_REPORTS.map(({ id, title, patientName, recordingFilename, createdAt, status }) => ({
        id,
        title,
        patientName,
        recordingFilename,
        createdAt,
        status,
      }));
    },

    async get(reportId: string): Promise<ReportDetail> {
      if (isLive()) return live.report(reportId);
      await delay(LATENCY_MS);
      const found = MOCK_REPORTS.find((row) => row.id === reportId);
      if (!found) throw notFound('report');
      return { ...found };
    },
  },
};
