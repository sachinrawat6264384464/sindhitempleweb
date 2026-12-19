/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  eslint: {
    ignoreDuringBuilds: true,
  },
  async redirects() {
    return [
      {
        source: "/raags",
        destination: "/categories",
        permanent: true,
      },
      {
        source: "/raags/:slug*",
        destination: "/categories/:slug*",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
