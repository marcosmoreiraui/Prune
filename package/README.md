# prune-dev

Open any component of your React app, in development, as its own page: the component as it is, its variants and where your code uses it. Comment on it, and your agent (Claude Code, Codex or Cursor) reads the comments over MCP and changes the code.

Development only: none of prune gets into a production build.

## Install

In your app's folder (Vite, or Next's Pages Router; React 18.2, 18.3 or 19; Next's App Router only on [these versions](https://github.com/marcosmoreiraui/Prune#supported)):

```bash
npx prune-dev init
npm run dev
```

`init` adds `prune-dev` to your devDependencies, one line to your `vite.config` or `next.config`, and the MCP server to `.mcp.json` (Claude Code), `.cursor/mcp.json` (Cursor) and `.codex/config.toml` (Codex), and the skills `/design-review` and `/reuse` to `.claude/skills/` (Claude Code). The skills ask prune for their steps, so updating prune is enough to get new ones. Then open the app, click the arrow in prune's toolbar at the bottom right, then double-click a component: its page opens.

When your agent finishes a change, type `/design-review`: a dot shows on the inbox button in prune's toolbar, and its Changes tab lists the components it created or changed: those on the open screen open their page, and for the others prune says where your code uses them. When the change is a screen that looks different with its data (empty, error, no permission), the agent also writes those situations as cases in `.prune/cases`, with made-up data, and ends with a link that shows them side by side. `.prune/` stays out of git. Before it writes a new component, `/reuse` has it look for one your app already has.

More: [versions](https://github.com/marcosmoreiraui/Prune#supported), [options](https://github.com/marcosmoreiraui/Prune#options), [troubleshooting](https://github.com/marcosmoreiraui/Prune#troubleshooting) and [uninstall](https://github.com/marcosmoreiraui/Prune#uninstall).
