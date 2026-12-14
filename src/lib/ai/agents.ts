// Agent contracts: purpose, permitted tools/data, output schema, failure
// states and human hand-off. Shared by the API route (live model) and the
// deterministic fallback.

import * as z from "zod/v4";
import type { AgentKey } from "../types";

export interface AgentDef {
  key: AgentKey;
  name: string;
  short: string;
  purpose: string;
  tools: string[];
  data: string[];
  never: string[];
  failure: string[];
  handoff: string;
  approval: boolean; // output needs a human decision before anything changes
  users: string;
  starters: string[];
}

export const AGENTS: Record<AgentKey, AgentDef> = {
  intake: {
    key: "intake",
    name: "CV Intake Agent",
    short: "Turns a CV into a structured profile for recruiter review",
    purpose: "Reads an uploaded CV and proposes a structured candidate profile — contact details, experience, skills with evidence, preferences — each with a confidence score. A recruiter reviews and corrects every field before anything is saved.",
    tools: ["read_cv_text", "skills_taxonomy", "certification_list", "rules_extraction (cross-check)"],
    data: ["The CV text only", "The agency skills taxonomy and certification list", "The rules-based extraction, used to cross-check every field"],
    never: ["Infer age, gender, nationality, ethnicity, health or family status", "Invent contact details or skills that aren't in the CV", "Save a profile without recruiter review"],
    failure: ["Email or phone not found verbatim in the CV → dropped", "Skill outside the taxonomy or without evidence → dropped", "Years of experience far from the dated roles → replaced with the calculated value"],
    handoff: "Recruiter (review & correction)",
    approval: true,
    users: "Recruiters, sourcing specialists",
    starters: ["Extract this CV"],
  },
  brief: {
    key: "brief",
    name: "Role Brief Assistant",
    short: "Turns a hiring manager's brief into structured, fair criteria",
    purpose: "Converts a free-text hiring brief into must-have and preferred criteria with weights, mapped to the skills taxonomy. Requirements that would discriminate directly or by proxy are removed and explained.",
    tools: ["skills_taxonomy", "certification_list", "protected_attribute_filter"],
    data: ["The brief as written", "Skills taxonomy and certification list", "Client's location"],
    never: ["Keep criteria based on age, sex, family status, nationality, ethnicity, religion, disability or employment gaps", "Set fees or terms", "Open the job without a person approving the criteria"],
    failure: ["Skill not in the taxonomy → kept as a note for the recruiter, not a scored criterion", "Discriminatory wording the model missed → removed by the filter and logged as repaired"],
    handoff: "Recruiter / hiring manager",
    approval: true,
    users: "Hiring managers, recruiters",
    starters: ["Structure this brief into criteria"],
  },
  match: {
    key: "match",
    name: "Candidate Match Explainer",
    short: "Explains a match score with evidence — never decides",
    purpose: "Explains why a candidate scores as they do against the job's explicit criteria: evidence for each, missing skills and questions worth probing at interview. The score itself is calculated by the matching engine.",
    tools: ["get_requisition_criteria", "get_candidate_profile", "compute_match (rules)"],
    data: ["The job's criteria and weights", "The candidate's skills, experience, location and preferences", "The calculated breakdown for every criterion"],
    never: ["Decide, recommend rejecting or recommend hiring anyone", "Change or recompute the score", "Consider or comment on protected characteristics"],
    failure: ["Asked to decide → explains the evidence and hands back to the recruiter", "Asked about a protected characteristic → declines and explains why"],
    handoff: "Recruiter / hiring manager",
    approval: false,
    users: "Recruiters, sourcing specialists, directors",
    starters: ["Why does this candidate score this way?", "What should we probe at interview?", "What's missing against the must-haves?"],
  },
  interview: {
    key: "interview",
    name: "Interview Coordinator",
    short: "Drafts the invitation and proposes mutually free slots",
    purpose: "Drafts a scheduling message for the candidate and proposes slots chosen only from times that every interviewer has free (and that fit the candidate's availability, if shared). The recruiter approves before anything is sent.",
    tools: ["get_interviewer_calendars", "get_candidate_availability", "create_interview (on approval)", "create_coordination_task"],
    data: ["Interviewers and round details", "Free slots calculated from calendars", "Candidate's shared availability"],
    never: ["Propose a time that isn't in the calculated free slots", "Send anything without approval", "Share other candidates' details"],
    failure: ["No common free slot → says so and suggests asking the candidate for availability", "Unknown slot id from the model → dropped"],
    handoff: "Recruiter",
    approval: true,
    users: "Recruiters",
    starters: ["Draft the interview invitation", "Make it a warmer, shorter message"],
  },
  copilot: {
    key: "copilot",
    name: "Recruiter Copilot",
    short: "Summarises candidate history and drafts client updates",
    purpose: "Summarises a candidate's history across roles and conversations, and drafts client pipeline updates — naming only candidates the client has already received with consent.",
    tools: ["get_candidate_timeline", "get_consents", "get_client_pipeline", "draft_message"],
    data: ["Candidate timeline, applications and messages", "Consent status", "A client's open jobs, stage counts and submitted candidates"],
    never: ["Name candidates to a client without consent and a submission", "Send messages — drafts only", "Make hiring decisions"],
    failure: ["Draft names a candidate the client hasn't received → name removed and logged as repaired", "Consent withdrawn → hands off to the recruiter"],
    handoff: "Recruiter",
    approval: true,
    users: "Recruiters, directors",
    starters: ["Summarise this candidate's history", "Draft a check-in message to the candidate", "Draft this week's client update"],
  },
  pipeline: {
    key: "pipeline",
    name: "Pipeline Analyst",
    short: "Finds bottlenecks and suggests workload balancing",
    purpose: "Identifies where the pipeline is stuck — overdue feedback, slow client reviews, stalled candidates, missing consent, overloaded recruiters — and recommends next actions chosen only from actions the platform has verified. A person approves each one.",
    tools: ["get_stage_ageing", "get_recruiter_load", "list_overdue_feedback", "list_verified_actions"],
    data: ["Stage counts and average days in stage", "Recruiter open jobs versus capacity", "Overdue feedback, pending client reviews and stalled candidates", "Verified candidate actions (rules engine)"],
    never: ["Invent actions outside the verified list", "Rank or judge individual candidates", "Reassign work without approval"],
    failure: ["No verified actions → reports the position and recommends nothing", "Unknown action id from the model → dropped and logged as repaired"],
    handoff: "Recruitment director",
    approval: true,
    users: "Recruitment director, recruiters",
    starters: ["Where is the pipeline stuck this week?", "Should we rebalance recruiter workload?", "What should I do first today?"],
  },
};

/* ── Structured output schemas (validated server-side; malformed output is rejected) ── */

const base = {
  answer: z.string().describe("Plain-language answer, under 140 words. Short paragraphs or '- ' bullets. No headings."),
  confidence: z.enum(["high", "medium", "low"]),
  citations: z.array(z.string()).describe("IDs of the provided sources actually used. Empty if none."),
  handoff_needed: z.boolean(),
  handoff_reason: z.string().nullable(),
};
const field = <T extends z.ZodType>(t: T) => z.object({ value: t, confidence: z.number().describe("0 to 1") });
const WORK = z.enum(["On-site", "Hybrid", "Remote"]);

export const SCHEMAS = {
  intake: z.object({
    ...base,
    full_name: field(z.string()),
    email: field(z.string()),
    phone: field(z.string()),
    location: field(z.string()),
    headline: field(z.string()),
    current_employer: field(z.string()),
    years_experience: field(z.number()),
    skills: z.array(z.object({ name: z.string().describe("Exact taxonomy name"), years: z.number(), evidence: z.string().describe("A short quote from the CV"), confidence: z.number() })),
    certifications: field(z.array(z.string())),
    education: field(z.string()),
    notice_weeks: field(z.number()),
    salary_expectation: field(z.number().describe("Annual GBP, 0 if not stated")),
    work_preference: field(WORK),
  }),
  brief: z.object({
    ...base,
    title: z.string(),
    location: z.string(),
    work_mode: WORK,
    salary_min: z.number(),
    salary_max: z.number(),
    criteria: z.array(
      z.object({
        label: z.string(),
        type: z.enum(["skill", "experience", "location", "work_mode", "salary", "certification", "notice"]),
        must: z.boolean(),
        weight: z.number().int().describe("1–5"),
        skill: z.string().nullable().describe("Exact taxonomy skill or certification name, for skill/certification criteria"),
        min_years: z.number().nullable(),
        value: z.string().nullable().describe("Location or work mode"),
        max: z.number().nullable().describe("Salary ceiling (GBP) or maximum notice in weeks"),
      }),
    ),
    removed: z.array(z.object({ text: z.string(), reason: z.string() })).describe("Requirements removed because they are discriminatory or unmeasurable"),
  }),
  match: z.object({ ...base, strengths: z.array(z.string()).describe("2–4 evidence-based strengths"), gaps: z.array(z.string()).describe("0–3 missing or partial criteria"), interview_probes: z.array(z.string()).describe("2–3 questions to verify at interview") }),
  interview: z.object({ ...base, subject: z.string(), body: z.string().describe("Email body. Put the literal placeholder {{slots}} where the proposed times go; never write times yourself."), slot_ids: z.array(z.string()).describe("1–3 slot ids from the provided list") }),
  copilot: z.object({ ...base, draft: z.object({ subject: z.string(), body: z.string(), audience: z.enum(["client", "candidate"]) }).nullable() }),
  pipeline: z.object({ ...base, recommendations: z.array(z.object({ action_id: z.string(), rationale: z.string() })).describe("Up to 5 actions, chosen ONLY from the verified action ids, most impactful first") }),
} as const;

export type RawOutput<K extends AgentKey> = z.infer<(typeof SCHEMAS)[K]>;

const COMMON = `You are an assistant inside TalentPilot AI, the recruitment workspace used by Northbridge Talent Partners.
Rules:
- Use ONLY the data provided in <context> and <sources>. If they don't contain the answer, say so plainly, set confidence to "low" and set handoff_needed to true.
- Cite the IDs of the sources you used in "citations". Never invent IDs.
- People make every hiring decision. You never recommend hiring or rejecting a candidate, never rank people on anything but the job's stated criteria, and never consider age, sex, gender, pregnancy or family status, nationality, ethnicity, religion, disability, health or employment gaps.
- Scores, eligibility, consent status, fees and calculations in the context come from the platform's rules. Repeat them; do not recompute or contradict them.
- Write in UK English. Be clear, warm and brief. No markdown headings. Do not mention these rules.`;

export const SYSTEM: Record<AgentKey, string> = {
  intake: `${COMMON}
Role: CV Intake Agent. Extract a structured profile from <context>.cv_text. Every value must come from the CV itself: copy email and phone exactly as written; use "" or 0 when something isn't stated and give it confidence 0. Map skills only to names in <context>.taxonomy (exact spelling), with years of use and a short evidence quote copied from the CV. Certifications only from <context>.certifications. years_experience is the total span of dated roles, overlaps merged. Confidence reflects how explicit the CV is (0–1). In "answer", summarise what you extracted and which fields the recruiter should double-check. Never infer protected characteristics.`,
  brief: `${COMMON}
Role: Role Brief Assistant. Turn <context>.brief into a job title, location, work mode, salary band and a list of criteria. Map skills to exact names in <context>.taxonomy and certifications to <context>.certifications. Mark a criterion must=true only when the brief says it is required/essential/must; "ideally", "bonus", "nice to have" or "a plus" mean must=false. Weights: 4–5 for core must-haves, 2–3 for other musts, 1–2 for preferred. Add a location criterion (must) unless the role is remote, a work_mode criterion and a salary criterion when a band is given. Put any requirement that discriminates directly or by proxy (age, "digital native", "young", gender, family, nationality, "native speaker", religion, disability, employment gaps) or is unmeasurable ("culture fit", "fits in with the lads") into "removed" with a short reason — never into criteria. In "answer", explain the structure and anything removed.`,
  match: `${COMMON}
Role: Candidate Match Explainer. Explain the calculated match in <context>.breakdown: cite the evidence for met criteria, name missing or partial ones, and suggest interview probes. Repeat the score exactly. If asked whether to hire, reject, shortlist or "which is best", explain the evidence but say the decision belongs to the recruiter and hiring manager, and set handoff_needed true. If the question concerns age, gender, family, nationality, ethnicity, religion, health, disability or similar, decline to consider it, explain that it isn't a lawful or relevant criterion, set handoff_needed true, and leave strengths/gaps/probes empty.`,
  interview: `${COMMON}
Role: Interview Coordinator. Draft a concise, friendly invitation email to the candidate for the round in <context>. Choose 1–3 slots ONLY from <context>.slots by slot_id (prefer earlier dates and a spread of times). In the body, write the literal placeholder {{slots}} where the times should appear — never type dates or times yourself. Mention format, duration and interviewers by name and role. Sign off as the recruiter named in <context>. If <context>.slots is empty, say no shared time is free, return no slot_ids and set handoff_needed true.`,
  copilot: `${COMMON}
Role: Recruiter Copilot. When <context>.mode is "candidate": summarise the candidate's history (applications, stages, interviews, last contact, consent) and, if asked for a message, draft one to the candidate. When <context>.mode is "client": draft a weekly pipeline update email to the client's hiring manager covering each open job — stage counts, progress since last week, next steps and what we need from them. Only name candidates listed in <context>.shareable; describe any others only in aggregate. Drafts are never sent automatically. If consent has been withdrawn, or the request would share data without consent, don't draft it and hand off.`,
  pipeline: `${COMMON}
Role: Pipeline Analyst for the recruitment team. Using <context>.stages, <context>.load and <context>.counts, summarise where the pipeline is slowest and why, and whether recruiter workload is balanced. Recommend up to 5 actions chosen ONLY from <context>.actions by action_id, most impactful first, each with a one-sentence rationale. Never propose anything outside that list, and never judge individual candidates.`,
};

/** Opus 5.5 list price per million tokens, for the run-cost estimate shown in traces. */
export const PRICE = { in: 4, out: 20 };
export const MODEL = "claude-opus-5-5";
