// Recruitment KPIs, calculated deterministically from workspace records.

import type { CandidateSource, Stage, TalentState } from "./types";
import { feedbackOverdue, pipelineAnalysis, recruiterLoad, workloadBalance } from "./rules";
import { DAY, isoDate } from "./util";

const avg = (ns: number[]) => (ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : 0);
const r1 = (n: number) => Math.round(n * 10) / 10;

export function computeMetrics(s: TalentState, now = new Date(), scope?: { clientId?: string }) {
  const reqs = s.requisitions.filter((r) => !r.deletedAt && (!scope?.clientId || r.clientId === scope.clientId));
  const reqIds = new Set(reqs.map((r) => r.id));
  const apps = s.applications.filter((a) => reqIds.has(a.requisitionId));
  const open = reqs.filter((r) => r.status === "Open");
  const filled = reqs.filter((r) => r.status === "Filled" && r.openedAt && r.filledAt);
  const ev = s.events.filter((e) => reqIds.has(e.requisitionId));

  const timeToFill = r1(avg(filled.map((r) => (new Date(r.filledAt!).getTime() - new Date(r.openedAt!).getTime()) / DAY)));
  // Requisition opened → first candidate shortlisted (reached Screened with shortlist or Submitted)
  const shortlistDays = reqs
    .filter((r) => r.openedAt)
    .map((r) => {
      const first = ev.filter((e) => e.requisitionId === r.id && (e.to === "Submitted" || e.to === "Screened")).sort((a, b) => a.at.localeCompare(b.at))[0];
      return first ? (new Date(first.at).getTime() - new Date(r.openedAt!).getTime()) / DAY : null;
    })
    .filter((x): x is number => x !== null && x >= 0);
  const reqToShortlist = r1(avg(shortlistDays));

  const totalFields = s.cvs.reduce((a, c) => a + c.fieldsTotal, 0);
  const corrected = s.cvs.reduce((a, c) => a + c.fieldsCorrected, 0);
  const correctionRate = totalFields ? r1((corrected / totalFields) * 100) : 0;

  const reached = (st: Stage) => new Set(ev.filter((e) => e.to === st).map((e) => e.applicationId));
  const submitted = reached("Submitted");
  const interviewed = reached("Interview");
  const offered = reached("Offer");
  const placed = reached("Placed");
  const shortlistToInterview = submitted.size ? Math.round(([...submitted].filter((id) => interviewed.has(id)).length / submitted.size) * 100) : 0;

  const out = s.communications.filter((c) => c.direction === "Outbound" && c.candidateId);
  const inbound = s.communications.filter((c) => c.direction === "Inbound" && c.candidateId);
  const responseHrs: number[] = [];
  for (const i of inbound) {
    const prior = out.filter((o) => o.candidateId === i.candidateId && o.createdAt < i.createdAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (prior) responseHrs.push((new Date(i.createdAt).getTime() - new Date(prior.createdAt).getTime()) / 3_600_000);
  }
  const candidateResponseHrs = r1(avg(responseHrs.filter((h) => h < 24 * 14)));

  const load = recruiterLoad(s);
  const balance = workloadBalance(load);
  const analysis = pipelineAnalysis(s, now);
  const overdueFeedback = s.feedback.filter((f) => feedbackOverdue(f, now) && apps.some((a) => a.id === f.applicationId)).length;

  const placementsAll = s.placements.filter((p) => reqIds.has(p.requisitionId));
  const qStart = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
  const placementsQtd = placementsAll.filter((p) => new Date(p.placedAt) >= qStart);
  const revenueQtd = placementsQtd.reduce((a, p) => a + p.fee, 0);
  const revenue12m = placementsAll.filter((p) => new Date(p.placedAt) > new Date(now.getTime() - 365 * DAY)).reduce((a, p) => a + p.fee, 0);

  // Placement forecast: open offers weighted 60%, final-stage interviews 25%, at average fee
  const feeFor = (reqId: string, salary?: number) => {
    const r = reqs.find((x) => x.id === reqId);
    return r ? Math.round(((salary ?? (r.salaryMin + r.salaryMax) / 2) * r.feePct) / 100) : 0;
  };
  const openOffers = s.offers.filter((o) => (o.status === "Extended" || o.status === "Draft") && reqIds.has(o.requisitionId));
  const interviewing = apps.filter((a) => a.stage === "Interview");
  const forecast = Math.round(openOffers.reduce((a, o) => a + feeFor(o.requisitionId, o.baseSalary) * 0.6, 0) + interviewing.reduce((a, x) => a + feeFor(x.requisitionId) * 0.25, 0));
  const forecastPlacements = r1(openOffers.length * 0.6 + interviewing.length * 0.25);

  const stageCounts = (["Sourced", "Screened", "Submitted", "Interview", "Offer", "Placed"] as Stage[]).map((st) => ({ stage: st, count: apps.filter((a) => a.stage === st).length }));

  // Funnel based on stages ever reached
  const sourcedEver = new Set(ev.map((e) => e.applicationId));
  const screenedEver = reached("Screened");
  const funnel = [
    { label: "Sourced", value: sourcedEver.size },
    { label: "Screened", value: screenedEver.size },
    { label: "Submitted", value: submitted.size },
    { label: "Interviewed", value: interviewed.size },
    { label: "Offered", value: offered.size },
    { label: "Placed", value: placed.size },
  ];

  const sources = [...new Set(apps.map((a) => a.source))] as CandidateSource[];
  const sourceQuality = sources
    .map((src) => {
      const list = apps.filter((a) => a.source === src);
      const sub = list.filter((a) => submitted.has(a.id)).length;
      const iv = list.filter((a) => interviewed.has(a.id)).length;
      const pl = list.filter((a) => placed.has(a.id)).length;
      return { source: src, candidates: list.length, submitted: sub, interviewed: iv, placed: pl, interviewRate: sub ? Math.round((iv / sub) * 100) : 0, avgScore: Math.round(avg(list.map((a) => a.score ?? 0))) };
    })
    .sort((a, b) => b.placed - a.placed || b.interviewRate - a.interviewRate);

  const months: { label: string; key: string; revenue: number; placements: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const ps = placementsAll.filter((p) => p.placedAt.slice(0, 7) === key);
    months.push({ label: d.toLocaleDateString("en-GB", { month: "short" }), key, revenue: ps.reduce((a, p) => a + p.fee, 0), placements: ps.length });
  }

  const since30 = new Date(now.getTime() - 30 * DAY).toISOString();
  const activity = s.users
    .filter((u) => u.role === "recruiter")
    .map((u) => ({
      user: u,
      submissions: s.submissions.filter((x) => x.submittedBy === u.id && x.submittedAt >= since30).length,
      interviews: s.interviews.filter((x) => x.createdBy === u.id && x.createdAt >= since30).length,
      placements: s.placements.filter((x) => x.recruiterId === u.id && x.placedAt >= since30).length,
      revenue: s.placements.filter((x) => x.recruiterId === u.id && x.placedAt >= since30).reduce((a, p) => a + p.fee, 0),
      load: load.find((l) => l.user.id === u.id)!,
    }));

  const runs = s.aiRuns.filter((r) => r.approval === "approved" || r.approval === "dismissed");
  const aiAcceptancePct = runs.length ? Math.round((runs.filter((r) => r.approval === "approved").length / runs.length) * 100) : 0;

  const weekAgo = new Date(now.getTime() - 7 * DAY).toISOString();
  return {
    openReqs: open.length,
    intakeReqs: reqs.filter((r) => r.status === "Intake").length,
    activeCandidates: apps.filter((a) => ["Sourced", "Screened", "Submitted", "Interview", "Offer"].includes(a.stage)).length,
    submissionsWeek: s.submissions.filter((x) => reqIds.has(x.requisitionId) && x.submittedAt >= weekAgo).length,
    interviewsUpcoming: s.interviews.filter((iv) => reqIds.has(iv.requisitionId) && iv.status === "Scheduled" && iv.start && new Date(iv.start) > now).length,
    offersOut: openOffers.length,
    placementsQtd: placementsQtd.length,
    revenueQtd,
    revenue12m,
    forecast,
    forecastPlacements,
    timeToFill,
    reqToShortlist,
    correctionRate,
    shortlistToInterview,
    candidateResponseHrs,
    balance,
    load,
    overdueFeedback,
    analysis,
    stageCounts,
    funnel,
    sourceQuality,
    months,
    activity,
    aiAcceptancePct,
    velocity: analysis.byStage,
  };
}

export type Metrics = ReturnType<typeof computeMetrics>;

export function weekKey(d: Date) {
  return isoDate(d);
}
