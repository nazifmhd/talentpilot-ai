"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, BookOpen, Bot, CalendarPlus, Check, ChevronDown, Hand, Mail, ShieldCheck, Sparkles, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { create } from "zustand";
import { AGENTS } from "@/lib/ai/agents";
import { runAgent, type AgentOpts } from "@/lib/ai/client";
import type { AgentResponse } from "@/lib/ai/shared";
import { attempt, useMe, useStore } from "@/lib/store";
import { pipelineAnalysis } from "@/lib/rules";
import { can } from "@/lib/rbac";
import type { AgentKey, AgentOutput } from "@/lib/types";
import { Badge, Button, cx, done, Input, Textarea } from "./ui";

/* Is the model configured on the server? (Fetched once.) */
const useAiStatus = create<{ live: boolean | null; load: () => void }>((set, get) => ({
  live: null,
  load: () => {
    if (get().live !== null) return;
    set({ live: false });
    fetch("/api/ai")
      .then((r) => r.json())
      .then((d: { live: boolean }) => set({ live: d.live }))
      .catch(() => set({ live: false }));
  },
}));

export function AiStatusBadge({ dark }: { dark?: boolean }) {
  const { live, load } = useAiStatus();
  useEffect(load, [load]);
  if (live === null) return null;
  return (
    <span className={cx("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[0.72rem] font-semibold ring-1 ring-inset", dark ? "bg-white/10 text-white/85 ring-white/15" : live ? "bg-lime-soft text-lime ring-lime/20" : "bg-slate-soft text-slate ring-slate/15")} title={live ? "AI assistants are online" : "AI assistants are answering from the rules engine"}>
      <span className={cx("h-1.5 w-1.5 rounded-full", live ? "dot-live bg-accent" : "bg-slate")} />
      {live ? "AI online" : "AI rules engine"}
    </span>
  );
}

export function AiMeta({ response, runId }: { response: AgentResponse; runId: string }) {
  const [trace, setTrace] = useState(false);
  const run = useStore((s) => s.aiRuns.find((r) => r.id === runId));
  const setFeedback = useStore((s) => s.setRunFeedback);
  const m = response.meta;
  const o = response.output;
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line-2 pt-2.5">
        <Badge tone={o.confidence === "high" ? "lime" : o.confidence === "medium" ? "amber" : "rose"}>{o.confidence === "high" ? "High" : o.confidence === "medium" ? "Medium" : "Low"} confidence</Badge>
        {m.mode === "live" ? <Badge tone="brand">AI · {(m.latencyMs / 1000).toFixed(1)} s</Badge> : <Badge tone="slate">Rules engine</Badge>}
        {run?.approval === "pending" && <Badge tone="violet">Awaiting approval</Badge>}
        {run?.approval === "approved" && <Badge tone="lime">Approved</Badge>}
        {run?.approval === "dismissed" && <Badge tone="neutral">Dismissed</Badge>}
        <div className="ml-auto flex items-center gap-1">
          <button onClick={() => setFeedback(runId, "up")} aria-label="Helpful" className={cx("rounded-md p-1.5 transition hover:bg-paper-2", run?.feedback === "up" ? "text-lime" : "text-ink-3")}>
            <ThumbsUp className="h-3.5 w-3.5" />
          </button>
          <button onClick={() => setFeedback(runId, "down")} aria-label="Not helpful" className={cx("rounded-md p-1.5 transition hover:bg-paper-2", run?.feedback === "down" ? "text-rose" : "text-ink-3")}>
            <ThumbsDown className="h-3.5 w-3.5" />
          </button>
          <button onClick={() => setTrace(!trace)} className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-[0.72rem] font-semibold text-ink-3 hover:bg-paper-2" aria-expanded={trace}>
            Trace <ChevronDown className={cx("h-3 w-3 transition", trace && "rotate-180")} />
          </button>
        </div>
      </div>
      {trace && (
        <dl className="animate-fade mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 rounded-lg bg-paper p-2.5 font-mono text-[0.7rem] text-ink-2">
          <dt className="text-ink-3">trace_id</dt>
          <dd className="truncate">{m.traceId}</dd>
          <dt className="text-ink-3">model</dt>
          <dd>{m.model}</dd>
          <dt className="text-ink-3">tools</dt>
          <dd className="truncate">{run?.tools.join(", ") || "—"}</dd>
          <dt className="text-ink-3">latency</dt>
          <dd>{m.latencyMs} ms</dd>
          <dt className="text-ink-3">tokens in / out</dt>
          <dd>
            {m.tokensIn} / {m.tokensOut}
          </dd>
          <dt className="text-ink-3">est. cost</dt>
          <dd>${m.costUsd.toFixed(4)}</dd>
          <dt className="text-ink-3">validation</dt>
          <dd>{m.validation}</dd>
          {m.reason && (
            <>
              <dt className="text-ink-3">note</dt>
              <dd>{m.reason}</dd>
            </>
          )}
        </dl>
      )}
    </>
  );
}

interface Turn {
  role: "user" | "assistant";
  text: string;
  response?: AgentResponse;
  runId?: string;
}

const BUSY: Record<AgentKey, string> = {
  intake: "Reading the CV…",
  brief: "Structuring the brief…",
  match: "Reviewing the evidence against each criterion…",
  interview: "Checking interviewer calendars…",
  copilot: "Reading the history…",
  pipeline: "Analysing stages, feedback and workload…",
};

export function Assistant({ agent, opts = {}, title, subtitle, starters, className, placeholder, compactIntro, resetKey }: { agent: AgentKey; opts?: Omit<AgentOpts, "viewer" | "history"> & { subject?: string }; title?: string; subtitle?: string; starters?: string[]; className?: string; placeholder?: string; compactIntro?: boolean; resetKey?: string }) {
  const def = AGENTS[agent];
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const viewer = useMe();

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [turns, busy]);
  useEffect(() => setTurns([]), [resetKey]);

  const ask = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    setQ("");
    setTurns((t) => [...t, { role: "user", text }]);
    setBusy(true);
    try {
      const { runId, response } = await runAgent(agent, text, { ...opts, viewer });
      setTurns((t) => [...t, { role: "assistant", text: response.output.answer, response, runId }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cx("flex min-h-0 flex-col", className)}>
      <div className="flex items-start justify-between gap-3 border-b border-line-2 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-nav text-accent shadow-card">
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-ink">{title ?? def.name}</p>
            <p className="truncate text-[0.74rem] text-ink-3">{subtitle ?? def.short}</p>
          </div>
        </div>
        <AiStatusBadge />
      </div>

      <div ref={scroller} className="scroll-thin min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-4">
        {turns.length === 0 && !busy && (
          <div className="animate-fade">
            {!compactIntro && (
              <div className="rounded-xl bg-paper p-3.5 text-[0.8rem] text-ink-2">
                <p className="flex items-center gap-1.5 font-semibold text-ink">
                  <ShieldCheck className="h-4 w-4 text-lime" /> What this assistant uses
                </p>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                  {def.data.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
                <p className="mt-1.5 text-ink-3">
                  Never: {def.never[0].charAt(0).toLowerCase() + def.never[0].slice(1)}. Hands off to: {def.handoff}.
                </p>
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {(starters ?? def.starters).map((s) => (
                <button key={s} onClick={() => ask(s)} className="rounded-full border border-line bg-white px-3 py-1.5 text-left text-[0.8rem] font-medium text-ink-2 transition hover:border-brand hover:text-brand">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((t, i) =>
          t.role === "user" ? (
            <div key={i} className="animate-rise flex justify-end">
              <p className="max-w-[85%] rounded-2xl rounded-br-md bg-nav px-3.5 py-2 text-sm text-white">{t.text}</p>
            </div>
          ) : (
            <AnswerCard key={i} response={t.response!} runId={t.runId!} agent={agent} opts={opts} />
          ),
        )}

        {busy && <Thinking text={BUSY[agent]} />}
      </div>

      <form
        className="border-t border-line-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(q);
        }}
      >
        <div className="relative">
          <Textarea
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void ask(q);
              }
            }}
            placeholder={placeholder ?? `Ask the ${def.name}…`}
            className="min-h-0 resize-none pr-12"
            rows={2}
            maxLength={1000}
            aria-label={`Ask the ${def.name}`}
          />
          <Button type="submit" size="icon" className="absolute right-2 bottom-2 h-8 w-8" disabled={!q.trim() || busy} aria-label="Send">
            <ArrowUp className="h-4 w-4" />
          </Button>
        </div>
        <p className="mt-1.5 text-[0.68rem] text-ink-3">AI explains, drafts and suggests. People make every hiring decision — nothing changes until you approve it.</p>
      </form>
    </div>
  );
}

export function Thinking({ text }: { text: string }) {
  return (
    <div className="animate-fade flex items-center gap-2.5 rounded-xl border border-line-2 bg-white p-3.5">
      <Bot className="h-4 w-4 text-brand" />
      <div className="flex-1 space-y-2">
        <p className="text-[0.78rem] font-semibold text-ink-3">{text}</p>
        <div className="skeleton h-2.5 w-4/5" />
        <div className="skeleton h-2.5 w-3/5" />
      </div>
    </div>
  );
}

export function AnswerCard({ response, runId, agent, opts }: { response: AgentResponse; runId: string; agent: AgentKey; opts?: AgentOpts }) {
  const o = response.output;
  return (
    <div className="animate-rise rounded-xl border border-line bg-white p-3.5 shadow-card">
      <div className="prose-answer text-sm leading-relaxed text-ink">
        {o.answer.split(/\n{2,}/).map((para, i) => (
          <Para key={i} text={para} />
        ))}
      </div>
      <AgentExtras agent={agent} output={o} runId={runId} opts={opts} />
      {o.handoff.needed && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber/25 bg-amber-soft/60 px-3 py-2 text-[0.8rem]">
          <Hand className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
          <p className="text-ink-2">
            <span className="font-semibold text-ink">Hand-off to {o.handoff.to}.</span> {o.handoff.reason}
          </p>
        </div>
      )}
      {o.citations.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {o.citations.map((c) => (
            <span key={c.id} className="inline-flex items-center gap-1 rounded-md bg-brand-tint px-2 py-1 text-[0.72rem] font-semibold text-brand-600 ring-1 ring-brand/10" title={c.id}>
              <BookOpen className="h-3 w-3" /> {c.title}
            </span>
          ))}
        </div>
      )}
      <AiMeta response={response} runId={runId} />
    </div>
  );
}

/** Action cards for each agent's structured output. Every action is a human decision. */
function AgentExtras({ agent, output, runId, opts }: { agent: AgentKey; output: AgentOutput; runId: string; opts?: AgentOpts }) {
  if (agent === "match" && output.match && (output.match.strengths.length || output.match.gaps.length || output.match.probes.length)) {
    const m = output.match;
    return (
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {m.strengths.length > 0 && <MiniList title="Evidence" tone="lime" items={m.strengths} />}
        {m.gaps.length > 0 && <MiniList title="Gaps" tone="amber" items={m.gaps} />}
        {m.probes.length > 0 && <MiniList title="Probe at interview" tone="brand" items={m.probes} className="sm:col-span-2" />}
      </div>
    );
  }
  if (agent === "pipeline" && output.recommendations?.length) return <PipelineRecs output={output} runId={runId} />;
  if (agent === "copilot" && output.draft) return <DraftCard output={output} runId={runId} clientId={opts?.clientId} candidateId={opts?.candidateId} />;
  if (agent === "interview" && output.invite) return <InviteCard output={output} runId={runId} opts={opts} />;
  return null;
}

function MiniList({ title, items, tone, className }: { title: string; items: string[]; tone: "lime" | "amber" | "brand"; className?: string }) {
  const map = { lime: "bg-lime-soft/60 text-lime", amber: "bg-amber-soft/60 text-amber", brand: "bg-brand-tint text-brand" };
  return (
    <div className={cx("rounded-lg p-3 text-[0.8rem]", map[tone].split(" ")[0], className)}>
      <p className={cx("font-bold", map[tone].split(" ")[1])}>{title}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-ink-2">
        {items.map((h) => (
          <li key={h}>{h}</li>
        ))}
      </ul>
    </div>
  );
}

function PipelineRecs({ output, runId }: { output: AgentOutput; runId: string }) {
  const s = useStore();
  const me = useMe();
  const run = s.aiRuns.find((r) => r.id === runId);
  const [applied, setApplied] = useState<Record<string, string>>({});
  const [dismissed, setDismissed] = useState<Record<string, boolean>>({});
  const live = pipelineAnalysis(s, new Date(), me?.role === "recruiter" ? { recruiterId: me.id } : undefined).actions;
  const canApprove = can(me, "ai.approve");
  return (
    <ol className="mt-3 space-y-2">
      {output.recommendations!.map((r, i) => {
        const action = live.find((a) => a.id === r.actionId);
        const state = applied[r.actionId] ?? (run?.tools.includes(`applied:${r.actionId}`) ? "Applied" : null);
        return (
          <li key={r.actionId} className={cx("rounded-lg border p-3 text-[0.8rem]", state ? "border-lime/30 bg-lime-soft/40" : dismissed[r.actionId] ? "border-line-2 opacity-60" : "border-brand/15 bg-brand-tint")}>
            <div className="flex items-start gap-2.5">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand text-[0.68rem] font-bold text-white">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink">{r.title}</p>
                <p className="mt-0.5 text-ink-2">{r.rationale}</p>
                {state ? (
                  <p className="mt-1.5 flex items-center gap-1 text-[0.75rem] font-semibold text-lime">
                    <Check className="h-3.5 w-3.5" /> {state}
                  </p>
                ) : dismissed[r.actionId] ? (
                  <p className="mt-1.5 text-[0.75rem] font-semibold text-ink-3">Dismissed</p>
                ) : !action ? (
                  <p className="mt-1.5 text-[0.75rem] font-semibold text-ink-3">No longer applicable — the situation has changed.</p>
                ) : canApprove ? (
                  <div className="mt-2 flex gap-2">
                    <Button
                      size="sm"
                      onClick={() => {
                        const res = attempt(() => s.applyPipelineAction(runId, action));
                        if (done(res, `${res.ok ? res.value : ""} — logged as an approved AI recommendation`) && res.ok) setApplied((x) => ({ ...x, [r.actionId]: res.value }));
                      }}
                    >
                      Approve &amp; apply
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<X className="h-3.5 w-3.5" />}
                      onClick={() => {
                        setDismissed((x) => ({ ...x, [r.actionId]: true }));
                        if (run?.approval === "pending" && output.recommendations!.every((x) => x.actionId === r.actionId || dismissed[x.actionId])) attempt(() => s.resolveRun(runId, "dismissed"));
                        s.log("ai.action_dismissed", "ai_run", r.title);
                      }}
                    >
                      Dismiss
                    </Button>
                  </div>
                ) : (
                  <p className="mt-1.5 text-[0.75rem] text-ink-3">A recruiter or director can approve this.</p>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function DraftCard({ output, runId, clientId, candidateId }: { output: AgentOutput; runId: string; clientId?: string; candidateId?: string }) {
  const s = useStore();
  const me = useMe();
  const run = s.aiRuns.find((r) => r.id === runId);
  const [subject, setSubject] = useState(output.draft!.subject);
  const [body, setBody] = useState(output.draft!.body);
  const sent = run?.tools.includes("send_message");
  const toClient = Boolean(clientId);
  const allowed = toClient ? can(me, "reports.client") && me?.role !== "client" : can(me, "candidates.edit");
  return (
    <div className="mt-3 rounded-lg border border-line bg-paper/70 p-3 text-[0.8rem]">
      <p className="flex items-center gap-1.5 font-bold text-ink">
        <Mail className="h-4 w-4 text-brand" /> Draft {toClient ? "client update" : "message"} <span className="font-normal text-ink-3">· to {output.draft!.to || "—"}</span>
      </p>
      <Input value={subject} onChange={(e) => setSubject(e.target.value)} className="mt-2 h-9 text-[0.8rem]" aria-label="Subject" disabled={sent} />
      <Textarea value={body} onChange={(e) => setBody(e.target.value)} className="mt-2 min-h-48 font-mono text-[0.76rem] leading-relaxed" aria-label="Message body" disabled={sent} />
      {sent ? (
        <p className="mt-2 flex items-center gap-1 text-[0.75rem] font-semibold text-lime">
          <Check className="h-3.5 w-3.5" /> Sent and logged in communications
        </p>
      ) : allowed ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            size="sm"
            icon={<Mail className="h-3.5 w-3.5" />}
            onClick={() => {
              const r = attempt(() => (toClient ? s.sendClientReport(clientId!, subject, body, runId) : s.sendCandidateMessage(candidateId!, subject, body)));
              if (done(r, toClient ? "Client update sent" : "Message sent")) s.markRunTool(runId, "send_message", "completed");
            }}
          >
            Approve &amp; send
          </Button>
          <span className="self-center text-[0.72rem] text-ink-3">Edit freely — you're the sender.</span>
        </div>
      ) : (
        <p className="mt-2 text-[0.75rem] text-ink-3">Your role can't send this message.</p>
      )}
    </div>
  );
}

function InviteCard({ output, runId, opts }: { output: AgentOutput; runId: string; opts?: AgentOpts }) {
  const s = useStore();
  const me = useMe();
  const run = s.aiRuns.find((r) => r.id === runId);
  const [subject, setSubject] = useState(output.invite!.subject);
  const [body, setBody] = useState(output.invite!.body);
  const created = run?.tools.includes("create_interview");
  const iv = opts?.interview;
  return (
    <div className="mt-3 rounded-lg border border-brand/20 bg-brand-tint p-3 text-[0.8rem]">
      <p className="flex items-center gap-1.5 font-bold text-ink">
        <CalendarPlus className="h-4 w-4 text-brand" /> Invitation draft · {output.invite!.slotIds.length} proposed time{output.invite!.slotIds.length === 1 ? "" : "s"}
      </p>
      <Input value={subject} onChange={(e) => setSubject(e.target.value)} className="mt-2 h-9 text-[0.8rem]" aria-label="Subject" disabled={created} />
      <Textarea value={body} onChange={(e) => setBody(e.target.value)} className="mt-2 min-h-52 text-[0.8rem] leading-relaxed" aria-label="Invitation body" disabled={created} />
      {created ? (
        <p className="mt-2 flex items-center gap-1 text-[0.75rem] font-semibold text-lime">
          <Check className="h-3.5 w-3.5" /> Sent — interview created and a coordination task added
        </p>
      ) : iv && can(me, "interviews.schedule") ? (
        <Button
          size="sm"
          className="mt-2"
          icon={<Mail className="h-3.5 w-3.5" />}
          onClick={() => {
            const r = attempt(() => s.createInterview({ applicationId: iv.applicationId, round: iv.round, format: iv.format as "Video", interviewerIds: iv.interviewerIds, durationMin: iv.durationMin, slotIds: output.invite!.slotIds, subject, body, aiRunId: runId }));
            if (done(r, "Invitation sent — the candidate can pick a time in their portal")) s.markRunTool(runId, "create_interview", "completed");
          }}
        >
          Approve &amp; send invitation
        </Button>
      ) : (
        <p className="mt-2 text-[0.75rem] text-ink-3">A recruiter can send this invitation.</p>
      )}
    </div>
  );
}

function Para({ text }: { text: string }) {
  const lines = text.split("\n");
  const bullets = lines.filter((l) => /^\s*[-•*]\s+/.test(l));
  if (bullets.length && bullets.length === lines.filter((l) => l.trim()).length)
    return (
      <ul className="list-disc space-y-0.5 pl-5">
        {bullets.map((b, i) => (
          <li key={i}>{b.replace(/^\s*[-•*]\s+/, "")}</li>
        ))}
      </ul>
    );
  if (bullets.length) {
    const head = lines.filter((l) => !/^\s*[-•*]\s+/.test(l)).join(" ");
    return (
      <>
        {head && <p>{head}</p>}
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          {bullets.map((b, i) => (
            <li key={i}>{b.replace(/^\s*[-•*]\s+/, "")}</li>
          ))}
        </ul>
      </>
    );
  }
  return <p className="whitespace-pre-line">{text}</p>;
}

export function AssistantPanel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("flex flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-card", className)}>{children}</div>;
}
