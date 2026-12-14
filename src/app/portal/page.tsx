"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Briefcase, CalendarCheck2, CalendarClock, Check, Inbox, MapPin, ShieldCheck, Video } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { commonSlots, consentFor, slotLabel } from "@/lib/rules";
import type { Application, Consent, Interview, Slot } from "@/lib/types";
import { addDays, relTime } from "@/lib/util";
import { AccountSwitcher } from "@/components/console-shell";
import { LogoMark } from "@/components/providers";
import { Badge, Button, Card, cx, done, EmptyState } from "@/components/ui";

type Tab = "applications" | "interviews" | "consent" | "messages";

export default function PortalPage() {
  return (
    <Suspense>
      <Portal />
    </Suspense>
  );
}

function Portal() {
  const me = useMe();
  const router = useRouter();
  const params = useSearchParams();
  const s = useStore();
  const [tab, setTab] = useState<Tab>((params.get("tab") as Tab) || "applications");
  useEffect(() => {
    if (!me) router.replace("/");
    else if (me.role !== "candidate") router.replace("/console");
  }, [me, router]);
  if (!me || me.role !== "candidate") return null;
  const c = s.candidates.find((x) => x.id === me.candidateId)!;
  const ivs = s.interviews.filter((iv) => iv.candidateId === c.id && iv.status !== "Cancelled");
  const waiting = ivs.filter((iv) => iv.status === "Proposed" || iv.status === "Awaiting availability").length;
  const consentPending = consentFor(s.consents, c.id, "Representation to clients")?.status !== "Granted";
  const tabs: { value: Tab; label: string; icon: typeof Briefcase; badge?: number }[] = [
    { value: "applications", label: "Applications", icon: Briefcase },
    { value: "interviews", label: "Interviews", icon: CalendarClock, badge: waiting },
    { value: "consent", label: "Privacy", icon: ShieldCheck, badge: consentPending ? 1 : 0 },
    { value: "messages", label: "Messages", icon: Inbox },
  ];
  const go = (t: Tab) => {
    setTab(t);
    router.replace(`/portal?tab=${t}`, { scroll: false });
  };

  return (
    <div className="min-h-dvh bg-paper pb-24 sm:pb-10">
      <header className="sticky top-0 z-30 border-b border-line bg-white/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <LogoMark size={28} />
            <span className="font-display text-[0.95rem] font-extrabold text-ink">{s.settings.shortName} Careers</span>
          </div>
          <AccountSwitcher light />
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pt-6">
        <section className="relative overflow-hidden rounded-3xl bg-nav p-6 text-white">
          <div className="pointer-events-none absolute -top-16 -right-10 h-48 w-48 rounded-full bg-accent/25 blur-3xl" />
          <p className="text-[0.72rem] font-bold tracking-[0.14em] text-white/55 uppercase">Your candidate portal</p>
          <h1 className="font-display mt-1 text-[1.6rem] font-extrabold">Hi {c.firstName}</h1>
          <p className="mt-1 text-sm text-white/70">Track your applications, choose interview times and control how we use your details.</p>
          {consentPending && (
            <button onClick={() => go("consent")} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-accent px-3.5 py-2 text-sm font-bold text-accent-ink">
              <ShieldCheck className="h-4 w-4" /> Confirm we can share your profile
            </button>
          )}
        </section>

        <nav className="mt-5 hidden gap-1 rounded-2xl bg-white p-1 shadow-card sm:flex" aria-label="Portal">
          {tabs.map((t) => (
            <button key={t.value} onClick={() => go(t.value)} className={cx("flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold transition", tab === t.value ? "bg-nav text-white" : "text-ink-3 hover:text-ink")}>
              <t.icon className="h-4 w-4" /> {t.label}
              {Boolean(t.badge) && <span className="rounded-full bg-accent px-1.5 text-[0.65rem] font-bold text-accent-ink">{t.badge}</span>}
            </button>
          ))}
        </nav>

        <div className="mt-5">
          {tab === "applications" && <Applications candidateId={c.id} />}
          {tab === "interviews" && <Interviews list={ivs} />}
          {tab === "consent" && <Privacy candidateId={c.id} />}
          {tab === "messages" && <Messages candidateId={c.id} />}
        </div>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] sm:hidden" aria-label="Portal">
        {tabs.map((t) => (
          <button key={t.value} onClick={() => go(t.value)} className={cx("relative flex flex-col items-center gap-0.5 py-2.5 text-[0.68rem] font-semibold", tab === t.value ? "text-brand" : "text-ink-3")}>
            <t.icon className="h-5 w-5" />
            {t.label}
            {Boolean(t.badge) && <span className="absolute top-1.5 right-[calc(50%-1.1rem)] h-2 w-2 rounded-full bg-rose" />}
          </button>
        ))}
      </nav>
    </div>
  );
}

const FRIENDLY: Record<string, { label: string; tone: "neutral" | "brand" | "violet" | "amber" | "lime" | "slate"; step: number }> = {
  Sourced: { label: "With your recruiter", tone: "neutral", step: 0 },
  Screened: { label: "With your recruiter", tone: "neutral", step: 0 },
  Submitted: { label: "Shared with the employer", tone: "brand", step: 1 },
  Interview: { label: "Interviewing", tone: "violet", step: 2 },
  Offer: { label: "Offer stage", tone: "amber", step: 3 },
  Placed: { label: "Hired", tone: "lime", step: 4 },
  Rejected: { label: "Closed", tone: "slate", step: -1 },
  Withdrawn: { label: "Withdrawn", tone: "slate", step: -1 },
};

function Applications({ candidateId }: { candidateId: string }) {
  const s = useStore();
  const apps = s.applications.filter((a) => a.candidateId === candidateId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (!apps.length)
    return (
      <Card>
        <EmptyState icon={<Briefcase className="h-5 w-5" />} title="No applications yet" body="Your recruiter will add roles here as soon as they put you forward." />
      </Card>
    );
  return (
    <div className="space-y-3">
      {apps.map((a) => (
        <AppCard key={a.id} a={a} />
      ))}
    </div>
  );
}

function AppCard({ a }: { a: Application }) {
  const s = useStore();
  const r = s.requisitions.find((x) => x.id === a.requisitionId)!;
  const shared = s.submissions.some((x) => x.applicationId === a.id);
  const client = shared ? s.clients.find((x) => x.id === r.clientId)?.name : `${s.clients.find((x) => x.id === r.clientId)?.industry ?? "Confidential"} company`;
  const f = FRIENDLY[a.stage];
  const owner = s.users.find((u) => u.id === (a.ownerId ?? r.recruiterId));
  const steps = ["Recruiter", "Employer", "Interview", "Offer", "Hired"];
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-ink">{r.title}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.78rem] text-ink-3">
            <span>{client}</span>
            <span className="inline-flex items-center gap-0.5">
              <MapPin className="h-3 w-3" /> {r.location} · {r.workMode}
            </span>
          </p>
        </div>
        <Badge tone={f.tone}>{f.label}</Badge>
      </div>
      {f.step >= 0 && (
        <ol className="mt-4 grid grid-cols-5 gap-1.5">
          {steps.map((st, i) => (
            <li key={st}>
              <span className={cx("block h-1.5 rounded-full", i <= f.step ? "bg-brand" : "bg-line-2")} />
              <span className={cx("mt-1 block text-[0.64rem] font-semibold", i <= f.step ? "text-ink-2" : "text-ink-3")}>{st}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-3 text-[0.75rem] text-ink-3">
        {owner ? `Your recruiter: ${owner.name}` : ""} · updated {relTime(a.stageSince)}
      </p>
    </Card>
  );
}

function availabilityWindows(): Slot[] {
  const out: Slot[] = [];
  let d = new Date();
  while (out.length < 10) {
    d = addDays(d, 1);
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    const am = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 0);
    const pm = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 13, 0);
    out.push({ id: `w-${am.toISOString()}`, start: am.toISOString(), end: new Date(am.getTime() + 3.5 * 3600000).toISOString() });
    out.push({ id: `w-${pm.toISOString()}`, start: pm.toISOString(), end: new Date(pm.getTime() + 4.5 * 3600000).toISOString() });
  }
  return out;
}

function Interviews({ list }: { list: Interview[] }) {
  if (!list.length)
    return (
      <Card>
        <EmptyState icon={<CalendarClock className="h-5 w-5" />} title="No interviews yet" body="When an employer wants to meet you, you'll pick a time here." />
      </Card>
    );
  return (
    <div className="space-y-3">
      {list.map((iv) => (
        <InterviewCard key={iv.id} iv={iv} />
      ))}
    </div>
  );
}

function InterviewCard({ iv }: { iv: Interview }) {
  const s = useStore();
  const r = s.requisitions.find((x) => x.id === iv.requisitionId)!;
  const client = s.clients.find((x) => x.id === r.clientId)?.name;
  const free = useMemo(() => commonSlots(iv.interviewerIds, s.interviews, new Date(), { limit: 30, durationMin: iv.durationMin }), [iv, s.interviews]);
  const proposals = iv.proposedSlotIds.map((id) => free.find((f) => f.id === id)).filter((x): x is Slot => Boolean(x));
  const windows = useMemo(availabilityWindows, []);
  const [picked, setPicked] = useState<string[]>([]);
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-ink">
            {iv.round} · {r.title}
          </p>
          <p className="text-[0.78rem] text-ink-3">
            {client} · {iv.durationMin} min · {iv.format}
          </p>
        </div>
        <Badge tone={iv.status === "Scheduled" ? "lime" : iv.status === "Completed" ? "slate" : "amber"}>{iv.status === "Proposed" ? "Choose a time" : iv.status === "Awaiting availability" ? "Share availability" : iv.status}</Badge>
      </div>

      {iv.status === "Scheduled" && iv.start && (
        <div className="mt-4 flex items-center gap-3 rounded-xl bg-lime-soft/60 p-3.5">
          <CalendarCheck2 className="h-5 w-5 text-lime" />
          <div className="text-sm">
            <p className="font-bold text-ink">{slotLabel({ start: iv.start })}</p>
            <p className="inline-flex items-center gap-1 text-[0.78rem] text-ink-2">
              {iv.format === "Video" ? <Video className="h-3.5 w-3.5" /> : <MapPin className="h-3.5 w-3.5" />} {iv.location}
            </p>
          </div>
        </div>
      )}

      {iv.status === "Proposed" && (
        <div className="mt-4">
          <p className="text-[0.8rem] font-semibold text-ink-2">These times work for everyone on the panel — pick one:</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {proposals.map((p) => (
              <Button key={p.id} variant="secondary" onClick={() => done(attempt(() => s.confirmSlot(iv.id, p.id)), "Interview confirmed — a calendar invite is on its way")}>
                {slotLabel(p)}
              </Button>
            ))}
          </div>
          {proposals.length === 0 && <p className="mt-2 text-[0.8rem] text-amber">These times have just been taken — your recruiter will send new ones shortly.</p>}
        </div>
      )}

      {iv.status === "Awaiting availability" && (
        <div className="mt-4">
          <p className="text-[0.8rem] font-semibold text-ink-2">When could you interview? Choose all that work.</p>
          <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-5">
            {windows.map((w) => {
              const on = picked.includes(w.id);
              const d = new Date(w.start);
              return (
                <button key={w.id} onClick={() => setPicked(on ? picked.filter((x) => x !== w.id) : [...picked, w.id])} className={cx("rounded-xl border px-2 py-2 text-left text-[0.75rem] transition", on ? "border-brand bg-brand-tint text-brand" : "border-line bg-white text-ink-2 hover:border-brand/40")}>
                  <span className="block font-bold">{d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</span>
                  <span className="flex items-center justify-between">
                    {d.getHours() < 12 ? "Morning" : "Afternoon"} {on && <Check className="h-3.5 w-3.5" />}
                  </span>
                </button>
              );
            })}
          </div>
          <Button className="mt-3" disabled={!picked.length} onClick={() => done(attempt(() => s.submitAvailability(iv.id, windows.filter((w) => picked.includes(w.id)))), "Thanks — we'll offer you matching times")}>
            Share availability
          </Button>
        </div>
      )}
    </Card>
  );
}

const PURPOSES: { p: Consent["purpose"]; title: string; body: string }[] = [
  { p: "Representation to clients", title: "Share my profile with employers", body: "We only send your CV to an employer for a specific role, and we always tell you first." },
  { p: "Talent pool & future roles", title: "Keep me in mind for future roles", body: "We'll keep your details for up to two years and contact you about relevant opportunities." },
  { p: "Marketing updates", title: "Market updates and events", body: "Occasional salary guides and event invitations. Never shared with third parties." },
];

function Privacy({ candidateId }: { candidateId: string }) {
  const s = useStore();
  return (
    <div className="space-y-3">
      {PURPOSES.map(({ p, title, body }) => {
        const k = consentFor(s.consents, candidateId, p);
        const on = k?.status === "Granted";
        return (
          <Card key={p} className="flex items-start justify-between gap-4 p-5">
            <div>
              <p className="font-semibold text-ink">{title}</p>
              <p className="mt-0.5 text-[0.8rem] text-ink-3">{body}</p>
              <p className="mt-2 text-[0.72rem] text-ink-3">{k ? `${k.status}${k.grantedAt ? ` ${relTime(k.grantedAt)}` : k.withdrawnAt ? ` ${relTime(k.withdrawnAt)}` : ""}${k.expiresAt && on ? ` · renews ${new Date(k.expiresAt).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}` : ""}` : "Not given"}</p>
            </div>
            <button
              role="switch"
              aria-checked={on}
              aria-label={title}
              onClick={() => done(attempt(() => s.setMyConsent(p, !on)), on ? "Permission withdrawn — your recruiter has been told" : "Thank you — your recruiter has been notified")}
              className={cx("relative mt-1 h-7 w-12 shrink-0 rounded-full transition", on ? "bg-brand" : "bg-line")}
            >
              <span className={cx("absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition", on ? "left-[22px]" : "left-0.5")} />
            </button>
          </Card>
        );
      })}
      <p className="px-1 text-[0.75rem] text-ink-3">You can change these at any time. Withdrawing permission stops us sharing your profile from that moment; it doesn&apos;t affect anything already sent with your agreement.</p>
    </div>
  );
}

function Messages({ candidateId }: { candidateId: string }) {
  const s = useStore();
  const c = s.candidates.find((x) => x.id === candidateId)!;
  // Only messages addressed to the candidate — never client or interviewer correspondence about them
  const list = s.communications.filter((m) => m.candidateId === candidateId && m.direction === "Outbound" && m.status !== "Draft" && (m.to === c.email || m.to === c.phone));
  if (!list.length)
    return (
      <Card>
        <EmptyState icon={<Inbox className="h-5 w-5" />} title="No messages yet" />
      </Card>
    );
  return (
    <Card className="divide-y divide-line-2 overflow-hidden">
      {list.map((m) => (
        <div key={m.id} className="px-5 py-4">
          <p className="flex items-center justify-between gap-2 text-sm">
            <b className="font-semibold text-ink">{m.subject}</b>
            <span className="shrink-0 text-[0.72rem] text-ink-3">{relTime(m.createdAt)}</span>
          </p>
          <p className="mt-1 text-[0.85rem] whitespace-pre-line text-ink-2">{m.body}</p>
        </div>
      ))}
    </Card>
  );
}
