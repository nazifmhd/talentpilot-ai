"use client";

import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { Toaster } from "./ui";
import { GuidedTour } from "./guided-tour";

export function Providers({ children }: { children: React.ReactNode }) {
  // Render only after the workspace has been read from storage, so server and
  // client markup never disagree.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    const unsub = useStore.persist.onFinishHydration(() => setHydrated(true));
    if (useStore.persist.hasHydrated()) setHydrated(true);
    return unsub;
  }, []);
  const primary = useStore((s) => s.settings.primary);
  const accent = useStore((s) => s.settings.accent);
  const tour = useStore((s) => s.settings.tourEnabled);

  useEffect(() => {
    document.documentElement.style.setProperty("--brand", primary);
    document.documentElement.style.setProperty("--accent", accent);
  }, [primary, accent]);

  return (
    <>
      {hydrated ? children : <Splash />}
      {hydrated && tour && <GuidedTour />}
      <Toaster />
    </>
  );
}

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <div className="flex flex-col items-center gap-3">
        <LogoMark size={44} />
        <div className="h-1 w-28 overflow-hidden rounded-full bg-line-2">
          <div className="skeleton h-full w-full" />
        </div>
      </div>
    </div>
  );
}

export function LogoMark({ size = 32, light }: { size?: number; light?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <rect width="64" height="64" rx="16" fill={light ? "#ffffff" : "var(--color-brand)"} />
      <path d="M17 44 47 18 38 47l-7-10-14 7z" fill={light ? "var(--color-brand)" : "#fff"} />
      <path d="m31 37 16-19" stroke={light ? "#fff" : "var(--color-brand)"} strokeWidth="3" strokeLinecap="round" />
      <circle cx="47" cy="47" r="6" fill="var(--color-accent)" />
    </svg>
  );
}

export function Logo({ compact, dark }: { compact?: boolean; dark?: boolean }) {
  const name = useStore((s) => s.settings.shortName);
  const product = useStore((s) => s.settings.productName);
  const powered = useStore((s) => s.settings.poweredBy);
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark size={32} light={false} />
      {!compact && (
        <div className="leading-tight">
          <p className={`font-display text-[0.98rem] font-extrabold ${dark ? "text-white" : "text-ink"}`}>{product}</p>
          <p className={`text-[0.64rem] font-semibold ${dark ? "text-white/55" : "text-ink-3"}`}>{powered ? name : "Recruitment workspace"}</p>
        </div>
      )}
    </div>
  );
}
