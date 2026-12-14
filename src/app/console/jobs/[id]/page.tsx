"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState, type DragEvent } from "react";
import { ArrowLeft, CalendarPlus, Check, ChevronDown, CircleCheck, Clock, FileText, MessageSquareText, PauseCircle, PlayCircle, Plus, Save, Star, ThumbsDown, ThumbsUp, UserPlus, XCircle } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { canRepresent, clientVisibleApp, daysOpen, feedbackAverage, matchCandidate, rankCandidates, STAGE_META, STAGE_ORDER } from "@/lib/rules";
import { BOARD_STAGES, type Application, type JobCriterion, type Requisition, type Stage } from "@/lib/types";
import { daysBetween, fmtDate, fmtDateTime, money, relTime } from "@/lib/util";
import { Guard } from "@/components/console-shell";
import { Assistant, AssistantPanel } from "@/components/assistant";
import { CandidateName, ConsentBadge, defaultWeights, EvidenceChip, MatchBreakdownView, ScheduleModal, ScoreChip, SkillPills, StageBadge, useStageMove } from "@/components/recruit";
import { Avatar, Badge, Button, Callout, Card, CardHeader, cx, done, EmptyState, Field, Modal, PageHeader, Select, StatusBadge, Tabs, Textarea, toast } from "@/components/ui";

type Tab = "overview" | "pipeline" | "matches" | "criteria" | "activity";

export default function JobPage() {
  return (
    <Guard perm="jobs.view" what="jobs">
      <Suspense>
        <Job />
      </Suspense>
    </Guard>
  );
}

function Job() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const s = useStore();
  const me = useMe()!;
  const req = s.requisitions.find((r) => r.id === id);
  const isClient = me.role === "client";
  const allowed = req && (!isClient || req.clientId === me.clientId) && me.role !== "interviewer";
  const initial = (params.get("tab") as Tab) || (req?.status === "Intake" ? "overview" : "pipeline");
  const [tab, setTabState] = useState<Tab>(initial);
  const setTab = (t: Tab) => {
    setTabState(t);
    router.replace(`/console/jobs/${id}?tab=${t}`, { scroll: false });
  };

  if (!req || !allowed)
    return (
      <Card>
        <EmptyState icon={<FileText className="h-5 w-5" />} title="Job not found" body="It may have been closed, or it isn't shared with your account." action={<Link href="/console/jobs"><Button variant="secondary">Back to jobs</Button></Link>} />
      </Card>
    );

  const client = s.clients.find((c) => c.id === req.clientId)!;
  const apps = s.applications.filter((a) => a.requisitionId === req.id && (!isClient || clientVisibleApp(s, a)));
  const tabs: { value: Tab; label: string; count?: number }[] = [
    { value: "overview", label: "Overview" },
    { value: "pipeline", label: "Pipeline", count: apps.filter((a) => a.stage !== "Rejected" && a.stage !== "Withdrawn").length },
    ...(can(me, "candidates.view") ? [{ value: "matches" as Tab, label: "Matches" }] : []),
    ...(can(me, "jobs.manage") ? [{ value: "criteria" as Tab, label: "Criteria", count: req.criteria.length }] : []),
    { value: "activity", label: "Activity" },
  ];
  const current = tabs.some((t) => t.value === tab) ? tab : "overview";

  return (
    <div>
      <Link href="/console/jobs" className="mb-3 inline-flex items-center gap-1 text-[0.8rem] font-semibold text-ink-3 hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> Jobs
      </Link>
      <PageHeader
        eyebrow={`${client.name} · ${req.ref}`}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {req.title} <StatusBadge status={req.status} />
          </span>
        }
        description={`${req.location} · ${req.workMode} · ${req.employment} · ${money(req.salaryMin, "GBP")}–${money(req.salaryMax, "GBP")}${req.openedAt ? ` · open ${daysOpen(req)} days` : ""}`}
        actions={<JobActions req={req} />}
      />
      <Tabs className="mb-5 w-fit" value={current} onChange={setTab} items={tabs} />
      {current === "overview" && <Overview req={req} onTab={setTab} />}
      {current === "pipeline" && <Pipeline req={req} />}
      {current === "matches" && <Matches req={req} />}
      {current === "criteria" && <Criteria req={req} />}
      {current === "activity" && <ActivityTab req={req} />}
    </div>
  );
}

function JobActions({ req }: { req: Requisition }) {
  const s = useStore();
  const me = useMe()!;
  const [dialog, setDialog] = useState<"On hold" | "Closed" | null>(null);
  const [note, setNote] = useState("");
  if (!can(me, "jobs.manage")) return null;
  return (
    <>
      {req.status === "Open" && (
        <>
          <Button variant="secondary" size="sm" icon={<PauseCircle className="h-4 w-4" />} onClick={() => setDialog("On hold")}>
            Put on hold
          </Button>
          <Button variant="ghost" size="sm" icon={<XCircle className="h-4 w-4" />} onClick={() => setDialog("Closed")}>
            Close
          </Button>
        </>
      )}
      {req.status === "On hold" && (
        <Button variant="secondary" size="sm" icon={<PlayCircle className="h-4 w-4" />} onClick={() => done(attempt(() => s.setRequisitionStatus(req.id, "Open", "")), "Job reopened")}>
          Reopen
        </Button>
      )}
      <Modal
        open={dialog !== null}
        onClose={() => setDialog(null)}
        size="sm"
        title={dialog === "Closed" ? "Close this job?" : "Put this job on hold?"}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button
              variant={dialog === "Closed" ? "danger" : "primary"}
              onClick={() => {
                if (done(attempt(() => s.setRequisitionStatus(req.id, dialog!, note)), dialog === "Closed" ? "Job closed" : "Job on hold")) {
                  setDialog(null);
                  setNote("");
                }
              }}
            >
              Confirm
            </Button>
          </>
        }
      >
        <Field label="Reason" hint="Shared with the account owner and kept on the job's history.">
          {(id) => <Textarea id={id} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </Modal>
    </>
  );
}

/* ───────── Overview ───────── */

function Overview({ req, onTab }: { req: Requisition; onTab: (t: Tab) => void }) {
  const s = useStore();
  const me = useMe()!;
  const client = s.clients.find((c) => c.id === req.clientId)!;
  const recruiters = s.users.filter((u) => u.role === "recruiter");
  const [owner, setOwner] = useState(req.recruiterId ?? recruiters[0].id);
  const hm = s.contacts.find((c) => c.id === req.hiringManagerId);
  const recruiter = s.users.find((u) => u.id === req.recruiterId);
  const placements = s.placements.filter((p) => p.requisitionId === req.id);
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="space-y-6">
        {req.status === "Intake" && can(me, "jobs.approve") && (
          <Card className="border-brand/30 bg-brand-tint/60">
            <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <p className="text-[0.7rem] font-bold tracking-[0.12em] text-brand uppercase">New job order</p>
                <p className="mt-1 font-semibold text-ink">
                  {hm?.name ?? "The client"} sent this brief {relTime(req.createdAt)}. Review the criteria, then accept it to open the search.
                </p>
                <p className="mt-1 text-[0.8rem] text-ink-2">
                  Terms on file: {client.feePct}% fee · {client.guaranteeDays}-day guarantee · {client.paymentTermsDays}-day payment terms.
                </p>
              </div>
              <div className="flex items-end gap-2">
                <Field label="Lead recruiter">
                  {(id) => (
                    <Select id={id} value={owner} onChange={(e) => setOwner(e.target.value)}>
                      {recruiters.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Button
                  icon={<CircleCheck className="h-4 w-4" />}
                  onClick={() => {
                    if (done(attempt(() => s.acceptRequisition(req.id, owner)), "Job accepted and opened")) onTab("criteria");
                  }}
                >
                  Accept & open
                </Button>
              </div>
            </div>
          </Card>
        )}
        {req.status === "Intake" && me.role === "client" && (
          <Callout tone="brand" icon={<Clock className="h-4 w-4" />} title="With the agency">
            {s.users.find((u) => u.id === client.ownerId)?.name} is reviewing your brief and will confirm the search shortly.
          </Callout>
        )}
        <Card>
          <CardHeader title="The brief" subtitle={req.approvals[0]?.note || undefined} />
          <p className="px-5 pb-5 text-sm leading-relaxed whitespace-pre-line text-ink-2">{req.brief || "No brief text recorded."}</p>
        </Card>
        <Card>
          <CardHeader title="What we're matching on" action={can(me, "jobs.manage") ? <Button size="sm" variant="ghost" onClick={() => onTab("criteria")}>Edit</Button> : undefined} />
          <div className="flex flex-wrap gap-1.5 px-5 pb-5">
            {req.criteria.map((c) => (
              <span key={c.id} className={cx("inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[0.75rem] font-semibold ring-1", c.must ? "bg-nav text-white ring-nav" : "bg-white text-ink-2 ring-line")}>
                {c.label}
                <span className={cx("text-[0.65rem]", c.must ? "text-accent" : "text-ink-3")}>×{c.weight}</span>
              </span>
            ))}
          </div>
        </Card>
      </div>
      <div className="space-y-6">
        <Card>
          <CardHeader title="Details" />
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-5 pb-5 text-sm">
            <Detail label="Client" value={client.name} />
            <Detail label="Hiring manager" value={hm?.name ?? "—"} />
            <Detail label="Lead recruiter" value={recruiter ? <span className="inline-flex items-center gap-1.5"><Avatar name={recruiter.name} hue={recruiter.hue} size={20} />{recruiter.name}</span> : "Unassigned"} />
            <Detail label="Team" value={req.department || "—"} />
            <Detail label="Openings" value={req.openings} />
            <Detail label="Priority" value={req.priority} />
            <Detail label="Opened" value={fmtDate(req.openedAt)} />
            <Detail label="Target fill" value={fmtDate(req.targetFillDate)} />
            {can(me, "fees.view") && <Detail label="Fee" value={`${req.feePct}% · est. ${money(Math.round((((req.salaryMin + req.salaryMax) / 2) * req.feePct) / 100), "GBP")}`} />}
            {placements.length > 0 && <Detail label="Placed" value={placements.map((p) => s.candidates.find((c) => c.id === p.candidateId)?.firstName).join(", ")} />}
          </dl>
        </Card>
        <Card>
          <CardHeader title="History" />
          <ol className="space-y-3 px-5 pb-5">
            {[...req.approvals].reverse().map((a, i) => (
              <li key={i} className="flex gap-3 text-sm">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand" />
                <div>
                  <p className="font-semibold text-ink">
                    {a.action} <span className="font-normal text-ink-3">· {s.users.find((u) => u.id === a.by)?.name ?? "System"}</span>
                  </p>
                  {a.note && <p className="text-[0.8rem] text-ink-2">{a.note}</p>}
                  <p className="text-[0.72rem] text-ink-3">{fmtDateTime(a.at)}</p>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[0.72rem] font-semibold text-ink-3">{label}</dt>
      <dd className="mt-0.5 font-medium text-ink">{value}</dd>
    </div>
  );
}

/* ───────── Pipeline (kanban) ───────── */

function Pipeline({ req }: { req: Requisition }) {
  const s = useStore();
  const me = useMe()!;
  const isClient = me.role === "client";
  const { tryMove, modals, open } = useStageMove();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  const [schedule, setSchedule] = useState<Application | null>(null);
  const [review, setReview] = useState<{ app: Application; decision: "Interview requested" | "Declined" } | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const apps = s.applications.filter((a) => a.requisitionId === req.id && (!isClient || clientVisibleApp(s, a)));
  const columns: Stage[] = isClient ? ["Submitted", "Interview", "Offer", "Placed"] : BOARD_STAGES;
  const closed = apps.filter((a) => a.stage === "Rejected" || a.stage === "Withdrawn");
  const canDrag = can(me, "pipeline.advance");

  const onDrop = (e: DragEvent, st: Stage) => {
    e.preventDefault();
    setOver(null);
    const a = apps.find((x) => x.id === drag);
    setDrag(null);
    if (a && a.stage !== st) tryMove(a, st);
  };

  return (
    <div>
      {req.status !== "Open" && !isClient && (
        <Callout className="mb-4" tone="amber" icon={<PauseCircle className="h-4 w-4" />} title={`This job is ${req.status.toLowerCase()}`}>
          Candidates can only progress on open jobs.
        </Callout>
      )}
      {isClient && apps.length === 0 && (
        <Card className="mb-4">
          <EmptyState icon={<UserPlus className="h-5 w-5" />} title="No candidates submitted yet" body="You'll see each candidate here as soon as your recruiter submits their profile — with a summary and the evidence behind the match." />
        </Card>
      )}
      <div className="scroll-thin -mx-4 overflow-x-auto px-4 pb-3 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(14rem, 1fr))` }}>
          {columns.map((st) => {
            const list = apps.filter((a) => a.stage === st).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
            return (
              <section
                key={st}
                onDragOver={(e) => {
                  if (!canDrag) return;
                  e.preventDefault();
                  setOver(st);
                }}
                onDragLeave={() => setOver((o) => (o === st ? null : o))}
                onDrop={(e) => onDrop(e, st)}
                className={cx("flex min-h-[22rem] flex-col rounded-2xl bg-paper-2/70 p-2 transition", over === st && "drop-target")}
                aria-label={st}
              >
                <header className="flex items-center justify-between px-2 pt-1 pb-2">
                  <span className="flex items-center gap-2 text-[0.78rem] font-bold text-ink">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: STAGE_META[st].color }} />
                    {st}
                  </span>
                  <span className="rounded-full bg-white px-2 text-[0.7rem] font-bold text-ink-2 tabular shadow-card">{list.length}</span>
                </header>
                <div className="flex flex-1 flex-col gap-2">
                  {list.map((a) => (
                    <PipelineCard
                      key={a.id}
                      app={a}
                      req={req}
                      draggable={canDrag && st !== "Placed"}
                      onDragStart={() => setDrag(a.id)}
                      onMove={(to) => tryMove(a, to)}
                      onReject={() => open("reject", a)}
                      onSchedule={() => setSchedule(a)}
                      onReview={(decision) => setReview({ app: a, decision })}
                    />
                  ))}
                  {list.length === 0 && <p className="px-2 py-6 text-center text-[0.75rem] text-ink-3">{canDrag ? "Drop a candidate here" : "—"}</p>}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      {closed.length > 0 && !isClient && (
        <div className="mt-4">
          <button onClick={() => setShowClosed(!showClosed)} className="inline-flex items-center gap-1 text-[0.8rem] font-semibold text-ink-3 hover:text-ink">
            <ChevronDown className={cx("h-4 w-4 transition", showClosed && "rotate-180")} /> {closed.length} closed application{closed.length === 1 ? "" : "s"}
          </button>
          {showClosed && (
            <Card className="mt-2">
              <ul className="divide-y divide-line-2">
                {closed.map((a) => {
                  const c = s.candidates.find((x) => x.id === a.candidateId)!;
                  return (
                    <li key={a.id} className="flex items-center gap-3 px-4 py-2.5">
                      <CandidateName c={c} sub={c.headline} size={28} />
                      <span className="ml-auto text-[0.75rem] text-ink-3">{a.rejectReason}</span>
                      <StageBadge stage={a.stage} />
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>
      )}
      {modals}
      {schedule && <ScheduleModal app={schedule} onClose={() => setSchedule(null)} />}
      {review && <ReviewModal app={review.app} decision={review.decision} onClose={() => setReview(null)} />}
    </div>
  );
}

function PipelineCard({ app, req, draggable, onDragStart, onMove, onReject, onSchedule, onReview }: { app: Application; req: Requisition; draggable: boolean; onDragStart: () => void; onMove: (to: Stage) => void; onReject: () => void; onSchedule: () => void; onReview: (d: "Interview requested" | "Declined") => void }) {
  const s = useStore();
  const me = useMe()!;
  const isClient = me.role === "client";
  const c = s.candidates.find((x) => x.id === app.candidateId)!;
  const m = useMemo(() => matchCandidate(c, req), [c, req]);
  const sub = s.submissions.find((x) => x.applicationId === app.id);
  const ivs = s.interviews.filter((iv) => iv.applicationId === app.id && iv.status !== "Cancelled");
  const live = ivs.find((iv) => iv.status === "Scheduled" || iv.status === "Proposed" || iv.status === "Awaiting availability");
  const fb = s.feedback.filter((f) => f.applicationId === app.id);
  const fbDone = fb.filter((f) => f.submittedAt);
  const offer = s.offers.find((o) => o.applicationId === app.id && o.status !== "Withdrawn");
  const days = daysBetween(app.stageSince, new Date());
  const next = STAGE_ORDER[STAGE_ORDER.indexOf(app.stage) + 1] as Stage | undefined;
  const [menu, setMenu] = useState(false);
  const canAct = can(me, "pipeline.advance") && req.status === "Open";

  return (
    <article draggable={draggable} onDragStart={onDragStart} className={cx("group rounded-xl border border-line bg-white p-3 shadow-card transition hover:border-brand/30 hover:shadow-lift", draggable && "cursor-grab active:cursor-grabbing")}>
      <div className="flex items-start justify-between gap-2">
        <Link href={isClient ? "#" : `/console/candidates?c=${c.id}`} onClick={(e) => isClient && e.preventDefault()} className="min-w-0">
          <CandidateName c={c} sub={c.headline} size={30} />
        </Link>
        <ScoreChip score={m.score} size="sm" allMust={m.allMustMet} />
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {m.results
          .filter((r) => r.criterion.must)
          .slice(0, 4)
          .map((r) => (
            <EvidenceChip key={r.criterion.id} r={r} />
          ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[0.7rem] text-ink-3">
        <span className={cx("inline-flex items-center gap-1", days > s.settings.stalledDays && app.stage !== "Placed" && "font-semibold text-amber")}>
          <Clock className="h-3 w-3" /> {days}d in stage
        </span>
        {app.shortlisted && !isClient && (
          <span className="inline-flex items-center gap-0.5 text-amber">
            <Star className="h-3 w-3 fill-current" /> shortlist
          </span>
        )}
        {app.stage === "Screened" && !canRepresent(s.consents, c.id) && <ConsentBadge candidateId={c.id} />}
        {sub && app.stage === "Submitted" && <Badge tone={sub.clientDecision === "Pending" ? "violet" : "neutral"}>{sub.clientDecision === "Pending" ? `With client ${relTime(sub.submittedAt).replace(" ago", "")}` : sub.clientDecision}</Badge>}
        {live && <Badge tone={live.status === "Scheduled" ? "lime" : "amber"}>{live.status === "Scheduled" ? `Interview ${fmtDate(live.start, { day: "numeric", month: "short" })}` : live.status}</Badge>}
        {fb.length > 0 && app.stage === "Interview" && (
          <Badge tone={fbDone.length === fb.length ? "lime" : "slate"}>
            Feedback {fbDone.length}/{fb.length}
            {fbDone.length ? ` · ${fbDone.map((f) => f.recommendation).join(", ")}` : ""}
          </Badge>
        )}
        {offer && <Badge tone={offer.status === "Accepted" ? "lime" : "amber"}>Offer {offer.status.toLowerCase()}</Badge>}
      </div>

      {isClient && app.stage === "Submitted" && sub?.clientDecision === "Pending" && (
        <div className="mt-3 border-t border-line-2 pt-2.5">
          <p className="line-clamp-4 text-[0.75rem] text-ink-2">{sub.summary}</p>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <Button size="sm" icon={<ThumbsUp className="h-3.5 w-3.5" />} onClick={() => onReview("Interview requested")}>
              Interview
            </Button>
            <Button size="sm" variant="secondary" icon={<ThumbsDown className="h-3.5 w-3.5" />} onClick={() => onReview("Declined")}>
              Decline
            </Button>
          </div>
        </div>
      )}
      {isClient && app.stage === "Interview" && fbDone.length > 0 && (
        <p className="mt-2 text-[0.72rem] text-ink-3">Average score {(fbDone.map((f) => feedbackAverage(f) ?? 0).reduce((x, y) => x + y, 0) / fbDone.length).toFixed(1)} / 4</p>
      )}

      {canAct && !["Placed", "Rejected", "Withdrawn"].includes(app.stage) && (
        <div className="mt-2.5 flex items-center gap-1.5 border-t border-line-2 pt-2.5">
          {app.stage === "Interview" && !live && (
            <Button size="sm" variant="secondary" className="flex-1" icon={<CalendarPlus className="h-3.5 w-3.5" />} onClick={onSchedule}>
              Schedule
            </Button>
          )}
          {next && !(app.stage === "Interview" && !fbDone.length) && app.stage !== "Submitted" && app.stage !== "Offer" && (
            <Button size="sm" className="flex-1" onClick={() => onMove(next)}>
              {next === "Submitted" ? "Submit to client" : next === "Offer" ? "Create offer" : `Move to ${next}`}
            </Button>
          )}
          {app.stage === "Offer" && offer && offer.status !== "Accepted" && (
            <Link href="/console/offers" className="flex-1">
              <Button size="sm" variant="secondary" className="w-full">
                Manage offer
              </Button>
            </Link>
          )}
          <div className="relative">
            <Button size="sm" variant="ghost" onClick={() => setMenu(!menu)} aria-label="More actions">
              <ChevronDown className="h-4 w-4" />
            </Button>
            {menu && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
                <div className="animate-rise absolute right-0 bottom-9 z-40 w-48 rounded-xl border border-line bg-white p-1 shadow-pop">
                  {(
                    <MenuItem
                      onClick={() => {
                        setMenu(false);
                        done(attempt(() => s.toggleShortlist(app.id)));
                      }}
                    >
                      {app.shortlisted ? "Remove from shortlist" : "Add to shortlist"}
                    </MenuItem>
                  )}
                  {STAGE_ORDER.filter((x) => x !== app.stage && x !== next).map((x) => (
                    <MenuItem
                      key={x}
                      onClick={() => {
                        setMenu(false);
                        onMove(x);
                      }}
                    >
                      Move to {x}
                    </MenuItem>
                  ))}
                  <MenuItem
                    danger
                    onClick={() => {
                      setMenu(false);
                      onReject();
                    }}
                  >
                    Reject or withdraw…
                  </MenuItem>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

function MenuItem({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className={cx("block w-full rounded-lg px-2.5 py-1.5 text-left text-[0.78rem] font-semibold hover:bg-paper", danger ? "text-rose" : "text-ink-2")}>
      {children}
    </button>
  );
}

function ReviewModal({ app, decision, onClose }: { app: Application; decision: "Interview requested" | "Declined"; onClose: () => void }) {
  const s = useStore();
  const c = s.candidates.find((x) => x.id === app.candidateId)!;
  const sub = s.submissions.find((x) => x.applicationId === app.id)!;
  const [note, setNote] = useState(decision === "Interview requested" ? "Strong profile — happy to meet." : "");
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={decision === "Interview requested" ? `Interview ${c.firstName} ${c.lastName}?` : `Decline ${c.firstName} ${c.lastName}?`}
      description={decision === "Interview requested" ? "Your recruiter will coordinate times with the candidate and your interviewers." : "A short reason helps your recruiter refine the search."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={decision === "Declined" ? "danger" : "primary"}
            onClick={() => {
              if (done(attempt(() => s.reviewSubmission(sub.id, decision, note)), decision === "Interview requested" ? "Interview requested — your recruiter has been notified" : "Candidate declined")) onClose();
            }}
          >
            {decision === "Interview requested" ? "Request interview" : "Decline"}
          </Button>
        </>
      }
    >
      <Field label={decision === "Declined" ? "Reason" : "Note to recruiter (optional)"}>{(id) => <Textarea id={id} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
    </Modal>
  );
}

/* ───────── Matches ───────── */

function Matches({ req }: { req: Requisition }) {
  const s = useStore();
  const me = useMe()!;
  const [weights, setWeights] = useState<Record<string, number>>(() => defaultWeights(req.criteria));
  const ranked = useMemo(() => rankCandidates(s.candidates.filter((c) => !c.deletedAt && c.availability !== "Placed"), req, weights).slice(0, 30), [s.candidates, req, weights]);
  const inPipe = (cid: string) => s.applications.find((a) => a.requisitionId === req.id && a.candidateId === cid);
  const firstPiped = ranked.find((r) => inPipe(r.candidate.id));
  const [sel, setSel] = useState<string>(firstPiped?.candidate.id ?? ranked[0]?.candidate.id);
  const cand = s.candidates.find((c) => c.id === sel);
  const app = cand ? inPipe(cand.id) : undefined;
  const changed = req.criteria.some((c) => weights[c.id] !== c.weight);
  const [filter, setFilter] = useState<"pipeline" | "all">(firstPiped ? "pipeline" : "all");
  const shown = ranked.filter((r) => filter === "all" || inPipe(r.candidate.id));

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
      <Card className="self-start">
        <CardHeader
          title="Ranked candidates"
          subtitle="Everyone meeting every must-have ranks first, then by weighted score. Nobody is rejected automatically."
          action={
            <div className="flex rounded-lg bg-paper-2 p-0.5 text-[0.72rem] font-bold">
              <button onClick={() => setFilter("pipeline")} className={cx("rounded-md px-2 py-1", filter === "pipeline" ? "bg-white text-ink shadow-card" : "text-ink-3")}>
                In pipeline
              </button>
              <button onClick={() => setFilter("all")} className={cx("rounded-md px-2 py-1", filter === "all" ? "bg-white text-ink shadow-card" : "text-ink-3")}>
                Database
              </button>
            </div>
          }
        />
        <ul className="scroll-thin max-h-[44rem] divide-y divide-line-2 overflow-y-auto border-t border-line-2">
          {shown.length === 0 && <li className="p-6 text-center text-sm text-ink-3">No candidates in the pipeline yet — switch to “Database” or import CVs.</li>}
          {shown.map(({ candidate: c, match: b }, i) => {
            const a = inPipe(c.id);
            return (
              <li key={c.id}>
                <button onClick={() => setSel(c.id)} className={cx("flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-paper", sel === c.id && "bg-brand-tint")}>
                  <span className="w-5 text-[0.72rem] font-bold text-ink-3 tabular">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <CandidateName c={c} sub={`${c.headline} · ${c.location}`} size={30} />
                    <span className="mt-1.5 block pl-10">
                      <SkillPills c={c} n={3} />
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    <ScoreChip score={b.score} allMust={b.allMustMet} />
                    {a ? <StageBadge stage={a.stage} /> : <span className="text-[0.68rem] text-ink-3">not in pipeline</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </Card>

      <div className="space-y-4">
        {cand && (
          <Card>
            <CardHeader
              title="Why this score"
              subtitle="Adjust weights to see how the ranking changes"
              action={
                <div className="flex gap-1.5">
                  {changed && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => setWeights(defaultWeights(req.criteria))}>
                        Reset
                      </Button>
                      {can(me, "jobs.manage") && (
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={<Save className="h-3.5 w-3.5" />}
                          onClick={() => done(attempt(() => s.updateCriteria(req.id, req.criteria.map((c) => ({ ...c, weight: weights[c.id] ?? c.weight })))), "Weights saved for this job")}
                        >
                          Save weights
                        </Button>
                      )}
                    </>
                  )}
                  {!app && can(me, "pipeline.add") && (
                    <Button
                      size="sm"
                      icon={<Plus className="h-3.5 w-3.5" />}
                      onClick={() => {
                        const r = attempt(() => s.addToPipeline(cand.id, req.id, "Match list"));
                        if (done(r, `${cand.firstName} added to the pipeline`)) s.recordMatch(r.value, weights);
                      }}
                    >
                      Add to pipeline
                    </Button>
                  )}
                </div>
              }
            />
            <div className="px-5 pb-5">
              <MatchBreakdownView cand={cand} req={req} weights={weights} onWeight={(id, w) => setWeights({ ...weights, [id]: w })} />
            </div>
          </Card>
        )}
        {cand && app ? (
          <AssistantPanel>
            <Assistant
              agent="match"
              resetKey={`${app.id}:${JSON.stringify(weights)}`}
              title="Candidate Match Explainer"
              subtitle={`${cand.firstName} ${cand.lastName} · evidence only, decisions stay with you`}
              className="h-[30rem]"
              opts={{ applicationId: app.id, candidateId: cand.id, weights, subject: `${cand.firstName} ${cand.lastName} — ${req.title}` }}
            />
          </AssistantPanel>
        ) : cand ? (
          <Callout tone="brand" icon={<MessageSquareText className="h-4 w-4" />} title="Add to the pipeline to ask the Match Explainer">
            The explainer works on candidates you're actively considering, so every answer is tied to an application and its audit trail.
          </Callout>
        ) : null}
      </div>
    </div>
  );
}

/* ───────── Criteria ───────── */

function Criteria({ req }: { req: Requisition }) {
  const s = useStore();
  const [list, setList] = useState<JobCriterion[]>(req.criteria);
  const dirty = JSON.stringify(list) !== JSON.stringify(req.criteria);
  const patch = (id: string, p: Partial<JobCriterion>) => setList(list.map((c) => (c.id === id ? { ...c, ...p } : c)));
  return (
    <Card className="max-w-3xl">
      <CardHeader
        title="Matching criteria"
        subtitle="Changes re-rank every candidate immediately. Protected characteristics can never be added."
        action={
          <Button size="sm" disabled={!dirty} icon={<Check className="h-3.5 w-3.5" />} onClick={() => done(attempt(() => s.updateCriteria(req.id, list)), "Criteria saved")}>
            Save
          </Button>
        }
      />
      <ul className="divide-y divide-line-2 border-t border-line-2">
        {list.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink">{c.label}</p>
              <p className="text-[0.7rem] text-ink-3 capitalize">
                {c.type.replace("_", " ")}
                {c.minYears ? ` · ${c.minYears}+ years` : ""}
              </p>
            </div>
            <div className="flex rounded-lg bg-paper-2 p-0.5 text-[0.7rem] font-bold">
              <button onClick={() => patch(c.id, { must: true })} className={cx("rounded-md px-2 py-1", c.must ? "bg-nav text-white" : "text-ink-3")}>
                Must
              </button>
              <button onClick={() => patch(c.id, { must: false })} className={cx("rounded-md px-2 py-1", !c.must ? "bg-white text-ink shadow-card" : "text-ink-3")}>
                Nice
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <input type="range" min={1} max={5} value={c.weight} onChange={(e) => patch(c.id, { weight: Number(e.target.value) })} className="w-24 accent-[var(--color-brand)]" aria-label={`Weight for ${c.label}`} />
              <span className="w-3 text-[0.75rem] font-bold tabular">{c.weight}</span>
            </div>
            <button onClick={() => setList(list.filter((x) => x.id !== c.id))} className="rounded-lg p-1.5 text-ink-3 hover:bg-rose-soft hover:text-rose" aria-label={`Remove ${c.label}`}>
              <XCircle className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
      {dirty && (
        <div className="flex justify-end gap-2 border-t border-line-2 p-3">
          <Button variant="ghost" size="sm" onClick={() => setList(req.criteria)}>
            Discard
          </Button>
          <Button
            size="sm"
            onClick={() => {
              if (done(attempt(() => s.updateCriteria(req.id, list)), "Criteria saved")) toast.info("Match scores updated");
            }}
          >
            Save changes
          </Button>
        </div>
      )}
    </Card>
  );
}

/* ───────── Activity ───────── */

function ActivityTab({ req }: { req: Requisition }) {
  const s = useStore();
  const me = useMe()!;
  const isClient = me.role === "client";
  const visibleApps = new Set(s.applications.filter((a) => a.requisitionId === req.id && (!isClient || clientVisibleApp(s, a))).map((a) => a.id));
  const events = s.events
    .filter((e) => e.requisitionId === req.id && visibleApps.has(e.applicationId))
    .filter((e) => !isClient || ["Submitted", "Interview", "Offer", "Placed", "Rejected"].includes(e.to))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 80);
  return (
    <Card className="max-w-3xl">
      <CardHeader title="Pipeline activity" subtitle="Every stage change, who made it and when" />
      {events.length === 0 ? (
        <EmptyState title="No activity yet" />
      ) : (
        <ol className="divide-y divide-line-2 border-t border-line-2">
          {events.map((e) => {
            const c = s.candidates.find((x) => x.id === e.candidateId);
            return (
              <li key={e.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <b className="font-semibold text-ink">
                    {c?.firstName} {c?.lastName}
                  </b>{" "}
                  <span className="text-ink-3">{e.from ? `${e.from} →` : "added →"}</span> <StageBadge stage={e.to} />
                  {e.note && <span className="block truncate text-[0.75rem] text-ink-3">{e.note}</span>}
                </span>
                <span className="shrink-0 text-right text-[0.72rem] text-ink-3">
                  {s.users.find((u) => u.id === e.by)?.name ?? "System"}
                  <br />
                  {relTime(e.at)}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
