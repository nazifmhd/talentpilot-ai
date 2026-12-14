"use client";

import { useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, CalendarPlus, Check, CircleDashed, FileCheck2, Minus, Send, ShieldCheck, ShieldX, Sparkles, X } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { canMove, canRepresent, consentFor, EXCLUDED_FROM_MATCHING, matchCandidate, offerNeedsApproval, scoreTone, skillsSummary, STAGE_META, type CriterionResult } from "@/lib/rules";
import type { Application, Candidate, Interview, JobCriterion, Recommendation, RejectReason, Requisition, Stage } from "@/lib/types";
import { addDays, isoDate, money } from "@/lib/util";
import { Assistant } from "./assistant";
import { Avatar, Badge, Button, Callout, cx, done, Field, Input, Modal, Select, Textarea, toast } from "./ui";

/* ───────── Small pieces ───────── */

export function StageBadge({ stage, className }: { stage: Stage; className?: string }) {
  const m = STAGE_META[stage];
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[0.7rem] font-bold whitespace-nowrap", className)} style={{ background: m.soft, color: m.text }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: m.color }} />
      {stage}
    </span>
  );
}

export function ScoreChip({ score, size = "md", allMust }: { score: number | null; size?: "sm" | "md" | "lg"; allMust?: boolean }) {
  if (score === null) return <span className="text-[0.72rem] text-ink-3">—</span>;
  const tone = scoreTone(score);
  const map = { lime: "bg-lime-soft text-lime ring-lime/25", brand: "bg-brand-soft text-brand ring-brand/20", amber: "bg-amber-soft text-amber ring-amber/25", rose: "bg-rose-soft text-rose ring-rose/20" } as const;
  const dims = { sm: "h-6 min-w-9 text-[0.7rem]", md: "h-7 min-w-11 text-[0.78rem]", lg: "h-11 min-w-16 text-[1.05rem]" }[size];
  return (
    <span className={cx("inline-flex items-center justify-center gap-0.5 rounded-lg px-1.5 font-extrabold ring-1 tabular", map[tone], dims)} title={allMust === false ? "Missing at least one must-have" : "Match score"}>
      {score}
      {allMust === false && <AlertTriangle className="h-3 w-3" />}
    </span>
  );
}

export function EvidenceChip({ r }: { r: CriterionResult }) {
  const icon = r.status === "met" ? <Check className="h-3 w-3" /> : r.status === "partial" ? <CircleDashed className="h-3 w-3" /> : <Minus className="h-3 w-3" />;
  const tone = r.status === "met" ? "bg-lime-soft text-lime ring-lime/20" : r.status === "partial" ? "bg-amber-soft text-amber ring-amber/20" : "bg-paper-2 text-ink-3 ring-line";
  return (
    <span className={cx("inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.7rem] font-semibold ring-1", tone)} title={r.evidence || r.note}>
      {icon}
      <span className="truncate">{r.criterion.label}</span>
      {r.criterion.must && <span className="opacity-60">•</span>}
    </span>
  );
}

export function ConsentBadge({ candidateId }: { candidateId: string }) {
  const consents = useStore((s) => s.consents);
  const c = consentFor(consents, candidateId, "Representation to clients");
  const ok = canRepresent(consents, candidateId);
  if (ok)
    return (
      <Badge tone="lime">
        <ShieldCheck className="h-3 w-3" /> Consent to represent
      </Badge>
    );
  return (
    <Badge tone={c?.status === "Withdrawn" ? "rose" : "amber"}>
      <ShieldX className="h-3 w-3" /> {c ? `Consent ${c.status.toLowerCase()}` : "No consent"}
    </Badge>
  );
}

export function CandidateName({ c, sub, size = 34 }: { c: Candidate; sub?: ReactNode; size?: number }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <Avatar name={`${c.firstName} ${c.lastName}`} hue={c.hue} size={size} />
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold text-ink">
          {c.firstName} {c.lastName}
        </span>
        {sub !== undefined && <span className="block truncate text-[0.75rem] text-ink-3">{sub}</span>}
      </span>
    </span>
  );
}

export function SkillPills({ c, n = 4 }: { c: Candidate; n?: number }) {
  return (
    <span className="flex flex-wrap gap-1">
      {skillsSummary(c.skills, n).map((k) => (
        <span key={k.name} className="rounded-md bg-paper-2 px-1.5 py-0.5 text-[0.68rem] font-semibold text-ink-2">
          {k.name} <span className="text-ink-3">{k.years}y</span>
        </span>
      ))}
    </span>
  );
}

/* ───────── Explainable match ───────── */

export function MatchBreakdownView({ cand, req, weights, onWeight, compact }: { cand: Candidate; req: Requisition; weights: Record<string, number>; onWeight?: (id: string, w: number) => void; compact?: boolean }) {
  const blind = useStore((s) => s.settings.blindMatching);
  const m = useMemo(() => matchCandidate(cand, req, weights), [cand, req, weights]);
  return (
    <div>
      <div className="flex items-center gap-3">
        <ScoreChip score={m.score} size="lg" />
        <div className="min-w-0">
          <p className="text-sm font-bold text-ink">{blind ? `Candidate ${cand.ref}` : `${cand.firstName} ${cand.lastName}`}</p>
          <p className={cx("text-[0.78rem]", m.allMustMet ? "text-lime" : "text-amber")}>
            {m.mustMet}/{m.mustTotal} must-haves met{m.allMustMet ? "" : " — recruiter review needed (never auto-rejected)"}
          </p>
        </div>
      </div>
      <ul className="mt-3 divide-y divide-line-2 rounded-xl border border-line-2">
        {m.results.map((r) => (
          <li key={r.criterion.id} className="px-3 py-2.5">
            <div className="flex items-center gap-2">
              <StatusDot status={r.status} />
              <p className="min-w-0 flex-1 truncate text-[0.82rem] font-semibold text-ink">
                {r.criterion.label}
                {r.criterion.must ? <span className="ml-1.5 rounded bg-nav px-1 py-px text-[0.6rem] font-bold text-white uppercase">Must</span> : <span className="ml-1.5 rounded bg-paper-2 px-1 py-px text-[0.6rem] font-bold text-ink-3 uppercase">Nice</span>}
              </p>
              <span className="text-[0.72rem] font-bold text-ink-2 tabular">{Math.round(r.score * 100)}%</span>
            </div>
            {!compact && (
              <p className="mt-1 pl-5 text-[0.75rem] text-ink-3">
                {r.evidence ? <span className="text-ink-2">“{r.evidence}”</span> : r.note}
                {r.evidence && r.note ? <span> · {r.note}</span> : null}
              </p>
            )}
            {onWeight && (
              <div className="mt-1.5 flex items-center gap-2 pl-5">
                <span className="w-12 text-[0.68rem] font-semibold text-ink-3">Weight</span>
                <input type="range" min={1} max={5} step={1} value={weights[r.criterion.id] ?? r.criterion.weight} onChange={(e) => onWeight(r.criterion.id, Number(e.target.value))} className="h-1.5 flex-1 cursor-pointer accent-[var(--color-brand)]" aria-label={`Weight for ${r.criterion.label}`} />
                <span className="w-4 text-right text-[0.72rem] font-bold text-ink tabular">{weights[r.criterion.id] ?? r.criterion.weight}</span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {!compact && (
        <p className="mt-2 text-[0.7rem] text-ink-3">
          Never used for matching: {EXCLUDED_FROM_MATCHING.join(", ").toLowerCase()}.
        </p>
      )}
    </div>
  );
}

function StatusDot({ status }: { status: CriterionResult["status"] }) {
  return <span className={cx("grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full", status === "met" ? "bg-lime" : status === "partial" ? "bg-amber" : "bg-line")}>{status === "met" && <Check className="h-2.5 w-2.5 text-white" />}</span>;
}

export function defaultWeights(criteria: JobCriterion[]) {
  return Object.fromEntries(criteria.map((c) => [c.id, c.weight]));
}

/* ───────── Stage moves ───────── */

type Pending = { kind: "submit" | "offer" | "reject"; app: Application } | null;

/** Applies a stage move with the same rules the service layer enforces; opens the right form where one is needed. */
export function useStageMove() {
  const [pending, setPending] = useState<Pending>(null);
  const tryMove = (app: Application, to: Stage) => {
    const s = useStore.getState();
    const check = canMove(s, app, to);
    if (check.ok && check.via === "submit") return setPending({ kind: "submit", app });
    if (check.ok && check.via === "offer") return setPending({ kind: "offer", app });
    if (check.ok && (check.via === "reject" || check.via === "withdraw")) return setPending({ kind: "reject", app });
    const r = attempt(() => s.moveStage(app.id, to));
    if (r.ok) toast.success(`Moved to ${to}`);
    else
      toast.error(r.error);
  };
  const modals = (
    <>
      {pending?.kind === "submit" && <SubmitModal app={pending.app} onClose={() => setPending(null)} />}
      {pending?.kind === "offer" && <OfferModal app={pending.app} onClose={() => setPending(null)} />}
      {pending?.kind === "reject" && <RejectModal app={pending.app} onClose={() => setPending(null)} />}
    </>
  );
  return { tryMove, modals, open: (kind: "submit" | "offer" | "reject", app: Application) => setPending({ kind, app }) };
}

export function SubmitModal({ app, onClose }: { app: Application; onClose: () => void }) {
  const s = useStore();
  const cand = s.candidates.find((c) => c.id === app.candidateId)!;
  const req = s.requisitions.find((r) => r.id === app.requisitionId)!;
  const m = matchCandidate(cand, req);
  const met = m.results.filter((r) => r.status === "met").map((r) => r.criterion.label);
  const [summary, setSummary] = useState(
    `${cand.firstName} is a ${cand.headline.toLowerCase()} based in ${cand.location} with ${cand.yearsExperience} years' experience, currently at ${cand.currentEmployer}. Strong on ${met.slice(0, 4).join(", ")}. Looking for ${money(cand.salaryExpectation, "GBP")}, ${cand.noticeWeeks}-week notice, prefers ${cand.workPreference.toLowerCase()} working.`,
  );
  const consentOk = canRepresent(s.consents, cand.id);
  return (
    <Modal
      open
      onClose={onClose}
      title={`Submit ${cand.firstName} ${cand.lastName} to ${s.clients.find((c) => c.id === req.clientId)?.name}`}
      description={`${req.title} · ${req.ref}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          {!consentOk && (
            <Button
              variant="secondary"
              onClick={() => {
                if (done(attempt(() => s.requestConsent(cand.id)), "Consent request sent to the candidate")) onClose();
              }}
            >
              Request consent
            </Button>
          )}
          <Button
            icon={<Send className="h-4 w-4" />}
            onClick={() => {
              if (done(attempt(() => s.submitToClient(app.id, summary)), "Profile sent to the hiring manager")) onClose();
            }}
          >
            Submit to client
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-xl bg-paper p-3">
          <CandidateName c={cand} sub={cand.headline} />
          <ScoreChip score={m.score} allMust={m.allMustMet} />
        </div>
        {!consentOk && (
          <Callout tone="amber" icon={<ShieldX className="h-4 w-4" />} title="No consent to represent">
            {cand.firstName} hasn't agreed to be put forward to clients. Submitting will be blocked and logged — request consent first.
          </Callout>
        )}
        <Field label="Summary for the hiring manager" hint="Shared with the client alongside the profile. Keep it factual.">
          {(id) => <Textarea id={id} rows={6} value={summary} onChange={(e) => setSummary(e.target.value)} />}
        </Field>
        <p className="text-[0.75rem] text-ink-3">The client sees only candidates submitted to them — never the wider pipeline, fees or internal notes.</p>
      </div>
    </Modal>
  );
}

const REJECT_REASONS: RejectReason[] = ["Missing must-have criteria", "Salary expectations outside budget", "Location or work-mode mismatch", "Unsuccessful at interview", "Role filled", "Candidate withdrew", "Not reachable"];

export function RejectModal({ app, onClose }: { app: Application; onClose: () => void }) {
  const s = useStore();
  const cand = s.candidates.find((c) => c.id === app.candidateId)!;
  const [reason, setReason] = useState<RejectReason>("Missing must-have criteria");
  const [note, setNote] = useState("");
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Close ${cand.firstName} ${cand.lastName}'s application`}
      description="A reason is required. It's used in reporting and, where relevant, to tell the candidate."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              if (done(attempt(() => s.rejectApplication(app.id, reason, note)), reason === "Candidate withdrew" ? "Marked as withdrawn" : "Application closed")) onClose();
            }}
          >
            Confirm
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Reason">
          {(id) => (
            <Select id={id} value={reason} onChange={(e) => setReason(e.target.value as RejectReason)}>
              {REJECT_REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Note (optional)">{(id) => <Textarea id={id} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        {["Submitted", "Interview", "Offer"].includes(app.stage) && reason !== "Candidate withdrew" && <p className="text-[0.75rem] text-ink-3">The candidate will receive a courteous update email.</p>}
      </div>
    </Modal>
  );
}

export function OfferModal({ app, onClose }: { app: Application; onClose: () => void }) {
  const s = useStore();
  const cand = s.candidates.find((c) => c.id === app.candidateId)!;
  const req = s.requisitions.find((r) => r.id === app.requisitionId)!;
  const [base, setBase] = useState(String(Math.min(Math.max(cand.salaryExpectation, req.salaryMin), req.salaryMax)));
  const [bonus, setBonus] = useState("10");
  const [start, setStart] = useState(isoDate(addDays(new Date(), Math.max(2, cand.noticeWeeks) * 7 + 3)));
  const [notes, setNotes] = useState("");
  const over = offerNeedsApproval({ baseSalary: Number(base) || 0 }, req);
  const fee = Math.round(((Number(base) || 0) * req.feePct) / 100);
  const me = useMe();
  return (
    <Modal
      open
      onClose={onClose}
      title={`Offer for ${cand.firstName} ${cand.lastName}`}
      description={`${req.title} · band ${money(req.salaryMin, "GBP")}–${money(req.salaryMax, "GBP")}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            icon={<FileCheck2 className="h-4 w-4" />}
            onClick={() => {
              if (done(attempt(() => s.createOffer(app.id, { baseSalary: Number(base), bonusPct: Number(bonus) || 0, startDate: start, notes })), "Draft offer created")) onClose();
            }}
          >
            Create draft offer
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Base salary (£)">{(id) => <Input id={id} inputMode="numeric" value={base} onChange={(e) => setBase(e.target.value.replace(/[^\d]/g, ""))} />}</Field>
        <Field label="Bonus (%)">{(id) => <Input id={id} inputMode="numeric" value={bonus} onChange={(e) => setBonus(e.target.value.replace(/[^\d]/g, ""))} />}</Field>
        <Field label="Start date">{(id) => <Input id={id} type="date" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
      </div>
      <Field label="Notes">{(id) => <Textarea id={id} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Benefits, conditions, anything agreed verbally" />}</Field>
      <div className="mt-3 space-y-2">
        {over && (
          <Callout tone="amber" icon={<AlertTriangle className="h-4 w-4" />} title="Above the salary band">
            {money(Number(base), "GBP")} is above the {money(req.salaryMax, "GBP")} maximum. You can save the draft, but a recruitment director must approve it before it's extended.
          </Callout>
        )}
        {can(me, "fees.view") && (
          <p className="text-[0.78rem] text-ink-3">
            Placement fee at {req.feePct}%: <b className="text-ink tabular">{money(fee, "GBP")}</b> · candidate expects {money(cand.salaryExpectation, "GBP")}
          </p>
        )}
      </div>
    </Modal>
  );
}

/* ───────── Interviews ───────── */

const RECS: Recommendation[] = ["Strong yes", "Yes", "No", "Strong no"];
const RATING = ["", "Below bar", "Mixed", "Meets bar", "Exceptional"];

export function FeedbackModal({ interview, onClose }: { interview: Interview; onClose: () => void }) {
  const s = useStore();
  const cand = s.candidates.find((c) => c.id === interview.candidateId)!;
  const comps = s.settings.competencies;
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [rec, setRec] = useState<Recommendation | null>(null);
  const [strengths, setStrengths] = useState("");
  const [concerns, setConcerns] = useState("");
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Feedback — ${cand.firstName} ${cand.lastName}`}
      description={`${interview.round} · ${s.requisitions.find((r) => r.id === interview.requisitionId)?.title}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!rec}
            onClick={() => {
              if (done(attempt(() => s.submitFeedback(interview.id, { ratings, recommendation: rec!, strengths, concerns })), "Feedback submitted — the recruiter has been notified")) onClose();
            }}
          >
            Submit feedback
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2.5">
          {comps.map((c) => (
            <div key={c} className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm font-semibold text-ink">{c}</p>
              <div className="flex gap-1" role="radiogroup" aria-label={c}>
                {[1, 2, 3, 4].map((n) => (
                  <button key={n} role="radio" aria-checked={ratings[c] === n} onClick={() => setRatings({ ...ratings, [c]: n })} className={cx("rounded-lg border px-2.5 py-1.5 text-[0.72rem] font-semibold transition", ratings[c] === n ? "border-brand bg-brand text-white" : "border-line bg-white text-ink-2 hover:border-brand/40")}>
                    {RATING[n]}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div>
          <p className="mb-1.5 text-sm font-semibold text-ink">Recommendation</p>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {RECS.map((r) => (
              <button key={r} onClick={() => setRec(r)} className={cx("rounded-lg border px-3 py-2 text-sm font-semibold transition", rec === r ? (r.includes("yes") || r === "Yes" ? "border-lime bg-lime-soft text-lime" : "border-rose bg-rose-soft text-rose") : "border-line bg-white text-ink-2 hover:border-ink-3/30")}>
                {r}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Strengths">{(id) => <Textarea id={id} rows={3} value={strengths} onChange={(e) => setStrengths(e.target.value)} placeholder="Evidence you saw in the interview" />}</Field>
          <Field label="Concerns">{(id) => <Textarea id={id} rows={3} value={concerns} onChange={(e) => setConcerns(e.target.value)} placeholder="Anything to probe further" />}</Field>
        </div>
        <p className="text-[0.75rem] text-ink-3">Assess job-related competencies only. Comments about age, family, background or “fit” with a particular group aren't appropriate and may be reviewed.</p>
      </div>
    </Modal>
  );
}

/** Interview Coordinator: proposes free slots and drafts the invitation; the recruiter approves before anything is sent. */
export function ScheduleModal({ app, onClose }: { app: Application; onClose: () => void }) {
  const s = useStore();
  const cand = s.candidates.find((c) => c.id === app.candidateId)!;
  const req = s.requisitions.find((r) => r.id === app.requisitionId)!;
  const team = s.users.filter((u) => (u.role === "interviewer" || u.role === "client") && u.clientId === req.clientId);
  const prior = s.interviews.filter((iv) => iv.applicationId === app.id && iv.status !== "Cancelled").length;
  const [round, setRound] = useState(prior ? `Round ${prior + 1}` : "First interview");
  const [format, setFormat] = useState<Interview["format"]>("Video");
  const [duration, setDuration] = useState(60);
  const [ids, setIds] = useState<string[]>(team.filter((u) => u.role === "interviewer").slice(0, 1).map((u) => u.id));
  const created = s.interviews.some((iv) => iv.applicationId === app.id && iv.status === "Proposed" && iv.createdAt > new Date(Date.now() - 10 * 60000).toISOString());
  const key = `${round}|${format}|${duration}|${ids.join(",")}`;
  return (
    <Modal open onClose={onClose} size="xl" title={`Schedule ${cand.firstName} ${cand.lastName}`} description={`${req.title} · ${s.clients.find((c) => c.id === req.clientId)?.name}`}>
      <div className="grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="space-y-3">
          <Field label="Round">{(id) => <Input id={id} value={round} onChange={(e) => setRound(e.target.value)} />}</Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Format">
              {(id) => (
                <Select id={id} value={format} onChange={(e) => setFormat(e.target.value as Interview["format"])}>
                  <option>Video</option>
                  <option>On-site</option>
                  <option>Phone</option>
                </Select>
              )}
            </Field>
            <Field label="Length">
              {(id) => (
                <Select id={id} value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                  <option value={30}>30 min</option>
                  <option value={45}>45 min</option>
                  <option value={60}>60 min</option>
                  <option value={90}>90 min</option>
                </Select>
              )}
            </Field>
          </div>
          <div>
            <p className="mb-1.5 text-[0.8rem] font-semibold text-ink">Interviewers</p>
            <div className="space-y-1">
              {team.map((u) => (
                <label key={u.id} className={cx("flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[0.8rem]", ids.includes(u.id) ? "border-brand/40 bg-brand-tint" : "border-line-2")}>
                  <input type="checkbox" checked={ids.includes(u.id)} onChange={() => setIds(ids.includes(u.id) ? ids.filter((x) => x !== u.id) : [...ids, u.id])} className="accent-[var(--color-brand)]" />
                  <Avatar name={u.name} hue={u.hue} size={22} />
                  <span className="min-w-0 flex-1 truncate">
                    <b className="font-semibold text-ink">{u.name}</b> <span className="text-ink-3">· {u.title}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
          {created && (
            <Callout tone="mint" icon={<CalendarPlus className="h-4 w-4" />} title="Invitation sent">
              The candidate can pick a slot in their portal, or you can confirm one on the Interviews page.
            </Callout>
          )}
        </div>
        <div className="min-h-[24rem]">
          {ids.length === 0 ? (
            <div className="grid h-full place-items-center rounded-xl border border-dashed border-line p-6 text-center text-sm text-ink-3">Choose at least one interviewer.</div>
          ) : (
            <Assistant
              agent="interview"
              resetKey={key}
              compactIntro
              className="h-[30rem]"
              opts={{ applicationId: app.id, candidateId: cand.id, interview: { applicationId: app.id, round, format, durationMin: duration, interviewerIds: ids }, subject: `${cand.firstName} ${cand.lastName} — ${req.title}` }}
              starters={[`Find three ${duration}-minute slots this week and draft the invitation`, "Propose times early next week, mornings preferred"]}
            />
          )}
        </div>
      </div>
    </Modal>
  );
}

export function AiHint({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-[0.75rem] text-ink-3">
      <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" />
      <span>{children}</span>
    </p>
  );
}

export function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className="rounded-lg p-1.5 text-ink-3 hover:bg-paper-2" aria-label="Close">
      <X className="h-4 w-4" />
    </button>
  );
}
