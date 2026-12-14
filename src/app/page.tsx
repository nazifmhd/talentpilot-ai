"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, CalendarClock, FileSearch, KanbanSquare, Lock, ShieldCheck, Sparkles } from "lucide-react";
import { useStore } from "@/lib/store";
import { ROLE_HOME, ROLE_LABEL } from "@/lib/rbac";
import { DEFAULT_PASSWORD, PERSONA_ORDER } from "@/lib/seed";
import { computeMetrics } from "@/lib/metrics";
import { Avatar, Button, cx, Field, Input } from "@/components/ui";
import { Logo, LogoMark } from "@/components/providers";
import { Ring } from "@/components/charts";

export default function SignIn() {
  const state = useStore();
  const users = state.users;
  const signIn = state.signIn;
  const settings = state.settings;
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const m = useMemo(() => computeMetrics(state), [state]);

  useEffect(() => {
    document.title = `Sign in · ${settings.productName}`;
  }, [settings.productName]);

  const preferred: Record<string, string> = { recruiter: "Sofia Marin", client: "Rachel Kim", interviewer: "Leo Brandt" };
  const accounts = PERSONA_ORDER.flatMap((role) => {
    const list = users.filter((u) => u.role === role);
    return (list.find((u) => u.name === preferred[role]) ?? list[0]) ? [list.find((u) => u.name === preferred[role]) ?? list[0]] : [];
  });

  const enter = (id: string) => {
    const u = users.find((x) => x.id === id)!;
    setBusy(id);
    setTimeout(() => {
      signIn(id);
      router.push(ROLE_HOME[u.role]);
    }, 350);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const u = users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
    if (!u || password !== DEFAULT_PASSWORD) {
      setError("Incorrect email or password.");
      return;
    }
    setError(null);
    enter(u.id);
  };

  return (
    <main className="min-h-dvh lg:grid lg:grid-cols-[1.08fr_1fr]">
      <section className="relative hidden overflow-hidden bg-nav p-10 text-white lg:flex lg:flex-col xl:p-14">
        <div className="pointer-events-none absolute inset-0 opacity-70" style={{ backgroundImage: "radial-gradient(circle at 12% 12%, color-mix(in oklab, var(--color-brand) 60%, transparent), transparent 45%), radial-gradient(circle at 92% 88%, color-mix(in oklab, var(--color-accent) 35%, transparent), transparent 42%)" }} />
        <div className="dot-grid pointer-events-none absolute inset-0 opacity-[0.07]" />
        <div className="relative">
          <Logo dark />
        </div>
        <div className="relative mt-auto max-w-xl">
          <p className="text-[0.72rem] font-bold tracking-[0.18em] text-white/60 uppercase">{settings.organisation}</p>
          <h1 className="font-display mt-3 text-[2.9rem] leading-[1.04] font-extrabold xl:text-[3.4rem]">
            From brief to placement, <span className="text-accent">without the busywork.</span>
          </h1>
          <p className="mt-5 text-[1.02rem] leading-relaxed text-white/70">Requisitions, CV intake, explainable matching, interviews, offers and client reporting in one workspace — with AI agents that extract, explain and draft while your recruiters make every decision.</p>
        </div>

        <div className="relative mt-10 grid max-w-xl grid-cols-2 gap-3">
          <div className="col-span-2 flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.06] p-4 backdrop-blur">
            <Ring value={m.shortlistToInterview} size={64} color="var(--color-accent)" label="Shortlist to interview" dark />
            <div className="min-w-0">
              <p className="text-[0.72rem] font-semibold tracking-wide text-white/55 uppercase">This week</p>
              <p className="text-sm text-white/85">
                <b className="text-white">{m.openReqs}</b> open roles · <b className="text-white">{m.activeCandidates}</b> candidates in process · <b className="text-white">{m.submissionsWeek}</b> profiles submitted · <b className="text-white">{m.interviewsUpcoming}</b> interviews booked
              </p>
            </div>
          </div>
          {[
            { icon: FileSearch, t: "CV intake you can trust", d: "Confidence on every field, easy correction" },
            { icon: KanbanSquare, t: "Explainable matching", d: "Evidence per criterion, adjustable weights" },
            { icon: CalendarClock, t: "Interview coordination", d: "Free slots, invites, feedback chasing" },
            { icon: Sparkles, t: "Six AI agents", d: "Grounded, traced, approved by recruiters" },
          ].map(({ icon: I, t, d }) => (
            <div key={t} className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
              <I className="h-4 w-4 text-accent" />
              <p className="mt-2 text-sm font-bold">{t}</p>
              <p className="text-[0.75rem] text-white/55">{d}</p>
            </div>
          ))}
        </div>
        <p className="relative mt-10 text-[0.72rem] text-white/40">
          © {new Date().getFullYear()} {settings.organisation} · {settings.productName} by NEXVYRA
        </p>
      </section>

      <section className="canvas-wash flex min-h-dvh flex-col px-5 py-8 sm:px-10">
        <div className="lg:hidden">
          <Logo />
        </div>
        <div className="mx-auto my-auto w-full max-w-md py-8">
          <div className="hidden lg:block">
            <LogoMark size={40} />
          </div>
          <h2 className="font-display mt-5 text-[1.75rem] font-extrabold text-ink">Sign in</h2>
          <p className="mt-1 text-sm text-ink-2">to the {settings.shortName} recruitment workspace</p>

          <div className="mt-6">
            <p className="text-[0.72rem] font-bold tracking-[0.12em] text-ink-3 uppercase">Recent accounts on this device</p>
            <ul className="mt-2 divide-y divide-line-2 overflow-hidden rounded-xl border border-line bg-white shadow-card">
              {accounts.map((u) => (
                <li key={u.id}>
                  <button onClick={() => enter(u.id)} disabled={busy !== null} className={cx("group flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition hover:bg-paper disabled:opacity-60", busy === u.id && "bg-brand-tint")}>
                    <Avatar name={u.name} hue={u.hue} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.88rem] font-semibold text-ink">{u.name}</span>
                      <span className="block truncate text-[0.74rem] text-ink-3">
                        {ROLE_LABEL[u.role]}
                        {u.clientId ? ` · ${state.clients.find((c) => c.id === u.clientId)?.name}` : ""} · {u.email}
                      </span>
                    </span>
                    {busy === u.id ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent" /> : <ArrowRight className="h-4 w-4 shrink-0 text-ink-3 transition group-hover:translate-x-0.5 group-hover:text-brand" />}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="my-6 flex items-center gap-3 text-[0.72rem] font-semibold text-ink-3">
            <span className="h-px flex-1 bg-line" /> or use your email <span className="h-px flex-1 bg-line" />
          </div>

          <form onSubmit={submit} className="space-y-3.5" noValidate>
            <Field label="Email">{(id) => <Input id={id} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@northbridgetalent.co.uk" aria-invalid={Boolean(error)} />}</Field>
            <Field label="Password" error={error}>
              {(id) => <Input id={id} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={Boolean(error)} />}
            </Field>
            <Button type="submit" size="lg" className="w-full" icon={<Lock className="h-4 w-4" />} loading={busy !== null && !accounts.some((a) => a.id === busy)}>
              Sign in
            </Button>
          </form>

          <p className="mt-6 flex items-start gap-2 text-[0.75rem] text-ink-3">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-lime" /> Role-based access is enforced on every action, clients only ever see candidates submitted to them, and every sign-in is recorded in the audit log.
          </p>
        </div>
      </section>
    </main>
  );
}
