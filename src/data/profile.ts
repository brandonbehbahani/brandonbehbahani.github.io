export interface SocialLink {
  label: string;
  href: string;
  handle: string;
}

export interface ProfileConfig {
  name: string;
  monogram: string;
  role: string;
  shortTagline: string;
  headline: string;
  subheadline: string;
  disciplines: readonly string[];
  location: string;
  availability: string;
  email: string;
  phone: string;
  phoneHref: string;
  socials: readonly SocialLink[];
}

export const PROFILE: ProfileConfig = {
  name: "Brandon Behbahani",
  monogram: "BB",
  role: "Software Developer & IT Systems Specialist",
  shortTagline: "Software Dev · IT · Cloud · Web3",
  headline: "Reliable software and IT systems built with hands-on discipline.",
  subheadline:
    "Miami-based developer and IT technician with experience spanning mission-critical election systems, SQL & web platforms, AWS cloud infrastructure, and Solidity smart contracts.",
  disciplines: [
    "IT & Systems Support",
    "AWS Cloud Infrastructure",
    "Full-Stack & SQL Development",
    "Web3 & Smart Contracts",
  ],
  location: "Miami, FL · South Florida & Remote",
  availability: "Open to Software Developer & IT Specialist roles",
  email: "brandonbehbahani@gmail.com",
  phone: "(786) 816-5919",
  phoneHref: "tel:+17868165919",
  socials: [
    {
      label: "GitHub",
      href: "https://github.com/brandonbehbahani",
      handle: "@brandonbehbahani",
    },
    {
      label: "LinkedIn",
      href: "https://www.linkedin.com/in/brandon-behbahani-1bab9b110/",
      handle: "/in/brandon-behbahani",
    },
    {
      label: "X (Twitter)",
      href: "https://x.com/komron3301",
      handle: "@komron3301",
    },
  ],
};
