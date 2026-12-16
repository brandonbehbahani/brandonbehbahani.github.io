export interface CapabilityPillar {
  index: string;
  domain: string;
  title: string;
  summary: string;
  standard: string;
  capabilities: readonly string[];
  accent: "cyan" | "magenta" | "amber" | "neutral";
}

export const CAPABILITY_PILLARS: readonly CapabilityPillar[] = [
  {
    index: "01",
    domain: "IT & Systems",
    title: "Systems Diagnostics, Operations & Field Support",
    summary:
      "Hands-on technical support in high-stakes environments — from deploying and troubleshooting proprietary county election hardware to verifying secure field-to-central data synchronization.",
    standard:
      "Strict compliance with security protocols, clear documentation, and calm under pressure.",
    capabilities: [
      "Hardware & Software Diagnostics",
      "Network Configuration",
      "Data Integrity & Sync Verification",
      "Security & Chain-of-Custody Compliance",
      "Technical Support & Training",
    ],
    accent: "cyan",
  },
  {
    index: "02",
    domain: "Cloud & Infra",
    title: "AWS Multi-Tier Cloud Architecture & Security",
    summary:
      "Practical AWS cloud architecture grounded in Miami Dade College cloud coursework and Well-Architected SOPs — isolating workloads across Multi-AZ VPCs with automated scaling and least-privilege IAM.",
    standard:
      "Private-by-default networking, zero-SSH access via SSM, and repeatable runbooks.",
    capabilities: [
      "AWS VPC / Subnets / NACLs",
      "EC2 / ALB / Auto Scaling",
      "Amazon RDS & Secrets Manager",
      "IAM Least-Privilege & SSM",
      "CloudFormation & CodePipeline",
    ],
    accent: "amber",
  },
  {
    index: "03",
    domain: "Full-Stack & Data",
    title: "Web Applications, SQL Databases & Tooling",
    summary:
      "Building responsive web applications, optimizing WordPress and front-end performance, and managing SQL inventory databases and real-time Firebase backends from specification through deployment.",
    standard:
      "Clean data validation, responsive UX across devices, and maintainable code.",
    capabilities: [
      "JavaScript (ES6+) & TypeScript",
      "React / Next.js / Vite",
      "SQL & Database Administration",
      "Python & Automation Scripts",
      "WordPress & Firebase",
    ],
    accent: "magenta",
  },
  {
    index: "04",
    domain: "Web3 & Systems",
    title: "Smart Contracts, Protocols & Systems Programming",
    summary:
      "Long-running independent focus on EVM smart contracts (Solidity, ERC-20/ERC-1155, bonding curves, DAOs) alongside lower-level Rust experimentation with encrypted peer-to-peer networking.",
    standard:
      "Checks-Effects-Interactions patterns, unit-tested math invariants, and explicit error handling.",
    capabilities: [
      "Solidity & OpenZeppelin",
      "Foundry & Hardhat Testing",
      "ERC-20 / ERC-1155 & Bonding Curves",
      "Rust / Axum / SQLite",
      "Cryptography & P2P Basics",
    ],
    accent: "cyan",
  },
];
