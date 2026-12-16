import * as THREE from "three";
import type { QualityTier } from "./types";

export interface WebGLCapabilitiesReport {
  supported: boolean;
  version: "webgl2" | "webgl1" | "fallback";
  renderTargetType: THREE.TextureDataType;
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

/**
 * Probes actual FBO framebuffer completeness on the active WebGLRenderer
 * so half-float / float ping-pong targets never fail silently across GPUs.
 */
export function probeFluidRenderTargetSupport(renderer: THREE.WebGLRenderer): {
  type: THREE.TextureDataType;
  linearFiltering: boolean;
} {
  const gl = renderer.getContext();
  const isWebGL2 = renderer.capabilities.isWebGL2;

  const canHalfFloat = isWebGL2
    ? Boolean(
        gl.getExtension("EXT_color_buffer_float") ||
        gl.getExtension("EXT_color_buffer_half_float"),
      )
    : Boolean(
        gl.getExtension("OES_texture_half_float") &&
        (gl.getExtension("EXT_color_buffer_half_float") ||
          gl.getExtension("WEBGL_color_buffer_float")),
      );

  const canHalfFloatLinear = isWebGL2
    ? true
    : Boolean(gl.getExtension("OES_texture_half_float_linear"));

  const testType = (
    type: THREE.TextureDataType,
    filter: THREE.MagnificationTextureFilter,
  ): boolean => {
    const rt = new THREE.WebGLRenderTarget(4, 4, {
      type,
      format: THREE.RGBAFormat,
      minFilter: filter,
      magFilter: filter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    const prevTarget = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(rt);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      return status === gl.FRAMEBUFFER_COMPLETE;
    } catch {
      return false;
    } finally {
      renderer.setRenderTarget(prevTarget);
      rt.dispose();
    }
  };

  if (canHalfFloat) {
    if (canHalfFloatLinear && testType(THREE.HalfFloatType, THREE.LinearFilter)) {
      return { type: THREE.HalfFloatType, linearFiltering: true };
    }
    if (testType(THREE.HalfFloatType, THREE.NearestFilter)) {
      return { type: THREE.HalfFloatType, linearFiltering: false };
    }
  }

  if (testType(THREE.FloatType, THREE.LinearFilter)) {
    return { type: THREE.FloatType, linearFiltering: true };
  }

  if (testType(THREE.FloatType, THREE.NearestFilter)) {
    return { type: THREE.FloatType, linearFiltering: false };
  }

  return { type: THREE.UnsignedByteType, linearFiltering: true };
}

export function detectRecommendedTier(renderer: THREE.WebGLRenderer): QualityTier {
  if (prefersReducedMotion()) {
    return "low";
  }

  if (typeof window === "undefined") {
    return "medium";
  }

  const gl = renderer.getContext();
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
  const isTouchDevice =
    window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 1;

  if (
    isCompactViewport ||
    (isTouchDevice && cores <= 6) ||
    cores <= 2 ||
    deviceMemory <= 2
  ) {
    return "low";
  }

  if (cores <= 4 || deviceMemory <= 4 || isTouchDevice) {
    return "medium";
  }

  return "high";
}

export function inspectCapabilities(
  renderer: THREE.WebGLRenderer,
): WebGLCapabilitiesReport {
  const reducedMotion = prefersReducedMotion();
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const { type, linearFiltering } = probeFluidRenderTargetSupport(renderer);
  const recommendedTier = detectRecommendedTier(renderer);

  return {
    supported: true,
    version: isWebGL2 ? "webgl2" : "webgl1",
    renderTargetType: type,
    linearFiltering,
    recommendedTier,
    reducedMotion,
  };
}
