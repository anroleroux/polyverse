/* ============================================================
   polyverse — layout.js
   The shell the composer wraps around every component: the reactive
   core, the data layer (online: Supabase edge functions; offline:
   localStorage), auth, shared helpers and the router, then the
   components themselves.
   ============================================================ */

/* {{reactivity-js}} */

/* ---- Offline data layer ----
   One localStorage key per model, holding that model's JSON array,
   mirroring the pv_* tables (see the README's Models section). The
   offline build runs entirely from these; the online build never
   touches them. */

function loadLocal(model) {
    try {
        return JSON.parse(localStorage.getItem(model)) || [];
    } catch (e) {
        return [];
    }
}

function saveLocal(model, rows) {
    try {
        localStorage.setItem(model, JSON.stringify(rows));
    } catch (e) { /* storage blocked → nothing persists */ }
}

function nextLocalId(model) {
    return loadLocal(model).reduce(function (max, row) {
        return row.id > max ? row.id : max;
    }, 0) + 1;
}

/* A graph's digest, as pv-api computes it (db/005_config_versions.sql): SHA-256,
   in hex, of its messages, each trimmed, in lower case with single spaces,
   joined by newlines. Synchronous, for localApi; a plain SHA-256 of UTF-8 text. */
function graphDigest(file) {
    var text = (file.messages || []).map(function (m) {
        return String(m).trim().toLowerCase().replace(/\s+/g, " ");
    }).join("\n");
    var bytes = Array.from(new TextEncoder().encode(text));
    var K = [], H = [], n = 2, i, j;
    function frac(x) { return (x - Math.floor(x)) * 4294967296 | 0; }
    for (var found = 0; found < 64; n++) {
        for (j = 2; j * j <= n && n % j; j++);
        if (j * j > n) {
            if (found < 8) H[found] = frac(Math.pow(n, 1 / 2));
            K[found++] = frac(Math.pow(n, 1 / 3));
        }
    }
    var bits = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (i = 7; i >= 0; i--) bytes.push(i > 3 ? 0 : (bits >>> (i * 8)) & 0xFF);
    function rotr(x, r) { return x >>> r | x << (32 - r); }
    for (i = 0; i < bytes.length; i += 64) {
        var w = [];
        for (j = 0; j < 64; j++) {
            if (j < 16) {
                w[j] = bytes[i + 4 * j] << 24 | bytes[i + 4 * j + 1] << 16 | bytes[i + 4 * j + 2] << 8 | bytes[i + 4 * j + 3];
            } else {
                var a = w[j - 15], b = w[j - 2];
                w[j] = (w[j - 16] + (rotr(a, 7) ^ rotr(a, 18) ^ a >>> 3) + w[j - 7] + (rotr(b, 17) ^ rotr(b, 19) ^ b >>> 10)) | 0;
            }
        }
        var h = H.slice();
        for (j = 0; j < 64; j++) {
            var t1 = (h[7] + (rotr(h[4], 6) ^ rotr(h[4], 11) ^ rotr(h[4], 25)) + (h[4] & h[5] ^ ~h[4] & h[6]) + K[j] + w[j]) | 0;
            var t2 = ((rotr(h[0], 2) ^ rotr(h[0], 13) ^ rotr(h[0], 22)) + (h[0] & h[1] ^ h[0] & h[2] ^ h[1] & h[2])) | 0;
            h = [(t1 + t2) | 0, h[0], h[1], h[2], (h[3] + t1) | 0, h[4], h[5], h[6]];
        }
        for (j = 0; j < 8; j++) H[j] = (H[j] + h[j]) | 0;
    }
    return H.map(function (x) { return ("0000000" + (x >>> 0).toString(16)).slice(-8); }).join("");
}

/* {{demo-js}} */

/* ---- Config ---- */

var ONLINE_SECONDS = 90;        /* a device that synced this recently is "online" */
var SYNC_SECONDS = 30;          /* pv-device's poll_seconds: a device that hasn't said how often it syncs */
var GRAPH_FORMAT = "neograph-graph";

//online-start
// Substituted by `make stg` / `make prd` from SUPABASE_URL and
// SUPABASE_PUBLISHABLE_KEY. Not secrets: they ship in this file.
var SUPABASE_URL = "__SUPABASE_URL__";
var SUPABASE_ANON = "__SUPABASE_PUBLISHABLE_KEY__";

// Which build this is: 1 = production, 0 = staging. `make stg` rewrites
// it. polyverse is served from the same origin in both builds, so the
// edge functions take env from here.
var DB_ENV = 1;

var sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON);
//online-end

/* ---- Auth ----
   One shared `session` object: { status, email }. status is
   "loading" | "out" | "sent" | "in". The online build uses Supabase's
   magic link (the same accounts as anroleroux.co.za); the offline
   build signs in any email locally. */

var session = { status: "loading", email: "", token: "" };

function signIn(email) {
    //online-start
    return sb.auth.signInWithOtp({
        email: email,
        options: { emailRedirectTo: location.origin + location.pathname }
    }).then(function (res) {
        if (res.error) throw new Error(res.error.message);
        session.status = "sent";
        session.email = email;
        render();
    });
    //online-end
    saveLocal("pv_user", [{ id: "local-user", email: email }]);
    session.status = "in";
    session.email = email;
    render();
    return Promise.resolve();
}

function signOut() {
    //online-start
    sb.auth.signOut();
    //online-end
    saveLocal("pv_user", []);
    session.status = "out";
    session.email = "";
    session.token = "";
    location.hash = "#/";
    render();
}

function startAuth() {
    //online-start
    sb.auth.onAuthStateChange(function (event, s) {
        session.status = s ? "in" : (session.status === "sent" ? "sent" : "out");
        session.email = s ? s.user.email : session.email;
        session.token = s ? s.access_token : "";
        render();
    });
    return;
    //online-end
    var user = loadLocal("pv_user")[0];
    session.status = user ? "in" : "out";
    session.email = user ? user.email : "";
    render();
}

/* ---- The API ----
   api(action, params) → Promise of the response object. Online it
   posts to the pv-api edge function; offline, localApi() answers the
   same actions from localStorage, so the components cannot tell the
   difference. Errors reject with an Error whose message is for people. */

function api(action, params) {
    //online-start
    return fetch(SUPABASE_URL + "/functions/v1/pv-api", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + session.token,
            "apikey": SUPABASE_ANON
        },
        body: JSON.stringify(Object.assign({ action: action, env: DB_ENV }, params || {}))
    }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (body) {
            if (!r.ok) throw new Error(body.error || "Something went wrong (" + r.status + ")");
            return body;
        });
    });
    //online-end
    return new Promise(function (resolve, reject) {
        try { resolve(localApi(action, params || {})); } catch (e) { reject(e); }
    });
}

/* The offline build's pretend device: it applies config `configId` on its
   "next sync", a few seconds from now. */
function pretendSync(deviceId, configId) {
    setTimeout(function () {
        var all = loadLocal("pv_devices");
        all.forEach(function (x) {
            if (x.id === deviceId && x.desired_config_id === configId) {
                x.applied_config_id = configId;
                x.last_seen = new Date().toISOString();
            }
        });
        saveLocal("pv_devices", all);
        if (route.name === "device" && deviceView.device && deviceView.device.id === deviceId) openDevice(deviceId, true);
        if (route.name === "library") openLibrary(true);
    }, 4000);
}

/* The offline stand-in for pv-api. Same actions, same shapes. */
function localApi(action, p) {
    var devices = loadLocal("pv_devices");
    /* The demo's live devices sync on schedule, every sync_seconds. */
    var now = Date.now();
    devices.forEach(function (d) {
        if (!d.demo_live) return;
        var every = syncSeconds(d) * 1000, then = new Date(d.last_seen).getTime();
        if (now - then >= every) d.last_seen = new Date(then + Math.floor((now - then) / every) * every).toISOString();
    });
    saveLocal("pv_devices", devices);
    var configs = loadLocal("pv_configs");
    var versions = loadLocal("pv_config_versions");
    var me = "local-user";
    var MAX_VERSIONS = 50;

    function own(id) {
        return devices.filter(function (d) { return d.id === Number(id) && d.owner_id === me; })[0];
    }
    function ownConfig(id) {
        var c = configs.filter(function (c) { return c.id === Number(id); })[0];
        if (!c) return null;
        if (c.device_id === null) return c.owner_id === me ? c : null;
        return own(c.device_id) ? c : null;
    }
    function graphFile(f) {
        if (!f || f.format !== GRAPH_FORMAT || !Array.isArray(f.messages)) throw new Error("that is not a neoGraph graph file");
        return f;
    }
    function pub(d) {
        return {
            id: d.id, board_id: d.board_id, name: d.name, device_name: d.device_name, firmware: d.firmware,
            lan_ip: d.lan_ip, hostname: d.hostname, sync_seconds: d.sync_seconds, desired_config_id: d.desired_config_id,
            applied_config_id: d.applied_config_id, claimed_at: d.claimed_at,
            first_seen: d.first_seen, last_seen: d.last_seen
        };
    }
    function summary(c) {
        return {
            id: c.id, source: c.source, label: c.label, created_at: c.created_at,
            version: c.version, digest: c.digest, updated_at: c.updated_at,
            nodes: (c.config.nodes || []).length, messages: (c.config.messages || []).length
        };
    }
    function withoutName(f) {
        var copy = Object.assign({}, f);
        delete copy.name;
        return copy;
    }
    /* A new config, as its version 1 (as pv-api's newConfig). */
    function newConfig(row, f) {
        var now = new Date().toISOString();
        var c = Object.assign({ id: nextLocalId("pv_configs"), created_by: me, created_at: now, updated_at: now,
            config: withoutName(f), version: 1 }, row);
        c.digest = graphDigest(c.config);
        configs.push(c);
        versions.push({ id: nextLocalId("pv_config_versions"), config_id: c.id, version: 1, config: c.config,
            digest: c.digest, origin: 1, created_at: now });
        saveLocal("pv_configs", configs);
        saveLocal("pv_config_versions", versions);
        return c;
    }
    /* A new latest version of c, unless it is the latest already (as pv-api's newVersion). */
    function newVersion(c, f) {
        var config = withoutName(f), digest = graphDigest(config);
        if (digest === c.digest) return c;
        var now = new Date().toISOString();
        c.version += 1;
        c.config = config;
        c.digest = digest;
        c.updated_at = now;
        versions.push({ id: nextLocalId("pv_config_versions"), config_id: c.id, version: c.version, config: config,
            digest: digest, origin: 1, created_at: now });
        versions = versions.filter(function (v) { return v.config_id !== c.id || v.version > c.version - MAX_VERSIONS; });
        saveLocal("pv_configs", configs);
        saveLocal("pv_config_versions", versions);
        return c;
    }
    function versionOf(c, n) {
        return versions.filter(function (v) { return v.config_id === c.id && v.version === Number(n); })[0];
    }
    function versionSummary(v) {
        return {
            version: v.version, digest: v.digest, origin: v.origin, created_at: v.created_at,
            nodes: (v.config.nodes || []).length, messages: (v.config.messages || []).length
        };
    }
    function newestFirst(a, b) { return b.updated_at < a.updated_at ? -1 : 1; }
    function forgetConfigs(gone) {
        saveLocal("pv_config_versions", versions.filter(function (v) { return gone.indexOf(v.config_id) < 0; }));
    }

    switch (action) {
        case "devices":
            return { devices: devices.filter(function (d) { return d.owner_id === me; }).map(pub) };

        case "nearby":
            return {
                devices: devices.filter(function (d) { return !d.owner_id; }).map(function (d) {
                    return { id: d.id, board_id: d.board_id, device_name: d.device_name, firmware: d.firmware, last_seen: d.last_seen, demo_code: d.claim_code };
                })
            };

        case "claim": {
            var code = String(p.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
            if (code.length !== 6) throw new Error("a claim code is 6 letters and digits");
            var d = devices.filter(function (d) {
                return !d.owner_id && d.claim_code.replace("-", "") === code;
            })[0];
            if (!d) throw new Error("no device is showing that code");
            d.owner_id = me;
            d.name = String(p.name || "").trim() || d.device_name || "neoGraph " + d.board_id.slice(-4);
            d.claimed_at = new Date().toISOString();
            saveLocal("pv_devices", devices);
            return { device: pub(d) };
        }

        case "rename": {
            var d = own(p.device_id);
            if (!d) throw new Error("no such device");
            if (!String(p.name || "").trim()) throw new Error("a name is required");
            d.name = String(p.name).trim().slice(0, 60);
            saveLocal("pv_devices", devices);
            return { device: pub(d) };
        }

        case "release": {
            var d = own(p.device_id);
            if (!d) throw new Error("no such device");
            d.owner_id = null; d.name = ""; d.claimed_at = null;
            d.desired_config_id = null; d.applied_config_id = null;
            saveLocal("pv_devices", devices);
            saveLocal("pv_configs", configs.filter(function (c) { return c.device_id !== d.id; }));
            forgetConfigs(configs.filter(function (c) { return c.device_id === d.id; }).map(function (c) { return c.id; }));
            return { ok: true };
        }

        case "configs": {
            var d = own(p.device_id);
            if (!d) throw new Error("no such device");
            return {
                configs: configs.filter(function (c) { return c.device_id === d.id; })
                    .sort(newestFirst)
                    .map(summary)
            };
        }

        case "config": {
            var c = ownConfig(p.config_id);
            if (!c) throw new Error("no such config");
            return { config: Object.assign(summary(c), { device_id: c.device_id, data: c.config }) };
        }

        case "upload": {
            var d = own(p.device_id);
            if (!d) throw new Error("no such device");
            var c = newConfig({ device_id: d.id, owner_id: null, source: 1,
                label: String(p.label || "").trim().slice(0, 80) || "Uploaded config" }, graphFile(p.config));
            return { config: summary(c) };
        }

        case "push": {
            var d = own(p.device_id);
            var c = ownConfig(p.config_id);
            if (!d || !c || (c.device_id !== null && c.device_id !== d.id)) throw new Error("no such config for that device");
            d.desired_config_id = c.id;
            saveLocal("pv_devices", devices);
            pretendSync(d.id, c.id);
            return { device: pub(d) };
        }

        case "rename_config": {
            var c = ownConfig(p.config_id);
            if (!c) throw new Error("no such config");
            var label = String(p.label || "").trim().slice(0, 80);
            if (!label) throw new Error("a name is required");
            c.label = label;
            saveLocal("pv_configs", configs);
            return { config: summary(c) };
        }

        case "update_config": {
            var c = ownConfig(p.config_id);
            if (!c) throw new Error("no such config");
            newVersion(c, graphFile(p.config));
            var resent = 0;
            if (p.resend === true) {
                devices.forEach(function (d) {
                    if (d.owner_id === me && d.desired_config_id === c.id && d.applied_config_id === c.id) {
                        d.applied_config_id = null;
                        resent++;
                        pretendSync(d.id, c.id);
                    }
                });
                saveLocal("pv_devices", devices);
            }
            return { config: summary(c), resent: resent };
        }

        case "versions": {
            var c = ownConfig(p.config_id);
            if (!c) throw new Error("no such config");
            return {
                versions: versions.filter(function (v) { return v.config_id === c.id; })
                    .sort(function (a, b) { return b.version - a.version; })
                    .map(versionSummary)
            };
        }

        case "version": {
            var c = ownConfig(p.config_id);
            var v = c && versionOf(c, p.version);
            if (!v) throw new Error("no such version");
            return { version: Object.assign(versionSummary(v), { data: v.config }) };
        }

        case "restore_version": {
            var c = ownConfig(p.config_id);
            var v = c && versionOf(c, p.version);
            if (!v) throw new Error("no such version");
            return { config: summary(newVersion(c, v.config)) };
        }

        case "library":
            return {
                configs: configs.filter(function (c) { return c.device_id === null && c.owner_id === me; })
                    .sort(newestFirst)
                    .map(summary)
            };

        case "library_add": {
            var f, label = String(p.label || "").trim().slice(0, 80);
            if (p.config_id !== undefined) {
                var from = ownConfig(p.config_id);
                if (!from) throw new Error("no such config");
                f = from.config;
                label = label || from.label;
            } else {
                f = graphFile(p.config);
            }
            var c = newConfig({ device_id: null, owner_id: me, source: 3, label: label || "Library config" }, f);
            return { config: summary(c) };
        }

        case "delete_config": {
            var c = ownConfig(p.config_id);
            if (!c) throw new Error("no such config");
            saveLocal("pv_configs", configs.filter(function (x) { return x.id !== c.id; }));
            forgetConfigs([c.id]);
            /* As the table's ON DELETE SET NULL does. */
            devices.forEach(function (d) {
                if (d.desired_config_id === c.id) d.desired_config_id = null;
                if (d.applied_config_id === c.id) d.applied_config_id = null;
            });
            saveLocal("pv_devices", devices);
            return { ok: true };
        }
    }
    throw new Error("unknown action");
}

/* ---- Shared helpers ---- */

function secondsSince(iso) {
    return iso ? (Date.now() - new Date(iso).getTime()) / 1000 : Infinity;
}

/* How often a device syncs: what it last said, else pv-device's default. */
function syncSeconds(device) {
    return device.sync_seconds > 0 ? device.sync_seconds : SYNC_SECONDS;
}

function isOnline(device) {
    return secondsSince(device.last_seen) < ONLINE_SECONDS;
}

/* "just now", "4 min ago", "3 h ago", "12 Nov". */
function ago(iso) {
    var s = secondsSince(iso);
    if (s === Infinity) return "never";
    if (s < 45) return "just now";
    if (s < 3600) return Math.round(s / 60) + " min ago";
    if (s < 86400) return Math.round(s / 3600) + " h ago";
    return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function stamp(iso) {
    return new Date(iso).toLocaleString(undefined, {
        day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"
    });
}

/* Where to reach the device on its own LAN: the mDNS name if it has
   one, else its IP. A plain http link from this https page is a
   top-level navigation, which browsers allow. */
function localUrl(device) {
    var host = device.hostname || device.lan_ip;
    return host ? "http://" + host + "/" : "";
}

function downloadJson(name, data) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
}

function slug(text) {
    return String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "device";
}

/* ---- Icons ----
   From the Wolf Kit rounded line set on svgrepo.com (see the README's
   Credits), drawn in the text colour. */

var ICON_BACK = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8.70711 16.2929C9.09763 16.6834 9.09763 17.3166 8.70711 17.7071C8.31658 18.0976 7.68342 18.0976 7.29289 17.7071L2.29289 12.7071C1.90237 12.3166 1.90237 11.6834 2.29289 11.2929L7.29289 6.29289C7.68342 5.90237 8.31658 5.90237 8.70711 6.29289C9.09763 6.68342 9.09763 7.31658 8.70711 7.70711L5.41421 11L21 11C21.5523 11 22 11.4477 22 12C22 12.5523 21.5523 13 21 13L5.41422 13L8.70711 16.2929Z"/></svg>';

var ICON_PENCIL = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="M18.4324 4C18.2266 4 18.0227 4.04055 17.8325 4.11933C17.6423 4.19811 17.4695 4.31358 17.3239 4.45914L5.25659 16.5265L4.42524 19.5748L7.47353 18.7434L19.5409 6.67608C19.6864 6.53051 19.8019 6.3577 19.8807 6.16751C19.9595 5.97732 20 5.77348 20 5.56761C20 5.36175 19.9595 5.1579 19.8807 4.96771C19.8019 4.77752 19.6864 4.60471 19.5409 4.45914C19.3953 4.31358 19.2225 4.19811 19.0323 4.11933C18.8421 4.04055 18.6383 4 18.4324 4ZM17.0671 2.27157C17.5 2.09228 17.9639 2 18.4324 2C18.9009 2 19.3648 2.09228 19.7977 2.27157C20.2305 2.45086 20.6238 2.71365 20.9551 3.04493C21.2864 3.37621 21.5492 3.7695 21.7285 4.20235C21.9077 4.63519 22 5.09911 22 5.56761C22 6.03611 21.9077 6.50003 21.7285 6.93288C21.5492 7.36572 21.2864 7.75901 20.9551 8.09029L8.69996 20.3454C8.57691 20.4685 8.42387 20.5573 8.25597 20.6031L3.26314 21.9648C2.91693 22.0592 2.54667 21.9609 2.29292 21.7071C2.03917 21.4534 1.94084 21.0831 2.03526 20.7369L3.39694 15.7441C3.44273 15.5762 3.53154 15.4231 3.6546 15.3001L15.9097 3.04493C16.241 2.71365 16.6343 2.45086 17.0671 2.27157Z"/></svg>';

/* A link back to `href`, labelled `label`. */
function backLink(href, label) {
    return '<a class="back" href="' + href + '">' + ICON_BACK + "<span>" + esc(label) + "</span></a>";
}

/* The pencil button that starts renaming; `onclick` is its handler's source. */
function renameButton(onclick) {
    return '<button class="icon-btn" onclick="' + onclick + '" aria-label="Rename" title="Rename">' + ICON_PENCIL + "</button>";
}

/* Delete buttons ask once more, on the button itself: the first click turns
   its text into "Sure?" for a few seconds, and only a click on "Sure?" goes
   ahead. True when it should go ahead. */
var SURE_MS = 4000;

function sure(button) {
    if (button.dataset.armed) return true;
    var text = button.textContent;
    button.dataset.armed = "1";
    button.textContent = "Sure?";
    setTimeout(function () {
        delete button.dataset.armed;
        button.textContent = text;
    }, SURE_MS);
    return false;
}

/* ---- Components ---- */

/* {{toast-js}} */
/* {{bar-js}} */
/* {{signin-js}} */
/* {{devices-js}} */
/* {{adddevice-js}} */
/* {{device-js}} */
/* {{library-js}} */
/* {{editor-js}} */

/* ---- Router ----
   Hash routes, so deep links work on GitHub Pages with no 404 trick:
     #/              your devices
     #/add           add a device
     #/device/<id>   one device
     #/library       the config library
     #/edit/<id>     a config in the editor; #/edit/new, a new library config
   Supabase's magic link lands with "#access_token=…"; anything that
   is not "#/…" is left alone for it. */

var route = { name: "devices", id: null };

function parseRoute() {
    var h = location.hash;
    if (h.indexOf("#/") !== 0) return { name: "devices", id: null };
    var parts = h.slice(2).split("/");
    if (parts[0] === "add") return { name: "add", id: null };
    if (parts[0] === "library") return { name: "library", id: null };
    if (parts[0] === "edit" && (parts[1] === "new" || Number(parts[1]) > 0)) {
        return { name: "edit", id: parts[1] === "new" ? "new" : Number(parts[1]) };
    }
    if (parts[0] === "device" && Number(parts[1]) > 0) return { name: "device", id: Number(parts[1]) };
    return { name: "devices", id: null };
}

function show(id, visible) {
    var el = document.getElementById(id);
    if (el) el.hidden = !visible;
}

/* Show the view for the current route and session, loading its data. */
function render() {
    bar.email = session.email;
    bar.signedIn = session.status === "in";
    bar.route = route.name;
    signinView.status = session.status;
    signinView.email = session.email;

    var signedIn = session.status === "in";
    show("signin", !signedIn && session.status !== "loading");
    show("devices", signedIn && route.name === "devices");
    show("adddevice", signedIn && route.name === "add");
    show("device", signedIn && route.name === "device");
    show("library", signedIn && route.name === "library");
    show("editor", signedIn && route.name === "edit");
    if (!signedIn) return;

    if (route.name === "devices") loadDevices();
    if (route.name === "add") openAdd();
    if (route.name === "device") openDevice(route.id);
    if (route.name === "library") openLibrary();
    if (route.name === "edit") openEditor(route.id);
}

window.addEventListener("hashchange", function () {
    if (location.hash.indexOf("#/") !== 0 && location.hash !== "") return;
    route = parseRoute();
    window.scrollTo(0, 0);
    render();
});

/* Keep "online"/"last seen" fresh, and pick up syncs, without a reload. */
var refreshedAt = 0;

function refreshQuietly() {
    if (session.status !== "in" || document.hidden) return;
    refreshedAt = Date.now();
    if (route.name === "devices") loadDevices(true);
    /* Not while a name is being typed: a re-render would throw it away. */
    if (route.name === "device" && !deviceView.renaming && !deviceView.renamingId) openDevice(route.id, true);
    if (route.name === "library" && !libraryView.renamingId) openLibrary(true);
}

setInterval(refreshQuietly, 20000);

/* And soon after a shown device's next sync is due, so its countdown starts
   again from full: a couple of seconds after, then every few seconds for a
   while if the sync is late. */
var SYNC_GRACE_S = 2;
var SYNC_RETRY_S = 5;
var SYNC_WATCH_S = 30;

setInterval(function () {
    if (Date.now() - refreshedAt < SYNC_RETRY_S * 1000) return;
    var shown = route.name === "devices" ? devicesView.list
        : route.name === "device" && deviceView.device ? [deviceView.device] : [];
    var due = shown.some(function (d) {
        if (!isOnline(d)) return false;
        var late = secondsSince(d.last_seen) - syncSeconds(d);
        return late > SYNC_GRACE_S && late < SYNC_GRACE_S + SYNC_WATCH_S;
    });
    if (due) refreshQuietly();
}, 1000);

route = parseRoute();
if (typeof seedDemo === "function") seedDemo();
startAuth();
