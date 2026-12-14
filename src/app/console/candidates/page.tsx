"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { Briefcase, FileText, Mail, MapPin, Phone, Plus, ShieldCheck, Upload, Users } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { canRepresent, consentFor, matchCandidate } from "@/lib/rules";
import type { Candidate, Consent } from "@/lib/types";
import { fmtDate, money, relTime } from "@/lib/util";
import { Guard } from "@/components/console-shell";
import { Assistant, AssistantPanel } from "@/components/assistant";
import { CandidateName, ConsentBadge, ScoreChip, SkillPills, StageBadge } from "@/components/recruit";
import { Avatar, Badge, Button, Card, CardHeader, cx, done, EmptyState, PageHeader, SearchInput, Select, Tabs } from "@/components/ui";

type Filter = "all" | "mine" | "active" | "consent";

export default function CandidatesPage() {
  return (
    <Guard perm="candidates.view" what="candidates">
      <Suspense>
        <Inbox />
      </Suspense>
    </Guard>
  );
}

function Inbox() {
  const s = useStore();
  const me = useMe()!;
  const params = useSearchParams();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const selected = params.get("c");
  const active = (c: Candidate) => s.applications.some((a) => a.candidateId === c.id && ["Sourced", "Screened", "Submitted", "Interview", "Offer"].includes(a.stage));
  const list = useMemo(
    () =>
      s.candidates
        .filter((c) => !c.deletedAt)
        .filter((c) => (filter === "mine" ? c.ownerId === me.id : filter === "active" ? active(c) : filter === "consent" ? !canRepresent(s.consents, c.id) : true))
        .filter((c) => !q.trim() || `${c.firstName} ${c.lastName} ${c.ref} ${c.email} ${c.headline} ${c.location} ${c.skills.map((k) => k.name).join(" ")}`.toLowerCase().includes(q.trim().toLowerCase()))
        .sort((a, b) => (b.lastContactAt ?? b.createdAt).localeCompare(a.lastContactAt ?? a.createdAt)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [s.candidates, s.applications, s.consents, filter, q, me.id],
  );
  const cand = s.candidates.find((c) => c.id === selected) ?? list[0];
  const pick = (id: string) => router.replace(`/console/candidates?c=${id}`, { scroll: false });

  return (
    <div>
      <PageHeader
        eyebrow="Candidates"
        title="Candidate inbox"
        description={`${s.candidates.length} candidates · ${s.candidates.filter((c) => c.availability === "Actively looking").length} actively looking`}
        actions={
          can(me, "candidates.create") && (
            <Link href="/console/candidates/import">
              <Button icon={<Upload className="h-4 w-4" />}>Import CV</Button>
            </Link>
          )
        }
      />
      <div className="grid gap-4 lg:grid-cols-[22rem_minmax(0,1fr)] 2xl:grid-cols-[24rem_minmax(0,1fr)]">
        <Card className="flex flex-col overflow-hidden lg:sticky lg:top-20 lg:h-[calc(100dvh-7rem)]">
          <div className="space-y-2.5 border-b border-line-2 p-3">
            <SearchInput value={q} onChange={setQ} placeholder="Name, skill, location…" />
            <Tabs
              value={filter}
              onChange={setFilter}
              items={[
                { value: "all", label: "All" },
                { value: "mine", label: "Mine" },
                { value: "active", label: "In process" },
                { value: "consent", label: "Consent" },
              ]}
            />
          </div>
          <ul className="scroll-thin flex-1 divide-y divide-line-2 overflow-y-auto">
            {list.length === 0 && <li className="p-6 text-center text-sm text-ink-3">No candidates match.</li>}
            {list.map((c) => {
              const apps = s.applications.filter((a) => a.candidateId === c.id && !["Rejected", "Withdrawn"].includes(a.stage));
              const ok = canRepresent(s.consents, c.id);
              return (
                <li key={c.id}>
                  <button onClick={() => pick(c.id)} className={cx("relative block w-full px-3.5 py-3 text-left transition hover:bg-paper", cand?.id === c.id && "bg-brand-tint before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-brand")}>
                    <div className="flex items-start gap-2.5">
                      <Avatar name={`${c.firstName} ${c.lastName}`} hue={c.hue} size={34} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-semibold text-ink">
                            {c.firstName} {c.lastName}
                          </p>
                          <span className="shrink-0 text-[0.66rem] text-ink-3">{relTime(c.lastContactAt ?? c.createdAt).replace(" ago", "")}</span>
                        </div>
                        <p className="truncate text-[0.75rem] text-ink-3">
                          {c.headline} · {c.location}
                        </p>
                        <div className="mt-1.5 flex items-center gap-1.5">
                          {apps[0] && <StageBadge stage={apps[0].stage} />}
                          {apps.length > 1 && <span className="text-[0.66rem] font-semibold text-ink-3">+{apps.length - 1}</span>}
                          {!ok && <span className="h-2 w-2 rounded-full bg-amber" title="No consent to represent" />}
                        </div>
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>
        {cand ? <Profile key={cand.id} c={cand} /> : <Card><EmptyState icon={<Users className="h-5 w-5" />} title="Choose a candidate" /></Card>}
      </div>
    </div>
  );
}

function Profile({ c }: { c: Candidate }) {
  const s = useStore();
  const me = useMe()!;
  const apps = s.applications.filter((a) => a.candidateId === c.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const cv = s.cvs.find((x) => x.candidateId === c.id);
  const comms = s.communications.filter((m) => m.candidateId === c.id).slice(0, 6);
  const owner = s.users.find((u) => u.id === c.ownerId);
  const [job, setJob] = useState("");
  const open = s.requisitions.filter((r) => r.status === "Open" && !apps.some((a) => a.requisitionId === r.id));
  const purposes: Consent["purpose"][] = ["Representation to clients", "Talent pool & future roles", "Marketing updates"];

  return (
    <div className="grid min-w-0 gap-4 2xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0 space-y-4">
        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <CandidateName c={c} sub={`${c.headline} · ${c.currentEmployer}`} size={52} />
            <div className="flex flex-wrap gap-1.5">
              <ConsentBadge candidateId={c.id} />
              <Badge tone={c.availability === "Actively looking" ? "lime" : c.availability === "Placed" ? "brand" : "neutral"}>{c.availability}</Badge>
            </div>
          </div>
          <div className="mt-4 grid gap-x-6 gap-y-2 text-[0.82rem] text-ink-2 sm:grid-cols-2 xl:grid-cols-3">
            <span className="inline-flex items-center gap-1.5">
              <Mail className="h-3.5 w-3.5 text-ink-3" /> {c.email}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Phone className="h-3.5 w-3.5 text-ink-3" /> {c.phone}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-ink-3" /> {c.location} · prefers {c.workPreference.toLowerCase()}
              {c.willingToRelocate ? " · will relocate" : ""}
            </span>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Fact label="Experience" value={`${c.yearsExperience} years`} />
            <Fact label="Salary expectation" value={money(c.salaryExpectation, "GBP")} />
            <Fact label="Notice" value={`${c.noticeWeeks} weeks`} />
            <Fact label="Owner" value={owner?.name ?? "—"} />
          </dl>
        </Card>

        <Card>
          <CardHeader title="Skills & evidence" subtitle="Years and the CV line each skill was found in" />
          <ul className="grid gap-x-6 px-5 pb-4 sm:grid-cols-2">
            {[...c.skills].sort((a, b) => b.years - a.years).map((k) => (
              <li key={k.name} className="border-b border-line-2 py-2 last:border-0">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-ink">{k.name}</span>
                  <span className="text-[0.75rem] font-bold text-ink-2 tabular">{k.years} yrs</span>
                </div>
                {k.evidence && <p className="truncate text-[0.72rem] text-ink-3">“{k.evidence}”</p>}
              </li>
            ))}
          </ul>
          {(c.certifications.length > 0 || c.education) && (
            <div className="flex flex-wrap gap-1.5 border-t border-line-2 px-5 py-3 text-[0.78rem]">
              {c.certifications.map((x) => (
                <Badge key={x} tone="violet">
                  {x}
                </Badge>
              ))}
              {c.education && <span className="text-ink-2">{c.education}</span>}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Applications"
            icon={<Briefcase className="h-4 w-4" />}
            action={
              can(me, "pipeline.add") &&
              open.length > 0 && (
                <div className="flex gap-1.5">
                  <Select value={job} onChange={(e) => setJob(e.target.value)} className="h-8 w-52 text-[0.78rem]">
                    <option value="">Add to a job…</option>
                    {open.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title} · {s.clients.find((x) => x.id === r.clientId)?.name}
                      </option>
                    ))}
                  </Select>
                  <Button
                    size="sm"
                    disabled={!job}
                    icon={<Plus className="h-3.5 w-3.5" />}
                    onClick={() => {
                      if (done(attempt(() => s.addToPipeline(c.id, job, "Candidate profile")), "Added to the pipeline")) setJob("");
                    }}
                  >
                    Add
                  </Button>
                </div>
              )
            }
          />
          {apps.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-ink-3">Not in any pipeline yet.</p>
          ) : (
            <ul className="divide-y divide-line-2 border-t border-line-2">
              {apps.map((a) => {
                const r = s.requisitions.find((x) => x.id === a.requisitionId)!;
                const m = matchCandidate(c, r);
                return (
                  <li key={a.id}>
                    <Link href={`/console/jobs/${r.id}?tab=pipeline`} className="flex items-center gap-3 px-5 py-2.5 transition hover:bg-paper">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-ink">{r.title}</span>
                        <span className="block truncate text-[0.74rem] text-ink-3">
                          {s.clients.find((x) => x.id === r.clientId)?.name} · {r.ref} · since {fmtDate(a.stageSince, { day: "numeric", month: "short" })}
                          {a.rejectReason ? ` · ${a.rejectReason}` : ""}
                        </span>
                      </span>
                      <ScoreChip score={m.score} size="sm" allMust={m.allMustMet} />
                      <StageBadge stage={a.stage} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader title="Consent" icon={<ShieldCheck className="h-4 w-4" />} />
            <ul className="space-y-2 px-5 pb-4">
              {purposes.map((p) => {
                const k = consentFor(s.consents, c.id, p);
                return (
                  <li key={p} className="flex items-center justify-between gap-2 text-[0.8rem]">
                    <span className="text-ink-2">{p}</span>
                    <Badge tone={k?.status === "Granted" ? "lime" : k?.status === "Withdrawn" ? "rose" : k ? "amber" : "neutral"}>{k ? k.status : "Not asked"}</Badge>
                  </li>
                );
              })}
            </ul>
            {can(me, "candidates.edit") && !canRepresent(s.consents, c.id) && (
              <div className="flex gap-2 border-t border-line-2 p-3">
                <Button size="sm" variant="secondary" onClick={() => done(attempt(() => s.requestConsent(c.id)), "Consent request sent")}>
                  Request consent
                </Button>
                <Button size="sm" variant="ghost" onClick={() => done(attempt(() => s.recordConsent(c.id, "Representation to clients", "Recruiter call (recorded)")), "Consent recorded from your call")}>
                  Record verbal consent
                </Button>
              </div>
            )}
          </Card>
          <Card>
            <CardHeader title="CV & messages" icon={<FileText className="h-4 w-4" />} />
            <div className="px-5 pb-4 text-[0.8rem]">
              {cv ? (
                <p className="text-ink-2">
                  <b className="text-ink">{cv.fileName}</b> · extracted by {cv.parsedBy === "ai" ? "CV Intake (AI)" : "rules engine"} · {cv.fieldsCorrected}/{cv.fieldsTotal} fields corrected
                </p>
              ) : (
                <p className="text-ink-3">No CV on file.</p>
              )}
              <ul className="mt-3 space-y-2">
                {comms.map((m) => (
                  <li key={m.id} className="rounded-lg bg-paper px-2.5 py-2">
                    <p className="flex items-center justify-between gap-2 text-[0.75rem]">
                      <b className="truncate font-semibold text-ink">{m.subject}</b>
                      <span className="shrink-0 text-ink-3">{relTime(m.createdAt)}</span>
                    </p>
                    <p className="line-clamp-2 text-[0.72rem] text-ink-3">
                      {m.direction === "Inbound" ? "↩ " : ""}
                      {m.body}
                    </p>
                  </li>
                ))}
                {comms.length === 0 && <li className="text-ink-3">No messages yet.</li>}
              </ul>
            </div>
          </Card>
        </div>
      </div>
      <div className="2xl:sticky 2xl:top-20 2xl:self-start">
        <AssistantPanel>
          <Assistant agent="copilot" resetKey={c.id} title="Recruiter Copilot" subtitle={`Summaries and drafts for ${c.firstName} — you send`} className="h-[36rem]" opts={{ candidateId: c.id, subject: `${c.firstName} ${c.lastName}` }} starters={["Summarise this candidate's history", "Draft a check-in message to the candidate", "What should I discuss on our next call?"]} />
        </AssistantPanel>
        <div className="mt-3">
          <SkillPills c={c} n={6} />
        </div>
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-paper px-3 py-2">
      <dt className="text-[0.68rem] font-semibold text-ink-3">{label}</dt>
      <dd className="mt-0.5 text-sm font-bold text-ink">{value}</dd>
    </div>
  );
}
