import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The app is fully dynamic (client-side polling + REST API), so
  // cacheComponents/partialPrefetching bring no benefit here and only produce
  // noisy dev-time segment validation errors.
  // The preview gateway serves the app under a *.space-z.ai host — allow its
  // dev-server resources (fonts, HMR) cross-origin in development.
  allowedDevOrigins: ["*.space-z.ai"],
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
