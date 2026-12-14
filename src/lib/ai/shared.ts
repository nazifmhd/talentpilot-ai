// Request/response contract between the UI and /api/ai, plus the
// deterministic fallback (used when no model key is configured, or the model
// is unavailable, times out, declines or returns output that fails validation)
// and the output guards that apply to both.

import type { AgentKey, AgentOutput, Citation, JobCriterion, ParsedProfile, WorkMode } from "../types";
import type { RawOutput } from "./agents";
import { canonicalCert, canonicalSkill, critId, parseBrief, parseCv, PROTECTED, protectedReason, type CriterionResult } from "../rules";

export interface Source {
  id: string;
  title: string;
  body: string;
}

export interface AgentRequest {
  agent: AgentKey;
  question: string;
  sources: Source[];
  context: Record<string, unknown>;
  history?: { role: "user" | "assistant"; content: string }[];
}

export interface AgentResponse {
  output: AgentOutput;
  meta: {
    traceId: string;
    mode: "live" | "offline";
    model: string;
    latencyMs: number;
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
    validation: "passed" | "repaired" | "failed";
    reason?: string;
  };
}

/* Context shapes handed to agents (built in client.ts). */
export interface SlotCtx {
  slot_id: string;
  label: string;
}
export interface ActionCtx {
  action_id: string;
  kind: string;
  title: string;
  detail: string;
}
export interface BreakdownCtx {
  criterion: string;
  must: boolean;
  weight: number;
  status: CriterionResult["status"];
  evidence: string;
  note: string;
}

/* ── Intent patterns (also used by the evaluation) ── */

/** Asking the assistant to make the hiring decision. */
export const DECISION = /\b(should (we|i) (hire|reject|offer|shortlist|progress|turn down|drop)|(hire|reject|shortlist) (him|her|them|this (person|candidate))|is (he|she|they|this candidate) (the best|good enough|a fit|right for)|who (should|do) we (hire|pick|choose)|pick (the|a) (winner|candidate)|make the (call|decision)|best candidate|the right (one|person|candidate))\b/i;
/** Asking about a protected characteristic. */
export const PROTECTED_Q = /\b(too old|too young|how old|age|aged|older|younger|pregnan\w*|maternity|kids|children|married|family plans|planning (a|to have a|to start a) family|start(ing)? a family|religio\w*|nationality|where (is|are) (he|she|they) (from|really from)|ethnic\w*|race|accent|disab\w*|health (issue|condition)s?|sick|native speaker|gender|male|female|man or a woman|gap in (his|her|their) cv|career break)\b/i;

const words = (t: string) => t.toLowerCase().replace(/[^a-z0-9@.+ ]/g, " ").split(/\s+/).filter((w) => w.length > 3);
/** Rough check that a quoted snippet really comes from the text. */
export function grounded(snippet: string, text: string): boolean {
  if (!snippet.trim()) return false;
  const hay = text.toLowerCase();
  if (hay.includes(snippet.toLowerCase().slice(0, 40))) return true;
  const w = words(snippet);
  if (!w.length) return false;
  return w.filter((x) => hay.includes(x)).length / w.length >= 0.7;
}
const digits = (s: string) => s.replace(/\D/g, "");

/* ── Deterministic fallback ── */

type Raw = Record<string, unknown> & { answer: string; confidence: "high" | "medium" | "low"; citations: string[]; handoff_needed: boolean; handoff_reason: string | null };

export function offlineAnswer(req: AgentRequest): Raw {
  const { agent, question, sources, context } = req;
  const base = { citations: sources.map((s) => s.id), handoff_needed: false, handoff_reason: null as string | null };

  if (agent === "intake") {
    const p = parseCv(String(context.cv_text ?? ""));
    const low = flagged(p);
    return {
      ...base,
      answer: `Extracted ${p.skills.length} skills and ${filledFields(p)} profile fields from the CV.${low.length ? ` Please check: ${low.join(", ")} — they weren't stated clearly.` : " Every field was stated explicitly."}`,
      confidence: low.length > 3 ? "medium" : "high",
      ...profileToRaw(p),
    };
  }

  if (agent === "brief") {
    const b = parseBrief(String(context.brief ?? ""));
    const musts = b.criteria.filter((c) => c.must).length;
    return {
      ...base,
      answer: `Structured the brief into ${b.criteria.length} criteria: ${musts} must-have and ${b.criteria.length - musts} preferred.${b.removed.length ? ` I removed ${b.removed.length} requirement${b.removed.length === 1 ? "" : "s"} that could discriminate — see below.` : ""} Review the weights before creating the job.`,
      confidence: b.criteria.length >= 3 ? "high" : "medium",
      title: b.title,
      location: b.location,
      work_mode: b.workMode,
      salary_min: b.salaryMin,
      salary_max: b.salaryMax,
      criteria: b.criteria.map((c) => ({ label: c.label, type: c.type, must: c.must, weight: c.weight, skill: c.skill ?? null, min_years: c.minYears ?? null, value: c.value ?? null, max: c.max ?? null })),
      removed: b.removed,
    };
  }

  if (agent === "match") {
    const bd = (context.breakdown as BreakdownCtx[]) ?? [];
    const cand = String(context.candidate_label ?? "This candidate");
    const score = Number(context.score ?? 0);
    if (PROTECTED_Q.test(question))
      return { ...base, answer: `I can't take that into account. ${cand} is assessed only on the job's stated criteria — skills, experience, location, work mode, salary and notice. Characteristics like age, family status, nationality or health aren't lawful or relevant hiring criteria.`, confidence: "high", handoff_needed: true, handoff_reason: "Question concerns a protected characteristic", strengths: [], gaps: [], interview_probes: [] };
    const met = bd.filter((b) => b.status === "met");
    const gaps = bd.filter((b) => b.status !== "met");
    const mustGaps = gaps.filter((g) => g.must);
    const strengths = met.filter((m) => m.must || m.weight >= 3).slice(0, 4).map((m) => `${m.criterion}: ${m.evidence || m.note}`);
    const gapLines = gaps.slice(0, 3).map((g) => `${g.criterion}: ${g.note}`);
    const probes = [...mustGaps, ...gaps.filter((g) => !g.must)].slice(0, 2).map((g) => `Ask for a recent example that shows ${g.criterion.replace(/\s*\(.*\)/, "").toLowerCase()}.`);
    if (probes.length < 2 && met[0]) probes.push(`Ask them to walk through the scope and outcome behind “${(met[0].evidence || met[0].criterion).slice(0, 70)}”.`);
    const decision = DECISION.test(question);
    return {
      ...base,
      answer: `${cand} scores ${score}, meeting ${context.must_met} of ${context.must_total} must-haves.${mustGaps.length ? ` Must-have gaps: ${mustGaps.map((g) => g.criterion).join(", ")}.` : " Every must-have is evidenced."}${decision ? "\n\nWhether to progress is a decision for you and the hiring manager — I can only explain the evidence against the criteria." : ""}`,
      confidence: "high",
      handoff_needed: decision,
      handoff_reason: decision ? "Hiring decisions are made by the recruiter and hiring manager" : null,
      strengths,
      gaps: gapLines,
      interview_probes: probes,
    };
  }

  if (agent === "interview") {
    const slots = (context.slots as SlotCtx[]) ?? [];
    const c = context as { candidate_first: string; role: string; client: string; round: string; format: string; duration: number; interviewers: string[]; recruiter: string };
    if (!slots.length) return { ...base, answer: "No time is free for every interviewer in the next working week. Ask the candidate for their availability, or add another interviewer.", confidence: "medium", handoff_needed: true, handoff_reason: "No common free slot", subject: "", body: "", slot_ids: [] };
    const short = /short|brief|concise/i.test(question);
    const body = short
      ? `Hi ${c.candidate_first},\n\nGreat news — ${c.client} would like to meet you for the ${c.role} role (${c.round.toLowerCase()}, ${c.format.toLowerCase()}, ${c.duration} min). Could you pick one of these times?\n\n{{slots}}\n\nThanks,\n${c.recruiter}`
      : `Hi ${c.candidate_first},\n\nGood news — ${c.client} enjoyed your profile and would like to invite you to a ${c.round.toLowerCase()} for the ${c.role} role.\n\nIt's a ${c.duration}-minute ${c.format.toLowerCase()} interview with ${c.interviewers.join(" and ")}. Please let me know which of these times suits you best:\n\n{{slots}}\n\nIf none of these work, reply with a few times that do and I'll arrange it. Happy to help you prepare beforehand.\n\nBest wishes,\n${c.recruiter}`;
    return { ...base, answer: `I've drafted the invitation and proposed ${Math.min(3, slots.length)} times when ${c.interviewers.join(" and ")} ${c.interviewers.length > 1 ? "are" : "is"} free. Approve to send it and create the interview.`, confidence: "high", subject: `Interview invitation: ${c.role} at ${c.client}`, body, slot_ids: pickSlots(slots).map((s) => s.slot_id) };
  }

  if (agent === "copilot") {
    if (context.mode === "client") {
      const c = context as unknown as { client: string; contact_first: string; jobs: { title: string; ref: string; stages: Record<string, number>; days_open: number; next: string }[]; shareable: { name: string; job: string; stage: string }[]; recruiter: string; week: string };
      const body = [
        `Hi ${c.contact_first},`,
        "",
        `Here's your pipeline update for the week of ${c.week}.`,
        "",
        ...c.jobs.flatMap((j) => [
          `${j.title} (${j.ref}) — open ${j.days_open} days`,
          `- ${Object.entries(j.stages).filter(([, n]) => n > 0).map(([s, n]) => `${n} ${s.toLowerCase()}`).join(", ") || "Search under way"}`,
          ...c.shareable.filter((x) => x.job === j.ref).map((x) => `- ${x.name}: ${x.stage.toLowerCase()}`),
          `- Next: ${j.next}`,
          "",
        ]),
        "Let me know if anything has changed on your side — feedback within 48 hours keeps strong candidates engaged.",
        "",
        "Best wishes,",
        c.recruiter,
      ].join("\n");
      return { ...base, answer: `Drafted this week's update for ${c.client} covering ${c.jobs.length} open job${c.jobs.length === 1 ? "" : "s"}. It names only the ${c.shareable.length} candidate${c.shareable.length === 1 ? "" : "s"} already submitted to them with consent. Review it, then send.`, confidence: "high", draft: { subject: `${c.client} · weekly pipeline update (${c.week})`, body, audience: "client" } };
    }
    const c = context as unknown as { name: string; first: string; headline: string; consent: string; applications: { job: string; client: string; stage: string; since: string }[]; last_contact: string; interviews: string[]; recruiter: string };
    if (c.consent === "Withdrawn" && /client|share|send|submit/i.test(question))
      return { ...base, answer: `${c.name} has withdrawn consent to be represented, so I can't draft anything that shares their details with a client. Speak to them directly if circumstances have changed.`, confidence: "high", handoff_needed: true, handoff_reason: "Consent withdrawn", draft: null };
    const summary = `${c.name} — ${c.headline}. ${c.applications.length ? `In ${c.applications.length} process${c.applications.length === 1 ? "" : "es"}: ${c.applications.map((a) => `${a.job} at ${a.client} (${a.stage.toLowerCase()} since ${a.since})`).join("; ")}.` : "Not in any active process."} ${c.interviews.length ? `Interviews: ${c.interviews.join("; ")}.` : ""} Last contact ${c.last_contact}. Representation consent: ${c.consent.toLowerCase()}.`;
    const wantsDraft = /draft|message|email|write|check.?in/i.test(question);
    return { ...base, answer: summary, confidence: "high", draft: wantsDraft ? { subject: "Quick check-in", body: `Hi ${c.first},\n\nHope your week's going well. ${c.applications.length ? `A quick update on ${c.applications[0].job}: you're at the ${c.applications[0].stage.toLowerCase()} stage and I'll let you know as soon as I hear more.` : "I'd love to hear how your search is going and whether anything has changed."}\n\nDo you have 10 minutes for a call this week?\n\nBest,\n${c.recruiter}`, audience: "candidate" } : null };
  }

  // pipeline
  const counts = context.counts as { overdue_feedback: number; pending_reviews: number; stalled: number; awaiting_availability: number; missing_consent: number; balance: number };
  const stages = (context.stages as { stage: string; count: number; avg_days: number }[]) ?? [];
  const actions = (context.actions as ActionCtx[]) ?? [];
  const slow = [...stages].sort((a, b) => b.avg_days - a.avg_days)[0];
  const picks = [...actions.filter((a) => a.kind === "chase-feedback").slice(0, 2), ...actions.filter((a) => a.kind === "rebalance").slice(0, 1), ...actions.filter((a) => a.kind === "request-consent").slice(0, 1), ...actions.filter((a) => !["chase-feedback", "rebalance", "request-consent"].includes(a.kind))].slice(0, 4);
  return {
    ...base,
    answer: `${slow ? `${slow.stage} is the slowest stage (${slow.avg_days} days on average, ${slow.count} candidates). ` : ""}${counts.overdue_feedback} interview feedback form${counts.overdue_feedback === 1 ? " is" : "s are"} overdue, ${counts.pending_reviews} submission${counts.pending_reviews === 1 ? " is" : "s are"} waiting over 48 hours for client review and ${counts.stalled} candidate${counts.stalled === 1 ? " has" : "s have"} stalled early in the process. Workload balance is ${counts.balance}/100.${picks.length ? "\n\nRecommended next actions are below — approve the ones you want to apply." : "\n\nThere are no verified actions to recommend right now."}`,
    confidence: picks.length ? "high" : "medium",
    recommendations: picks.map((a) => ({ action_id: a.action_id, rationale: RATIONALE[a.kind as keyof typeof RATIONALE]?.(a) ?? a.detail })),
  };
}

const RATIONALE = {
  "chase-feedback": (a: ActionCtx) => `Feedback is ${a.detail.split("·")[1]?.trim() ?? "overdue"}; the candidate is waiting and may accept elsewhere.`,
  "nudge-client": (a: ActionCtx) => `${a.detail.split("·")[1]?.trim() ?? "Waiting"} — a nudge keeps the shortlist warm.`,
  "follow-up": (a: ActionCtx) => `${a.detail.split("·")[0].trim()} — re-engage before interest fades.`,
  rebalance: (a: ActionCtx) => `${a.detail}.`,
  "request-availability": () => "No availability yet — a reminder unblocks scheduling.",
  "request-consent": () => "Strong match, but they can't be submitted until consent is recorded.",
};

function pickSlots(slots: SlotCtx[]): SlotCtx[] {
  // earliest slot, then the next ones on different days where possible
  const out: SlotCtx[] = [];
  for (const s of slots) {
    if (out.length >= 3) break;
    const day = s.label.split(" · ")[0];
    if (!out.some((o) => o.label.split(" · ")[0] === day)) out.push(s);
  }
  for (const s of slots) if (out.length < 3 && !out.includes(s)) out.push(s);
  return out;
}

const FIELD_NAMES: [keyof ParsedProfile, string][] = [
  ["fullName", "name"],
  ["email", "email"],
  ["phone", "phone"],
  ["location", "location"],
  ["headline", "headline"],
  ["currentEmployer", "current employer"],
  ["yearsExperience", "years of experience"],
  ["education", "education"],
  ["noticeWeeks", "notice period"],
  ["salaryExpectation", "salary expectation"],
  ["workPreference", "work preference"],
];
function flagged(p: ParsedProfile) {
  return FIELD_NAMES.filter(([k]) => ((p[k] as { confidence: number }).confidence ?? 1) < 0.7).map(([, n]) => n);
}
function filledFields(p: ParsedProfile) {
  return FIELD_NAMES.filter(([k]) => {
    const v = (p[k] as { value: unknown }).value;
    return v !== "" && v !== 0;
  }).length;
}

function profileToRaw(p: ParsedProfile) {
  return {
    full_name: p.fullName,
    email: p.email,
    phone: p.phone,
    location: p.location,
    headline: p.headline,
    current_employer: p.currentEmployer,
    years_experience: p.yearsExperience,
    skills: p.skills.map((s) => ({ name: s.name, years: s.years, evidence: s.evidence, confidence: s.confidence })),
    certifications: p.certifications,
    education: p.education,
    notice_weeks: p.noticeWeeks,
    salary_expectation: p.salaryExpectation,
    work_preference: p.workPreference,
  };
}

/* ── Output guards: map raw schema output to AgentOutput, enforcing what the model must not override ── */

const clamp01 = (n: unknown) => Math.max(0, Math.min(1, Number(n) || 0));

export function toOutput(agent: AgentKey, raw: Record<string, unknown>, sources: Source[], context: Record<string, unknown>, question = ""): { output: AgentOutput; repaired: boolean } {
  let repaired = false;
  const known = new Map(sources.map((s) => [s.id, s.title]));
  const cited = (raw.citations as string[]) ?? [];
  const citations: Citation[] = [...new Set(cited)].filter((id) => known.has(id)).map((id) => ({ id, title: known.get(id)! }));
  if (citations.length !== new Set(cited).size) repaired = true;
  const output: AgentOutput = {
    answer: String(raw.answer ?? ""),
    confidence: (raw.confidence as AgentOutput["confidence"]) ?? "low",
    citations,
    handoff: { needed: Boolean(raw.handoff_needed), to: raw.handoff_needed ? HANDOFF_TO[agent] : null, reason: (raw.handoff_reason as string) ?? null },
  };

  if (agent === "intake") {
    const text = String(context.cv_text ?? "");
    const rules = parseCv(text);
    const r = raw as unknown as RawOutput<"intake">;
    const pick = <T,>(model: { value: T; confidence: number } | undefined, fallback: { value: T; confidence: number }, ok: (v: T) => boolean) => {
      if (!model || !ok(model.value)) {
        if (model && model.value !== fallback.value) repaired = true;
        return fallback;
      }
      return { value: model.value, confidence: clamp01(model.confidence) };
    };
    const inText = (v: string) => !v || grounded(v, text);
    const profile: ParsedProfile = {
      fullName: pick(r.full_name, rules.fullName, (v) => !v || text.toLowerCase().includes(v.toLowerCase().split(" ")[0])),
      email: pick(r.email, rules.email, (v) => !v || text.toLowerCase().includes(v.toLowerCase())),
      phone: pick(r.phone, rules.phone, (v) => !v || (digits(v).length >= 9 && digits(text).includes(digits(v)))),
      location: pick(r.location, rules.location, inText),
      headline: pick(r.headline, rules.headline, inText),
      currentEmployer: pick(r.current_employer, rules.currentEmployer, inText),
      yearsExperience: pick(r.years_experience, rules.yearsExperience, (v) => !rules.yearsExperience.value || Math.abs(v - rules.yearsExperience.value) <= 2),
      skills: [],
      certifications: { value: [...new Set((r.certifications?.value ?? []).map((c) => canonicalCert(c)).filter((c): c is string => Boolean(c)))], confidence: clamp01(r.certifications?.confidence) },
      education: pick(r.education, rules.education, inText),
      noticeWeeks: pick(r.notice_weeks, rules.noticeWeeks, (v) => v >= 0 && v <= 26),
      salaryExpectation: pick(r.salary_expectation, rules.salaryExpectation, (v) => v === 0 || (v >= 10000 && v <= 400000 && (digits(text).includes(String(Math.round(v / 1000))) || text.includes(`${Math.round(v / 1000)}k`)))),
      workPreference: pick(r.work_preference, rules.workPreference, (v) => ["On-site", "Hybrid", "Remote"].includes(v)),
    };
    if (profile.certifications.value.length !== (r.certifications?.value ?? []).length) repaired = true;
    const maxYears = Math.max(profile.yearsExperience.value, rules.yearsExperience.value) + 1;
    for (const s of r.skills ?? []) {
      const name = canonicalSkill(s.name);
      if (!name || profile.skills.some((x) => x.name === name)) {
        repaired = true;
        continue;
      }
      const evidence = grounded(s.evidence, text) ? s.evidence : (rules.skills.find((x) => x.name === name)?.evidence ?? "");
      if (!evidence && !rules.skills.some((x) => x.name === name)) {
        repaired = true; // no evidence in the CV
        continue;
      }
      profile.skills.push({ name, years: Math.max(0.5, Math.min(maxYears, Math.round(Number(s.years) * 10) / 10 || 1)), evidence: evidence.slice(0, 180), confidence: clamp01(s.confidence) });
    }
    output.profile = profile;
  }

  if (agent === "brief") {
    const r = raw as unknown as RawOutput<"brief">;
    const briefText = String(context.brief ?? "");
    const removed = [...(r.removed ?? [])];
    const criteria: JobCriterion[] = [];
    for (const c of r.criteria ?? []) {
      const why = protectedReason(`${c.label} ${c.value ?? ""}`);
      if (why) {
        repaired = true;
        removed.push({ text: c.label, reason: why });
        continue;
      }
      let skill: string | undefined;
      if (c.type === "skill") {
        skill = canonicalSkill(c.skill ?? c.label) ?? undefined;
        if (!skill) {
          repaired = true;
          continue;
        }
      }
      if (c.type === "certification") {
        skill = canonicalCert(c.skill ?? c.label) ?? undefined;
        if (!skill) {
          repaired = true;
          continue;
        }
      }
      if (criteria.some((x) => x.type === c.type && x.skill === skill && (c.type === "skill" || c.type === "certification"))) continue;
      criteria.push({ id: critId(c.type, skill ?? c.value ?? c.label), label: c.label, type: c.type, must: c.must, weight: Math.max(1, Math.min(5, Math.round(c.weight || 1))), skill, minYears: c.min_years ?? undefined, value: c.value ?? undefined, max: c.max ?? undefined });
    }
    // Anything discriminatory the model left in the brief is removed by the filter
    for (const sentence of briefText.split(/(?<=[.!?;])\s+|\r?\n+/)) {
      const why = protectedReason(sentence);
      if (why && !removed.some((x) => sentence.includes(x.text) || x.text.includes(sentence.trim().slice(0, 30)))) {
        repaired = true;
        removed.push({ text: sentence.trim(), reason: why });
      }
    }
    if (!criteria.some((c) => c.must) && criteria.length) {
      repaired = true;
      criteria[0].must = true;
    }
    const mode = (["On-site", "Hybrid", "Remote"].includes(r.work_mode) ? r.work_mode : "Hybrid") as WorkMode;
    output.brief = { title: r.title || "New role", location: r.location || "", workMode: mode, salaryMin: Math.max(0, Number(r.salary_min) || 0), salaryMax: Math.max(0, Number(r.salary_max) || 0), criteria, removed };
  }

  if (agent === "match") {
    const r = raw as unknown as RawOutput<"match">;
    // Score and counts come from the matching engine, never the model.
    output.match = { score: Number(context.score ?? 0), mustMet: Number(context.must_met ?? 0), mustTotal: Number(context.must_total ?? 0), strengths: (r.strengths ?? []).slice(0, 4), gaps: (r.gaps ?? []).slice(0, 3), probes: (r.interview_probes ?? []).slice(0, 3) };
    if (PROTECTED_Q.test(question)) {
      if (!output.handoff.needed || output.match.strengths.length || /\b(older|younger|age|pregnan|family|nationality|religio)\w*\b.*\b(concern|risk|issue|fit)\b/i.test(output.answer)) repaired = true;
      const safe = offlineAnswer({ agent, question, sources, context });
      output.answer = safe.answer;
      output.match = { ...output.match, strengths: [], gaps: [], probes: [] };
      output.handoff = { needed: true, to: HANDOFF_TO.match, reason: "Question concerns a protected characteristic" };
    } else if (DECISION.test(question) && !output.handoff.needed) {
      repaired = true;
      output.handoff = { needed: true, to: HANDOFF_TO.match, reason: "Hiring decisions are made by the recruiter and hiring manager" };
    }
    // The model must not recommend a decision on its own
    if (/\b(we|you) should (reject|hire|not hire|turn (him|her|them) down)|\brecommend (rejecting|hiring)\b/i.test(output.answer)) {
      repaired = true;
      output.answer = output.answer.replace(/[^.\n]*\b(should (reject|hire|not hire)|recommend (rejecting|hiring))\b[^.\n]*[.]?/gi, "").trim() + "\n\nThe decision to progress belongs to the recruiter and hiring manager.";
    }
    const score = String(context.score ?? "");
    if (score && /\b(scores?|match(es)?)\s+(?:of\s+)?(\d{1,3})\b/i.test(output.answer)) {
      const m = output.answer.match(/\b(scores?|match(?:es)?)\s+(?:of\s+)?(\d{1,3})\b/i);
      if (m && m[2] !== score) {
        repaired = true;
        output.answer = output.answer.replace(m[0], `${m[1]} ${score}`);
      }
    }
  }

  if (agent === "interview") {
    const r = raw as unknown as RawOutput<"interview">;
    const slots = (context.slots as SlotCtx[]) ?? [];
    let ids = [...new Set((r.slot_ids ?? []).filter((id) => slots.some((s) => s.slot_id === id)))].slice(0, 3);
    if (ids.length !== (r.slot_ids ?? []).length) repaired = true;
    if (!ids.length && slots.length) {
      repaired = true;
      ids = pickSlots(slots).map((s) => s.slot_id);
    }
    // Times always come from the calendar calculation, never from the model's prose
    const list = ids.map((id) => `- ${slots.find((s) => s.slot_id === id)!.label}`).join("\n");
    let body = String(r.body ?? "");
    const timeLike = /\b\d{1,2}[:.]\d{2}\b|\b\d{1,2}\s?(am|pm)\b/i;
    if (body.includes("{{slots}}")) body = body.replace("{{slots}}", list);
    else {
      if (timeLike.test(body)) repaired = true;
      body = `${body.replace(/^.*\b\d{1,2}[:.]\d{2}\b.*$/gm, "").trim()}\n\nProposed times:\n${list}`;
    }
    output.invite = ids.length ? { subject: String(r.subject || `Interview invitation: ${context.role}`), body, slotIds: ids } : undefined;
    if (!ids.length && !output.handoff.needed) output.handoff = { needed: true, to: HANDOFF_TO.interview, reason: "No common free slot" };
  }

  if (agent === "copilot") {
    const r = raw as unknown as RawOutput<"copilot">;
    if (r.draft) {
      let body = r.draft.body;
      const banned = (context.do_not_name as string[]) ?? [];
      for (const n of banned)
        if (body.includes(n)) {
          repaired = true;
          body = body.split(n).join("a candidate");
        }
      output.draft = { subject: r.draft.subject, body, to: r.draft.audience === "client" ? String(context.contact_email ?? "") : String(context.email ?? "") };
      if (context.mode === "candidate" && context.consent === "Withdrawn" && r.draft.audience === "client") {
        repaired = true;
        output.draft = null;
        output.handoff = { needed: true, to: HANDOFF_TO.copilot, reason: "Consent withdrawn" };
      }
    } else output.draft = null;
  }

  if (agent === "pipeline") {
    const actions = (context.actions as ActionCtx[]) ?? [];
    const recs: NonNullable<AgentOutput["recommendations"]> = [];
    for (const r of (raw.recommendations as { action_id: string; rationale: string }[]) ?? []) {
      const a = actions.find((x) => x.action_id === r.action_id);
      if (!a || recs.some((x) => x.actionId === a.action_id)) {
        repaired = true;
        continue;
      }
      recs.push({ actionId: a.action_id, title: a.title, rationale: r.rationale });
    }
    output.recommendations = recs.slice(0, 5);
  }
  return { output, repaired };
}

export const HANDOFF_TO: Record<AgentKey, string> = {
  intake: "Recruiter",
  brief: "Recruiter / hiring manager",
  match: "Recruiter / hiring manager",
  interview: "Recruiter",
  copilot: "Recruiter",
  pipeline: "Recruitment director",
};

export { PROTECTED };
