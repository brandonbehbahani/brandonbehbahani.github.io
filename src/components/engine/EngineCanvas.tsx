"use client";

import { useEffect, useRef } from "react";
import { useEngine } from "./EngineProvider";

/**
 * Full-viewport fixed WebGL canvas host with instant Stage-0 CSS atmospheric backdrop.
 * - Stage 0 (t = 0ms, pure SSR CSS): Theme-matched Dark/Light fluid atmosphere appears
 *   immediately before JS or WebGL finishes loading (zero flash, zero blank void).
 * - Stage 1+: Live WebGL2 fluid fades in smoothly over the matching backdrop, and
 *   uses `h-lvh` (large viewport height) so mobile URL-bar collapse never resizes or
 *   blanks the canvas while scrolling.
 */
export function EngineCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { mountCanvas, unmountCanvas, telemetry } = useEngine();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    mountCanvas(canvas);
    return () => {
      unmountCanvas();
    };
  }, [mountCanvas, unmountCanvas]);

  const webglLive =
    telemetry.webglVersion !== "fallback" && telemetry.qualityTier !== "static";

  return (
    <div
      aria-hidden="true"
      className="fluid-instant-backdrop pointer-events-none fixed top-0 left-0 z-0 h-lvh w-full overflow-hidden"
    >
      <canvas
        ref={canvasRef}
        className={
          webglLive
            ? "block h-full w-full opacity-100 transition-opacity duration-500"
            : "pointer-events-none block h-full w-full opacity-0 transition-opacity duration-500"
        }
      />

      {/* Subtle architectural grid & scanlines only when in static/fallback mode */}
      {!webglLive && (
        <div className="hairline-grid pointer-events-none absolute inset-0 opacity-60">
          <div className="scanline-micro absolute inset-0 opacity-50" />
        </div>
      )}

      {/* Theme-aware edge vignette (pure CSS custom theme selector — zero hydration flash) */}
      <div className="fluid-vignette pointer-events-none absolute inset-0" />
    </div>
  );
}
