"use client";

import { useCallback, useSyncExternalStore } from "react";

const STORAGE_PREFIX = "bb-demo-key:";

type StorageKind = "session" | "local";

const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Picks up remembered keys that were added or forgotten in another tab
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function storageFor(kind: StorageKind): Storage {
  return kind === "session" ? window.sessionStorage : window.localStorage;
}

function read(kind: StorageKind, provider: string): string | null {
  try {
    return storageFor(kind).getItem(STORAGE_PREFIX + provider);
  } catch {
    // Storage can be blocked in restricted privacy contexts
    return null;
  }
}

function write(kind: StorageKind, provider: string, key: string): boolean {
  try {
    storageFor(kind).setItem(STORAGE_PREFIX + provider, key);
    return true;
  } catch {
    return false;
  }
}

function remove(kind: StorageKind, provider: string): void {
  try {
    storageFor(kind).removeItem(STORAGE_PREFIX + provider);
  } catch {
    // Nothing is stored when storage is blocked
  }
}

const getServerSnapshot = () => null;

export interface UseApiKeyResult {
  /** `null` during prerendering and whenever no key is stored. */
  apiKey: string | null;
  hasKey: boolean;
  /** True when the active key is in localStorage and so outlives this tab. */
  isRemembered: boolean;
  /** Returns false when the key is empty or the browser refused to store it. */
  setKey: (key: string, options?: { remember?: boolean }) => boolean;
  forgetKey: () => void;
}

/**
 * Visitor-supplied API key for one provider. Keys live in sessionStorage unless the
 * visitor opts in to `remember`, and are never held in both places at once.
 */
export function useApiKey(provider: string): UseApiKeyResult {
  const sessionKey = useSyncExternalStore(
    subscribe,
    () => read("session", provider),
    getServerSnapshot,
  );
  const localKey = useSyncExternalStore(
    subscribe,
    () => read("local", provider),
    getServerSnapshot,
  );
  const apiKey = sessionKey ?? localKey;

  const setKey = useCallback<UseApiKeyResult["setKey"]>(
    (key, { remember = false } = {}) => {
      const trimmed = key.trim();
      if (!trimmed) return false;
      if (!write(remember ? "local" : "session", provider, trimmed)) return false;
      remove(remember ? "session" : "local", provider);
      notify();
      return true;
    },
    [provider],
  );

  const forgetKey = useCallback(() => {
    remove("session", provider);
    remove("local", provider);
    notify();
  }, [provider]);

  return {
    apiKey,
    hasKey: apiKey !== null,
    isRemembered: sessionKey === null && localKey !== null,
    setKey,
    forgetKey,
  };
}
