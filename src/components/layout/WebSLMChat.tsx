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
    }): { setTheme(theme: "dark" | "light"): void; destroy(): void };
  };
}

/** Prebuilt files in public/, resolved by the browser and never by the bundler. */
const WEB_SLM_URL = "/web-slm/web-slm.js";

const currentTheme = () =>
  document.documentElement.dataset.theme === "light" ? "light" : "dark";

/**
 * Chat widget that answers questions about the portfolio on the visitor's device.
 * The local model is only downloaded when the visitor presses "Load".
 * Colors come from the [data-web-slm] rule in globals.css.
 */
export function WebSLMChat() {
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
      } catch (error) {
        // The page works without the chat, for example when offline.
        console.warn("Chat widget could not be loaded", error);
      }
    };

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
  }, []);

  return null;
}
