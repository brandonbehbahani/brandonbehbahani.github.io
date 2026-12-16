export interface ExperienceEntry {
  id: string;
  role: string;
  organization: string;
  employmentType?: string;
  period: string;
  location: string;
  summary: string;
  highlights: readonly string[];
  skills: readonly string[];
  accent: "cyan" | "magenta" | "amber" | "neutral";
}

export interface EducationEntry {
  institution: string;
  program: string;
  period: string;
  focus: readonly string[];
  details: string;
}

export const EXPERIENCE: readonly ExperienceEntry[] = [
  {
    id: "whizara",
    role: "Programming Instructor",
    organization: "Whizara",
    employmentType: "Seasonal",
    period: "Jun 2025 – Present",
    location: "Miami, FL",
    summary:
      "Lead part-time and summer programming and game development courses for middle school students, translating technical concepts into structured hands-on projects.",
    highlights: [
      "Teach core and intermediate programming logic, Python, JavaScript, and game development fundamentals.",
      "Guide students through the full software lifecycle — from initial logic design through debugging and final project delivery.",
      "Maintain accurate attendance and progress records while providing clear technical feedback to parents and administration.",
    ],
    skills: ["Python", "JavaScript", "Curriculum Delivery", "Debugging & Mentorship"],
    accent: "cyan",
  },
  {
    id: "miami-dade-elections",
    role: "Voter Equipment Technician",
    organization: "Miami-Dade County · Dept. of Elections",
    employmentType: "Seasonal",
    period: "Aug 2022 – Dec 2025",
    location: "Miami, FL",
    summary:
      "Managed field deployment, diagnostics, and secure data operations for county election hardware and software systems under strict regulatory standards.",
    highlights: [
      "Deployed, configured, and maintained proprietary election hardware and secure software systems to maintain 100% operational readiness across critical election cycles.",
      "Oversaw secure data transmission and synchronization between field equipment and central county databases under strict chain-of-custody protocols.",
      "Served as first point of contact for rapid-response on-site hardware and software troubleshooting to protect workflow continuity.",
    ],
    skills: [
      "Systems Diagnostics",
      "Hardware & Software Support",
      "Data Integrity",
      "Compliance & Security",
    ],
    accent: "amber",
  },
  {
    id: "gol-pumps",
    role: "Web Developer & Data Specialist",
    organization: "Gol Pumps",
    period: "Jul 2020 – Apr 2021",
    location: "Miami, FL",
    summary:
      "Maintained web systems and large-scale SQL inventory records, improving storefront performance, reliability, and data collection accuracy.",
    highlights: [
      "Improved site load performance and mobile responsiveness through WordPress theme optimization and asset management.",
      "Used SQL to maintain and reconcile large-scale inventory databases so digital records accurately matched physical stock levels.",
      "Debugged and streamlined front-end interfaces and user forms to improve navigation and reduce data-entry errors.",
    ],
    skills: ["SQL", "WordPress Optimization", "Front-End Debugging", "Inventory Data"],
    accent: "magenta",
  },
  {
    id: "freelance",
    role: "Freelance Software Developer",
    organization: "Self-Employed",
    period: "May 2018 – Present",
    location: "Miami, FL · Remote",
    summary:
      "Design, build, and troubleshoot custom web applications, Solidity smart contracts, and technical prototypes for clients and independent projects.",
    highlights: [
      "Develop custom web interfaces and EVM smart contracts (Solidity, ERC-20/ERC-1155, bonding curves, DAO tooling) using Hardhat and Foundry.",
      "Translate client business needs into functional technical specifications and deliver working software end-to-end.",
      "Provide ongoing technical consulting, systems troubleshooting, and iterative feature updates.",
    ],
    skills: [
      "JavaScript / TypeScript",
      "Solidity",
      "Foundry / Hardhat",
      "Technical Consulting",
    ],
    accent: "neutral",
  },
];

export const EDUCATION: readonly EducationEntry[] = [
  {
    institution: "Miami Dade College",
    program: "Cloud Infrastructure & Systems Coursework",
    period: "2026",
    focus: [
      "CTS2375 · Cloud Infrastructure & Services",
      "CTS2960 · AWS Infrastructure Capstone",
      "AWS SAA Preparation Track",
    ],
    details:
      "Completed hands-on AWS architecture labs and co-authored the Team #1 Multi-AZ Café Shop AWS Cloud Infrastructure Guide & Standard Operating Procedures covering VPC segmentation, EC2 Auto Scaling, RDS, IAM least-privilege, Secrets Manager, CloudFormation, and Well-Architected reviews.",
  },
];
