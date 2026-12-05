"use client";

import dynamic from "next/dynamic";

const DynamicDermavantScene3D = dynamic(
  () => import("./DermavantScene3D").then((mod) => mod.DermavantScene3D),
  {
    ssr: false,
    loading: () => (
      <div
        aria-label="Loading 3D dermal scanner"
        className="flex min-h-[360px] w-full items-center justify-center rounded-2xl border border-border bg-surface-elevated sm:min-h-[420px]"
      >
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-accent-cyan border-t-transparent" />
      </div>
    ),
  }
);

export function LandingScene3D() {
  return <DynamicDermavantScene3D />;
}
