/** @type {import('next').NextConfig} */

// Sanitize NEXT_PUBLIC_APP_URL - invalid values cause "TypeError: Invalid URL" during build.
// Always override with a valid URL so Vercel builds succeed even if user misconfigures the env var.
const raw = (process.env.NEXT_PUBLIC_APP_URL || '').trim()
const isValidUrl = raw && (raw.startsWith('http://') || raw.startsWith('https://'))
const validAppUrl = isValidUrl
  ? raw
  : process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : 'https://nexus.ai'

const nextConfig = {
  env: {
    // Force valid URL - overrides any invalid value from Vercel env vars
    NEXT_PUBLIC_APP_URL: validAppUrl,
  },
  reactStrictMode: true,

  // Assessment sandboxes load WebAssembly from their own package folders at
  // runtime, so they stay unbundled and their files ship with the routes.
  serverExternalPackages: ['sql.js', 'quickjs-emscripten', '@jitl/quickjs-wasmfile-release-sync'],
  outputFileTracingIncludes: {
    '/api/assessments/**/*': [
      './node_modules/sql.js/dist/sql-wasm-inline.js',
      './node_modules/@jitl/quickjs-wasmfile-release-sync/dist/**/*',
    ],
    '/api/admin/assessments/**/*': [
      './node_modules/sql.js/dist/sql-wasm-inline.js',
      './node_modules/@jitl/quickjs-wasmfile-release-sync/dist/**/*',
    ],
  },

  // Image optimization
  images: {
    remotePatterns: [
      { protocol: 'http', hostname: 'localhost' },
      { protocol: 'https', hostname: 'images.unsplash.com' },
      { protocol: 'https', hostname: 'via.placeholder.com' },
      { protocol: 'https', hostname: 'cdn.skillpassport.ai' },
    ],
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
  },

  // Experimental features for better performance
  experimental: {
    optimizeCss: false,
    optimizePackageImports: ['lucide-react', 'framer-motion', 'recharts', 'date-fns'],
  },
  turbopack: {
    root: __dirname,
    rules: {
      '*.svg': {
        loaders: ['@svgr/webpack'],
        as: '*.js',
      },
    },
  },

  // Performance optimizations
  compress: true,
  poweredByHeader: false,

  // Optimize production builds
  productionBrowserSourceMaps: false,

  // Compiler options
  compiler: {
    removeConsole:
      process.env.NODE_ENV === 'production'
        ? {
            exclude: ['error', 'warn'],
          }
        : false,
  },

  // Headers for security and performance
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          {
            key: 'X-Frame-Options',
            value: 'SAMEORIGIN',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            // The old browser XSS filter is retired and could itself be abused;
            // current advice is to switch it off and rely on the CSP below.
            key: 'X-XSS-Protection',
            value: '0',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              process.env.NODE_ENV === 'production'
                ? "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com"
                : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: https:",
              "font-src 'self' data:",
              // Browser code only talks to our own origin (Sentry goes through the
              // /monitoring tunnel). This blocks third-party beacons/trackers.
              process.env.NODE_ENV === 'production'
                ? "connect-src 'self' https://challenges.cloudflare.com"
                : "connect-src 'self' ws: wss: https://challenges.cloudflare.com",
              // Cloudflare Turnstile's human check runs in a frame.
              'frame-src https://challenges.cloudflare.com',
              // Sentry Replay compresses in a blob: worker (only with consent).
              "worker-src 'self' blob:",
              "frame-ancestors 'self'",
              "base-uri 'self'",
              "form-action 'self'",
              "object-src 'none'",
              ...(process.env.NODE_ENV === 'production' ? ['upgrade-insecure-requests'] : []),
            ].join('; '),
          },
        ],
      },
      {
        // Camera proctoring (PROCTORING_WEBCAM) needs the camera on the attempt
        // page only. Later rules win for the same header, so this narrows the
        // site-wide camera=() above to just these pages.
        source: '/assessments/attempt/:path*',
        headers: [
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(), geolocation=()',
          },
        ],
      },
    ]
  },

  // The old Vercel address still served the whole site. Send its visitors to
  // nexusverified.com with a permanent (308) redirect that keeps the path and
  // query string. Only that exact host matches: nexusverified.com, www (Vercel
  // already redirects it), preview and deployment URLs and localhost are
  // untouched.
  // /api/cron and everything under it is never redirected, on any host: Vercel
  // Cron can call the production deployment on a *.vercel.app address and does
  // not follow redirects (a 3xx ends the job), so a redirect would quietly stop
  // the daily jobs. __tests__/next-config-redirects.test.ts checks this rule.
  async redirects() {
    return [
      {
        source: '/:path((?!api/cron(?:/|$)).*)',
        has: [{ type: 'host', value: 'nexus-app-smoky\\.vercel\\.app' }],
        destination: 'https://nexusverified.com/:path',
        permanent: true,
      },
    ]
  },

  // Webpack configuration for optimization
  webpack: (config, { isServer, dev }) => {
    // Optimize bundle size
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        net: false,
        tls: false,
      }
    }

    // Limit watcher ignores to development-safe paths.
    // Avoid environment-specific folders that can break cloud builds.
    if (dev) {
      config.watchOptions = {
        ...config.watchOptions,
        ignored: ['**/node_modules/**', '**/.next/**'],
      }
    }

    // Performance optimizations
    if (!dev && !isServer) {
      config.optimization = {
        ...config.optimization,
        moduleIds: 'deterministic',
        splitChunks: {
          chunks: 'all',
          cacheGroups: {
            vendor: {
              test: /[\\/]node_modules[\\/]/,
              name: 'vendors',
              priority: 10,
            },
            framerMotion: {
              test: /[\\/]node_modules[\\/]framer-motion[\\/]/,
              name: 'framer-motion',
              priority: 20,
            },
            recharts: {
              test: /[\\/]node_modules[\\/]recharts[\\/]/,
              name: 'recharts',
              priority: 20,
            },
          },
        },
      }
    }

    return config
  },

  // Output: standalone is for Docker/self-hosting; Vercel uses its own format
  ...(process.env.VERCEL ? {} : { output: 'standalone' }),

  // TypeScript configuration
  typescript: {
    ignoreBuildErrors: false,
  },
}

module.exports = nextConfig

// Injected content via Sentry wizard below

const { withSentryConfig } = require('@sentry/nextjs')

module.exports = withSentryConfig(module.exports, {
  // For all available options, see:
  // https://www.npmjs.com/package/@sentry/webpack-plugin#options

  org: 'nexus-ki',
  project: 'javascript-nextjs',

  // Only print logs for uploading source maps in CI
  silent: !process.env.CI,

  // For all available options, see:
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/

  sourcemaps: {
    assets: ['.next/**/*.map'],
  },

  // Route browser requests to Sentry through a Next.js rewrite to circumvent ad-blockers.
  // This can increase your server load as well as your hosting bill.
  // Note: Check that the configured route will not match with your Next.js middleware, otherwise reporting of client-
  // side errors will fail.
  tunnelRoute: '/monitoring',

  webpack: {
    // Enables automatic instrumentation of Vercel Cron Monitors. (Does not yet work with App Router route handlers.)
    // See the following for more information:
    // https://docs.sentry.io/product/crons/
    // https://vercel.com/docs/cron-jobs
    automaticVercelMonitors: true,

    // Tree-shaking options for reducing bundle size
    treeshake: {
      // Automatically tree-shake Sentry logger statements to reduce bundle size
      removeDebugLogging: true,
    },
  },
})
