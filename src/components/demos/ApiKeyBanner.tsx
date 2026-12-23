"use client";

import { KeyRound, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useApiKey } from "./useApiKey";

export interface ApiKeyBannerProps {
  /** Provider id, matching the one passed to `useApiKey`. */
  provider: string;
  /** Opens the demo's `ApiKeyModal`. */
  onAddKey: () => void;
}

export function ApiKeyBanner({ provider, onAddKey }: ApiKeyBannerProps) {
  const { hasKey, forgetKey } = useApiKey(provider);
  const Icon = hasKey ? KeyRound : WifiOff;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hairline-strong bg-void/60 px-3.5 py-2.5">
      <p role="status" className="flex items-center gap-2.5 text-sm text-ink">
        <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-cyan-signal" />
        <span>
          {hasKey
            ? "Key stored in this browser only"
            : "No API key — running in offline/sample mode"}
        </span>
      </p>
      {/* One button for both states, so keyboard focus survives the switch */}
      <Button size="sm" onClick={hasKey ? forgetKey : onAddKey}>
        {hasKey ? "Forget key" : "Add API key"}
      </Button>
    </div>
  );
}
