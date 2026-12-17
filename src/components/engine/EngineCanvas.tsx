"use client";

import { useEffect, useRef } from "react";
import { useEngine } from "./EngineProvider";

/**
 * Full-viewport fixed WebGL canvas host with graceful static architectural fallback.
 * Pointer events pass through cleanly so UI remains 100% responsive while window
 * kinematics drive the live Navier-Stokes fluid & particle engine.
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

  const showStaticFallback =
    telemetry.webglVersion === "fallback" || telemetry.qualityTier === "static";
  const isLight = telemetry.theme === "light";

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-void"
    >
      <canvas
        ref={canvasRef}
        className={
          showStaticFallback
            ? "pointer-events-none absolute inset-0 h-full w-full opacity-0"
            : "block h-full w-full opacity-100 transition-opacity duration-500"
        }
      />

      {/* Graceful Architectural Fallback (WebGL unavailable or Static tier) */}
      {showStaticFallback && (
        <div className="hairline-grid relative h-full w-full">
          <div
            className="absolute inset-0"
            style={{
              background: isLight
                ? "radial-gradient(circle at 22% 32%, rgba(15, 118, 128, 0.14) 0%, transparent 45%), radial-gradient(circle at 78% 68%, rgba(190, 59, 96, 0.12) 0%, transparent 48%), linear-gradient(180deg, #F1EFEA 0%, #E4E0D8 100%)"
                : "radial-gradient(circle at 22% 32%, rgba(0, 240, 255, 0.11) 0%, transparent 45%), radial-gradient(circle at 78% 68%, rgba(255, 42, 133, 0.10) 0%, transparent 48%), linear-gradient(180deg, #06070D 0%, #0B0F1A 100%)",
            }}
          />
          <div className="scanline-micro absolute inset-0 opacity-50" />
        </div>
      )}

      {/* Subtle edge vignette to preserve editorial contrast over fluid */}
      <div
        className="absolute inset-0"
        style={{
          background: isLight
            ? "radial-gradient(ellipse at center, transparent 54%, rgba(212, 205, 194, 0.34) 100%)"
            : "radial-gradient(ellipse at center, transparent 42%, rgba(6, 7, 13, 0.52) 100%)",
        }}
      />
    </div>
  );
}
