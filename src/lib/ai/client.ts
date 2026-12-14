"use client";

// Builds each agent's grounded request (the "tools" an agent may use are the
// read-only data assembled here) and records every run with its trace.

import type { AgentKey, AiRunKind, TalentState, User } from "../types";
import { canRepresent, CERTIFICATIONS, commonSlots, consentFor, daysOpen, matchCandidate, parseCv, pipelineAnalysis, recruiterLoad, SKILLS, slotLabel, workloadBalance } from "../rules";
import { fmtDate, relTime } from "../util";
import { offlineAnswer, toOutput, type AgentRequest, type AgentResponse } from "./shared";
import { AGENTS } from "./agents";
import { useStore } from "../store";

export interface AgentOpts {
  cvText?: string;
  fileName?: string;
  brief?: string;
  clientId?: string;
  applicationId?: string;
  candidateId?: string;
  weights?: Record<string, number>;
  interview?: { applicationId: string; round: string; format: string; durationMin: number; interviewerIds: string[] };
  viewer?: User | null;
  history?: AgentRequest["history"];
  now?: Date;
}

const nameOf = (s: TalentState, id: string | null | undefined) => s.users.find((u) => u.id === id)?.name ?? "—";

export function buildRequest(state: TalentState, agent: AgentKey, question: string, opts: AgentOpts = {}): AgentRequest {
  const now = opts.now ?? new Date();

  if (agent === "intake") {
    const text = (opts.cvText ?? "").slice(0, 12000);
    return {
      agent,
      question,
      sources: [{ id: "doc:cv", title: opts.fileName ?? "Uploaded CV", body: text.slice(0, 5900) }],
      context: { cv_text: text, taxonomy: SKILLS.map((s) => s.name), certifications: CERTIFICATIONS, rules_extraction: summariseRules(text) },
    };
  }

  if (agent === "brief") {
    const client = state.clients.find((c) => c.id === opts.clientId);
    return {
      agent,
      question,
      sources: [{ id: "doc:brief", title: "Hiring brief", body: (opts.brief ?? "").slice(0, 5900) }],
      context: { brief: opts.brief ?? "", client: client?.name ?? null, client_city: client?.city ?? null, taxonomy: SKILLS.map((s) => s.name), certifications: CERTIFICATIONS },
    };
  }

  if (agent === "match") {
    const app = state.applications.find((a) => a.id === opts.applicationId)!;
    const cand = state.candidates.find((c) => c.id === app.candidateId)!;
    const req = state.requisitions.find((r) => r.id === app.requisitionId)!;
    const m = matchCandidate(cand, req, opts.weights);
    const label = state.settings.blindMatching ? `Candidate ${cand.ref}` : `${cand.firstName} ${cand.lastName}`;
    const breakdown = m.results.map((x) => ({ criterion: x.criterion.label, must: x.criterion.must, weight: x.criterion.weight, status: x.status, evidence: x.evidence, note: x.note }));
    return {
      agent,
      question,
      sources: [
        { id: "record:criteria", title: `${req.title} criteria`, body: req.criteria.map((c) => `${c.must ? "MUST" : "Preferred"} (weight ${opts.weights?.[c.id] ?? c.weight}): ${c.label}`).join("\n") },
        { id: "record:profile", title: `${label} profile`, body: `${cand.headline} at ${cand.currentEmployer}; ${cand.yearsExperience} years. Location ${cand.location}, prefers ${cand.workPreference.toLowerCase()}${cand.willingToRelocate ? ", open to relocation" : ""}. Notice ${cand.noticeWeeks} weeks. Salary expectation £${cand.salaryExpectation.toLocaleString("en-GB")}. Skills: ${cand.skills.map((s) => `${s.name} ${s.years}y — "${s.evidence}"`).join("; ")}. Certifications: ${cand.certifications.join(", ") || "none"}.` },
        { id: "record:match", title: "Calculated match", body: breakdown.map((b) => `${b.criterion}: ${b.status} — ${b.note}`).join("\n") },
      ],
      context: { candidate_label: label, role: req.title, score: m.score, must_met: m.mustMet, must_total: m.mustTotal, breakdown, question },
    };
  }

  if (agent === "interview") {
    const iv = opts.interview!;
    const app = state.applications.find((a) => a.id === iv.applicationId)!;
    const cand = state.candidates.find((c) => c.id === app.candidateId)!;
    const req = state.requisitions.find((r) => r.id === app.requisitionId)!;
    const client = state.clients.find((c) => c.id === req.clientId)!;
    const existing = state.interviews.find((x) => x.applicationId === app.id && x.candidateSlots.length);
    const slots = commonSlots(iv.interviewerIds, state.interviews, now, { limit: 8, durationMin: iv.durationMin, candidateSlots: existing?.candidateSlots });
    const interviewers = iv.interviewerIds.map((id) => {
      const u = state.users.find((x) => x.id === id);
      return u ? `${u.name} (${u.title.split(" · ")[0]})` : "—";
    });
    return {
      agent,
      question,
      sources: [
        { id: "record:calendars", title: "Interviewer calendars", body: `Free for ${interviewers.join(", ")}: ${slots.map((s) => slotLabel(s)).join("; ") || "none in the next working week"}` },
        { id: "record:role", title: `${req.title} at ${client.name}`, body: `${iv.round}, ${iv.format}, ${iv.durationMin} minutes.` },
      ],
      context: { candidate_first: cand.firstName, role: req.title, client: client.name, round: iv.round, format: iv.format, duration: iv.durationMin, interviewers, recruiter: nameOf(state, req.recruiterId), slots: slots.map((s) => ({ slot_id: s.id, label: slotLabel(s) })) },
    };
  }

  if (agent === "copilot") {
    if (opts.clientId) {
      const client = state.clients.find((c) => c.id === opts.clientId)!;
      const contact = state.contacts.find((c) => c.clientId === client.id && c.primary);
      const reqs = state.requisitions.filter((r) => r.clientId === client.id && r.status === "Open");
      const shareable: { name: string; job: string; stage: string }[] = [];
      const doNotName = new Set<string>();
      const jobs = reqs.map((r) => {
        const apps = state.applications.filter((a) => a.requisitionId === r.id);
        const stages: Record<string, number> = {};
        for (const st of ["Sourced", "Screened", "Submitted", "Interview", "Offer"]) stages[st] = apps.filter((a) => a.stage === st).length;
        for (const a of apps) {
          const c = state.candidates.find((x) => x.id === a.candidateId)!;
          const name = `${c.firstName} ${c.lastName}`;
          if (state.submissions.some((s) => s.applicationId === a.id) && canRepresent(state.consents, c.id, now) && ["Submitted", "Interview", "Offer"].includes(a.stage)) shareable.push({ name, job: r.ref, stage: a.stage });
          else doNotName.add(name);
        }
        const next = stages.Offer ? "Agree offer terms" : stages.Interview ? "Interview feedback and next round" : stages.Submitted ? "Your review of submitted profiles" : "Shortlist to you this week";
        return { title: r.title, ref: r.ref, stages, days_open: daysOpen(r, now), next };
      });
      for (const s of shareable) doNotName.delete(s.name);
      return {
        agent,
        question,
        sources: [
          { id: "record:client-pipeline", title: `${client.name} pipeline`, body: jobs.map((j) => `${j.ref} ${j.title}: ${Object.entries(j.stages).map(([k, v]) => `${v} ${k}`).join(", ")}; open ${j.days_open} days`).join("\n") || "No open jobs" },
          { id: "record:shareable", title: "Candidates already shared with the client", body: shareable.map((s) => `${s.name} — ${s.job} — ${s.stage}`).join("\n") || "None" },
        ],
        context: { mode: "client", client: client.name, contact_first: contact?.name.replace(/^Dr\. /, "").split(" ")[0] ?? "there", contact_email: contact?.email ?? "", jobs, shareable, do_not_name: [...doNotName], recruiter: nameOf(state, opts.viewer?.id ?? client.ownerId), week: fmtDate(new Date(now.getTime() - ((now.getDay() + 6) % 7) * 86400000).toISOString(), { day: "numeric", month: "short" }) },
      };
    }
    const cand = state.candidates.find((c) => c.id === opts.candidateId)!;
    const apps = state.applications.filter((a) => a.candidateId === cand.id);
    const consent = consentFor(state.consents, cand.id, "Representation to clients", now);
    const msgs = state.communications.filter((m) => m.candidateId === cand.id).slice(0, 6);
    const ivs = state.interviews.filter((i) => i.candidateId === cand.id);
    const applications = apps.map((a) => {
      const r = state.requisitions.find((x) => x.id === a.requisitionId)!;
      return { job: r.title, client: state.clients.find((c) => c.id === r.clientId)?.name ?? "", stage: a.stage, since: fmtDate(a.stageSince, { day: "numeric", month: "short" }) };
    });
    return {
      agent,
      question,
      sources: [
        { id: "record:timeline", title: "Applications & stages", body: applications.map((a) => `${a.job} at ${a.client}: ${a.stage} since ${a.since}`).join("\n") || "No applications" },
        { id: "record:messages", title: "Recent messages", body: msgs.map((m) => `${fmtDate(m.createdAt, { day: "numeric", month: "short" })} ${m.direction}: ${m.subject}`).join("\n") || "None" },
        { id: "record:consent", title: "Consent", body: `Representation to clients: ${consent?.status ?? "not recorded"}` },
      ],
      context: { mode: "candidate", name: `${cand.firstName} ${cand.lastName}`, first: cand.firstName, email: cand.email, headline: `${cand.headline} at ${cand.currentEmployer}`, consent: consent?.status ?? "Not recorded", applications, interviews: ivs.map((i) => `${i.round} — ${i.status}${i.start ? ` ${fmtDate(i.start, { day: "numeric", month: "short" })}` : ""}`), last_contact: cand.lastContactAt ? relTime(cand.lastContactAt) : "never", recruiter: nameOf(state, opts.viewer?.id ?? cand.ownerId) },
    };
  }

  // pipeline
  const viewer = opts.viewer;
  const scope = viewer?.role === "recruiter" ? { recruiterId: viewer.id } : undefined;
  const a = pipelineAnalysis(state, now, scope);
  const load = recruiterLoad(state);
  return {
    agent,
    question,
    sources: [
      { id: "metrics:stages", title: "Stage ageing", body: a.byStage.map((b) => `${b.stage}: ${b.count} candidates, ${b.avgDays} days average`).join("\n") },
      { id: "metrics:load", title: "Recruiter workload", body: load.map((l) => `${l.user.name}: ${l.openReqs} open jobs (capacity ${l.capacity}), ${l.active} active candidates`).join("\n") },
      { id: "metrics:alerts", title: "Bottleneck counts", body: `Overdue feedback ${a.overdueFeedback}; client reviews waiting >48h ${a.pendingReviews}; stalled candidates ${a.stalled}; awaiting availability ${a.awaitingAvailability}; strong matches missing consent ${a.missingConsent}` },
    ],
    context: {
      scope: scope ? `Jobs owned by ${viewer?.name}` : "Whole agency",
      stages: a.byStage.map((b) => ({ stage: b.stage, count: b.count, avg_days: b.avgDays })),
      load: load.map((l) => ({ recruiter: l.user.name, open_jobs: l.openReqs, capacity: l.capacity, active_candidates: l.active })),
      counts: { overdue_feedback: a.overdueFeedback, pending_reviews: a.pendingReviews, stalled: a.stalled, awaiting_availability: a.awaitingAvailability, missing_consent: a.missingConsent, balance: workloadBalance(load) },
      actions: a.actions.slice(0, 12).map((x) => ({ action_id: x.id, kind: x.kind, title: x.title, detail: x.detail })),
    },
  };
}

function summariseRules(text: string) {
  const p = parseCv(text);
  return { name: p.fullName.value, email: p.email.value, years: p.yearsExperience.value, skills: p.skills.map((s) => s.name) };
}

const TOOLS: Record<AgentKey, (req: AgentRequest) => string[]> = {
  intake: () => ["read_cv_text", "skills_taxonomy", "rules_extraction"],
  brief: () => ["skills_taxonomy", "certification_list", "protected_attribute_filter"],
  match: () => ["get_requisition_criteria", "get_candidate_profile", "compute_match"],
  interview: () => ["get_interviewer_calendars", "get_candidate_availability"],
  copilot: (r) => (r.context.mode === "client" ? ["get_client_pipeline", "get_consents"] : ["get_candidate_timeline", "get_consents"]),
  pipeline: () => ["get_stage_ageing", "get_recruiter_load", "list_overdue_feedback", "list_verified_actions"],
};

/** Calls the agent API and records the run (with trace data) in the AI activity log. */
export async function runAgent(agent: AgentKey, question: string, opts: AgentOpts & { subject?: string } = {}): Promise<{ runId: string; response: AgentResponse }> {
  const state = useStore.getState();
  const req = buildRequest(state, agent, question, opts);
  let response: AgentResponse;
  try {
    const res = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
    if (!res.ok) {
      const msg = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(msg.message ?? `Request failed (${res.status})`);
    }
    response = (await res.json()) as AgentResponse;
  } catch (e) {
    // Network failure: answer locally with the same deterministic rules.
    const { output } = toOutput(agent, offlineAnswer(req), req.sources, req.context, question);
    response = { output, meta: { traceId: `tr_local_${Date.now().toString(36)}`, mode: "offline", model: "rules-fallback", latencyMs: 0, tokensIn: 0, tokensOut: 0, costUsd: 0, validation: "passed", reason: e instanceof Error ? e.message : "Network error" } };
  }
  const o = response.output;
  const proposes = (agent === "pipeline" && (o.recommendations?.length ?? 0) > 0) || (agent === "interview" && Boolean(o.invite)) || (agent === "brief" && Boolean(o.brief?.criteria.length)) || (agent === "intake" && Boolean(o.profile)) || (agent === "copilot" && Boolean(o.draft));
  const kind: AiRunKind = AGENTS[agent].approval && proposes ? (agent === "copilot" ? "draft" : "awaiting-approval") : o.handoff.needed ? "draft" : "suggestion";
  const runId = useStore.getState().recordAiRun({
    traceId: response.meta.traceId,
    agent,
    actorId: state.userId,
    prompt: question,
    output: o,
    mode: response.meta.mode,
    model: response.meta.model,
    latencyMs: response.meta.latencyMs,
    tokensIn: response.meta.tokensIn,
    tokensOut: response.meta.tokensOut,
    costUsd: response.meta.costUsd,
    validation: response.meta.validation,
    kind,
    approval: kind === "awaiting-approval" ? "pending" : null,
    error: response.meta.reason ?? null,
    subject: opts.subject ?? opts.applicationId ?? opts.candidateId ?? opts.clientId ?? opts.interview?.applicationId,
    tools: TOOLS[agent](req),
  });
  return { runId, response };
}
