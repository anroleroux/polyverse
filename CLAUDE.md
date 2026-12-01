# CLAUDE.md

polyverse — the web app where a user finds, claims, configures and backs up
their neoGraph devices. Built the unframe way (see the unframe skill in
anroleroux/anroleroux.github.io: `.claude/skills/unframe/SKILL.md`). Key rules:

- Source lives in `ui/`; `ui/dist/` is generated and git-ignored.
- One component per file in `ui/comps/`: a pure template, one `mount(...)`
  into a global named after it, and its handlers. Register each in
  `make/js.map` AND `make/js.dev.map` (the dev map adds the demo seed) and add its `/* {{name-js}} */`
  token to `ui/layout.js`.
- Templates are pure string builders; escape data with `esc()`.
- All data goes through `api(action, params)` in `ui/layout.js`. Online it
  calls the `pv-api` edge function; offline, `localApi()` answers the same
  actions from localStorage. Add an action to BOTH, with the same shapes.
- **Update the README's Models section in the same change** whenever a
  table, model or field changes, and keep `ui/demo.js` in step (bump
  `DEMO_VERSION`).
- Schema changes are new numbered files in `db/`; tables are prefixed `pv_`
  (they share the anroleroux.co.za Supabase project) and stay RLS-on with no
  policies — the edge functions are the only way in.
- Styling is polyverse's own (`ui/layout.css`), NOT the anroleroux.co.za blog
  style. Use the tokens in `:root` (spacing `--s*`, type `--t-*`, colours);
  every colour has a dark-mode value.
- Builds: `make dev` (offline, demo seed), `make stg` / `make prd` (online,
  need SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY).
