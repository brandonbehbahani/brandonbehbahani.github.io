export type ProjectDomain =
  "AI & Agents" | "Cloud & IT" | "Full-Stack" | "Systems" | "Web3";

export interface ArchitectureMetric {
  label: string;
  value: string;
  delta?: string;
}

export interface BuildIteration {
  phase: string;
  constraint: string;
  decision: string;
  verification: string;
}

export interface CaseStudy {
  slug: string;
  title: string;
  tagline: string;
  domain: ProjectDomain;
  year: string;
  featured: boolean;
  /** Optional status label for active or academic builds */
  statusLabel?: string;
  problem: string;
  architecture: readonly string[];
  outcome: string;
  metrics: readonly ArchitectureMetric[];
  stack: readonly string[];
  buildLog: readonly BuildIteration[];
  links?: {
    live?: string;
    repo?: string;
    writeup?: string;
  };
}

export const PROJECT_DOMAINS: readonly ("All" | ProjectDomain)[] = [
  "All",
  "AI & Agents",
  "Cloud & IT",
  "Full-Stack",
  "Systems",
  "Web3",
];

/**
 * Verified Projects & Technical Work
 * ----------------------------------
 * Grounded directly in Brandon Behbahani's GitHub repositories, active builds,
 * and Miami Dade College AWS Cloud Infrastructure capstone.
 */
const CASE_STUDY_DATA = [
  {
    slug: "cafe-shop-aws-infrastructure",
    title: "Café Shop — Multi-AZ AWS Infrastructure & SOPs",
    tagline:
      "Multi-tier AWS cloud architecture and Standard Operating Procedures designed for high availability, private database isolation, and automated deployments.",
    domain: "Cloud & IT",
    year: "2026",
    featured: true,
    statusLabel: "MDC CTS2960 Capstone",
    problem:
      "Deploying a customer-facing web application on a single public server creates single points of failure, exposes SSH and database ports, and leaves credential management and incident recovery ad hoc.",
    architecture: [
      "Multi-AZ Amazon VPC separating public Application Load Balancer subnets from private EC2 (Amazon Linux 2023 LAMP) and private Amazon RDS (MariaDB/MySQL) subnets with Security Groups, NACLs, and AWS WAF.",
      "Zero-SSH administration via AWS Systems Manager Session Manager, least-privilege IAM roles/instance profiles, and AWS Secrets Manager for encrypted database credential rotation.",
      "EC2 Auto Scaling Groups with custom AMIs and Launch Templates, paired with CloudFormation stacks, CodePipeline CI/CD rollbacks, and Lambda + EventBridge + SNS operational automation.",
    ],
    outcome:
      "Co-authored a comprehensive AWS Cloud Infrastructure Guide & SOP manual aligned with all 6 pillars of the AWS Well-Architected Framework, covering provisioning, backup/recovery, change control, and handover checklists.",
    metrics: [
      { label: "Network Topology", value: "Multi-AZ", delta: "Public / Private" },
      { label: "Framework", value: "6 Pillars", delta: "Well-Architected" },
      { label: "Stack", value: "AL2023 + RDS", delta: "ALB / ASG" },
    ],
    stack: [
      "AWS VPC",
      "EC2 & Auto Scaling",
      "Amazon RDS",
      "IAM & Secrets Manager",
      "CloudFormation",
      "CodePipeline",
      "SSM Session Manager",
      "CloudWatch",
    ],
    buildLog: [
      {
        phase: "01 · Network Segmentation & Access Hardening",
        constraint:
          "Exposing application or database hosts directly to the internet widens the attack surface and complicates credential management.",
        decision:
          "Isolated EC2 and RDS instances inside private subnets behind a public ALB, removed bastion/SSH reliance with SSM Session Manager, and moved DB credentials to Secrets Manager.",
        verification:
          "Documented full CIDR allocation, route tables, Security Group / NACL matrices, and least-privilege IAM role mappings across the infrastructure guide.",
      },
      {
        phase: "02 · Multi-AZ Resilience & Auto Scaling",
        constraint:
          "Single-instance hosting risks downtime during traffic spikes, OS updates, or Availability Zone disruptions.",
        decision:
          "Standardized on custom Amazon Linux 2023 AMIs with Launch Templates, ALB health checks, and Auto Scaling Groups spanning multiple Availability Zones.",
        verification:
          "Established repeatable AMI versioning, failover validation, and ALB target-group health SOPs.",
      },
      {
        phase: "03 · Automation & Operational Runbooks",
        constraint:
          "Manual console changes drift over time and make deployment rollbacks error-prone across a 5-person team.",
        decision:
          "Defined CloudFormation template workflows, CodePipeline release/rollback procedures, and serverless Lambda + EventBridge + SNS notifications.",
        verification:
          "Delivered standardized runbooks and validation checklists for incident response, backups, and team operational handover.",
      },
    ],
  },
  {
    slug: "ideaforge",
    title: "Idea Forge — Multi-Agent Idea Evolution Harness",
    tagline:
      "Python harness that drafts ideas in parallel, judges and refines them over several generations, then expands the winner into an execution blueprint.",
    domain: "AI & Agents",
    year: "2026",
    featured: true,
    problem:
      "A single LLM prompt tends to return one plausible, generic idea with no comparison against alternatives, no check on its claims, and no path from pitch to plan.",
    architecture: [
      "Evolutionary loop in Python: agents draft candidates through different lenses, a judge scores them, and the strongest are refined or hybridized while a fresh-from-goal restart keeps the pool diverse.",
      "Judging covers five dimensions (novelty, feasibility, interestingness, clarity, and goal alignment), and a separate claim-grounding audit labels numbers as grounded or unverified.",
      "Provider-agnostic LLM layer for Gemini, OpenAI, Anthropic, xAI, DeepSeek, Mistral, Groq, OpenRouter, and custom endpoints, with separate generation, judge, and refine roles.",
      "FastAPI Studio web UI that streams each stage over Server-Sent Events, alongside a Rich command-line interface and Pydantic data models.",
    ],
    outcome:
      "Built a working Studio and CLI that take a goal from first drafts to a scored winner with a refinement trail and blueprint. The live demo runs the Studio interface in the browser, with a sample replay that needs no API key.",
    metrics: [
      { label: "Judge Rubric", value: "5 Dimensions", delta: "Goal-Aligned" },
      { label: "Pipeline", value: "4 Stages", delta: "Draft → Blueprint" },
      { label: "LLM Providers", value: "8 + Custom", delta: "Role-Based" },
    ],
    stack: [
      "Python",
      "FastAPI",
      "Pydantic",
      "Server-Sent Events",
      "Multi-Provider LLMs",
      "Rich CLI",
    ],
    buildLog: [
      {
        phase: "01 · Generate, Judge, Refine Loop",
        constraint:
          "Asking one model for one answer hides weak ideas, and refining a single idea converges too early.",
        decision:
          "Split the work into parallel drafting lenses, a comparative judge, and a refiner that answers the judge's critique, with a diversity restart in later generations.",
        verification:
          "Each run records every candidate, its scores, and its refinement history, so any winner can be traced back to its first draft.",
      },
      {
        phase: "02 · Claim Grounding",
        constraint:
          "Generated ideas often include confident numbers that nothing in the run supports.",
        decision:
          "Added an audit step that reviews quantitative claims and labels each one, with a justification or caveat.",
        verification:
          "The bundled sample run labels its CPU overhead target as unverified and its fixed memory ceiling as a grounded bound.",
      },
      {
        phase: "03 · Studio, Streaming & Blueprint",
        constraint:
          "Multi-stage runs take time, and a scored idea alone is still far from something to build.",
        decision:
          "Streamed stage and generation events to the Studio, and added a final stage that expands the winner into architecture, specs, roadmap, risks, and a 48-hour plan.",
        verification:
          "Offline Demo Mode exercises the full interface, from drafts to blueprint, without an API key.",
      },
    ],
    links: {
      live: "/demos/ideaforge/",
    },
  },
  {
    slug: "tidepool-hub",
    title: "TidepoolHub — ERC-1155 Bonding Curve Protocol",
    tagline:
      "Singleton Solidity ERC-1155 bonding-curve hub backed by USDC collateral, fixed-point curve math, and Foundry unit tests.",
    domain: "Web3",
    year: "2026",
    featured: true,
    problem:
      "Early ERC-1155 bonding-curve prototypes suffered from rounding/dust edge cases, missing collateral accounting, and inconsistent buy/sell pricing math.",
    architecture: [
      "Linear bonding curve P(s) = M·s and reserve integral R(s) = M·s²/2 implemented in CurveMath.sol using 1e18 WAD fixed-point arithmetic and an iterative integer square root.",
      "Singleton TidepoolHub contract built on OpenZeppelin v5 (ERC1155, SafeERC20, ReentrancyGuard) with custom errors and reserve-capped sell refunds.",
      "Read-only quote functions (quoteBuy, quoteSell, quoteBuyShares) kept strictly aligned with state-changing buy() and sell() execution paths.",
    ],
    outcome:
      "Delivered a clean, modular protocol slice verified by 23 Foundry tests covering buy/sell math identities, partial-sell reserve accounting, dust-revert safety, and event emissions.",
    metrics: [
      { label: "Test Suite", value: "23 Tests", delta: "Foundry Forge" },
      { label: "Token Standard", value: "ERC-1155", delta: "USDC Collateral" },
      { label: "Safety Pattern", value: "CEI + Guard", delta: "OZ v5" },
    ],
    stack: [
      "Solidity 0.8.20",
      "Foundry",
      "OpenZeppelin v5",
      "ERC-1155",
      "SafeERC20",
      "Fixed-Point Math",
    ],
    buildLog: [
      {
        phase: "01 · Fixed-Point Curve Library",
        constraint:
          "On-chain bonding curves require deterministic integer arithmetic without floating-point precision drift between buys and sells.",
        decision:
          "Isolated spotPrice, buyCost, sellRefund, and sharesForCost into CurveMath.sol using 1e18 WAD scaling and Newton-method integer sqrt.",
        verification:
          "Verified buy/sell mathematical identities at zero and non-zero supply levels in TidepoolHub.t.sol.",
      },
      {
        phase: "02 · Checks-Effects-Interactions & Dust Protection",
        constraint:
          "Tiny 'dust' buys that mint 0 shares or sells that round to 0 USDC could pull collateral or burn user tokens for nothing.",
        decision:
          "Computed exact shares minted and reserve-capped payouts before any transfer or burn, reverting cleanly with ZeroAmount() when output is zero.",
        verification:
          "Added dedicated dust-revert tests confirming balances, supply, and reserves remain untouched on zero-output calls.",
      },
      {
        phase: "03 · Reserve Accounting & Quote Parity",
        constraint:
          "Frontend integrators need accurate previews and guarantees that cumulative rounding can never drain the USDC reserve.",
        decision:
          "Exposed quoteBuy/quoteSell view methods matching execution logic and capped sell payouts at min(grossRefund, reserve).",
        verification:
          "Verified exact parity between quoted values, actual state changes, and emitted Bought/Sold events across 23 Forge test cases.",
      },
    ],
    links: {
      repo: "https://github.com/brandonbehbahani/tidepool",
    },
  },
  {
    slug: "hearth-tor-messenger",
    title: "Hearth — Encrypted Tor Onion Messaging Server",
    tagline:
      "Self-hosted Rust web chat and file-sharing node with an embedded Arti Tor hidden service, Ed25519 signing, and ChaCha20-Poly1305 encryption.",
    domain: "Systems",
    year: "2026",
    featured: true,
    problem:
      "Peer-to-peer private messaging typically requires manual Tor daemon setup, port forwarding, or third-party relay servers that store user metadata.",
    architecture: [
      "Async Rust server built with Axum, Tokio, and Askama templates that embeds an Arti Tor client (arti-client / tor-hsservice) to automatically bootstrap a .onion address.",
      "Bidirectional async stream bridge (tokio::io::copy_bidirectional) forwarding incoming Tor rendezvous streams directly to the local Axum HTTP listener.",
      "Local SQLite persistence via SQLx storing peers, signed messages, and file blobs alongside auto-generated Ed25519 identity and ChaCha20-Poly1305 / crypto_box encryption keys.",
    ],
    outcome:
      "Built a self-contained single-binary prototype demonstrating embedded onion-service networking, local cryptographic key management, and zero-external-database message storage.",
    metrics: [
      { label: "Runtime", value: "Rust + Axum", delta: "Tokio Async" },
      { label: "Transport", value: "Embedded Tor", delta: "Arti .onion" },
      { label: "Crypto", value: "Ed25519 + AEAD", delta: "ChaCha20" },
    ],
    stack: [
      "Rust",
      "Axum",
      "Tokio",
      "SQLx (SQLite)",
      "Arti (Tor)",
      "Ed25519",
      "ChaCha20-Poly1305",
      "Askama",
    ],
    buildLog: [
      {
        phase: "01 · In-Process Tor Onion Service",
        constraint:
          "Requiring users to install and configure a separate system Tor daemon adds friction and platform-specific failure modes.",
        decision:
          "Embedded arti-client and tor-hsservice directly in main.rs, launching an onion service at startup and bridging accepted Tor streams to localhost:3000.",
        verification:
          "Compiled and wired end-to-end rendezvous request handling with Tokio tasks and tracing logs.",
      },
      {
        phase: "02 · Persistent Local Key Generation",
        constraint:
          "Peers need stable cryptographic identities and encrypted payloads across restarts without a centralized key server.",
        decision:
          "Implemented startup key loaders that generate and persist 32-byte Ed25519 signing keys and crypto_box encryption keys locally.",
        verification:
          "Key lifecycle runs automatically on boot and binds peer public keys into the local SQLite peers table.",
      },
      {
        phase: "03 · Embedded SQLite & Safe Schema Migrations",
        constraint:
          "Iterative feature additions (signatures, encryption flags, file attachments) needed to upgrade existing local chat.db files safely.",
        decision:
          "Used SQLx connection pooling with CREATE TABLE IF NOT EXISTS plus additive ALTER TABLE startup migrations for backward compatibility.",
        verification:
          "Database mounts cleanly on fresh or existing chat.db files with peer foreign-key constraints intact.",
      },
    ],
    links: {
      repo: "https://github.com/brandonbehbahani/hearth",
    },
  },
  {
    slug: "place-brush-geo-canvas",
    title: "Place Brush — Geolocation Collaborative Map Canvas",
    tagline:
      "Real-time location-based map painting web app built with Leaflet, Firebase Firestore, App Check, and server-enforced security rules.",
    domain: "Full-Stack",
    year: "2026",
    featured: true,
    statusLabel: "Active Build",
    problem:
      "Collaborative map applications face client-side tampering, coordinate drift, and concurrent write conflicts when multiple users paint shared geographic tiles.",
    architecture: [
      "Vite + Tailwind CSS progressive web app rendering quantized 0.0009-degree geographic grid polygons on an interactive Leaflet map with Haversine GPS distance calculations.",
      "Firebase Authentication (Google, Email/Password, Anonymous) paired with Firebase App Check (ReCaptchaV3) and Firestore onSnapshot real-time synchronization.",
      "Declarative Firestore Security Rules enforcing authenticated ownership, coordinate type validation, and server timestamp integrity, plus Stripe checkout integration.",
    ],
    outcome:
      "Built a real-time multi-user PWA architecture combining browser geolocation, live Firestore transactions, and client/server abuse protections.",
    metrics: [
      { label: "Geo Grid", value: "0.0009°", delta: "Haversine GPS" },
      { label: "Realtime Sync", value: "Firestore", delta: "Transactions" },
      { label: "Security", value: "App Check", delta: "Rules + Auth" },
    ],
    stack: [
      "JavaScript (ES6+)",
      "Vite",
      "Leaflet",
      "Tailwind CSS",
      "Firebase Auth",
      "Cloud Firestore",
      "App Check",
      "Stripe",
    ],
    buildLog: [
      {
        phase: "01 · Quantized Geographic Grid & GPS Verification",
        constraint:
          "Raw GPS coordinates fluctuate continuously, making shared tile ownership inconsistent across devices.",
        decision:
          "Snapped latitude/longitude inputs to a deterministic 0.0009-degree grid and computed great-circle distances via the Haversine formula.",
        verification:
          "Ensured consistent polygon coordinates and deterministic Firestore document keys for every painted cell.",
      },
      {
        phase: "02 · Server-Side Data Integrity Rules",
        constraint:
          "Client-only checks cannot prevent forged timestamps, mismatched user IDs, or malformed writes to public map data.",
        decision:
          "Authored firestore.rules validating request.auth ownership, numeric lat/lng types, string color fields, and strict server timestamp equality.",
        verification:
          "Configured rules deployment alongside Firebase Hosting in firebase.json for repeatable publishing.",
      },
    ],
  },
  {
    slug: "mavindao-miami-hack-week",
    title: "MavinDAO — Creator SubDAO Platform",
    tagline:
      "Miami Hack Week '22 Web3 application enabling creators to launch fan-governed subDAOs on Polygon directly from the browser.",
    domain: "Web3",
    year: "2022",
    featured: true,
    statusLabel: "Miami Hack Week '22",
    problem:
      "Independent creators and communities lacked an accessible way to spin up token-gated voting and collaborative decision-making without hand-deploying contracts.",
    architecture: [
      "Browser-based contract deployment flow built with React and web3.js (web3.eth.Contract) targeting the Polygon Mumbai testnet.",
      "Moralis backend integration managing wallet authentication, chain state queries, and creator subDAO metadata.",
      "Collaborative 4-person hackathon build spanning engineering, product, and design under a tight event deadline.",
    ],
    outcome:
      "Shipped a working hackathon prototype showcased on Devpost during Miami Hack Week '22, demonstrating end-to-end creator DAO creation and fan governance flows.",
    metrics: [
      { label: "Network", value: "Polygon", delta: "EVM Testnet" },
      { label: "Deployment", value: "Web3.js", delta: "In-Browser" },
      { label: "Collaboration", value: "4-Person", delta: "Hackathon" },
    ],
    stack: ["JavaScript", "React", "Solidity", "Web3.js", "Polygon", "Moralis"],
    buildLog: [
      {
        phase: "01 · Creator-Friendly Contract Deployment",
        constraint:
          "Non-technical creators cannot compile or deploy Solidity contracts manually via CLI tools.",
        decision:
          "Wired web3.eth.Contract deployment directly into the web frontend with MetaMask signing on Polygon Mumbai.",
        verification:
          "Demonstrated live subDAO contract deployment and fan voting flow during Miami Hack Week '22.",
      },
      {
        phase: "02 · Rapid Cross-Functional Delivery",
        constraint:
          "Needed a cohesive UX, contract layer, and wallet onboarding within a single hackathon sprint.",
        decision:
          "Used Moralis SDK to offload wallet auth and indexing so engineering time stayed focused on contract deployment and governance UX.",
        verification:
          "Published open-source repository and Devpost submission with complete local setup instructions.",
      },
    ],
    links: {
      repo: "https://github.com/brandonbehbahani/MavinDAO",
    },
  },
  {
    slug: "breadcrumb-miami",
    title: "BreadCrumbMiami — GPS Proximity Messaging App",
    tagline:
      "Location-locked messaging application restricting note creation and reading to a 1-mile GPS radius around physical coordinates in Miami.",
    domain: "Full-Stack",
    year: "2022",
    featured: false,
    problem:
      "Standard social feeds detach posts from physical neighborhoods, making hyper-local messages hard to tie to real-world presence.",
    architecture: [
      "GPS-gated posting and discovery model allowing users to post only at their current latitude/longitude and read notes within a 1-mile radius.",
      "Android (Java + Google Maps / GPS APIs) client paired with a React Router and Firebase cloud data backend.",
      "Coordinate-indexed data structure filtering visible messages based on live device location.",
    ],
    outcome:
      "Built and published an open-source hyper-local messaging project exploring geofenced UX across mobile and web stacks.",
    metrics: [
      { label: "Geofence", value: "1 Mile", delta: "GPS Radius" },
      { label: "Platforms", value: "Android + Web", delta: "Java / React" },
      { label: "Backend", value: "Firebase", delta: "Cloud Sync" },
    ],
    stack: ["Java", "Android", "Google Maps API", "React", "Firebase"],
    buildLog: [
      {
        phase: "01 · Presence-Verified Posting",
        constraint:
          "Allowing arbitrary map pins breaks the physical-presence premise of hyper-local notes.",
        decision:
          "Locked post creation strictly to the user's live GPS coordinates and filtered readable messages to a 1-mile proximity window.",
        verification:
          "Implemented location-based read/write logic across the Android client and Firebase-backed React frontend.",
      },
    ],
    links: {
      repo: "https://github.com/brandonbehbahani/BreadCrumbMiami",
    },
  },
] as const satisfies readonly CaseStudy[];

/** Literal union of case-study slugs, used to keep other registries exhaustive. */
export type CaseStudySlug = (typeof CASE_STUDY_DATA)[number]["slug"];

export const CASE_STUDIES: readonly CaseStudy[] = CASE_STUDY_DATA;
