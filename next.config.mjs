/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The Health365 phone app, served on the web (iPhone users can
  // "Add to Home Screen"). Files live in public/m/.
  async rewrites() {
    return [{ source: "/m", destination: "/m/index.html" }];
  },
  // Short links for sharing: thehealth365.in/get → Play Store, thehealth365.in/join → dietitian sign-up.
  async redirects() {
    const play = "https://play.google.com/store/apps/details?id=com.frontpagestudios.health365";
    return [
      { source: "/get", destination: play, permanent: false },
      { source: "/download", destination: play, permanent: false },
      { source: "/join", destination: "/join-as-dietitian", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      // The Android app downloads the newest app page from here (live update), so it must be readable from the app.
      {
        source: "/m/index.html",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
        ],
      },
    ];
  },
};

export default nextConfig;
