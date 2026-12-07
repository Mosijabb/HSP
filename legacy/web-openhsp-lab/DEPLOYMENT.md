# Free static deployment — Cloudflare Pages

Documentation checked 2026-10-11. No external deployment was performed. Publishing requires the user's explicit instruction. Development tools/accounts and their costs are separate from operating this app. Provider limits and pricing can change; recheck official documentation before launch.

This app needs only static hosting: no database, paid API, authentication or Pages Functions. Cloudflare provides a `pages.dev` subdomain, so a custom domain is unnecessary.

## Option A: upload a local build

1. Run `npm ci`, `npm test`, and `npm run build` in the app folder. Build output is `dist/`.
2. In Cloudflare's dashboard, open Workers & Pages and choose the Pages application / Direct Upload path. Sign in or create an account yourself as needed.
3. Choose a project name; the working name OpenHSP Lab requires availability checks before public launch. Upload the contents of `dist/` through the dashboard (a ZIP containing those contents is supported).
4. Deploy only after explicitly deciding to publish. Cloudflare returns the provider subdomain, typically `<project>.pages.dev`.
5. Visit that URL. Check the fictional demo, screening, cancellation, CSV export and JSON save/reopen. Confirm worker files and `_headers` are deployed. Retain source and lockfile for reproducibility.

Cloudflare's [Direct Upload guide](https://developers.cloudflare.com/pages/get-started/direct-upload/) documents dashboard and Wrangler upload, a 1,000-file dashboard limit, a 20,000-file Wrangler limit, and a warning that Direct Upload projects cannot later switch to Git integration. This app has only a few built files, well below those limits. Select Git integration initially if you prefer automatic builds.

## Option B: Git integration

1. Put the app in a repository after reviewing code/data rights and choosing the proposed code license.
2. Follow the official [Git integration guide](https://developers.cloudflare.com/pages/get-started/git-integration/) to connect GitHub/GitLab and select the repository and branch.
3. If this app is in a larger repository, set its app folder as the root directory. Build command: `npm run build`. Build output directory: `dist`. Use a Node version satisfying the README requirements (tested version: 24.18.0; configure `NODE_VERSION` if needed).
4. Do not configure Functions, secrets, paid bindings or a custom domain. Deploy and run the browser smoke checks above.

The [Pages limits documentation](https://developers.cloudflare.com/pages/platform/limits/) currently lists Free-plan limits of 500 builds per month, one concurrent build, 20,000 files per site and 25 MiB per asset. This small static build fits these limits. No paid service is required by this architecture; future hosting policies are not guaranteed. Cloudflare hosting is not required for local use.

## Security and privacy

`public/_headers` configures a same-origin Content Security Policy and other headers for Pages. The production app has no third-party resource loads, analytics or prediction calls. Do not add provider analytics or remote scripts without updating the privacy statement. The CSP is intended for the production build; Vite development uses its own module/dev connections.

All imported values are computed locally; ordinary page/asset requests still reach the hosting provider. Data is not persisted automatically: users must save a project. A static hosted URL serves the app publicly; it does not transmit the user's project files to the host. Do not include personal or proprietary datasets in the deployed assets.
