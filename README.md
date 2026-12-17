# prune

A tool for designers who build UI with coding agents. In the app you are developing, double-click a component: prune opens its page, with the real component drawn on its own, its variants, the ways your code uses it and its data states. Comment on it, and your agent (Claude Code, Codex or Cursor) reads the comments over MCP and changes the code.

prune runs only in development; none of it reaches a production build. It is an early project, not published on npm yet.

![A component's page in prune: the component, a playground for its props and its variants](docs/images/component.png)

## What you get

- **A component's page:** the component as your app draws it, a playground for its props, its variants, the examples found in your code and its loading, empty and error states.
- **Comments:** on a component's page, on the app's screen or on a case. They reach your agent over MCP, and its answers come back to prune.
- **Changes:** when the agent finishes, the components it created or changed. Those on the open screen open their page; for the others prune says where your code uses them.
- **Cases:** for a change to a whole screen, the agent writes its situations (empty, error, no permission) with made-up data in `.prune/cases`, and gives you a link that shows them side by side, on a phone or a desktop width.

prune shows and you judge: it never marks a case as right or wrong.

![Commenting on a status badge on the app's screen](docs/images/comment.png)

![The cases of a change to an order's panel: cancelled, refunded, long orders, loading and error](docs/images/cases.png)

The app in the screenshots is [Mesa](https://github.com/nunxcc/mesa-dashboard) (MIT), with a change made for the example.

## Supported

- React 18.2, 18.3 and 19 (19.0 to 19.3).
- Vite 5 to 8, serving `index.html`.
- Next 14 to 16 with the Pages Router. With Turbopack, Next 16.4 or later; otherwise webpack.
- Next's App Router only on Next 14.2.33 and 16.4, whose React canaries prune knows. Not yet tried with the installed package.
- Node 20 or later.

On anything else prune does not load, and says why on the page or in the browser console.

## Install

### 1. Get the package

`prune-dev` is not published yet. Build it from this repo (Node 22; the first time also `(cd stage-a && npm ci)`):

```bash
node package/scripts/pack.mjs      # prints the path of package/out/prune-dev-0.1.0.tgz
```

copy that file next to your app's folder (in its parent folder, so the path npm writes in `package.json` is `file:../prune-dev-0.1.0.tgz` and holds no path from your machine) and, in your app's folder, install it as a dev dependency:

```bash
npm install --save-dev ../prune-dev-0.1.0.tgz    # pnpm add -D / yarn add -D / bun add -d work too
```

(Once it is published this step is not needed. Until then, `--no-install` below makes sure `npx` runs the copy you installed and never fetches a package of that name from npm.)

### 2. Set it up

```bash
npx --no-install prune-dev init
```

In your app's folder. If it says `prune-dev` is not found, step 1 did not install it. It changes only these files and lists each one it changes:

- `vite.config.*`: `import prune from 'prune-dev/vite'` and `prune()` first in `plugins`; or `next.config.*`: the export wrapped in `withPrune(...)`, imported plainly in a `.ts` config and, in `.mjs`/`.js`, in a way that keeps the config working where `prune-dev` is not installed (`next start` after a production install).
- `.claude/skills/design-review/SKILL.md` and `.claude/skills/reuse/SKILL.md`: the skills `/design-review` and `/reuse` for Claude Code. Each is a few lines that ask prune for the steps, so updating prune is enough to get new ones. A skill with that name that you wrote or changed stays as it is, and `init` says so.
- `.mcp.json` (Claude Code), `.cursor/mcp.json` (Cursor) and `.codex/config.toml` (Codex): an MCP server named `prune-dev` that runs `npx --no-install prune-dev mcp` (Cursor's also passes `--root ${workspaceFolder}`). Other entries in those files stay as they were.
- `package.json` and the lockfile, only if `prune-dev` is not installed yet (through the app's package manager).

Running it again changes nothing. If your config has a shape it can't edit safely (two `plugins` arrays, only a bundler's `plugins`, two exports, no config file), it changes nothing there, prints the two lines to add by hand and exits with code 1. In an app without React, Vite or Next it changes nothing.

### 3. Use it

Start your app as always and open it on `localhost`. prune's toolbar is at the bottom right:

- **Open a component** (the arrow): click a component for its menu, or double-click it to open its page.
- **Comment:** click anything on the screen and write.
- **Comments and changes** (the tray): every comment, what your agent answered, and the components it changed. A dot says there is something new.
- **More:** hide the toolbar until you close the tab.

In Claude Code:

- `/design-review`: the agent sends you what it changed. If a screen changes with its data, it also writes the cases and ends with the link that opens them.
- `/reuse`: the agent looks for a component you already have before it writes a new one.

To update prune, update the `prune-dev` package, restart the dev server and start a new conversation with your agent.

### Options

- `PRUNE=0 npm run dev`: the app without prune (no loader, no server).
- prune's server listens on `127.0.0.1` only, on a port derived from the app's folder (between 43000 and 45008); the MCP finds it the same way. `PRUNE_PORT=<port>` fixes it: then the MCP needs it too, in the `env` of its entry (`"env": { "PRUNE_PORT": "<port>" }` in `.mcp.json` and `.cursor/mcp.json`, `env = { PRUNE_PORT = "<port>" }` in `.codex/config.toml`).
- The page talks to prune through the dev server itself (`/__prune-dev/` on Vite, only for connections from this machine, even with `vite --host`), so a strict Content Security Policy does not block it. On Next it loads from `http://127.0.0.1:<port>`. Open the app on `localhost`: from another machine prune does not load, except through `share` (below).
- Under Vitest and Storybook prune stays off.
- **Experimental.** To open the app from another machine (a phone, a teammate) through a tunnel: with the app's dev server up, start the tunnel on a free port (`cloudflared tunnel --url http://localhost:<port>`), then, in the app's folder, `npx --no-install prune-dev share <app port> --port <port> --host <the tunnel's host>`. It sends prune's requests to prune and the rest to the app, and answers only on the tunnel's host and `localhost`. Anyone with the tunnel's address reaches the app and can leave prune comments, which your agent reads and acts on, so stop it when you are done. Comments left through the tunnel reach your agent marked «came through the shared link», so it checks with you before changing code. If you set `PRUNE_PORT`, give `share` the same. If the app sends you to its own URL after signing in (NextAuth's `NEXTAUTH_URL`), start it with the tunnel's address there; on Vite, add the tunnel's host to `server.allowedHosts`.

### Troubleshooting

- After installing, the app's dev server fails with `Could not resolve "<package>"`: the app's lockfile held optional peer dependencies of another package, and npm drops them on any install (not only this one). Add each at the range that package asks for in its `peerDependencies`: `npm install --save-dev <package>@<range>`.
- The agent says «prune isn't running»: start the app's dev server; if you set `PRUNE_PORT`, give it to the MCP too (Options).
- No toolbar at the bottom right: open the browser console; prune says there why it did not load (React version, not on localhost, the dev server stopped).
- A component's page has no examples, or says some variants may be missing: prune reads your code with your app's TypeScript (5; not yet 7, the one new Vite apps come with). Run `npm install --save-dev typescript@5`, in an app in JavaScript also add a `tsconfig.json` with `{ "compilerOptions": { "jsx": "preserve", "allowJs": true }, "include": ["src"] }`, and restart the dev server.

### Production

The dev server's config is the only thing that loads prune, and only in development. A production build that carries prune fails (Vite, Next with webpack, and Next 15.4 or later with Turbopack). To check a build folder by hand: `npx prune-dev check-build dist` (or `.next`). `next start` after a production install without dev dependencies works with a `.mjs`/`.js` config; with `next.config.ts`, install `prune-dev` there too (it has no dependencies and does nothing outside `next dev`).

### Uninstall

Remove the `prune-dev` import and `prune()` (or `withPrune(...)`) from the config, the `prune-dev` entry from `.mcp.json`, `.cursor/mcp.json` and `.codex/config.toml`, the folders `.claude/skills/design-review` and `.claude/skills/reuse` if `init` wrote them (a skill of that name your project had before is not prune's: `init` never replaces one), the `.prune` folder (your cases and what prune built for them) with its line in `.git/info/exclude`, and run `npm uninstall prune-dev`.

## How it works

See [docs/how-it-works.md](docs/how-it-works.md).

## Develop

Node 22.

```bash
cd stage-a
npm ci
npm test
npm run typecheck
npm run setup:react18 && npm run test:react18   # the same tests on React 18
cd ..
node package/scripts/pack.mjs                   # builds the package into package/out/
```

- `stage-a/`: prune's source. `runtime/` captures and draws components, `canvas/` is the component's page, `ui/` the toolbar, comments and cases, `server/` the local server and the MCP.
- `package/`: what gets installed, `prune-dev`. `package/scripts/` has the checks to run against an app with prune installed.
- `locales/`: every text of the interface.

## License

MIT. Some base components and design tokens are adapted from [Arc](https://uiarc.dev) ([MIT](stage-a/ui/arc/LICENSE)). The package carries the licenses of everything it includes.
