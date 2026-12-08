# HSP Solvent Optimizer setup

This sets up the HSP Solvent Optimizer (a client-side Vite PWA) from a fresh clone. Local
setup takes about 5 minutes; a first Vercel deploy about 10 more.

## 1. Prerequisites

| Tool or account | Version | Required? |
| --- | --- | --- |
| Node.js | 22.12 or later (`package.json` `engines`); CI and development use Node 24 | Required |
| npm | the one bundled with Node | Required |
| git | any | Required |
| Playwright Chromium (`npx playwright install chromium`) | matches `@playwright/test` | Optional: only for the e2e tests |
| Python 3 with numpy, scipy and openpyxl | n/a | Optional: only to regenerate the legacy golden data or rebuild the solvent table |
| Vercel account (or any static host) | n/a | Optional: only to publish it |

There is no backend, database, account or API key. All data stays in the browser
(IndexedDB) and in files you export.

## 2. Get the code

```bash
git clone git@github.com:Mosijabb/HSP.git
cd HSP                # default branch: main
```

## 3. Install

```bash
npm ci
```

## 4. Configuration

None. The app uses no environment variables. The only optional one is `PW_PORT`, the
port for the e2e preview server (default 4173).

## 5. External services

None are needed to run it. Publishing uses a static host; see step 8.

## 6. Run locally

```bash
npm run dev           # http://localhost:5173
```

The default solvent database loads on first start. To see the production build with the
production security headers:

```bash
npm run build && npm run preview
```

## 7. Verify

```bash
npm run check         # typecheck + lint + format check + unit tests
npm run test:coverage # unit tests with the coverage gate on src/core
npm run build         # type-check and build into dist/ (with the service worker)
npx playwright install chromium   # once
npm run test:e2e      # builds, serves on 127.0.0.1:4173, runs the Playwright tests
```

Passing looks like this: `npm run check` ends with all Vitest tests passing (261 in 14
files on 2026-12-08), the coverage run reports about 98.5 % statements for `src/core`, the
build writes `dist/` with no errors, and every e2e test passes, including the axe checks.
CI (`.github/workflows/ci.yml`) runs the same steps on Node 24.

Optional data scripts: `python scripts/legacy/generate_golden.py` regenerates the legacy
reproduction data, and `python scripts/data/build_solvents.py <cache>` rebuilds the
solvent table (see [docs/DATA.md](docs/DATA.md)).

## 8. Deploy to production

`vercel.json` already sets the framework, build command, output folder and security
headers (strict CSP, `nosniff`, referrer policy, asset caching).

1. In Vercel, choose Add New → Project and import `Mosijabb/HSP`.
2. Keep the detected settings: Framework Vite, build `npm run build`, output `dist`. No
   environment variables are needed.
3. Deploy. Pushes to `main` deploy to production from then on. From the CLI instead:
   `vercel` (preview), then `vercel --prod`.
4. Check the live site:
   - `curl -sI https://<domain>/` shows the `content-security-policy` and
     `x-content-type-options: nosniff` headers;
   - the app installs as a PWA, and reloading with DevTools → Network → Offline still
     works;
   - the browser console shows no CSP errors.
5. Put the live URL in `CITATION.cff` (`url`), along with the other TODO fields there.

Any other static host can serve `dist/`: routing uses the URL hash, so no rewrite rules
are needed. Copy the headers from `vercel.json` to that host.

Before publication use, verify the 42 single-source solvent rows (Library → filter "Not
cross-checked"); see [docs/DATA.md](docs/DATA.md).

## 9. Troubleshooting

- **Vercel deploy fails with "Header at index N has invalid `source` pattern":** Vercel
  rejects nested capturing groups in `vercel.json` header sources. Keep one group with
  escaped dots, as in the current file.
- **`npm run test:e2e` cannot start its server:** port 4173 is taken. Use
  `PW_PORT=5931 npm run test:e2e`.
- **A page stays blank after loading a bad project file or old saved settings:** use the
  page's "Reset view settings and reload" button, or clear the site data for the app's
  origin.
