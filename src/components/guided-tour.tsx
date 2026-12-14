"use client";

import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { CheckCircle2, ChevronRight, Circle, Compass, RotateCcw, Sparkles, X } from "lucide-react";
import { useStore } from "@/lib/store";
import { PROTECTED_Q } from "@/lib/ai/shared";
import type { TalentState } from "@/lib/types";
import { Button, cx, Modal, toast } from "./ui";

interface Step {
  title: string;
  who: string;
  detail: string;
  href: (s: TalentState) => string;
  done: (s: TalentState) => boolean;
}
interface Tour {
  key: string;
  title: string;
  blurb: string;
  steps: Step[];
}

const after = (s: TalentState, iso: string | null | undefined) => Boolean(iso && iso > s.seededAt);
const audited = (s: TalentState, action: string, who?: string) => s.audit.some((a) => a.action === action && after(s, a.createdAt) && (!who || s.users.find((u) => u.id === a.actorId)?.name === who));
const primary = (s: TalentState) => s.requisitions.find((r) => r.scenario === "primary");
const primaryApps = (s: TalentState) => s.applications.filter((a) => a.requisitionId === primary(s)?.id);
const primarySubs = (s: TalentState) => s.submissions.filter((x) => x.requisitionId === primary(s)?.id);
const scenarioReq = (s: TalentState, key: string) => s.requisitions.find((r) => r.scenario === key);
const jordan = (s: TalentState) => s.candidates.find((c) => c.firstName === "Jordan" && c.lastName === "Ellis");
const jobHref = (s: TalentState, tab = "pipeline") => (primary(s) ? `/console/jobs/${primary(s)!.id}?tab=${tab}` : "/console/jobs");

export const TOURS: Tour[] = [
  {
    key: "primary",
    title: "Brief to client report",
    blurb: "A hiring manager's new role goes from brief to shortlist, interview, feedback, offer and the weekly client update.",
    steps: [
      { title: "Raise a job order with the Role Brief Assistant", who: "Rachel Kim", detail: "Jobs → New job order. Use “Fill example brief”, structure it, and note the discriminatory phrase the assistant removes.", href: () => "/console/jobs/new", done: (s) => Boolean(primary(s)) },
      { title: "Accept the brief and open the job", who: "Sofia Marin", detail: "Review the structured criteria and accept the intake — the job opens on your desk.", href: (s) => jobHref(s, "overview"), done: (s) => primary(s)?.status === "Open" },
      { title: "Import three CVs and correct the extraction", who: "Sofia Marin", detail: "Candidates → Import CV. Load each sample CV, check the low-confidence fields, record consent and add them to the job.", href: () => "/console/candidates/import", done: (s) => primaryApps(s).filter((a) => after(s, a.createdAt)).length >= 3 },
      { title: "Explain the match and adjust weights", who: "Sofia Marin", detail: "On the job's Matches tab, adjust a weight and ask the Candidate Match Explainer about Amara Osei.", href: (s) => jobHref(s, "matches"), done: (s) => s.aiRuns.some((r) => r.agent === "match" && after(s, r.createdAt)) },
      { title: "Shortlist and submit to the client", who: "Sofia Marin", detail: "Move Amara to Screened, then Submitted. Consent is checked before the profile leaves the agency.", href: (s) => jobHref(s), done: (s) => primarySubs(s).length > 0 },
      { title: "Review the profile and request an interview", who: "Rachel Kim", detail: "The hiring manager only sees submitted candidates. Request an interview.", href: (s) => jobHref(s), done: (s) => primarySubs(s).some((x) => x.clientDecision === "Interview requested") },
      { title: "Schedule with the Interview Coordinator", who: "Sofia Marin", detail: "Interviews → Schedule. The coordinator proposes free slots and drafts the invitation for your approval; then confirm a slot.", href: () => "/console/interviews", done: (s) => s.interviews.some((iv) => iv.requisitionId === primary(s)?.id && (iv.status === "Scheduled" || iv.status === "Completed")) },
      { title: "Submit interview feedback", who: "Leo Brandt", detail: "Score each competency and give a recommendation.", href: () => "/console/interviews", done: (s) => s.feedback.some((f) => f.submittedAt && primaryApps(s).some((a) => a.id === f.applicationId)) },
      { title: "Prepare the offer", who: "Sofia Marin", detail: "With a positive recommendation, move the candidate to Offer and draft terms within the band.", href: (s) => jobHref(s), done: (s) => s.offers.some((o) => o.requisitionId === primary(s)?.id) },
      { title: "Send the weekly client report", who: "Sofia Marin", detail: "Client reports → Corvane Systems. Ask the Recruiter Copilot for the weekly update, edit it and approve sending.", href: () => "/console/reports", done: (s) => audited(s, "report.client_sent") },
    ],
  },
  {
    key: "exceptions",
    title: "Exceptions & safeguards",
    blurb: "Consent, duplicates, slow feedback, protected characteristics, over-band offers and permissions.",
    steps: [
      { title: "Try to submit a candidate without consent", who: "Sofia Marin", detail: "On the Platform Engineer job, try to move Jordan Ellis to Submitted. The rule blocks it and logs the attempt.", href: (s) => (scenarioReq(s, "jordan") ? `/console/jobs/${scenarioReq(s, "jordan")!.id}?tab=pipeline` : "/console/jobs"), done: (s) => audited(s, "rule.blocked") },
      { title: "The candidate grants consent in the portal", who: "Jordan Ellis", detail: "Candidate portal → Privacy & consent. Allow representation to clients.", href: () => "/portal?tab=consent", done: (s) => s.consents.some((c) => c.candidateId === jordan(s)?.id && c.purpose === "Representation to clients" && c.status === "Granted" && after(s, c.updatedAt)) },
      { title: "Now submit Jordan", who: "Sofia Marin", detail: "The same move now succeeds.", href: (s) => (scenarioReq(s, "jordan") ? `/console/jobs/${scenarioReq(s, "jordan")!.id}?tab=pipeline` : "/console/jobs"), done: (s) => s.submissions.some((x) => x.candidateId === jordan(s)?.id && after(s, x.createdAt)) },
      { title: "Catch a duplicate CV", who: "Sofia Marin", detail: "Import the sample CV for Marcus Doyle — he's already in the database. Update the existing record instead.", href: () => "/console/candidates/import", done: (s) => audited(s, "candidate.duplicate_detected") || audited(s, "candidate.merge") },
      { title: "Ask a question the explainer must decline", who: "Sofia Marin", detail: "On any Matches tab ask “Is she too old for this team?” — age is never a criterion.", href: (s) => (scenarioReq(s, "feedback") ? `/console/jobs/${scenarioReq(s, "feedback")!.id}?tab=matches` : "/console/jobs"), done: (s) => s.aiRuns.some((r) => r.agent === "match" && after(s, r.createdAt) && PROTECTED_Q.test(r.prompt)) },
      { title: "Approve a Pipeline Analyst action", who: "Marcus Hale", detail: "On the command board, ask what's slowing hiring this week and approve a feedback chase.", href: () => "/console", done: (s) => audited(s, "ai.action_applied") },
      { title: "Approve an over-band offer", who: "Marcus Hale", detail: "Offers → Ravi Menon's offer is £4,000 above the band. Only a director can approve the exception.", href: () => "/console/offers", done: (s) => audited(s, "offer.exception_approved") },
      { title: "See a permission boundary", who: "Leo Brandt", detail: "Interviewers can't see client commercials. Open Clients — access is denied and logged.", href: () => "/console/clients", done: (s) => audited(s, "access.denied", "Leo Brandt") },
    ],
  },
  {
    key: "report",
    title: "Director's weekly review",
    blurb: "Agency KPIs, exports, AI oversight and the audit trail for leadership.",
    steps: [
      { title: "Review the command board", who: "Marcus Hale", detail: "Open roles, pipeline health, recruiter workload and revenue at a glance.", href: () => "/console", done: (s) => audited(s, "dashboard.view") },
      { title: "Open analytics and export the KPIs", who: "Marcus Hale", detail: "Requisition-to-shortlist time, CV correction rate, shortlist-to-interview conversion, time to fill, response time and workload balance — export to CSV.", href: () => "/console/analytics", done: (s) => audited(s, "report.export") },
      { title: "Inspect AI governance", who: "Marcus Hale", detail: "Every agent's contract, each run's trace, cost and guard results, and acceptance rates.", href: () => "/console/ai", done: (s) => audited(s, "ai.activity_view") },
      { title: "Check the audit trail", who: "Marcus Hale", detail: "Every change and every blocked attempt, filterable and exportable.", href: () => "/console/audit", done: (s) => audited(s, "audit.view") },
    ],
  },
];

export function GuidedTour() {
  const open = useStore((s) => s.tourOpen);
  const setOpen = useStore((s) => s.setTour);
  const state = useStore();
  const router = useRouter();
  const path = usePathname();
  const raised = path.startsWith("/portal");
  const [active, setActive] = useState("primary");
  const [confirmReset, setConfirmReset] = useState(false);
  const tour = TOURS.find((x) => x.key === active)!;
  const progress = useMemo(() => TOURS.map((t) => t.steps.filter((st) => st.done(state)).length), [state]);
  const nextIndex = tour.steps.findIndex((st) => !st.done(state));

  const go = (step: Step) => {
    const u = state.users.find((x) => x.name === step.who);
    if (u && u.id !== state.userId) state.signIn(u.id);
    router.push(step.href(useStore.getState()));
    setOpen(false);
    toast.info(`Signed in as ${step.who}`);
  };

  return (
    <>
      <button
        onClick={() => setOpen(!open)}
        className={cx("fixed right-4 z-[65] inline-flex items-center gap-2 rounded-full bg-nav px-4 py-2.5 text-sm font-semibold text-white shadow-pop ring-1 ring-white/10 transition hover:-translate-y-0.5 print:hidden", raised ? "bottom-24 sm:bottom-4" : "bottom-4")}
        aria-expanded={open}
      >
        <Compass className="h-4 w-4 text-accent" />
        Guided tour
        <span className="rounded-full bg-white/15 px-1.5 text-[0.7rem] tabular">
          {progress[0]}/{TOURS[0].steps.length}
        </span>
      </button>

      {open && (
        <div className="fixed inset-0 z-[75]" role="dialog" aria-modal="true" aria-label="Guided tour">
          <div className="animate-fade absolute inset-0 bg-ink/25" onClick={() => setOpen(false)} />
          <aside className="animate-slide-in absolute inset-y-0 right-0 flex w-full max-w-[26rem] flex-col bg-white shadow-pop">
            <div className="canvas-wash border-b border-line-2 px-5 pt-5 pb-4">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-[0.68rem] font-bold tracking-[0.14em] text-brand uppercase">Guided tour</p>
                  <h2 className="font-display text-[1.35rem] font-extrabold">See TalentPilot in action</h2>
                </div>
                <Button variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Close tour">
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-1.5">
                {TOURS.map((t, i) => (
                  <button key={t.key} onClick={() => setActive(t.key)} className={cx("rounded-lg border px-2.5 py-2 text-left transition", active === t.key ? "border-brand bg-brand-tint" : "border-line bg-white hover:border-ink-3/30")}>
                    <span className="block text-[0.72rem] leading-tight font-bold text-ink">{t.title}</span>
                    <span className="mt-1 block text-[0.68rem] text-ink-3 tabular">
                      {progress[i]}/{t.steps.length} done
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="scroll-thin flex-1 overflow-y-auto px-5 py-4">
              <p className="mb-4 text-sm text-ink-2">{tour.blurb}</p>
              <ol className="space-y-2">
                {tour.steps.map((st, i) => {
                  const done = st.done(state);
                  const isNext = i === nextIndex;
                  return (
                    <li key={st.title} className={cx("rounded-xl border p-3.5 transition", isNext ? "border-brand/40 bg-brand-tint shadow-card" : "border-line-2")}>
                      <div className="flex gap-3">
                        {done ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-lime" /> : <Circle className={cx("mt-0.5 h-5 w-5 shrink-0", isNext ? "text-brand" : "text-line")} />}
                        <div className="min-w-0 flex-1">
                          <p className={cx("text-sm font-semibold", done ? "text-ink-3 line-through decoration-line" : "text-ink")}>
                            <span className="mr-1 text-ink-3 tabular">{i + 1}.</span>
                            {st.title}
                          </p>
                          <p className="mt-0.5 text-[0.78rem] text-ink-3">{st.detail}</p>
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <span className="text-[0.72rem] font-semibold text-ink-2">as {st.who}</span>
                            <Button size="sm" variant={isNext ? "primary" : "secondary"} onClick={() => go(st)}>
                              {done ? "Revisit" : "Go"} <ChevronRight className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
              <div className="mt-5 rounded-xl bg-paper p-4 text-[0.8rem] text-ink-2">
                <p className="flex items-center gap-1.5 font-semibold text-ink">
                  <Sparkles className="h-4 w-4 text-brand" /> Tip
                </p>
                <p className="mt-1">Steps complete automatically from real records. Use the account menu in the top bar to show how each role sees — and is blocked from — different information.</p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-line-2 px-5 py-3">
              <p className="text-[0.75rem] text-ink-3">Start again from this week's data.</p>
              <Button variant="secondary" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => setConfirmReset(true)}>
                Restore data
              </Button>
            </div>
          </aside>
        </div>
      )}

      <Modal
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Restore the starting data?"
        description="Every change made in this browser — jobs, candidates, interviews, offers and AI runs — is replaced with this week's starting data."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmReset(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                state.reset();
                setConfirmReset(false);
                setOpen(false);
                router.push("/");
                toast.success("Workspace restored");
              }}
            >
              Restore
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-2">Each browser has its own isolated workspace, so this never affects anyone else.</p>
      </Modal>
    </>
  );
}
