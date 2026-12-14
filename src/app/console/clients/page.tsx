"use client";

import Link from "next/link";
import { useState } from "react";
import { Building2, Mail, Pencil, Phone } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import type { Client } from "@/lib/types";
import { money } from "@/lib/util";
import { Guard } from "@/components/console-shell";
import { Avatar, Badge, Button, Card, done, Field, Input, Modal, PageHeader, SearchInput, Select, StatusBadge } from "@/components/ui";

export default function ClientsPage() {
  return (
    <Guard perm="clients.view" what="clients and commercial terms">
      <Clients />
    </Guard>
  );
}

function Clients() {
  const s = useStore();
  const me = useMe()!;
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Client | null>(null);
  const list = s.clients.filter((c) => !q.trim() || `${c.name} ${c.industry} ${c.city}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div>
      <PageHeader eyebrow="Client CRM" title="Clients" description="Accounts, contacts, commercial terms and how each relationship is performing." actions={<div className="w-72"><SearchInput value={q} onChange={setQ} placeholder="Search clients…" /></div>} />
      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {list.map((c) => {
          const reqs = s.requisitions.filter((r) => r.clientId === c.id);
          const open = reqs.filter((r) => r.status === "Open" || r.status === "Intake").length;
          const pls = s.placements.filter((p) => p.clientId === c.id);
          const fees = pls.reduce((a, p) => a + p.fee, 0);
          const subs = s.submissions.filter((x) => reqs.some((r) => r.id === x.requisitionId));
          const reviewed = subs.filter((x) => x.clientDecision !== "Pending");
          const rate = reviewed.length ? Math.round((reviewed.filter((x) => x.clientDecision === "Interview requested").length / reviewed.length) * 100) : 0;
          const owner = s.users.find((u) => u.id === c.ownerId);
          const contacts = s.contacts.filter((k) => k.clientId === c.id);
          return (
            <Card key={c.id} className="flex flex-col p-5">
              <div className="flex items-start gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-[0.8rem] font-extrabold text-white" style={{ background: `hsl(${c.hue} 55% 45%)` }}>
                  {c.name.slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-ink">{c.name}</p>
                  <p className="text-[0.78rem] text-ink-3">
                    {c.industry} · {c.city} · client since {new Date(c.since).getFullYear()}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <StatusBadge status={c.status} />
                  <Badge tone={c.tier === "Strategic" ? "violet" : c.tier === "Growth" ? "sky" : "neutral"}>{c.tier}</Badge>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-4 gap-2 text-center">
                <Metric label="Open roles" value={open} />
                <Metric label="Placements" value={pls.length} />
                <Metric label="Interview rate" value={`${rate}%`} />
                <Metric label="Fees" value={can(me, "fees.view") ? `£${Math.round(fees / 1000)}k` : "—"} />
              </div>
              {can(me, "fees.view") && (
                <p className="mt-3 rounded-lg bg-paper px-3 py-2 text-[0.78rem] text-ink-2">
                  Terms: <b className="text-ink">{c.feePct}%</b> fee · <b className="text-ink">{c.guaranteeDays}-day</b> guarantee · <b className="text-ink">{c.paymentTermsDays}-day</b> payment
                  {fees > 0 && <span className="text-ink-3"> · lifetime {money(fees, "GBP")}</span>}
                </p>
              )}
              <ul className="mt-3 space-y-1.5">
                {contacts.slice(0, 3).map((k) => (
                  <li key={k.id} className="flex items-center gap-2 text-[0.78rem]">
                    <Avatar name={k.name} hue={(c.hue + 40) % 360} size={22} />
                    <span className="min-w-0 flex-1 truncate">
                      <b className="font-semibold text-ink">{k.name}</b> <span className="text-ink-3">· {k.title}</span>
                    </span>
                    <a href={`mailto:${k.email}`} className="text-ink-3 hover:text-brand" aria-label={`Email ${k.name}`}>
                      <Mail className="h-3.5 w-3.5" />
                    </a>
                    <span className="text-ink-3" title={k.phone}>
                      <Phone className="h-3.5 w-3.5" />
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                <span className="flex items-center gap-1.5 text-[0.75rem] text-ink-3">
                  {owner && <Avatar name={owner.name} hue={owner.hue} size={20} />} Account owner: {owner?.name ?? "—"}
                </span>
                <span className="flex gap-1.5">
                  {can(me, "clients.manage") && (
                    <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEdit(c)}>
                      Terms
                    </Button>
                  )}
                  <Link href={`/console/reports?client=${c.id}`}>
                    <Button size="sm" variant="secondary">
                      Report
                    </Button>
                  </Link>
                </span>
              </div>
            </Card>
          );
        })}
      </div>
      {edit && <TermsModal c={edit} onClose={() => setEdit(null)} />}
      {list.length === 0 && (
        <Card>
          <div className="p-10 text-center text-sm text-ink-3">
            <Building2 className="mx-auto mb-2 h-5 w-5" /> No clients match.
          </div>
        </Card>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg bg-paper px-1 py-2">
      <p className="text-[1rem] font-extrabold text-ink tabular">{value}</p>
      <p className="text-[0.62rem] font-semibold text-ink-3">{label}</p>
    </div>
  );
}

function TermsModal({ c, onClose }: { c: Client; onClose: () => void }) {
  const s = useStore();
  const [fee, setFee] = useState(String(c.feePct));
  const [guarantee, setGuarantee] = useState(String(c.guaranteeDays));
  const [terms, setTerms] = useState(String(c.paymentTermsDays));
  const [status, setStatus] = useState(c.status);
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`${c.name} — commercial terms`}
      description="New terms apply to jobs opened from now on; existing placements keep the fee agreed at the time."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => done(attempt(() => s.updateClientTerms(c.id, { feePct: Number(fee), guaranteeDays: Number(guarantee), paymentTermsDays: Number(terms), status })), "Terms updated") && onClose()}>Save</Button>
        </>
      }
    >
      <div className="grid grid-cols-3 gap-3">
        <Field label="Fee %">{(id) => <Input id={id} inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value.replace(/\D/g, ""))} />}</Field>
        <Field label="Guarantee (days)">{(id) => <Input id={id} inputMode="numeric" value={guarantee} onChange={(e) => setGuarantee(e.target.value.replace(/\D/g, ""))} />}</Field>
        <Field label="Payment (days)">{(id) => <Input id={id} inputMode="numeric" value={terms} onChange={(e) => setTerms(e.target.value.replace(/\D/g, ""))} />}</Field>
      </div>
      <div className="mt-3">
        <Field label="Status">
          {(id) => (
            <Select id={id} value={status} onChange={(e) => setStatus(e.target.value as Client["status"])}>
              <option>Active</option>
              <option>Prospect</option>
              <option>On hold</option>
            </Select>
          )}
        </Field>
      </div>
    </Modal>
  );
}
