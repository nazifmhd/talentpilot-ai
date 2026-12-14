"use client";

import { useMemo } from "react";
import { Download } from "lucide-react";
import { useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { computeMetrics } from "@/lib/metrics";
import { download, money, toCsv } from "@/lib/util";
import { Guard } from "@/components/console-shell";
import { Assistant, AssistantPanel } from "@/components/assistant";
import { Bars, Donut, Funnel, Ring, Trend } from "@/components/charts";
import { Avatar, Button, Card, CardHeader, cx, PageHeader, Progress, toast } from "@/components/ui";

export default function AnalyticsPage() {
  return (
    <Guard perm="analytics.view" what="analytics">
      <Analytics />
    </Guard>
  );
}

function Analytics() {
  const s = useStore();
  const me = useMe()!;
  const now = useMemo(() => new Date(), []);
  const m = useMemo(() => computeMetrics(s, now), [s, now]);
  const fees = can(me, "fees.view");
  const days = s.dailyStats.slice(-30);

  const kpis = [
    { label: "Requisition → shortlist", value: `${m.reqToShortlist} days`, hint: "Job opened to first candidate shortlisted", good: m.reqToShortlist <= 7 },
    { label: "CV correction rate", value: `${m.correctionRate}%`, hint: "Extracted fields recruiters had to fix", good: m.correctionRate <= 8 },
    { label: "Shortlist → interview", value: `${m.shortlistToInterview}%`, hint: "Submitted profiles the client interviewed", good: m.shortlistToInterview >= 45 },
    { label: "Time to fill", value: `${m.timeToFill} days`, hint: "Job opened to offer accepted", good: m.timeToFill <= 40 },
    { label: "Candidate response time", value: `${m.candidateResponseHrs} h`, hint: "Our message to the candidate's reply", good: m.candidateResponseHrs <= 24 },
    { label: "Recruiter workload balance", value: `${m.balance}/100`, hint: "100 = evenly spread against capacity", good: m.balance >= 75 },
  ];

  const exportCsv = () => {
    const rows = [
      ...kpis.map((k) => ({ section: "KPI", metric: k.label, value: k.value, note: k.hint })),
      ...m.funnel.map((f) => ({ section: "Funnel", metric: f.label, value: f.value, note: "" })),
      ...m.sourceQuality.map((x) => ({ section: "Source", metric: x.source, value: x.candidates, note: `${x.submitted} submitted · ${x.interviewRate}% interviewed · ${x.placed} placed` })),
      ...m.activity.map((a) => ({ section: "Recruiter (30 days)", metric: a.user.name, value: a.submissions, note: `${a.interviews} interviews · ${a.placements} placements · ${a.load.openReqs}/${a.load.capacity} roles${fees ? ` · ${money(a.revenue, "GBP")}` : ""}` })),
      ...(fees ? m.months.map((x) => ({ section: "Fees by month", metric: x.label, value: x.revenue, note: `${x.placements} placements` })) : []),
    ];
    download(`talentpilot-kpis-${now.toISOString().slice(0, 10)}.csv`, toCsv(rows));
    s.log("report.export", "analytics", `${me.name} exported the KPI report (${rows.length} rows)`);
    toast.success("KPI report exported");
  };

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Analytics" title="Recruitment performance" description="The measures that matter for speed, quality and fairness of delivery — calculated live from the records in this workspace." actions={<Button icon={<Download className="h-4 w-4" />} onClick={exportCsv}>Export CSV</Button>} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {kpis.map((k) => (
          <Card key={k.label} className="flex items-center justify-between gap-3 p-4">
            <div>
              <p className="text-[0.78rem] font-semibold text-ink-3">{k.label}</p>
              <p className="mt-1.5 text-[1.55rem] leading-none font-extrabold text-ink tabular">{k.value}</p>
              <p className="mt-1.5 text-[0.72rem] text-ink-3">{k.hint}</p>
            </div>
            <span className={cx("rounded-full px-2 py-0.5 text-[0.68rem] font-bold", k.good ? "bg-lime-soft text-lime" : "bg-amber-soft text-amber")}>{k.good ? "On target" : "Watch"}</span>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Daily activity" subtitle="Profiles submitted to clients, last 30 days" />
          <div className="p-5 pt-1">
            <Trend points={days.map((d) => d.submissions)} labels={days.map((d) => new Date(d.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" }))} height={170} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Pipeline mix" subtitle="Active candidates by stage" />
          <div className="flex items-center justify-center p-5 pt-1">
            <Donut segments={m.stageCounts.filter((x) => x.stage !== "Placed").map((x, i) => ({ label: x.stage, value: x.count, color: ["#94a3b8", "#0ea5e9", "#6366f1", "#a855f7", "#f59e0b"][i] }))} center={<span className="text-center"><b className="block text-xl text-ink">{m.activeCandidates}</b><span className="text-[0.65rem] text-ink-3">active</span></span>} />
          </div>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Conversion funnel" subtitle="Applications by furthest stage reached" />
          <div className="p-5 pt-1">
            <Funnel stages={m.funnel.map((f, i) => ({ ...f, color: ["#94a3b8", "#0ea5e9", "#6366f1", "#a855f7", "#f59e0b", "#65a30d"][i] }))} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Source quality" subtitle="Which channels produce candidates clients want to meet" />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-line-2 bg-paper text-left text-[0.68rem] font-bold tracking-wide text-ink-3 uppercase">
                  <th className="px-5 py-2">Source</th>
                  <th className="px-2 py-2 text-right">Candidates</th>
                  <th className="px-2 py-2 text-right">Submitted</th>
                  <th className="px-2 py-2">Interview rate</th>
                  <th className="px-5 py-2 text-right">Placed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-2">
                {m.sourceQuality.map((x) => (
                  <tr key={x.source}>
                    <td className="px-5 py-2 font-semibold text-ink">{x.source}</td>
                    <td className="px-2 py-2 text-right tabular">{x.candidates}</td>
                    <td className="px-2 py-2 text-right tabular">{x.submitted}</td>
                    <td className="px-2 py-2">
                      <span className="flex items-center gap-2">
                        <Progress className="w-20" value={x.interviewRate} tone="brand" />
                        <span className="text-[0.75rem] tabular">{x.interviewRate}%</span>
                      </span>
                    </td>
                    <td className="px-5 py-2 text-right font-bold tabular">{x.placed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Recruiter activity" subtitle="Last 30 days" action={<div className="flex items-center gap-2"><Ring value={m.balance} size={38} color="var(--color-brand)" /><span className="text-[0.72rem] text-ink-3">workload balance</span></div>} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-line-2 bg-paper text-left text-[0.68rem] font-bold tracking-wide text-ink-3 uppercase">
                  <th className="px-5 py-2">Recruiter</th>
                  <th className="px-2 py-2 text-right">Submitted</th>
                  <th className="px-2 py-2 text-right">Interviews</th>
                  <th className="px-2 py-2 text-right">Placed</th>
                  {fees && <th className="px-2 py-2 text-right">Fees</th>}
                  <th className="px-5 py-2">Load</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-2">
                {m.activity.map((a) => (
                  <tr key={a.user.id}>
                    <td className="px-5 py-2.5">
                      <span className="flex items-center gap-2 font-semibold text-ink">
                        <Avatar name={a.user.name} hue={a.user.hue} size={24} /> {a.user.name}
                      </span>
                    </td>
                    <td className="px-2 py-2.5 text-right tabular">{a.submissions}</td>
                    <td className="px-2 py-2.5 text-right tabular">{a.interviews}</td>
                    <td className="px-2 py-2.5 text-right tabular">{a.placements}</td>
                    {fees && <td className="px-2 py-2.5 text-right tabular">{money(a.revenue, "GBP")}</td>}
                    <td className="px-5 py-2.5">
                      <span className="flex items-center gap-2">
                        <Progress className="w-20" value={Math.min(100, a.load.utilisation)} tone={a.load.utilisation > 100 ? "rose" : "brand"} />
                        <span className={cx("text-[0.75rem] tabular", a.load.utilisation > 100 && "font-bold text-rose")}>
                          {a.load.openReqs}/{a.load.capacity}
                        </span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {fees && (
            <div className="border-t border-line-2 p-5">
              <p className="mb-2 text-[0.78rem] font-semibold text-ink-2">
                Placement fees by month · {money(m.revenue12m, "GBP")} in the last 12 months · {money(m.forecast, "GBP")} weighted pipeline
              </p>
              <Bars data={m.months.map((x) => ({ label: x.label, value: x.revenue }))} format={(v) => `£${Math.round(v / 1000)}k`} height={130} />
            </div>
          )}
        </Card>
        <AssistantPanel>
          <Assistant agent="pipeline" title="Pipeline Analyst" subtitle="Explains the numbers and proposes actions for approval" className="h-[36rem]" starters={["Where is the pipeline stuck this week?", "Should we rebalance recruiter workload?", "Which clients are slowest to give feedback?"]} />
        </AssistantPanel>
      </div>
      <p className="text-[0.72rem] text-ink-3">AI suggestion acceptance: {m.aiAcceptancePct}% of reviewed proposals approved.</p>
    </div>
  );
}
