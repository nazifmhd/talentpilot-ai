"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Eraser, Plus, ShieldAlert, Sparkles, Trash2, Wand2 } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { runAgent } from "@/lib/ai/client";
import { canonicalSkill, critId } from "@/lib/rules";
import { SAMPLE_BRIEF } from "@/lib/samples";
import type { AgentResponse } from "@/lib/ai/shared";
import type { JobCriterion, Priority, Requisition, WorkMode } from "@/lib/types";
import { addDays, isoDate } from "@/lib/util";
import { Guard } from "@/components/console-shell";
import { AiMeta, Thinking } from "@/components/assistant";
import { Badge, Button, Callout, Card, CardHeader, cx, done, EmptyState, Field, Input, PageHeader, Select, Textarea, toast } from "@/components/ui";

export default function NewJobPage() {
  return (
    <Guard perm="jobs.create" what="creating job orders">
      <NewJob />
    </Guard>
  );
}

function NewJob() {
  const s = useStore();
  const me = useMe()!;
  const router = useRouter();
  const isClient = me.role === "client";
  const [clientId, setClientId] = useState(isClient ? me.clientId! : s.clients.find((c) => c.status === "Active")!.id);
  const [brief, setBrief] = useState("");
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState<{ runId: string; response: AgentResponse } | null>(null);
  const [title, setTitle] = useState("");
  const [department, setDepartment] = useState("");
  const [location, setLocation] = useState("");
  const [workMode, setWorkMode] = useState<WorkMode>("Hybrid");
  const [employment, setEmployment] = useState<Requisition["employment"]>("Permanent");
  const [salaryMin, setSalaryMin] = useState("");
  const [salaryMax, setSalaryMax] = useState("");
  const [openings, setOpenings] = useState("1");
  const [priority, setPriority] = useState<Priority>("Normal");
  const [target, setTarget] = useState(isoDate(addDays(new Date(), 45)));
  const [criteria, setCriteria] = useState<JobCriterion[]>([]);
  const [newSkill, setNewSkill] = useState("");

  const structure = async () => {
    if (brief.trim().length < 40) return toast.error("Paste or write a little more of the brief first");
    setBusy(true);
    try {
      const res = await runAgent("brief", "Structure this brief into criteria", { brief, clientId, subject: "New job order" });
      setAi(res);
      const b = res.response.output.brief;
      if (b) {
        setTitle(b.title);
        setLocation(b.location);
        setWorkMode(b.workMode);
        if (b.salaryMin) setSalaryMin(String(b.salaryMin));
        if (b.salaryMax) setSalaryMax(String(b.salaryMax));
        setCriteria(b.criteria);
        if (!department) setDepartment(/payments/i.test(brief) ? "Payments Platform" : "");
      }
    } finally {
      setBusy(false);
    }
  };

  const patch = (id: string, p: Partial<JobCriterion>) => setCriteria(criteria.map((c) => (c.id === id ? { ...c, ...p } : c)));
  const addSkill = () => {
    const name = canonicalSkill(newSkill) ?? newSkill.trim();
    if (!name) return;
    setCriteria([...criteria, { id: critId("skill", name), label: name, type: "skill", must: false, weight: 2, skill: name }]);
    setNewSkill("");
  };

  const submit = () => {
    const r = attempt(() =>
      s.createRequisition({ clientId, title, department, location, workMode, employment, openings: Number(openings) || 1, salaryMin: Number(salaryMin) || 0, salaryMax: Number(salaryMax) || 0, priority, brief, criteria, targetFillDate: target, aiRunId: ai?.runId ?? null }),
    );
    if (done(r, isClient ? `Job order sent to ${s.settings.shortName} — your recruiter will confirm shortly` : "Job created and opened")) {
      if (ai) s.markRunTool(ai.runId, "create_requisition", "completed");
      router.push(`/console/jobs/${r.value}?tab=overview`);
    }
  };

  const removed = ai?.response.output.brief?.removed ?? [];

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader eyebrow={isClient ? "New job order" : "New job"} title="Describe the role" description="Paste the brief in your own words. The Role Brief Assistant structures it into explainable criteria — you review and adjust everything before it's saved." />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Card className="self-start">
          <CardHeader
            title="Brief"
            icon={<Wand2 className="h-4 w-4" />}
            action={
              <Button size="sm" variant="ghost" onClick={() => setBrief(SAMPLE_BRIEF)}>
                Fill example brief
              </Button>
            }
          />
          <div className="space-y-3 p-5 pt-1">
            {!isClient && (
              <Field label="Client">
                {(id) => (
                  <Select id={id} value={clientId} onChange={(e) => setClientId(e.target.value)}>
                    {s.clients
                      .filter((c) => c.status !== "On hold")
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.status === "Prospect" ? " (prospect)" : ""}
                        </option>
                      ))}
                  </Select>
                )}
              </Field>
            )}
            <Field label="What are you hiring for?" hint="Responsibilities, essentials vs nice-to-haves, salary, location and start date.">
              {(id) => <Textarea id={id} rows={14} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="We're hiring a…" />}
            </Field>
            <Button className="w-full" size="lg" icon={<Sparkles className="h-4 w-4" />} loading={busy} onClick={structure}>
              Structure with the Role Brief Assistant
            </Button>
            {busy && <Thinking text="Structuring the brief…" />}
          </div>
        </Card>

        <div className="space-y-4">
          {!ai ? (
            <Card>
              <EmptyState icon={<Sparkles className="h-5 w-5" />} title="Criteria will appear here" body="Each requirement becomes a weighted criterion — must-have or nice-to-have — that the match explainer uses to show its evidence." />
            </Card>
          ) : (
            <>
              {removed.length > 0 && (
                <Callout tone="rose" icon={<ShieldAlert className="h-4 w-4" />} title={`${removed.length} phrase${removed.length === 1 ? "" : "s"} left out of the criteria`}>
                  <ul className="mt-1 space-y-1">
                    {removed.map((x) => (
                      <li key={x.text}>
                        <span className="font-semibold text-ink line-through decoration-rose/60">“{x.text}”</span> — {x.reason}
                      </li>
                    ))}
                  </ul>
                </Callout>
              )}
              <Card>
                <CardHeader title="Role details" />
                <div className="grid gap-3 p-5 pt-1 sm:grid-cols-2">
                  <Field label="Job title" required>
                    {(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} />}
                  </Field>
                  <Field label="Team / department">{(id) => <Input id={id} value={department} onChange={(e) => setDepartment(e.target.value)} />}</Field>
                  <Field label="Location">{(id) => <Input id={id} value={location} onChange={(e) => setLocation(e.target.value)} />}</Field>
                  <Field label="Work mode">
                    {(id) => (
                      <Select id={id} value={workMode} onChange={(e) => setWorkMode(e.target.value as WorkMode)}>
                        <option>On-site</option>
                        <option>Hybrid</option>
                        <option>Remote</option>
                      </Select>
                    )}
                  </Field>
                  <Field label="Salary from (£)">{(id) => <Input id={id} inputMode="numeric" value={salaryMin} onChange={(e) => setSalaryMin(e.target.value.replace(/\D/g, ""))} />}</Field>
                  <Field label="Salary to (£)">{(id) => <Input id={id} inputMode="numeric" value={salaryMax} onChange={(e) => setSalaryMax(e.target.value.replace(/\D/g, ""))} />}</Field>
                  <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                    <Field label="Type">
                      {(id) => (
                        <Select id={id} value={employment} onChange={(e) => setEmployment(e.target.value as Requisition["employment"])}>
                          <option>Permanent</option>
                          <option>Contract</option>
                        </Select>
                      )}
                    </Field>
                    <Field label="Openings">{(id) => <Input id={id} inputMode="numeric" value={openings} onChange={(e) => setOpenings(e.target.value.replace(/\D/g, ""))} />}</Field>
                    <Field label="Priority">
                      {(id) => (
                        <Select id={id} value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                          {["Low", "Normal", "High", "Urgent"].map((p) => (
                            <option key={p}>{p}</option>
                          ))}
                        </Select>
                      )}
                    </Field>
                  </div>
                  <Field label="Target fill date">{(id) => <Input id={id} type="date" value={target} onChange={(e) => setTarget(e.target.value)} />}</Field>
                </div>
              </Card>

              <Card>
                <CardHeader title="Matching criteria" subtitle="Must-haves are checked first; weights set how much each criterion counts." action={<Badge tone="brand">{criteria.filter((c) => c.must).length} must-have</Badge>} />
                <ul className="divide-y divide-line-2 border-t border-line-2">
                  {criteria.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">{c.label}</p>
                        <p className="text-[0.7rem] text-ink-3 capitalize">{c.type.replace("_", " ")}</p>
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
                        <input type="range" min={1} max={5} value={c.weight} onChange={(e) => patch(c.id, { weight: Number(e.target.value) })} className="w-20 accent-[var(--color-brand)]" aria-label={`Weight for ${c.label}`} />
                        <span className="w-3 text-[0.75rem] font-bold tabular">{c.weight}</span>
                      </div>
                      <button onClick={() => setCriteria(criteria.filter((x) => x.id !== c.id))} className="rounded-lg p-1.5 text-ink-3 hover:bg-rose-soft hover:text-rose" aria-label={`Remove ${c.label}`}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="flex gap-2 border-t border-line-2 p-4">
                  <Input value={newSkill} onChange={(e) => setNewSkill(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addSkill()} placeholder="Add a skill, e.g. GraphQL" />
                  <Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={addSkill}>
                    Add
                  </Button>
                </div>
                <div className="border-t border-line-2 px-5 py-3">
                  <AiMeta response={ai.response} runId={ai.runId} />
                </div>
              </Card>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  variant="ghost"
                  icon={<Eraser className="h-4 w-4" />}
                  onClick={() => {
                    setAi(null);
                    setCriteria([]);
                  }}
                >
                  Start over
                </Button>
                <Button size="lg" icon={<ArrowRight className="h-4 w-4" />} onClick={submit}>
                  {isClient ? `Send job order to ${s.settings.shortName}` : "Create and open job"}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
