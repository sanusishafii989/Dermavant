"use client";

import { Component, useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@clerk/nextjs";

type BoundaryProps = { children: ReactNode };
type BoundaryState = { failed: boolean };

/** Keeps a Clerk rendering failure from taking down the whole app shell. */
export class ClerkAvailabilityBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error("[Clerk availability] Provider failed to render:", error.message);
  }

  render() {
    if (this.state.failed) {
      return (
        <main className="mx-auto flex min-h-[60vh] w-full max-w-xl flex-col items-center justify-center gap-4 px-6 text-center">
          <h1 className="text-xl font-semibold text-primary">Sign-in is temporarily unavailable</h1>
          <p className="text-sm text-secondary">The app shell is still available, but Clerk could not initialize. Check your connection and try again.</p>
          <button type="button" onClick={() => window.location.reload()} className="rounded-xl bg-[var(--accent-primary)] px-4 py-2 text-sm font-semibold text-white">Retry</button>
        </main>
      );
    }
    return this.props.children;
  }
}

/** Shows a recoverable notice when Clerk's client initialization is unusually slow. */
export function ClerkInitializationNotice() {
  const { isLoaded } = useAuth();
  const [takingLong, setTakingLong] = useState(false);

  useEffect(() => {
    if (isLoaded) {
      setTakingLong(false);
      return;
    }
    const timer = window.setTimeout(() => setTakingLong(true), 10_000);
    return () => window.clearTimeout(timer);
  }, [isLoaded]);

  if (!takingLong || isLoaded) return null;
  return (
    <div role="status" className="fixed bottom-4 left-4 right-4 z-[100] mx-auto flex max-w-2xl items-center justify-between gap-3 rounded-xl border border-amber-400/40 bg-slate-950/95 px-4 py-3 text-sm text-white shadow-xl">
      <span>Sign-in is taking longer than expected. You can keep using public pages while Clerk reconnects.</span>
      <button type="button" onClick={() => window.location.reload()} className="shrink-0 rounded-lg border border-white/30 px-3 py-1.5 font-medium hover:bg-white/10">Retry</button>
    </div>
  );
}
