"use client";

import { useState } from "react";
import { AlertTriangle, BadgeCheck, CheckCircle2, Handshake, Send, ShieldCheck, XCircle } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { offerNeedsApproval, ONBOARDING } from "@/lib/rules";
import type { Offer, Placement } from "@/lib/types";
import { fmtDate, money } from "@/lib/util";
import { Guard } from "@/components/console-shell";
import { CandidateName } from "@/components/recruit";
import { Badge, Button, Callout, Card, cx, done, EmptyState, Field, Modal, PageHeader, Progress, Select, StatusBadge, Tabs, Textarea } from "@/components/ui";

type Tab = "offers" | "placements" | "closed";

export default function OffersPage() {
  return (
    <Guard perm="offers.view" what="offers">
      <Offers />
    </Guard>
  );
}

function Offers() {
  const s = useStore();
  const me = useMe()!;
  const inScope = (reqId: string) => me.role !== "client" || s.requisitions.find((r) => r.id === reqId)?.clientId === me.clientId;
  const offers = s.offers.filter((o) => inScope(o.requisitionId));
  const open = offers.filter((o) => o.status === "Draft" || o.status === "Extended");
  const closed = offers.filter((o) => !["Draft", "Extended"].includes(o.status));
  const placements = can(me, "placements.view") ? s.placements.filter((p) => inScope(p.requisitionId)).sort((a, b) => b.placedAt.localeCompare(a.placedAt)) : [];
  const needsApproval = open.filter((o) => offerNeedsApproval(o, s.requisitions.find((r) => r.id === o.requisitionId)!) && !o.exceptionApprovedBy);
  const [tab, setTab] = useState<Tab>("offers");

  return (
    <div>
      <PageHeader
        eyebrow="Offers & placements"
        title="Offers & placements"
        description={me.role === "director" && needsApproval.length ? `${needsApproval.length} offer${needsApproval.length === 1 ? " needs" : "s need"} your approval because the salary is above the agreed band.` : "Draft and extend offers within the agreed band, record decisions and track onboarding through the guarantee period."}
      />
      <Tabs
        className="mb-5 w-fit"
        value={tab}
        onChange={setTab}
        items={[
          { value: "offers", label: "Open offers", count: open.length },
          ...(can(me, "placements.view") ? [{ value: "placements" as Tab, label: "Placements", count: placements.length }] : []),
          { value: "closed", label: "Decided", count: closed.length },
        ]}
      />
      {tab === "offers" && (open.length ? <div className="grid gap-3 xl:grid-cols-2">{open.map((o) => <OfferCard key={o.id} o={o} />)}</div> : <Card><EmptyState icon={<Handshake className="h-5 w-5" />} title="No open offers" /></Card>)}
      {tab === "closed" && (closed.length ? <div className="grid gap-3 xl:grid-cols-2">{closed.map((o) => <OfferCard key={o.id} o={o} />)}</div> : <Card><EmptyState title="No decided offers yet" /></Card>)}
      {tab === "placements" && (placements.length ? <div className="grid gap-3 xl:grid-cols-2">{placements.map((p) => <PlacementCard key={p.id} p={p} />)}</div> : <Card><EmptyState title="No placements yet" /></Card>)}
    </div>
  );
}

function OfferCard({ o }: { o: Offer }) {
  const s = useStore();
  const me = useMe()!;
  const c = s.candidates.find((x) => x.id === o.candidateId)!;
  const r = s.requisitions.find((x) => x.id === o.requisitionId)!;
  const client = s.clients.find((x) => x.id === r.clientId);
  const over = offerNeedsApproval(o, r);
  const approver = s.users.find((u) => u.id === o.exceptionApprovedBy);
  const [dialog, setDialog] = useState<"approve" | "accept" | "decline" | null>(null);
  const [note, setNote] = useState("");
  const pct = Math.min(100, Math.max(0, ((o.baseSalary - r.salaryMin) / Math.max(1, r.salaryMax - r.salaryMin)) * 100));
  const fees = can(me, "fees.view");

  const confirm = () => {
    const res = attempt(() => {
      if (dialog === "approve") s.approveOfferException(o.id, note);
      else s.recordOfferDecision(o.id, dialog === "accept", note);
    });
    if (done(res, dialog === "approve" ? "Exception approved — the recruiter can now extend the offer" : dialog === "accept" ? "Offer accepted — placement recorded" : "Offer marked as declined")) {
      setDialog(null);
      setNote("");
    }
  };

  return (
    <Card className={cx("p-5", over && !o.exceptionApprovedBy && o.status === "Draft" && "border-amber/40")}>
      <div className="flex items-start justify-between gap-3">
        <CandidateName c={c} sub={`${r.title} · ${client?.name}`} size={40} />
        <StatusBadge status={o.status} />
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3 text-sm">
        <div>
          <p className="text-[0.7rem] font-semibold text-ink-3">Base salary</p>
          <p className={cx("font-extrabold tabular", over ? "text-amber" : "text-ink")}>{money(o.baseSalary, "GBP")}</p>
        </div>
        <div>
          <p className="text-[0.7rem] font-semibold text-ink-3">Bonus · start</p>
          <p className="font-semibold text-ink">
            {o.bonusPct}% · {fmtDate(o.startDate, { day: "numeric", month: "short" })}
          </p>
        </div>
        <div>
          <p className="text-[0.7rem] font-semibold text-ink-3">{fees ? `Fee (${r.feePct}%)` : "Reference"}</p>
          <p className="font-semibold text-ink tabular">{fees ? money(Math.round((o.baseSalary * r.feePct) / 100), "GBP") : o.ref}</p>
        </div>
      </div>
      <div className="mt-3">
        <div className="flex justify-between text-[0.68rem] font-semibold text-ink-3">
          <span>{money(r.salaryMin, "GBP")}</span>
          <span>band</span>
          <span>{money(r.salaryMax, "GBP")}</span>
        </div>
        <div className="relative mt-1 h-2 rounded-full bg-paper-2">
          <div className="absolute inset-y-0 left-0 rounded-full bg-brand/30" style={{ width: "100%" }} />
          <span className={cx("absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white", over ? "bg-amber" : "bg-brand")} style={{ left: over ? "100%" : `${pct}%` }} />
        </div>
      </div>
      {over && o.status === "Draft" && (
        <Callout className="mt-4" tone={o.exceptionApprovedBy ? "mint" : "amber"} icon={o.exceptionApprovedBy ? <ShieldCheck className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />} title={o.exceptionApprovedBy ? `Exception approved by ${approver?.name}` : `${money(o.baseSalary - r.salaryMax, "GBP")} above the band`}>
          {o.exceptionApprovedBy ? "This offer can now be extended." : "A recruitment director must approve this before it's extended to the candidate."}
        </Callout>
      )}
      {o.notes && <p className="mt-3 text-[0.78rem] text-ink-2">{o.notes}</p>}
      {o.status === "Extended" && o.respondBy && <p className="mt-3 text-[0.78rem] font-semibold text-ink-2">Candidate to respond by {fmtDate(o.respondBy)}</p>}

      <div className="mt-4 flex flex-wrap gap-2">
        {o.status === "Draft" && over && !o.exceptionApprovedBy && can(me, "offers.approve_exception") && (
          <Button size="sm" icon={<BadgeCheck className="h-3.5 w-3.5" />} onClick={() => setDialog("approve")}>
            Approve exception
          </Button>
        )}
        {o.status === "Draft" && can(me, "offers.manage") && (
          <Button size="sm" variant={over && !o.exceptionApprovedBy ? "secondary" : "primary"} icon={<Send className="h-3.5 w-3.5" />} onClick={() => done(attempt(() => s.extendOffer(o.id)), "Offer extended to the candidate")}>
            Extend offer
          </Button>
        )}
        {o.status === "Extended" && can(me, "offers.manage") && (
          <>
            <Button size="sm" icon={<CheckCircle2 className="h-3.5 w-3.5" />} onClick={() => setDialog("accept")}>
              Candidate accepted
            </Button>
            <Button size="sm" variant="secondary" icon={<XCircle className="h-3.5 w-3.5" />} onClick={() => setDialog("decline")}>
              Declined
            </Button>
          </>
        )}
      </div>

      <Modal
        open={dialog !== null}
        onClose={() => setDialog(null)}
        size="sm"
        title={dialog === "approve" ? "Approve above-band offer" : dialog === "accept" ? `Record ${c.firstName}'s acceptance` : "Record that the offer was declined"}
        description={dialog === "approve" ? `${money(o.baseSalary, "GBP")} against a ${money(r.salaryMax, "GBP")} maximum agreed with ${client?.name}.` : dialog === "accept" ? "A placement is created, the fee is calculated and the job is marked filled when all openings are filled." : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button variant={dialog === "decline" ? "danger" : "primary"} onClick={confirm}>
              Confirm
            </Button>
          </>
        }
      >
        <Field label={dialog === "approve" ? "Justification (kept on the audit trail)" : "Note"}>
          {(id) => <Textarea id={id} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={dialog === "approve" ? "Client confirmed budget flexibility for the right candidate" : ""} />}
        </Field>
      </Modal>
    </Card>
  );
}

function PlacementCard({ p }: { p: Placement }) {
  const s = useStore();
  const me = useMe()!;
  const c = s.candidates.find((x) => x.id === p.candidateId)!;
  const r = s.requisitions.find((x) => x.id === p.requisitionId)!;
  const client = s.clients.find((x) => x.id === p.clientId);
  const doneCount = ONBOARDING.filter((o) => p.onboarding[o.key]).length;
  const manage = can(me, "placements.manage");
  const guaranteeLeft = Math.ceil((new Date(p.guaranteeEnds).getTime() - Date.now()) / 86400000);
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <CandidateName c={c} sub={`${r.title} · ${client?.name}`} size={40} />
        <Badge tone={p.status === "Fell through" ? "rose" : p.status === "Guarantee passed" ? "lime" : "brand"}>{p.status}</Badge>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3 text-sm">
        <div>
          <p className="text-[0.7rem] font-semibold text-ink-3">Starts</p>
          <p className="font-semibold text-ink">{fmtDate(p.startDate)}</p>
        </div>
        <div>
          <p className="text-[0.7rem] font-semibold text-ink-3">Fee ({p.feePct}%)</p>
          <p className="font-extrabold text-ink tabular">{money(p.fee, "GBP")}</p>
        </div>
        <div>
          <p className="text-[0.7rem] font-semibold text-ink-3">Guarantee</p>
          <p className="font-semibold text-ink">{guaranteeLeft > 0 ? `${guaranteeLeft} days left` : "Passed"}</p>
        </div>
      </div>
      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between text-[0.75rem]">
          <span className="font-semibold text-ink-2">Onboarding</span>
          <span className="font-bold text-ink tabular">
            {doneCount}/{ONBOARDING.length}
          </span>
        </div>
        <Progress value={(doneCount / ONBOARDING.length) * 100} tone={doneCount === ONBOARDING.length ? "mint" : "brand"} />
        <ul className="mt-3 grid gap-1 sm:grid-cols-2">
          {ONBOARDING.map((o) => (
            <li key={o.key}>
              <label className={cx("flex items-center gap-2 rounded-lg px-2 py-1 text-[0.78rem]", manage && "cursor-pointer hover:bg-paper")}>
                <input type="checkbox" disabled={!manage} checked={p.onboarding[o.key]} onChange={() => done(attempt(() => s.toggleOnboarding(p.id, o.key)))} className="accent-[var(--color-lime)]" />
                <span className={p.onboarding[o.key] ? "text-ink-3 line-through" : "text-ink-2"}>{o.label}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 border-t border-line-2 pt-3">
        <span className="text-[0.75rem] text-ink-3">
          Invoice · {client?.paymentTermsDays}-day terms
        </span>
        {manage ? (
          <Select value={p.invoiceStatus} onChange={(e) => done(attempt(() => s.setInvoiceStatus(p.id, e.target.value as Placement["invoiceStatus"])), "Invoice status updated")} className="h-8 w-36 text-[0.78rem]">
            <option>Not invoiced</option>
            <option>Invoiced</option>
            <option>Paid</option>
          </Select>
        ) : (
          <Badge tone={p.invoiceStatus === "Paid" ? "lime" : "neutral"}>{p.invoiceStatus}</Badge>
        )}
      </div>
    </Card>
  );
}
