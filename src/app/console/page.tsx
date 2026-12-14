"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef } from "react";
import { ArrowRight, Briefcase, CalendarClock, Clock, Handshake, PoundSterling, Send, Upload, Users } from "lucide-react";
import { useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { computeMetrics } from "@/lib/metrics";
import { daysOpen, STAGE_META } from "@/lib/rules";
import { money, relTime } from "@/lib/util";
import { Guard } from "@/components/console-shell";
import { Assistant, AssistantPanel } from "@/components/assistant";
import { Bars, Funnel, Ring } from "@/components/charts";
import { Avatar, Badge, Button, Card, CardHeader, cx, PageHeader, Progress, Stat } from "@/components/ui";

export default function CommandBoard() {
  return (
    <Guard perm="dashboard.view" what="the command board">
      <Board />
    </Guard>
  );
}

function Board() {
  const s = useStore();
  const me = useMe()!;
  const now = useMemo(() => new Date(), []);
  const m = useMemo(() => computeMetrics(s, now), [s, now]);
  const logged = useRef(false);
  useEffect(() => {
    if (logged.current) return;
    logged.current = true;
    s.log("dashboard.view", "dashboard", `${me.name} opened the command board`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const fees = can(me, "fees.view");
  const attention = s.requisitions
    .filter((r) => r.status === "Intake" || (r.status === "Open" && (r.priority === "Urgent" || !s.applications.some((a) => a.requisitionId === r.id && ["Submitted", "Interview", "Offer"].includes(a.stage)))))
    .sort((a, b) => (a.status === "Intake" ? -1 : 0) - (b.status === "Intake" ? -1 : 0) || daysOpen(b, now) - daysOpen(a, now))
    .slice(0, 6);
  const maxDays = Math.max(1, ...m.velocity.map((v) => v.avgDays));
  const first = me.name.split(" ")[0];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Command board"
        title={`Good ${now.getHours() < 12 ? "morning" : now.getHours() < 18 ? "afternoon" : "evening"}, ${first}`}
        description={`${m.openReqs} open roles across ${new Set(s.requisitions.filter((r) => r.status === "Open").map((r) => r.clientId)).size} clients · ${m.analysis.overdueFeedback} interview feedback forms overdue · ${m.analysis.pendingReviews} profiles waiting on client review`}
        actions={
          <>
            {can(me, "candidates.create") && (
              <Link href="/console/candidates/import">
                <Button variant="secondary" icon={<Upload className="h-4 w-4" />}>
                  Import CV
                </Button>
              </Link>
            )}
            {can(me, "jobs.create") && (
              <Link href="/console/jobs/new">
                <Button icon={<Briefcase className="h-4 w-4" />}>New job order</Button>
              </Link>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
        <Stat label="Open roles" value={m.openReqs} hint={`${m.intakeReqs} briefs in intake`} icon={<Briefcase className="h-4 w-4" />} />
        <Stat label="Candidates in process" value={m.activeCandidates} hint="Sourced to offer" tone="sky" icon={<Users className="h-4 w-4" />} />
        <Stat label="Submitted this week" value={m.submissionsWeek} hint={`${m.shortlistToInterview}% reach interview`} tone="violet" icon={<Send className="h-4 w-4" />} />
        <Stat label="Interviews booked" value={m.interviewsUpcoming} hint={`${m.overdueFeedback} feedback overdue`} tone="amber" icon={<CalendarClock className="h-4 w-4" />} />
        <Stat label="Offers out" value={m.offersOut} hint={`${m.forecastPlacements} placements forecast`} tone="lime" icon={<Handshake className="h-4 w-4" />} />
        {fees ? <Stat label="Fees this quarter" value={money(m.revenueQtd, "GBP")} hint={`+${money(m.forecast, "GBP")} weighted pipeline`} tone="mint" icon={<PoundSterling className="h-4 w-4" />} /> : <Stat label="Time to fill" value={`${m.timeToFill}d`} hint="Opened to accepted" tone="mint" icon={<Clock className="h-4 w-4" />} />}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Pipeline velocity" subtitle="Average days candidates have spent in each active stage" action={m.analysis.slowest.avgDays > 0 ? <Badge tone="amber">Slowest: {m.analysis.slowest.stage}</Badge> : undefined} />
            <div className="grid gap-6 p-5 pt-1 md:grid-cols-[minmax(0,1fr)_14rem]">
              <ul className="space-y-3">
                {m.velocity.map((v) => (
                  <li key={v.stage}>
                    <div className="flex items-center justify-between text-[0.8rem]">
                      <span className="flex items-center gap-2 font-semibold text-ink">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: STAGE_META[v.stage].color }} />
                        {v.stage}
                        <span className="font-normal text-ink-3">· {v.count} candidates</span>
                      </span>
                      <span className={cx("font-bold tabular", v.stage === m.analysis.slowest.stage ? "text-amber" : "text-ink-2")}>{v.avgDays} days</span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-paper-2">
                      <div className="h-full rounded-full transition-all" style={{ width: `${(v.avgDays / maxDays) * 100}%`, background: STAGE_META[v.stage].color }} />
                    </div>
                  </li>
                ))}
              </ul>
              <div className="grid grid-cols-2 gap-2 self-start">
                <Kpi label="Req → shortlist" value={`${m.reqToShortlist}d`} />
                <Kpi label="Time to fill" value={`${m.timeToFill}d`} />
                <Kpi label="CV corrections" value={`${m.correctionRate}%`} />
                <Kpi label="Candidate reply" value={`${m.candidateResponseHrs}h`} />
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Jobs needing attention" subtitle="New briefs, urgent roles and jobs with nothing in front of the client" action={<Link href="/console/jobs" className="text-[0.8rem] font-semibold text-brand hover:underline">All jobs</Link>} />
            <ul className="divide-y divide-line-2">
              {attention.map((r) => {
                const c = s.clients.find((x) => x.id === r.clientId);
                const owner = s.users.find((u) => u.id === r.recruiterId);
                return (
                  <li key={r.id}>
                    <Link href={`/console/jobs/${r.id}`} className="flex items-center gap-3 px-5 py-3 transition hover:bg-paper">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[0.72rem] font-extrabold text-white" style={{ background: `hsl(${c?.hue ?? 240} 55% 45%)` }}>
                        {c?.name.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-ink">{r.title}</span>
                        <span className="block truncate text-[0.75rem] text-ink-3">
                          {c?.name} · {r.ref} · {r.status === "Intake" ? `received ${relTime(r.createdAt)}` : `open ${daysOpen(r, now)} days`}
                        </span>
                      </span>
                      {r.status === "Intake" ? <Badge tone="violet">New brief</Badge> : r.priority === "Urgent" ? <Badge tone="rose">Urgent</Badge> : <Badge tone="amber">No submissions</Badge>}
                      {owner ? <Avatar name={owner.name} hue={owner.hue} size={26} /> : <span className="text-[0.72rem] text-ink-3">Unassigned</span>}
                      <ArrowRight className="h-4 w-4 text-ink-3" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="Hiring funnel" subtitle="Every application, by furthest stage reached" />
              <div className="p-5 pt-1">
                <Funnel stages={m.funnel.map((f, i) => ({ ...f, color: ["#94a3b8", "#0ea5e9", "#6366f1", "#a855f7", "#f59e0b", "#65a30d"][i] }))} />
              </div>
            </Card>
            {fees ? (
              <Card>
                <CardHeader title="Placement fees" subtitle="Last six months" />
                <div className="p-5 pt-1">
                  <Bars data={m.months.map((x) => ({ label: x.label, value: x.revenue }))} format={(v) => `£${Math.round(v / 1000)}k`} />
                </div>
              </Card>
            ) : (
              <Card>
                <CardHeader title="Placements" subtitle="Last six months" />
                <div className="p-5 pt-1">
                  <Bars data={m.months.map((x) => ({ label: x.label, value: x.placements }))} />
                </div>
              </Card>
            )}
          </div>
        </div>

        <div className="space-y-6">
          <AssistantPanel>
            <Assistant agent="pipeline" title="Pipeline Analyst" subtitle="Finds what's stuck and proposes actions for your approval" className="h-[34rem]" />
          </AssistantPanel>

          <Card>
            <CardHeader
              title="Recruiter workload"
              subtitle="Open roles against each recruiter's comfortable capacity"
              action={
                <div className="flex items-center gap-2">
                  <Ring value={m.balance} size={40} color={m.balance >= 75 ? "var(--color-lime)" : "var(--color-amber)"} />
                  <span className="text-[0.72rem] leading-tight text-ink-3">
                    balance
                    <br />
                    score
                  </span>
                </div>
              }
            />
            <ul className="space-y-3.5 p-5 pt-1">
              {m.load.map((l) => (
                <li key={l.user.id}>
                  <div className="flex items-center justify-between gap-2 text-[0.8rem]">
                    <span className="flex items-center gap-2 font-semibold text-ink">
                      <Avatar name={l.user.name} hue={l.user.hue} size={24} /> {l.user.name}
                    </span>
                    <span className={cx("font-bold tabular", l.utilisation > 100 ? "text-rose" : l.utilisation < 60 ? "text-ink-3" : "text-ink-2")}>
                      {l.openReqs}/{l.capacity} roles · {l.active} candidates
                    </span>
                  </div>
                  <Progress className="mt-1.5" value={Math.min(100, l.utilisation)} tone={l.utilisation > 100 ? "rose" : l.utilisation > 85 ? "amber" : "brand"} />
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-paper p-3">
      <p className="text-[0.68rem] font-semibold text-ink-3">{label}</p>
      <p className="mt-1 text-[1.15rem] font-extrabold text-ink tabular">{value}</p>
    </div>
  );
}
