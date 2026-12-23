"use client";

import { ShieldCheck } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { DemoDialog } from "./DemoDialog";
import { useApiKey } from "./useApiKey";

export interface ApiKeyProvider {
  /** Storage id, e.g. "gemini". */
  id: string;
  label: string;
}

export interface ApiKeyModalProps {
  providers: readonly [ApiKeyProvider, ...ApiKeyProvider[]];
  initialProviderId?: string;
  onClose: () => void;
  /** Called after a key is stored, before the dialog closes. */
  onSaved?: (providerId: string) => void;
}

const FIELD_CLASSES =
  "mt-1.5 h-10 w-full rounded-lg border border-hairline-strong bg-void px-3 text-base text-ink sm:text-sm";

/** Render conditionally: mounting opens the dialog, unmounting closes it. */
export function ApiKeyModal({
  providers,
  initialProviderId,
  onClose,
  onSaved,
}: ApiKeyModalProps) {
  const fieldId = useId();
  const [providerId, setProviderId] = useState(initialProviderId ?? providers[0].id);
  const [draft, setDraft] = useState("");
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { setKey } = useApiKey(providerId);

  const provider = providers.find((entry) => entry.id === providerId) ?? providers[0];

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.trim()) {
      setError("Enter an API key.");
      return;
    }
    if (!setKey(draft, { remember })) {
      setError("This browser blocked storage, so the key was not saved.");
      return;
    }
    onSaved?.(providerId);
    onClose();
  };

  return (
    <DemoDialog
      title="Use your own API key"
      onClose={onClose}
      description={
        <p className="flex items-start gap-2">
          <ShieldCheck
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-emerald-signal"
          />
          <span>
            Your key never leaves this browser except in requests sent directly to{" "}
            {provider.label}. This site has no server that could receive it.
          </span>
        </p>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label htmlFor={`${fieldId}-provider`} className="text-sm font-medium text-ink">
            Provider
          </label>
          <select
            id={`${fieldId}-provider`}
            value={providerId}
            onChange={(event) => {
              // A key typed for one provider must not be saved for another
              setProviderId(event.target.value);
              setDraft("");
              setError(null);
            }}
            className={FIELD_CLASSES}
          >
            {providers.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor={`${fieldId}-key`} className="text-sm font-medium text-ink">
            API key
          </label>
          <input
            id={`${fieldId}-key`}
            type="password"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setError(null);
            }}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={error !== null}
            aria-describedby={error ? `${fieldId}-error` : undefined}
            className={FIELD_CLASSES}
          />
          {error && (
            <p
              id={`${fieldId}-error`}
              role="alert"
              className="mt-1.5 text-sm text-magenta-signal"
            >
              {error}
            </p>
          )}
        </div>

        <label className="flex items-start gap-2.5 text-sm text-ink">
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-cyan-signal"
          />
          <span>
            Remember on this device
            <span className="block text-slate-muted">
              Otherwise the key is cleared when you close this tab.
            </span>
          </span>
        </label>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            Save key
          </Button>
        </div>
      </form>
    </DemoDialog>
  );
}
