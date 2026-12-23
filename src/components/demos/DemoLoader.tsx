"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import type { PublishedDemoSlug } from "@/data/demos";

function DemoLoading() {
  return (
    <div
      role="status"
      className="flex min-h-[24rem] items-center justify-center rounded-xl border border-hairline bg-void/50 p-4 text-center font-mono text-xs text-slate-muted"
    >
      Loading interactive demo…
    </div>
  );
}

const TidepoolDemo = dynamic(
  () =>
    import("@/components/walkthroughs/TidepoolWalkthrough").then(
      (mod) => mod.TidepoolWalkthrough,
    ),
  { ssr: false, loading: DemoLoading },
);

/** Publishing a demo without adding its renderer here is a type error. */
const DEMO_RENDERERS: Record<PublishedDemoSlug, ComponentType> = {
  "tidepool-hub": TidepoolDemo,
};

export function DemoLoader({ slug }: { slug: PublishedDemoSlug }) {
  const Demo = DEMO_RENDERERS[slug];
  return <Demo />;
}
