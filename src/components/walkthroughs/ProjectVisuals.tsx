"use client";

import type { ReactNode } from "react";

function VisualStageFrame({
  label,
  status,
  children,
}: {
  label: string;
  status: string;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-hairline bg-void/65 p-3.5 sm:p-4">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
        <span className="inline-flex items-center gap-1.5 tracking-[0.14em] text-slate-muted uppercase">
          <span className="h-1.5 w-1.5 rounded-full bg-cyan-signal" />
          <span>{label}</span>
        </span>
        <span className="rounded-full border border-hairline bg-surface/75 px-2.5 py-0.5 text-[9.5px] text-cyan-signal">
          {status}
        </span>
      </div>
      <div className="w-full overflow-hidden rounded-lg border border-hairline bg-surface/40">
        {children}
      </div>
    </div>
  );
}

/**
 * 01 · Café Shop — Multi-AZ AWS VPC, ALB, Auto Scaling EC2, Private RDS & Secrets Manager
 */
function CafeShopAwsVisual() {
  return (
    <VisualStageFrame
      label="Live Architecture Preview · Multi-AZ AWS VPC"
      status="ALB → AZ-1 / AZ-2 → Private RDS"
    >
      <svg
        viewBox="0 0 640 208"
        className="h-auto w-full select-none"
        role="img"
        aria-label="Animated Multi-AZ AWS infrastructure diagram showing WAF and Application Load Balancer routing traffic to private EC2 Auto Scaling instances and Amazon RDS"
      >
        {/* VPC Boundary */}
        <rect
          x="132"
          y="14"
          width="492"
          height="180"
          rx="12"
          fill="none"
          stroke="var(--border-hairline-strong)"
          strokeDasharray="5 4"
        />
        <text
          x="146"
          y="30"
          fill="var(--text-subtle)"
          fontSize="8.5"
          fontWeight="600"
          fontFamily="var(--font-mono), monospace"
        >
          AMAZON VPC · PUBLIC &amp; PRIVATE SUBNETS
        </text>

        {/* Animated Traffic Flows */}
        <g fill="none" strokeWidth="1.8" strokeLinecap="round">
          <line
            x1="96"
            y1="104"
            x2="152"
            y2="104"
            stroke="var(--accent-cyan)"
            className="svg-dash-flow"
          />
          <path
            d="M254 94 C284 94, 290 68, 322 68"
            stroke="var(--accent-cyan)"
            className="svg-dash-flow"
          />
          <path
            d="M254 114 C284 114, 290 144, 322 144"
            stroke="var(--accent-amber)"
            className="svg-dash-flow-slow"
          />
          <path
            d="M446 68 C472 68, 476 96, 498 96"
            stroke="var(--accent-emerald)"
            className="svg-dash-flow"
          />
          <path
            d="M446 144 C472 144, 476 114, 498 114"
            stroke="var(--accent-emerald)"
            className="svg-dash-flow-slow"
          />
        </g>

        {/* Internet / Users */}
        <g transform="translate(16, 78)">
          <rect
            width="80"
            height="52"
            rx="8"
            fill="var(--bg-void)"
            stroke="var(--border-hairline-strong)"
          />
          <text
            x="40"
            y="23"
            textAnchor="middle"
            fill="var(--text-primary)"
            fontSize="9.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            HTTPS
          </text>
          <text
            x="40"
            y="38"
            textAnchor="middle"
            fill="var(--text-subtle)"
            fontSize="8"
            fontFamily="var(--font-mono), monospace"
          >
            WAF Edge
          </text>
        </g>

        {/* Public ALB */}
        <g transform="translate(152, 72)">
          <rect
            width="102"
            height="64"
            rx="9"
            fill="var(--bg-void)"
            stroke="var(--accent-cyan)"
            strokeWidth="1.4"
          />
          <text
            x="51"
            y="24"
            textAnchor="middle"
            fill="var(--accent-cyan)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            PUBLIC SUBNET
          </text>
          <text
            x="51"
            y="40"
            textAnchor="middle"
            fill="var(--text-primary)"
            fontSize="10.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            App Load Bal.
          </text>
          <text
            x="51"
            y="54"
            textAnchor="middle"
            fill="var(--text-subtle)"
            fontSize="8"
            fontFamily="var(--font-mono), monospace"
          >
            Health Checks
          </text>
        </g>

        {/* Private EC2 AZ-1 */}
        <g transform="translate(322, 42)">
          <rect
            width="124"
            height="54"
            rx="8"
            fill="var(--bg-void)"
            stroke="var(--accent-amber)"
            strokeWidth="1.3"
          />
          <circle
            cx="14"
            cy="16"
            r="3"
            fill="var(--accent-emerald)"
            className="svg-soft-beat"
          />
          <text
            x="24"
            y="19"
            fill="var(--accent-amber)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            AZ-1 · PRIVATE EC2
          </text>
          <text
            x="14"
            y="36"
            fill="var(--text-primary)"
            fontSize="9.5"
            fontWeight="600"
            fontFamily="var(--font-mono), monospace"
          >
            AL2023 + ASG
          </text>
          <text
            x="14"
            y="48"
            fill="var(--text-subtle)"
            fontSize="7.5"
            fontFamily="var(--font-mono), monospace"
          >
            Zero-SSH via SSM
          </text>
        </g>

        {/* Private EC2 AZ-2 */}
        <g transform="translate(322, 116)">
          <rect
            width="124"
            height="54"
            rx="8"
            fill="var(--bg-void)"
            stroke="var(--accent-amber)"
            strokeWidth="1.3"
          />
          <circle
            cx="14"
            cy="16"
            r="3"
            fill="var(--accent-emerald)"
            className="svg-soft-beat"
            style={{ animationDelay: "0.7s" }}
          />
          <text
            x="24"
            y="19"
            fill="var(--accent-amber)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            AZ-2 · PRIVATE EC2
          </text>
          <text
            x="14"
            y="36"
            fill="var(--text-primary)"
            fontSize="9.5"
            fontWeight="600"
            fontFamily="var(--font-mono), monospace"
          >
            AL2023 + ASG
          </text>
          <text
            x="14"
            y="48"
            fill="var(--text-subtle)"
            fontSize="7.5"
            fontFamily="var(--font-mono), monospace"
          >
            Auto-Failover Ready
          </text>
        </g>

        {/* Private RDS + Secrets Manager */}
        <g transform="translate(498, 60)">
          <rect
            width="112"
            height="90"
            rx="9"
            fill="var(--bg-void)"
            stroke="var(--accent-emerald)"
            strokeWidth="1.4"
          />
          <text
            x="56"
            y="22"
            textAnchor="middle"
            fill="var(--accent-emerald)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            PRIVATE DATA
          </text>
          <text
            x="56"
            y="40"
            textAnchor="middle"
            fill="var(--text-primary)"
            fontSize="10.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            Amazon RDS
          </text>
          <text
            x="56"
            y="55"
            textAnchor="middle"
            fill="var(--text-muted)"
            fontSize="8"
            fontFamily="var(--font-mono), monospace"
          >
            MariaDB / MySQL
          </text>
          <rect
            x="12"
            y="64"
            width="88"
            height="17"
            rx="4"
            fill="var(--bg-surface)"
            stroke="var(--border-hairline)"
          />
          <text
            x="56"
            y="75.5"
            textAnchor="middle"
            fill="var(--accent-cyan)"
            fontSize="7.5"
            fontWeight="600"
            fontFamily="var(--font-mono), monospace"
          >
            Secrets Rotated
          </text>
        </g>
      </svg>
    </VisualStageFrame>
  );
}

/**
 * 02 · TidepoolHub — Compact Animated Affine Curve & 5% Exit-Tax Routing Preview
 * (Pairs with the "Open Full 4-Scene Interactive Simulator" button right below!)
 */
function TidepoolPreviewVisual() {
  return (
    <VisualStageFrame
      label="Live Protocol Preview · Affine Bonding Curve & Fee Split"
      status="$1.00 Floor · 100% Backed · 5% Exit Tax"
    >
      <svg
        viewBox="0 0 640 208"
        className="h-auto w-full select-none"
        role="img"
        aria-label="Animated Tidepool Protocol preview showing USDC entering the 100%-backed bonding curve reserve, optional creator patronage, and 5% exit tax flowing to stakers"
      >
        {/* Left: Mini Affine Curve $1 -> $2 */}
        <g transform="translate(22, 24)">
          <rect
            width="234"
            height="160"
            rx="10"
            fill="var(--bg-void)"
            stroke="var(--border-hairline-strong)"
          />
          <text
            x="14"
            y="22"
            fill="var(--accent-cyan)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            AFFINE CURVE · P(s) = $1 + m·s
          </text>
          {/* Shaded Reserve Triangle */}
          <polygon
            points="22,134 22,94 166,52 166,134"
            fill="var(--accent-cyan)"
            fillOpacity="0.16"
          />
          <line
            x1="22"
            y1="94"
            x2="212"
            y2="38"
            stroke="var(--text-subtle)"
            strokeDasharray="4 4"
            strokeWidth="1.2"
          />
          <line
            x1="22"
            y1="94"
            x2="166"
            y2="52"
            stroke="var(--accent-cyan)"
            strokeWidth="2.4"
          />
          <circle
            cx="166"
            cy="52"
            r="5"
            fill="var(--accent-cyan)"
            className="svg-soft-beat"
          />
          <text
            x="22"
            y="148"
            fill="var(--text-subtle)"
            fontSize="8"
            fontFamily="var(--font-mono), monospace"
          >
            $1.00 Floor
          </text>
          <text
            x="212"
            y="148"
            textAnchor="end"
            fill="var(--accent-cyan)"
            fontSize="8"
            fontWeight="600"
            fontFamily="var(--font-mono), monospace"
          >
            100% USDC Reserve
          </text>
        </g>

        {/* Animated Value & Fee Flows */}
        <g fill="none" strokeWidth="1.9" strokeLinecap="round">
          <path
            d="M256 76 C292 76, 304 54, 342 54"
            stroke="var(--accent-amber)"
            className="svg-dash-flow"
          />
          <path
            d="M256 104 L342 104"
            stroke="var(--accent-magenta)"
            className="svg-dash-flow"
          />
          <path
            d="M256 132 C292 132, 304 156, 342 156"
            stroke="var(--accent-emerald)"
            className="svg-dash-flow-slow"
          />
        </g>

        {/* Right: 3 Distribution Buckets */}
        <g transform="translate(342, 26)">
          <rect
            width="274"
            height="46"
            rx="8"
            fill="var(--bg-void)"
            stroke="var(--accent-amber)"
            strokeWidth="1.2"
          />
          <text
            x="14"
            y="20"
            fill="var(--accent-amber)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            CREATOR / NONPROFIT
          </text>
          <text
            x="14"
            y="36"
            fill="var(--text-muted)"
            fontSize="8.5"
            fontFamily="var(--font-mono), monospace"
          >
            0%–50% Upfront Patronage · 0% on exit dumps
          </text>
        </g>

        <g transform="translate(342, 81)">
          <rect
            width="274"
            height="46"
            rx="8"
            fill="var(--bg-void)"
            stroke="var(--accent-magenta)"
            strokeWidth="1.3"
          />
          <text
            x="14"
            y="20"
            fill="var(--accent-magenta)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            CONVICTION STAKERS (90% OF 5% EXIT TAX)
          </text>
          <text
            x="14"
            y="36"
            fill="var(--text-muted)"
            fontSize="8.5"
            fontFamily="var(--font-mono), monospace"
          >
            Early Scouts earn ~2× USDC without selling
          </text>
        </g>

        <g transform="translate(342, 136)">
          <rect
            width="274"
            height="46"
            rx="8"
            fill="var(--bg-void)"
            stroke="var(--accent-emerald)"
            strokeWidth="1.2"
          />
          <text
            x="14"
            y="20"
            fill="var(--accent-emerald)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            REAL-WORLD ROYALTIES &amp; GRANTS → 100% STAKERS
          </text>
          <text
            x="14"
            y="36"
            fill="var(--text-muted)"
            fontSize="8.5"
            fontFamily="var(--font-mono), monospace"
          >
            Claim real USDC directly or Compound shares
          </text>
        </g>
      </svg>
    </VisualStageFrame>
  );
}

/**
 * 03 · Hearth — Embedded Arti Tor 3-Hop Onion Circuit + ChaCha20-Poly1305 & SQLite
 */
function HearthTorVisual() {
  return (
    <VisualStageFrame
      label="Live Protocol Preview · Embedded Arti Tor Onion Service"
      status="3-Hop .onion Circuit · Ed25519 + ChaCha20"
    >
      <svg
        viewBox="0 0 640 208"
        className="h-auto w-full select-none"
        role="img"
        aria-label="Animated Tor 3-hop onion routing diagram encrypting messages with ChaCha20-Poly1305 into a self-hosted Rust Axum and SQLite node"
      >
        {/* Onion Routing Circuit Lines */}
        <g fill="none" strokeWidth="1.9" strokeLinecap="round">
          <line
            x1="126"
            y1="104"
            x2="206"
            y2="62"
            stroke="var(--accent-cyan)"
            className="svg-dash-flow"
          />
          <line
            x1="242"
            y1="62"
            x2="314"
            y2="146"
            stroke="var(--accent-magenta)"
            className="svg-dash-flow"
          />
          <line
            x1="350"
            y1="146"
            x2="424"
            y2="104"
            stroke="var(--accent-amber)"
            className="svg-dash-flow"
          />
          <line
            x1="460"
            y1="104"
            x2="496"
            y2="104"
            stroke="var(--accent-emerald)"
            className="svg-dash-flow"
          />
        </g>

        {/* Peer Sender */}
        <g transform="translate(18, 66)">
          <rect
            width="108"
            height="76"
            rx="10"
            fill="var(--bg-void)"
            stroke="var(--accent-cyan)"
            strokeWidth="1.4"
          />
          <text
            x="54"
            y="24"
            textAnchor="middle"
            fill="var(--accent-cyan)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            PEER CLIENT
          </text>
          <text
            x="54"
            y="42"
            textAnchor="middle"
            fill="var(--text-primary)"
            fontSize="10"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            AEAD Payload
          </text>
          <text
            x="54"
            y="59"
            textAnchor="middle"
            fill="var(--text-subtle)"
            fontSize="8"
            fontFamily="var(--font-mono), monospace"
          >
            Ed25519 Signed
          </text>
        </g>

        {/* Hop 1: Guard Relay */}
        <g transform="translate(224, 62)">
          <circle
            r="26"
            fill="none"
            stroke="var(--accent-cyan)"
            strokeOpacity="0.35"
            className="svg-radar-ring"
          />
          <circle
            r="19"
            fill="var(--bg-void)"
            stroke="var(--accent-cyan)"
            strokeWidth="1.6"
          />
          <text
            y="3"
            textAnchor="middle"
            fill="var(--accent-cyan)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            HOP 1
          </text>
          <text
            y="34"
            textAnchor="middle"
            fill="var(--text-subtle)"
            fontSize="8"
            fontFamily="var(--font-mono), monospace"
          >
            Guard Node
          </text>
        </g>

        {/* Hop 2: Middle Relay */}
        <g transform="translate(332, 146)">
          <circle
            r="26"
            fill="none"
            stroke="var(--accent-magenta)"
            strokeOpacity="0.35"
            className="svg-radar-ring"
            style={{ animationDelay: "0.7s" }}
          />
          <circle
            r="19"
            fill="var(--bg-void)"
            stroke="var(--accent-magenta)"
            strokeWidth="1.6"
          />
          <text
            y="3"
            textAnchor="middle"
            fill="var(--accent-magenta)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            HOP 2
          </text>
          <text
            y="34"
            textAnchor="middle"
            fill="var(--text-subtle)"
            fontSize="8"
            fontFamily="var(--font-mono), monospace"
          >
            Middle Relay
          </text>
        </g>

        {/* Hop 3: Rendezvous */}
        <g transform="translate(442, 104)">
          <circle
            r="26"
            fill="none"
            stroke="var(--accent-amber)"
            strokeOpacity="0.35"
            className="svg-radar-ring"
            style={{ animationDelay: "1.4s" }}
          />
          <circle
            r="19"
            fill="var(--bg-void)"
            stroke="var(--accent-amber)"
            strokeWidth="1.6"
          />
          <text
            y="3"
            textAnchor="middle"
            fill="var(--accent-amber)"
            fontSize="8"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            .ONION
          </text>
          <text
            y="34"
            textAnchor="middle"
            fill="var(--text-subtle)"
            fontSize="8"
            fontFamily="var(--font-mono), monospace"
          >
            Rendezvous
          </text>
        </g>

        {/* Self-Hosted Rust + Axum + SQLite Binary */}
        <g transform="translate(496, 52)">
          <rect
            width="126"
            height="104"
            rx="10"
            fill="var(--bg-void)"
            stroke="var(--accent-emerald)"
            strokeWidth="1.5"
          />
          <text
            x="63"
            y="22"
            textAnchor="middle"
            fill="var(--accent-emerald)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            HEARTH NODE
          </text>
          <text
            x="63"
            y="41"
            textAnchor="middle"
            fill="var(--text-primary)"
            fontSize="10.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            Rust + Axum
          </text>
          <text
            x="63"
            y="57"
            textAnchor="middle"
            fill="var(--text-muted)"
            fontSize="8"
            fontFamily="var(--font-mono), monospace"
          >
            Embedded Arti Tor
          </text>
          <rect
            x="12"
            y="69"
            width="102"
            height="22"
            rx="5"
            fill="var(--bg-surface)"
            stroke="var(--border-hairline)"
          />
          <text
            x="63"
            y="83"
            textAnchor="middle"
            fill="var(--accent-cyan)"
            fontSize="8"
            fontWeight="600"
            fontFamily="var(--font-mono), monospace"
          >
            Local SQLite DB
          </text>
        </g>
      </svg>
    </VisualStageFrame>
  );
}

/**
 * 04 · Place Brush — Quantized 0.0009° Geographic Grid Canvas + GPS Lock + Firestore Sync
 */
function PlaceBrushGeoVisual() {
  const paintedTiles: ReadonlyArray<{
    x: number;
    y: number;
    color: string;
    delay: string;
  }> = [
    { x: 96, y: 54, color: "var(--accent-cyan)", delay: "0s" },
    { x: 136, y: 54, color: "var(--accent-cyan)", delay: "0.35s" },
    { x: 136, y: 90, color: "var(--accent-magenta)", delay: "0.7s" },
    { x: 176, y: 90, color: "var(--accent-magenta)", delay: "1.05s" },
    { x: 176, y: 126, color: "var(--accent-amber)", delay: "1.4s" },
    { x: 216, y: 90, color: "var(--accent-cyan)", delay: "1.75s" },
    { x: 256, y: 54, color: "var(--accent-emerald)", delay: "2.1s" },
    { x: 256, y: 90, color: "var(--accent-amber)", delay: "2.45s" },
  ];

  return (
    <VisualStageFrame
      label="Live App Preview · Quantized 0.0009° GPS Geo-Grid"
      status="Haversine GPS → Firestore Rules + App Check"
    >
      <svg
        viewBox="0 0 640 208"
        className="h-auto w-full select-none"
        role="img"
        aria-label="Animated geolocation map tile canvas painting quantized 0.0009 degree cells verified by GPS and synced via Firebase Firestore"
      >
        {/* Left: Quantized Geo Map Grid */}
        <g transform="translate(20, 18)">
          <rect
            width="320"
            height="172"
            rx="10"
            fill="var(--bg-void)"
            stroke="var(--border-hairline-strong)"
          />
          {/* Subtle lat/lng grid lines */}
          {[40, 80, 120, 160, 200, 240, 280].map((gx) => (
            <line
              key={gx}
              x1={gx}
              y1="14"
              x2={gx}
              y2="158"
              stroke="var(--border-hairline)"
            />
          ))}
          {[36, 72, 108, 144].map((gy) => (
            <line
              key={gy}
              x1="14"
              y1={gy}
              x2="306"
              y2={gy}
              stroke="var(--border-hairline)"
            />
          ))}

          {/* Animated Painted Geo Tiles */}
          {paintedTiles.map((tile) => (
            <rect
              key={`${tile.x}-${tile.y}`}
              x={tile.x - 16}
              y={tile.y - 16}
              width="36"
              height="32"
              rx="4"
              fill={tile.color}
              className="svg-tile-paint"
              style={{ animationDelay: tile.delay }}
            />
          ))}

          {/* Live GPS Pin + Haversine Pulse */}
          <g transform="translate(176, 90)">
            <circle
              r="38"
              fill="none"
              stroke="var(--accent-cyan)"
              strokeWidth="1.4"
              className="svg-radar-ring"
            />
            <circle
              r="6"
              fill="var(--bg-void)"
              stroke="var(--accent-cyan)"
              strokeWidth="2.4"
            />
          </g>

          <text
            x="16"
            y="164"
            fill="var(--text-subtle)"
            fontSize="8"
            fontFamily="var(--font-mono), monospace"
          >
            GRID SNAP: 0.0009° LAT / LNG · LEAFLET PWA
          </text>
        </g>

        {/* Realtime Sync Pipe */}
        <line
          x1="340"
          y1="104"
          x2="404"
          y2="104"
          stroke="var(--accent-magenta)"
          strokeWidth="2"
          className="svg-dash-flow"
        />

        {/* Right: Security & Realtime Firestore Stack */}
        <g transform="translate(404, 24)">
          <rect
            width="216"
            height="160"
            rx="10"
            fill="var(--bg-void)"
            stroke="var(--accent-magenta)"
            strokeWidth="1.4"
          />
          <text
            x="14"
            y="24"
            fill="var(--accent-magenta)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            REALTIME BACKEND GUARD
          </text>
          {[
            { t: "01 · Firebase App Check", s: "ReCaptchaV3 verified", y: 42 },
            { t: "02 · Firestore Rules", s: "Server timestamp & auth", y: 80 },
            { t: "03 · onSnapshot Sync", s: "Live multi-user tiles", y: 118 },
          ].map((row) => (
            <g key={row.t} transform={`translate(14, ${row.y})`}>
              <rect
                width="188"
                height="30"
                rx="6"
                fill="var(--bg-surface)"
                stroke="var(--border-hairline)"
              />
              <text
                x="10"
                y="13"
                fill="var(--text-primary)"
                fontSize="8.5"
                fontWeight="600"
                fontFamily="var(--font-mono), monospace"
              >
                {row.t}
              </text>
              <text
                x="10"
                y="24"
                fill="var(--text-subtle)"
                fontSize="7.5"
                fontFamily="var(--font-mono), monospace"
              >
                {row.s}
              </text>
            </g>
          ))}
        </g>
      </svg>
    </VisualStageFrame>
  );
}

/**
 * 05 · MavinDAO — Browser-Deployed Polygon Creator SubDAO & Fan Governance
 */
function MavinDaoVisual() {
  const voters: ReadonlyArray<{ x: number; y: number; label: string }> = [
    { x: 470, y: 44, label: "Fan #1 · YES" },
    { x: 470, y: 104, label: "Fan #2 · YES" },
    { x: 470, y: 164, label: "Fan #3 · YES" },
  ];

  return (
    <VisualStageFrame
      label="Live Protocol Preview · Creator SubDAO Governance"
      status="In-Browser Web3.js → Polygon Quorum"
    >
      <svg
        viewBox="0 0 640 208"
        className="h-auto w-full select-none"
        role="img"
        aria-label="Animated creator subDAO deployment diagram showing browser MetaMask signing deploying a Polygon governance contract with fan voting"
      >
        <g fill="none" strokeWidth="1.8" strokeLinecap="round">
          <line
            x1="158"
            y1="104"
            x2="232"
            y2="104"
            stroke="var(--accent-cyan)"
            className="svg-dash-flow"
          />
          {voters.map((v, i) => (
            <path
              key={v.label}
              d={`M378 104 C414 104, 424 ${v.y}, 470 ${v.y}`}
              stroke={i === 1 ? "var(--accent-magenta)" : "var(--accent-cyan)"}
              className="svg-dash-flow-slow"
            />
          ))}
        </g>

        {/* Browser Deployer */}
        <g transform="translate(22, 64)">
          <rect
            width="136"
            height="80"
            rx="10"
            fill="var(--bg-void)"
            stroke="var(--accent-cyan)"
            strokeWidth="1.4"
          />
          <text
            x="68"
            y="24"
            textAnchor="middle"
            fill="var(--accent-cyan)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            CREATOR UI
          </text>
          <text
            x="68"
            y="43"
            textAnchor="middle"
            fill="var(--text-primary)"
            fontSize="10"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            React + Web3.js
          </text>
          <text
            x="68"
            y="62"
            textAnchor="middle"
            fill="var(--text-subtle)"
            fontSize="8"
            fontFamily="var(--font-mono), monospace"
          >
            1-Click Deploy
          </text>
        </g>

        {/* SubDAO Contract Hub */}
        <g transform="translate(232, 50)">
          <rect
            width="146"
            height="108"
            rx="11"
            fill="var(--bg-void)"
            stroke="var(--accent-magenta)"
            strokeWidth="1.6"
          />
          <text
            x="73"
            y="24"
            textAnchor="middle"
            fill="var(--accent-magenta)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            POLYGON SUBDAO
          </text>
          <text
            x="73"
            y="44"
            textAnchor="middle"
            fill="var(--text-primary)"
            fontSize="10.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            Token-Gated Vote
          </text>
          <rect
            x="18"
            y="60"
            width="110"
            height="10"
            rx="5"
            fill="var(--bg-surface)"
            stroke="var(--border-hairline)"
          />
          <rect
            x="18"
            y="60"
            width="86"
            height="10"
            rx="5"
            fill="var(--accent-emerald)"
            className="svg-soft-beat"
          />
          <text
            x="73"
            y="88"
            textAnchor="middle"
            fill="var(--accent-emerald)"
            fontSize="8.5"
            fontWeight="600"
            fontFamily="var(--font-mono), monospace"
          >
            Quorum Reached · 78%
          </text>
        </g>

        {/* Fan Voter Nodes */}
        {voters.map((v) => (
          <g key={v.label} transform={`translate(${v.x}, ${v.y - 18})`}>
            <rect
              width="146"
              height="36"
              rx="8"
              fill="var(--bg-void)"
              stroke="var(--border-hairline-strong)"
            />
            <circle
              cx="16"
              cy="18"
              r="3.5"
              fill="var(--accent-emerald)"
              className="svg-soft-beat"
            />
            <text
              x="28"
              y="21"
              fill="var(--text-primary)"
              fontSize="9"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
            >
              {v.label}
            </text>
          </g>
        ))}
      </svg>
    </VisualStageFrame>
  );
}

/**
 * 06 · BreadCrumbMiami — 1-Mile GPS Proximity Geofence Radar
 */
function BreadCrumbMiamiVisual() {
  return (
    <VisualStageFrame
      label="Live App Preview · 1-Mile Miami GPS Geofence"
      status="Inside 1mi = Unlocked · Outside = Locked"
    >
      <svg
        viewBox="0 0 640 208"
        className="h-auto w-full select-none"
        role="img"
        aria-label="Animated 1-mile GPS geofence radar showing nearby Miami notes unlocked inside the radius and distant notes locked outside"
      >
        {/* Radar Center */}
        <g transform="translate(200, 104)">
          <circle
            r="78"
            fill="var(--accent-cyan)"
            fillOpacity="0.06"
            stroke="var(--accent-cyan)"
            strokeDasharray="4 4"
            strokeWidth="1.4"
          />
          <circle
            r="56"
            fill="none"
            stroke="var(--accent-cyan)"
            strokeOpacity="0.45"
            strokeWidth="1.5"
            className="svg-radar-ring"
          />
          <circle r="38" fill="none" stroke="var(--border-hairline)" />
          {/* Live User GPS Pin */}
          <circle
            r="7"
            fill="var(--bg-void)"
            stroke="var(--accent-cyan)"
            strokeWidth="2.5"
          />
          <text
            y="94"
            textAnchor="middle"
            fill="var(--accent-cyan)"
            fontSize="8.5"
            fontWeight="600"
            fontFamily="var(--font-mono), monospace"
          >
            1.0 MILE RADIUS · MIAMI GPS
          </text>

          {/* Unlocked Notes INSIDE 1 Mile */}
          <g transform="translate(-44, -26)">
            <circle r="5" fill="var(--accent-emerald)" className="svg-soft-beat" />
            <text
              x="9"
              y="3"
              fill="var(--text-primary)"
              fontSize="8"
              fontFamily="var(--font-mono), monospace"
            >
              0.3mi ✓
            </text>
          </g>
          <g transform="translate(34, 24)">
            <circle
              r="5"
              fill="var(--accent-emerald)"
              className="svg-soft-beat"
              style={{ animationDelay: "0.8s" }}
            />
            <text
              x="9"
              y="3"
              fill="var(--text-primary)"
              fontSize="8"
              fontFamily="var(--font-mono), monospace"
            >
              0.7mi ✓
            </text>
          </g>

          {/* Locked Note OUTSIDE 1 Mile */}
          <g transform="translate(106, -44)">
            <circle
              r="4.5"
              fill="var(--bg-void)"
              stroke="var(--accent-magenta)"
              strokeWidth="1.6"
            />
            <text
              x="9"
              y="3"
              fill="var(--text-subtle)"
              fontSize="8"
              fontFamily="var(--font-mono), monospace"
            >
              2.4mi Locked
            </text>
          </g>
        </g>

        {/* Right: Proximity Rules Card */}
        <g transform="translate(390, 34)">
          <rect
            width="226"
            height="140"
            rx="10"
            fill="var(--bg-void)"
            stroke="var(--border-hairline-strong)"
          />
          <text
            x="16"
            y="26"
            fill="var(--accent-cyan)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            PRESENCE-LOCKED NOTES
          </text>
          <text
            x="16"
            y="50"
            fill="var(--text-primary)"
            fontSize="9.5"
            fontWeight="600"
            fontFamily="var(--font-mono), monospace"
          >
            • Post locked to live lat/lng
          </text>
          <text
            x="16"
            y="74"
            fill="var(--text-primary)"
            fontSize="9.5"
            fontWeight="600"
            fontFamily="var(--font-mono), monospace"
          >
            • Read strictly within 1 mile
          </text>
          <text
            x="16"
            y="98"
            fill="var(--text-muted)"
            fontSize="9"
            fontFamily="var(--font-mono), monospace"
          >
            • Android (Java) + React Web
          </text>
          <text
            x="16"
            y="120"
            fill="var(--accent-emerald)"
            fontSize="8.5"
            fontWeight="600"
            fontFamily="var(--font-mono), monospace"
          >
            Firebase Cloud Coordinate Index
          </text>
        </g>
      </svg>
    </VisualStageFrame>
  );
}

/**
 * 07 · Idea Forge — Seed Goal → Parallel Lens Drafts → 5-Dimension Judge → Refine → Blueprint
 */
function IdeaForgeVisual() {
  const drafts: ReadonlyArray<{
    y: number;
    lens: string;
    note: string;
    color: string;
    kept: boolean;
  }> = [
    { y: 20, lens: "LENS A", note: "Kept", color: "var(--accent-cyan)", kept: true },
    { y: 80, lens: "LENS B", note: "Kept", color: "var(--accent-magenta)", kept: true },
    { y: 140, lens: "LENS C", note: "Dropped", color: "var(--text-subtle)", kept: false },
  ];
  const dimensions: ReadonlyArray<{ label: string; width: number }> = [
    { label: "Novelty", width: 40 },
    { label: "Feasible", width: 32 },
    { label: "Interest", width: 42 },
    { label: "Clarity", width: 36 },
    { label: "Goal fit", width: 45 },
  ];

  return (
    <VisualStageFrame
      label="Live Pipeline Preview · Evolutionary Idea Harness"
      status="Generate → Judge → Refine → Blueprint"
    >
      <svg
        viewBox="0 0 640 208"
        className="h-auto w-full select-none"
        role="img"
        aria-label="Animated Idea Forge pipeline showing a goal fanning out to three agent drafts, a judge scoring five dimensions, a refinement loop, and the winning idea becoming a blueprint"
      >
        {/* Animated Idea Flows */}
        <g fill="none" strokeWidth="1.8" strokeLinecap="round">
          {drafts.map((draft) => (
            <g key={draft.lens} stroke={draft.color}>
              <path
                d={`M104 104 C124 104, 124 ${draft.y + 24}, 144 ${draft.y + 24}`}
                className="svg-dash-flow"
              />
              <path
                d={`M240 ${draft.y + 24} C262 ${draft.y + 24}, 262 104, 284 104`}
                className="svg-dash-flow-slow"
                strokeOpacity={draft.kept ? 1 : 0.5}
              />
            </g>
          ))}
          <line
            x1="404"
            y1="104"
            x2="434"
            y2="104"
            stroke="var(--accent-amber)"
            className="svg-dash-flow"
          />
          {/* Refined ideas go back to the judge */}
          <path
            d="M463 134 C463 204, 344 206, 344 184"
            stroke="var(--accent-amber)"
            className="svg-dash-flow-slow"
          />
          <line
            x1="492"
            y1="104"
            x2="522"
            y2="104"
            stroke="var(--accent-emerald)"
            className="svg-dash-flow"
          />
        </g>

        {/* Seed Goal */}
        <g transform="translate(14, 74)">
          <rect
            width="90"
            height="60"
            rx="9"
            fill="var(--bg-void)"
            stroke="var(--accent-amber)"
            strokeWidth="1.4"
          />
          <text
            x="45"
            y="26"
            textAnchor="middle"
            fill="var(--accent-amber)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            SEED
          </text>
          <text
            x="45"
            y="43"
            textAnchor="middle"
            fill="var(--text-primary)"
            fontSize="10"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            Your goal
          </text>
        </g>

        {/* Parallel Agent Drafts */}
        {drafts.map((draft, i) => (
          <g
            key={draft.lens}
            transform={`translate(144, ${draft.y})`}
            opacity={draft.kept ? 1 : 0.7}
          >
            <rect
              width="96"
              height="48"
              rx="8"
              fill="var(--bg-void)"
              stroke={draft.color}
              strokeWidth="1.3"
              strokeDasharray={draft.kept ? undefined : "4 3"}
            />
            <circle
              cx="14"
              cy="17"
              r="3"
              fill={draft.color}
              className="svg-soft-beat"
              style={{ animationDelay: `${i * 0.5}s` }}
            />
            <text
              x="24"
              y="20"
              fill="var(--text-primary)"
              fontSize="9.5"
              fontWeight="700"
              fontFamily="var(--font-mono), monospace"
            >
              {draft.lens}
            </text>
            <text
              x="14"
              y="37"
              fill={draft.color}
              fontSize="8.5"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
            >
              {draft.note}
            </text>
          </g>
        ))}

        {/* Judge: Five Scoring Dimensions */}
        <g transform="translate(284, 24)">
          <rect
            width="120"
            height="160"
            rx="10"
            fill="var(--bg-void)"
            stroke="var(--accent-cyan)"
            strokeWidth="1.4"
          />
          <text
            x="60"
            y="24"
            textAnchor="middle"
            fill="var(--accent-cyan)"
            fontSize="9"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            JUDGE
          </text>
          {dimensions.map((dimension, i) => (
            <g key={dimension.label} transform={`translate(10, ${44 + i * 24})`}>
              <text
                y="6"
                fill="var(--text-muted)"
                fontSize="8"
                fontFamily="var(--font-mono), monospace"
              >
                {dimension.label}
              </text>
              <rect
                x="50"
                width="50"
                height="7"
                rx="3.5"
                fill="var(--bg-surface)"
                stroke="var(--border-hairline)"
              />
              <rect
                x="50"
                width={dimension.width}
                height="7"
                rx="3.5"
                fill="var(--accent-cyan)"
                className="svg-soft-beat"
                style={{ animationDelay: `${i * 0.3}s` }}
              />
            </g>
          ))}
        </g>

        {/* Evolutionary Refinement */}
        <g transform="translate(463, 104)">
          <circle
            r="36"
            fill="none"
            stroke="var(--accent-amber)"
            strokeOpacity="0.35"
            className="svg-radar-ring"
          />
          <circle
            r="29"
            fill="var(--bg-void)"
            stroke="var(--accent-amber)"
            strokeWidth="1.6"
          />
          <text
            y="3"
            textAnchor="middle"
            fill="var(--accent-amber)"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            REFINE
          </text>
          <text
            y="-44"
            textAnchor="middle"
            fill="var(--text-subtle)"
            fontSize="8"
            fontFamily="var(--font-mono), monospace"
          >
            Next gen
          </text>
        </g>

        {/* Winning Blueprint */}
        <g transform="translate(522, 44)">
          <rect
            width="104"
            height="120"
            rx="10"
            fill="var(--bg-void)"
            stroke="var(--accent-emerald)"
            strokeWidth="1.5"
          />
          <text
            x="52"
            y="24"
            textAnchor="middle"
            fill="var(--accent-emerald)"
            fontSize="9"
            fontWeight="700"
            fontFamily="var(--font-mono), monospace"
          >
            BLUEPRINT
          </text>
          {["Architecture", "Roadmap", "Risks", "48h plan"].map((item, i) => (
            <g key={item} transform={`translate(12, ${43 + i * 19})`}>
              <circle
                cx="3"
                cy="0"
                r="3"
                fill="var(--accent-emerald)"
                className="svg-soft-beat"
                style={{ animationDelay: `${i * 0.4}s` }}
              />
              <text
                x="12"
                y="3"
                fill="var(--text-primary)"
                fontSize="8.5"
                fontFamily="var(--font-mono), monospace"
              >
                {item}
              </text>
            </g>
          ))}
        </g>
      </svg>
    </VisualStageFrame>
  );
}

export function ProjectVisualPreview({ slug }: { slug: string }) {
  switch (slug) {
    case "ideaforge":
      return <IdeaForgeVisual />;
    case "cafe-shop-aws-infrastructure":
      return <CafeShopAwsVisual />;
    case "tidepool-hub":
      return <TidepoolPreviewVisual />;
    case "hearth-tor-messenger":
      return <HearthTorVisual />;
    case "place-brush-geo-canvas":
      return <PlaceBrushGeoVisual />;
    case "mavindao-miami-hack-week":
      return <MavinDaoVisual />;
    case "breadcrumb-miami":
      return <BreadCrumbMiamiVisual />;
    default:
      return null;
  }
}
