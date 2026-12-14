"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Plus, ShieldCheck, Upload, UsersRound, X } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { canonicalSkill, CITIES, consentFor, matchCandidate, SKILLS } from "@/lib/rules";
import type { Candidate } from "@/lib/types";
import { money, relTime } from "@/lib/util";
import { Guard } from "@/components/console-shell";
import { CandidateName, ScoreChip, SkillPills, StageBadge } from "@/components/recruit";
import { Badge, Button, Card, cx, done, EmptyState, Input, PageHeader, Select } from "@/components/ui";

export default function TalentPoolPage() {
  return (
    <Guard perm="talentpool.search" what="the talent pool">
      <Pool />
    </Guard>
  );
}

function Pool() {
  const s = useStore();
  const me = useMe()!;
  const [skills, setSkills] = useState<string[]>([]);
  const [skillInput, setSkillInput] = useState("");
  const [city, setCity] = useState("");
  const [avail, setAvail] = useState("");
  const [poolOnly, setPoolOnly] = useState(true);
  const [jobId, setJobId] = useState("");
  const job = s.requisitions.find((r) => r.id === jobId);
  const openJobs = s.requisitions.filter((r) => r.status === "Open");

  const results = useMemo(() => {
    const list = s.candidates
      .filter((c) => !c.deletedAt && c.availability !== "Placed")
      .filter((c) => !poolOnly || consentFor(s.consents, c.id, "Talent pool & future roles")?.status === "Granted")
      .filter((c) => !city || c.location === city || (c.willingToRelocate && city !== "Remote"))
      .filter((c) => !avail || c.availability === avail)
      .filter((c) => skills.every((k) => c.skills.some((x) => x.name === k)))
      .map((c) => ({ c, m: job ? matchCandidate(c, job) : null }));
    return list.sort((a, b) => (b.m ? Number(b.m.allMustMet) - Number(a.m!.allMustMet) || b.m.score - a.m!.score : 0) || (b.c.lastContactAt ?? "").localeCompare(a.c.lastContactAt ?? "")).slice(0, 60);
  }, [s.candidates, s.consents, poolOnly, city, avail, skills, job]);

  const addSkill = (raw: string) => {
    const k = canonicalSkill(raw) ?? SKILLS.find((x) => x.name.toLowerCase() === raw.trim().toLowerCase())?.name;
    if (k && !skills.includes(k)) setSkills([...skills, k]);
    setSkillInput("");
  };

  const inPipe = (c: Candidate) => (job ? s.applications.find((a) => a.candidateId === c.id && a.requisitionId === job.id) : undefined);

  return (
    <div>
      <PageHeader
        eyebrow="Talent pool"
        title="Find people you already know"
        description="Search candidates who've agreed to be considered for future roles. Rank them against an open job to see who to call first."
        actions={
          can(me, "candidates.create") && (
            <Link href="/console/candidates/import">
              <Button variant="secondary" icon={<Upload className="h-4 w-4" />}>
                Import CV
              </Button>
            </Link>
          )
        }
      />
      <Card className="mb-4 p-4">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,0.8fr))]">
          <div>
            <p className="mb-1.5 text-[0.75rem] font-semibold text-ink-2">Skills (all required)</p>
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-white px-2 py-1.5 focus-within:border-brand">
              {skills.map((k) => (
                <span key={k} className="inline-flex items-center gap-1 rounded-md bg-brand-soft px-1.5 py-0.5 text-[0.75rem] font-semibold text-brand">
                  {k}
                  <button onClick={() => setSkills(skills.filter((x) => x !== k))} aria-label={`Remove ${k}`}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <input list="skill-list" value={skillInput} onChange={(e) => setSkillInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addSkill(skillInput)} onBlur={() => skillInput && addSkill(skillInput)} placeholder={skills.length ? "" : "e.g. Kubernetes, SQL"} className="min-w-24 flex-1 bg-transparent py-0.5 text-sm outline-none" />
              <datalist id="skill-list">
                {SKILLS.map((k) => (
                  <option key={k.name} value={k.name} />
                ))}
              </datalist>
            </div>
          </div>
          <label className="text-[0.75rem] font-semibold text-ink-2">
            <span className="mb-1.5 block">Location</span>
            <Select value={city} onChange={(e) => setCity(e.target.value)}>
              <option value="">Anywhere</option>
              {CITIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </label>
          <label className="text-[0.75rem] font-semibold text-ink-2">
            <span className="mb-1.5 block">Availability</span>
            <Select value={avail} onChange={(e) => setAvail(e.target.value)}>
              <option value="">Any</option>
              <option>Actively looking</option>
              <option>Open to offers</option>
              <option>Not looking</option>
            </Select>
          </label>
          <label className="text-[0.75rem] font-semibold text-ink-2">
            <span className="mb-1.5 block">Rank against job</span>
            <Select value={jobId} onChange={(e) => setJobId(e.target.value)}>
              <option value="">No job</option>
              {openJobs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title} · {s.clients.find((c) => c.id === r.clientId)?.name}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <label className="mt-3 inline-flex items-center gap-2 text-[0.8rem] text-ink-2">
          <input type="checkbox" checked={poolOnly} onChange={(e) => setPoolOnly(e.target.checked)} className="accent-[var(--color-brand)]" />
          <ShieldCheck className="h-3.5 w-3.5 text-lime" /> Only candidates with talent-pool consent
        </label>
      </Card>

      <p className="mb-2 text-[0.8rem] text-ink-3">
        {results.length} candidate{results.length === 1 ? "" : "s"}
        {job ? ` ranked against ${job.title}` : ""}
      </p>
      {results.length === 0 ? (
        <Card>
          <EmptyState icon={<UsersRound className="h-5 w-5" />} title="No one matches every filter" body="Remove a skill or widen the location." />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {results.map(({ c, m }) => {
            const app = inPipe(c);
            return (
              <Card key={c.id} className="flex flex-col p-4">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/console/candidates?c=${c.id}`} className="min-w-0">
                    <CandidateName c={c} sub={`${c.headline} · ${c.location}`} />
                  </Link>
                  {m && <ScoreChip score={m.score} allMust={m.allMustMet} />}
                </div>
                <div className="mt-3">
                  <SkillPills c={c} n={5} />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[0.72rem] text-ink-3">
                  <Badge tone={c.availability === "Actively looking" ? "lime" : "neutral"}>{c.availability}</Badge>
                  <span>{money(c.salaryExpectation, "GBP")}</span>
                  <span>· {c.noticeWeeks}w notice</span>
                  <span>· contacted {c.lastContactAt ? relTime(c.lastContactAt) : "never"}</span>
                </div>
                {job && (
                  <div className={cx("mt-auto flex items-center justify-end gap-2 pt-3")}>
                    {app ? (
                      <StageBadge stage={app.stage} />
                    ) : (
                      can(me, "pipeline.add") && (
                        <Button size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => done(attempt(() => s.addToPipeline(c.id, job.id, "Talent pool")), `${c.firstName} added to ${job.title}`)}>
                          Add to job
                        </Button>
                      )
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
