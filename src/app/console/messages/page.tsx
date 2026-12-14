"use client";

import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Mail, MessageSquare, Monitor, Send } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import type { Communication } from "@/lib/types";
import { fmtDateTime, relTime } from "@/lib/util";
import { Guard } from "@/components/console-shell";
import { Badge, Button, Card, cx, done, EmptyState, Field, Input, Modal, PageHeader, SearchInput, Select, Tabs, Textarea } from "@/components/ui";

type Filter = "all" | "candidates" | "clients" | "inbound";

export default function MessagesPage() {
  return (
    <Guard perm="comms.view" what="messages">
      <Messages />
    </Guard>
  );
}

function Messages() {
  const s = useStore();
  const me = useMe()!;
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Communication | null>(null);
  const [compose, setCompose] = useState(false);
  const list = s.communications
    .filter((c) => c.status !== "Draft")
    .filter((c) => (filter === "candidates" ? Boolean(c.candidateId) && !c.template?.startsWith("client") : filter === "clients" ? Boolean(c.clientId) && !c.candidateId : filter === "inbound" ? c.direction === "Inbound" : true))
    .filter((c) => !q.trim() || `${c.subject} ${c.body} ${c.to}`.toLowerCase().includes(q.trim().toLowerCase()))
    .slice(0, 150);
  const current = sel ?? list[0] ?? null;
  const icon = (c: Communication) => (c.channel === "SMS" ? <MessageSquare className="h-3.5 w-3.5" /> : c.channel === "Portal" ? <Monitor className="h-3.5 w-3.5" /> : <Mail className="h-3.5 w-3.5" />);
  const who = (c: Communication) => {
    const cand = s.candidates.find((x) => x.id === c.candidateId);
    const client = s.clients.find((x) => x.id === c.clientId);
    return cand ? `${cand.firstName} ${cand.lastName}` : client ? client.name : c.to;
  };

  return (
    <div>
      <PageHeader eyebrow="Messages" title="Messages" description="Every email, SMS and portal message to candidates and clients, sent by the team or by approved drafts." actions={can(me, "candidates.edit") && <Button icon={<Send className="h-4 w-4" />} onClick={() => setCompose(true)}>New message</Button>} />
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Tabs
          value={filter}
          onChange={setFilter}
          items={[
            { value: "all", label: "All" },
            { value: "candidates", label: "Candidates" },
            { value: "clients", label: "Clients" },
            { value: "inbound", label: "Replies" },
          ]}
        />
        <div className="w-full md:w-72">
          <SearchInput value={q} onChange={setQ} placeholder="Search messages…" />
        </div>
      </div>
      {list.length === 0 ? (
        <Card>
          <EmptyState icon={<Mail className="h-5 w-5" />} title="No messages" />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[24rem_minmax(0,1fr)]">
          <Card className="scroll-thin max-h-[70vh] divide-y divide-line-2 overflow-y-auto">
            {list.map((c) => (
              <button key={c.id} onClick={() => setSel(c)} className={cx("block w-full px-4 py-3 text-left transition hover:bg-paper", current?.id === c.id && "bg-brand-tint")}>
                <p className="flex items-center justify-between gap-2 text-[0.8rem]">
                  <span className="flex min-w-0 items-center gap-1.5 font-semibold text-ink">
                    {c.direction === "Inbound" ? <ArrowDownLeft className="h-3.5 w-3.5 shrink-0 text-lime" /> : <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-ink-3" />}
                    <span className="truncate">{who(c)}</span>
                  </span>
                  <span className="shrink-0 text-[0.7rem] text-ink-3">{relTime(c.createdAt)}</span>
                </p>
                <p className="mt-0.5 truncate text-[0.8rem] text-ink-2">{c.subject}</p>
                <p className="truncate text-[0.72rem] text-ink-3">{c.body}</p>
              </button>
            ))}
          </Card>
          {current && (
            <Card className="self-start p-6">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="neutral">
                  {icon(current)} {current.channel}
                </Badge>
                <Badge tone={current.direction === "Inbound" ? "lime" : "brand"}>{current.direction === "Inbound" ? "Received" : "Sent"}</Badge>
                {current.template && <Badge tone="slate">{current.template}</Badge>}
                <span className="ml-auto text-[0.75rem] text-ink-3">{fmtDateTime(current.createdAt)}</span>
              </div>
              <h2 className="font-display mt-4 text-[1.2rem] font-bold text-ink">{current.subject}</h2>
              <p className="mt-1 text-[0.8rem] text-ink-3">
                {current.direction === "Inbound" ? "From" : "To"} {who(current)} · {current.to} {current.by && `· by ${s.users.find((u) => u.id === current.by)?.name}`}
              </p>
              <p className="mt-5 text-sm leading-relaxed whitespace-pre-line text-ink-2">{current.body}</p>
            </Card>
          )}
        </div>
      )}
      {compose && <Compose onClose={() => setCompose(false)} />}
    </div>
  );
}

function Compose({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const [cid, setCid] = useState(s.candidates[0]?.id ?? "");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  return (
    <Modal
      open
      onClose={onClose}
      title="Message a candidate"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button icon={<Send className="h-4 w-4" />} onClick={() => done(attempt(() => s.sendCandidateMessage(cid, subject, body)), "Message sent") && onClose()}>
            Send
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Candidate">
          {(id) => (
            <Select id={id} value={cid} onChange={(e) => setCid(e.target.value)}>
              {[...s.candidates]
                .sort((a, b) => a.lastName.localeCompare(b.lastName))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.lastName}, {c.firstName} · {c.headline}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        <Field label="Subject">{(id) => <Input id={id} value={subject} onChange={(e) => setSubject(e.target.value)} />}</Field>
        <Field label="Message">{(id) => <Textarea id={id} rows={6} value={body} onChange={(e) => setBody(e.target.value)} />}</Field>
        <p className="text-[0.75rem] text-ink-3">Candidates who've withdrawn consent can't be messaged about roles. Tip: the Recruiter Copilot on a candidate's profile can draft this for you.</p>
      </div>
    </Modal>
  );
}
