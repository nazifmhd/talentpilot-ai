"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { BellRing, CalendarCheck2, CalendarClock, CalendarPlus, ClipboardCheck, MapPin, RefreshCw, Users, Video, XCircle } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { commonSlots, feedbackAverage, feedbackOverdue, slotLabel } from "@/lib/rules";
import type { Application, Interview } from "@/lib/types";
import { relTime } from "@/lib/util";
import { Guard } from "@/components/console-shell";
import { CandidateName, FeedbackModal, ScheduleModal } from "@/components/recruit";
import { Avatar, Badge, Button, Card, cx, done, EmptyState, Field, Modal, PageHeader, StatusBadge, Tabs, Textarea } from "@/components/ui";

type Tab = "schedule" | "waiting" | "upcoming" | "feedback" | "past";

export default function InterviewsPage() {
  return (
    <Guard perm="interviews.view" what="interviews">
      <Suspense>
        <Interviews />
      </Suspense>
    </Guard>
  );
}

function Interviews() {
  const s = useStore();
  const me = useMe()!;
  const params = useSearchParams();
  const router = useRouter();
  const now = useMemo(() => new Date(), []);
  const staff = can(me, "interviews.schedule");
  const reviewer = can(me, "feedback.submit");
  const scoped = s.interviews.filter((iv) => {
    if (me.role === "interviewer") return iv.interviewerIds.includes(me.id);
    if (me.role === "client") return s.requisitions.find((r) => r.id === iv.requisitionId)?.clientId === me.clientId;
    return true;
  });
  const toSchedule: Application[] = staff ? s.applications.filter((a) => a.stage === "Interview" && !s.interviews.some((iv) => iv.applicationId === a.id && iv.status !== "Cancelled")) : [];
  const waiting = scoped.filter((iv) => iv.status === "Proposed" || iv.status === "Awaiting availability");
  const upcoming = scoped.filter((iv) => iv.status === "Scheduled").sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
  const myForms = s.feedback.filter((f) => (reviewer ? f.reviewerId === me.id : true) && !f.submittedAt && scoped.some((iv) => iv.id === f.interviewId && iv.status !== "Cancelled"));
  const past = scoped.filter((iv) => ["Completed", "Cancelled", "No-show"].includes(iv.status)).sort((a, b) => (b.start ?? b.updatedAt).localeCompare(a.start ?? a.updatedAt));

  const tabs: { value: Tab; label: string; count?: number }[] = [
    ...(staff ? [{ value: "schedule" as Tab, label: "To schedule", count: toSchedule.length }] : []),
    { value: "waiting", label: "Awaiting a time", count: waiting.length },
    { value: "upcoming", label: "Upcoming", count: upcoming.length },
    { value: "feedback", label: reviewer ? "My feedback" : "Feedback outstanding", count: myForms.length },
    { value: "past", label: "Completed" },
  ];
  const fbParam = params.get("feedback");
  const [tab, setTab] = useState<Tab>(fbParam || (reviewer && myForms.length) ? "feedback" : staff && toSchedule.length ? "schedule" : "upcoming");
  const [scheduling, setScheduling] = useState<Application | null>(null);
  const [feedbackFor, setFeedbackFor] = useState<Interview | null>(null);
  useEffect(() => {
    if (fbParam && reviewer) {
      const iv = s.interviews.find((x) => x.id === fbParam);
      if (iv) setFeedbackFor(iv);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fbParam]);

  return (
    <div>
      <PageHeader
        eyebrow="Interviews"
        title={reviewer ? "Your interviews" : "Interview coordination"}
        description={staff ? "The Interview Coordinator finds times that work for every interviewer and drafts the invitation — you approve before anything is sent." : "Upcoming interviews and the structured feedback forms waiting for you."}
      />
      <Tabs className="mb-5 w-fit" value={tab} onChange={setTab} items={tabs} />

      {tab === "schedule" && (
        <List empty="Nothing waiting to be scheduled.">
          {toSchedule.map((a) => {
            const c = s.candidates.find((x) => x.id === a.candidateId)!;
            const r = s.requisitions.find((x) => x.id === a.requisitionId)!;
            const sub = s.submissions.find((x) => x.applicationId === a.id);
            return (
              <Row key={a.id}>
                <CandidateName c={c} sub={`${r.title} · ${s.clients.find((x) => x.id === r.clientId)?.name}`} />
                <span className="text-[0.78rem] text-ink-3">Client asked {sub?.decidedAt ? relTime(sub.decidedAt) : "recently"}</span>
                <Button size="sm" icon={<CalendarPlus className="h-3.5 w-3.5" />} onClick={() => setScheduling(a)}>
                  Schedule
                </Button>
              </Row>
            );
          })}
        </List>
      )}

      {tab === "waiting" && (
        <List empty="No interviews waiting for a time.">
          {waiting.map((iv) => (
            <WaitingRow key={iv.id} iv={iv} staff={staff} />
          ))}
        </List>
      )}

      {tab === "upcoming" && (
        <List empty="Nothing scheduled.">
          {upcoming.map((iv) => (
            <UpcomingRow key={iv.id} iv={iv} staff={staff} onFeedback={reviewer && iv.interviewerIds.includes(me.id) ? () => setFeedbackFor(iv) : undefined} />
          ))}
        </List>
      )}

      {tab === "feedback" && (
        <List empty="No feedback outstanding — thank you.">
          {myForms.map((f) => {
            const iv = s.interviews.find((x) => x.id === f.interviewId)!;
            const c = s.candidates.find((x) => x.id === iv.candidateId)!;
            const r = s.requisitions.find((x) => x.id === iv.requisitionId)!;
            const who = s.users.find((u) => u.id === f.reviewerId);
            const late = feedbackOverdue(f, now);
            return (
              <Row key={f.id}>
                <CandidateName c={c} sub={`${iv.round} · ${r.title}${iv.start ? ` · ${slotLabel({ start: iv.start })}` : ""}`} />
                <span className="flex items-center gap-2 text-[0.78rem]">
                  {!reviewer && who && (
                    <span className="inline-flex items-center gap-1.5 text-ink-2">
                      <Avatar name={who.name} hue={who.hue} size={20} /> {who.name}
                    </span>
                  )}
                  {late ? <Badge tone="rose">Overdue {relTime(f.dueAt).replace(" ago", "")}</Badge> : <span className="text-ink-3">due {new Date(f.dueAt).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</span>}
                </span>
                {reviewer ? (
                  <Button size="sm" icon={<ClipboardCheck className="h-3.5 w-3.5" />} onClick={() => setFeedbackFor(iv)}>
                    Give feedback
                  </Button>
                ) : (
                  <span />
                )}
              </Row>
            );
          })}
        </List>
      )}

      {tab === "past" && (
        <List empty="No completed interviews yet.">
          {past.slice(0, 40).map((iv) => {
            const c = s.candidates.find((x) => x.id === iv.candidateId)!;
            const r = s.requisitions.find((x) => x.id === iv.requisitionId)!;
            const fb = s.feedback.filter((f) => f.interviewId === iv.id && f.submittedAt);
            const avg = fb.length ? fb.map((f) => feedbackAverage(f) ?? 0).reduce((a, b) => a + b, 0) / fb.length : null;
            return (
              <Row key={iv.id}>
                <CandidateName c={c} sub={`${iv.round} · ${r.title}${iv.start ? ` · ${slotLabel({ start: iv.start })}` : ""}`} />
                <span className="flex flex-wrap items-center gap-1.5">
                  {fb.map((f) => (
                    <Badge key={f.id} tone={f.recommendation?.includes("yes") || f.recommendation === "Yes" ? "lime" : "rose"}>
                      {s.users.find((u) => u.id === f.reviewerId)?.name.split(" ")[0]}: {f.recommendation}
                    </Badge>
                  ))}
                  {avg !== null && <span className="text-[0.75rem] font-semibold text-ink-2 tabular">{avg.toFixed(1)}/4</span>}
                </span>
                <StatusBadge status={iv.status} />
              </Row>
            );
          })}
        </List>
      )}

      {scheduling && <ScheduleModal app={scheduling} onClose={() => setScheduling(null)} />}
      {feedbackFor && (
        <FeedbackModal
          interview={feedbackFor}
          onClose={() => {
            setFeedbackFor(null);
            if (fbParam) router.replace("/console/interviews");
          }}
        />
      )}
    </div>
  );
}

function List({ children, empty }: { children: React.ReactNode; empty: string }) {
  const arr = Array.isArray(children) ? children : [children];
  if (arr.filter(Boolean).length === 0)
    return (
      <Card>
        <EmptyState icon={<CalendarClock className="h-5 w-5" />} title={empty} />
      </Card>
    );
  return <Card className="divide-y divide-line-2 overflow-hidden">{children}</Card>;
}

function Row({ children }: { children: React.ReactNode }) {
  return <div className="grid items-center gap-3 px-5 py-3.5 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto]">{children}</div>;
}

function Interviewers({ ids }: { ids: string[] }) {
  const users = useStore((s) => s.users);
  return (
    <span className="inline-flex items-center gap-1 text-[0.75rem] text-ink-3">
      <Users className="h-3.5 w-3.5" />
      {ids.map((id) => users.find((u) => u.id === id)?.name).join(", ")}
    </span>
  );
}

function WaitingRow({ iv, staff }: { iv: Interview; staff: boolean }) {
  const s = useStore();
  const c = s.candidates.find((x) => x.id === iv.candidateId)!;
  const r = s.requisitions.find((x) => x.id === iv.requisitionId)!;
  const free = useMemo(() => commonSlots(iv.interviewerIds, s.interviews, new Date(), { limit: 30, durationMin: iv.durationMin }), [iv, s.interviews]);
  const proposals = iv.proposedSlotIds.map((id) => free.find((f) => f.id === id)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  return (
    <div className="px-5 py-4">
      <div className="grid items-center gap-3 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto]">
        <CandidateName c={c} sub={`${iv.round} · ${r.title}`} />
        <span className="flex flex-col gap-0.5">
          <Interviewers ids={iv.interviewerIds} />
          <span className="text-[0.72rem] text-ink-3">
            {iv.status === "Proposed" ? `${proposals.length} times offered` : "Waiting for the candidate's availability"} · {iv.remindersSent} reminder{iv.remindersSent === 1 ? "" : "s"}
          </span>
        </span>
        <span className="flex items-center gap-2">
          <StatusBadge status={iv.status} />
          {staff && (
            <Button size="sm" variant="ghost" icon={<BellRing className="h-3.5 w-3.5" />} onClick={() => done(attempt(() => s.requestAvailability(iv.id)), "Nudge sent to the candidate")}>
              Nudge
            </Button>
          )}
        </span>
      </div>
      {staff && proposals.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 pl-12">
          <span className="text-[0.72rem] font-semibold text-ink-3">Confirm for the candidate:</span>
          {proposals.map((p) => (
            <button key={p.id} onClick={() => done(attempt(() => s.confirmSlot(iv.id, p.id)), `Confirmed for ${slotLabel(p)} — invites sent`)} className="rounded-lg border border-brand/25 bg-brand-tint px-2.5 py-1 text-[0.75rem] font-semibold text-brand transition hover:bg-brand hover:text-white">
              {slotLabel(p)}
            </button>
          ))}
        </div>
      )}
      {staff && iv.status === "Proposed" && proposals.length === 0 && <p className="mt-2 pl-12 text-[0.75rem] text-amber">The offered times are no longer free for every interviewer — reschedule from the job's pipeline.</p>}
    </div>
  );
}

function UpcomingRow({ iv, staff, onFeedback }: { iv: Interview; staff: boolean; onFeedback?: () => void }) {
  const s = useStore();
  const c = s.candidates.find((x) => x.id === iv.candidateId)!;
  const r = s.requisitions.find((x) => x.id === iv.requisitionId)!;
  const [dialog, setDialog] = useState<"reschedule" | "cancel" | null>(null);
  const [reason, setReason] = useState("");
  const mine = s.feedback.find((f) => f.interviewId === iv.id && f.reviewerId === s.userId);
  return (
    <div className="grid items-center gap-3 px-5 py-3.5 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto]">
      <CandidateName c={c} sub={`${iv.round} · ${r.title} · ${s.clients.find((x) => x.id === r.clientId)?.name}`} />
      <span className="flex flex-col gap-0.5">
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
          <CalendarCheck2 className="h-4 w-4 text-lime" />
          {iv.start ? slotLabel({ start: iv.start }) : "—"} · {iv.durationMin} min
        </span>
        <span className="inline-flex items-center gap-1.5 text-[0.75rem] text-ink-3">
          {iv.format === "Video" ? <Video className="h-3.5 w-3.5" /> : <MapPin className="h-3.5 w-3.5" />} {iv.location}
        </span>
        <Interviewers ids={iv.interviewerIds} />
      </span>
      <span className="flex flex-wrap items-center justify-end gap-1.5">
        {onFeedback && !mine?.submittedAt && (
          <Button size="sm" variant="secondary" icon={<ClipboardCheck className="h-3.5 w-3.5" />} onClick={onFeedback}>
            Feedback
          </Button>
        )}
        {staff && (
          <>
            <Button size="sm" variant="ghost" icon={<BellRing className="h-3.5 w-3.5" />} onClick={() => done(attempt(() => s.sendInterviewReminder(iv.id)), "Reminder sent by SMS")}>
              Remind
            </Button>
            <Button size="sm" variant="ghost" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => setDialog("reschedule")}>
              Move
            </Button>
            <Button size="sm" variant="ghost" icon={<XCircle className="h-3.5 w-3.5" />} onClick={() => setDialog("cancel")} aria-label="Cancel interview" />
          </>
        )}
      </span>
      <Modal
        open={dialog !== null}
        onClose={() => setDialog(null)}
        size="sm"
        title={dialog === "cancel" ? "Cancel this interview?" : "Reschedule this interview?"}
        description={dialog === "reschedule" ? "Three new times that work for every interviewer are offered to the candidate." : "The candidate and interviewers are told; any open feedback forms are closed."}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)}>
              Back
            </Button>
            <Button
              variant={dialog === "cancel" ? "danger" : "primary"}
              onClick={() => {
                const r = attempt(() => (dialog === "cancel" ? s.cancelInterview(iv.id, reason) : s.rescheduleInterview(iv.id, reason)));
                if (done(r, dialog === "cancel" ? "Interview cancelled" : "New times offered to the candidate")) setDialog(null);
              }}
            >
              {dialog === "cancel" ? "Cancel interview" : "Offer new times"}
            </Button>
          </>
        }
      >
        <Field label="Reason (shared with the candidate)">{(id) => <Textarea id={id} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={dialog === "cancel" ? "The client has paused the role" : "An interviewer is no longer available"} />}</Field>
      </Modal>
    </div>
  );
}
