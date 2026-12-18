"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Coins,
  Gift,
  HeartHandshake,
  Lock,
  LockOpen,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Users,
  Vault,
  Wallet,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import {
  affineReserve,
  affineSpotPrice,
  CURVE_PRESETS,
  formatShareCount,
  formatUsdc,
  LAUNCH_FLOOR_PRICE,
  quoteAffineBuy,
  quoteAffineSell,
  TARGET_CEILING_PRICE,
} from "@/lib/tidepoolMath";

const DEFAULT_PRESET = CURVE_PRESETS[0]!; // $5k Pool ($1.00 -> $2.00)
const FUNDING_GOAL_USDC = 250;

interface SceneMeta {
  id: number;
  short: string;
  title: string;
  summary: string;
  callout: string;
}

const SCENES: readonly SceneMeta[] = [
  {
    id: 0,
    short: "01 · Back Project",
    title: "Buy 100%-backed shares + optional Creator Patronage",
    summary:
      "A backer deposits $100 USDC. Your chosen Patronage Split (0%–50%, e.g. 10% = $10) routes straight to the Creator (or an all-or-nothing Funding Goal escrow). The remaining $90 locks in the 100%-backed Reserve and mints shares starting at a $1.00 anti-sniper floor.",
    callout: "$1.00 → $2.00 Affine Curve · Zero launch snipers",
  },
  {
    id: 1,
    short: "02 · Early Conviction",
    title: "Early Scouts lock in ~2× permanent USDC cashflow",
    summary:
      "An Early Scout puts $100 in at $1.00/sh (~100 shares). A Late Backer puts $100 in at $2.00/sh (~50 shares). After clearing a 3.5–7 day anti-sniper warmup lock, rewards pay per share—so the Early Scout permanently earns ~2× more USDC per dollar without selling.",
    callout: "3.5–7d Warmup Lock · Blocks last-second snipers",
  },
  {
    id: 2,
    short: "03 · 5% Exit Tax",
    title: "Anti-flipper exit tax rewards patient stakers—never panic dumps",
    summary:
      "When a short-term trader exits, the 100%-backed Reserve always covers their redemption: 95.0% goes back to the Seller in USDC, 4.5% (90% of the fee) streams straight to Conviction Stakers, 0.5% goes to Protocol Treasury (or 0% in public-goods mode), and 0.0% goes to the Creator.",
    callout: "95% Seller · 4.5% Stakers · 0.5% Treasury · 0% Creator",
  },
  {
    id: 3,
    short: "04 · Real-World Loop",
    title: "Royalties, merch splits, and grants stream 100% to stakers",
    summary:
      "When the filmmaker, band, or nonprofit succeeds, external USDC royalties or RetroPGF grants flow into TidepoolEngine and route 100% to active Conviction Stakers (0% leaks to unstaked speculators). Claim real USDC directly or Compound into more shares.",
    callout: "100% External Revenue → Stakers · Claim or Compound",
  },
];

type PacketTone = "cyan" | "magenta" | "amber" | "emerald";

interface FlowPacket {
  id: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  label: string;
  tone: PacketTone;
  delay: number;
}

interface TxBreakdown {
  title: string;
  tone: PacketTone;
  userLine: string;
  reserveLine: string;
  feeLine: string;
}

interface SimState {
  supply: number;
  reserve: number;
  traderUnstakedShares: number;
  earlyScoutShares: number; // Early Scout entered at $1.00 -> 100 sh
  lateBackerShares: number; // Late Backer entered near $2.00 -> 50 sh
  creatorRaisedUsdc: number;
  stakerClaimableUsdc: number;
  earlyScoutEarnedUsdc: number;
  lateBackerEarnedUsdc: number;
  stakerClaimedUsdc: number;
  treasuryUsdc: number;
  warmupState: "locked" | "active";
}

// Node centers in 600x348 SVG coordinate space
const NODE_POS = {
  backers: { x: 108, y: 78 },
  reserve: { x: 300, y: 158 },
  creator: { x: 492, y: 78 },
  stakers: { x: 486, y: 274 },
  treasury: { x: 114, y: 274 },
} as const;

function createInitialSim(): SimState {
  // Seeded with Early Scout (100 sh), Late Backer (50 sh), and active short-term traders (250 sh)
  // so every action (Buy, Sell 100 sh, Royalty Stream, Claim/Compound) works immediately.
  const initialSupply = 400;
  const initialReserve = affineReserve(initialSupply, DEFAULT_PRESET.slope);
  return {
    supply: initialSupply,
    reserve: initialReserve,
    traderUnstakedShares: 250,
    earlyScoutShares: 100,
    lateBackerShares: 50,
    creatorRaisedUsdc: 65,
    stakerClaimableUsdc: 18.5,
    earlyScoutEarnedUsdc: 12.33,
    lateBackerEarnedUsdc: 6.17,
    stakerClaimedUsdc: 0,
    treasuryUsdc: 2.05,
    warmupState: "active",
  };
}

function packetColors(tone: PacketTone): {
  stroke: string;
  fill: string;
  text: string;
} {
  switch (tone) {
    case "cyan":
      return {
        stroke: "var(--accent-cyan)",
        fill: "var(--bg-void)",
        text: "var(--accent-cyan)",
      };
    case "magenta":
      return {
        stroke: "var(--accent-magenta)",
        fill: "var(--bg-void)",
        text: "var(--accent-magenta)",
      };
    case "amber":
      return {
        stroke: "var(--accent-amber)",
        fill: "var(--bg-void)",
        text: "var(--accent-amber)",
      };
    case "emerald":
      return {
        stroke: "var(--accent-emerald)",
        fill: "var(--bg-void)",
        text: "var(--accent-emerald)",
      };
  }
}

export function TidepoolWalkthrough() {
  const prefersReduced = useReducedMotion();

  const [sceneIndex, setSceneIndex] = useState(0);
  const [autoPlay, setAutoPlay] = useState(false);
  const [patronageRate, setPatronageRate] = useState(0.1); // 10% default
  const [publicGoodsMode, setPublicGoodsMode] = useState(false); // 0.5% treasury vs 0%
  const [sim, setSim] = useState<SimState>(() => createInitialSim());
  const [packets, setPackets] = useState<FlowPacket[]>([]);
  const [pulseNonce, setPulseNonce] = useState(0);
  const [activeRoutes, setActiveRoutes] = useState<string[]>([]);
  const [zeroCreatorFlash, setZeroCreatorFlash] = useState(false);
  const [breakdown, setBreakdown] = useState<TxBreakdown>({
    title: "Live Protocol Ready — Try Any Action or Play Tour",
    tone: "cyan",
    userLine:
      "Backers hold 250 unstaked sh · Stakers hold 150 locked sh (Early 2× vs Late 1×)",
    reserveLine: `Project Reserve holds ${formatUsdc(affineReserve(400, DEFAULT_PRESET.slope))} (100% USDC-backed)`,
    feeLine:
      "Buy: optional Patronage → Creator · Sell: 5% Exit Tax → 90% Stakers / 10% Treasury",
  });

  const simRef = useRef<SimState>(sim);
  const autoStageRef = useRef(0);
  const clearPacketsTimerRef = useRef<number | null>(null);

  const commitSim = useCallback((next: SimState) => {
    simRef.current = next;
    setSim(next);
  }, []);

  const triggerAnimation = useCallback(
    (newPackets: FlowPacket[], routes: string[], flashZeroCreator = false) => {
      if (clearPacketsTimerRef.current !== null) {
        window.clearTimeout(clearPacketsTimerRef.current);
      }
      setPulseNonce((n) => n + 1);
      setPackets(newPackets);
      setActiveRoutes(routes);
      setZeroCreatorFlash(flashZeroCreator);
      clearPacketsTimerRef.current = window.setTimeout(() => {
        setPackets([]);
        setActiveRoutes([]);
        setZeroCreatorFlash(false);
      }, 2700);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (clearPacketsTimerRef.current !== null) {
        window.clearTimeout(clearPacketsTimerRef.current);
      }
    };
  }, []);

  const distributeToStakers = useCallback(
    (
      prev: SimState,
      amountUsdc: number,
    ): Pick<
      SimState,
      "stakerClaimableUsdc" | "earlyScoutEarnedUsdc" | "lateBackerEarnedUsdc"
    > => {
      const totalStaked = prev.earlyScoutShares + prev.lateBackerShares;
      const earlyRatio = totalStaked > 0 ? prev.earlyScoutShares / totalStaked : 2 / 3;
      const earlyAdd = amountUsdc * earlyRatio;
      const lateAdd = amountUsdc - earlyAdd;
      return {
        stakerClaimableUsdc: prev.stakerClaimableUsdc + amountUsdc,
        earlyScoutEarnedUsdc: prev.earlyScoutEarnedUsdc + earlyAdd,
        lateBackerEarnedUsdc: prev.lateBackerEarnedUsdc + lateAdd,
      };
    },
    [],
  );

  // Scene 1 Action: Back Project ($100 USDC deposit + Patronage Split)
  const handleBackProject = useCallback(
    (depositUsdc = 100, fromAuto = false) => {
      if (!fromAuto) setAutoPlay(false);
      setSceneIndex(0);
      const prev = simRef.current;
      const q = quoteAffineBuy(
        prev.supply,
        depositUsdc,
        patronageRate,
        DEFAULT_PRESET.slope,
      );

      commitSim({
        ...prev,
        supply: prev.supply + q.sharesMinted,
        reserve: prev.reserve + q.toReserveUsdc,
        traderUnstakedShares: prev.traderUnstakedShares + q.sharesMinted,
        creatorRaisedUsdc: prev.creatorRaisedUsdc + q.patronageUsdc,
      });

      const pct = Math.round(patronageRate * 100);
      const newPackets: FlowPacket[] = [
        {
          id: "buy-in",
          from: NODE_POS.backers,
          to: NODE_POS.reserve,
          label: `${formatUsdc(depositUsdc, 0)} USDC`,
          tone: "cyan",
          delay: 0,
        },
        {
          id: "buy-shares",
          from: NODE_POS.reserve,
          to: NODE_POS.backers,
          label: `+${formatShareCount(q.sharesMinted)} sh`,
          tone: "emerald",
          delay: 0.45,
        },
      ];
      const routes = ["backers-reserve"];
      if (q.patronageUsdc > 0) {
        newPackets.push({
          id: "buy-patronage",
          from: NODE_POS.reserve,
          to: NODE_POS.creator,
          label: `+${formatUsdc(q.patronageUsdc, 0)} (${pct}%)`,
          tone: "amber",
          delay: 0.45,
        });
        routes.push("reserve-creator");
      }

      triggerAnimation(newPackets, routes);
      setBreakdown({
        title: `Scene 1 · Backed Project (${formatUsdc(depositUsdc, 0)} Deposit)`,
        tone: "cyan",
        userLine: `Backer pays ${formatUsdc(depositUsdc)} → receives +${formatShareCount(q.sharesMinted)} shares (@ ${formatUsdc(q.avgPricePerShare, 3)}/sh)`,
        reserveLine: `Reserve +${formatUsdc(q.toReserveUsdc)} (100% backs new shares; spot ${formatUsdc(q.spotBefore, 2)} → ${formatUsdc(q.spotAfter, 2)})`,
        feeLine:
          q.patronageUsdc > 0
            ? `Creator Patronage (${pct}%): +${formatUsdc(q.patronageUsdc)} routed directly to Creator / Funding Goal`
            : "Creator Patronage set to 0% — 100% of deposit entered the Reserve",
      });
    },
    [commitSim, patronageRate, triggerAnimation],
  );

  // Scene 2 Action: Demonstrate Warmup Lock + Early vs Late Conviction
  const handleConvictionDemo = useCallback(
    (fromAuto = false) => {
      if (!fromAuto) setAutoPlay(false);
      setSceneIndex(1);
      const prev = simRef.current;

      commitSim({
        ...prev,
        warmupState: "locked",
      });

      triggerAnimation(
        [
          {
            id: "stake-early",
            from: NODE_POS.backers,
            to: NODE_POS.stakers,
            label: "Early: 100 sh (2×)",
            tone: "cyan",
            delay: 0,
          },
          {
            id: "stake-late",
            from: NODE_POS.backers,
            to: NODE_POS.stakers,
            label: "Late: 50 sh (1×)",
            tone: "amber",
            delay: 0.35,
          },
        ],
        ["backers-stakers"],
      );

      setBreakdown({
        title: "Scene 2 · Warmup Lock & 2× Early Conviction Advantage",
        tone: "amber",
        userLine:
          "Early Scout ($100 @ $1.00 = 100 sh) vs Late Backer ($100 @ $2.00 = 50 sh)",
        reserveLine:
          "Both stake in TidepoolStaker and clear the 3.5–7 day anti-sniper warmup lock",
        feeLine:
          "Rewards stream per share: Early Scout permanently earns 66.7% (2×) vs Late 33.3% (1×)",
      });

      window.setTimeout(() => {
        commitSim({ ...simRef.current, warmupState: "active" });
      }, 1150);
    },
    [commitSim, triggerAnimation],
  );

  // Scene 3 Action: Trader Sells Shares -> 5% Exit Tax Split Animation
  const handleTraderExit = useCallback(
    (sharesToSell = 100, fromAuto = false) => {
      if (!fromAuto) setAutoPlay(false);
      setSceneIndex(2);
      const prev = simRef.current;
      const available = Math.min(sharesToSell, prev.traderUnstakedShares);
      if (available < 1) {
        // Auto-seed a trader position if they sold everything, or inform cleanly
        setBreakdown({
          title: "No unstaked trader shares left — click Back $100 first",
          tone: "amber",
          userLine:
            "All remaining shares are locked by Conviction Stakers (earning USDC without selling)",
          reserveLine: `Reserve remains 100% backed at ${formatUsdc(prev.reserve)}`,
          feeLine:
            "Click 'Back $100' to add a short-term trader, then test the 5% exit tax",
        });
        return;
      }

      const q = quoteAffineSell(
        prev.supply,
        prev.reserve,
        available,
        DEFAULT_PRESET.slope,
        publicGoodsMode,
      );
      const stakerUpdate = distributeToStakers(prev, q.toStakersUsdc);

      commitSim({
        ...prev,
        supply: Math.max(0, prev.supply - q.sharesBurned),
        reserve: Math.max(0, prev.reserve - q.grossFromReserve),
        traderUnstakedShares: Math.max(0, prev.traderUnstakedShares - q.sharesBurned),
        treasuryUsdc: prev.treasuryUsdc + q.toTreasuryUsdc,
        warmupState: "active",
        ...stakerUpdate,
      });

      const newPackets: FlowPacket[] = [
        {
          id: "sell-burn",
          from: NODE_POS.backers,
          to: NODE_POS.reserve,
          label: `Burn ${formatShareCount(q.sharesBurned, 0)} sh`,
          tone: "magenta",
          delay: 0,
        },
        {
          id: "sell-user",
          from: NODE_POS.reserve,
          to: NODE_POS.backers,
          label: `95% → ${formatUsdc(q.sellerReceivesUsdc)}`,
          tone: "cyan",
          delay: 0.48,
        },
        {
          id: "sell-stakers",
          from: NODE_POS.reserve,
          to: NODE_POS.stakers,
          label: `${publicGoodsMode ? "5.0%" : "4.5%"} → ${formatUsdc(q.toStakersUsdc)}`,
          tone: "magenta",
          delay: 0.48,
        },
      ];
      const routes = ["backers-reserve", "reserve-stakers"];
      if (!publicGoodsMode && q.toTreasuryUsdc > 0) {
        newPackets.push({
          id: "sell-treasury",
          from: NODE_POS.reserve,
          to: NODE_POS.treasury,
          label: `0.5% → ${formatUsdc(q.toTreasuryUsdc)}`,
          tone: "amber",
          delay: 0.56,
        });
        routes.push("reserve-treasury");
      }

      triggerAnimation(newPackets, routes, true);
      setBreakdown({
        title: `Scene 3 · Trader Exits ${formatShareCount(q.sharesBurned, 0)} sh (5% Exit Tax Split)`,
        tone: "magenta",
        userLine: `Seller burns ${formatShareCount(q.sharesBurned, 0)} sh → receives ${formatUsdc(q.sellerReceivesUsdc)} USDC (95.0%)`,
        reserveLine: `Reserve releases ${formatUsdc(q.grossFromReserve)} (100% covered; spot ${formatUsdc(q.spotBefore, 2)} → ${formatUsdc(q.spotAfter, 2)})`,
        feeLine: publicGoodsMode
          ? `5% Fee (${formatUsdc(q.totalFeeUsdc)}): 100% (${formatUsdc(q.toStakersUsdc)}) → Stakers · 0% Treasury · 0% Creator`
          : `5% Fee (${formatUsdc(q.totalFeeUsdc)}): ${formatUsdc(q.toStakersUsdc)} (90%) → Stakers · ${formatUsdc(q.toTreasuryUsdc)} (10%) → Treasury · $0 → Creator`,
      });
    },
    [commitSim, distributeToStakers, publicGoodsMode, triggerAnimation],
  );

  // Scene 4 Action: Creator Streams External Royalties / RetroPGF Grant (100% to Stakers)
  const handleStreamRoyalties = useCallback(
    (grantUsdc = 200, fromAuto = false) => {
      if (!fromAuto) setAutoPlay(false);
      setSceneIndex(3);
      const prev = simRef.current;
      const stakerUpdate = distributeToStakers(prev, grantUsdc);

      commitSim({
        ...prev,
        warmupState: "active",
        ...stakerUpdate,
      });

      const totalStaked = prev.earlyScoutShares + prev.lateBackerShares;
      const earlyShare = grantUsdc * (prev.earlyScoutShares / Math.max(1, totalStaked));
      const lateShare = grantUsdc - earlyShare;

      triggerAnimation(
        [
          {
            id: "royalty-in",
            from: NODE_POS.creator,
            to: NODE_POS.reserve,
            label: `${formatUsdc(grantUsdc, 0)} Royalty`,
            tone: "emerald",
            delay: 0,
          },
          {
            id: "royalty-stakers",
            from: NODE_POS.reserve,
            to: NODE_POS.stakers,
            label: `100% → ${formatUsdc(grantUsdc, 0)}`,
            tone: "cyan",
            delay: 0.48,
          },
        ],
        ["reserve-creator", "reserve-stakers"],
      );

      setBreakdown({
        title: `Scene 4 · Real-World Revenue (${formatUsdc(grantUsdc, 0)} Royalties / Grant)`,
        tone: "emerald",
        userLine: `0% leaks to unstaked traders — 100% streams straight to active Conviction Stakers`,
        reserveLine: `Reserve stays untouched at ${formatUsdc(prev.reserve)} (shares never need to be sold)`,
        feeLine: `Early Scout earns +${formatUsdc(earlyShare)} (2×) · Late Backer earns +${formatUsdc(lateShare)} (1×)`,
      });
    },
    [commitSim, distributeToStakers, triggerAnimation],
  );

  // Direct Donation (100% to Creator, 0 shares minted)
  const handleDirectDonate = useCallback(() => {
    setAutoPlay(false);
    setSceneIndex(0);
    const prev = simRef.current;
    const donation = 50;
    commitSim({
      ...prev,
      creatorRaisedUsdc: prev.creatorRaisedUsdc + donation,
    });
    triggerAnimation(
      [
        {
          id: "direct-donate",
          from: NODE_POS.backers,
          to: NODE_POS.creator,
          label: `Donate ${formatUsdc(donation, 0)} (100%)`,
          tone: "amber",
          delay: 0,
        },
      ],
      ["backers-creator"],
    );
    setBreakdown({
      title: `Direct Donation (${formatUsdc(donation, 0)} — 0 Shares Minted)`,
      tone: "amber",
      userLine: `Supporter sends ${formatUsdc(donation)} directly with zero curve impact`,
      reserveLine: `Reserve unchanged (${formatUsdc(prev.reserve)}) · Supply unchanged`,
      feeLine: `100% (${formatUsdc(donation)}) routes directly to Creator / Funding Goal`,
    });
  }, [commitSim, triggerAnimation]);

  // Staker Claims real USDC without selling shares
  const handleClaimUsdc = useCallback(() => {
    setAutoPlay(false);
    setSceneIndex(3);
    const prev = simRef.current;
    if (prev.stakerClaimableUsdc < 0.01) return;
    const claimed = prev.stakerClaimableUsdc;

    commitSim({
      ...prev,
      stakerClaimableUsdc: 0,
      stakerClaimedUsdc: prev.stakerClaimedUsdc + claimed,
    });

    triggerAnimation(
      [
        {
          id: "claim-out",
          from: NODE_POS.stakers,
          to: NODE_POS.backers,
          label: `Claim ${formatUsdc(claimed)}`,
          tone: "emerald",
          delay: 0,
        },
      ],
      ["backers-stakers"],
    );

    setBreakdown({
      title: `Stakers Claimed ${formatUsdc(claimed)} Real USDC`,
      tone: "emerald",
      userLine: `Stakers withdrew ${formatUsdc(claimed)} USDC directly to their wallets`,
      reserveLine: `0 shares sold — Reserve (${formatUsdc(prev.reserve)}) & staked positions stay 100% intact`,
      feeLine: `Lifetime claimed cashflow: ${formatUsdc(prev.stakerClaimedUsdc + claimed)}`,
    });
  }, [commitSim, triggerAnimation]);

  // Staker Compounds claimable USDC back into more staked shares
  const handleCompound = useCallback(() => {
    setAutoPlay(false);
    setSceneIndex(3);
    const prev = simRef.current;
    if (prev.stakerClaimableUsdc < 0.01) return;
    const reinvest = prev.stakerClaimableUsdc;
    const q = quoteAffineBuy(prev.supply, reinvest, 0, DEFAULT_PRESET.slope);
    const totalStaked = prev.earlyScoutShares + prev.lateBackerShares;
    const earlyRatio = totalStaked > 0 ? prev.earlyScoutShares / totalStaked : 2 / 3;

    commitSim({
      ...prev,
      supply: prev.supply + q.sharesMinted,
      reserve: prev.reserve + q.toReserveUsdc,
      stakerClaimableUsdc: 0,
      earlyScoutShares: prev.earlyScoutShares + q.sharesMinted * earlyRatio,
      lateBackerShares: prev.lateBackerShares + q.sharesMinted * (1 - earlyRatio),
    });

    triggerAnimation(
      [
        {
          id: "comp-in",
          from: NODE_POS.stakers,
          to: NODE_POS.reserve,
          label: `Reinvest ${formatUsdc(reinvest)}`,
          tone: "cyan",
          delay: 0,
        },
        {
          id: "comp-mint",
          from: NODE_POS.reserve,
          to: NODE_POS.stakers,
          label: `+${formatShareCount(q.sharesMinted)} sh`,
          tone: "emerald",
          delay: 0.48,
        },
      ],
      ["reserve-stakers"],
    );

    setBreakdown({
      title: `Compounded ${formatUsdc(reinvest)} into +${formatShareCount(q.sharesMinted)} Staked Shares`,
      tone: "cyan",
      userLine: `Stakers converted yield into +${formatShareCount(q.sharesMinted)} more locked shares`,
      reserveLine: `Reserve grew +${formatUsdc(q.toReserveUsdc)} → ${formatUsdc(prev.reserve + q.toReserveUsdc)} (spot ${formatUsdc(q.spotAfter, 2)})`,
      feeLine: "0% Patronage on compound — 100% strengthens the project reserve",
    });
  }, [commitSim, triggerAnimation]);

  const handleReset = useCallback(() => {
    setAutoPlay(false);
    setSceneIndex(0);
    setPackets([]);
    setActiveRoutes([]);
    setZeroCreatorFlash(false);
    const fresh = createInitialSim();
    commitSim(fresh);
    setBreakdown({
      title: "Simulation Reset — Ready to Explore",
      tone: "cyan",
      userLine:
        "Backers hold 250 unstaked sh · Stakers hold 150 locked sh (Early 2× vs Late 1×)",
      reserveLine: `Project Reserve holds ${formatUsdc(fresh.reserve)} (100% USDC-backed)`,
      feeLine:
        "Click any action below or press 'Play 4-Scene Demo' to watch fees flow live",
    });
  }, [commitSim]);

  // Guided 4-Scene Auto-Play Tour (pure setInterval, zero RAF strain)
  useEffect(() => {
    if (!autoPlay) return;

    const runStage = (stage: number) => {
      switch (stage) {
        case 0:
          handleBackProject(100, true);
          break;
        case 1:
          handleConvictionDemo(true);
          break;
        case 2:
          handleTraderExit(100, true);
          break;
        case 3:
          handleStreamRoyalties(200, true);
          break;
        default:
          setAutoPlay(false);
          break;
      }
    };

    autoStageRef.current = 0;
    const kick = window.setTimeout(() => runStage(0), 80);
    const timer = window.setInterval(() => {
      autoStageRef.current += 1;
      if (autoStageRef.current > 3) {
        setAutoPlay(false);
        return;
      }
      runStage(autoStageRef.current);
    }, 3100);

    return () => {
      window.clearTimeout(kick);
      window.clearInterval(timer);
    };
  }, [
    autoPlay,
    handleBackProject,
    handleConvictionDemo,
    handleStreamRoyalties,
    handleTraderExit,
  ]);

  const activeScene = SCENES[sceneIndex] ?? SCENES[0]!;
  const spot = affineSpotPrice(sim.supply, DEFAULT_PRESET.slope);
  const curveProgress = Math.min(
    1,
    Math.max(
      0,
      (spot - LAUNCH_FLOOR_PRICE) / (TARGET_CEILING_PRICE - LAUNCH_FLOOR_PRICE),
    ),
  );
  const goalPct = Math.min(
    100,
    Math.round((sim.creatorRaisedUsdc / FUNDING_GOAL_USDC) * 100),
  );
  const totalStakedShares = sim.earlyScoutShares + sim.lateBackerShares;
  const earlyPct = Math.round(
    (sim.earlyScoutShares / Math.max(1, totalStakedShares)) * 100,
  );
  const latePct = 100 - earlyPct;

  const isRouteActive = (id: string) => activeRoutes.includes(id);

  return (
    <div className="space-y-5 border-t border-hairline pt-6">
      {/* One-Line Pitch + 4-Scene Story Stepper */}
      <div className="rounded-xl border border-hairline bg-void/55 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="Tidepool Protocol 4-scene walkthrough"
          >
            {SCENES.map((scene, idx) => {
              const active = idx === sceneIndex;
              return (
                <button
                  key={scene.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setAutoPlay(false);
                    setSceneIndex(idx);
                    if (idx === 1) handleConvictionDemo(false);
                  }}
                  className={cn(
                    "cursor-pointer rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors",
                    active
                      ? "border-cyan-signal/60 bg-cyan-signal/15 font-semibold text-ink"
                      : "border-hairline bg-surface/50 text-slate-muted hover:border-hairline-strong hover:text-ink",
                  )}
                >
                  {scene.short}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setAutoPlay((prev) => !prev)}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1 font-mono text-[11px] font-medium transition-colors",
                autoPlay
                  ? "border-magenta-signal/60 bg-magenta-signal/15 text-magenta-signal"
                  : "border-cyan-signal/50 bg-cyan-signal/12 text-cyan-signal hover:bg-cyan-signal/20",
              )}
            >
              {autoPlay ? (
                <>
                  <Pause className="h-3 w-3" />
                  <span>Pause Demo</span>
                </>
              ) : (
                <>
                  <Play className="h-3 w-3" />
                  <span>Play 4-Scene Demo</span>
                </>
              )}
            </button>

            <button
              type="button"
              aria-label="Previous scene"
              onClick={() => {
                setAutoPlay(false);
                setSceneIndex((prev) => (prev - 1 + SCENES.length) % SCENES.length);
              }}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-hairline bg-surface/60 text-slate-muted transition-colors hover:border-hairline-strong hover:text-ink"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Next scene"
              onClick={() => {
                setAutoPlay(false);
                setSceneIndex((prev) => (prev + 1) % SCENES.length);
              }}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-hairline bg-surface/60 text-slate-muted transition-colors hover:border-hairline-strong hover:text-ink"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeScene.id}
            initial={prefersReduced ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: 0.18 }}
            className="mt-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-end"
          >
            <div className="space-y-1">
              <h4 className="font-display text-sm font-semibold text-ink sm:text-base">
                {activeScene.title}
              </h4>
              <p className="max-w-3xl text-xs leading-relaxed text-slate-muted sm:text-sm">
                {activeScene.summary}
              </p>
            </div>
            <span className="shrink-0 self-start rounded-md border border-hairline bg-surface/75 px-2.5 py-1 font-mono text-[10.5px] text-cyan-signal sm:self-end">
              {activeScene.callout}
            </span>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Main Stage: 4-Node Animated Protocol Flow SVG + Explicit Breakdown & Controls */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: 4-Node Animated Value & Fee-Routing Diagram */}
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-hairline bg-void/65 p-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-[11px] text-slate-muted">
              <Sparkles className="h-3.5 w-3.5 text-cyan-signal" />
              <span>LIVE PROTOCOL VALUE &amp; FEE FLOW</span>
            </div>
            <span className="rounded-full border border-hairline bg-surface/70 px-2.5 py-0.5 font-mono text-[10px] text-slate-muted">
              Spot <strong className="text-cyan-signal">{formatUsdc(spot, 3)}</strong> /
              sh · Floor $1.00
            </span>
          </div>

          <div className="w-full overflow-hidden rounded-lg border border-hairline bg-surface/40">
            <svg
              viewBox="0 0 600 348"
              className="h-auto w-full select-none"
              role="img"
              aria-label="Animated Tidepool Protocol diagram showing Backers, Project Reserve, Creator Funding Goal, Conviction Stakers, and Protocol Treasury"
            >
              {/* Connecting Routing Tracks */}
              <g fill="none" strokeLinecap="round">
                {/* Backers <-> Project Reserve */}
                <line
                  x1={NODE_POS.backers.x + 68}
                  y1={NODE_POS.backers.y + 18}
                  x2={NODE_POS.reserve.x - 76}
                  y2={NODE_POS.reserve.y - 12}
                  stroke={
                    isRouteActive("backers-reserve")
                      ? "var(--accent-cyan)"
                      : "var(--border-hairline-strong)"
                  }
                  strokeWidth={isRouteActive("backers-reserve") ? 2.5 : 1.5}
                  strokeDasharray="4 4"
                />

                {/* Project Reserve <-> Creator (Patronage & Royalties) */}
                <line
                  x1={NODE_POS.reserve.x + 76}
                  y1={NODE_POS.reserve.y - 12}
                  x2={NODE_POS.creator.x - 68}
                  y2={NODE_POS.creator.y + 18}
                  stroke={
                    isRouteActive("reserve-creator")
                      ? "var(--accent-amber)"
                      : "var(--border-hairline-strong)"
                  }
                  strokeWidth={isRouteActive("reserve-creator") ? 2.5 : 1.5}
                  strokeDasharray="4 4"
                />

                {/* Direct Donate line: Backers -> Creator (top subtle arc) */}
                <line
                  x1={NODE_POS.backers.x + 86}
                  y1={NODE_POS.backers.y - 12}
                  x2={NODE_POS.creator.x - 86}
                  y2={NODE_POS.creator.y - 12}
                  stroke={
                    isRouteActive("backers-creator")
                      ? "var(--accent-amber)"
                      : "var(--border-hairline)"
                  }
                  strokeWidth={isRouteActive("backers-creator") ? 2.2 : 1}
                  strokeDasharray="3 5"
                />

                {/* Project Reserve -> Conviction Stakers (Exit Tax 90% + Royalties 100%) */}
                <line
                  x1={NODE_POS.reserve.x + 62}
                  y1={NODE_POS.reserve.y + 42}
                  x2={NODE_POS.stakers.x - 74}
                  y2={NODE_POS.stakers.y - 16}
                  stroke={
                    isRouteActive("reserve-stakers")
                      ? "var(--accent-magenta)"
                      : "var(--border-hairline-strong)"
                  }
                  strokeWidth={isRouteActive("reserve-stakers") ? 2.5 : 1.5}
                  strokeDasharray="4 4"
                />

                {/* Project Reserve -> Protocol Treasury (0.5% / 10% of fee) */}
                <line
                  x1={NODE_POS.reserve.x - 62}
                  y1={NODE_POS.reserve.y + 42}
                  x2={NODE_POS.treasury.x + 68}
                  y2={NODE_POS.treasury.y - 14}
                  stroke={
                    isRouteActive("reserve-treasury")
                      ? "var(--accent-amber)"
                      : "var(--border-hairline-strong)"
                  }
                  strokeWidth={isRouteActive("reserve-treasury") ? 2.5 : 1.3}
                  strokeDasharray="4 4"
                />

                {/* Backers <-> Conviction Stakers (Staking / Claiming) */}
                <line
                  x1={NODE_POS.backers.x + 30}
                  y1={NODE_POS.backers.y + 44}
                  x2={NODE_POS.stakers.x - 94}
                  y2={NODE_POS.stakers.y - 18}
                  stroke={
                    isRouteActive("backers-stakers")
                      ? "var(--accent-emerald)"
                      : "var(--border-hairline)"
                  }
                  strokeWidth={isRouteActive("backers-stakers") ? 2 : 1}
                  strokeDasharray="2 5"
                  opacity="0.7"
                />
              </g>

              {/* Static Subtle Route Labels */}
              <text
                x="300"
                y="56"
                textAnchor="middle"
                fill="var(--text-subtle)"
                fontSize="8.5"
                fontFamily="var(--font-mono), monospace"
              >
                OPTIONAL 100% DIRECT DONATION
              </text>

              {/* NODE 1: BACKERS (Top-Left) */}
              <g
                transform={`translate(${NODE_POS.backers.x - 86}, ${NODE_POS.backers.y - 42})`}
              >
                <rect
                  width="172"
                  height="84"
                  rx="10"
                  fill="var(--bg-void)"
                  fillOpacity="0.92"
                  stroke={
                    sceneIndex === 0 || sceneIndex === 2
                      ? "var(--accent-cyan)"
                      : "var(--border-hairline-strong)"
                  }
                  strokeWidth={sceneIndex === 0 || sceneIndex === 2 ? 1.6 : 1}
                />
                <text
                  x="12"
                  y="20"
                  fill="var(--accent-cyan)"
                  fontSize="9"
                  fontWeight="700"
                  fontFamily="var(--font-mono), monospace"
                >
                  01 · BACKERS
                </text>
                <text
                  x="12"
                  y="36"
                  fill="var(--text-primary)"
                  fontSize="11"
                  fontWeight="600"
                  fontFamily="var(--font-sans), sans-serif"
                >
                  Scouts &amp; Traders
                </text>
                <text
                  x="12"
                  y="56"
                  fill="var(--text-muted)"
                  fontSize="9.5"
                  fontFamily="var(--font-mono), monospace"
                >
                  Unstaked: {formatShareCount(sim.traderUnstakedShares, 0)} sh
                </text>
                <text
                  x="12"
                  y="72"
                  fill="var(--text-subtle)"
                  fontSize="8.5"
                  fontFamily="var(--font-mono), monospace"
                >
                  Buy shares or exit anytime
                </text>
              </g>

              {/* NODE 2: PROJECT RESERVE / TIDEPOOL ENGINE (Center) */}
              <g
                transform={`translate(${NODE_POS.reserve.x - 94}, ${NODE_POS.reserve.y - 54})`}
              >
                <rect
                  width="188"
                  height="108"
                  rx="12"
                  fill="var(--bg-void)"
                  fillOpacity="0.96"
                  stroke="var(--accent-cyan)"
                  strokeWidth="1.8"
                />
                <text
                  x="94"
                  y="19"
                  textAnchor="middle"
                  fill="var(--accent-cyan)"
                  fontSize="9"
                  fontWeight="700"
                  fontFamily="var(--font-mono), monospace"
                >
                  02 · TIDEPOOL ENGINE
                </text>
                <text
                  x="94"
                  y="38"
                  textAnchor="middle"
                  fill="var(--text-primary)"
                  fontSize="14"
                  fontWeight="700"
                  fontFamily="var(--font-mono), monospace"
                >
                  {formatUsdc(sim.reserve)}
                </text>
                <text
                  x="94"
                  y="52"
                  textAnchor="middle"
                  fill="var(--text-muted)"
                  fontSize="8.5"
                  fontFamily="var(--font-mono), monospace"
                >
                  100% USDC Reserve · {formatShareCount(sim.supply, 0)} sh
                </text>

                {/* Mini Affine Linear Curve Gauge ($1.00 -> $2.00) */}
                <g transform="translate(18, 62)">
                  <rect
                    width="152"
                    height="34"
                    rx="6"
                    fill="var(--bg-surface)"
                    stroke="var(--border-hairline)"
                  />
                  <line
                    x1="12"
                    y1="24"
                    x2="140"
                    y2="10"
                    stroke="var(--text-subtle)"
                    strokeDasharray="3 3"
                    strokeWidth="1.2"
                  />
                  <line
                    x1="12"
                    y1="24"
                    x2={12 + curveProgress * 128}
                    y2={24 - curveProgress * 14}
                    stroke="var(--accent-cyan)"
                    strokeWidth="2.2"
                  />
                  <circle
                    cx={12 + curveProgress * 128}
                    cy={24 - curveProgress * 14}
                    r="3.5"
                    fill="var(--accent-cyan)"
                  />
                  <text
                    x="12"
                    y="12"
                    fill="var(--text-subtle)"
                    fontSize="7.5"
                    fontFamily="var(--font-mono), monospace"
                  >
                    $1.00 floor
                  </text>
                  <text
                    x="140"
                    y="29"
                    textAnchor="end"
                    fill="var(--accent-cyan)"
                    fontSize="7.5"
                    fontWeight="600"
                    fontFamily="var(--font-mono), monospace"
                  >
                    $2.00 target
                  </text>
                </g>
              </g>

              {/* NODE 3: CREATOR / NONPROFIT + FUNDING GOAL METER (Top-Right) */}
              <g
                transform={`translate(${NODE_POS.creator.x - 86}, ${NODE_POS.creator.y - 42})`}
              >
                <rect
                  width="172"
                  height="84"
                  rx="10"
                  fill="var(--bg-void)"
                  fillOpacity="0.92"
                  stroke={
                    sceneIndex === 0 || sceneIndex === 3
                      ? "var(--accent-amber)"
                      : "var(--border-hairline-strong)"
                  }
                  strokeWidth={sceneIndex === 0 || sceneIndex === 3 ? 1.6 : 1}
                />
                <text
                  x="12"
                  y="20"
                  fill="var(--accent-amber)"
                  fontSize="9"
                  fontWeight="700"
                  fontFamily="var(--font-mono), monospace"
                >
                  03 · CREATOR / ORG
                </text>
                <text
                  x="12"
                  y="36"
                  fill="var(--text-primary)"
                  fontSize="11"
                  fontWeight="600"
                  fontFamily="var(--font-sans), sans-serif"
                >
                  Upfront Funding Goal
                </text>
                {/* Funding Goal Progress Bar */}
                <rect
                  x="12"
                  y="46"
                  width="148"
                  height="8"
                  rx="4"
                  fill="var(--bg-surface)"
                  stroke="var(--border-hairline)"
                />
                <rect
                  x="12"
                  y="46"
                  width={Math.max(4, (goalPct / 100) * 148)}
                  height="8"
                  rx="4"
                  fill="var(--accent-amber)"
                  className="transition-all duration-300"
                />
                <text
                  x="12"
                  y="70"
                  fill="var(--text-muted)"
                  fontSize="9"
                  fontFamily="var(--font-mono), monospace"
                >
                  {formatUsdc(sim.creatorRaisedUsdc, 0)} / ${FUNDING_GOAL_USDC} ({goalPct}
                  %)
                </text>
              </g>

              {/* NODE 4: CONVICTION STAKERS (Bottom-Right) */}
              <g
                transform={`translate(${NODE_POS.stakers.x - 94}, ${NODE_POS.stakers.y - 48})`}
              >
                <rect
                  width="188"
                  height="96"
                  rx="10"
                  fill="var(--bg-void)"
                  fillOpacity="0.92"
                  stroke={
                    sceneIndex === 1 || sceneIndex === 2 || sceneIndex === 3
                      ? "var(--accent-magenta)"
                      : "var(--border-hairline-strong)"
                  }
                  strokeWidth={sceneIndex >= 1 ? 1.6 : 1}
                />
                <text
                  x="12"
                  y="19"
                  fill="var(--accent-magenta)"
                  fontSize="9"
                  fontWeight="700"
                  fontFamily="var(--font-mono), monospace"
                >
                  04 · CONVICTION STAKERS
                </text>
                <text
                  x="12"
                  y="36"
                  fill="var(--text-primary)"
                  fontSize="11"
                  fontWeight="600"
                  fontFamily="var(--font-sans), sans-serif"
                >
                  {formatShareCount(totalStakedShares, 0)} Locked Shares
                </text>
                <text
                  x="12"
                  y="54"
                  fill="var(--accent-emerald)"
                  fontSize="10.5"
                  fontWeight="700"
                  fontFamily="var(--font-mono), monospace"
                >
                  Claimable: {formatUsdc(sim.stakerClaimableUsdc)}
                </text>
                <rect
                  x="12"
                  y="64"
                  width="164"
                  height="20"
                  rx="5"
                  fill="var(--bg-surface)"
                  stroke={
                    sim.warmupState === "locked"
                      ? "var(--accent-amber)"
                      : "var(--border-hairline)"
                  }
                />
                <text
                  x="94"
                  y="77"
                  textAnchor="middle"
                  fill={
                    sim.warmupState === "locked"
                      ? "var(--accent-amber)"
                      : "var(--text-muted)"
                  }
                  fontSize="8.5"
                  fontWeight="600"
                  fontFamily="var(--font-mono), monospace"
                >
                  {sim.warmupState === "locked"
                    ? "⏳ 3.5–7d Warmup Lock Active"
                    : "✓ Warmup Passed · Earning USDC"}
                </text>
              </g>

              {/* SUB-NODE: PROTOCOL TREASURY (Bottom-Left) */}
              <g
                transform={`translate(${NODE_POS.treasury.x - 86}, ${NODE_POS.treasury.y - 36})`}
              >
                <rect
                  width="172"
                  height="72"
                  rx="10"
                  fill="var(--bg-void)"
                  fillOpacity="0.88"
                  stroke={
                    isRouteActive("reserve-treasury")
                      ? "var(--accent-amber)"
                      : "var(--border-hairline)"
                  }
                />
                <text
                  x="12"
                  y="20"
                  fill="var(--text-subtle)"
                  fontSize="8.5"
                  fontWeight="700"
                  fontFamily="var(--font-mono), monospace"
                >
                  PROTOCOL TREASURY
                </text>
                <text
                  x="12"
                  y="40"
                  fill="var(--text-primary)"
                  fontSize="12"
                  fontWeight="700"
                  fontFamily="var(--font-mono), monospace"
                >
                  {formatUsdc(sim.treasuryUsdc)}
                </text>
                <text
                  x="12"
                  y="57"
                  fill="var(--text-subtle)"
                  fontSize="8.5"
                  fontFamily="var(--font-mono), monospace"
                >
                  {publicGoodsMode
                    ? "Public Goods Mode (0.0%)"
                    : "0.5% of exit (10% of fee)"}
                </text>
              </g>

              {/* Zero Creator Dump-Profit Callout (rendered above nodes, centered under Creator) */}
              {zeroCreatorFlash && (
                <g transform="translate(492, 140)">
                  <rect
                    x="-62"
                    y="-10"
                    width="124"
                    height="20"
                    rx="10"
                    fill="var(--bg-void)"
                    stroke="var(--text-subtle)"
                    strokeDasharray="3 2"
                  />
                  <text
                    x="0"
                    y="3.5"
                    textAnchor="middle"
                    fill="var(--text-muted)"
                    fontSize="8.5"
                    fontWeight="600"
                    fontFamily="var(--font-mono), monospace"
                  >
                    0.0% Creator on exit
                  </text>
                </g>
              )}

              {/* ANIMATED TRAVELING VALUE & FEE PACKETS (Zero RAF loop — event-triggered only) */}
              {!prefersReduced &&
                packets.map((pkt) => {
                  const style = packetColors(pkt.tone);
                  return (
                    <motion.g
                      key={`${pulseNonce}-${pkt.id}`}
                      initial={{ x: pkt.from.x, y: pkt.from.y, opacity: 0, scale: 0.9 }}
                      animate={{
                        x: [pkt.from.x, pkt.to.x],
                        y: [pkt.from.y, pkt.to.y],
                        opacity: [0, 1, 1, 0],
                        scale: [0.92, 1.04, 1, 0.92],
                      }}
                      transition={{
                        duration: 1.35,
                        delay: pkt.delay,
                        times: [0, 0.14, 0.84, 1],
                        ease: "easeInOut",
                      }}
                    >
                      <rect
                        x="-56"
                        y="-12"
                        width="112"
                        height="24"
                        rx="12"
                        fill={style.fill}
                        stroke={style.stroke}
                        strokeWidth="1.6"
                      />
                      <text
                        x="0"
                        y="3.5"
                        textAnchor="middle"
                        fill={style.text}
                        fontSize="9.5"
                        fontWeight="700"
                        fontFamily="var(--font-mono), monospace"
                      >
                        {pkt.label}
                      </text>
                    </motion.g>
                  );
                })}
            </svg>
          </div>

          {/* Explicit User vs. Reserve vs. Fee Breakdown Box */}
          <div
            className={cn(
              "rounded-lg border bg-surface/55 p-3 font-mono text-[11px]",
              breakdown.tone === "cyan" && "border-cyan-signal/40",
              breakdown.tone === "magenta" && "border-magenta-signal/40",
              breakdown.tone === "amber" && "border-amber-signal/40",
              breakdown.tone === "emerald" && "border-emerald-signal/45",
            )}
          >
            <p className="mb-1.5 font-semibold text-ink">{breakdown.title}</p>
            <div className="space-y-1 text-[10.5px] leading-relaxed">
              <p className="text-slate-muted">
                <span className="text-cyan-signal">USER: </span>
                {breakdown.userLine}
              </p>
              <p className="text-slate-muted">
                <span className="text-ink">RESERVE: </span>
                {breakdown.reserveLine}
              </p>
              <p className="text-slate-muted">
                <span className="text-amber-signal">FEES / FLOW: </span>
                {breakdown.feeLine}
              </p>
            </div>
          </div>
        </div>

        {/* Right: Early vs Late Yield Proof + Interactive Protocol Actions */}
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-hairline bg-void/65 p-4 lg:col-span-5">
          {/* Scene 2 Live Proof: Early Scout vs Late Backer Conviction Meter */}
          <div className="space-y-2.5 rounded-lg border border-hairline bg-surface/50 p-3">
            <div className="flex items-center justify-between font-mono text-[10px]">
              <span className="inline-flex items-center gap-1.5 tracking-[0.12em] text-slate-subtle uppercase">
                <Users className="h-3 w-3 text-cyan-signal" />
                Staker Cashflow Split
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] text-cyan-signal">
                {sim.warmupState === "locked" ? (
                  <>
                    <Lock className="h-3 w-3 text-amber-signal" />
                    <span className="text-amber-signal">Warmup Lock</span>
                  </>
                ) : (
                  <>
                    <LockOpen className="h-3 w-3" />
                    <span>~2× Early Edge</span>
                  </>
                )}
              </span>
            </div>

            <div className="space-y-2 font-mono text-[10.5px]">
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-ink">
                    Early Scout <span className="text-slate-subtle">($100 @ $1.00)</span>
                  </span>
                  <span className="font-semibold text-cyan-signal">
                    {formatUsdc(sim.earlyScoutEarnedUsdc)} ({earlyPct}%)
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-void/80">
                  <div
                    className="h-full rounded-full bg-cyan-signal transition-all duration-300"
                    style={{ width: `${earlyPct}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-ink">
                    Late Backer <span className="text-slate-subtle">($100 @ $2.00)</span>
                  </span>
                  <span className="font-semibold text-slate-muted">
                    {formatUsdc(sim.lateBackerEarnedUsdc)} ({latePct}%)
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-void/80">
                  <div
                    className="h-full rounded-full bg-magenta-signal/70 transition-all duration-300"
                    style={{ width: `${latePct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Protocol Parameter Controls: Patronage Split & Public Goods Toggle */}
          <div className="space-y-2.5 rounded-lg border border-hairline bg-surface/40 p-3">
            <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
              <span className="text-slate-subtle uppercase">Creator Patronage Split</span>
              <div className="inline-flex rounded-md border border-hairline bg-void/70 p-0.5">
                {[0, 0.1, 0.25].map((rate) => {
                  const active = patronageRate === rate;
                  return (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setPatronageRate(rate)}
                      className={cn(
                        "cursor-pointer rounded px-2 py-0.5 text-[10px] transition-colors",
                        active
                          ? "bg-amber-signal/20 font-semibold text-amber-signal"
                          : "text-slate-muted hover:text-ink",
                      )}
                    >
                      {Math.round(rate * 100)}%
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
              <span className="text-slate-subtle uppercase">Exit Tax Treasury Cut</span>
              <button
                type="button"
                onClick={() => setPublicGoodsMode((v) => !v)}
                className={cn(
                  "cursor-pointer rounded-md border px-2 py-0.5 text-[10px] transition-colors",
                  publicGoodsMode
                    ? "border-emerald-signal/50 bg-emerald-signal/15 font-semibold text-emerald-signal"
                    : "border-hairline bg-void/70 text-slate-muted hover:text-ink",
                )}
              >
                {publicGoodsMode
                  ? "Public Goods (0% Treasury)"
                  : "Standard (0.5% Treasury)"}
              </button>
            </div>
          </div>

          {/* Interactive 4-Scene Action Buttons */}
          <div className="space-y-2">
            <p className="font-mono text-[10px] tracking-[0.14em] text-slate-subtle uppercase">
              Trigger Protocol Actions
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleBackProject(100)}
                className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-cyan-signal/55 bg-cyan-signal/14 px-3 py-2 font-mono text-[11px] font-semibold text-cyan-signal transition-colors hover:bg-cyan-signal/24"
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
                <span>Back $100</span>
              </button>

              <button
                type="button"
                onClick={() => handleTraderExit(100)}
                className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-magenta-signal/55 bg-magenta-signal/12 px-3 py-2 font-mono text-[11px] font-semibold text-magenta-signal transition-colors hover:bg-magenta-signal/22"
              >
                <ArrowDownLeft className="h-3.5 w-3.5" />
                <span>Exit 100 sh (5%)</span>
              </button>

              <button
                type="button"
                onClick={() => handleStreamRoyalties(200)}
                className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-emerald-signal/50 bg-emerald-signal/12 px-3 py-2 font-mono text-[11px] font-semibold text-emerald-signal transition-colors hover:bg-emerald-signal/22"
              >
                <Gift className="h-3.5 w-3.5" />
                <span>+$200 Royalty</span>
              </button>

              <button
                type="button"
                onClick={handleDirectDonate}
                className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-amber-signal/50 bg-amber-signal/10 px-3 py-2 font-mono text-[11px] font-medium text-amber-signal transition-colors hover:bg-amber-signal/20"
              >
                <HeartHandshake className="h-3.5 w-3.5" />
                <span>Donate $50</span>
              </button>
            </div>

            {/* Staker Claim & Compound Controls */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={sim.stakerClaimableUsdc < 0.01}
                onClick={handleClaimUsdc}
                className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-hairline-strong bg-surface/75 px-2.5 py-1.5 font-mono text-[11px] font-medium text-ink transition-colors hover:border-emerald-signal/60 hover:text-emerald-signal disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Wallet className="h-3.5 w-3.5" />
                <span>Claim {formatUsdc(sim.stakerClaimableUsdc)}</span>
              </button>

              <button
                type="button"
                disabled={sim.stakerClaimableUsdc < 0.01}
                onClick={handleCompound}
                className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-hairline-strong bg-surface/75 px-2.5 py-1.5 font-mono text-[11px] font-medium text-ink transition-colors hover:border-cyan-signal/60 hover:text-cyan-signal disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Compound</span>
              </button>

              <button
                type="button"
                onClick={handleReset}
                title="Reset protocol walkthrough"
                className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-hairline bg-surface/60 px-2.5 py-1.5 font-mono text-[11px] text-slate-muted transition-colors hover:border-hairline-strong hover:text-ink"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Compact Protocol Totals */}
          <div className="grid grid-cols-3 gap-2 border-t border-hairline pt-2.5 font-mono text-[10px]">
            <div className="rounded-md border border-hairline bg-surface/45 px-2 py-1.5">
              <span className="flex items-center gap-1 text-[9px] text-slate-subtle uppercase">
                <Vault className="h-2.5 w-2.5 text-cyan-signal" /> Reserve
              </span>
              <p className="mt-0.5 font-semibold text-ink">
                {formatUsdc(sim.reserve, 0)}
              </p>
            </div>
            <div className="rounded-md border border-hairline bg-surface/45 px-2 py-1.5">
              <span className="flex items-center gap-1 text-[9px] text-slate-subtle uppercase">
                <Coins className="h-2.5 w-2.5 text-emerald-signal" /> Claimed
              </span>
              <p className="mt-0.5 font-semibold text-emerald-signal">
                {formatUsdc(sim.stakerClaimedUsdc)}
              </p>
            </div>
            <div className="rounded-md border border-hairline bg-surface/45 px-2 py-1.5">
              <span className="flex items-center gap-1 text-[9px] text-slate-subtle uppercase">
                <ShieldCheck className="h-2.5 w-2.5 text-amber-signal" /> Treasury
              </span>
              <p className="mt-0.5 font-semibold text-amber-signal">
                {formatUsdc(sim.treasuryUsdc)}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Key Design Values Pill Strip */}
      <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px]">
        {[
          "100% Backed Reserve",
          "$1.00 Launch Floor",
          "5% Exit Tax → 90% Stakers / 10% Protocol / 0% Creator",
          "Earn USDC Without Selling Shares",
          "Zero Admin Keys",
        ].map((pill) => (
          <span
            key={pill}
            className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-void/55 px-3 py-1 text-slate-muted"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-cyan-signal" />
            <span>{pill}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
