// Domain model for the TalentPilot workspace. Every record carries a UUID,
// the workspace (tenant) id, timestamps and a soft-delete marker, mirroring
// the relational schema documented in docs/ARCHITECTURE.md.

export type Role = "admin" | "director" | "recruiter" | "sourcer" | "client" | "interviewer" | "candidate";

export interface Rec {
  id: string;
  workspaceId: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface User extends Rec {
  name: string;
  email: string;
  role: Role;
  title: string;
  hue: number;
  clientId: string | null; // hiring managers and interviewers belong to a client
  candidateId: string | null; // candidate portal account
  capacity: number; // recruiters: comfortable number of open requisitions
}

/* ── Clients & requisitions ── */

export type ClientTier = "Strategic" | "Growth" | "Standard";
export interface Client extends Rec {
  name: string;
  industry: string;
  city: string;
  tier: ClientTier;
  feePct: number; // contingency fee % of first-year base salary
  guaranteeDays: number;
  paymentTermsDays: number;
  ownerId: string; // account owner (recruiter or director)
  status: "Active" | "Prospect" | "On hold";
  since: string;
  hue: number;
  notes: string;
}

export interface ClientContact extends Rec {
  clientId: string;
  name: string;
  title: string;
  email: string;
  phone: string;
  primary: boolean;
  userId: string | null;
}

export type CriterionType = "skill" | "experience" | "location" | "work_mode" | "salary" | "certification" | "notice";
export interface JobCriterion {
  id: string;
  label: string;
  type: CriterionType;
  must: boolean;
  weight: number; // 1–5, recruiter adjustable
  skill?: string; // canonical skill name (skill / certification)
  minYears?: number;
  value?: string; // location / work mode
  max?: number; // salary ceiling or notice weeks
}

export type WorkMode = "On-site" | "Hybrid" | "Remote";
export type ReqStatus = "Intake" | "Open" | "On hold" | "Filled" | "Closed";
export type Priority = "Low" | "Normal" | "High" | "Urgent";

export interface Requisition extends Rec {
  ref: string;
  clientId: string;
  hiringManagerId: string | null; // client contact
  title: string;
  department: string;
  location: string;
  workMode: WorkMode;
  employment: "Permanent" | "Contract";
  openings: number;
  salaryMin: number;
  salaryMax: number;
  feePct: number;
  priority: Priority;
  status: ReqStatus;
  recruiterId: string | null;
  sourcerId: string | null;
  brief: string;
  criteria: JobCriterion[];
  openedAt: string | null;
  targetFillDate: string | null;
  filledAt: string | null;
  approvals: { at: string; by: string | null; action: string; note: string }[];
  scenario?: string;
}

/* ── Candidates ── */

export type ConsentStatus = "Granted" | "Pending" | "Withdrawn" | "Expired";
export type CandidateSource = "LinkedIn" | "Job board" | "Referral" | "Agency website" | "Talent pool" | "Event" | "Direct application";

export interface CandidateSkill {
  name: string;
  years: number;
  evidence: string; // snippet from the CV
}

export interface Candidate extends Rec {
  ref: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  location: string;
  headline: string;
  currentEmployer: string;
  yearsExperience: number;
  skills: CandidateSkill[];
  certifications: string[];
  education: string;
  workPreference: WorkMode;
  willingToRelocate: boolean;
  salaryExpectation: number;
  noticeWeeks: number;
  availability: "Actively looking" | "Open to offers" | "Not looking" | "Placed";
  source: CandidateSource;
  ownerId: string | null;
  tags: string[];
  hue: number;
  lastContactAt: string | null;
  scenario?: string;
}

export interface CvField<T = string> {
  value: T;
  confidence: number; // 0–1
  corrected?: boolean;
}

export interface CvDocument extends Rec {
  candidateId: string | null;
  fileName: string;
  text: string;
  parsedBy: "rules" | "ai";
  fieldsTotal: number;
  fieldsCorrected: number;
  uploadedBy: string | null;
}

export interface Consent extends Rec {
  candidateId: string;
  purpose: "Representation to clients" | "Talent pool & future roles" | "Marketing updates";
  status: ConsentStatus;
  capturedVia: "Candidate portal" | "Email confirmation" | "Recruiter call (recorded)" | "Application form";
  grantedAt: string | null;
  expiresAt: string | null;
  withdrawnAt: string | null;
}

/* ── Pipeline ── */

export type Stage = "Sourced" | "Screened" | "Submitted" | "Interview" | "Offer" | "Placed" | "Rejected" | "Withdrawn";
export const ACTIVE_STAGES: Stage[] = ["Sourced", "Screened", "Submitted", "Interview", "Offer"];
export const BOARD_STAGES: Stage[] = ["Sourced", "Screened", "Submitted", "Interview", "Offer", "Placed"];

export type RejectReason =
  | "Missing must-have criteria"
  | "Salary expectations outside budget"
  | "Location or work-mode mismatch"
  | "Client declined after review"
  | "Unsuccessful at interview"
  | "Role filled"
  | "Candidate withdrew"
  | "Not reachable";

export interface Application extends Rec {
  ref: string;
  candidateId: string;
  requisitionId: string;
  stage: Stage;
  stageSince: string;
  shortlisted: boolean;
  score: number | null; // match score snapshot when last evaluated
  ownerId: string | null;
  rejectReason: RejectReason | null;
  source: CandidateSource;
  scenario?: string;
}

export interface MatchResult extends Rec {
  applicationId: string;
  candidateId: string;
  requisitionId: string;
  score: number;
  mustMet: number;
  mustTotal: number;
  weights: Record<string, number>;
  evaluatedBy: string | null;
}

export interface Submission extends Rec {
  applicationId: string;
  candidateId: string;
  requisitionId: string;
  summary: string;
  submittedBy: string | null;
  submittedAt: string;
  clientDecision: "Pending" | "Interview requested" | "Declined";
  decidedAt: string | null;
  decidedBy: string | null;
  decisionNote: string;
}

export interface PipelineEvent extends Rec {
  applicationId: string;
  candidateId: string;
  requisitionId: string;
  from: Stage | null;
  to: Stage;
  at: string;
  by: string | null;
  note: string;
}

/* ── Interviews & feedback ── */

export interface Slot {
  id: string;
  start: string;
  end: string;
}

export interface Interview extends Rec {
  ref: string;
  applicationId: string;
  candidateId: string;
  requisitionId: string;
  round: string;
  format: "Video" | "On-site" | "Phone";
  interviewerIds: string[]; // users
  start: string | null;
  durationMin: number;
  status: "Awaiting availability" | "Proposed" | "Scheduled" | "Completed" | "Cancelled" | "No-show";
  candidateSlots: Slot[]; // availability supplied by the candidate
  proposedSlotIds: string[];
  location: string;
  remindersSent: number;
  rescheduledFrom: string | null;
  createdBy: string | null;
}

export type Recommendation = "Strong yes" | "Yes" | "No" | "Strong no";
export interface FeedbackForm extends Rec {
  interviewId: string;
  applicationId: string;
  reviewerId: string;
  dueAt: string;
  submittedAt: string | null;
  ratings: Record<string, number>; // competency → 1–4
  recommendation: Recommendation | null;
  strengths: string;
  concerns: string;
}

/* ── Offers & placements ── */

export type OfferStatus = "Draft" | "Extended" | "Accepted" | "Declined" | "Withdrawn";
export interface Offer extends Rec {
  ref: string;
  applicationId: string;
  candidateId: string;
  requisitionId: string;
  baseSalary: number;
  bonusPct: number;
  startDate: string;
  status: OfferStatus;
  extendedAt: string | null;
  respondBy: string | null;
  decidedAt: string | null;
  notes: string;
  exceptionApprovedBy?: string | null; // director approval when the salary is above the job's band
  exceptionApprovedAt?: string | null;
}

export type OnboardingKey = "contract_signed" | "references" | "right_to_work" | "equipment" | "start_confirmed" | "first_week_checkin";
export interface Placement extends Rec {
  ref: string;
  offerId: string | null;
  applicationId: string | null;
  candidateId: string;
  requisitionId: string;
  clientId: string;
  recruiterId: string | null;
  baseSalary: number;
  feePct: number;
  fee: number;
  startDate: string;
  guaranteeEnds: string;
  invoiceStatus: "Not invoiced" | "Invoiced" | "Paid";
  status: "Starting" | "Active" | "Guarantee passed" | "Fell through";
  onboarding: Record<OnboardingKey, boolean>;
  placedAt: string;
}

/* ── Communication, tasks, AI, audit ── */

export interface Communication extends Rec {
  channel: "Email" | "SMS" | "Portal";
  direction: "Outbound" | "Inbound";
  to: string;
  subject: string;
  body: string;
  candidateId: string | null;
  clientId: string | null;
  requisitionId: string | null;
  status: "Queued" | "Delivered" | "Read" | "Draft";
  by: string | null;
  template: string | null;
}

export type TaskKind = "Schedule interview" | "Chase feedback" | "Candidate follow-up" | "Client update" | "Reference check" | "Consent request" | "Sourcing" | "Onboarding";
export interface RecruitTask extends Rec {
  ref: string;
  kind: TaskKind;
  title: string;
  assigneeId: string | null;
  candidateId: string | null;
  requisitionId: string | null;
  applicationId: string | null;
  interviewId: string | null;
  dueAt: string;
  status: "Open" | "Done";
  priority: Priority;
  source: "Staff" | "AI (approved)" | "System";
  completedAt: string | null;
}

export type AgentKey = "intake" | "brief" | "match" | "interview" | "copilot" | "pipeline";
export type AiRunKind = "suggestion" | "draft" | "completed" | "awaiting-approval";

export interface Citation {
  id: string;
  title: string;
}

export interface ParsedProfile {
  fullName: CvField;
  email: CvField;
  phone: CvField;
  location: CvField;
  headline: CvField;
  currentEmployer: CvField;
  yearsExperience: CvField<number>;
  skills: { name: string; years: number; confidence: number; evidence: string }[];
  certifications: CvField<string[]>;
  education: CvField;
  noticeWeeks: CvField<number>;
  salaryExpectation: CvField<number>;
  workPreference: CvField<WorkMode>;
}

export interface AgentOutput {
  answer: string;
  confidence: "high" | "medium" | "low";
  citations: Citation[];
  handoff: { needed: boolean; to: string | null; reason: string | null };
  // intake
  profile?: ParsedProfile;
  // brief
  brief?: { title: string; location: string; workMode: WorkMode; salaryMin: number; salaryMax: number; criteria: JobCriterion[]; removed: { text: string; reason: string }[] };
  // match
  match?: { score: number; mustMet: number; mustTotal: number; strengths: string[]; gaps: string[]; probes: string[] };
  // interview
  invite?: { subject: string; body: string; slotIds: string[] };
  // copilot
  draft?: { subject: string; body: string; to: string } | null;
  // pipeline
  recommendations?: { actionId: string; title: string; rationale: string }[];
}

export interface AiRun extends Rec {
  traceId: string;
  agent: AgentKey;
  actorId: string | null;
  prompt: string;
  output: AgentOutput;
  mode: "live" | "offline";
  model: string;
  latencyMs: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  validation: "passed" | "repaired" | "failed";
  kind: AiRunKind;
  approval: "pending" | "approved" | "dismissed" | null;
  feedback: "up" | "down" | null;
  error: string | null;
  subject?: string;
  tools: string[];
}

export interface AuditEvent extends Rec {
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  detail: string;
}

export interface DailyStat {
  date: string;
  openReqs: number;
  newCandidates: number;
  submissions: number;
  interviews: number;
  offers: number;
  placements: number;
  avgResponseHrs: number;
}

export interface Settings {
  organisation: string;
  shortName: string;
  productName: string;
  poweredBy: boolean;
  primary: string;
  accent: string;
  supportEmail: string;
  defaultFeePct: number;
  defaultGuaranteeDays: number;
  feedbackSlaHours: number;
  stalledDays: number;
  blindMatching: boolean;
  tourEnabled: boolean;
  competencies: string[];
}

export interface TalentState {
  version: number;
  workspaceId: string;
  seededAt: string;
  settings: Settings;
  users: User[];
  clients: Client[];
  contacts: ClientContact[];
  requisitions: Requisition[];
  candidates: Candidate[];
  cvs: CvDocument[];
  consents: Consent[];
  applications: Application[];
  matches: MatchResult[];
  submissions: Submission[];
  events: PipelineEvent[];
  interviews: Interview[];
  feedback: FeedbackForm[];
  offers: Offer[];
  placements: Placement[];
  communications: Communication[];
  tasks: RecruitTask[];
  aiRuns: AiRun[];
  audit: AuditEvent[];
  dailyStats: DailyStat[];
}
