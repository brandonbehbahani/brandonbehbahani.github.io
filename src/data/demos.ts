import { CASE_STUDIES, type CaseStudySlug } from "@/data/projects";

export type DemoCategory = "byo-key" | "local-software" | "simulator";
export type DemoStatus = "live" | "planned";

/** Every note declares which side of the line it is on, so the UI can group them. */
export type RealityNote = `Real: ${string}` | `Simulated: ${string}`;

export interface DemoEntry {
  slug: string;
  title: string;
  category: DemoCategory;
  status: DemoStatus;
  /**
   * Only published demos get a /projects route and an "Open demo" link. Standalone demos
   * under /demos/ stay unpublished here and are linked from the case study's `links.live`.
   */
  published: boolean;
  repo?: string;
  summary: string;
  /** Prominent one-line disclaimer shown directly above the demo. */
  notice?: string;
  realVsSimulated: readonly RealityNote[];
}

export type DemoSlug = CaseStudySlug;

/** Title and repo come from the case study so the two registries cannot drift. */
function fromCaseStudy(slug: CaseStudySlug): Pick<DemoEntry, "title" | "repo"> {
  const study = CASE_STUDIES.find((entry) => entry.slug === slug);
  if (!study) throw new Error(`No case study found for demo slug "${slug}"`);
  return { title: study.title, repo: study.links?.repo };
}

/**
 * Demo registry. The `satisfies` clause fails the type check when a case study has no
 * entry here, or when an entry's `slug` does not match its key.
 */
const DEMO_REGISTRY = {
  "cafe-shop-aws-infrastructure": {
    slug: "cafe-shop-aws-infrastructure",
    ...fromCaseStudy("cafe-shop-aws-infrastructure"),
    category: "simulator",
    status: "planned",
    published: false,
    summary: "Planned walkthrough of the Multi-AZ AWS architecture and its runbooks.",
    realVsSimulated: [
      "Real: the architecture and SOPs summarized in the case study.",
      "Simulated: all infrastructure state; no AWS account would be contacted.",
    ],
  },
  "tidepool-hub": {
    slug: "tidepool-hub",
    ...fromCaseStudy("tidepool-hub"),
    category: "simulator",
    status: "live",
    published: true,
    summary:
      "Back a project, exit a position, and route rewards through a four-scene, in-browser model of the Tidepool bonding-curve design.",
    notice:
      "Simulated — not on-chain. Some mechanics shown are design concepts beyond the current Hub contract slice.",
    realVsSimulated: [
      "Real: the Hub contract slice described in the case study covers ERC-1155 shares, USDC collateral, buy, sell, and matching quote functions.",
      "Real: this demo computes linear-curve quotes, reserve integrals, and reserve-capped sells live in your browser. Those ideas are shared with the contract, but this is not the contract's code.",
      "Simulated: every balance, backer, and transaction. There is no wallet, RPC call, or real USDC, and Reset or a page reload clears everything.",
      "Simulated: the curve starts at a $1.00 floor, P(s) = 1 + m·s. The contract slice is described as P(s) = M·s, so prices here will not match it.",
      "Simulated: the 5% exit tax, creator patronage split, funding goal, direct donations, and protocol treasury are design concepts.",
      "Simulated: staking, the warmup lock, royalty streaming, claim, and compound are design concepts. The multi-day lock is shown as a roughly one-second animation.",
      "Simulated: the math uses JavaScript floating-point numbers, not the contract's 1e18 fixed-point integers, so rounding and dust behavior differ.",
    ],
  },
  "hearth-tor-messenger": {
    slug: "hearth-tor-messenger",
    ...fromCaseStudy("hearth-tor-messenger"),
    category: "local-software",
    status: "planned",
    published: false,
    summary: "Planned interface preview with instructions for running Hearth locally.",
    realVsSimulated: [
      "Real: the Rust server, which has to run on your own machine.",
      "Simulated: any messages, peers, or onion addresses shown in a browser preview.",
    ],
  },
  "place-brush-geo-canvas": {
    slug: "place-brush-geo-canvas",
    ...fromCaseStudy("place-brush-geo-canvas"),
    category: "simulator",
    status: "planned",
    published: false,
    summary: "Planned local-only version of the 0.0009-degree map painting grid.",
    realVsSimulated: [
      "Real: the grid quantization and Haversine distance approach.",
      "Simulated: other painters and synchronization; no Firebase project would be contacted.",
    ],
  },
  "mavindao-miami-hack-week": {
    slug: "mavindao-miami-hack-week",
    ...fromCaseStudy("mavindao-miami-hack-week"),
    category: "simulator",
    status: "planned",
    published: false,
    summary: "Planned walkthrough of creating a creator subDAO and voting in it.",
    realVsSimulated: [
      "Real: the product flow built during Miami Hack Week '22.",
      "Simulated: wallets, contract deployment, and votes; nothing would reach a chain.",
    ],
  },
  "breadcrumb-miami": {
    slug: "breadcrumb-miami",
    ...fromCaseStudy("breadcrumb-miami"),
    category: "simulator",
    status: "planned",
    published: false,
    summary: "Planned simulation of posting and reading notes within a 1-mile radius.",
    realVsSimulated: [
      "Real: the 1-mile proximity rule.",
      "Simulated: device location, notes, and other users.",
    ],
  },
  ideaforge: {
    slug: "ideaforge",
    ...fromCaseStudy("ideaforge"),
    category: "byo-key",
    status: "live",
    published: false,
    summary:
      "The Idea Forge Studio interface as a standalone page, running on a bundled sample run or your own API key.",
    realVsSimulated: [
      "Real: the Studio interface, and responses requested with your own API key.",
      "Simulated: Offline Demo Mode replays a bundled sample run on a timer.",
      "Simulated: the Python backend is replaced by a lighter in-browser version of its loop.",
    ],
  },
} as const satisfies { [Slug in DemoSlug]: DemoEntry & { slug: Slug } };

type RegisteredDemo = (typeof DEMO_REGISTRY)[DemoSlug];

/** Slugs whose entry is literally `published: true`. */
export type PublishedDemoSlug = Extract<RegisteredDemo, { published: true }>["slug"];
export type PublishedDemo = DemoEntry & { slug: PublishedDemoSlug; published: true };

export const DEMOS: readonly DemoEntry[] = Object.values(DEMO_REGISTRY);

function isPublished(demo: DemoEntry): demo is PublishedDemo {
  return demo.published;
}

export function getPublishedDemos(): readonly PublishedDemo[] {
  return DEMOS.filter(isPublished);
}

export function getDemo(slug: string): DemoEntry | undefined {
  return DEMOS.find((demo) => demo.slug === slug);
}

export function getPublishedDemo(slug: string): PublishedDemo | undefined {
  return getPublishedDemos().find((demo) => demo.slug === slug);
}
