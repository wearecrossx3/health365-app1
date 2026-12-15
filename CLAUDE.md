# Health365 — notes for future changes

## The app page (`public/m/index.html`) and live updates
- The Android app ships this same file inside the AAB, and since 2.2.9 it also **downloads the newest
  copy from the website** (`/m/index.html`) and uses it from the next launch (no Play update needed).
- **Every time you change `public/m/index.html`, bump the build number** at the end of the first
  `<script>/*OTA*/(function(B){…})(NNNNNNN);</script>` line in `<head>`. Apps only take a copy whose
  number is higher than their own. Forgetting it = phones don't get the change.
- Lines that are only for the website are wrapped in `<!--web--> … <!--/web-->`; the app strips them.
- Live updates carry only this HTML file. New images are fetched from the website automatically if
  missing in the app; changes to `pdfkit.js`, fonts or native (Java/Kotlin) code still need a Play release.
- A downloaded copy that fails to start is dropped automatically (the app reloads its built-in page).

## Building the AAB
- Copy the page with the web-only blocks removed:
  `python3 -c "import re;s=open('public/m/index.html').read();print(re.sub(r'<!--web-->[\s\S]*?<!--/web-->','',s),end='')" > <aab work>/base/assets/index.html`

## Repo hygiene
- Never commit `node_modules`; revert `tsconfig.tsbuildinfo` after type-checking.
- Pushing to `main` deploys production on Vercel.
