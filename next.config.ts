/** @type {import('next').NextConfig} */
const nextConfig = {
  // Static export: `next build` writes a fully static site to ./out
  // that can be uploaded to Cloudflare Pages via drag and drop.
  output: "export",
  images: {
    // Image optimization requires a Node server, which static hosting lacks.
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "img.youtube.com",
      },
      {
        protocol: "https",
        hostname: "i.ytimg.com",
      },
    ],
  },
};

export default nextConfig;
