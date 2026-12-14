"use client";

// Application service layer: a persisted, per-browser workspace. Every
// mutating action authorises the signed-in user (independently of what the
// screen shows), applies the deterministic rules and writes an audit event.

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type {
  AiRun,
  Application,
  Candidate,
  CandidateSource,
  Communication,
  Consent,
  FeedbackForm,
  Interview,
  JobCriterion,
  OnboardingKey,
  Recommendation,
  RecruitTask,
  RejectReason,
  Requisition,
  Settings,
  Slot,
  Stage,
  TalentState,
  User,
  WorkMode,
} from "./types";
import { STATE_VERSION, createSeed } from "./seed";
import { can, PermissionError, type Permission } from "./rbac";
import { canMove, canRepresent, commonSlots, consentFor, findDuplicate, guaranteeEnd, matchCandidate, offerNeedsApproval, placementFee, slotLabel, type PipelineAction } from "./rules";
import { addDays, isoDate, uuid } from "./util";

export interface Session {
  userId: string | null;
  tourOpen: boolean;
}

export interface NewCandidate {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  location: string;
  headline: string;
  currentEmployer: string;
  yearsExperience: number;
  skills: { name: string; years: number; evidence: string }[];
  certifications: string[];
  education: string;
  workPreference: WorkMode;
  willingToRelocate: boolean;
  salaryExpectation: number;
  noticeWeeks: number;
  source: CandidateSource;
  cv: { fileName: string; text: string; parsedBy: "rules" | "ai"; fieldsTotal: number; fieldsCorrected: number } | null;
  consent: { representation: boolean; talentPool: boolean; via: Consent["capturedVia"] };
  requisitionId?: string | null;
}

export interface NewRequisition {
  clientId: string;
  title: string;
  department: string;
  location: string;
  workMode: WorkMode;
  employment: Requisition["employment"];
  openings: number;
  salaryMin: number;
  salaryMax: number;
  priority: Requisition["priority"];
  brief: string;
  criteria: JobCriterion[];
  targetFillDate: string | null;
  aiRunId?: string | null;
}

export class DuplicateCandidateError extends Error {
  constructor(public existing: Candidate) {
    super(`${existing.firstName} ${existing.lastName} (${existing.ref}) is already in the database`);
    this.name = "DuplicateCandidateError";
  }
}

interface Actions {
  signIn(userId: string | null): void;
  setTour(open: boolean): void;
  reset(): void;
  log(action: string, entity: string, detail: string): void;
  updateSettings(patch: Partial<Settings>): void;

  // Clients & jobs
  updateClientTerms(clientId: string, patch: { feePct?: number; guaranteeDays?: number; paymentTermsDays?: number; status?: TalentState["clients"][number]["status"] }): void;
  createRequisition(input: NewRequisition): string;
  acceptRequisition(reqId: string, recruiterId: string): void;
  setRequisitionStatus(reqId: string, status: Requisition["status"], note: string): void;
  updateCriteria(reqId: string, criteria: JobCriterion[]): void;
  assignRecruiter(reqId: string, userId: string, via?: string): void;

  // Candidates
  importCandidate(input: NewCandidate, mergeIntoId?: string): string;
  updateCandidate(candidateId: string, patch: Partial<Pick<Candidate, "location" | "headline" | "salaryExpectation" | "noticeWeeks" | "workPreference" | "availability" | "tags">>): void;
  requestConsent(candidateId: string): void;
  recordConsent(candidateId: string, purpose: Consent["purpose"], via: Consent["capturedVia"]): void;
  setMyConsent(purpose: Consent["purpose"], grant: boolean): void;

  // Pipeline
  addToPipeline(candidateId: string, reqId: string, via?: string): string;
  toggleShortlist(appId: string): void;
  recordMatch(appId: string, weights: Record<string, number>): number;
  moveStage(appId: string, to: Stage, note?: string): void;
  rejectApplication(appId: string, reason: RejectReason, note?: string): void;
  submitToClient(appId: string, summary: string): void;
  reviewSubmission(submissionId: string, decision: "Interview requested" | "Declined", note: string): void;

  // Interviews & feedback
  createInterview(input: { applicationId: string; round: string; format: Interview["format"]; interviewerIds: string[]; durationMin: number; slotIds: string[]; subject: string; body: string; aiRunId?: string | null }): string;
  confirmSlot(interviewId: string, slotId: string): void;
  requestAvailability(interviewId: string): void;
  submitAvailability(interviewId: string, slots: Slot[]): void;
  sendInterviewReminder(interviewId: string): void;
  rescheduleInterview(interviewId: string, reason: string): void;
  cancelInterview(interviewId: string, reason: string): void;
  submitFeedback(interviewId: string, input: { ratings: Record<string, number>; recommendation: Recommendation; strengths: string; concerns: string }): void;

  // Offers & placements
  createOffer(appId: string, input: { baseSalary: number; bonusPct: number; startDate: string; notes: string }): string;
  approveOfferException(offerId: string, note: string): void;
  extendOffer(offerId: string): void;
  recordOfferDecision(offerId: string, accepted: boolean, note: string): void;
  toggleOnboarding(placementId: string, key: OnboardingKey): void;
  setInvoiceStatus(placementId: string, status: TalentState["placements"][number]["invoiceStatus"]): void;

  // Tasks & comms
  createTask(input: Pick<RecruitTask, "kind" | "title"> & Partial<Pick<RecruitTask, "assigneeId" | "candidateId" | "requisitionId" | "applicationId" | "interviewId" | "priority" | "source">> & { dueInHours?: number }): string;
  completeTask(taskId: string): void;
  sendClientReport(clientId: string, subject: string, body: string, aiRunId?: string | null): void;
  sendCandidateMessage(candidateId: string, subject: string, body: string): void;

  // AI
  recordAiRun(run: Omit<AiRun, "id" | "workspaceId" | "createdAt" | "updatedAt" | "deletedAt" | "approval" | "feedback"> & { approval?: AiRun["approval"] }): string;
  setRunFeedback(runId: string, feedback: "up" | "down"): void;
  resolveRun(runId: string, approval: "approved" | "dismissed"): void;
  markRunTool(runId: string, tool: string, kind?: AiRun["kind"]): void;
  applyPipelineAction(runId: string, action: PipelineAction): string;
}

export type Store = TalentState & Session & Actions;

const now = () => new Date().toISOString();
const baseRec = (ws: string) => ({ id: uuid(), workspaceId: ws, createdAt: now(), updatedAt: now(), deletedAt: null });
const fresh = (): TalentState & Session => ({ ...createSeed(), userId: null, tourOpen: false });

export const useStore = create<Store>()(
  persist(
    (set, get) => {
      const me = (): User | null => {
        const s = get();
        return s.users.find((u) => u.id === s.userId) ?? null;
      };
      const audit = (action: string, entity: string, entityId: string | null, detail: string) => {
        const s = get();
        set({ audit: [{ ...baseRec(s.workspaceId), actorId: s.userId, action, entity, entityId, detail }, ...s.audit].slice(0, 600) });
      };
      /** Blocked attempts are written to the audit log before the error is raised. */
      const deny = (perm: Permission) => {
        const u = me();
        audit("access.denied", "permission", null, `${u?.name ?? "Anonymous"} was blocked from ${perm}`);
        return new PermissionError(perm);
      };
      const authorize = (...perms: Permission[]) => {
        const u = me();
        if (!perms.some((p) => can(u, p))) throw deny(perms[0]);
        return u!;
      };
      /** A business rule stopped the action: log it, then explain why. */
      const block = (entity: string, entityId: string | null, reason: string): never => {
        audit("rule.blocked", entity, entityId, reason);
        throw new Error(reason);
      };
      const communicate = (c: Omit<Communication, "id" | "workspaceId" | "createdAt" | "updatedAt" | "deletedAt" | "status" | "by"> & { status?: Communication["status"] }) => {
        const s = get();
        set({ communications: [{ ...baseRec(s.workspaceId), ...c, status: c.status ?? "Delivered", by: s.userId } as Communication, ...s.communications].slice(0, 500) });
      };
      const candName = (id: string | null) => {
        const c = get().candidates.find((x) => x.id === id);
        return c ? `${c.firstName} ${c.lastName}` : "candidate";
      };
      const reqOf = (id: string) => get().requisitions.find((r) => r.id === id);
      const appOf = (id: string) => {
        const a = get().applications.find((x) => x.id === id);
        if (!a) throw new Error("Application not found");
        return a;
      };
      const patchApp = (id: string, patch: Partial<Application>) => set((s) => ({ applications: s.applications.map((a) => (a.id === id ? { ...a, ...patch, updatedAt: now() } : a)) }));
      const patchReq = (id: string, patch: Partial<Requisition>) => set((s) => ({ requisitions: s.requisitions.map((r) => (r.id === id ? { ...r, ...patch, updatedAt: now() } : r)) }));
      const patchIv = (id: string, patch: Partial<Interview>) => set((s) => ({ interviews: s.interviews.map((r) => (r.id === id ? { ...r, ...patch, updatedAt: now() } : r)) }));
      const stageEvent = (app: Application, to: Stage, note = "") => {
        const s = get();
        set({ events: [{ ...baseRec(s.workspaceId), applicationId: app.id, candidateId: app.candidateId, requisitionId: app.requisitionId, from: app.stage, to, at: now(), by: s.userId, note }, ...s.events] });
        patchApp(app.id, { stage: to, stageSince: now() });
      };
      const addTask = (t: Pick<RecruitTask, "kind" | "title"> & Partial<RecruitTask>, dueInHours = 24) => {
        const s = get();
        const task: RecruitTask = { ...baseRec(s.workspaceId), ref: `TSK-${1500 + s.tasks.length + Math.floor(Math.random() * 30)}`, assigneeId: s.userId, candidateId: null, requisitionId: null, applicationId: null, interviewId: null, dueAt: new Date(Date.now() + dueInHours * 3_600_000).toISOString(), status: "Open", priority: "Normal", source: "Staff", completedAt: null, ...t };
        set({ tasks: [task, ...s.tasks] });
        return task;
      };
      const closeTasks = (match: (t: RecruitTask) => boolean) => set((s) => ({ tasks: s.tasks.map((t) => (t.status === "Open" && match(t) ? { ...t, status: "Done", completedAt: now(), updatedAt: now() } : t)) }));
      /** Hiring managers and interviewers may only act on their own client's records. */
      const clientScope = (u: User, reqId: string) => {
        if ((u.role === "client" || u.role === "interviewer") && reqOf(reqId)?.clientId !== u.clientId) throw deny("jobs.view");
      };
      const hmContact = (reqId: string) => get().contacts.find((c) => c.id === reqOf(reqId)?.hiringManagerId);

      return {
        ...fresh(),

        signIn(userId) {
          set({ userId });
          if (userId) audit("auth.login", "user", userId, `${get().users.find((u) => u.id === userId)?.name} signed in`);
        },
        setTour(open) {
          set({ tourOpen: open });
        },
        reset() {
          set({ ...fresh() });
          audit("workspace.reset", "workspace", null, "Starting data restored");
        },
        log(action, entity, detail) {
          audit(action, entity, null, detail);
        },
        updateSettings(patch) {
          authorize("settings.manage");
          set((s) => ({ settings: { ...s.settings, ...patch } }));
          audit("settings.update", "settings", null, Object.keys(patch).join(", "));
        },

        /* ── Clients & jobs ── */
        updateClientTerms(clientId, patch) {
          authorize("clients.manage");
          if (patch.feePct !== undefined && (patch.feePct < 5 || patch.feePct > 35)) block("client", clientId, "Fee must be between 5% and 35%");
          set((s) => ({ clients: s.clients.map((c) => (c.id === clientId ? { ...c, ...patch, updatedAt: now() } : c)) }));
          audit("client.update", "client", clientId, Object.entries(patch).map(([k, v]) => `${k}=${v}`).join(", "));
        },
        createRequisition(input) {
          const u = authorize("jobs.create");
          const s = get();
          const clientId = u.role === "client" ? u.clientId! : input.clientId;
          const client = s.clients.find((c) => c.id === clientId);
          if (!client) block("requisition", null, "Choose a client");
          if (!input.title.trim()) block("requisition", null, "Add a job title");
          if (!input.criteria.length) block("requisition", null, "Add at least one criterion");
          if (!input.criteria.some((c) => c.must)) block("requisition", null, "Mark at least one criterion as a must-have");
          if (input.salaryMin && input.salaryMax && input.salaryMin > input.salaryMax) block("requisition", null, "Salary minimum is above the maximum");
          const hm = u.role === "client" ? s.contacts.find((c) => c.userId === u.id) : s.contacts.find((c) => c.clientId === clientId && c.primary);
          const isClient = u.role === "client";
          const ref = `JOB-${2400 + s.requisitions.length}`;
          const req: Requisition = {
            ...baseRec(s.workspaceId),
            ref,
            clientId: clientId!,
            hiringManagerId: hm?.id ?? null,
            title: input.title.trim(),
            department: input.department,
            location: input.location,
            workMode: input.workMode,
            employment: input.employment,
            openings: Math.max(1, input.openings),
            salaryMin: input.salaryMin,
            salaryMax: input.salaryMax,
            feePct: client!.feePct,
            priority: input.priority,
            status: isClient ? "Intake" : "Open",
            recruiterId: isClient ? client!.ownerId : u.id,
            sourcerId: null,
            brief: input.brief,
            criteria: input.criteria,
            openedAt: isClient ? null : now(),
            targetFillDate: input.targetFillDate,
            filledAt: null,
            approvals: [{ at: now(), by: u.id, action: isClient ? "Job order submitted" : "Job order created", note: input.aiRunId ? "Criteria drafted with the Role Brief Assistant" : "" }],
            scenario: isClient && client!.id === s.clients[0].id && s.requisitions.every((r) => r.scenario !== "primary") ? "primary" : undefined,
          };
          set({ requisitions: [req, ...s.requisitions] });
          if (isClient) addTask({ kind: "Client update", title: `Review new job order — ${req.title} (${client!.name})`, assigneeId: client!.ownerId, requisitionId: req.id, priority: "High", source: "System" }, 4);
          audit("requisition.create", "requisition", req.id, `${ref} ${req.title} for ${client!.name}${isClient ? " (awaiting agency acceptance)" : ""}`);
          return req.id;
        },
        acceptRequisition(reqId, recruiterId) {
          const u = authorize("jobs.approve");
          const r = reqOf(reqId);
          if (!r) throw new Error("Job not found");
          if (r.status !== "Intake") block("requisition", reqId, "Only new job orders awaiting acceptance can be accepted");
          const client = get().clients.find((c) => c.id === r.clientId)!;
          patchReq(reqId, { status: "Open", openedAt: now(), recruiterId, targetFillDate: r.targetFillDate ?? isoDate(addDays(new Date(), 45)), approvals: [...r.approvals, { at: now(), by: u.id, action: "Accepted", note: `Fee ${client.feePct}% · ${client.guaranteeDays}-day guarantee` }] });
          closeTasks((t) => t.requisitionId === reqId && t.kind === "Client update" && t.title.startsWith("Review new job order"));
          const hm = hmContact(reqId);
          if (hm) communicate({ channel: "Email", direction: "Outbound", to: hm.email, subject: `We're on it: ${r.title}`, body: `Thanks for the brief — ${get().users.find((x) => x.id === recruiterId)?.name} will lead the search. Terms: ${client.feePct}% fee, ${client.guaranteeDays}-day guarantee.`, candidateId: null, clientId: r.clientId, requisitionId: reqId, template: "job-accepted" });
          audit("requisition.accept", "requisition", reqId, `${r.ref} accepted and opened`);
        },
        setRequisitionStatus(reqId, status, note) {
          const u = authorize("jobs.manage");
          const r = reqOf(reqId)!;
          if (status === "Filled" && !get().placements.some((p) => p.requisitionId === reqId)) block("requisition", reqId, "A job can only be marked filled once a placement is recorded");
          if ((status === "Closed" || status === "On hold") && !note.trim()) block("requisition", reqId, "Add a reason");
          patchReq(reqId, { status, approvals: [...r.approvals, { at: now(), by: u.id, action: status === "Open" ? "Reopened" : status, note }] });
          audit("requisition.status", "requisition", reqId, `${r.ref} → ${status}${note ? ` (${note})` : ""}`);
        },
        updateCriteria(reqId, criteria) {
          authorize("jobs.manage");
          if (!criteria.some((c) => c.must)) block("requisition", reqId, "Keep at least one must-have criterion");
          if (criteria.some((c) => c.weight < 1 || c.weight > 5)) block("requisition", reqId, "Weights must be between 1 and 5");
          patchReq(reqId, { criteria });
          audit("requisition.criteria", "requisition", reqId, `${criteria.length} criteria saved`);
        },
        assignRecruiter(reqId, userId, via) {
          authorize("jobs.manage", "ai.approve");
          const r = reqOf(reqId)!;
          const to = get().users.find((u) => u.id === userId && u.role === "recruiter");
          if (!to) block("requisition", reqId, "Choose a recruiter");
          patchReq(reqId, { recruiterId: userId, approvals: [...r.approvals, { at: now(), by: get().userId, action: "Reassigned", note: `To ${to!.name}${via ? ` (${via})` : ""}` }] });
          set((s) => ({ applications: s.applications.map((a) => (a.requisitionId === reqId ? { ...a, ownerId: userId } : a)) }));
          audit("requisition.assign", "requisition", reqId, `${r.ref} assigned to ${to!.name}`);
        },

        /* ── Candidates ── */
        importCandidate(input, mergeIntoId) {
          const u = authorize("candidates.create");
          const s = get();
          if (!input.firstName.trim() || !input.lastName.trim()) block("candidate", null, "First and last name are required");
          if (input.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.email)) block("candidate", null, "Email address isn't valid");
          const dup = findDuplicate(s.candidates, input.email, input.phone, `${input.firstName} ${input.lastName}`);
          if (dup && !mergeIntoId) {
            audit("candidate.duplicate_detected", "candidate", dup.id, `Import matched existing profile ${dup.ref}`);
            throw new DuplicateCandidateError(dup);
          }
          let id: string;
          if (mergeIntoId) {
            const existing = s.candidates.find((c) => c.id === mergeIntoId)!;
            const skills = [...existing.skills];
            for (const sk of input.skills) {
              const i = skills.findIndex((x) => x.name === sk.name);
              if (i >= 0) skills[i] = { ...skills[i], years: Math.max(skills[i].years, sk.years), evidence: sk.evidence || skills[i].evidence };
              else skills.push(sk);
            }
            set({ candidates: s.candidates.map((c) => (c.id === mergeIntoId ? { ...c, skills, headline: input.headline || c.headline, currentEmployer: input.currentEmployer || c.currentEmployer, yearsExperience: Math.max(c.yearsExperience, input.yearsExperience), certifications: [...new Set([...c.certifications, ...input.certifications])], updatedAt: now(), lastContactAt: now() } : c)) });
            id = mergeIntoId;
            audit("candidate.merge", "candidate", id, `Updated ${existing.ref} from a new CV instead of creating a duplicate`);
          } else {
            const c: Candidate = {
              ...baseRec(s.workspaceId),
              ref: `CAN-${5100 + s.candidates.length}`,
              firstName: input.firstName.trim(),
              lastName: input.lastName.trim(),
              email: input.email.trim(),
              phone: input.phone.trim(),
              location: input.location || "—",
              headline: input.headline,
              currentEmployer: input.currentEmployer,
              yearsExperience: input.yearsExperience,
              skills: input.skills,
              certifications: input.certifications,
              education: input.education,
              workPreference: input.workPreference,
              willingToRelocate: input.willingToRelocate,
              salaryExpectation: input.salaryExpectation,
              noticeWeeks: input.noticeWeeks,
              availability: "Actively looking",
              source: input.source,
              ownerId: u.id,
              tags: [],
              hue: Math.floor(Math.random() * 360),
              lastContactAt: now(),
            };
            set({ candidates: [c, ...s.candidates] });
            id = c.id;
            const consents: Consent[] = [];
            consents.push({ ...baseRec(s.workspaceId), candidateId: id, purpose: "Representation to clients", status: input.consent.representation ? "Granted" : "Pending", capturedVia: input.consent.via, grantedAt: input.consent.representation ? now() : null, expiresAt: input.consent.representation ? isoDate(addDays(new Date(), 365)) : null, withdrawnAt: null });
            if (input.consent.talentPool) consents.push({ ...baseRec(s.workspaceId), candidateId: id, purpose: "Talent pool & future roles", status: "Granted", capturedVia: input.consent.via, grantedAt: now(), expiresAt: isoDate(addDays(new Date(), 730)), withdrawnAt: null });
            set((st) => ({ consents: [...consents, ...st.consents] }));
            audit("candidate.create", "candidate", id, `${c.ref} ${c.firstName} ${c.lastName} added${input.cv ? ` from ${input.cv.fileName}` : ""}`);
          }
          if (input.cv) {
            set((st) => ({ cvs: [{ ...baseRec(st.workspaceId), candidateId: id, fileName: input.cv!.fileName, text: input.cv!.text, parsedBy: input.cv!.parsedBy, fieldsTotal: input.cv!.fieldsTotal, fieldsCorrected: input.cv!.fieldsCorrected, uploadedBy: u.id }, ...st.cvs] }));
            if (input.cv.fieldsCorrected) audit("cv.corrected", "cv_document", id, `${input.cv.fieldsCorrected} of ${input.cv.fieldsTotal} extracted fields corrected`);
          }
          if (input.requisitionId && !get().applications.some((a) => a.candidateId === id && a.requisitionId === input.requisitionId)) get().addToPipeline(id, input.requisitionId, "CV import");
          return id;
        },
        updateCandidate(candidateId, patch) {
          authorize("candidates.edit");
          set((s) => ({ candidates: s.candidates.map((c) => (c.id === candidateId ? { ...c, ...patch, updatedAt: now() } : c)) }));
          audit("candidate.update", "candidate", candidateId, Object.keys(patch).join(", "));
        },
        requestConsent(candidateId) {
          authorize("candidates.edit");
          const c = get().candidates.find((x) => x.id === candidateId)!;
          communicate({ channel: "Email", direction: "Outbound", to: c.email, subject: "Can we represent you to our clients?", body: `Hi ${c.firstName}, before we share your profile with any employer we need your permission. You can review and confirm it in your candidate portal — it takes a minute, and you can withdraw it at any time.`, candidateId, clientId: null, requisitionId: null, template: "consent-request" });
          addTask({ kind: "Consent request", title: `Consent requested — ${c.firstName} ${c.lastName}`, candidateId, priority: "Normal", source: "System" }, 48);
          audit("consent.request", "consent", candidateId, `Consent requested from ${c.firstName} ${c.lastName}`);
        },
        recordConsent(candidateId, purpose, via) {
          authorize("candidates.edit");
          const s = get();
          set({ consents: [{ ...baseRec(s.workspaceId), candidateId, purpose, status: "Granted", capturedVia: via, grantedAt: now(), expiresAt: isoDate(addDays(new Date(), purpose === "Representation to clients" ? 365 : 730)), withdrawnAt: null }, ...s.consents] });
          audit("consent.grant", "consent", candidateId, `${purpose} recorded (${via})`);
        },
        setMyConsent(purpose, grant) {
          const u = authorize("portal.use");
          const s = get();
          const cid = u.candidateId!;
          set({ consents: [{ ...baseRec(s.workspaceId), candidateId: cid, purpose, status: grant ? "Granted" : "Withdrawn", capturedVia: "Candidate portal", grantedAt: grant ? now() : null, expiresAt: grant ? isoDate(addDays(new Date(), purpose === "Representation to clients" ? 365 : 730)) : null, withdrawnAt: grant ? null : now() }, ...s.consents] });
          if (grant) closeTasks((t) => t.kind === "Consent request" && t.candidateId === cid);
          const owner = s.candidates.find((c) => c.id === cid)?.ownerId;
          if (purpose === "Representation to clients")
            addTask({ kind: "Candidate follow-up", title: `${candName(cid)} ${grant ? "gave" : "withdrew"} consent to be represented`, assigneeId: owner ?? null, candidateId: cid, priority: grant ? "High" : "Urgent", source: "System" }, 8);
          audit(grant ? "consent.grant" : "consent.withdraw", "consent", cid, `${purpose} ${grant ? "granted" : "withdrawn"} in the candidate portal`);
        },

        /* ── Pipeline ── */
        addToPipeline(candidateId, reqId, via) {
          authorize("pipeline.add");
          const s = get();
          const r = reqOf(reqId);
          if (!r || !["Open", "Intake"].includes(r.status)) block("application", null, "Candidates can only be added to open jobs");
          if (s.applications.some((a) => a.candidateId === candidateId && a.requisitionId === reqId && !["Rejected", "Withdrawn"].includes(a.stage))) block("application", null, `${candName(candidateId)} is already in this pipeline`);
          const cand = s.candidates.find((c) => c.id === candidateId)!;
          const m = matchCandidate(cand, r!);
          const app: Application = { ...baseRec(s.workspaceId), ref: `APP-${8800 + s.applications.length}`, candidateId, requisitionId: reqId, stage: "Sourced", stageSince: now(), shortlisted: false, score: m.score, ownerId: r!.recruiterId, rejectReason: null, source: via === "Talent pool" ? "Talent pool" : cand.source };
          set({ applications: [app, ...s.applications], events: [{ ...baseRec(s.workspaceId), applicationId: app.id, candidateId, requisitionId: reqId, from: null, to: "Sourced", at: now(), by: s.userId, note: via ?? "" }, ...s.events] });
          audit("pipeline.add", "application", app.id, `${candName(candidateId)} added to ${r!.ref}${via ? ` via ${via}` : ""}`);
          return app.id;
        },
        toggleShortlist(appId) {
          authorize("pipeline.add");
          const a = appOf(appId);
          patchApp(appId, { shortlisted: !a.shortlisted });
          audit(a.shortlisted ? "pipeline.unshortlist" : "pipeline.shortlist", "application", appId, `${candName(a.candidateId)} ${a.shortlisted ? "removed from" : "added to"} the shortlist`);
        },
        recordMatch(appId, weights) {
          authorize("pipeline.add", "candidates.view");
          const s = get();
          const a = appOf(appId);
          const r = reqOf(a.requisitionId)!;
          const m = matchCandidate(s.candidates.find((c) => c.id === a.candidateId)!, r, weights);
          set({ matches: [{ ...baseRec(s.workspaceId), applicationId: appId, candidateId: a.candidateId, requisitionId: a.requisitionId, score: m.score, mustMet: m.mustMet, mustTotal: m.mustTotal, weights, evaluatedBy: s.userId }, ...s.matches] });
          patchApp(appId, { score: m.score });
          return m.score;
        },
        moveStage(appId, to, note) {
          const a = appOf(appId);
          const check = canMove(get(), a, to);
          if (to === "Rejected" || to === "Withdrawn") authorize("pipeline.reject");
          else if (a.stage === "Sourced" && to === "Screened") authorize("pipeline.add");
          else authorize("pipeline.advance");
          if (!check.ok) block("application", appId, check.reason!);
          if (check.via === "submit") block("application", appId, "Use “Submit to client” so the client receives the profile");
          if (check.via === "offer") block("application", appId, "Use “Create offer” to move this candidate to Offer");
          if (check.via === "reject") block("application", appId, "Choose a rejection reason");
          stageEvent(a, to, note);
          if (to === "Screened") patchApp(appId, { shortlisted: a.shortlisted });
          audit("pipeline.move", "application", appId, `${candName(a.candidateId)}: ${a.stage} → ${to}`);
        },
        rejectApplication(appId, reason, note) {
          authorize("pipeline.reject");
          const a = appOf(appId);
          const check = canMove(get(), a, "Rejected");
          if (!check.ok) block("application", appId, check.reason!);
          const withdrew = reason === "Candidate withdrew";
          stageEvent(a, withdrew ? "Withdrawn" : "Rejected", note ?? reason);
          patchApp(appId, { rejectReason: reason, shortlisted: false });
          const c = get().candidates.find((x) => x.id === a.candidateId)!;
          if (!withdrew && ["Submitted", "Interview", "Offer"].includes(a.stage))
            communicate({ channel: "Email", direction: "Outbound", to: c.email, subject: `Update on ${reqOf(a.requisitionId)?.title}`, body: `Hi ${c.firstName}, thank you for your time on this process. The client has decided not to progress this time. We'll keep you in mind for suitable roles — reply if you'd like feedback.`, candidateId: c.id, clientId: null, requisitionId: a.requisitionId, template: "rejection" });
          audit(withdrew ? "pipeline.withdraw" : "pipeline.reject", "application", appId, `${candName(a.candidateId)} — ${reason}`);
        },
        submitToClient(appId, summary) {
          authorize("submissions.create");
          const s = get();
          const a = appOf(appId);
          if (a.stage !== "Screened") block("application", appId, "Screen the candidate before submitting them to the client");
          if (!canRepresent(s.consents, a.candidateId)) block("application", appId, `${candName(a.candidateId)} hasn't given consent to be represented to clients — request consent first`);
          const check = canMove(s, a, "Submitted");
          if (!check.ok) block("application", appId, check.reason!);
          if (summary.trim().length < 20) block("application", appId, "Add a short summary for the client (at least 20 characters)");
          if (s.submissions.some((x) => x.applicationId === appId)) block("application", appId, "This candidate has already been submitted");
          const r = reqOf(a.requisitionId)!;
          set({ submissions: [{ ...baseRec(s.workspaceId), applicationId: appId, candidateId: a.candidateId, requisitionId: a.requisitionId, summary: summary.trim(), submittedBy: s.userId, submittedAt: now(), clientDecision: "Pending", decidedAt: null, decidedBy: null, decisionNote: "" }, ...s.submissions] });
          stageEvent(a, "Submitted");
          patchApp(appId, { shortlisted: true });
          const hm = hmContact(a.requisitionId);
          communicate({ channel: "Email", direction: "Outbound", to: hm?.email ?? "", subject: `Candidate for ${r.title}: ${candName(a.candidateId)}`, body: summary.trim(), candidateId: a.candidateId, clientId: r.clientId, requisitionId: r.id, template: "submission" });
          audit("submission.create", "submission", appId, `${candName(a.candidateId)} submitted to ${s.clients.find((c) => c.id === r.clientId)?.name} for ${r.ref}`);
        },
        reviewSubmission(submissionId, decision, note) {
          const u = authorize("submissions.review");
          const s = get();
          const sub = s.submissions.find((x) => x.id === submissionId);
          if (!sub) throw new Error("Submission not found");
          clientScope(u, sub.requisitionId);
          if (sub.clientDecision !== "Pending") block("submission", submissionId, "This profile has already been reviewed");
          if (decision === "Declined" && note.trim().length < 5) block("submission", submissionId, "Please add a short reason so the recruiter can refine the search");
          set({ submissions: s.submissions.map((x) => (x.id === submissionId ? { ...x, clientDecision: decision, decidedAt: now(), decidedBy: u.id, decisionNote: note, updatedAt: now() } : x)) });
          const a = appOf(sub.applicationId);
          const r = reqOf(sub.requisitionId)!;
          if (decision === "Interview requested") {
            stageEvent(a, "Interview", "Client requested an interview");
            addTask({ kind: "Schedule interview", title: `Schedule interview — ${candName(a.candidateId)} (${r.title})`, assigneeId: r.recruiterId, candidateId: a.candidateId, requisitionId: r.id, applicationId: a.id, priority: "High", source: "System" }, 24);
          } else {
            stageEvent(a, "Rejected", note);
            patchApp(a.id, { rejectReason: "Client declined after review", shortlisted: false });
          }
          audit("submission.review", "submission", submissionId, `${u.name}: ${decision} — ${candName(a.candidateId)}${note ? ` (${note})` : ""}`);
        },

        /* ── Interviews & feedback ── */
        createInterview(input) {
          authorize("interviews.schedule");
          const s = get();
          const a = appOf(input.applicationId);
          if (a.stage !== "Interview") block("interview", null, "The client needs to request an interview first");
          if (!input.interviewerIds.length) block("interview", null, "Add at least one interviewer");
          if (!input.slotIds.length) block("interview", null, "Propose at least one time slot");
          const valid = commonSlots(input.interviewerIds, s.interviews, new Date(), { limit: 30, durationMin: input.durationMin });
          if (input.slotIds.some((id) => !valid.some((v) => v.id === id))) block("interview", null, "One of the proposed slots is no longer free for every interviewer — refresh the slots");
          const iv: Interview = { ...baseRec(s.workspaceId), ref: `INT-${300 + s.interviews.length}`, applicationId: a.id, candidateId: a.candidateId, requisitionId: a.requisitionId, round: input.round, format: input.format, interviewerIds: input.interviewerIds, start: null, durationMin: input.durationMin, status: "Proposed", candidateSlots: [], proposedSlotIds: input.slotIds, location: input.format === "Video" ? "Video call (link sent with invite)" : input.format === "Phone" ? "Phone" : `${s.clients.find((c) => c.id === reqOf(a.requisitionId)?.clientId)?.name} offices`, remindersSent: 0, rescheduledFrom: null, createdBy: s.userId };
          set({ interviews: [iv, ...s.interviews] });
          const c = s.candidates.find((x) => x.id === a.candidateId)!;
          communicate({ channel: "Email", direction: "Outbound", to: c.email, subject: input.subject, body: input.body, candidateId: c.id, clientId: null, requisitionId: a.requisitionId, template: "interview-invite" });
          closeTasks((t) => t.kind === "Schedule interview" && t.applicationId === a.id);
          addTask({ kind: "Schedule interview", title: `Confirm interview time — ${c.firstName} ${c.lastName}`, candidateId: c.id, requisitionId: a.requisitionId, applicationId: a.id, interviewId: iv.id, priority: "High", source: input.aiRunId ? "AI (approved)" : "Staff" }, 24);
          audit("interview.propose", "interview", iv.id, `${iv.ref}: ${input.slotIds.length} slots proposed to ${c.firstName} ${c.lastName}${input.aiRunId ? " (invitation drafted by the Interview Coordinator)" : ""}`);
          return iv.id;
        },
        confirmSlot(interviewId, slotId) {
          const u = me();
          const iv = get().interviews.find((x) => x.id === interviewId)!;
          if (u?.role === "candidate") {
            authorize("portal.use");
            if (u.candidateId !== iv.candidateId) throw deny("portal.use");
          } else authorize("interviews.schedule");
          if (!["Proposed", "Awaiting availability"].includes(iv.status)) block("interview", interviewId, "This interview isn't waiting for a time");
          const slots = commonSlots(iv.interviewerIds, get().interviews, new Date(), { limit: 30, durationMin: iv.durationMin });
          const slot = slots.find((x) => x.id === slotId);
          if (!slot) block("interview", interviewId, "That slot is no longer free — choose another");
          patchIv(interviewId, { status: "Scheduled", start: slot!.start });
          const c = get().candidates.find((x) => x.id === iv.candidateId)!;
          const r = reqOf(iv.requisitionId)!;
          communicate({ channel: "Email", direction: "Outbound", to: c.email, subject: `Interview confirmed: ${r.title}`, body: `Your ${iv.round.toLowerCase()} is confirmed for ${slotLabel(slot!)} (${iv.format.toLowerCase()}). We'll send a reminder the day before.`, candidateId: c.id, clientId: r.clientId, requisitionId: r.id, template: "interview-confirmed" });
          for (const uid of iv.interviewerIds) {
            const who = get().users.find((x) => x.id === uid);
            if (who) communicate({ channel: "Email", direction: "Outbound", to: who.email, subject: `Calendar invite: ${c.firstName} ${c.lastName} — ${r.title}`, body: `${slotLabel(slot!)} · ${iv.durationMin} min · ${iv.location}. Structured feedback form opens after the interview.`, candidateId: c.id, clientId: r.clientId, requisitionId: r.id, template: "interviewer-invite" });
          }
          closeTasks((t) => t.interviewId === interviewId && t.kind === "Schedule interview");
          // Feedback forms are created for each interviewer, due within the SLA after the interview
          const s = get();
          const due = new Date(new Date(slot!.start).getTime() + (iv.durationMin * 60 + s.settings.feedbackSlaHours * 3600) * 1000).toISOString();
          const forms: FeedbackForm[] = iv.interviewerIds.map((uid) => ({ ...baseRec(s.workspaceId), interviewId, applicationId: iv.applicationId, reviewerId: uid, dueAt: due, submittedAt: null, ratings: {}, recommendation: null, strengths: "", concerns: "" }));
          set({ feedback: [...forms, ...s.feedback.filter((f) => f.interviewId !== interviewId)] });
          audit("interview.schedule", "interview", interviewId, `${iv.ref} scheduled for ${slotLabel(slot!)}${u?.role === "candidate" ? " (chosen by the candidate)" : ""}`);
        },
        requestAvailability(interviewId) {
          authorize("interviews.schedule");
          const iv = get().interviews.find((x) => x.id === interviewId)!;
          const c = get().candidates.find((x) => x.id === iv.candidateId)!;
          communicate({ channel: "Email", direction: "Outbound", to: c.email, subject: "When are you free to interview?", body: `Hi ${c.firstName}, please choose the times that work for you in your candidate portal.`, candidateId: c.id, clientId: null, requisitionId: iv.requisitionId, template: "availability-request" });
          patchIv(interviewId, { remindersSent: iv.remindersSent + 1, status: iv.status === "Awaiting availability" ? "Awaiting availability" : iv.status });
          audit("interview.availability_request", "interview", interviewId, `Availability requested from ${c.firstName} ${c.lastName}`);
        },
        submitAvailability(interviewId, slots) {
          const u = authorize("portal.use");
          const iv = get().interviews.find((x) => x.id === interviewId)!;
          if (u.candidateId !== iv.candidateId) throw deny("portal.use");
          if (!slots.length) block("interview", interviewId, "Choose at least one time");
          const proposals = commonSlots(iv.interviewerIds, get().interviews, new Date(), { limit: 3, candidateSlots: slots, durationMin: iv.durationMin });
          patchIv(interviewId, { candidateSlots: slots, status: "Proposed", proposedSlotIds: proposals.map((p) => p.id) });
          audit("interview.availability", "interview", interviewId, `${slots.length} availability windows shared by the candidate`);
        },
        sendInterviewReminder(interviewId) {
          authorize("interviews.schedule");
          const iv = get().interviews.find((x) => x.id === interviewId)!;
          const c = get().candidates.find((x) => x.id === iv.candidateId)!;
          communicate({ channel: "SMS", direction: "Outbound", to: c.phone, subject: "Interview reminder", body: `Reminder: your interview is ${iv.start ? slotLabel({ start: iv.start }) : "being arranged"}. Reply if you need to change it.`, candidateId: c.id, clientId: null, requisitionId: iv.requisitionId, template: "interview-reminder" });
          patchIv(interviewId, { remindersSent: iv.remindersSent + 1 });
          audit("interview.reminder", "interview", interviewId, `Reminder sent to ${c.firstName} ${c.lastName}`);
        },
        rescheduleInterview(interviewId, reason) {
          authorize("interviews.schedule");
          const iv = get().interviews.find((x) => x.id === interviewId)!;
          if (iv.status !== "Scheduled") block("interview", interviewId, "Only scheduled interviews can be rescheduled");
          if (!reason.trim()) block("interview", interviewId, "Add a reason for rescheduling");
          const others = get().interviews.filter((x) => x.id !== interviewId);
          const slots = commonSlots(iv.interviewerIds, others, new Date(Math.max(Date.now(), new Date(iv.start!).getTime())), { limit: 3, durationMin: iv.durationMin });
          patchIv(interviewId, { status: "Proposed", start: null, proposedSlotIds: slots.map((x) => x.id), rescheduledFrom: iv.start });
          set((s) => ({ feedback: s.feedback.filter((f) => !(f.interviewId === interviewId && !f.submittedAt)) }));
          const c = get().candidates.find((x) => x.id === iv.candidateId)!;
          communicate({ channel: "Email", direction: "Outbound", to: c.email, subject: "We need to move your interview", body: `Hi ${c.firstName}, ${reason.trim()}. New times: ${slots.map((x) => slotLabel(x)).join("; ")}. Please pick one in your portal.`, candidateId: c.id, clientId: null, requisitionId: iv.requisitionId, template: "interview-reschedule" });
          audit("interview.reschedule", "interview", interviewId, `${iv.ref} rescheduled — ${reason}`);
        },
        cancelInterview(interviewId, reason) {
          authorize("interviews.schedule");
          const iv = get().interviews.find((x) => x.id === interviewId)!;
          if (["Completed", "Cancelled"].includes(iv.status)) block("interview", interviewId, "This interview is already closed");
          if (!reason.trim()) block("interview", interviewId, "Add a reason");
          patchIv(interviewId, { status: "Cancelled" });
          closeTasks((t) => t.interviewId === interviewId);
          audit("interview.cancel", "interview", interviewId, `${iv.ref} cancelled — ${reason}`);
        },
        submitFeedback(interviewId, input) {
          const u = authorize("feedback.submit");
          const s = get();
          const iv = s.interviews.find((x) => x.id === interviewId)!;
          clientScope(u, iv.requisitionId);
          if (u.role === "interviewer" && !iv.interviewerIds.includes(u.id)) throw deny("feedback.submit");
          if (!["Scheduled", "Completed"].includes(iv.status)) block("feedback_form", interviewId, "Feedback can be recorded once the interview is scheduled or has taken place");
          const missing = s.settings.competencies.filter((k) => !input.ratings[k]);
          if (missing.length) block("feedback_form", interviewId, `Rate every competency (missing: ${missing.join(", ")})`);
          if (!input.strengths.trim() || !input.concerns.trim()) block("feedback_form", interviewId, "Add strengths and concerns — evidence makes feedback fair and useful");
          if (s.feedback.some((f) => f.interviewId === interviewId && f.reviewerId === u.id && f.submittedAt)) block("feedback_form", interviewId, "You've already submitted feedback for this interview");
          const existing = s.feedback.find((f) => f.interviewId === interviewId && f.reviewerId === u.id);
          const form: FeedbackForm = { ...(existing ?? { ...baseRec(s.workspaceId), interviewId, applicationId: iv.applicationId, reviewerId: u.id, dueAt: now() }), submittedAt: now(), ratings: input.ratings, recommendation: input.recommendation, strengths: input.strengths.trim(), concerns: input.concerns.trim(), updatedAt: now() } as FeedbackForm;
          set({ feedback: [form, ...s.feedback.filter((f) => f.id !== form.id)] });
          if (iv.status === "Scheduled") patchIv(interviewId, { status: "Completed" });
          closeTasks((t) => t.kind === "Chase feedback" && t.interviewId === interviewId && s.feedback.every((f) => f.interviewId !== interviewId || f.submittedAt || f.reviewerId === u.id));
          const r = reqOf(iv.requisitionId)!;
          addTask({ kind: "Candidate follow-up", title: `Feedback in from ${u.name} — update ${candName(iv.candidateId)}`, assigneeId: r.recruiterId, candidateId: iv.candidateId, requisitionId: r.id, applicationId: iv.applicationId, interviewId, priority: "High", source: "System" }, 24);
          audit("feedback.submit", "feedback_form", form.id, `${u.name}: ${input.recommendation} for ${candName(iv.candidateId)}`);
        },

        /* ── Offers & placements ── */
        createOffer(appId, input) {
          authorize("offers.manage");
          const s = get();
          const a = appOf(appId);
          const check = canMove(s, a, "Offer");
          if (!check.ok) block("application", appId, check.reason!);
          if (input.baseSalary < 10000) block("offer", null, "Enter the base salary");
          if (!input.startDate || new Date(input.startDate) < new Date(isoDate(new Date()))) block("offer", null, "Start date must be in the future");
          const r = reqOf(a.requisitionId)!;
          const off = { ...baseRec(s.workspaceId), ref: `OFF-${120 + s.offers.length}`, applicationId: appId, candidateId: a.candidateId, requisitionId: a.requisitionId, baseSalary: input.baseSalary, bonusPct: input.bonusPct, startDate: input.startDate, status: "Draft" as const, extendedAt: null, respondBy: null, decidedAt: null, notes: input.notes, exceptionApprovedBy: null, exceptionApprovedAt: null };
          set({ offers: [off, ...s.offers] });
          stageEvent(a, "Offer");
          audit("offer.create", "offer", off.id, `${off.ref} draft for ${candName(a.candidateId)} at £${input.baseSalary.toLocaleString("en-GB")}${offerNeedsApproval(off, r) ? " — above the salary band, needs director approval" : ""}`);
          return off.id;
        },
        approveOfferException(offerId, note) {
          const u = authorize("offers.approve_exception");
          const off = get().offers.find((o) => o.id === offerId)!;
          const r = reqOf(off.requisitionId)!;
          if (!offerNeedsApproval(off, r)) block("offer", offerId, "This offer is within the salary band — no approval needed");
          if (off.status !== "Draft") block("offer", offerId, "Only draft offers can be approved");
          if (note.trim().length < 5) block("offer", offerId, "Record why the exception is justified");
          set((s) => ({ offers: s.offers.map((o) => (o.id === offerId ? { ...o, exceptionApprovedBy: u.id, exceptionApprovedAt: now(), notes: `${o.notes}${o.notes ? " · " : ""}Approved above band: ${note.trim()}`, updatedAt: now() } : o)) }));
          audit("offer.exception_approved", "offer", offerId, `${off.ref}: £${off.baseSalary.toLocaleString("en-GB")} approved above the £${r.salaryMax.toLocaleString("en-GB")} band — ${note}`);
        },
        extendOffer(offerId) {
          authorize("offers.manage");
          const off = get().offers.find((o) => o.id === offerId)!;
          const r = reqOf(off.requisitionId)!;
          if (off.status !== "Draft") block("offer", offerId, "Only draft offers can be extended");
          if (offerNeedsApproval(off, r) && !off.exceptionApprovedBy) block("offer", offerId, `£${off.baseSalary.toLocaleString("en-GB")} is above the job's £${r.salaryMax.toLocaleString("en-GB")} band — a recruitment director must approve it first`);
          set((s) => ({ offers: s.offers.map((o) => (o.id === offerId ? { ...o, status: "Extended", extendedAt: now(), respondBy: isoDate(addDays(new Date(), 5)), updatedAt: now() } : o)) }));
          const c = get().candidates.find((x) => x.id === off.candidateId)!;
          communicate({ channel: "Email", direction: "Outbound", to: c.email, subject: `Your offer: ${r.title}`, body: `Congratulations ${c.firstName} — ${get().clients.find((x) => x.id === r.clientId)?.name} would like to offer you the role at £${off.baseSalary.toLocaleString("en-GB")}${off.bonusPct ? ` plus ${off.bonusPct}% bonus` : ""}, starting ${off.startDate}. Let's talk it through today.`, candidateId: c.id, clientId: r.clientId, requisitionId: r.id, template: "offer" });
          audit("offer.extend", "offer", offerId, `${off.ref} extended to ${c.firstName} ${c.lastName}`);
        },
        recordOfferDecision(offerId, accepted, note) {
          authorize("offers.manage");
          const s = get();
          const off = s.offers.find((o) => o.id === offerId)!;
          if (off.status !== "Extended") block("offer", offerId, "The offer must be extended before recording a decision");
          set({ offers: s.offers.map((o) => (o.id === offerId ? { ...o, status: accepted ? "Accepted" : "Declined", decidedAt: now(), notes: note ? `${o.notes}${o.notes ? " · " : ""}${note}` : o.notes, updatedAt: now() } : o)) });
          const a = appOf(off.applicationId);
          const r = reqOf(off.requisitionId)!;
          if (accepted) {
            const client = s.clients.find((c) => c.id === r.clientId)!;
            const pl = { ...baseRec(s.workspaceId), ref: `PLC-${60 + s.placements.length}`, offerId, applicationId: a.id, candidateId: a.candidateId, requisitionId: r.id, clientId: client.id, recruiterId: r.recruiterId, baseSalary: off.baseSalary, feePct: r.feePct, fee: placementFee(off.baseSalary, r.feePct), startDate: off.startDate, guaranteeEnds: guaranteeEnd(off.startDate, client.guaranteeDays), invoiceStatus: "Not invoiced" as const, status: "Starting" as const, onboarding: { contract_signed: false, references: false, right_to_work: false, equipment: false, start_confirmed: false, first_week_checkin: false }, placedAt: now() };
            set((st) => ({ placements: [pl, ...st.placements], candidates: st.candidates.map((c) => (c.id === a.candidateId ? { ...c, availability: "Placed" } : c)) }));
            stageEvent(appOf(a.id), "Placed", "Offer accepted");
            const filled = get().placements.filter((p) => p.requisitionId === r.id).length >= r.openings;
            if (filled) patchReq(r.id, { status: "Filled", filledAt: now(), approvals: [...r.approvals, { at: now(), by: s.userId, action: "Filled", note: `${candName(a.candidateId)} placed` }] });
            addTask({ kind: "Onboarding", title: `Onboarding checklist — ${candName(a.candidateId)}`, candidateId: a.candidateId, requisitionId: r.id, applicationId: a.id, priority: "High", source: "System" }, 48);
            audit("placement.create", "placement", pl.id, `${pl.ref}: ${candName(a.candidateId)} placed at ${client.name} — fee £${pl.fee.toLocaleString("en-GB")}`);
          } else {
            stageEvent(a, "Withdrawn", note || "Offer declined");
            patchApp(a.id, { rejectReason: "Candidate withdrew" });
            audit("offer.declined", "offer", offerId, `${off.ref} declined${note ? ` — ${note}` : ""}`);
          }
        },
        toggleOnboarding(placementId, key) {
          authorize("placements.manage");
          set((s) => ({ placements: s.placements.map((p) => (p.id === placementId ? { ...p, onboarding: { ...p.onboarding, [key]: !p.onboarding[key] }, updatedAt: now() } : p)) }));
          audit("placement.onboarding", "placement", placementId, key);
        },
        setInvoiceStatus(placementId, status) {
          authorize("placements.manage");
          set((s) => ({ placements: s.placements.map((p) => (p.id === placementId ? { ...p, invoiceStatus: status, updatedAt: now() } : p)) }));
          audit("placement.invoice", "placement", placementId, status);
        },

        /* ── Tasks & communications ── */
        createTask(input) {
          authorize("tasks.view");
          if (!input.title.trim()) block("task", null, "Add a title");
          const t = addTask({ ...input, source: input.source ?? "Staff" }, input.dueInHours ?? 24);
          audit("task.create", "task", t.id, t.title);
          return t.id;
        },
        completeTask(taskId) {
          authorize("tasks.view");
          closeTasks((t) => t.id === taskId);
          audit("task.complete", "task", taskId, get().tasks.find((t) => t.id === taskId)?.title ?? "");
        },
        sendClientReport(clientId, subject, body, aiRunId) {
          const u = authorize("reports.client");
          if (u.role === "client") throw deny("clients.manage");
          const client = get().clients.find((c) => c.id === clientId)!;
          const hm = get().contacts.find((c) => c.clientId === clientId && c.primary);
          if (body.trim().length < 40) block("communication", null, "The report is too short to send");
          // Only consented candidates may be named in a client update
          const named = get().candidates.filter((c) => body.includes(`${c.firstName} ${c.lastName}`));
          const blocked = named.filter((c) => !canRepresent(get().consents, c.id) && !get().submissions.some((x) => x.candidateId === c.id));
          if (blocked.length) block("communication", null, `Remove ${blocked.map((c) => `${c.firstName} ${c.lastName}`).join(", ")} — no consent to share their details with clients`);
          communicate({ channel: "Email", direction: "Outbound", to: hm?.email ?? "", subject, body, candidateId: null, clientId, requisitionId: null, template: "client-report" });
          closeTasks((t) => t.kind === "Client update" && Boolean(t.requisitionId) && reqOf(t.requisitionId!)?.clientId === clientId && !t.title.startsWith("Review new job order"));
          audit("report.client_sent", "communication", clientId, `Pipeline report sent to ${client.name}${aiRunId ? " (drafted by the Recruiter Copilot)" : ""}`);
        },
        sendCandidateMessage(candidateId, subject, body) {
          authorize("candidates.edit");
          const c = get().candidates.find((x) => x.id === candidateId)!;
          if (!subject.trim() || !body.trim()) block("communication", null, "Add a subject and a message");
          if (consentFor(get().consents, candidateId, "Representation to clients")?.status === "Withdrawn") block("communication", candidateId, `${c.firstName} ${c.lastName} has withdrawn consent — they can't be contacted about roles`);
          communicate({ channel: "Email", direction: "Outbound", to: c.email, subject, body, candidateId, clientId: null, requisitionId: null, template: null });
          set((s) => ({ candidates: s.candidates.map((x) => (x.id === candidateId ? { ...x, lastContactAt: now() } : x)) }));
          audit("communication.send", "communication", candidateId, `Message to ${c.firstName} ${c.lastName}: ${subject}`);
        },

        /* ── AI ── */
        recordAiRun(run) {
          const s = get();
          const r: AiRun = { ...baseRec(s.workspaceId), ...run, approval: run.approval ?? (run.kind === "awaiting-approval" ? "pending" : null), feedback: null };
          set({ aiRuns: [r, ...s.aiRuns].slice(0, 300) });
          audit("ai.run", "ai_run", r.id, `${run.agent} · ${run.mode === "live" ? run.model : "rules engine"} · ${run.validation}`);
          return r.id;
        },
        setRunFeedback(runId, feedback) {
          set((s) => ({ aiRuns: s.aiRuns.map((r) => (r.id === runId ? { ...r, feedback } : r)) }));
          audit("ai.feedback", "ai_run", runId, feedback === "up" ? "Helpful" : "Not helpful");
        },
        resolveRun(runId, approval) {
          authorize("ai.approve");
          set((s) => ({ aiRuns: s.aiRuns.map((x) => (x.id === runId ? { ...x, approval, kind: approval === "approved" ? "completed" : x.kind } : x)) }));
          audit(`ai.${approval}`, "ai_run", runId, `AI output ${approval}`);
        },
        markRunTool(runId, tool, kind) {
          set((s) => ({ aiRuns: s.aiRuns.map((x) => (x.id === runId ? { ...x, tools: [...x.tools, tool], kind: kind ?? x.kind, approval: kind === "completed" && x.approval === "pending" ? "approved" : x.approval } : x)) }));
        },
        applyPipelineAction(runId, action) {
          authorize("ai.approve");
          const s = get();
          let result = "";
          if (action.kind === "chase-feedback" && action.feedbackId) {
            const f = s.feedback.find((x) => x.id === action.feedbackId);
            if (!f || f.submittedAt) throw new Error("Feedback has already arrived — re-run the analyst");
            const who = s.users.find((u) => u.id === f.reviewerId);
            communicate({ channel: "Email", direction: "Outbound", to: who?.email ?? "", subject: `Feedback needed: ${candName(action.candidateId ?? null)}`, body: `Hi ${who?.name.split(" ")[0]}, could you add your interview feedback today? The candidate is waiting to hear back and the form takes five minutes.`, candidateId: action.candidateId ?? null, clientId: reqOf(action.requisitionId!)?.clientId ?? null, requisitionId: action.requisitionId ?? null, template: "feedback-chase" });
            addTask({ kind: "Chase feedback", title: `Feedback chased — ${who?.name} for ${candName(action.candidateId ?? null)}`, assigneeId: reqOf(action.requisitionId!)?.recruiterId ?? null, candidateId: action.candidateId ?? null, requisitionId: action.requisitionId ?? null, applicationId: action.applicationId ?? null, interviewId: f.interviewId, priority: "High", source: "AI (approved)" }, 24);
            result = "Reminder sent";
          } else if (action.kind === "nudge-client" && action.applicationId) {
            const hm = hmContact(action.requisitionId!);
            communicate({ channel: "Email", direction: "Outbound", to: hm?.email ?? "", subject: `Waiting on your review: ${candName(action.candidateId ?? null)}`, body: `Hi ${hm?.name.split(" ")[0]}, a quick nudge on ${candName(action.candidateId ?? null)} — strong candidates are moving quickly at the moment. Can you review today?`, candidateId: action.candidateId ?? null, clientId: reqOf(action.requisitionId!)?.clientId ?? null, requisitionId: action.requisitionId ?? null, template: "client-nudge" });
            result = "Client nudged";
          } else if (action.kind === "follow-up" && action.candidateId) {
            addTask({ kind: "Candidate follow-up", title: `Follow up — ${candName(action.candidateId)}`, assigneeId: reqOf(action.requisitionId!)?.recruiterId ?? null, candidateId: action.candidateId, requisitionId: action.requisitionId ?? null, applicationId: action.applicationId ?? null, priority: "High", source: "AI (approved)" }, 8);
            result = "Follow-up task created";
          } else if (action.kind === "request-availability" && action.interviewId) {
            get().requestAvailability(action.interviewId);
            result = "Availability re-requested";
          } else if (action.kind === "request-consent" && action.candidateId) {
            get().requestConsent(action.candidateId);
            result = "Consent requested";
          } else if (action.kind === "rebalance" && action.requisitionId && action.toUserId) {
            get().assignRecruiter(action.requisitionId, action.toUserId, "approved AI recommendation");
            result = "Job reassigned";
          } else throw new Error("This action is no longer valid — re-run the analyst");
          set((st) => ({ aiRuns: st.aiRuns.map((r) => (r.id === runId ? { ...r, approval: "approved", kind: "completed", tools: [...r.tools, `applied:${action.id}`] } : r)) }));
          audit("ai.action_applied", "ai_run", runId, `${action.title} — ${result}`);
          return result;
        },
      };
    },
    {
      name: "talentpilot-workspace",
      version: STATE_VERSION,
      storage: createJSONStorage(() => ({
        getItem: (k) => {
          try {
            return localStorage.getItem(k);
          } catch {
            return null;
          }
        },
        setItem: (k, v) => {
          try {
            localStorage.setItem(k, v);
          } catch {
            /* storage full or blocked: keep working in memory */
          }
        },
        removeItem: (k) => {
          try {
            localStorage.removeItem(k);
          } catch {
            /* ignore */
          }
        },
      })),
      partialize: (s) => Object.fromEntries(Object.entries(s).filter(([, v]) => typeof v !== "function")) as Partial<Store>,
      // A stored workspace from an older build is replaced by a fresh dataset.
      migrate: () => fresh() as unknown as Store,
    },
  ),
);

export function useMe(): User | null {
  return useStore((s) => s.users.find((u) => u.id === s.userId) ?? null);
}

/** Runs a store action and turns permission/rule errors into a toast-friendly message. */
export function attempt<T>(fn: () => T): { ok: true; value: T } | { ok: false; error: string } {
  try {
    return { ok: true, value: fn() };
  } catch (e) {
    if (e instanceof PermissionError) return { ok: false, error: "You don't have permission to do that. The action was blocked and logged." };
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong" };
  }
}
