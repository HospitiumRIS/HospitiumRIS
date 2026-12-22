/**
 * Security headers on every response (#31). The production nginx adds X-Frame-Options,
 * X-Content-Type-Options and Referrer-Policy as well; these cover the headers nginx
 * does not set, and every deployment that does not go through it (previews, local).
 * A full Content-Security-Policy is left for later: it needs a page-by-page pass.
 */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Only this site may frame its pages (file previews are same-origin)
  { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
  // Nothing in the app uses these; refuse them outright
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  ...(process.env.NODE_ENV === 'production'
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }]
    : []),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  // Don't announce the framework (#45)
  poweredByHeader: false,
  // Keep Prisma's native query engine out of the Turbopack bundle.
  serverExternalPackages: ['@prisma/client', 'prisma'],
  // Allow LAN / alternate host access during `next dev` (e.g. http://192.168.x.x:3001)
  allowedDevOrigins: [
    'localhost',
    '127.0.0.1',
    '192.168.0.110',
    ...(process.env.ALLOWED_DEV_ORIGINS?.split(',').map((o) => o.trim()).filter(Boolean) || []),
  ],
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
