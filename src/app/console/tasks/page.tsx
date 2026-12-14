"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Check, ListTodo, Plus, Sparkles } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import type { Priority, TaskKind } from "@/lib/types";
import { relTime } from "@/lib/util";
import { Guard } from "@/components/console-shell";
import { Avatar, Badge, Button, Card, cx, done, EmptyState, Field, Input, Modal, PageHeader, Select, Tabs } from "@/components/ui";

const KINDS: TaskKind[] = ["Schedule interview", "Chase feedback", "Candidate follow-up", "Client update", "Reference check", "Consent request", "Sourcing", "Onboarding"];
type View = "mine" | "team" | "done";

export default function TasksPage() {
  return (
    <Guard perm="tasks.view" what="tasks">
      <Tasks />
    </Guard>
  );
}

function Tasks() {
  const s = useStore();
  const me = useMe()!;
  const now = useMemo(() => new Date(), []);
  const [view, setView] = useState<View>("mine");
  const [kind, setKind] = useState("");
  const [adding, setAdding] = useState(false);
  const list = s.tasks
    .filter((t) => (view === "done" ? t.status === "Done" : t.status === "Open"))
    .filter((t) => (view === "mine" ? t.assigneeId === me.id : true))
    .filter((t) => !kind || t.kind === kind)
    .sort((a, b) => (view === "done" ? (b.completedAt ?? "").localeCompare(a.completedAt ?? "") : a.dueAt.localeCompare(b.dueAt)));
  const overdue = s.tasks.filter((t) => t.status === "Open" && t.assigneeId === me.id && new Date(t.dueAt) < now).length;

  return (
    <div>
      <PageHeader eyebrow="Tasks" title="Tasks" description={overdue ? `${overdue} of your tasks are overdue.` : "Follow-ups created by the workflow, by colleagues and by approved AI suggestions."} actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>New task</Button>} />
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Tabs
          value={view}
          onChange={setView}
          items={[
            { value: "mine", label: "My tasks", count: s.tasks.filter((t) => t.status === "Open" && t.assigneeId === me.id).length },
            { value: "team", label: "Whole team", count: s.tasks.filter((t) => t.status === "Open").length },
            { value: "done", label: "Completed" },
          ]}
        />
        <Select value={kind} onChange={(e) => setKind(e.target.value)} className="w-56">
          <option value="">All task types</option>
          {KINDS.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </Select>
      </div>
      {list.length === 0 ? (
        <Card>
          <EmptyState icon={<ListTodo className="h-5 w-5" />} title="Nothing here" body="You're all caught up." />
        </Card>
      ) : (
        <Card className="divide-y divide-line-2 overflow-hidden">
          {list.slice(0, 150).map((t) => {
            const late = t.status === "Open" && new Date(t.dueAt) < now;
            const who = s.users.find((u) => u.id === t.assigneeId);
            const c = s.candidates.find((x) => x.id === t.candidateId);
            const r = s.requisitions.find((x) => x.id === t.requisitionId);
            return (
              <div key={t.id} className="flex items-start gap-3 px-5 py-3">
                {t.status === "Open" ? (
                  <button onClick={() => done(attempt(() => s.completeTask(t.id)), "Task completed")} className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border border-line bg-white text-transparent transition hover:border-lime hover:text-lime" aria-label={`Complete ${t.title}`}>
                    <Check className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md bg-lime text-white">
                    <Check className="h-3.5 w-3.5" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className={cx("text-sm font-semibold", t.status === "Done" ? "text-ink-3 line-through" : "text-ink")}>{t.title}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.74rem] text-ink-3">
                    <span>{t.kind}</span>
                    {c && (
                      <Link href={`/console/candidates?c=${c.id}`} className="hover:text-brand">
                        · {c.firstName} {c.lastName}
                      </Link>
                    )}
                    {r && (
                      <Link href={`/console/jobs/${r.id}`} className="hover:text-brand">
                        · {r.title}
                      </Link>
                    )}
                    {t.source === "AI (approved)" && (
                      <span className="inline-flex items-center gap-0.5 text-brand">
                        · <Sparkles className="h-3 w-3" /> AI suggestion, approved
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {t.status === "Open" ? <span className={cx("text-[0.75rem]", late ? "font-bold text-rose" : "text-ink-3")}>{late ? `Overdue ${relTime(t.dueAt).replace(" ago", "")}` : `Due ${new Date(t.dueAt).toLocaleString("en-GB", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}`}</span> : <span className="text-[0.75rem] text-ink-3">Done {t.completedAt ? relTime(t.completedAt) : ""}</span>}
                  <span className="flex items-center gap-1.5">
                    {(t.priority === "Urgent" || t.priority === "High") && <Badge tone={t.priority === "Urgent" ? "rose" : "amber"}>{t.priority}</Badge>}
                    {view !== "mine" && who && <Avatar name={who.name} hue={who.hue} size={22} />}
                  </span>
                </div>
              </div>
            );
          })}
        </Card>
      )}
      {adding && <NewTask onClose={() => setAdding(false)} />}
    </div>
  );
}

function NewTask({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const me = useMe()!;
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<TaskKind>("Candidate follow-up");
  const [assignee, setAssignee] = useState(me.id);
  const [priority, setPriority] = useState<Priority>("Normal");
  const [due, setDue] = useState("24");
  const staff = s.users.filter((u) => ["director", "recruiter", "sourcer"].includes(u.role));
  return (
    <Modal
      open
      onClose={onClose}
      title="New task"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (!title.trim()) return;
              if (done(attempt(() => s.createTask({ kind, title: title.trim(), assigneeId: assignee, priority, source: "Staff", dueInHours: Number(due) })), "Task created")) onClose();
            }}
          >
            Create
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="What needs doing?">{(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Call Amara about the second interview" />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">
            {(id) => (
              <Select id={id} value={kind} onChange={(e) => setKind(e.target.value as TaskKind)}>
                {KINDS.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Assign to">
            {(id) => (
              <Select id={id} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                {staff.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Priority">
            {(id) => (
              <Select id={id} value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                {["Low", "Normal", "High", "Urgent"].map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Due in">
            {(id) => (
              <Select id={id} value={due} onChange={(e) => setDue(e.target.value)}>
                <option value="4">4 hours</option>
                <option value="24">1 day</option>
                <option value="72">3 days</option>
                <option value="168">1 week</option>
              </Select>
            )}
          </Field>
        </div>
      </div>
    </Modal>
  );
}
