"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Briefcase, MapPin, Plus } from "lucide-react";
import { useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { clientVisibleApp, daysOpen, STAGE_META, visibleReqs } from "@/lib/rules";
import type { ReqStatus, Stage } from "@/lib/types";
import { money } from "@/lib/util";
import { Guard } from "@/components/console-shell";
import { Avatar, Badge, Button, Card, cx, EmptyState, PageHeader, SearchInput, StatusBadge, Tabs } from "@/components/ui";

const FILTERS = ["Active", "Intake", "Open", "On hold", "Filled", "All"] as const;
type Filter = (typeof FILTERS)[number];

export default function JobsPage() {
  return (
    <Guard perm="jobs.view" what="jobs">
      <Jobs />
    </Guard>
  );
}

function Jobs() {
  const s = useStore();
  const me = useMe()!;
  const now = useMemo(() => new Date(), []);
  const isClient = me.role === "client";
  const [filter, setFilter] = useState<Filter>("Active");
  const [q, setQ] = useState("");
  const [mine, setMine] = useState(me.role === "recruiter");
  const all = visibleReqs(s, me);
  const match = (st: ReqStatus) => (filter === "All" ? true : filter === "Active" ? st === "Open" || st === "Intake" || st === "On hold" : st === filter);
  const list = all
    .filter((r) => match(r.status))
    .filter((r) => !mine || r.recruiterId === me.id || r.sourcerId === me.id)
    .filter((r) => !q.trim() || `${r.title} ${r.ref} ${r.location} ${s.clients.find((c) => c.id === r.clientId)?.name}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (a.status === "Intake" ? -1 : 0) - (b.status === "Intake" ? -1 : 0) || ["Urgent", "High", "Normal", "Low"].indexOf(a.priority) - ["Urgent", "High", "Normal", "Low"].indexOf(b.priority) || daysOpen(b, now) - daysOpen(a, now));
  const counts = Object.fromEntries(FILTERS.map((f) => [f, all.filter((r) => (f === "All" ? true : f === "Active" ? ["Open", "Intake", "On hold"].includes(r.status) : r.status === f)).filter((r) => !mine || r.recruiterId === me.id || r.sourcerId === me.id).length]));
  const pendingReview = isClient ? s.submissions.filter((x) => x.clientDecision === "Pending" && all.some((r) => r.id === x.requisitionId)).length : 0;

  return (
    <div>
      <PageHeader
        eyebrow={isClient ? s.clients.find((c) => c.id === me.clientId)?.name : "Requisitions"}
        title={isClient ? "Your roles" : "Jobs"}
        description={isClient ? (pendingReview ? `${pendingReview} candidate profile${pendingReview === 1 ? " is" : "s are"} waiting for your review.` : "Track each role, review candidates the agency submits and request interviews.") : "Every client requisition, its owner and where candidates are in the process."}
        actions={
          can(me, "jobs.create") && (
            <Link href="/console/jobs/new">
              <Button icon={<Plus className="h-4 w-4" />}>{isClient ? "New job order" : "New job"}</Button>
            </Link>
          )
        }
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs value={filter} onChange={setFilter} items={FILTERS.map((f) => ({ value: f, label: f, count: counts[f] }))} />
        <div className="flex items-center gap-2">
          {(me.role === "recruiter" || me.role === "sourcer") && (
            <div className="flex rounded-xl bg-paper-2 p-1 text-[0.78rem] font-semibold">
              <button onClick={() => setMine(true)} className={cx("rounded-lg px-3 py-1.5", mine ? "bg-white text-ink shadow-card" : "text-ink-3")}>
                My desk
              </button>
              <button onClick={() => setMine(false)} className={cx("rounded-lg px-3 py-1.5", !mine ? "bg-white text-ink shadow-card" : "text-ink-3")}>
                Whole agency
              </button>
            </div>
          )}
          <div className="w-full lg:w-72">
            <SearchInput value={q} onChange={setQ} placeholder="Search title, client, reference…" />
          </div>
        </div>
      </div>

      {list.length === 0 ? (
        <Card>
          <EmptyState icon={<Briefcase className="h-5 w-5" />} title="No jobs here" body={mine ? "Nothing on your desk with this status — try “Whole agency”." : "Try another status or search term."} />
        </Card>
      ) : (
        <div className="grid gap-3">
          {list.map((r) => {
            const c = s.clients.find((x) => x.id === r.clientId);
            const apps = s.applications.filter((a) => a.requisitionId === r.id && (!isClient || clientVisibleApp(s, a)));
            const owner = s.users.find((u) => u.id === r.recruiterId);
            const stages: Stage[] = isClient ? ["Submitted", "Interview", "Offer", "Placed"] : ["Sourced", "Screened", "Submitted", "Interview", "Offer", "Placed"];
            const review = isClient ? s.submissions.filter((x) => x.requisitionId === r.id && x.clientDecision === "Pending").length : 0;
            return (
              <Link key={r.id} href={`/console/jobs/${r.id}`} className="group">
                <Card className="flex flex-col gap-4 p-4 transition group-hover:border-brand/30 group-hover:shadow-lift md:flex-row md:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-[0.78rem] font-extrabold text-white" style={{ background: `hsl(${c?.hue ?? 240} 55% 45%)` }}>
                      {c?.name.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate font-semibold text-ink">{r.title}</p>
                        <StatusBadge status={r.status} />
                        {(r.priority === "Urgent" || r.priority === "High") && <Badge tone={r.priority === "Urgent" ? "rose" : "amber"}>{r.priority}</Badge>}
                        {review > 0 && <Badge tone="lime">{review} to review</Badge>}
                      </div>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.78rem] text-ink-3">
                        {!isClient && <span>{c?.name}</span>}
                        <span>{r.ref}</span>
                        <span className="inline-flex items-center gap-0.5">
                          <MapPin className="h-3 w-3" />
                          {r.location} · {r.workMode}
                        </span>
                        <span>
                          {money(r.salaryMin, "GBP")}–{money(r.salaryMax, "GBP")}
                        </span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-5">
                    <div className="flex items-end gap-1" aria-label="Pipeline">
                      {stages.map((st) => {
                        const n = apps.filter((a) => a.stage === st).length;
                        return (
                          <div key={st} className="flex w-11 flex-col items-center gap-1" title={`${st}: ${n}`}>
                            <span className={cx("text-[0.8rem] font-bold tabular", n ? "text-ink" : "text-line")}>{n}</span>
                            <span className="h-1.5 w-full rounded-full" style={{ background: n ? STAGE_META[st].color : "var(--color-line-2)" }} />
                            <span className="text-[0.6rem] font-semibold text-ink-3">{st.slice(0, 5)}</span>
                          </div>
                        );
                      })}
                    </div>
                    <div className="hidden w-24 text-right lg:block">
                      <p className="text-[0.8rem] font-bold text-ink tabular">{r.status === "Intake" ? "New" : `${daysOpen(r, now)}d`}</p>
                      <p className="text-[0.7rem] text-ink-3">{r.status === "Intake" ? "awaiting review" : r.status === "Filled" ? "to fill" : "open"}</p>
                    </div>
                    {!isClient && (owner ? <Avatar name={owner.name} hue={owner.hue} size={30} /> : <span className="grid h-[30px] w-[30px] place-items-center rounded-full border border-dashed border-line text-[0.6rem] text-ink-3">—</span>)}
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
