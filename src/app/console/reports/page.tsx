"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { CalendarCheck2, FileText, Printer, Send, Users } from "lucide-react";
import { useMe, useStore } from "@/lib/store";
import { computeMetrics } from "@/lib/metrics";
import { clientVisibleApp, daysOpen, STAGE_META } from "@/lib/rules";
import type { Stage } from "@/lib/types";
import { fmtDate, relTime } from "@/lib/util";
import { Guard } from "@/components/console-shell";
import { Assistant, AssistantPanel } from "@/components/assistant";
import { Button, Card, CardHeader, EmptyState, PageHeader, Select, Stat, StatusBadge } from "@/components/ui";

export default function ReportsPage() {
  return (
    <Guard perm="reports.client" what="client reports">
      <Suspense>
        <Reports />
      </Suspense>
    </Guard>
  );
}

const WEEK = 7 * 86400000;

function Reports() {
  const s = useStore();
  const me = useMe()!;
  const params = useSearchParams();
  const isClient = me.role === "client";
  const agencyClients = s.clients.filter((c) => c.status !== "Prospect");
  const [clientId, setClientId] = useState(isClient ? me.clientId! : params.get("client") ?? s.clients[0].id);
  const client = s.clients.find((c) => c.id === clientId)!;
  const now = useMemo(() => new Date(), []);
  const m = useMemo(() => computeMetrics(s, now, { clientId }), [s, now, clientId]);
  const since = new Date(now.getTime() - WEEK).toISOString();
  const reqs = s.requisitions.filter((r) => r.clientId === clientId && (r.status === "Open" || r.status === "Intake" || r.status === "On hold" || (r.filledAt && r.filledAt >= since)));
  const visible = (appId: string) => {
    const a = s.applications.find((x) => x.id === appId);
    return a ? clientVisibleApp(s, a) : false;
  };
  const subsWeek = s.submissions.filter((x) => reqs.some((r) => r.id === x.requisitionId) && x.submittedAt >= since);
  const ivWeek = s.interviews.filter((iv) => reqs.some((r) => r.id === iv.requisitionId) && iv.status !== "Cancelled" && iv.start && iv.start >= since && iv.start <= new Date(now.getTime() + WEEK).toISOString());
  const sent = s.communications.filter((c) => c.template === "client-report" && c.clientId === clientId).slice(0, 5);
  const cols: Stage[] = ["Submitted", "Interview", "Offer", "Placed"];

  return (
    <div>
      <PageHeader
        eyebrow="Client reports"
        title={`Weekly update — ${client.name}`}
        description={`Week ending ${fmtDate(now.toISOString())}. Only candidates who've been submitted to the client — and agreed to be represented — ever appear in a client report.`}
        actions={
          <>
            {!isClient && (
              <Select value={clientId} onChange={(e) => setClientId(e.target.value)} className="w-56">
                {agencyClients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
            <Button variant="secondary" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>
              Print / PDF
            </Button>
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Open roles" value={reqs.filter((r) => r.status === "Open").length} icon={<FileText className="h-4 w-4" />} />
            <Stat label="Profiles sent this week" value={subsWeek.length} tone="violet" icon={<Send className="h-4 w-4" />} />
            <Stat label="Interviews (±7 days)" value={ivWeek.length} tone="amber" icon={<CalendarCheck2 className="h-4 w-4" />} />
            <Stat label="Avg. time to fill" value={m.timeToFill ? `${m.timeToFill}d` : "—"} tone="lime" icon={<Users className="h-4 w-4" />} />
          </div>

          <Card>
            <CardHeader title="Roles in progress" subtitle="Candidates the client has seen, by stage" />
            {reqs.length === 0 ? (
              <EmptyState title="No active roles this week" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y border-line-2 bg-paper text-left text-[0.7rem] font-bold tracking-wide text-ink-3 uppercase">
                      <th className="px-5 py-2">Role</th>
                      <th className="px-2 py-2">Status</th>
                      {cols.map((c) => (
                        <th key={c} className="px-2 py-2 text-center">
                          {c}
                        </th>
                      ))}
                      <th className="px-5 py-2 text-right">Open</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-2">
                    {reqs.map((r) => {
                      const apps = s.applications.filter((a) => a.requisitionId === r.id && visible(a.id));
                      return (
                        <tr key={r.id}>
                          <td className="px-5 py-2.5">
                            <p className="font-semibold text-ink">{r.title}</p>
                            <p className="text-[0.72rem] text-ink-3">{r.ref}</p>
                          </td>
                          <td className="px-2 py-2.5">
                            <StatusBadge status={r.status} />
                          </td>
                          {cols.map((c) => {
                            const n = apps.filter((a) => a.stage === c).length;
                            return (
                              <td key={c} className="px-2 py-2.5 text-center">
                                <span className="inline-grid h-7 min-w-7 place-items-center rounded-lg px-1.5 text-[0.8rem] font-bold tabular" style={n ? { background: STAGE_META[c].soft, color: STAGE_META[c].text } : { color: "var(--color-line)" }}>
                                  {n}
                                </span>
                              </td>
                            );
                          })}
                          <td className="px-5 py-2.5 text-right text-[0.8rem] text-ink-2 tabular">{r.openedAt ? `${daysOpen(r, now)}d` : "new"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Interviews this week" />
            {ivWeek.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-ink-3">No interviews in this window.</p>
            ) : (
              <ul className="divide-y divide-line-2 border-t border-line-2">
                {ivWeek.map((iv) => {
                  const c = s.candidates.find((x) => x.id === iv.candidateId)!;
                  return (
                    <li key={iv.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                      <span>
                        <b className="font-semibold text-ink">
                          {c.firstName} {c.lastName}
                        </b>{" "}
                        <span className="text-ink-3">· {s.requisitions.find((r) => r.id === iv.requisitionId)?.title}</span>
                      </span>
                      <span className="text-[0.78rem] text-ink-2">
                        {new Date(iv.start!).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {iv.status}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6 print:hidden">
          {!isClient && (
            <AssistantPanel>
              <Assistant agent="copilot" resetKey={clientId} title="Recruiter Copilot" subtitle={`Draft the weekly update for ${client.name} — you approve before it's sent`} className="h-[34rem]" opts={{ clientId, subject: `${client.name} weekly report` }} starters={["Draft this week's client update", "Summarise the risks on these roles", "Make the update shorter and more direct"]} />
            </AssistantPanel>
          )}
          <Card>
            <CardHeader title="Reports sent" />
            {sent.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-ink-3">No reports sent yet.</p>
            ) : (
              <ul className="divide-y divide-line-2 border-t border-line-2">
                {sent.map((c) => (
                  <li key={c.id} className="px-5 py-3">
                    <p className="flex items-center justify-between gap-2 text-sm">
                      <b className="truncate font-semibold text-ink">{c.subject}</b>
                      <span className="shrink-0 text-[0.72rem] text-ink-3">{relTime(c.createdAt)}</span>
                    </p>
                    <p className="mt-1 line-clamp-3 text-[0.78rem] whitespace-pre-line text-ink-2">{c.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
