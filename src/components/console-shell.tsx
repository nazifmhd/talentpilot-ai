"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Activity,
  BarChart3,
  Bot,
  Briefcase,
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  FileClock,
  FileText,
  Handshake,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Mail,
  Menu,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Search,
  Settings,
  Sparkles,
  Upload,
  UserRound,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import { useMe, useStore } from "@/lib/store";
import { can, ROLE_HOME, ROLE_LABEL, type Permission } from "@/lib/rbac";
import { feedbackOverdue, slotLabel, visibleReqs } from "@/lib/rules";
import { AGENTS } from "@/lib/ai/agents";
import { relTime } from "@/lib/util";
import type { TalentState, User } from "@/lib/types";
import { Avatar, Badge, Button, cx, Drawer, EmptyState, Kbd, PermissionDenied, toast } from "./ui";
import { LogoMark } from "./providers";
import { AiStatusBadge } from "./assistant";

interface NavItem {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  perm: Permission;
  badge?: (s: TalentState, me: User, now: Date) => number;
}
const NAV: NavItem[] = [
  { href: "/console", label: "Command board", icon: LayoutDashboard, perm: "dashboard.view" },
  { href: "/console/jobs", label: "Jobs", icon: Briefcase, perm: "jobs.view", badge: (s, me) => (me.role === "client" ? s.submissions.filter((x) => x.clientDecision === "Pending" && s.requisitions.find((r) => r.id === x.requisitionId)?.clientId === me.clientId).length : s.requisitions.filter((r) => r.status === "Intake").length) },
  { href: "/console/candidates", label: "Candidates", icon: Users, perm: "candidates.view" },
  { href: "/console/interviews", label: "Interviews", icon: CalendarClock, perm: "interviews.view", badge: (s, me, now) => (me.role === "interviewer" || me.role === "client" ? s.feedback.filter((f) => f.reviewerId === me.id && !f.submittedAt && s.interviews.find((i) => i.id === f.interviewId)?.status !== "Cancelled" && (feedbackOverdue(f, now) || s.interviews.find((i) => i.id === f.interviewId)?.status === "Completed")).length : s.interviews.filter((i) => i.status === "Awaiting availability" || i.status === "Proposed").length) },
  { href: "/console/offers", label: "Offers & placements", icon: Handshake, perm: "offers.view" },
  { href: "/console/talent-pool", label: "Talent pool", icon: UsersRound, perm: "talentpool.search" },
  { href: "/console/clients", label: "Clients", icon: Building2, perm: "clients.view" },
  { href: "/console/reports", label: "Client reports", icon: FileText, perm: "reports.client" },
  { href: "/console/analytics", label: "Analytics", icon: BarChart3, perm: "analytics.view" },
];
const MORE: NavItem[] = [
  { href: "/console/tasks", label: "Tasks", icon: ListTodo, perm: "tasks.view" },
  { href: "/console/messages", label: "Messages", icon: Mail, perm: "comms.view" },
  { href: "/console/ai", label: "AI agents", icon: Bot, perm: "ai.runs.view" },
  { href: "/console/audit", label: "Audit log", icon: FileClock, perm: "audit.view" },
  { href: "/console/settings", label: "Settings", icon: Settings, perm: "settings.manage" },
];

export function ConsoleShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileNav, setMobileNav] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [search, setSearch] = useState(false);
  const [side, setSide] = useState(true);
  const [sideMobile, setSideMobile] = useState(false);

  useEffect(() => {
    if (!me) router.replace("/");
    else if (me.role === "candidate") router.replace(ROLE_HOME[me.role]);
  }, [me, router]);
  useEffect(() => {
    setMobileNav(false);
    setSideMobile(false);
  }, [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearch(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  if (!me || me.role === "candidate") return null;

  return (
    <div className="min-h-dvh">
      <TopBar onMenu={() => setMobileNav(true)} onAi={() => setAiOpen(true)} onSearch={() => setSearch(true)} side={side} onSide={() => (window.innerWidth >= 1280 ? setSide(!side) : setSideMobile(true))} />
      {mobileNav && <MobileNav onClose={() => setMobileNav(false)} />}
      <div className={cx("mx-auto max-w-[1680px] xl:grid", side ? "xl:grid-cols-[minmax(0,1fr)_19rem]" : "xl:grid-cols-[minmax(0,1fr)]")}>
        <main className="min-w-0 px-4 pt-6 pb-24 sm:px-6 lg:px-8">{children}</main>
        {side && (
          <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] border-l border-line bg-white/70 backdrop-blur xl:block" aria-label="My day">
            <ProductivitySidebar />
          </aside>
        )}
      </div>
      {sideMobile && (
        <div className="fixed inset-0 z-[70] xl:hidden">
          <div className="animate-fade absolute inset-0 bg-ink/30" onClick={() => setSideMobile(false)} />
          <aside className="animate-slide-in absolute inset-y-0 right-0 w-[20rem] bg-white shadow-pop">
            <button className="absolute top-3 right-3 rounded-lg p-1.5 text-ink-3 hover:bg-paper-2" onClick={() => setSideMobile(false)} aria-label="Close">
              <X className="h-4 w-4" />
            </button>
            <ProductivitySidebar />
          </aside>
        </div>
      )}
      <AiActivityDrawer open={aiOpen} onClose={() => setAiOpen(false)} />
      <QuickSearch open={search} onClose={() => setSearch(false)} />
    </div>
  );
}

function useNav() {
  const me = useMe()!;
  const state = useStore();
  const now = new Date();
  return { items: NAV.filter((i) => can(me, i.perm)).map((i) => ({ ...i, n: i.badge?.(state, me, now) ?? 0 })), more: MORE.filter((i) => can(me, i.perm)) };
}

function TopBar({ onMenu, onAi, onSearch, side, onSide }: { onMenu: () => void; onAi: () => void; onSearch: () => void; side: boolean; onSide: () => void }) {
  const pathname = usePathname();
  const pending = useStore((s) => s.aiRuns.filter((r) => r.approval === "pending").length);
  const { items, more } = useNav();
  const [moreOpen, setMoreOpen] = useState(false);
  const isActive = (href: string) => (href === "/console" ? pathname === "/console" : pathname.startsWith(href));
  return (
    <header className="sticky top-0 z-40 bg-nav text-white shadow-[0_1px_0_rgb(255_255_255/0.06)]">
      <div className="mx-auto flex h-14 max-w-[1680px] items-center gap-2 px-3 sm:px-5">
        <button className="rounded-lg p-2 text-white/70 hover:bg-white/10 lg:hidden" onClick={onMenu} aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
        <Link href="/console" className="flex shrink-0 items-center gap-2 pr-2" aria-label="Home">
          <LogoMark size={30} />
          <span className="font-display hidden text-[0.95rem] font-extrabold sm:inline">
            TalentPilot<span className="text-accent"> AI</span>
          </span>
        </Link>
        <nav className="nav-scroll hidden min-w-0 flex-1 items-center gap-0.5 overflow-x-auto lg:flex" aria-label="Main">
          {items.map((i) => (
            <Link key={i.href} href={i.href} className={cx("relative inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[0.8rem] font-semibold transition", isActive(i.href) ? "bg-white/12 text-white" : "text-white/60 hover:bg-white/6 hover:text-white")}>
              <i.icon className={cx("h-[0.95rem] w-[0.95rem]", isActive(i.href) ? "text-accent" : "")} />
              {i.label}
              {i.n > 0 && <span className="rounded-full bg-accent px-1.5 text-[0.65rem] font-bold text-accent-ink tabular">{i.n}</span>}
            </Link>
          ))}
          {more.length > 0 && (
            <div className="relative shrink-0">
              <button onClick={() => setMoreOpen(!moreOpen)} className={cx("inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[0.8rem] font-semibold transition", more.some((m) => isActive(m.href)) ? "bg-white/12 text-white" : "text-white/60 hover:bg-white/6 hover:text-white")} aria-expanded={moreOpen}>
                <MoreHorizontal className="h-4 w-4" /> More
              </button>
              {moreOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMoreOpen(false)} />
                  <div className="animate-rise fixed z-50 mt-1 w-52 rounded-xl border border-line bg-white p-1.5 text-ink shadow-pop">
                    {more.map((m) => (
                      <Link key={m.href} href={m.href} onClick={() => setMoreOpen(false)} className={cx("flex items-center gap-2 rounded-lg px-2.5 py-2 text-[0.82rem] font-semibold hover:bg-paper", isActive(m.href) && "bg-brand-tint text-brand")}>
                        <m.icon className="h-4 w-4 text-ink-3" /> {m.label}
                      </Link>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button onClick={onSearch} className="hidden h-8 items-center gap-2 rounded-lg bg-white/8 px-2.5 text-[0.78rem] text-white/60 ring-1 ring-white/10 transition hover:bg-white/12 md:flex" aria-label="Search">
            <Search className="h-3.5 w-3.5" /> Search
            <span className="rounded bg-white/10 px-1 text-[0.65rem] font-semibold">Ctrl K</span>
          </button>
          <button onClick={onSearch} className="rounded-lg p-2 text-white/70 hover:bg-white/10 md:hidden" aria-label="Search">
            <Search className="h-4 w-4" />
          </button>
          <div className="hidden 2xl:block">
            <AiStatusBadge dark />
          </div>
          <button onClick={onAi} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[0.78rem] font-semibold text-white/80 ring-1 ring-white/15 hover:bg-white/10">
            <Activity className="h-3.5 w-3.5 text-accent" />
            <span className="hidden sm:inline">AI activity</span>
            {pending > 0 && <span className="rounded-full bg-accent px-1.5 text-[0.65rem] font-bold text-accent-ink tabular">{pending}</span>}
          </button>
          <button onClick={onSide} className="rounded-lg p-2 text-white/70 hover:bg-white/10" aria-label={side ? "Hide my day" : "Show my day"} title="My day">
            {side ? <PanelRightClose className="hidden h-4 w-4 xl:block" /> : <PanelRightOpen className="hidden h-4 w-4 xl:block" />}
            <ListTodo className="h-4 w-4 xl:hidden" />
          </button>
          <AccountSwitcher />
        </div>
      </div>
    </header>
  );
}

function MobileNav({ onClose }: { onClose: () => void }) {
  const { items, more } = useNav();
  const pathname = usePathname();
  return (
    <div className="fixed inset-0 z-[70] lg:hidden">
      <div className="animate-fade absolute inset-0 bg-ink/40" onClick={onClose} />
      <aside className="animate-rise absolute inset-y-0 left-0 flex w-[17rem] flex-col bg-nav p-3 text-white shadow-pop">
        <div className="flex items-center justify-between px-2 py-2">
          <span className="font-display font-extrabold">Menu</span>
          <button className="rounded-lg p-1.5 text-white/60 hover:bg-white/10" onClick={onClose} aria-label="Close menu">
            <X className="h-4 w-4" />
          </button>
        </div>
        <nav className="mt-2 space-y-0.5">
          {[...items, ...more.map((m) => ({ ...m, n: 0 }))].map((i) => (
            <Link key={i.href} href={i.href} className={cx("flex items-center gap-2.5 rounded-lg px-3 py-2 text-[0.85rem] font-semibold", (i.href === "/console" ? pathname === "/console" : pathname.startsWith(i.href)) ? "bg-white/12 text-white" : "text-white/65")}>
              <i.icon className="h-4 w-4" /> <span className="flex-1">{i.label}</span>
              {i.n > 0 && <span className="rounded-full bg-accent px-1.5 text-[0.65rem] font-bold text-accent-ink">{i.n}</span>}
            </Link>
          ))}
        </nav>
      </aside>
    </div>
  );
}

/* ───────── Recruiter productivity sidebar ───────── */

function ProductivitySidebar() {
  const me = useMe()!;
  const s = useStore();
  const now = new Date();
  const router = useRouter();
  const myTasks = s.tasks.filter((t) => t.status === "Open" && t.assigneeId === me.id).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const overdue = myTasks.filter((t) => new Date(t.dueAt) < now);
  const upcoming = s.interviews
    .filter((iv) => iv.status === "Scheduled" && iv.start && new Date(iv.start) > now)
    .filter((iv) => (me.role === "interviewer" ? iv.interviewerIds.includes(me.id) : me.role === "client" ? s.requisitions.find((r) => r.id === iv.requisitionId)?.clientId === me.clientId : me.role === "recruiter" ? s.requisitions.find((r) => r.id === iv.requisitionId)?.recruiterId === me.id : true))
    .sort((a, b) => a.start!.localeCompare(b.start!))
    .slice(0, 4);
  const myFeedback = s.feedback.filter((f) => f.reviewerId === me.id && !f.submittedAt && s.interviews.find((i) => i.id === f.interviewId)?.status !== "Cancelled");
  const toReview = me.role === "client" ? s.submissions.filter((x) => x.clientDecision === "Pending" && s.requisitions.find((r) => r.id === x.requisitionId)?.clientId === me.clientId) : [];
  const pendingAi = s.aiRuns.filter((r) => r.approval === "pending" && r.actorId === me.id).length;
  const done30 = s.tasks.filter((t) => t.assigneeId === me.id && t.status === "Done" && t.completedAt && new Date(t.completedAt) > new Date(now.getTime() - 7 * 86400000)).length;
  const cname = (id: string | null) => {
    const c = s.candidates.find((x) => x.id === id);
    return c ? `${c.firstName} ${c.lastName}` : "";
  };

  return (
    <div className="scroll-thin flex h-full flex-col overflow-y-auto p-4">
      <div className="rounded-2xl bg-nav p-4 text-white">
        <p className="text-[0.66rem] font-bold tracking-[0.14em] text-white/50 uppercase">My day</p>
        <p className="font-display mt-1 text-[1.05rem] font-extrabold">{greeting()}, {me.name.replace(/^Dr\. /, "").split(" ")[0]}</p>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <Mini n={myTasks.length} l="open tasks" />
          <Mini n={overdue.length} l="overdue" alert={overdue.length > 0} />
          <Mini n={me.role === "recruiter" || me.role === "sourcer" || me.role === "director" ? done30 : myFeedback.length} l={me.role === "recruiter" || me.role === "sourcer" || me.role === "director" ? "done (7d)" : "feedback due"} />
        </div>
      </div>

      {(me.role === "recruiter" || me.role === "sourcer") && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button size="sm" variant="secondary" icon={<Upload className="h-3.5 w-3.5" />} onClick={() => router.push("/console/candidates/import")}>
            Import CV
          </Button>
          <Button size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => router.push(me.role === "recruiter" ? "/console/jobs/new" : "/console/talent-pool")}>
            {me.role === "recruiter" ? "New job" : "Search"}
          </Button>
        </div>
      )}
      {me.role === "client" && (
        <Button size="sm" variant="secondary" className="mt-3" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => router.push("/console/jobs/new")}>
          New job order
        </Button>
      )}

      {toReview.length > 0 && (
        <Section title="Profiles to review" count={toReview.length}>
          {toReview.slice(0, 4).map((x) => (
            <Link key={x.id} href={`/console/jobs/${x.requisitionId}?tab=pipeline`} className="block rounded-lg px-2.5 py-2 text-[0.8rem] hover:bg-paper">
              <span className="font-semibold text-ink">{cname(x.candidateId)}</span>
              <span className="block text-[0.72rem] text-ink-3">{s.requisitions.find((r) => r.id === x.requisitionId)?.title} · sent {relTime(x.submittedAt)}</span>
            </Link>
          ))}
        </Section>
      )}

      {myFeedback.length > 0 && (
        <Section title="Feedback to give" count={myFeedback.length}>
          {myFeedback.slice(0, 4).map((f) => (
            <Link key={f.id} href={`/console/interviews?feedback=${f.interviewId}`} className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[0.8rem] hover:bg-paper">
              <span className="min-w-0">
                <span className="block truncate font-semibold text-ink">{cname(s.interviews.find((i) => i.id === f.interviewId)?.candidateId ?? null)}</span>
                <span className="block text-[0.72rem] text-ink-3">due {relTime(f.dueAt).replace(" ago", " ago")}</span>
              </span>
              {feedbackOverdue(f, now) && <Badge tone="rose">Overdue</Badge>}
            </Link>
          ))}
        </Section>
      )}

      {myTasks.length > 0 && (
        <Section title="Tasks" count={myTasks.length} href={can(me, "tasks.view") ? "/console/tasks" : undefined}>
          {myTasks.slice(0, 7).map((t) => (
            <div key={t.id} className="group flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-paper">
              <button onClick={() => s.completeTask(t.id)} className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border border-line bg-white text-transparent transition hover:border-lime hover:text-lime" aria-label={`Complete ${t.title}`}>
                <Check className="h-3 w-3" />
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-[0.78rem] leading-snug font-medium text-ink">{t.title}</p>
                <p className={cx("text-[0.7rem]", new Date(t.dueAt) < now ? "font-semibold text-rose" : "text-ink-3")}>
                  {new Date(t.dueAt) < now ? `Overdue · ${relTime(t.dueAt)}` : `Due ${new Date(t.dueAt).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}`}
                  {t.source === "AI (approved)" && " · AI"}
                </p>
              </div>
            </div>
          ))}
        </Section>
      )}

      <Section title="Upcoming interviews" count={upcoming.length} href="/console/interviews">
        {upcoming.length === 0 && <p className="px-2.5 py-2 text-[0.78rem] text-ink-3">Nothing scheduled.</p>}
        {upcoming.map((iv) => (
          <Link key={iv.id} href="/console/interviews" className="block rounded-lg px-2.5 py-2 text-[0.8rem] hover:bg-paper">
            <span className="font-semibold text-ink">{cname(iv.candidateId)}</span>
            <span className="block text-[0.72rem] text-ink-3">
              {slotLabel({ start: iv.start! })} · {s.requisitions.find((r) => r.id === iv.requisitionId)?.title}
            </span>
          </Link>
        ))}
      </Section>

      {pendingAi > 0 && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-brand/20 bg-brand-tint px-3 py-2.5 text-[0.78rem]">
          <Sparkles className="h-4 w-4 shrink-0 text-brand" />
          <span className="text-ink-2">
            <b className="text-ink">{pendingAi}</b> AI proposal{pendingAi === 1 ? "" : "s"} awaiting your approval
          </span>
        </div>
      )}
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Mini({ n, l, alert }: { n: number; l: string; alert?: boolean }) {
  return (
    <div className="rounded-lg bg-white/8 px-1 py-2">
      <p className={cx("text-[1.15rem] leading-none font-extrabold tabular", alert ? "text-[#fda4af]" : "text-white")}>{n}</p>
      <p className="mt-1 text-[0.62rem] font-semibold text-white/55">{l}</p>
    </div>
  );
}

function Section({ title, count, href, children }: { title: string; count?: number; href?: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      <div className="mb-1 flex items-center justify-between px-1">
        <p className="text-[0.68rem] font-bold tracking-[0.12em] text-ink-3 uppercase">
          {title} {count !== undefined && <span className="ml-1 rounded-full bg-paper-2 px-1.5 text-ink-2 tabular">{count}</span>}
        </p>
        {href && (
          <Link href={href} className="text-[0.7rem] font-semibold text-brand hover:underline">
            View all
          </Link>
        )}
      </div>
      <div className="space-y-0.5">{children}</div>
    </section>
  );
}

/* ───────── Search ───────── */

function QuickSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const s = useStore();
  const me = useMe();
  const router = useRouter();
  useEffect(() => {
    if (open) setQ("");
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2 || !me) return [];
    const jobs = visibleReqs(s, me)
      .filter((r) => `${r.title} ${r.ref} ${s.clients.find((c) => c.id === r.clientId)?.name}`.toLowerCase().includes(t))
      .slice(0, 5)
      .map((r) => ({ id: r.id, kind: "Job", title: r.title, sub: `${r.ref} · ${s.clients.find((c) => c.id === r.clientId)?.name}`, href: `/console/jobs/${r.id}`, status: r.status }));
    const cands = can(me, "candidates.view")
      ? s.candidates
          .filter((c) => `${c.firstName} ${c.lastName} ${c.ref} ${c.email} ${c.headline} ${c.skills.map((k) => k.name).join(" ")}`.toLowerCase().includes(t))
          .slice(0, 6)
          .map((c) => ({ id: c.id, kind: "Candidate", title: `${c.firstName} ${c.lastName}`, sub: `${c.ref} · ${c.headline} · ${c.location}`, href: `/console/candidates?c=${c.id}`, status: c.availability }))
      : [];
    return [...cands, ...jobs];
  }, [q, s, me]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center p-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Search">
      <div className="animate-fade absolute inset-0 bg-ink/40" onClick={onClose} />
      <div className="animate-rise relative w-full max-w-xl overflow-hidden rounded-2xl bg-white shadow-pop">
        <div className="flex items-center gap-2 border-b border-line-2 px-4">
          <Search className="h-4 w-4 text-ink-3" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={can(me, "candidates.view") ? "Search candidates, skills or jobs…" : "Search your jobs…"} className="h-13 flex-1 bg-transparent py-4 text-[0.95rem] outline-none placeholder:text-ink-3" />
          <Kbd>Esc</Kbd>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-2">
          {q.trim().length >= 2 && results.length === 0 && <li className="px-3 py-6 text-center text-sm text-ink-3">No matches</li>}
          {results.map((r) => (
            <li key={r.kind + r.id}>
              <button
                onClick={() => {
                  router.push(r.href);
                  onClose();
                }}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition hover:bg-paper"
              >
                {r.kind === "Candidate" ? <Avatar name={r.title} hue={s.candidates.find((c) => c.id === r.id)?.hue} size={30} /> : <span className="grid h-[30px] w-[30px] place-items-center rounded-lg bg-brand-soft text-brand"><Briefcase className="h-4 w-4" /></span>}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{r.title}</span>
                  <span className="block truncate text-[0.75rem] text-ink-3">{r.sub}</span>
                </span>
                <Badge tone="neutral">{r.kind}</Badge>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ───────── Account switcher ───────── */

export function AccountSwitcher({ light }: { light?: boolean }) {
  const me = useMe();
  const users = useStore((s) => s.users);
  const clients = useStore((s) => s.clients);
  const signIn = useStore((s) => s.signIn);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const groups = useMemo(
    () => [
      { label: "Northbridge team", users: users.filter((u) => ["admin", "director", "recruiter", "sourcer"].includes(u.role)) },
      { label: "Client accounts", users: users.filter((u) => u.role === "client" || u.role === "interviewer").sort((a, b) => (clients.findIndex((c) => c.id === a.clientId) - clients.findIndex((c) => c.id === b.clientId)) || a.role.localeCompare(b.role)) },
      { label: "Candidate portal", users: users.filter((u) => u.role === "candidate") },
    ],
    [users, clients],
  );
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className={cx("flex items-center gap-2 rounded-lg py-1 pr-2 pl-1 transition", light ? "border border-line bg-white shadow-card hover:border-ink-3/30" : "hover:bg-white/10")} aria-expanded={open} aria-haspopup="menu">
        {me ? <Avatar name={me.name} hue={me.hue} size={28} /> : <UserRound className="h-7 w-7 p-1 text-ink-3" />}
        <span className={cx("hidden max-w-36 truncate text-[0.8rem] font-semibold md:inline", light ? "text-ink" : "text-white")}>{me?.name ?? "Guest"}</span>
        <ChevronDown className={cx("h-3.5 w-3.5", light ? "text-ink-3" : "text-white/60")} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div role="menu" className="animate-rise absolute top-11 right-0 z-50 w-80 rounded-2xl border border-line bg-white p-2 text-ink shadow-pop">
            <p className="px-2.5 pt-1.5 pb-2 text-[0.7rem] font-semibold text-ink-3">Switch account</p>
            <div className="scroll-thin max-h-[62vh] overflow-y-auto">
              {groups.map((g) => (
                <div key={g.label} className="mb-1">
                  <p className="px-2.5 py-1 text-[0.62rem] font-bold tracking-[0.12em] text-ink-3 uppercase">{g.label}</p>
                  {g.users.map((u) => (
                    <button
                      key={u.id}
                      role="menuitem"
                      onClick={() => {
                        signIn(u.id);
                        setOpen(false);
                        router.push(ROLE_HOME[u.role]);
                        toast.info(`Signed in as ${u.name} · ${ROLE_LABEL[u.role]}`);
                      }}
                      className={cx("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-paper", me?.id === u.id && "bg-brand-tint")}
                    >
                      <Avatar name={u.name} hue={u.hue} size={28} />
                      <span className="min-w-0">
                        <span className="block truncate text-[0.8rem] font-semibold text-ink">{u.name}</span>
                        <span className="block truncate text-[0.7rem] text-ink-3">{u.title}</span>
                      </span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <div className="mt-1 border-t border-line-2 pt-1">
              <button
                onClick={() => {
                  signIn(null);
                  setOpen(false);
                  router.push("/");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[0.8rem] font-semibold text-ink-2 hover:bg-paper"
              >
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ───────── AI activity ───────── */

export const KIND_LABEL = { suggestion: { t: "Suggestion", tone: "sky" }, draft: { t: "Draft", tone: "amber" }, completed: { t: "Completed action", tone: "lime" }, "awaiting-approval": { t: "Awaiting approval", tone: "violet" } } as const;

export function AiActivityDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const runs = useStore((s) => s.aiRuns);
  const users = useStore((s) => s.users);
  const me = useMe();
  const [filter, setFilter] = useState<"mine" | "all" | "pending">("mine");
  const scoped = can(me, "ai.runs.view") ? runs : runs.filter((r) => r.actorId === me?.id);
  const list = scoped.filter((r) => (filter === "pending" ? r.approval === "pending" : filter === "mine" ? r.actorId === me?.id : true));
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={
        <div>
          <p className="flex items-center gap-1.5 font-bold text-ink">
            <Sparkles className="h-4 w-4 text-brand" /> AI activity
          </p>
          <p className="text-[0.75rem] text-ink-3">Suggestions, drafts, completed actions and approvals — each with its trace.</p>
        </div>
      }
    >
      <div className="flex gap-1.5 border-b border-line-2 px-5 py-2.5">
        {(["mine", ...(can(me, "ai.runs.view") ? (["all"] as const) : []), "pending"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={cx("rounded-md px-2.5 py-1 text-[0.75rem] font-semibold", filter === f ? "bg-nav text-white" : "text-ink-3 hover:bg-paper-2")}>
            {f === "mine" ? "My runs" : f === "all" ? "Whole agency" : `Awaiting approval (${scoped.filter((r) => r.approval === "pending").length})`}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <EmptyState icon={<Bot className="h-5 w-5" />} title={filter === "pending" ? "Nothing awaiting approval" : "No AI runs yet"} body="Ask any assistant a question and it will appear here with its trace, sources and status." />
      ) : (
        <ul className="divide-y divide-line-2">
          {list.slice(0, 60).map((r) => {
            const k = KIND_LABEL[r.kind];
            const actor = users.find((u) => u.id === r.actorId);
            return (
              <li key={r.id} className="px-5 py-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[0.8rem] font-bold text-ink">{AGENTS[r.agent].name}</p>
                  <span className="text-[0.7rem] text-ink-3">{relTime(r.createdAt)}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-[0.8rem] text-ink-2">“{r.prompt}”</p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge tone={k.tone}>{k.t}</Badge>
                  <Badge tone={r.mode === "live" ? "brand" : "slate"}>{r.mode === "live" ? "AI" : "Rules engine"}</Badge>
                  {r.validation === "repaired" && <Badge tone="amber">Guard applied</Badge>}
                  {r.approval === "dismissed" && <Badge tone="neutral">Dismissed</Badge>}
                  <span className="text-[0.7rem] text-ink-3">{actor?.name ?? "—"}</span>
                </div>
                {r.approval === "pending" && <p className="mt-2 text-[0.72rem] text-ink-3">Review and approve it where it was created — nothing has changed yet.</p>}
              </li>
            );
          })}
        </ul>
      )}
    </Drawer>
  );
}

/** Page-level permission gate (the service layer enforces the same rules again). */
export function Guard({ perm, what, children }: { perm: Permission; what: string; children: ReactNode }) {
  const me = useMe();
  const log = useStore((s) => s.log);
  const allowed = can(me, perm);
  useEffect(() => {
    if (me && !allowed) log("access.denied", "page", `${me.name} was blocked from ${what} (${perm})`);
  }, [me, allowed, log, perm, what]);
  if (!allowed) return <PermissionDenied what={what} />;
  return <>{children}</>;
}
