import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Native / Node-only packages used by the auth server code.
  serverExternalPackages: ["@node-rs/argon2", "nodemailer"],
  images: {
    // allow the sharper background (quality 90) and the logo (75)
    qualities: [75, 90],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
