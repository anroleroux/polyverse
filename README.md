# polyverse

The web app for neoGraph devices: a user signs in, finds a device that has
come online on their network, claims it with the code it shows, and from then
on can see it, back up its graph, and send it a new one.

Served at **anroleroux.co.za/polyverse** (a GitHub Pages project site under
the user site's custom domain). It uses the same Supabase project and accounts
as anroleroux.co.za, with its own look.

Built the **unframe** way: plain HTML/CSS/JS, a ~120-line Proxy reactivity
core, and an `awk`-based Makefile that composes everything into one static
`ui/dist/index.html`. No framework, no npm.

## Status — phase 2

- Web app: magic-link sign-in, device list, add device (nearby + claim code),
  device page (rename, configs, upload, download, send to device, remove),
  and a config library: configs of your own, which can be duplicated and
  added to any device's configs, to send from there. Configs are edited in place with neoGraph's own
  graph and settings views (see "The editor").
- Backend: `pv_devices` and `pv_configs` tables, the `pv-api` (user) and
  `pv-device` (device) edge functions.
- `tools/fake-device.mjs`: a pretend device that speaks the real device API.
- **Firmware** (phase 2, in `anroleroux/neograph`): a neoGraph device that
  has joined a WiFi network registers with `pv-device` over HTTPS, shows its
  claim code in its own page's Network view and on its serial console, syncs
  every 30 s (or the period set on the device, which can also turn polyverse
  off), backs its graph up and applies configs sent from here. Its token comes
  from its chip, so a claimed device rejoins by itself after a reflash or a
  wiped flash. It answers mDNS as `neograph-xxxx.local`. It talks to staging unless built with
  `make build POLYVERSE_ENV=1`; neoGraph's PROTOCOL.md, "polyverse", has the
  details.
- Not yet: the browser bridge between polyverse and a device's local page,
  production deploy.

## Build

```bash
make dev        # offline: localStorage + demo seed → ui/dist/index.html
make stg SUPABASE_URL=… SUPABASE_PUBLISHABLE_KEY=…   # online, env 0
make prd SUPABASE_URL=… SUPABASE_PUBLISHABLE_KEY=…   # online, env 1
make clean
```

Every build also builds the editor from a neoGraph checkout, `NEOGRAPH`
(default `../neograph`): `make dev NEOGRAPH=~/src/neograph`. Without one it
builds anyway and the editor says it is missing. The Pages workflow checks
neoGraph out itself, at the branch in the repository variable `NEOGRAPH_REF`
(default `main`).

Preview with any static server, e.g. `cd ui/dist && python3 -m http.server`.
In `dev`, any email signs you in, and the unclaimed demo device's code is
shown next to it under "Add a device".

## The editor

polyverse doesn't have its own graph editor: it uses neoGraph's. `make editor`
(part of every build) runs neoGraph's `make uidev` and copies the page to
`ui/dist/editor/index.html`. `#/edit/<config id>` (or `#/edit/new`) frames it
as `editor/index.html?embed`. In that mode neoGraph's page edits a graph file
polyverse hands it, with its Graph view and the picked node's Settings view
(its Command view runs it with canned data), and hands it back on Save. They
talk with `postMessage`, same origin only (`ui/comps/editor.js`; in neoGraph,
`ui/content/graph.js`, "Embedded"):

| To the editor | From the editor |
|---|---|
| `neograph:load { file }` — show this graph (`null`: empty) | `neograph:ready` — once, when it listens |
| `neograph:get` — send the graph | `neograph:save { file }` — Save pressed, or asked for |
| | `neograph:error { message }` — a file it can't show, or too large a graph |

What Save does:

- **New** → a new library config (`library_add`).
- **Any other config** → a new version of it (`update_config`), if the graph
  changed. For a library config with "Also send the change to …" ticked,
  devices running it get it again on their next sync.

Sending a device's own config to it stays on the device page ("Send to
device").

The editor works on graphs only. A device's name, WiFi and other networking
are not in graph files and stay on the device.

## How it fits together

```
browser (polyverse) ── pv-api ──▶ Supabase ◀── pv-device ── neoGraph device
                                                           (or tools/fake-device.mjs)
```

1. **Register.** At startup the device calls `pv-device` `register`
   with its board id and its secret device token. neoGraph firmware derives
   the token from its chip (a hash of the RP2350's private random ID), so it
   is the same after any reflash or flash erase. A device that brings no token
   (like `tools/fake-device.mjs` the first time) is issued one to keep. While
   unclaimed it gets a claim code like `K7Q-4MX`, valid for an hour, which it
   shows on its own page and serial console.
2. **Find & claim.** polyverse lists unclaimed devices seen in the last 15
   minutes from the same public IP as the browser. The user enters the code to
   claim one; the code is the proof they have the device in hand. Claims are
   rate-limited per user.
3. **Sync.** Every `poll_seconds` (30) the device calls `sync` with its
   token: last seen and LAN address are updated, its current graph is backed
   up if it changed, and any config the user sent is handed back. The device
   confirms it with `applied_config_id` on the next sync.
4. **Remove.** Releasing a device clears its owner and deletes its configs;
   on its next sync it gets a new claim code.

A claimed device must present its token to re-register; neoGraph firmware
always can. A device whose token changed (a fake device that lost its state
file) can re-register only while unclaimed — remove it in polyverse first.
While a device is unclaimed, a register with a different token replaces it.

"Open on your network" is a plain `http://` link to the device's mDNS name or
LAN IP. Browsers allow top-level navigation from an https page to http, and it
only works from the device's own network.

## Models

All tables live in the public schema of the shared Supabase project, prefixed
`pv_`. RLS is on with **no policies**: the publishable key cannot read or
write them. The edge functions (service role) are the only way in, and
`pv-api` scopes every query to `owner_id = <the signed-in user>`.

`env` is `0` = staging, `1` = production. polyverse is served from the same
origin in both builds, so env comes from the build stamp `DB_ENV` (rewritten
by `make stg`). Rows reference an owner (`auth.users`) or a device rather than
a browser `sessions` row: users are signed in, and devices are not browsers.

### `pv_devices` — one per neoGraph device per env

| Column | Type | Notes |
|---|---|---|
| `id` | `BIGSERIAL` PK | |
| `env` | `SMALLINT` | 0 staging / 1 production |
| `board_id` | `TEXT` | the RP2350's unique id, upper-case hex; `UNIQUE (env, board_id)` |
| `owner_id` | `UUID` → `auth.users(id)` | `NULL` = unclaimed; `ON DELETE SET NULL` |
| `name` | `TEXT` | set when claimed (the user's, else `device_name`); `''` while unclaimed |
| `device_name` | `TEXT` | the name the device calls itself (its own settings, later its access point's SSID); shown under "On your network". `db/002_device_name.sql` |
| `token_hash` | `TEXT` | salted SHA-256 of the device token (never stored raw) |
| `claim_code_hash` | `TEXT` | salted SHA-256 of the current claim code; `NULL` once claimed |
| `claim_expires_at` | `TIMESTAMPTZ` | |
| `firmware` | `TEXT` | reported by the device |
| `lan_ip` | `TEXT` | the device's IPv4 address on its LAN |
| `hostname` | `TEXT` | its mDNS name, e.g. `neograph-a1b2.local` |
| `sync_seconds` | `INTEGER` | how often the device syncs (its own period, else `poll_seconds`), as it last said; the countdown under Online. `NULL`: not reported (older firmware), taken as 30. `db/004_sync_seconds.sql` |
| `ip_hash` | `TEXT` | salted hash of its public IP, for "nearby" |
| `desired_config_id` | `BIGINT` → `pv_configs(id)` | config the user sent (the device's own or a library one); `ON DELETE SET NULL` |
| `applied_config_id` | `BIGINT` → `pv_configs(id)` | config the device confirmed; `ON DELETE SET NULL` |
| `claimed_at` | `TIMESTAMPTZ` | |
| `first_seen` / `last_seen` | `TIMESTAMPTZ` | `last_seen` bumped on every call |

### `pv_configs` — saved graph files: a device's, or the user's library

| Column | Type | Notes |
|---|---|---|
| `id` | `BIGSERIAL` PK | |
| `env` | `SMALLINT` | |
| `device_id` | `BIGINT` → `pv_devices(id)` | `ON DELETE CASCADE`; `NULL` for a library config |
| `owner_id` | `UUID` → `auth.users(id)` | a library config's owner; `NULL` for a device's config; `ON DELETE CASCADE`. `db/003_library.sql` |
| `source` | `SMALLINT` | 1 = user upload, 2 = from the device, 3 = library. Library ⇔ no `device_id` and an `owner_id` (`pv_configs_library_check`) |
| `label` | `TEXT` | the config's name: the file name for uploads and library files, the device's config name (neoGraph's `FIELD_DEVICE_CONFIG_NAME`, "Untitled" without one) for configs from the device; renameable, and a rename reaches the device running it |
| `config` | `JSONB` | the latest version's neoGraph graph file (`format: "neograph-graph"`, `version`, `nodes`, `messages`; no `name`, the label is that), ≤ 256 KB |
| `version` | `INTEGER` | the latest version's number, from 1. `db/005_config_versions.sql` |
| `digest` | `TEXT` | the latest graph's SHA-256 in hex: of its `messages`, each trimmed, lower case, single spaces, joined by newlines. The same graph, the same digest. `db/005` |
| `created_by` | `UUID` → `auth.users(id)` | `NULL` for configs from the device |
| `created_at` | `TIMESTAMPTZ` | when version 1 came |
| `updated_at` | `TIMESTAMPTZ` | when the latest version came; lists are newest first by it. `db/005` |

### `pv_config_versions` — every version of each config (`db/005_config_versions.sql`)

| Column | Type | Notes |
|---|---|---|
| `id` | `BIGSERIAL` PK | |
| `config_id` | `BIGINT` → `pv_configs(id)` | `ON DELETE CASCADE` |
| `version` | `INTEGER` | 1, 2, …; `UNIQUE (config_id, version)` |
| `config` | `JSONB` | that version's graph file |
| `digest` | `TEXT` | as `pv_configs.digest` |
| `origin` | `SMALLINT` | who made it: 1 polyverse (upload, editor, restore), 2 the device |
| `created_at` | `TIMESTAMPTZ` | |

A config's latest version is both here and in `pv_configs`. A change of its
graph adds a version: Save in the editor, Restore (an old version made the
latest again, as a new one) and a save on the device. The same graph again
adds none. The newest 50 versions of each config are kept.

**From the device.** A device sends its graph with the name of its config.
`pv-device` files it under that name among the device's configs: a new version
of the config with that name if the graph changed, else a new config. A graph
without a name goes to the config the device runs, or else "Untitled". The
device then runs that config. A config sent to a device carries its name,
which the device takes, and a sync answer without a config says the name of
the one it runs (`config_name`), so a rename in polyverse reaches it.

**The library** is the user's own shelf of configs, up to 200 per user, not
tied to a device. The app doesn't send a library config to a device: "Add to
device" copies it into the device's configs as an upload (`config`, then
`upload`), and the device page sends that. So a device's list shows what it
can run, and editing the library copy doesn't change a device. "Duplicate"
is `library_add {config_id}`. Releasing a device deletes its own configs but
not the library. `push` still takes a library config (devices switched to
one before copies came in); deleting it clears it from devices waiting for
or running it (`ON DELETE SET NULL`).

The offline build keeps the same rows in localStorage under `pv_devices`,
`pv_configs` and `pv_config_versions` (plus `pv_user`, the locally signed-in user, and
`pv_demo_version`). Offline device rows also carry the demo `claim_code` in
plain text — only the demo does that.

## Edge functions

Both take `POST` JSON with an `action`. Responses are JSON; errors are
`{ "error": "…" }` with a 4xx/5xx status.

**`pv-api`** — bearer is the user's access token. Actions: `devices`,
`nearby`, `claim {code, name}`, `rename {device_id, name}`,
`release {device_id}`, `configs {device_id}`, `config {config_id}`,
`upload {device_id, label, config}`, `push {device_id, config_id}` (a config
of that device's or from the library), `rename_config {config_id, label}`,
`update_config {config_id, config, resend?}` (a new version, if the graph
changed; `resend` clears the applied config of the devices running it, so they
get it again), `versions {config_id}`, `version {config_id, version}`,
`restore_version {config_id, version}` (that version again, as a new one),
`delete_config {config_id}`, `library`, `library_add {label, config}` or
`library_add {config_id, label?}` (copies one of the user's configs). Every
call also sends `env`.

**`pv-device`** — the device sends `env`, `board_id`, `token`, `firmware`,
`lan_ip`, `hostname`, `device_name` with every call, and a sync adds
`sync_seconds` (how often it syncs).

- `register` → `{ device_token?, claimed, claim_code?, claim_expires_at?, poll_seconds }`.
  A `token` of 64 lower-case hex digits is the device's own and is kept;
  `device_token` comes back only when one is issued instead — keep it.
- `sync { sync_seconds?, backup?, fresh?, applied_config_id? }` →
  `{ claimed, name, claim_code?, claim_expires_at?, config?: { id, data }, config_name?, backed_up, poll_seconds }`.
  `backup` is the device's graph file with its config's `name`; it is filed
  as a version (see `pv_config_versions`), and `backed_up` says one was added.
  `config.data` carries the config's `name`; `config_name`, sent when no
  config is, is the name of the config the device runs. `fresh: true` (instead
  of a backup) says the device's flash had no config, so it runs the default
  one with no graph: it gets the config it ran sent again. A backup with no
  messages is never filed.

Both rate-limit through the blog's shared `rate_limits` table, under their own
`pv:`-prefixed keys so they never share an allowance with the blog.

## Setup (once)

1. **Schema** — run `db/001_devices.sql`, `db/002_device_name.sql`,
   `db/003_library.sql`, `db/004_sync_seconds.sql` and
   `db/005_config_versions.sql`, in order, in the Supabase SQL editor (the "website"
   project).
2. **Functions** — deploy with JWT verification off (see `supabase/config.toml`):
   ```bash
   supabase functions deploy pv-api --no-verify-jwt
   supabase functions deploy pv-device --no-verify-jwt
   ```
   They use the project's existing `IP_HASH_SALT` secret.
3. **Auth redirect** — in Supabase → Authentication → URL Configuration, add
   `https://anroleroux.co.za/polyverse/**` to the redirect URLs, or the magic
   link falls back to the site URL.
4. **Repo secrets** — add `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` to
   this repo's Actions secrets. Until they exist, the workflow deploys the
   offline demo.
5. **Pages** — Settings → Pages → Source: GitHub Actions; under
   Settings → Environments → github-pages, allow all branches to deploy.

## Fake devices

```bash
node tools/fake-device.mjs --url https://<ref>.supabase.co --key <publishable key> --name bench
```

Registers a staging (`--env 0`, the default) device, prints its claim code,
then syncs every 30 s: backing up its graph and applying any config sent from
polyverse. State (token, graph) lives in `.fake-devices/` so it survives
restarts; run several with different `--name`s. `--once` does one round.

## Deploying

Every pushed branch deploys to anroleroux.co.za/polyverse
(`.github/workflows/pages.yml`) as the staging build. The production build
(`make prd`) needs its own deploy path before launch — for example a staging
repo/subdomain and a production repo, as anroleroux.co.za does, or the move to
`polyverse.anroleroux.co.za`. When the hostname changes, add it to
`ALLOWED_ORIGINS` in `pv-api` and the Supabase redirect URLs, and redeploy.

## Layout

```
ui/
  layout.html  layout.css  layout.js  reactivity.js  demo.js  favicon.svg
  comps/   toast  bar  signin  devices  adddevice  device  library  editor
make/      tpl.mk  js.map  js.dev.map  web.map
db/        001_devices.sql  002_device_name.sql  003_library.sql  004_sync_seconds.sql  005_config_versions.sql
supabase/  config.toml  functions/pv-api  functions/pv-device
tools/     fake-device.mjs
```

## Credits

Icons used on [svgrepo.com](https://www.svgrepo.com)
- [wolf-kit-rounded-line](https://www.svgrepo.com/collection/wolf-kit-rounded-line-icons/)
