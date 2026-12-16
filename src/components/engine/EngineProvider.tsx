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
import { PortfolioEngine } from "@/engine/PortfolioEngine";
import {
  DEFAULT_SHADER_UNIFORMS,
  type EngineTelemetry,
  type EngineTheme,
  type ParticleTopology,
  type QualityTier,
  type ShaderUniformConfig,
} from "@/engine/types";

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
  const engineRef = useRef<PortfolioEngine | null>(null);
  if (engineRef.current === null) {
    engineRef.current = new PortfolioEngine();
  }

  const [telemetry, setTelemetry] = useState<EngineTelemetry>(INITIAL_TELEMETRY);
  const [fpsHistory, setFpsHistory] = useState<number[]>([]);
  const [uniforms, setUniforms] = useState<ShaderUniformConfig>({
    ...DEFAULT_SHADER_UNIFORMS,
  });
  const [inspectorOpen, setInspectorOpen] = useState(false);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    const unsubscribe = engine.subscribeTelemetry((snapshot) => {
      setTelemetry(snapshot);
      if (snapshot.fps > 0 && !snapshot.paused) {
        setFpsHistory((prev) => {
          const next = prev.length >= 36 ? prev.slice(prev.length - 35) : [...prev];
          next.push(snapshot.fps);
          return next;
        });
      }
    });

    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = telemetry.theme;
  }, [telemetry.theme]);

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
    engineRef.current?.mount({ canvas });
  }, []);

  const unmountCanvas = useCallback(() => {
    engineRef.current?.unmount();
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
    engineRef.current?.setTheme(theme);
  }, []);

  const toggleTheme = useCallback(() => {
    const current = engineRef.current?.getTelemetry().theme ?? "light";
    engineRef.current?.setTheme(current === "light" ? "dark" : "light");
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
