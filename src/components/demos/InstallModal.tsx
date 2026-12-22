"use client";

import { ArrowUpRight, Check, Copy } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { DemoDialog } from "./DemoDialog";

const PLATFORMS = [
  { id: "macos", label: "macOS" },
  { id: "linux", label: "Linux" },
  { id: "windows", label: "Windows" },
] as const;

export type InstallPlatform = (typeof PLATFORMS)[number]["id"];

export interface InstallStep {
  label: string;
  command: string;
}

export interface InstallGuide {
  projectName: string;
  repoUrl: string;
  /** Where the app is served once it is running, e.g. "http://localhost:3000". */
  localUrl: string;
  platforms: Record<
    InstallPlatform,
    { prerequisites: readonly string[]; steps: readonly InstallStep[] }
  >;
}

type CopyState = "idle" | "copied" | "failed";

const COPY_LABEL: Record<CopyState, string> = {
  idle: "Copy",
  copied: "Copied",
  failed: "Copy failed",
};

function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<CopyState>("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = window.setTimeout(() => setState("idle"), 2000);
    return () => window.clearTimeout(timer);
  }, [state]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      // Clipboard access can be denied; the command text stays selectable
      setState("failed");
    }
  };

  const Icon = state === "copied" ? Check : Copy;
  return (
    <Button size="sm" onClick={handleCopy} className="shrink-0">
      <Icon aria-hidden="true" className="h-3.5 w-3.5" />
      <span aria-live="polite">{COPY_LABEL[state]}</span>
      <span className="sr-only">: {label}</span>
    </Button>
  );
}

const LINK_CLASSES =
  "inline-flex items-center gap-1 text-cyan-signal underline underline-offset-4 hover:text-ink";

/** Render conditionally: mounting opens the dialog, unmounting closes it. */
export function InstallModal({
  guide,
  onClose,
}: {
  guide: InstallGuide;
  onClose: () => void;
}) {
  const baseId = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [platform, setPlatform] = useState<InstallPlatform>("macos");
  const { prerequisites, steps } = guide.platforms[platform];

  const handleTabKeyDown = (event: KeyboardEvent, index: number) => {
    const lastIndex = PLATFORMS.length - 1;
    let nextIndex: number;
    if (event.key === "ArrowRight") nextIndex = index === lastIndex ? 0 : index + 1;
    else if (event.key === "ArrowLeft") nextIndex = index === 0 ? lastIndex : index - 1;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = lastIndex;
    else return;

    const next = PLATFORMS[nextIndex];
    if (!next) return;
    event.preventDefault();
    setPlatform(next.id);
    tabRefs.current[nextIndex]?.focus();
  };

  return (
    <DemoDialog
      title={`Run ${guide.projectName} locally`}
      description="This project needs software on your own machine. Run these commands in a terminal."
      onClose={onClose}
    >
      <div
        role="tablist"
        aria-label="Operating system"
        className="flex gap-1 rounded-lg border border-hairline bg-void/65 p-1"
      >
        {PLATFORMS.map(({ id, label }, index) => {
          const selected = id === platform;
          return (
            <button
              key={id}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${id}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setPlatform(id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cn(
                "flex-1 cursor-pointer rounded-md px-3 py-1.5 text-sm transition-colors",
                selected
                  ? "bg-ink font-semibold text-void"
                  : "text-slate-muted hover:text-ink",
              )}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`${baseId}-panel`}
        aria-labelledby={`${baseId}-tab-${platform}`}
        className="mt-5 space-y-5"
      >
        {prerequisites.length > 0 && (
          <section>
            <h3 className="text-sm font-semibold text-ink">Prerequisites</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-muted">
              {prerequisites.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h3 className="text-sm font-semibold text-ink">Steps</h3>
          <ol className="mt-2 list-decimal space-y-4 pl-5 text-sm text-ink marker:text-slate-muted">
            {steps.map((step) => (
              <li key={`${platform}-${step.label}`}>
                <p>{step.label}</p>
                <div className="mt-1.5 flex items-start gap-2">
                  <pre className="min-w-0 flex-1 rounded-lg border border-hairline bg-void px-3 py-2 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-ink">
                    <code>{step.command}</code>
                  </pre>
                  <CopyButton text={step.command} label={step.label} />
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <div className="mt-5 space-y-2 border-t border-hairline pt-4 text-sm text-slate-muted">
        <p>
          Once it is running, open{" "}
          <a
            href={guide.localUrl}
            target="_blank"
            rel="noreferrer"
            className={LINK_CLASSES}
          >
            {guide.localUrl}
          </a>
        </p>
        <p>
          <a
            href={guide.repoUrl}
            target="_blank"
            rel="noreferrer"
            className={LINK_CLASSES}
          >
            View the repository
            <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
          </a>
        </p>
      </div>
    </DemoDialog>
  );
}
