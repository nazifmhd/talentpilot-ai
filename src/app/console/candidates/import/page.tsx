"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, FileText, GitMerge, Pencil, Plus, RotateCcw, ShieldCheck, Sparkles, Trash2, Upload, UserCheck } from "lucide-react";
import { DuplicateCandidateError, useMe, useStore } from "@/lib/store";
import { runAgent } from "@/lib/ai/client";
import { canonicalSkill, FIELD_LABEL, PROFILE_FIELDS, type ProfileField } from "@/lib/rules";
import { SAMPLE_CVS } from "@/lib/samples";
import type { AgentResponse } from "@/lib/ai/shared";
import type { Candidate, CandidateSource, Consent, ParsedProfile, WorkMode } from "@/lib/types";
import { Guard } from "@/components/console-shell";
import { AiMeta, Thinking } from "@/components/assistant";
import { CandidateName } from "@/components/recruit";
import { Badge, Button, Callout, Card, CardHeader, cx, EmptyState, Field, Input, PageHeader, Select, Textarea, toast } from "@/components/ui";

type Values = Record<ProfileField, string>;
type SkillRow = { name: string; years: number; evidence: string; confidence: number };

const SOURCES: CandidateSource[] = ["LinkedIn", "Job board", "Referral", "Agency website", "Direct application", "Event"];
const VIA: Consent["capturedVia"][] = ["Recruiter call (recorded)", "Email confirmation", "Application form"];

export default function ImportPage() {
  return (
    <Guard perm="candidates.create" what="importing candidates">
      <Import />
    </Guard>
  );
}

function toValues(p: ParsedProfile): Values {
  return {
    fullName: p.fullName.value,
    email: p.email.value,
    phone: p.phone.value,
    location: p.location.value,
    headline: p.headline.value,
    currentEmployer: p.currentEmployer.value,
    yearsExperience: String(p.yearsExperience.value || ""),
    certifications: p.certifications.value.join(", "),
    education: p.education.value,
    noticeWeeks: String(p.noticeWeeks.value || ""),
    salaryExpectation: String(p.salaryExpectation.value || ""),
    workPreference: p.workPreference.value,
  };
}

function Import() {
  const s = useStore();
  const me = useMe()!;
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("pasted-cv.txt");
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState<{ runId: string; response: AgentResponse } | null>(null);
  const [orig, setOrig] = useState<Values | null>(null);
  const [vals, setVals] = useState<Values | null>(null);
  const [skills, setSkills] = useState<SkillRow[]>([]);
  const [newSkill, setNewSkill] = useState("");
  const [source, setSource] = useState<CandidateSource>("LinkedIn");
  const [represent, setRepresent] = useState(true);
  const [pool, setPool] = useState(true);
  const [via, setVia] = useState<Consent["capturedVia"]>("Recruiter call (recorded)");
  const primary = s.requisitions.find((r) => r.scenario === "primary" && r.status === "Open");
  const openJobs = s.requisitions.filter((r) => r.status === "Open").sort((a, b) => (a.id === primary?.id ? -1 : b.id === primary?.id ? 1 : a.title.localeCompare(b.title)));
  const [job, setJob] = useState<string>(primary?.id ?? "");
  const [dup, setDup] = useState<Candidate | null>(null);
  const [imported, setImported] = useState<{ id: string; name: string; merged: boolean; corrected: number }[]>([]);

  const conf = ai?.response.output.profile;
  const confidence = (f: ProfileField) => (conf ? (conf[f] as { confidence: number }).confidence : 1);
  const corrected = vals && orig ? PROFILE_FIELDS.filter((f) => vals[f].trim() !== orig[f].trim()) : [];
  const low = PROFILE_FIELDS.filter((f) => confidence(f) < 0.75);

  const load = (t: string, name: string) => {
    setText(t);
    setFileName(name);
    reset(false);
  };
  const reset = (clearText = true) => {
    if (clearText) {
      setText("");
      setFileName("pasted-cv.txt");
    }
    setAi(null);
    setVals(null);
    setOrig(null);
    setSkills([]);
    setDup(null);
  };

  const extract = async () => {
    if (text.trim().length < 80) return toast.error("Upload, paste or choose a CV first");
    setBusy(true);
    try {
      const res = await runAgent("intake", "Extract this CV", { cvText: text, fileName, subject: fileName });
      setAi(res);
      const p = res.response.output.profile;
      if (p) {
        const v = toValues(p);
        setVals(v);
        setOrig(v);
        setSkills(p.skills.map((k) => ({ ...k })));
      }
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (!/\.(txt|md)$/i.test(f.name) && f.type !== "text/plain") return toast.error("Upload a plain-text CV (.txt). For PDFs or Word files, paste the text.");
    if (f.size > 200_000) return toast.error("That file is too large for a CV");
    load(await f.text(), f.name);
  };

  const save = (mergeIntoId?: string) => {
    if (!vals) return;
    const [firstName, ...rest] = vals.fullName.trim().split(/\s+/);
    const input = {
      firstName: firstName ?? "",
      lastName: rest.join(" "),
      email: vals.email.trim(),
      phone: vals.phone.trim(),
      location: vals.location.trim(),
      headline: vals.headline.trim(),
      currentEmployer: vals.currentEmployer.trim(),
      yearsExperience: Number(vals.yearsExperience) || 0,
      skills: skills.map(({ name, years, evidence }) => ({ name, years, evidence })),
      certifications: vals.certifications.split(",").map((x) => x.trim()).filter(Boolean),
      education: vals.education.trim(),
      workPreference: (["On-site", "Hybrid", "Remote"].includes(vals.workPreference) ? vals.workPreference : "Hybrid") as WorkMode,
      willingToRelocate: /relocat/i.test(text),
      salaryExpectation: Number(vals.salaryExpectation) || 0,
      noticeWeeks: Number(vals.noticeWeeks) || 0,
      source,
      cv: { fileName, text, parsedBy: ai?.response.meta.mode === "live" ? ("ai" as const) : ("rules" as const), fieldsTotal: PROFILE_FIELDS.length, fieldsCorrected: corrected.length },
      consent: { representation: represent, talentPool: pool, via },
      requisitionId: job || null,
    };
    try {
      const id = s.importCandidate(input, mergeIntoId);
      if (ai) s.markRunTool(ai.runId, mergeIntoId ? "merge_candidate" : "create_candidate", "completed");
      setImported([{ id, name: vals.fullName, merged: Boolean(mergeIntoId), corrected: corrected.length }, ...imported]);
      toast.success(mergeIntoId ? "Existing profile updated from the new CV" : `${vals.fullName} added${job ? " to the job" : ""}`);
      reset();
    } catch (e) {
      if (e instanceof DuplicateCandidateError) {
        setDup(e.existing);
        return;
      }
      toast.error(e instanceof Error && !/Permission denied/.test(e.message) ? e.message : "You don't have permission to do that. The action was blocked and logged.");
    }
  };

  return (
    <div className="mx-auto max-w-7xl">
      <Link href="/console/candidates" className="mb-3 inline-flex items-center gap-1 text-[0.8rem] font-semibold text-ink-3 hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> Candidates
      </Link>
      <PageHeader eyebrow="CV intake" title="Import a CV" description="The CV Intake agent extracts a structured profile with a confidence score for every field. Check the highlighted fields, correct anything wrong, record consent — then save." />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <div className="space-y-4">
          <Card>
            <CardHeader title="1 · CV document" icon={<FileText className="h-4 w-4" />} action={text ? <Badge tone="neutral">{fileName}</Badge> : undefined} />
            <div className="space-y-3 p-5 pt-1">
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  onFile(e.dataTransfer.files[0]);
                }}
                onClick={() => fileRef.current?.click()}
                className="flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border-2 border-dashed border-line bg-paper/60 px-4 py-6 text-center transition hover:border-brand/40 hover:bg-brand-tint/50"
              >
                <Upload className="h-5 w-5 text-brand" />
                <p className="text-sm font-semibold text-ink">Drop a .txt CV or click to upload</p>
                <p className="text-[0.75rem] text-ink-3">For PDF or Word files, paste the text below</p>
                <input ref={fileRef} type="file" accept=".txt,.md,text/plain" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
              </div>
              <div>
                <p className="mb-1.5 text-[0.72rem] font-bold tracking-[0.1em] text-ink-3 uppercase">Sample CVs</p>
                <div className="grid gap-1.5">
                  {SAMPLE_CVS.map((cv) => (
                    <button key={cv.key} onClick={() => load(cv.text, cv.fileName)} className={cx("flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-[0.8rem] transition", fileName === cv.fileName ? "border-brand/40 bg-brand-tint" : "border-line-2 hover:border-brand/30")}>
                      <FileText className="h-3.5 w-3.5 shrink-0 text-ink-3" />
                      <span className="min-w-0 flex-1 truncate font-medium text-ink">{cv.label}</span>
                      {imported.some((x) => x.name.startsWith(cv.label.split(" — ")[0])) && <Check className="h-3.5 w-3.5 text-lime" />}
                    </button>
                  ))}
                </div>
              </div>
              <Field label="CV text">{(id) => <Textarea id={id} rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the CV here…" className="font-mono text-[0.75rem]" />}</Field>
              <Button className="w-full" size="lg" loading={busy} icon={<Sparkles className="h-4 w-4" />} onClick={extract}>
                Extract with CV Intake
              </Button>
              {busy && <Thinking text="Reading the CV and checking each field against the text…" />}
            </div>
          </Card>

          {imported.length > 0 && (
            <Card>
              <CardHeader title="Imported this session" />
              <ul className="divide-y divide-line-2 border-t border-line-2">
                {imported.map((x) => {
                  const c = s.candidates.find((k) => k.id === x.id);
                  return (
                    <li key={x.id + x.merged} className="flex items-center gap-3 px-5 py-2.5">
                      {c && <CandidateName c={c} sub={x.merged ? "Existing profile updated" : `${x.corrected} field${x.corrected === 1 ? "" : "s"} corrected`} size={28} />}
                      <Link href={`/console/candidates?c=${x.id}`} className="ml-auto text-[0.78rem] font-semibold text-brand hover:underline">
                        Open
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          {!vals ? (
            <Card>
              <EmptyState icon={<Sparkles className="h-5 w-5" />} title="The extracted profile appears here" body="Every value comes with a confidence score and the CV snippet it came from. Nothing is saved until you confirm it." />
            </Card>
          ) : (
            <>
              {dup && (
                <Callout tone="amber" icon={<GitMerge className="h-4 w-4" />} title="This candidate is already in your database">
                  <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-white/70 p-2.5">
                    <CandidateName c={dup} sub={`${dup.ref} · ${dup.email} · added ${new Date(dup.createdAt).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}`} size={30} />
                  </div>
                  <p className="mt-2">Matched on {dup.email.toLowerCase() === vals.email.trim().toLowerCase() ? "email address" : dup.phone.replace(/\D/g, "").slice(-9) === vals.phone.replace(/\D/g, "").slice(-9) ? "phone number" : "name"}. Update the existing profile with the new CV instead of creating a duplicate.</p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <Button size="sm" icon={<UserCheck className="h-3.5 w-3.5" />} onClick={() => save(dup.id)}>
                      Update existing profile
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => reset()}>
                      Discard import
                    </Button>
                  </div>
                </Callout>
              )}

              <Card>
                <CardHeader
                  title="2 · Review the extraction"
                  subtitle={low.length ? `${low.length} field${low.length === 1 ? "" : "s"} below 75% confidence — please check` : "All fields extracted with good confidence"}
                  action={<Badge tone={corrected.length ? "amber" : "lime"}>{corrected.length} corrected</Badge>}
                />
                <div className="grid gap-x-4 gap-y-3 p-5 pt-1 sm:grid-cols-2">
                  {PROFILE_FIELDS.map((f) => {
                    const c = confidence(f);
                    const edited = vals[f].trim() !== orig![f].trim();
                    return (
                      <div key={f} className={cx(f === "headline" || f === "education" || f === "certifications" ? "sm:col-span-2" : "")}>
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <label htmlFor={`f-${f}`} className="text-[0.78rem] font-semibold text-ink-2">
                            {FIELD_LABEL[f]}
                          </label>
                          <span className="flex items-center gap-1">
                            {edited && (
                              <span className="inline-flex items-center gap-0.5 text-[0.66rem] font-bold text-brand">
                                <Pencil className="h-2.5 w-2.5" /> corrected
                              </span>
                            )}
                            <ConfidenceDot value={c} />
                          </span>
                        </div>
                        {f === "workPreference" ? (
                          <Select id={`f-${f}`} value={vals[f]} onChange={(e) => setVals({ ...vals, [f]: e.target.value })} className={cx(c < 0.75 && !edited && "border-amber/60 bg-amber-soft/30")}>
                            <option>On-site</option>
                            <option>Hybrid</option>
                            <option>Remote</option>
                          </Select>
                        ) : (
                          <Input id={`f-${f}`} value={vals[f]} onChange={(e) => setVals({ ...vals, [f]: e.target.value })} className={cx(c < 0.75 && !edited && "border-amber/60 bg-amber-soft/30")} />
                        )}
                      </div>
                    );
                  })}
                </div>
              </Card>

              <Card>
                <CardHeader title="Skills" subtitle="Each skill is tied to the line of the CV it was found in" action={<Badge tone="brand">{skills.length}</Badge>} />
                <ul className="divide-y divide-line-2 border-t border-line-2">
                  {skills.map((k, i) => (
                    <li key={k.name} className="flex items-center gap-3 px-5 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-ink">{k.name}</p>
                        <p className="truncate text-[0.72rem] text-ink-3">{k.evidence ? `“${k.evidence}”` : "Added by recruiter"}</p>
                      </div>
                      <ConfidenceDot value={k.confidence} />
                      <div className="flex items-center gap-1">
                        <Input value={String(k.years)} onChange={(e) => setSkills(skills.map((x, j) => (j === i ? { ...x, years: Number(e.target.value.replace(/\D/g, "")) || 0 } : x)))} className="h-8 w-14 text-center" aria-label={`Years of ${k.name}`} />
                        <span className="text-[0.7rem] text-ink-3">yrs</span>
                      </div>
                      <button onClick={() => setSkills(skills.filter((_, j) => j !== i))} className="rounded-lg p-1.5 text-ink-3 hover:bg-rose-soft hover:text-rose" aria-label={`Remove ${k.name}`}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="flex gap-2 border-t border-line-2 p-3">
                  <Input value={newSkill} onChange={(e) => setNewSkill(e.target.value)} placeholder="Add a skill the CV mentions" />
                  <Button
                    variant="secondary"
                    icon={<Plus className="h-4 w-4" />}
                    onClick={() => {
                      const name = canonicalSkill(newSkill) ?? newSkill.trim();
                      if (!name || skills.some((x) => x.name === name)) return;
                      setSkills([...skills, { name, years: 1, evidence: "", confidence: 1 }]);
                      setNewSkill("");
                    }}
                  >
                    Add
                  </Button>
                </div>
                {ai && (
                  <div className="border-t border-line-2 px-5 py-3">
                    <AiMeta response={ai.response} runId={ai.runId} />
                  </div>
                )}
              </Card>

              <Card>
                <CardHeader title="3 · Consent & routing" icon={<ShieldCheck className="h-4 w-4" />} />
                <div className="space-y-3 p-5 pt-1">
                  <label className="flex items-start gap-2.5 rounded-xl border border-line-2 p-3">
                    <input type="checkbox" checked={represent} onChange={(e) => setRepresent(e.target.checked)} className="mt-0.5 accent-[var(--color-brand)]" />
                    <span className="text-sm">
                      <b className="font-semibold text-ink">Candidate agreed to be represented to clients</b>
                      <span className="block text-[0.75rem] text-ink-3">Required before any profile is submitted. Without it a consent request is sent and submission is blocked.</span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 rounded-xl border border-line-2 p-3">
                    <input type="checkbox" checked={pool} onChange={(e) => setPool(e.target.checked)} className="mt-0.5 accent-[var(--color-brand)]" />
                    <span className="text-sm">
                      <b className="font-semibold text-ink">Keep in the talent pool for future roles</b>
                      <span className="block text-[0.75rem] text-ink-3">Retained for two years unless withdrawn.</span>
                    </span>
                  </label>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Consent captured via">
                      {(id) => (
                        <Select id={id} value={via} onChange={(e) => setVia(e.target.value as Consent["capturedVia"])}>
                          {VIA.map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </Select>
                      )}
                    </Field>
                    <Field label="Source">
                      {(id) => (
                        <Select id={id} value={source} onChange={(e) => setSource(e.target.value as CandidateSource)}>
                          {SOURCES.map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </Select>
                      )}
                    </Field>
                    <Field label="Add to job">
                      {(id) => (
                        <Select id={id} value={job} onChange={(e) => setJob(e.target.value)}>
                          <option value="">Don't add to a job</option>
                          {openJobs.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.title} · {s.clients.find((c) => c.id === r.clientId)?.name}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                  </div>
                  {!represent && (
                    <p className="flex items-center gap-1.5 text-[0.78rem] text-amber">
                      <AlertTriangle className="h-3.5 w-3.5" /> This candidate can be screened but not submitted until they consent.
                    </p>
                  )}
                </div>
              </Card>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button variant="ghost" icon={<RotateCcw className="h-4 w-4" />} onClick={() => reset()}>
                  Start over
                </Button>
                <Button size="lg" icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => save()} disabled={Boolean(dup)}>
                  Save candidate{job ? " & add to job" : ""}
                </Button>
              </div>
              <p className="text-right text-[0.72rem] text-ink-3">Saved by {me.name}. Corrections are counted toward the CV correction rate.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ConfidenceDot({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  const tone = value >= 0.9 ? "bg-lime-soft text-lime" : value >= 0.75 ? "bg-brand-soft text-brand" : "bg-amber-soft text-amber";
  return <span className={cx("rounded-md px-1.5 py-0.5 text-[0.64rem] font-bold tabular", tone)} title="Extraction confidence">{pct}%</span>;
}
