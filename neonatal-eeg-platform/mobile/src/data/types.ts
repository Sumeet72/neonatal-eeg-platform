/**
 * Shared data contracts.
 *
 * Shapes mirror the FastAPI backend response objects where such endpoints
 * exist (Frontend/backend/app/main.py), so the live adapter can slot in
 * without rewriting screens.
 *
 * Scientific boundary encoded here:
 *  - The existing model integration reports "model_not_configured" and
 *    provides NO seizure probabilities, events, burden, confidence or
 *    localisation. The AnalysisStatus type therefore has no numeric
 *    seizure fields at all — there is nothing to accidentally render.
 *  - Seizure localisation / channel-level scores are represented only as
 *    explicitly unavailable outputs.
 */

export interface PatientSummary {
  /** Server id (a string on the v4 server). */
  id: string;
  /** Human-readable id (matches backend Patient.patient_id). */
  patientId: string;
  name: string;
  ageDays: number | null;
  gestationalAge: string | null;
  sex: string | null;
  hospitalUnit: string | null;
  admissionDate: string | null;
  /** Short status label, for example Active, Request sent or Discharged. */
  status: string;
}

export interface PatientDetail extends PatientSummary {
  dateOfBirth: string | null;
  birthWeightKg: number | null;
  birthType: string | null;
  birthStatus: string | null;
  clinicalInformation: string | null;
  recordings: RecordingSummary[];
}

export type SignalQualityStatus = 'GOOD' | 'WARNING' | 'POOR';

export interface SignalQualityItem {
  channel: string;
  status: SignalQualityStatus;
  problem: string;
}

export interface RecordingSummary {
  id: string;
  patientId: string;
  filename: string;
  format: 'EDF' | 'CSV' | 'TSV';
  samplingRateHz: number | null;
  channels: string[];
  sampleCount: number;
  durationSeconds: number | null;
  createdAt: string;
  sizeBytes: number;
  signalQuality: SignalQualityItem[];
  /** Analysis state on the server: not_run, queued, running, completed or failed. */
  analysisStatus?: string;
}

/**
 * Why an analysis output cannot be shown (demonstration mode).
 */
export interface AnalysisOutputStatus {
  key:
    | 'epoch_probabilities'
    | 'seizure_events'
    | 'seizure_burden'
    | 'confidence'
    | 'localisation';
  label: string;
  available: false;
  reason: string;
}

/** One 30-second window scored by the v4 model. */
export interface AnalysisWindow {
  index: number;
  startSecond: number;
  endSecond: number;
  usable: boolean;
  probability: number | null;
  flagged: boolean;
}

/** A run of neighbouring flagged windows. */
export interface AnalysisInterval {
  startSecond: number;
  endSecond: number;
  maxProbability: number;
  windows: number;
}

/** Real model output from GET /api/analysis/{recording_id}. */
export interface AnalysisResult {
  threshold: number;
  windows: AnalysisWindow[];
  intervals: AnalysisInterval[];
  windowsTotal: number;
  windowsScored: number;
  windowsUnusable: number;
  windowsFlagged: number;
  flaggedSeconds: number;
  modelVersion: string;
  modelNote: string;
  analysedAt: string | null;
}

export interface AnalysisStatus {
  /**
   * 'model_not_configured' in demonstration mode; otherwise the server state:
   * not_run, queued, running, completed, failed or model_not_available.
   */
  status: string;
  available: boolean;
  message: string;
  /** Demonstration mode: every output marked unavailable. */
  outputs: AnalysisOutputStatus[];
  /** Live mode, once the analysis has completed. */
  result?: AnalysisResult | null;
  error?: string | null;
}

export interface ReportSummary {
  id: string;
  title: string;
  patientName: string;
  recordingFilename: string;
  createdAt: string;
  /** Demo: generated_with_unavailable_model_outputs. Live: draft, approved or superseded. */
  status: string;
}

export interface ReportSection {
  heading: string;
  body: string;
}

export interface ReportDetail extends ReportSummary {
  patientId: string;
  recordingInfo: string;
  modelStatus: string;
  author: string;
  disclaimer: string;
  sections: ReportSection[];
}

export interface DashboardStats {
  totalPatients: number;
  totalRecordings: number;
  analysesCompleted: number;
  /** Flagged intervals across all analyses (live); null in demonstration mode. */
  detectedSeizureEvents: number | null;
  /** Live mode: state of the seizure model on the server. */
  model?: { available: boolean; label: string; message: string };
  pendingRequests?: number;
  draftReports?: number;
  seizureEventsNote: string;
  recentPatients: PatientSummary[];
}
