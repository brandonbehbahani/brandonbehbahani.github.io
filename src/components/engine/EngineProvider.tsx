"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_SHADER_UNIFORMS,
  type EngineController,
  type EngineTelemetry,
  type EngineTheme,
  type ParticleTopology,
  type QualityTier,
  type ShaderUniformConfig,
} from "@/engine/types";
import {
  hasSavedThemePreference,
  resolveInitialTheme,
  saveThemePreference,
} from "@/lib/theme";

const INITIAL_TELEMETRY: EngineTelemetry = {
  fps: 0,
  frameTimeMs: 0,
  activeParticles: 0,
  qualityTier: "high",
  activeTopology: "fluid-wake",
  theme: "light",
  dpr: 1,
  webglVersion: "fallback",
  paused: false,
  offscreen: false,
  reducedMotion: false,
  fluidResolution: 0,
};

interface EngineContextValue {
  telemetry: EngineTelemetry;
  fpsHistory: readonly number[];
  uniforms: ShaderUniformConfig;
  inspectorOpen: boolean;
  mountCanvas: (canvas: HTMLCanvasElement) => void;
  unmountCanvas: () => void;
  updateUniforms: (partial: Partial<ShaderUniformConfig>) => void;
  resetUniforms: () => void;
  setTopology: (topology: ParticleTopology) => void;
  setQualityTier: (tier: QualityTier) => void;
  setTheme: (theme: EngineTheme) => void;
  toggleTheme: () => void;
  setPaused: (paused: boolean) => void;
  pulseImpulse: (nx?: number, ny?: number, dx?: number, dy?: number) => void;
  reseedFluid: () => void;
  setInspectorOpen: (open: boolean) => void;
  toggleInspector: () => void;
}

const EngineContext = createContext<EngineContextValue | null>(null);

export function EngineProvider({ children }: { children: ReactNode }) {
  const engineRef = useRef<EngineController | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const mountCancelledRef = useRef(false);

  const [telemetry, setTelemetry] = useState<EngineTelemetry>(INITIAL_TELEMETRY);
  const [fpsHistory, setFpsHistory] = useState<number[]>([]);
  const [uniforms, setUniforms] = useState<ShaderUniformConfig>({
    ...DEFAULT_SHADER_UNIFORMS,
  });
  const [inspectorOpen, setInspectorOpen] = useState(false);

  useEffect(() => {
    const resolved = resolveInitialTheme();
    document.documentElement.dataset.theme = resolved;
    engineRef.current?.setTheme(resolved);

    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handleOsThemeChange = () => {
      if (hasSavedThemePreference()) return;
      const next = resolveInitialTheme();
      document.documentElement.dataset.theme = next;
      setTelemetry((prev) => ({ ...prev, theme: next }));
      engineRef.current?.setTheme(next);
    };

    mq.addEventListener("change", handleOsThemeChange);
    return () => mq.removeEventListener("change", handleOsThemeChange);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "i" || event.key === "I" || event.key === "`") {
        event.preventDefault();
        setInspectorOpen((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const mountCanvas = useCallback((canvas: HTMLCanvasElement) => {
    canvasRef.current = canvas;
    mountCancelledRef.current = false;

    const bootEngine = async () => {
      // Dynamic import keeps Three.js (~600 KB) completely out of the initial critical bundle
      const { PortfolioEngine } = await import("@/engine/PortfolioEngine");
      if (mountCancelledRef.current || canvasRef.current !== canvas) return;

      if (!engineRef.current) {
        const instance = new PortfolioEngine();
        engineRef.current = instance;
        unsubscribeRef.current = instance.subscribeTelemetry((snapshot) => {
          setTelemetry(snapshot);
          if (snapshot.fps > 0 && !snapshot.paused) {
            setFpsHistory((prev) => {
              const next = prev.length >= 36 ? prev.slice(prev.length - 35) : [...prev];
              next.push(snapshot.fps);
              return next;
            });
          }
        });
      }

      const initialTheme = resolveInitialTheme();
      document.documentElement.dataset.theme = initialTheme;
      engineRef.current.mount({ canvas, initialTheme });
    };

    // Defer WebGL initialization until after First Contentful Paint so Hero & UI render immediately
    const ric =
      typeof window !== "undefined"
        ? (
            window as Window & {
              requestIdleCallback?: (
                cb: IdleRequestCallback,
                opts?: IdleRequestOptions,
              ) => number;
            }
          ).requestIdleCallback
        : undefined;

    if (typeof ric === "function") {
      ric(() => void bootEngine(), { timeout: 220 });
    } else {
      globalThis.setTimeout(() => void bootEngine(), 60);
    }
  }, []);

  const unmountCanvas = useCallback(() => {
    mountCancelledRef.current = true;
    canvasRef.current = null;
    engineRef.current?.unmount();
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    engineRef.current = null;
  }, []);

  const updateUniforms = useCallback((partial: Partial<ShaderUniformConfig>) => {
    engineRef.current?.setUniforms(partial);
    setUniforms((prev) => ({ ...prev, ...partial }));
  }, []);

  const resetUniforms = useCallback(() => {
    engineRef.current?.resetUniforms();
    setUniforms({ ...DEFAULT_SHADER_UNIFORMS });
  }, []);

  const setTopology = useCallback((topology: ParticleTopology) => {
    engineRef.current?.setTopology(topology);
  }, []);

  const setQualityTier = useCallback((tier: QualityTier) => {
    engineRef.current?.setQualityTier(tier);
  }, []);

  const setTheme = useCallback((theme: EngineTheme) => {
    saveThemePreference(theme);
    document.documentElement.dataset.theme = theme;
    setTelemetry((prev) => ({ ...prev, theme }));
    engineRef.current?.setTheme(theme);
  }, []);

  const toggleTheme = useCallback(() => {
    const current = engineRef.current?.getTelemetry().theme ?? resolveInitialTheme();
    const next: EngineTheme = current === "light" ? "dark" : "light";
    saveThemePreference(next);
    document.documentElement.dataset.theme = next;
    setTelemetry((prev) => ({ ...prev, theme: next }));
    engineRef.current?.setTheme(next);
  }, []);

  const setPaused = useCallback((paused: boolean) => {
    engineRef.current?.setPaused(paused);
  }, []);

  const pulseImpulse = useCallback((nx = 0.5, ny = 0.52, dx = 220, dy = 85) => {
    engineRef.current?.pulseImpulse(nx, ny, dx, dy);
  }, []);

  const reseedFluid = useCallback(() => {
    engineRef.current?.reseedFluid();
  }, []);

  const toggleInspector = useCallback(() => {
    setInspectorOpen((prev) => !prev);
  }, []);

  const value = useMemo<EngineContextValue>(
    () => ({
      telemetry,
      fpsHistory,
      uniforms,
      inspectorOpen,
      mountCanvas,
      unmountCanvas,
      updateUniforms,
      resetUniforms,
      setTopology,
      setQualityTier,
      setTheme,
      toggleTheme,
      setPaused,
      pulseImpulse,
      reseedFluid,
      setInspectorOpen,
      toggleInspector,
    }),
    [
      telemetry,
      fpsHistory,
      uniforms,
      inspectorOpen,
      mountCanvas,
      unmountCanvas,
      updateUniforms,
      resetUniforms,
      setTopology,
      setQualityTier,
      setTheme,
      toggleTheme,
      setPaused,
      pulseImpulse,
      reseedFluid,
      toggleInspector,
    ],
  );

  return <EngineContext.Provider value={value}>{children}</EngineContext.Provider>;
}

export function useEngine(): EngineContextValue {
  const ctx = useContext(EngineContext);
  if (!ctx) {
    throw new Error("useEngine must be used within an EngineProvider");
  }
  return ctx;
}
