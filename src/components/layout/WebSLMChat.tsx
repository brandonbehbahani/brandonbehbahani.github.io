"use client";

import { useEffect } from "react";

/** The parts of the web-slm widget API used here (see README of the web-slm repo). */
interface WebSLMModule {
  WebSLMWidget: {
    mount(options: {
      container: HTMLElement;
      position: "bottom-left";
      preloadOnIdle: boolean;
      theme: "dark" | "light";
      greeting?: string;
      open?: boolean;
    }): {
      client: { ask(question: string, options: { instantOnly: true }): Promise<unknown> };
      ask(question: string): void;
      setTheme(theme: "dark" | "light"): void;
      destroy(): void;
    };
  };
}

/** A conversation that started in the Gemini chat and continues on the device. */
export interface ChatHandoff {
  greeting: string;
  /** Earlier questions, so that follow-ups such as "What is it built with?" still work. */
  context: readonly string[];
  /** Asked right away, because Gemini could not answer it. */
  question?: string;
}

interface WebSLMChatProps {
  /** Without it, the widget starts closed, once the page is idle. */
  handoff?: ChatHandoff;
  onError?: () => void;
}

/** The widget remembers 8 questions. */
const MAX_CONTEXT_QUESTIONS = 7;

/** Prebuilt files in public/, resolved by the browser and never by the bundler. */
const WEB_SLM_URL = "/web-slm/web-slm.js";

const currentTheme = () =>
  document.documentElement.dataset.theme === "light" ? "light" : "dark";

/**
 * Chat widget that answers questions about the portfolio on the visitor's device.
 * The local model is only downloaded when the visitor presses "Load".
 * Colors come from the [data-web-slm] rule in globals.css.
 */
export function WebSLMChat({ handoff, onError }: WebSLMChatProps) {
  useEffect(() => {
    let cancelled = false;
    let cleanup: (() => void) | undefined;

    const load = async () => {
      try {
        const { WebSLMWidget } = (await import(
          /* webpackIgnore: true */ WEB_SLM_URL
        )) as WebSLMModule;
        if (cancelled) return;

        // The widget's own z-index is close to the maximum. This stacking context keeps it
        // above the inspector (z-40) and below the skip link (z-50).
        const container = document.createElement("div");
        container.className = "fixed z-45";
        document.body.append(container);

        const widget = WebSLMWidget.mount({
          container,
          position: "bottom-left",
          preloadOnIdle: false,
          theme: currentTheme(),
          ...(handoff && { greeting: handoff.greeting, open: true }),
        });

        // CSS variables follow data-theme by themselves; this switches the widget's
        // built-in status colors, shadows and color-scheme.
        const observer = new MutationObserver(() => widget.setTheme(currentTheme()));
        observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });

        cleanup = () => {
          observer.disconnect();
          widget.destroy();
          container.remove();
        };

        if (handoff) {
          // Instant answers are not shown. They only fill the widget's memory.
          for (const question of handoff.context.slice(-MAX_CONTEXT_QUESTIONS)) {
            await widget.client.ask(question, { instantOnly: true });
            if (cancelled) return;
          }
          if (handoff.question) widget.ask(handoff.question);
        }
      } catch (error) {
        if (cancelled) return;
        // The page works without the chat, for example when offline.
        console.warn("Chat widget could not be loaded", error);
        onError?.();
      }
    };

    // The visitor is waiting, so this does not wait for the page to be idle.
    if (handoff) {
      void load();
      return () => {
        cancelled = true;
        cleanup?.();
      };
    }

    // Safari has no requestIdleCallback.
    const hasIdle = typeof window.requestIdleCallback === "function";
    const handle = hasIdle
      ? window.requestIdleCallback(() => void load(), { timeout: 3000 })
      : window.setTimeout(() => void load(), 300);

    return () => {
      cancelled = true;
      if (hasIdle) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
      cleanup?.();
    };
  }, [handoff, onError]);

  return null;
}
