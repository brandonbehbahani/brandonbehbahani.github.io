import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DemoLoader } from "@/components/demos/DemoLoader";
import { DemoShell } from "@/components/demos/DemoShell";
import { getPublishedDemo, getPublishedDemos } from "@/data/demos";

interface DemoPageProps {
  params: Promise<{ slug: string }>;
}

// Static export cannot render unknown slugs on demand; only the params below exist.
export const dynamicParams = false;

export function generateStaticParams(): { slug: string }[] {
  return getPublishedDemos().map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: DemoPageProps): Promise<Metadata> {
  const { slug } = await params;
  const demo = getPublishedDemo(slug);
  if (!demo) return {};

  const title = `${demo.title} Demo`;
  const url = `/projects/${demo.slug}/`;
  return {
    title,
    description: demo.summary,
    alternates: { canonical: url },
    openGraph: { type: "website", url, title, description: demo.summary },
    twitter: { card: "summary_large_image", title, description: demo.summary },
  };
}

export default async function DemoPage({ params }: DemoPageProps) {
  const { slug } = await params;
  const demo = getPublishedDemo(slug);
  if (!demo) notFound();

  return (
    <DemoShell demo={demo}>
      <DemoLoader slug={demo.slug} />
    </DemoShell>
  );
}
