import { probeFluidFormat, type GLContext, type GLFormatSpec } from "./gl";
import type { QualityTier } from "./types";

export interface WebGLCapabilitiesReport {
  supported: boolean;
  version: "webgl2" | "webgl1" | "fallback";
  formatSpec: GLFormatSpec;
  linearFiltering: boolean;
  recommendedTier: QualityTier;
  reducedMotion: boolean;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function detectRecommendedTier(gl: GLContext): QualityTier {
  if (prefersReducedMotion()) {
    return "low";
  }

  if (typeof window === "undefined") {
    return "medium";
  }

  const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
  const rendererName = debugInfo
    ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? "").toLowerCase()
    : "";

  const isSoftwareRenderer =
    rendererName.includes("swiftshader") ||
    rendererName.includes("llvmpipe") ||
    rendererName.includes("software");

  if (isSoftwareRenderer) {
    return "low";
  }

  const cores = navigator.hardwareConcurrency ?? 4;
  const deviceMemory =
    "deviceMemory" in navigator
      ? Number((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8)
      : 8;
  const isCompactViewport = window.innerWidth < 768;
  const isPrimaryTouch = window.matchMedia("(pointer: coarse)").matches;

  if (isCompactViewport || isPrimaryTouch || cores <= 2 || deviceMemory <= 2) {
    return "low";
  }

  if (cores <= 4 || deviceMemory <= 4) {
    return "medium";
  }

  return "high";
}

export function inspectCapabilities(
  gl: GLContext,
  isWebGL2: boolean,
): WebGLCapabilitiesReport {
  const reducedMotion = prefersReducedMotion();
  const { formatSpec, linearFiltering } = probeFluidFormat(gl, isWebGL2);
  const recommendedTier = detectRecommendedTier(gl);

  return {
    supported: true,
    version: isWebGL2 ? "webgl2" : "webgl1",
    formatSpec,
    linearFiltering,
    recommendedTier,
    reducedMotion,
  };
}
