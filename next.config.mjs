// Keep this file as .mjs (not .ts), with the config as a plain object literal.
// In CI, actions/configure-pages only detects .js/.cjs/.mjs configs. If it finds
// none, it generates a next.config.js that shadows next.config.ts and silently
// drops trailingSlash, which breaks URLs such as /projects/tidepool-hub/.

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
  reactStrictMode: true,
  poweredByHeader: false,
  typedRoutes: true,
};

export default nextConfig;
