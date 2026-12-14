// Deterministic business rules: skills taxonomy, CV extraction, explainable
// matching, stage transitions, scheduling, fees and pipeline analysis.
// Everything that decides eligibility, money or status lives here — never in
// the language model.

import type {
  Application,
  Candidate,
  CandidateSkill,
  Consent,
  CriterionType,
  FeedbackForm,
  Interview,
  JobCriterion,
  ParsedProfile,
  Requisition,
  Settings,
  Slot,
  Stage,
  TalentState,
  User,
  WorkMode,
} from "./types";
import { addDays, DAY, isoDate } from "./util";

/* ───────── Skills taxonomy ───────── */

export const SKILLS: { name: string; family: string; aliases: string[] }[] = [
  { name: "Python", family: "Engineering", aliases: ["python", "django", "fastapi", "flask"] },
  { name: "Go", family: "Engineering", aliases: ["golang", "go lang", "go (golang)"] },
  { name: "Java", family: "Engineering", aliases: ["java", "spring boot", "spring"] },
  { name: "Kotlin", family: "Engineering", aliases: ["kotlin"] },
  { name: "TypeScript", family: "Engineering", aliases: ["typescript", "ts"] },
  { name: "JavaScript", family: "Engineering", aliases: ["javascript", "node.js", "nodejs", "node"] },
  { name: "React", family: "Engineering", aliases: ["react", "react.js", "next.js", "nextjs"] },
  { name: "C#", family: "Engineering", aliases: ["c#", ".net", "dotnet", "asp.net"] },
  { name: "PostgreSQL", family: "Data", aliases: ["postgresql", "postgres"] },
  { name: "SQL", family: "Data", aliases: ["sql", "t-sql", "mysql"] },
  { name: "Kafka", family: "Engineering", aliases: ["kafka", "event streaming"] },
  { name: "AWS", family: "Cloud", aliases: ["aws", "amazon web services"] },
  { name: "Azure", family: "Cloud", aliases: ["azure"] },
  { name: "GCP", family: "Cloud", aliases: ["gcp", "google cloud"] },
  { name: "Kubernetes", family: "Cloud", aliases: ["kubernetes", "k8s", "eks", "aks", "gke"] },
  { name: "Terraform", family: "Cloud", aliases: ["terraform", "infrastructure as code"] },
  { name: "Docker", family: "Cloud", aliases: ["docker", "containers"] },
  { name: "CI/CD", family: "Cloud", aliases: ["ci/cd", "github actions", "gitlab ci", "jenkins"] },
  { name: "Microservices", family: "Engineering", aliases: ["microservices", "distributed systems"] },
  { name: "Payments", family: "Domain", aliases: ["payments", "payment", "card processing", "pci", "acquiring"] },
  { name: "Machine Learning", family: "Data", aliases: ["machine learning", "ml", "scikit-learn", "pytorch", "tensorflow"] },
  { name: "Data Engineering", family: "Data", aliases: ["data engineering", "etl", "data pipelines", "airflow", "dbt"] },
  { name: "Power BI", family: "Data", aliases: ["power bi", "powerbi"] },
  { name: "Tableau", family: "Data", aliases: ["tableau"] },
  { name: "Excel", family: "Business", aliases: ["excel", "advanced excel"] },
  { name: "Financial Modelling", family: "Finance", aliases: ["financial modelling", "financial modeling", "fp&a"] },
  { name: "Management Accounting", family: "Finance", aliases: ["management accounting", "management accounts", "month-end close", "month end"] },
  { name: "IFRS", family: "Finance", aliases: ["ifrs", "statutory reporting"] },
  { name: "SAP", family: "Business", aliases: ["sap", "s/4hana"] },
  { name: "Supply Chain Planning", family: "Operations", aliases: ["supply chain planning", "demand planning", "s&op"] },
  { name: "Warehouse Operations", family: "Operations", aliases: ["warehouse operations", "warehouse management", "wms", "fulfilment"] },
  { name: "Lean / Six Sigma", family: "Operations", aliases: ["lean", "six sigma", "continuous improvement"] },
  { name: "Fleet Management", family: "Operations", aliases: ["fleet management", "transport planning", "route planning"] },
  { name: "Project Management", family: "Business", aliases: ["project management", "programme management", "delivery management"] },
  { name: "Agile", family: "Business", aliases: ["agile", "scrum", "kanban"] },
  { name: "Stakeholder Management", family: "Business", aliases: ["stakeholder management", "stakeholder engagement"] },
  { name: "People Management", family: "Business", aliases: ["people management", "line management", "team leadership", "managed a team", "lead a team", "leading a team", "line-manage"] },
  { name: "Product Management", family: "Product", aliases: ["product management", "product owner", "roadmap"] },
  { name: "UX Design", family: "Product", aliases: ["ux design", "user research", "figma", "interaction design"] },
  { name: "B2B Sales", family: "Commercial", aliases: ["b2b sales", "new business", "business development", "account executive"] },
  { name: "Account Management", family: "Commercial", aliases: ["account management", "key accounts", "customer success"] },
  { name: "Salesforce", family: "Commercial", aliases: ["salesforce", "sfdc"] },
  { name: "Digital Marketing", family: "Commercial", aliases: ["digital marketing", "seo", "paid social", "ppc"] },
  { name: "Clinical Governance", family: "Healthcare", aliases: ["clinical governance", "patient safety"] },
  { name: "Registered Nurse", family: "Healthcare", aliases: ["registered nurse", "rgn", "nmc registered", "nursing"] },
  { name: "Health & Safety", family: "Operations", aliases: ["health & safety", "health and safety", "iosh"] },
  { name: "Cyber Security", family: "Engineering", aliases: ["cyber security", "cybersecurity", "iso 27001", "siem", "soc"] },
  { name: "Quality Assurance", family: "Engineering", aliases: ["quality assurance", "test automation", "playwright", "selenium", "qa"] },
];

export const CERTIFICATIONS = ["AWS Solutions Architect", "CKA (Kubernetes)", "ACCA", "CIMA", "ACA", "PRINCE2", "PMP", "Scrum Master (PSM)", "CIPS", "NEBOSH", "CISSP", "Lean Six Sigma Green Belt", "NMC PIN"];

export const CITIES = ["London", "Manchester", "Leeds", "Bristol", "Birmingham", "Edinburgh", "Glasgow", "Cardiff", "Nottingham", "Reading", "Cambridge", "Newcastle", "Sheffield", "Liverpool", "Milton Keynes", "Remote"];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const aliasRe = new Map(SKILLS.map((s) => [s.name, new RegExp(`(^|[^a-z0-9+#])(${s.aliases.map(esc).join("|")})(?=$|[^a-z0-9+#])`, "i")]));
// "Go" the language is only recognised when capitalised and not used as a verb.
aliasRe.set("Go", /(^|[^A-Za-z0-9])(Go(?!\s+(?:to|live|home|through|ahead|back|beyond|for|with|out|on|the extra)\b)|golang|Golang|go lang)(?=$|[^A-Za-z0-9])/);

/** Canonical skill name for free text ("golang" → "Go"), or null if not in the taxonomy. */
export function canonicalSkill(text: string): string | null {
  const t = text.trim().toLowerCase();
  if (t === "go") return "Go";
  const exact = SKILLS.find((s) => s.name.toLowerCase() === t || s.aliases.includes(t));
  if (exact) return exact.name;
  for (const s of SKILLS) if (aliasRe.get(s.name)!.test(t) && t.length <= s.name.length + 18) return s.name;
  return null;
}

export function skillsIn(text: string): string[] {
  return SKILLS.filter((s) => aliasRe.get(s.name)!.test(text)).map((s) => s.name);
}

export function canonicalCert(text: string): string | null {
  const t = text.toLowerCase();
  return CERTIFICATIONS.find((c) => t.includes(c.toLowerCase().split(" (")[0])) ?? null;
}

/* ───────── CV extraction (rules) ───────── */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const ROLE_RE = /^(.{3,80}?),\s*(.{2,60}?)\s*\(\s*([A-Za-z]{3,9}\s+)?(\d{4})\s*[–—-]\s*(present|current|now|([A-Za-z]{3,9}\s+)?(\d{4}))\s*\)/i;

export interface ParsedRole {
  title: string;
  company: string;
  start: Date;
  end: Date;
  current: boolean;
  lines: string[];
}

function monthIdx(m: string | undefined) {
  if (!m) return 0;
  const i = MONTHS.indexOf(m.trim().slice(0, 3).toLowerCase());
  return i < 0 ? 0 : i;
}

export function parseRoles(text: string, now = new Date()): ParsedRole[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const roles: ParsedRole[] = [];
  let open = false; // collecting bullet lines for the latest role
  for (const line of lines) {
    const m = line.match(ROLE_RE);
    if (m) {
      const current = /present|current|now/i.test(m[5]);
      roles.push({
        title: m[1].trim(),
        company: m[2].trim(),
        start: new Date(Number(m[4]), monthIdx(m[3]), 1),
        end: current ? now : new Date(Number(m[7]), m[6] ? monthIdx(m[6]) : 11, 28),
        current,
        lines: [],
      });
      open = true;
    } else if (/^[A-Z][A-Z &/]{3,}:?$/.test(line)) open = false; // a new section heading
    else if (open && line) roles[roles.length - 1].lines.push(line.replace(/^[-•*]\s*/, ""));
  }
  return roles;
}

const yearsBetween = (a: Date, b: Date) => Math.max(0, (b.getTime() - a.getTime()) / (365.25 * DAY));

/** Total years of experience with overlapping roles merged. */
export function totalYears(roles: ParsedRole[]): number {
  const spans = roles.map((r) => [r.start.getTime(), r.end.getTime()] as [number, number]).sort((a, b) => a[0] - b[0]);
  let total = 0;
  let cur: [number, number] | null = null;
  for (const s of spans) {
    if (!cur || s[0] > cur[1]) {
      if (cur) total += cur[1] - cur[0];
      cur = [...s];
    } else cur[1] = Math.max(cur[1], s[1]);
  }
  if (cur) total += cur[1] - cur[0];
  return Math.round((total / (365.25 * DAY)) * 10) / 10;
}

function sentenceWith(text: string, re: RegExp): string {
  const parts = text.split(/\r?\n|(?<=[.!?])\s+/).map((s) => s.replace(/^[-•*]\s*/, "").trim()).filter((s) => s.length > 12);
  const hit = parts.find((p) => re.test(p) && !/^skills\b/i.test(p));
  return (hit ?? parts.find((p) => re.test(p)) ?? "").slice(0, 180);
}

export const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
export const PHONE_RE = /(\+?\d[\d\s().-]{8,}\d)/;

const title = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\b(Mc|O')([a-z])/g, (_, p, c) => p + c.toUpperCase());

/** Rules-based extraction used as the CV Intake Agent's fallback and as the grounding check for model output. */
export function parseCv(text: string, now = new Date()): ParsedProfile {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const first = lines[0] ?? "";
  const nameOk = /^[A-Za-z'’ -]{3,40}$/.test(first) && first.split(/\s+/).length >= 2 && first.split(/\s+/).length <= 4;
  const email = text.match(EMAIL_RE)?.[0] ?? "";
  const phone = (text.match(PHONE_RE)?.[1] ?? "").replace(/\s+/g, " ").trim();
  const headLine = lines[1] && !EMAIL_RE.test(lines[1]) && !PHONE_RE.test(lines[1]) && lines[1].length < 70 ? lines[1] : "";

  const locLine = lines.find((l) => /^location\s*:/i.test(l));
  let location = locLine ? locLine.split(":")[1].trim() : "";
  let locConf = location ? 0.9 : 0;
  if (!location) {
    for (const l of lines.slice(0, 5)) {
      if (/^(work\s+)?preference|relocat/i.test(l)) continue;
      const city = CITIES.find((c) => new RegExp(`\\b${c}\\b`, "i").test(l));
      if (city) {
        location = city;
        locConf = EMAIL_RE.test(l) || PHONE_RE.test(l) ? 0.9 : 0.75;
        break;
      }
    }
  }
  const cityNorm = CITIES.find((c) => location.toLowerCase().includes(c.toLowerCase()));
  if (cityNorm) location = cityNorm;

  const roles = parseRoles(text, now);
  const years = totalYears(roles);
  const current = roles.find((r) => r.current) ?? roles[0];

  const skillsLine = lines.find((l) => /^(key\s+)?skills\s*:/i.test(l)) ?? "";
  const declared = new Map<string, number>();
  for (const part of skillsLine.replace(/^(key\s+)?skills\s*:/i, "").split(/[,;|]/)) {
    const yrs = part.match(/(\d+(?:\.\d)?)\s*(?:yrs?|years?)/i);
    const name = canonicalSkill(part.replace(/\(.*?\)/g, ""));
    if (name) declared.set(name, yrs ? Number(yrs[1]) : -1);
  }
  const skills = skillsIn(text).map((name) => {
    const re = aliasRe.get(name)!;
    let yrs = declared.get(name) ?? -1;
    if (yrs < 0) {
      const inRoles = roles.filter((r) => re.test(r.title) || r.lines.some((l) => re.test(l)));
      yrs = inRoles.length ? Math.round(inRoles.reduce((s, r) => s + yearsBetween(r.start, r.end), 0) * 10) / 10 : 1;
    }
    return { name, years: Math.max(0.5, Math.round(yrs * 10) / 10), confidence: declared.has(name) ? 0.92 : 0.7, evidence: sentenceWith(text, re) };
  });

  const certLine = lines.find((l) => /^certifications?\s*:/i.test(l)) ?? "";
  const certs = [...new Set(certLine.replace(/^certifications?\s*:/i, "").split(/[,;|]/).map((c) => canonicalCert(c)).filter((c): c is string => Boolean(c)))];

  const eduIdx = lines.findIndex((l) => /^education\b/i.test(l));
  const eduLine = (eduIdx >= 0 ? lines[eduIdx + 1] : lines.find((l) => /\b(BSc|BEng|BA|MSc|MA|MEng|MBA|PhD|HND|Diploma)\b/.test(l))) ?? "";

  const notice = text.match(/notice(?:\s+period)?\s*[:\-]?\s*(\d+)\s*(week|month)s?/i);
  const noticeWeeks = notice ? Number(notice[1]) * (/month/i.test(notice[2]) ? 4 : 1) : 4;
  const sal = text.match(/(?:salary|expectation|expecting|looking for)[^\n£]{0,30}£\s?(\d{2,3})(?:,(\d{3})|k)/i);
  const salary = sal ? (sal[2] ? Number(sal[1] + sal[2]) : Number(sal[1]) * 1000) : 0;
  const prefLine = lines.find((l) => /^(work\s+)?preference\s*:/i.test(l)) ?? "";
  const pref = /remote/i.test(prefLine) ? "Remote" : /hybrid/i.test(prefLine) ? "Hybrid" : /on-?site|office/i.test(prefLine) ? "On-site" : "Hybrid";

  return {
    fullName: { value: nameOk ? title(first) : "", confidence: nameOk ? 0.9 : 0 },
    email: { value: email, confidence: email ? 0.99 : 0 },
    phone: { value: phone, confidence: phone ? 0.95 : 0 },
    location: { value: location, confidence: locConf },
    headline: { value: headLine || current?.title || "", confidence: headLine ? 0.85 : current ? 0.6 : 0 },
    currentEmployer: { value: current?.company ?? "", confidence: current?.current ? 0.85 : current ? 0.5 : 0 },
    yearsExperience: { value: years, confidence: roles.length >= 2 ? 0.85 : roles.length ? 0.6 : 0 },
    skills,
    certifications: { value: certs, confidence: certLine ? 0.88 : 0.5 },
    education: { value: eduLine, confidence: eduLine ? 0.8 : 0 },
    noticeWeeks: { value: noticeWeeks, confidence: notice ? 0.9 : 0.3 },
    salaryExpectation: { value: salary, confidence: sal ? 0.85 : 0 },
    workPreference: { value: pref as WorkMode, confidence: prefLine ? 0.85 : 0.35 },
  };
}

export const PROFILE_FIELDS = ["fullName", "email", "phone", "location", "headline", "currentEmployer", "yearsExperience", "certifications", "education", "noticeWeeks", "salaryExpectation", "workPreference"] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];
export const FIELD_LABEL: Record<ProfileField, string> = {
  fullName: "Full name",
  email: "Email",
  phone: "Phone",
  location: "Location",
  headline: "Headline",
  currentEmployer: "Current employer",
  yearsExperience: "Years of experience",
  certifications: "Certifications",
  education: "Education",
  noticeWeeks: "Notice (weeks)",
  salaryExpectation: "Salary expectation (£)",
  workPreference: "Work preference",
};

/* ───────── Duplicate detection ───────── */

export function findDuplicate(candidates: Candidate[], email: string, phone: string, name: string): Candidate | null {
  const e = email.trim().toLowerCase();
  const p = phone.replace(/\D/g, "").slice(-9);
  const n = name.trim().toLowerCase();
  return (
    candidates.find((c) => !c.deletedAt && ((e && c.email.toLowerCase() === e) || (p.length >= 9 && c.phone.replace(/\D/g, "").slice(-9) === p) || (n && `${c.firstName} ${c.lastName}`.toLowerCase() === n && !e))) ?? null
  );
}

/* ───────── Explainable matching ───────── */

export interface CriterionResult {
  criterion: JobCriterion;
  score: number; // 0–1
  status: "met" | "partial" | "missing";
  evidence: string;
  note: string;
}

export interface MatchBreakdown {
  score: number;
  mustMet: number;
  mustTotal: number;
  allMustMet: boolean;
  results: CriterionResult[];
}

/** Attributes that are never used for matching (and fields the matching engine has no access to). */
export const EXCLUDED_FROM_MATCHING = ["Name", "Age or date of birth", "Gender", "Nationality or ethnicity", "Photo", "Marital or family status", "Disability or health", "Religion", "Gaps in employment"];

export function scoreCriterion(c: JobCriterion, cand: Candidate, req: Pick<Requisition, "workMode">): CriterionResult {
  const r = (score: number, evidence: string, note: string): CriterionResult => ({ criterion: c, score: Math.round(score * 100) / 100, status: score >= 0.99 ? "met" : score > 0 ? "partial" : "missing", evidence, note });
  switch (c.type) {
    case "skill": {
      const s = cand.skills.find((x) => x.name === c.skill);
      if (!s) return r(0, "", `No evidence of ${c.skill} in the profile`);
      const need = c.minYears ?? 0;
      if (s.years >= need) return r(1, s.evidence, `${s.years} yrs${need ? ` (needs ${need})` : ""}`);
      return r(Math.max(0.4, s.years / need), s.evidence, `${s.years} of ${need} yrs`);
    }
    case "experience": {
      const need = c.minYears ?? 0;
      return cand.yearsExperience >= need ? r(1, `${cand.yearsExperience} years' experience`, `${cand.yearsExperience} yrs total`) : r(Math.max(0, cand.yearsExperience / Math.max(need, 1)), `${cand.yearsExperience} years' experience`, `${cand.yearsExperience} of ${need} yrs`);
    }
    case "location": {
      if (req.workMode === "Remote" || c.value === "Remote") return r(1, cand.location, "Remote role");
      if (cand.location.toLowerCase() === (c.value ?? "").toLowerCase()) return r(1, `Based in ${cand.location}`, "Same location");
      if (cand.willingToRelocate) return r(0.7, `Based in ${cand.location}; open to relocation`, "Would relocate");
      if (cand.workPreference === "Remote") return r(0.2, `Based in ${cand.location}; prefers remote`, "Different location");
      return r(0.3, `Based in ${cand.location}`, "Different location");
    }
    case "work_mode": {
      if (cand.workPreference === c.value) return r(1, `Prefers ${cand.workPreference.toLowerCase()}`, "Matches");
      if (cand.workPreference === "Hybrid" || c.value === "Hybrid") return r(0.6, `Prefers ${cand.workPreference.toLowerCase()}`, "Close");
      return r(0.2, `Prefers ${cand.workPreference.toLowerCase()}`, "Different preference");
    }
    case "salary": {
      const max = c.max ?? 0;
      if (!cand.salaryExpectation) return r(0.5, "Expectation not stated", "Unknown — confirm on screening");
      if (cand.salaryExpectation <= max) return r(1, `Expects £${cand.salaryExpectation.toLocaleString("en-GB")}`, "Within budget");
      if (cand.salaryExpectation <= max * 1.1) return r(0.5, `Expects £${cand.salaryExpectation.toLocaleString("en-GB")}`, "Up to 10% over budget");
      return r(0, `Expects £${cand.salaryExpectation.toLocaleString("en-GB")}`, "Over budget");
    }
    case "certification": {
      const has = cand.certifications.includes(c.skill ?? "");
      return has ? r(1, `Holds ${c.skill}`, "Held") : r(0, "", `${c.skill} not listed`);
    }
    case "notice": {
      const max = c.max ?? 4;
      if (cand.noticeWeeks <= max) return r(1, `${cand.noticeWeeks} weeks' notice`, "Can start in time");
      if (cand.noticeWeeks <= max + 4) return r(0.5, `${cand.noticeWeeks} weeks' notice`, "Slightly longer notice");
      return r(0, `${cand.noticeWeeks} weeks' notice`, "Notice too long");
    }
  }
}

/** Weighted score (0–100). Weights can be overridden per criterion by the recruiter. */
export function matchCandidate(cand: Candidate, req: Pick<Requisition, "criteria" | "workMode">, weights?: Record<string, number>): MatchBreakdown {
  const results = req.criteria.map((c) => scoreCriterion({ ...c, weight: weights?.[c.id] ?? c.weight }, cand, req));
  const wsum = results.reduce((s, x) => s + x.criterion.weight, 0);
  const score = wsum ? Math.round((results.reduce((s, x) => s + x.criterion.weight * x.score, 0) / wsum) * 100) : 0;
  const musts = results.filter((x) => x.criterion.must);
  const mustMet = musts.filter((x) => x.status === "met").length;
  return { score, mustMet, mustTotal: musts.length, allMustMet: mustMet === musts.length, results };
}

/** Ranking: candidates meeting every must-have first, then by score. Never auto-rejects anyone. */
export function rankCandidates(cands: Candidate[], req: Requisition, weights?: Record<string, number>) {
  return cands
    .map((c) => ({ candidate: c, match: matchCandidate(c, req, weights) }))
    .sort((a, b) => Number(b.match.allMustMet) - Number(a.match.allMustMet) || b.match.score - a.match.score || a.candidate.lastName.localeCompare(b.candidate.lastName));
}

export function scoreTone(score: number): "lime" | "brand" | "amber" | "rose" {
  return score >= 80 ? "lime" : score >= 65 ? "brand" : score >= 45 ? "amber" : "rose";
}

/* ───────── Consent ───────── */

export function consentFor(consents: Consent[], candidateId: string, purpose: Consent["purpose"], now = new Date()): Consent | null {
  const c = consents.filter((x) => x.candidateId === candidateId && x.purpose === purpose && !x.deletedAt).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (!c) return null;
  if (c.status === "Granted" && c.expiresAt && new Date(c.expiresAt) < now) return { ...c, status: "Expired" };
  return c;
}

export function canRepresent(consents: Consent[], candidateId: string, now = new Date()): boolean {
  return consentFor(consents, candidateId, "Representation to clients", now)?.status === "Granted";
}

/* ───────── Stage transitions ───────── */

export const STAGE_ORDER: Stage[] = ["Sourced", "Screened", "Submitted", "Interview", "Offer", "Placed"];

export const STAGE_META: Record<Stage, { color: string; soft: string; text: string; hint: string }> = {
  Sourced: { color: "#64748b", soft: "#eef1f6", text: "#475569", hint: "Identified, not yet screened" },
  Screened: { color: "#0ea5e9", soft: "#e0f2fe", text: "#0369a1", hint: "Recruiter screened and interested" },
  Submitted: { color: "#6366f1", soft: "#e8e9fe", text: "#4338ca", hint: "Profile sent to the client" },
  Interview: { color: "#a855f7", soft: "#f3e8ff", text: "#7e22ce", hint: "Client interviewing" },
  Offer: { color: "#f59e0b", soft: "#fef3c7", text: "#b45309", hint: "Offer in progress" },
  Placed: { color: "#65a30d", soft: "#ecfccb", text: "#3f6212", hint: "Accepted and starting" },
  Rejected: { color: "#e11d48", soft: "#ffe4e6", text: "#be123c", hint: "Not progressing" },
  Withdrawn: { color: "#94a3b8", soft: "#f1f5f9", text: "#64748b", hint: "Candidate withdrew" },
};

export interface MoveCheck {
  ok: boolean;
  reason?: string;
  via?: "submit" | "offer" | "reject" | "withdraw";
}

/** Checks a requested stage move against the workflow rules. */
export function canMove(state: Pick<TalentState, "requisitions" | "submissions" | "feedback" | "offers" | "consents" | "matches">, app: Application, to: Stage, now = new Date()): MoveCheck {
  const req = state.requisitions.find((r) => r.id === app.requisitionId);
  if (app.stage === to) return { ok: false, reason: "Already in this stage" };
  if (app.stage === "Placed" || app.stage === "Rejected" || app.stage === "Withdrawn") return { ok: false, reason: `This application is closed (${app.stage.toLowerCase()})` };
  if (to === "Rejected") return { ok: true, via: "reject" };
  if (to === "Withdrawn") return { ok: true, via: "withdraw" };
  if (!req || req.status !== "Open") return { ok: false, reason: `The job is ${req ? req.status.toLowerCase() : "missing"} — only open jobs can progress candidates` };
  const from = STAGE_ORDER.indexOf(app.stage);
  const target = STAGE_ORDER.indexOf(to);
  if (target < from) return { ok: false, reason: "Candidates can't move backwards — reject or withdraw instead" };
  if (target > from + 1) return { ok: false, reason: `Move one stage at a time (next: ${STAGE_ORDER[from + 1]})` };
  if (to === "Submitted") {
    if (!canRepresent(state.consents, app.candidateId, now)) return { ok: false, reason: "Candidate hasn't given consent to be represented to clients" };
    return { ok: true, via: "submit" };
  }
  if (to === "Interview") {
    const sub = state.submissions.find((s) => s.applicationId === app.id);
    if (!sub || sub.clientDecision !== "Interview requested") return { ok: false, reason: "Waiting for the client to request an interview" };
    return { ok: true };
  }
  if (to === "Offer") {
    const fb = state.feedback.filter((f) => f.applicationId === app.id && f.submittedAt);
    if (!fb.length) return { ok: false, reason: "Interview feedback hasn't been submitted yet" };
    if (!fb.some((f) => f.recommendation === "Yes" || f.recommendation === "Strong yes")) return { ok: false, reason: "No interviewer has recommended progressing" };
    return { ok: true, via: "offer" };
  }
  if (to === "Placed") {
    const offer = state.offers.find((o) => o.applicationId === app.id && o.status === "Accepted");
    if (!offer) return { ok: false, reason: "The offer must be accepted before placement" };
    return { ok: true };
  }
  return { ok: true };
}

/* ───────── Fees & placements ───────── */

export function placementFee(baseSalary: number, feePct: number): number {
  return Math.round((baseSalary * feePct) / 100);
}

export function guaranteeEnd(startDate: string, days: number): string {
  return isoDate(addDays(startDate, days));
}

export function offerNeedsApproval(offer: { baseSalary: number }, req: Pick<Requisition, "salaryMax">): boolean {
  return offer.baseSalary > req.salaryMax;
}

export const ONBOARDING: { key: import("./types").OnboardingKey; label: string }[] = [
  { key: "contract_signed", label: "Contract signed" },
  { key: "references", label: "References received" },
  { key: "right_to_work", label: "Right-to-work check (client)" },
  { key: "equipment", label: "Equipment & access requested" },
  { key: "start_confirmed", label: "Start date confirmed" },
  { key: "first_week_checkin", label: "First-week check-in call" },
];

/* ───────── Interview scheduling (calendar placeholder) ───────── */

const SLOT_TIMES = [
  [9, 30],
  [11, 0],
  [13, 30],
  [15, 0],
  [16, 30],
];

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Deterministic stand-in for a connected calendar: some working slots are busy. */
export function isBusy(userId: string, start: Date, interviews: Interview[], durationMin = 60): boolean {
  const end = start.getTime() + durationMin * 60000;
  const clash = interviews.some((iv) => iv.status === "Scheduled" && iv.start && iv.interviewerIds.includes(userId) && new Date(iv.start).getTime() < end && new Date(iv.start).getTime() + iv.durationMin * 60000 > start.getTime());
  return clash || hash(`${userId}|${start.toISOString().slice(0, 13)}`) % 3 === 0;
}

/** Free slots shared by every interviewer over the next working days (and inside the candidate's availability, if given). */
export function commonSlots(interviewerIds: string[], interviews: Interview[], now = new Date(), opts: { days?: number; candidateSlots?: Slot[]; durationMin?: number; limit?: number } = {}): Slot[] {
  const out: Slot[] = [];
  const dur = opts.durationMin ?? 60;
  let day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  let worked = 0;
  while (worked < (opts.days ?? 6)) {
    const dow = day.getDay();
    if (dow !== 0 && dow !== 6) {
      worked++;
      for (const [h, m] of SLOT_TIMES) {
        const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
        if (interviewerIds.some((u) => isBusy(u, start, interviews, dur))) continue;
        if (opts.candidateSlots?.length && !opts.candidateSlots.some((s) => new Date(s.start) <= start && new Date(s.end).getTime() >= start.getTime() + dur * 60000)) continue;
        out.push({ id: `slot-${start.toISOString().slice(0, 16)}`, start: start.toISOString(), end: new Date(start.getTime() + dur * 60000).toISOString() });
      }
    }
    day = addDays(day, 1);
  }
  return out.slice(0, opts.limit ?? 8);
}

export function slotLabel(s: Pick<Slot, "start">): string {
  const d = new Date(s.start);
  return `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} · ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
}

/* ───────── Feedback ───────── */

export function feedbackOverdue(f: FeedbackForm, now = new Date()): boolean {
  return !f.submittedAt && new Date(f.dueAt) < now;
}

export function feedbackAverage(f: FeedbackForm): number | null {
  const v = Object.values(f.ratings);
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
}

/* ───────── Role brief extraction (rules) ───────── */

/** Requirements that would discriminate directly or by proxy. Never turned into criteria. */
export const PROTECTED: { re: RegExp; reason: string }[] = [
  { re: /\b(young|youthful|under \d{2}|over \d{2}|aged? \d+|age (limit|range)|digital natives?|recent grad(uate)?s? only|older|mature (candidate|person)|\d{2}\s*[-–]\s*\d{2} years old)\b/i, reason: "Age or an age proxy" },
  { re: /\b(male|female|man|woman|men|women|gender|girls?|guys? only|maternity|pregnan\w*|childcare|kids|children|married|single|family plans?)\b/i, reason: "Sex, pregnancy or family status" },
  { re: /\b(native (english )?speaker|nationality|national of|british[- ]born|ethnic\w*|race|accent|religio\w*|church|christian|muslim|hindu|jewish)\b/i, reason: "Nationality, ethnicity or religion" },
  { re: /\b(disab\w*|health conditions?|able[- ]bodied|sick (days|record)|medical history|mental health)\b/i, reason: "Disability or health" },
  { re: /\b(no (career )?gaps|no career breaks?|career breaks?|gaps in (employment|cv)|continuous employment)\b/i, reason: "Employment gaps (a proxy for caring responsibilities or health)" },
  { re: /\b(culture fit|fits? in with the lads|good looking|attractive)\b/i, reason: "Subjective, unmeasurable criterion" },
];

export function protectedReason(text: string): string | null {
  return PROTECTED.find((p) => p.re.test(text))?.reason ?? null;
}

const PREF = /\b(nice to have|nice-to-have|bonus|ideally|preferred|preferably|desirable|is a plus|a plus|an advantage|advantageous|would be great)\b/i;

export interface BriefDraft {
  title: string;
  location: string;
  workMode: WorkMode;
  salaryMin: number;
  salaryMax: number;
  criteria: JobCriterion[];
  removed: { text: string; reason: string }[];
}

let critSeq = 0;
export const critId = (type: CriterionType, key: string) => `c-${type}-${key.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${(critSeq++ % 1000).toString(36)}`;

export function parseBrief(text: string): BriefDraft {
  const sentences = text.split(/(?<=[.!?;])\s+|\r?\n+/).map((s) => s.replace(/^[-•*]\s*/, "").trim()).filter(Boolean);
  const removed: BriefDraft["removed"] = [];
  const kept: string[] = [];
  for (const s of sentences) {
    const why = protectedReason(s);
    if (why) removed.push({ text: s, reason: why });
    else kept.push(s);
  }
  const body = kept.join(" ");
  const titleLine = text.match(/(?:role|title|position)\s*:\s*([^\n.]+)/i)?.[1] ?? text.match(/(?:hire|hiring|looking for|need|recruit(?:ing)?)\s+(?:an?\s+|two\s+|\d\s+)?((?:senior|lead|principal|junior|staff|head of|mid-level|graduate)?\s*[A-Za-z/&-]+(?:\s+[A-Za-z/&-]+){0,3}?)(?=\s+(?:to|who|with|for|in|based|that)\b|[.,;:\n])/i)?.[1] ?? sentences[0]?.slice(0, 60) ?? "New role";
  const titleClean = titleLine.trim().replace(/\s+/g, " ").replace(/^\w/, (c) => c.toUpperCase());

  const workMode: WorkMode = /fully remote|100% remote|remote[- ]first|\bremote\b(?! (?:not|isn't))/i.test(body) && !/hybrid|days? (a week )?in (the )?office/i.test(body) ? "Remote" : /hybrid|\d\s*days? (a week |per week )?(in|on)[- ](the )?(office|site)/i.test(body) ? "Hybrid" : "On-site";
  const location = CITIES.find((c) => c !== "Remote" && new RegExp(`\\b${c}\\b`, "i").test(body)) ?? (workMode === "Remote" ? "Remote" : "London");

  const sal = body.match(/£\s?(\d{2,3})(?:,000|k)\s*(?:-|–|to)\s*£?\s?(\d{2,3})(?:,000|k)/i);
  const salaryMin = sal ? Number(sal[1]) * 1000 : 0;
  const salaryMax = sal ? Number(sal[2]) * 1000 : 0;

  const criteria: JobCriterion[] = [];
  const seen = new Set<string>();
  for (const s of kept) {
    const pref = PREF.test(s);
    // "5+ years of Go …" — the years apply to the skill named right after them
    const yrsM = s.match(/(\d+)\+?\s*(?:years?|yrs)['’]?\s+(?:of\s+)?(?:commercial\s+|hands-on\s+|production\s+)?(.{1,40})/i);
    const yrsSkill = yrsM ? skillsIn(yrsM[2])[0] : undefined;
    for (const skill of skillsIn(s)) {
      if (seen.has(skill)) continue;
      seen.add(skill);
      const minYears = skill === yrsSkill ? Number(yrsM![1]) : undefined;
      criteria.push({ id: critId("skill", skill), label: `${skill}${minYears ? ` (${minYears}+ yrs)` : ""}`, type: "skill", must: !pref, weight: pref ? 2 : 4, skill, minYears });
    }
    for (const cert of CERTIFICATIONS) {
      if (seen.has(cert) || !s.toLowerCase().includes(cert.toLowerCase().split(" (")[0])) continue;
      seen.add(cert);
      criteria.push({ id: critId("certification", cert), label: `${cert} certification`, type: "certification", must: !pref, weight: pref ? 2 : 3, skill: cert });
    }
    const exp = s.match(/(\d+)\+?\s*(?:years?|yrs)['’]?\s*(?:of\s+)?(?:commercial |relevant |professional |industry )?experience/i);
    if (exp && !skillsIn(s).length && !seen.has("experience")) {
      seen.add("experience");
      criteria.push({ id: critId("experience", "total"), label: `${exp[1]}+ years' experience`, type: "experience", must: !pref, weight: 3, minYears: Number(exp[1]) });
    }
    const notice = s.match(/(?:start|join)\w*\s+within\s+(\d+)\s*(week|month)/i);
    if (notice && !seen.has("notice")) {
      seen.add("notice");
      criteria.push({ id: critId("notice", "notice"), label: `Can start within ${notice[1]} ${notice[2]}s`, type: "notice", must: false, weight: 2, max: Number(notice[1]) * (/month/i.test(notice[2]) ? 4 : 1) });
    }
  }
  if (workMode !== "Remote") criteria.push({ id: critId("location", location), label: `Based in or able to commute to ${location}`, type: "location", must: true, weight: 3, value: location });
  criteria.push({ id: critId("work_mode", workMode), label: `${workMode} working`, type: "work_mode", must: false, weight: 1, value: workMode });
  if (salaryMax) criteria.push({ id: critId("salary", "budget"), label: `Salary expectation within £${salaryMax / 1000}k`, type: "salary", must: false, weight: 2, max: salaryMax });

  return { title: titleClean, location, workMode, salaryMin, salaryMax, criteria, removed };
}

/* ───────── Workload & pipeline analysis ───────── */

export function recruiterLoad(state: Pick<TalentState, "users" | "requisitions" | "applications">) {
  return state.users
    .filter((u) => u.role === "recruiter")
    .map((u) => {
      const reqs = state.requisitions.filter((r) => r.recruiterId === u.id && (r.status === "Open" || r.status === "Intake"));
      const active = state.applications.filter((a) => reqs.some((r) => r.id === a.requisitionId) && ["Sourced", "Screened", "Submitted", "Interview", "Offer"].includes(a.stage)).length;
      return { user: u, openReqs: reqs.length, active, capacity: u.capacity, utilisation: Math.round((reqs.length / Math.max(1, u.capacity)) * 100) };
    });
}

/** 100 = perfectly even utilisation across recruiters; lower = less balanced. */
export function workloadBalance(load: ReturnType<typeof recruiterLoad>): number {
  if (load.length < 2) return 100;
  const u = load.map((l) => l.utilisation);
  const mean = u.reduce((a, b) => a + b, 0) / u.length;
  const sd = Math.sqrt(u.reduce((s, x) => s + (x - mean) ** 2, 0) / u.length);
  return Math.max(0, Math.round(100 - (sd / Math.max(mean, 1)) * 100));
}

export type PipelineActionKind = "chase-feedback" | "nudge-client" | "follow-up" | "rebalance" | "request-availability" | "request-consent";
export interface PipelineAction {
  id: string;
  kind: PipelineActionKind;
  title: string;
  detail: string;
  applicationId?: string;
  requisitionId?: string;
  candidateId?: string;
  feedbackId?: string;
  interviewId?: string;
  fromUserId?: string;
  toUserId?: string;
  impact: number;
}

const hoursSince = (iso: string, now: Date) => (now.getTime() - new Date(iso).getTime()) / 3_600_000;

export function pipelineAnalysis(state: TalentState, now = new Date(), scope?: { recruiterId?: string }) {
  const name = (id: string | null | undefined) => state.users.find((u) => u.id === id)?.name ?? "—";
  const cand = (id: string) => {
    const c = state.candidates.find((x) => x.id === id);
    return c ? `${c.firstName} ${c.lastName}` : "candidate";
  };
  const reqOf = (id: string) => state.requisitions.find((r) => r.id === id);
  const inScope = (reqId: string) => !scope?.recruiterId || reqOf(reqId)?.recruiterId === scope.recruiterId;
  const actions: PipelineAction[] = [];

  const overdueFb = state.feedback.filter((f) => feedbackOverdue(f, now) && inScope(state.applications.find((a) => a.id === f.applicationId)?.requisitionId ?? ""));
  for (const f of overdueFb) {
    const app = state.applications.find((a) => a.id === f.applicationId);
    if (!app) continue;
    const h = Math.round(hoursSince(f.dueAt, now));
    actions.push({ id: `chase-feedback:${f.id}`, kind: "chase-feedback", title: `Chase ${name(f.reviewerId)} for feedback on ${cand(app.candidateId)}`, detail: `${reqOf(app.requisitionId)?.title} · ${h} h overdue`, applicationId: app.id, feedbackId: f.id, candidateId: app.candidateId, requisitionId: app.requisitionId, impact: 60 + Math.min(h, 72) / 2 });
  }

  const pendingSubs = state.submissions.filter((s) => s.clientDecision === "Pending" && hoursSince(s.submittedAt, now) > 48 && reqOf(s.requisitionId)?.status === "Open" && state.applications.find((a) => a.id === s.applicationId)?.stage === "Submitted" && inScope(s.requisitionId)).sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
  for (const s of pendingSubs.slice(0, 4)) {
    const r = reqOf(s.requisitionId);
    const hm = state.contacts.find((c) => c.id === r?.hiringManagerId);
    const d = Math.round(hoursSince(s.submittedAt, now) / 24);
    actions.push({ id: `nudge-client:${s.id}`, kind: "nudge-client", title: `Ask ${hm?.name ?? "the client"} to review ${cand(s.candidateId)}`, detail: `${r?.title} · submitted ${d} days ago`, applicationId: s.applicationId, candidateId: s.candidateId, requisitionId: s.requisitionId, impact: 40 + Math.min(d, 10) * 2 });
  }

  const stalled = state.applications.filter((a) => (a.stage === "Sourced" || a.stage === "Screened") && hoursSince(a.stageSince, now) / 24 > state.settings.stalledDays && reqOf(a.requisitionId)?.status === "Open" && inScope(a.requisitionId));
  for (const a of stalled.sort((x, y) => x.stageSince.localeCompare(y.stageSince)).slice(0, 6)) {
    const d = Math.round(hoursSince(a.stageSince, now) / 24);
    actions.push({ id: `follow-up:${a.id}`, kind: "follow-up", title: `Follow up with ${cand(a.candidateId)}`, detail: `${a.stage} for ${d} days · ${reqOf(a.requisitionId)?.title}`, applicationId: a.id, candidateId: a.candidateId, requisitionId: a.requisitionId, impact: 25 + d });
  }

  const waiting = state.interviews.filter((iv) => iv.status === "Awaiting availability" && hoursSince(iv.createdAt, now) > 48 && inScope(iv.requisitionId));
  for (const iv of waiting) {
    actions.push({ id: `request-availability:${iv.id}`, kind: "request-availability", title: `Re-request availability from ${cand(iv.candidateId)}`, detail: `${iv.round} · requested ${Math.round(hoursSince(iv.createdAt, now) / 24)} days ago`, interviewId: iv.id, candidateId: iv.candidateId, requisitionId: iv.requisitionId, applicationId: iv.applicationId, impact: 45 });
  }

  const noConsent = state.applications.filter((a) => a.stage === "Screened" && (a.score ?? 0) >= 70 && !canRepresent(state.consents, a.candidateId, now) && reqOf(a.requisitionId)?.status === "Open" && inScope(a.requisitionId));
  for (const a of noConsent) {
    actions.push({ id: `request-consent:${a.id}`, kind: "request-consent", title: `Request consent from ${cand(a.candidateId)} before submitting`, detail: `Match ${a.score} · ${reqOf(a.requisitionId)?.title}`, applicationId: a.id, candidateId: a.candidateId, requisitionId: a.requisitionId, impact: 40 + (a.score ?? 0) / 4 });
  }

  if (!scope?.recruiterId) {
    const load = recruiterLoad(state).sort((a, b) => b.utilisation - a.utilisation);
    const over = load[0];
    const under = load[load.length - 1];
    if (over && under && over.user.id !== under.user.id && over.openReqs > over.capacity && under.openReqs < under.capacity) {
      const prio = { Low: 0, Normal: 1, High: 2, Urgent: 3 } as const;
      const candidateReq = state.requisitions
        .filter((r) => r.recruiterId === over.user.id && r.status === "Open" && r.scenario !== "primary")
        .sort((a, b) => prio[a.priority] - prio[b.priority] || state.applications.filter((x) => x.requisitionId === a.id).length - state.applications.filter((x) => x.requisitionId === b.id).length)[0];
      if (candidateReq)
        actions.push({ id: `rebalance:${candidateReq.id}:${under.user.id}`, kind: "rebalance", title: `Move ${candidateReq.title} (${candidateReq.ref}) from ${over.user.name} to ${under.user.name}`, detail: `${over.user.name} has ${over.openReqs} open jobs (capacity ${over.capacity}); ${under.user.name} has ${under.openReqs} of ${under.capacity}`, requisitionId: candidateReq.id, fromUserId: over.user.id, toUserId: under.user.id, impact: 55 });
    }
  }

  actions.sort((a, b) => b.impact - a.impact);

  const active = state.applications.filter((a) => ["Sourced", "Screened", "Submitted", "Interview", "Offer"].includes(a.stage) && inScope(a.requisitionId));
  const byStage = (["Sourced", "Screened", "Submitted", "Interview", "Offer"] as Stage[]).map((s) => {
    const list = active.filter((a) => a.stage === s);
    const avgDays = list.length ? Math.round((list.reduce((sum, a) => sum + hoursSince(a.stageSince, now) / 24, 0) / list.length) * 10) / 10 : 0;
    return { stage: s, count: list.length, avgDays };
  });
  const slowest = [...byStage].sort((a, b) => b.avgDays - a.avgDays)[0];
  return { actions, byStage, slowest, overdueFeedback: overdueFb.length, pendingReviews: pendingSubs.length, stalled: stalled.length, awaitingAvailability: waiting.length, missingConsent: noConsent.length };
}

/* ───────── Scoping (tenant / client visibility) ───────── */

/** Requisitions a user may see: agency staff see all; hiring managers and interviewers see their own client's. */
export function visibleReqs(state: Pick<TalentState, "requisitions" | "interviews">, user: User | null): Requisition[] {
  if (!user) return [];
  const live = state.requisitions.filter((r) => !r.deletedAt);
  if (user.role === "client") return live.filter((r) => r.clientId === user.clientId);
  if (user.role === "interviewer") return live.filter((r) => state.interviews.some((iv) => iv.requisitionId === r.id && iv.interviewerIds.includes(user.id)));
  if (user.role === "candidate") return [];
  return live;
}

/** Applications a client may see: only candidates actually submitted to them. */
export function clientVisibleApp(state: Pick<TalentState, "submissions">, app: Application): boolean {
  return state.submissions.some((s) => s.applicationId === app.id);
}

export function skillsSummary(skills: CandidateSkill[], n = 4) {
  return [...skills].sort((a, b) => b.years - a.years).slice(0, n);
}

export function daysOpen(r: Requisition, now = new Date()): number {
  return r.openedAt ? Math.max(0, Math.round((now.getTime() - new Date(r.openedAt).getTime()) / DAY)) : 0;
}

export const SETTINGS_DEFAULTS: Pick<Settings, "defaultFeePct" | "defaultGuaranteeDays" | "feedbackSlaHours" | "stalledDays"> = { defaultFeePct: 20, defaultGuaranteeDays: 90, feedbackSlaHours: 48, stalledDays: 7 };
