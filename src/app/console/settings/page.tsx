"use client";

import { Fragment, useEffect, useState } from "react";
import { Activity, Check, Minus, Palette, RotateCcw, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can, MATRIX, PERM_GROUPS, ROLE_LABEL } from "@/lib/rbac";
import type { Role, Settings } from "@/lib/types";
import { Button, Callout, Card, CardHeader, cx, done, Field, Input, Modal, PageHeader, Table, Tabs, Td, Th } from "@/components/ui";
import { Guard } from "@/components/console-shell";

type Tab = "general" | "operations" | "roles" | "system";
const ROLES: Role[] = ["admin", "director", "recruiter", "sourcer", "client", "interviewer", "candidate"];

export default function SettingsPage() {
  return (
    <Guard perm="settings.manage" what="settings">
      <SettingsView />
    </Guard>
  );
}

function SettingsView() {
  const s = useStore();
  const me = useMe();
  const [tab, setTab] = useState<Tab>("general");
  const [draft, setDraft] = useState<Settings>(s.settings);
  const [restore, setRestore] = useState(false);
  useEffect(() => setDraft(s.settings), [s.settings]);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(s.settings);
  const save = () => done(attempt(() => s.updateSettings(draft)), "Settings saved");

  return (
    <>
      <PageHeader
        eyebrow="Governance"
        title="Settings"
        description={`Configuration for ${s.settings.organisation}.`}
        actions={dirty && <><Button variant="secondary" onClick={() => setDraft(s.settings)}>Discard</Button><Button onClick={save}>Save changes</Button></>}
      />
      <Tabs
        value={tab}
        onChange={setTab}
        className="mb-5"
        items={[
          { value: "general", label: "Organisation & branding" },
          { value: "operations", label: "Recruitment rules" },
          { value: "roles", label: "Roles & permissions" },
          { value: "system", label: "System" },
        ]}
      />

      {tab === "general" && (
        <Card className="max-w-3xl p-5">
          <CardHeader title="Organisation & branding" icon={<Palette className="h-4 w-4" />} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Organisation name">{(id) => <Input id={id} value={draft.organisation} onChange={(e) => set("organisation", e.target.value)} />}</Field>
            <Field label="Short name">{(id) => <Input id={id} value={draft.shortName} onChange={(e) => set("shortName", e.target.value)} />}</Field>
            <Field label="Product name">{(id) => <Input id={id} value={draft.productName} onChange={(e) => set("productName", e.target.value)} />}</Field>
            <div />
            <Field label="Primary colour">{(id) => <div className="flex gap-2"><input id={id} type="color" value={draft.primary} onChange={(e) => set("primary", e.target.value)} className="h-10 w-12 cursor-pointer rounded-lg border border-line" /><Input value={draft.primary} onChange={(e) => set("primary", e.target.value)} /></div>}</Field>
            <Field label="Accent colour">{(id) => <div className="flex gap-2"><input id={id} type="color" value={draft.accent} onChange={(e) => set("accent", e.target.value)} className="h-10 w-12 cursor-pointer rounded-lg border border-line" /><Input value={draft.accent} onChange={(e) => set("accent", e.target.value)} /></div>}</Field>
          </div>
          <div className="mt-4 space-y-2">
            <Toggle label="Show “by NEXVYRA” in the footer" checked={draft.poweredBy} onChange={(v) => set("poweredBy", v)} />
            <Toggle label="Show the guided tour button" checked={draft.tourEnabled} onChange={(v) => set("tourEnabled", v)} />
          </div>
        </Card>
      )}

      {tab === "operations" && (
        <div className="grid max-w-5xl gap-5 lg:grid-cols-2">
          <Card className="p-5">
            <CardHeader title="Commercial defaults & service levels" icon={<SlidersHorizontal className="h-4 w-4" />} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Default fee (%)" hint="Used for new clients; each client can override">{(id) => <Input id={id} type="number" min={5} max={40} value={draft.defaultFeePct} onChange={(e) => set("defaultFeePct", Number(e.target.value))} />}</Field>
              <Field label="Default guarantee (days)">{(id) => <Input id={id} type="number" min={0} max={365} value={draft.defaultGuaranteeDays} onChange={(e) => set("defaultGuaranteeDays", Number(e.target.value))} />}</Field>
              <Field label="Interview feedback due (hours)" hint="After the interview ends; overdue forms are chased">{(id) => <Input id={id} type="number" min={4} max={168} value={draft.feedbackSlaHours} onChange={(e) => set("feedbackSlaHours", Number(e.target.value))} />}</Field>
              <Field label="Stalled after (days)" hint="Candidates idle in a stage this long are flagged">{(id) => <Input id={id} type="number" min={2} max={30} value={draft.stalledDays} onChange={(e) => set("stalledDays", Number(e.target.value))} />}</Field>
            </div>
            <div className="mt-4">
              <Toggle label="Blind matching (hide names on match breakdowns)" checked={draft.blindMatching} onChange={(v) => set("blindMatching", v)} />
            </div>
          </Card>
          <Card className="p-5">
            <CardHeader title="Interview competencies" subtitle="Every interviewer rates each of these on the structured feedback form" />
            <ul className="space-y-1.5">
              {draft.competencies.map((c, i) => (
                <li key={i} className="flex items-center gap-2">
                  <Input value={c} onChange={(e) => set("competencies", draft.competencies.map((x, j) => (j === i ? e.target.value : x)))} />
                  <Button variant="ghost" size="sm" disabled={draft.competencies.length <= 3} onClick={() => set("competencies", draft.competencies.filter((_, j) => j !== i))} aria-label={`Remove ${c}`}>
                    <Minus className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
            <Button className="mt-2" variant="secondary" size="sm" disabled={draft.competencies.length >= 8} onClick={() => set("competencies", [...draft.competencies, "New competency"])}>
              Add competency
            </Button>
            <p className="mt-2 text-[0.72rem] text-ink-3">Between three and eight job-related competencies. Changes apply to feedback forms opened after saving.</p>
          </Card>
        </div>
      )}

      {tab === "roles" && (
        <Card>
          <CardHeader title="Role permissions" subtitle="Enforced on every action; blocked attempts are written to the audit log" icon={<ShieldCheck className="h-4 w-4" />} />
          <Table>
            <thead>
              <tr>
                <Th>Permission</Th>
                {ROLES.map((r) => <Th key={r} className="text-center text-[0.68rem]">{ROLE_LABEL[r]}</Th>)}
              </tr>
            </thead>
            <tbody>
              {PERM_GROUPS.map((g) => (
                <Fragment key={g.label}>
                  <tr className="bg-paper/70"><Td colSpan={ROLES.length + 1} className="text-[0.72rem] font-semibold uppercase tracking-wide text-ink-3">{g.label}</Td></tr>
                  {g.perms.map((p) => (
                    <tr key={p}>
                      <Td className="font-mono text-[0.74rem] text-ink-2">{p}</Td>
                      {ROLES.map((r) => (
                        <Td key={r} className="text-center">{MATRIX[p].includes(r) ? <Check className="mx-auto h-4 w-4 text-mint" /> : <Minus className="mx-auto h-3.5 w-3.5 text-line" />}</Td>
                      ))}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </Table>
          <p className="p-4 text-[0.72rem] text-ink-3">Hiring managers and interviewers only ever see their own company’s jobs and the candidates submitted to them. Candidates only see the candidate portal.</p>
        </Card>
      )}

      {tab === "system" && (
        <div className="grid max-w-5xl gap-5 lg:grid-cols-2">
          <SystemHealth />
          <Card className="p-5">
            <CardHeader title="Restore starting data" icon={<RotateCcw className="h-4 w-4" />} />
            <p className="text-[0.82rem] text-ink-2">Returns this workspace to its starting data set: clients, jobs, candidates, interviews, offers and history. Settings changes are also reverted. This can&apos;t be undone.</p>
            <Button className="mt-4" variant="danger" disabled={!can(me, "workspace.reset")} onClick={() => setRestore(true)}>Restore starting data</Button>
          </Card>
        </div>
      )}

      <Modal open={restore} onClose={() => setRestore(false)} title="Restore starting data?" size="sm" footer={<><Button variant="secondary" onClick={() => setRestore(false)}>Cancel</Button><Button variant="danger" onClick={() => { const r = attempt(() => s.reset()); if (done(r, "Starting data restored")) setRestore(false); }}>Restore</Button></>}>
        <Callout tone="amber">All changes made in this workspace will be replaced by the starting data.</Callout>
      </Modal>
    </>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between rounded-lg px-1 py-1.5 text-[0.85rem] text-ink-2">
      {label}
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className={cx("relative h-6 w-11 rounded-full transition", checked ? "bg-brand" : "bg-line")}>
        <span className={cx("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition", checked ? "left-[22px]" : "left-0.5")} />
      </button>
    </label>
  );
}

function SystemHealth() {
  const [h, setH] = useState<{ status: string; version: string; uptimeSeconds?: number; ai?: { configured: boolean } } | null>(null);
  const [ai, setAi] = useState<{ live: boolean; model: string } | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    fetch("/api/health").then((r) => r.json()).then(setH).catch(() => setErr(true));
    fetch("/api/ai").then((r) => r.json()).then(setAi).catch(() => setAi(null));
  }, []);
  const s = useStore();
  return (
    <Card className="p-5">
      <CardHeader title="Service status" icon={<Activity className="h-4 w-4" />} />
      <dl className="space-y-2.5 text-[0.82rem]">
        <Row k="Application" v={err ? "Unreachable" : h ? (h.status === "ok" ? "Operational" : h.status) : "Checking…"} good={h?.status === "ok"} />
        <Row k="Version" v={h?.version ?? "—"} />
        <Row k="AI service" v={ai ? (ai.live ? `Connected · ${ai.model}` : "Rules engine (AI service not configured)") : "Checking…"} good={ai?.live} />
        <Row k="Workspace" v={s.workspaceId.slice(0, 8)} />
        <Row k="Records" v={`${s.candidates.length} candidates · ${s.requisitions.length} jobs · ${s.clients.length} clients`} />
      </dl>
    </Card>
  );
}

function Row({ k, v, good }: { k: string; v: string; good?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line-2 pb-2 last:border-0">
      <dt className="text-ink-3">{k}</dt>
      <dd className={cx("text-right font-medium", good === undefined ? "text-ink" : good ? "text-mint" : "text-amber")}>{v}</dd>
    </div>
  );
}
