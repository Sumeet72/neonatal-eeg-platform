/** Shapes of the v4 server's answers used by the server-connected screens. */

export interface Link {
  id: string;
  status: 'requested' | 'active' | string;
  doctor_id: string;
  doctor_name: string;
}

export interface Baby {
  id: string;
  patient_id: string;
  parent_id?: string | null;
  parent_name?: string | null;
  entered_by: string;
  full_name: string;
  date_of_birth?: string | null;
  sex?: string;
  blood_group?: string;
  gestational_age_weeks?: number | null;
  gestational_age_days?: number | null;
  birth_weight_kg?: number | null;
  birth_length_cm?: number | null;
  head_circumference_cm?: number | null;
  birth_type?: string;
  birth_status?: string;
  hospital_name?: string;
  hospital_unit?: string;
  parent_relationship?: string;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  allergies?: string;
  current_medications?: string;
  medical_history?: string;
  pregnancy_birth_notes?: string;
  link?: Link | null;
  recording_status?: string;
  latest_report?: { id: string; approved_at: string } | null;
  next_appointment?: { starts_at: string } | null;
}

export interface History {
  recordings: { id: string; filename: string; duration_seconds: number; created_at: string }[];
  reports: { id: string; report_no: string; version: number; status: string; doctor_name: string; approved_at?: string; created_at: string }[];
  prescriptions: { id: string; rx_no: string; status: string; doctor_name: string; issued_at?: string; created_at: string }[];
  appointments: { id: string; kind: string; starts_at: string; status: string; doctor_name: string }[];
  notes: { id: string; doctor_name: string; created_at: string; text: string; shared: boolean; follow_up_date?: string | null }[];
}

export interface DocumentRow {
  id: string;
  baby_id: string;
  baby_name: string;
  title: string;
  filename: string;
  content_type: string;
  created_at: string;
}

export interface ReportRow {
  id: string;
  baby_id: string;
  baby_name: string;
  patient_id?: string;
  report_no: string;
  version: number;
  status: 'draft' | 'approved' | 'superseded' | string;
  doctor_name?: string;
  created_at: string;
  approved_at?: string | null;
  opened_at?: string | null;
}

export interface BandRow {
  band: string;
  range: string;
  power_uv2: number;
  rms_uv: number;
  share: number;
}

export interface Report extends ReportRow {
  sections: Record<string, string>;
  section_titles: Record<string, string>;
  include_charts: boolean;
  facts: { recording: [string, string][]; bands?: BandRow[] };
  signature?: { name: string; registration_number: string } | null;
}

export interface RxItem {
  medicine: string;
  dosage: string;
  route: string;
  frequency: string;
  duration: string;
  instructions: string;
}

export interface Prescription {
  id: string;
  rx_no: string;
  status: 'draft' | 'issued' | 'replaced' | 'cancelled' | string;
  baby_id: string;
  baby_name: string;
  doctor_name: string;
  items: RxItem[];
  precautions?: string;
  follow_up_date?: string | null;
  created_at: string;
  issued_at?: string | null;
  received_at?: string | null;
  stop_reason?: string;
}

export interface Alert {
  id: string;
  baby_id: string;
  baby_name: string;
  doctor_name: string;
  priority: 'normal' | 'important' | 'urgent' | string;
  reason: string;
  instructions: string;
  created_at: string;
  viewed_at?: string | null;
  acknowledged_at?: string | null;
  email_status?: string;
}

export interface Reminder {
  id: string;
  baby_id: string;
  baby_name: string;
  doctor_name: string;
  title: string;
  note?: string;
  active: boolean;
  times: string[];
  start_date: string;
  end_date: string;
  events: { id: string; due_at: string; done_at?: string | null }[];
}

export interface Appointment {
  id: string;
  baby_id: string;
  baby_name: string;
  doctor_name: string;
  parent_name: string;
  kind: string;
  status: string;
  starts_at: string;
  minutes: number;
  note?: string;
  status_note?: string;
  can_join: boolean;
  calls: { started_at: string; ended_at?: string | null }[];
}

export interface Conversation {
  id: string;
  baby_id: string;
  baby_name: string;
  with: string;
  open: boolean;
  unread: number;
  last_message_at?: string | null;
}

export interface Message {
  id: string;
  sender_id: string;
  sender_name: string;
  text: string;
  created_at: string;
  read: boolean;
  report_id?: string | null;
  attachment?: { filename: string; content_type?: string } | null;
}

export interface Notification {
  id: string;
  title: string;
  body: string;
  link: string;
  priority: string;
  created_at: string;
  read_at?: string | null;
  baby_id?: string | null;
}

export interface Notifications {
  unread: number;
  items: Notification[];
  urgent?: { id: string; reason: string; created_at: string; doctor_name: string }[];
}
