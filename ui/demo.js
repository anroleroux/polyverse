/* ---- demo.js — offline seed (the `dev` build only) ----
   Fills each model's localStorage key when it is missing, so the
   offline demo opens with something to look at. Never overwrites what
   is there. Bump DEMO_VERSION when the shapes change, to reseed. */

var DEMO_VERSION = 7;

function demoGraph(nodes, messages) {
    return {
        format: GRAPH_FORMAT, version: 1, saved: new Date().toISOString(),
        nodes: nodes, messages: messages
    };
}

function seedDemo() {
    if (loadLocal("pv_demo_version")[0] !== DEMO_VERSION) {
        ["pv_devices", "pv_configs", "pv_config_versions", "pv_user"].forEach(function (k) {
            try { localStorage.removeItem(k); } catch (e) { /* blocked */ }
        });
        saveLocal("pv_demo_version", [DEMO_VERSION]);
    }

    var now = Date.now();
    function minsAgo(m) { return new Date(now - m * 60000).toISOString(); }

    if (!localStorage.getItem("pv_devices")) saveLocal("pv_devices", [
        { id: 1, board_id: "E66118604B2F3A21", device_name: "Q7RK", owner_id: "local-user", name: "Workshop lights",
          firmware: "0.9.2", lan_ip: "192.168.1.50", hostname: "neograph-3a21.local", sync_seconds: 30, demo_live: true,
          desired_config_id: 2, applied_config_id: 2, claimed_at: minsAgo(60 * 24 * 12),
          first_seen: minsAgo(60 * 24 * 12), last_seen: minsAgo(0.2), claim_code: null },
        { id: 2, board_id: "E66118604B4C7D90", device_name: "H2WD", owner_id: "local-user", name: "Greenhouse sensors",
          firmware: "0.9.1", lan_ip: "192.168.1.73", hostname: "neograph-7d90.local", sync_seconds: 60,
          desired_config_id: 4, applied_config_id: 4, claimed_at: minsAgo(60 * 24 * 40),
          first_seen: minsAgo(60 * 24 * 40), last_seen: minsAgo(60 * 5), claim_code: null },
        { id: 3, board_id: "E66118604B9915C4", device_name: null, owner_id: "local-user", name: "Desk macro pad",
          firmware: "0.9.2", lan_ip: "192.168.1.81", hostname: null, sync_seconds: 45, demo_live: true,
          desired_config_id: 7, applied_config_id: 7, claimed_at: minsAgo(60 * 3),
          first_seen: minsAgo(60 * 3), last_seen: minsAgo(0.5), claim_code: null },
        { id: 4, board_id: "E66118604BA0E7F2", device_name: "M4XP", owner_id: null, name: "",
          firmware: "0.9.2", lan_ip: "192.168.1.92", hostname: "neograph-e7f2.local", sync_seconds: 30, demo_live: true,
          desired_config_id: null, applied_config_id: null, claimed_at: null,
          first_seen: minsAgo(2), last_seen: minsAgo(0.3), claim_code: "K7Q-4MX" }
    ]);

    /* Real graph files, made with neoGraph's own UI, so the editor opens them. */
    if (!localStorage.getItem("pv_configs")) seedConfigs([
        { id: 1, device_id: 1, owner_id: null, source: 2, label: "Bench", created_by: null, created_at: minsAgo(60 * 24 * 12),
          config: demoGraph([
                {id: 1, type: "button", label: "Switch"},
                {id: 2, type: "led", label: "Bench light"}
            ], [
                "10 00 00 01 00",
                "a0 00 00 01 06 53 77 69 74 63 68",
                "a1 00 00 01 04 ff 38 00 00",
                "20 01 00 02 03 00 01 00",
                "a0 00 00 02 0b 42 65 6e 63 68 20 6c 69 67 68 74",
                "a1 00 00 02 04 00 64 00 00",
                "a2 00 00 02 04 00 00 80 00"
            ]) },
        { id: 2, device_id: 1, owner_id: null, source: 1, label: "lights-evening", created_by: "local-user", created_at: minsAgo(60 * 24 * 2),
          config: demoGraph([
                {id: 1, type: "button", label: "Switch"},
                {id: 2, type: "led", label: "Bench light"},
                {id: 3, type: "slider", label: "Strip level"},
                {id: 4, type: "neopixel", label: "NEOPIXEL"}
            ], [
                "10 00 00 01 00",
                "a0 00 00 01 06 53 77 69 74 63 68",
                "a1 00 00 01 04 ff 38 00 00",
                "20 01 00 02 03 00 01 00",
                "a0 00 00 02 0b 42 65 6e 63 68 20 6c 69 67 68 74",
                "a1 00 00 02 04 00 64 00 00",
                "a2 00 00 02 04 00 00 80 00",
                "12 00 00 03 01 00",
                "a0 00 00 03 0b 53 74 72 69 70 20 6c 65 76 65 6c",
                "a1 00 00 03 04 ff 38 00 a0",
                "26 01 00 04 15 00 03 00 00 00 00 10 00 00 28 02 04 04 00 06 00 00 00 00 ff 00",
                "a0 00 00 04 08 4e 45 4f 50 49 58 45 4c",
                "a1 00 00 04 04 00 64 00 a0",
                "a2 01 00 04 07 00 00 80 00 00 03 00"
            ]) },
        { id: 3, device_id: 2, owner_id: null, source: 2, label: "Greenhouse", version_of: 4, created_by: null, created_at: minsAgo(60 * 24 * 30),
          config: demoGraph([
                {id: 1, type: "ds18b20", label: "Soil temp"},
                {id: 2, type: "plot", label: "Soil temp"}
            ], [
                "33 00 00 01 02 0f 03",
                "a0 00 00 01 09 53 6f 69 6c 20 74 65 6d 70",
                "a1 00 00 01 04 ff 38 00 00",
                "02 01 00 02 04 00 01 00 0a",
                "a0 00 00 02 09 53 6f 69 6c 20 74 65 6d 70",
                "a1 00 00 02 04 00 64 00 00",
                "a2 00 00 02 04 00 00 80 00"
            ]) },
        { id: 4, device_id: 2, owner_id: null, source: 2, label: "Greenhouse", created_by: null, created_at: minsAgo(60 * 6),
          config: demoGraph([
                {id: 1, type: "ds18b20", label: "Soil temp"},
                {id: 2, type: "plot", label: "Soil temp"},
                {id: 3, type: "adc", label: "Moisture"},
                {id: 4, type: "light", label: "Moisture"}
            ], [
                "33 00 00 01 02 0f 03",
                "a0 00 00 01 09 53 6f 69 6c 20 74 65 6d 70",
                "a1 00 00 01 04 ff 38 00 00",
                "02 01 00 02 04 00 01 00 0a",
                "a0 00 00 02 09 53 6f 69 6c 20 74 65 6d 70",
                "a1 00 00 02 04 00 64 00 00",
                "a2 00 00 02 04 00 00 80 00",
                "32 00 00 03 01 00",
                "a0 00 00 03 08 4d 6f 69 73 74 75 72 65",
                "a1 00 00 03 04 ff 38 00 a0",
                "01 01 00 04 03 00 00 00",
                "a0 00 00 04 08 4d 6f 69 73 74 75 72 65",
                "a1 00 00 04 04 00 64 00 a0"
            ]) },
        /* The library: no device, an owner instead. */
        { id: 5, device_id: null, owner_id: "local-user", source: 3, label: "party-mode", created_by: "local-user", created_at: minsAgo(60 * 24 * 5),
          config: demoGraph([
                {id: 1, type: "button", label: "Party"},
                {id: 2, type: "blink", label: "Blink"},
                {id: 3, type: "led", label: "Strobe"},
                {id: 4, type: "slider", label: "Level"},
                {id: 5, type: "neopixel", label: "NEOPIXEL"}
            ], [
                "10 00 00 01 00",
                "a0 00 00 01 05 50 61 72 74 79",
                "a1 00 00 01 04 ff 38 00 00",
                "49 01 00 02 0b 00 01 00 00 00 00 c8 00 00 00 c8",
                "a0 00 00 02 05 42 6c 69 6e 6b",
                "a1 00 00 02 04 00 00 00 00",
                "a2 00 00 02 04 00 00 80 00",
                "20 01 00 03 03 00 02 00",
                "a0 00 00 03 06 53 74 72 6f 62 65",
                "a1 00 00 03 04 00 c8 00 00",
                "a2 00 00 03 04 00 00 80 00",
                "12 00 00 04 01 00",
                "a0 00 00 04 05 4c 65 76 65 6c",
                "a1 00 00 04 04 ff 38 00 a0",
                "26 01 00 05 15 00 04 00 00 00 00 10 00 00 28 02 04 04 00 06 00 00 00 00 ff 00",
                "a0 00 00 05 08 4e 45 4f 50 49 58 45 4c",
                "a1 00 00 05 04 00 64 00 a0",
                "a2 01 00 05 07 00 00 80 00 00 04 00"
            ]) },
        { id: 6, device_id: null, owner_id: "local-user", source: 3, label: "macro-pad-default", created_by: "local-user", created_at: minsAgo(60 * 24 * 9),
          config: demoGraph([
                {id: 1, type: "gpi", label: "Key 1"},
                {id: 2, type: "gpi", label: "Key 2"},
                {id: 3, type: "keyboard", label: "Keys"}
            ], [
                "31 00 00 01 02 03 02",
                "a0 00 00 01 05 4b 65 79 20 31",
                "a1 00 00 01 04 ff 38 00 00",
                "31 00 00 02 02 00 02",
                "a0 00 00 02 05 4b 65 79 20 32",
                "a1 00 00 02 04 ff 38 00 78",
                "23 01 00 03 06 00 01 00 00 00 28",
                "a0 00 00 03 04 4b 65 79 73",
                "a1 00 00 03 04 00 64 00 3c",
                "a2 00 00 03 04 f7 f5 77 f5"
            ]) },
        /* The macro pad runs its own copy of it, added from the library. */
        { id: 7, device_id: 3, owner_id: null, source: 1, label: "macro-pad-default", created_by: "local-user", created_at: minsAgo(60 * 2),
          config: demoGraph([
                {id: 1, type: "gpi", label: "Key 1"},
                {id: 2, type: "gpi", label: "Key 2"},
                {id: 3, type: "keyboard", label: "Keys"}
            ], [
                "31 00 00 01 02 03 02",
                "a0 00 00 01 05 4b 65 79 20 31",
                "a1 00 00 01 04 ff 38 00 00",
                "31 00 00 02 02 00 02",
                "a0 00 00 02 05 4b 65 79 20 32",
                "a1 00 00 02 04 ff 38 00 78",
                "23 01 00 03 06 00 01 00 00 00 28",
                "a0 00 00 03 04 4b 65 79 73",
                "a1 00 00 03 04 00 64 00 3c",
                "a2 00 00 03 04 f7 f5 77 f5"
            ]) }
    ]);
}

/* Each config as its version 1, and a row with version_of as an earlier version
   of that config instead (the greenhouse's soil-only graph, before the device
   added moisture). */
function seedConfigs(rows) {
    var configs = [], versions = [];
    rows.forEach(function (r) {
        r.digest = graphDigest(r.config);
        if (r.version_of) return;
        r.version = 1;
        r.updated_at = r.created_at;
        configs.push(r);
    });
    rows.forEach(function (r) {
        var c = configs.filter(function (x) { return x.id === (r.version_of || r.id); })[0];
        versions.push({ config_id: c.id, config: r.config, digest: r.digest,
            origin: r.source === 2 ? 2 : 1, created_at: r.created_at });
    });
    versions.sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; });
    versions.forEach(function (v, i) {
        v.id = i + 1;
        var c = configs.filter(function (x) { return x.id === v.config_id; })[0];
        v.version = versions.filter(function (w) { return w.config_id === c.id && w.created_at <= v.created_at; }).length;
        if (v.version > 1) {
            c.version = v.version;
            c.created_at = c.created_at < v.created_at ? c.created_at : v.created_at;
        }
    });
    configs.forEach(function (c) {
        var first = versions.filter(function (v) { return v.config_id === c.id; })[0];
        c.created_at = first.created_at;
    });
    saveLocal("pv_configs", configs);
    saveLocal("pv_config_versions", versions);
}
