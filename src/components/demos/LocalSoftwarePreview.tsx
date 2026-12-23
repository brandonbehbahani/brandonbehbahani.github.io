"use client";

import { Download, MonitorDown } from "lucide-react";
import { type ReactNode, useCallback, useState } from "react";
import { Button } from "@/components/ui/Button";
import { type InstallGuide, InstallModal } from "./InstallModal";

export interface LocalSoftwarePreviewProps {
  guide: InstallGuide;
  /** Receives `openInstall`; wire it to any action that needs the real software. */
  children: (openInstall: () => void) => ReactNode;
}

export function LocalSoftwarePreview({ guide, children }: LocalSoftwarePreviewProps) {
  const [installOpen, setInstallOpen] = useState(false);
  const openInstall = useCallback(() => setInstallOpen(true), []);
  const closeInstall = useCallback(() => setInstallOpen(false), []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-cyan-signal/40 bg-cyan-signal/10 px-3.5 py-2.5">
        <p className="flex items-center gap-2.5 text-sm font-medium text-ink">
          <MonitorDown aria-hidden="true" className="h-4 w-4 shrink-0 text-cyan-signal" />
          <span>Preview — requires local install</span>
        </p>
        <Button size="sm" onClick={openInstall}>
          <Download aria-hidden="true" className="h-3.5 w-3.5" />
          Install instructions
        </Button>
      </div>

      {children(openInstall)}

      {installOpen && <InstallModal guide={guide} onClose={closeInstall} />}
    </div>
  );
}
