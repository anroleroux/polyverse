/* ---- demo.js — offline seed (the `dev` build only) ----
   Fills each model's localStorage key when it is missing, so the
   offline demo opens with something to look at. Never overwrites what
   is there. Bump DEMO_VERSION when the shapes change, to reseed. */

var DEMO_VERSION = 3;

function demoGraph(nodes, messages) {
    return {
        format: GRAPH_FORMAT, version: 1, saved: new Date().toISOString(),
        nodes: nodes, messages: messages
    };
}

function seedDemo() {
    if (loadLocal("pv_demo_version")[0] !== DEMO_VERSION) {
        ["pv_devices", "pv_configs", "pv_user"].forEach(function (k) {
            try { localStorage.removeItem(k); } catch (e) { /* blocked */ }
        });
        saveLocal("pv_demo_version", [DEMO_VERSION]);
    }

    var now = Date.now();
    function minsAgo(m) { return new Date(now - m * 60000).toISOString(); }

    if (!localStorage.getItem("pv_devices")) saveLocal("pv_devices", [
        { id: 1, board_id: "E66118604B2F3A21", device_name: "Q7RK", owner_id: "local-user", name: "Workshop lights",
          firmware: "0.9.2", lan_ip: "192.168.1.50", hostname: "neograph-3a21.local",
          desired_config_id: 2, applied_config_id: 2, claimed_at: minsAgo(60 * 24 * 12),
          first_seen: minsAgo(60 * 24 * 12), last_seen: minsAgo(0.2), claim_code: null },
        { id: 2, board_id: "E66118604B4C7D90", device_name: "H2WD", owner_id: "local-user", name: "Greenhouse sensors",
          firmware: "0.9.1", lan_ip: "192.168.1.73", hostname: "neograph-7d90.local",
          desired_config_id: 4, applied_config_id: 4, claimed_at: minsAgo(60 * 24 * 40),
          first_seen: minsAgo(60 * 24 * 40), last_seen: minsAgo(60 * 5), claim_code: null },
        { id: 3, board_id: "E66118604B9915C4", device_name: null, owner_id: "local-user", name: "Desk macro pad",
          firmware: "0.9.2", lan_ip: "192.168.1.81", hostname: null,
          desired_config_id: 6, applied_config_id: 6, claimed_at: minsAgo(60 * 3),
          first_seen: minsAgo(60 * 3), last_seen: minsAgo(0.5), claim_code: null },
        { id: 4, board_id: "E66118604BA0E7F2", device_name: "M4XP", owner_id: null, name: "",
          firmware: "0.9.2", lan_ip: "192.168.1.92", hostname: "neograph-e7f2.local",
          desired_config_id: null, applied_config_id: null, claimed_at: null,
          first_seen: minsAgo(2), last_seen: minsAgo(0.3), claim_code: "K7Q-4MX" }
    ]);

    if (!localStorage.getItem("pv_configs")) saveLocal("pv_configs", [
        { id: 1, device_id: 1, owner_id: null, source: 2, label: "Device backup", created_by: null, created_at: minsAgo(60 * 24 * 12),
          config: demoGraph([{ id: 1, type: "gpi", label: "Switch" }, { id: 2, type: "led", label: "LED" }],
                            ["0A 00 0E", "31 00 00 01 02 03 05", "20 01 00 02 03 00 01 00"]) },
        { id: 2, device_id: 1, owner_id: null, source: 1, label: "lights-evening", created_by: "local-user", created_at: minsAgo(60 * 24 * 2),
          config: demoGraph([{ id: 1, type: "gpi", label: "Switch" }, { id: 2, type: "led", label: "LED" }, { id: 3, type: "light", label: "Strip" }],
                            ["0A 00 17", "31 00 00 01 02 03 05", "20 01 00 02 03 00 01 00", "01 01 00 03 03 00 01 00"]) },
        { id: 3, device_id: 2, owner_id: null, source: 2, label: "Device backup", created_by: null, created_at: minsAgo(60 * 24 * 30),
          config: demoGraph([{ id: 1, type: "ds18b20", label: "Soil temp" }], ["0A 00 08", "40 00 00 01 02 10"]) },
        { id: 4, device_id: 2, owner_id: null, source: 2, label: "Device backup", created_by: null, created_at: minsAgo(60 * 6),
          config: demoGraph([{ id: 1, type: "ds18b20", label: "Soil temp" }, { id: 2, type: "adc", label: "Moisture" }],
                            ["0A 00 0F", "40 00 00 01 02 10", "33 00 00 02 1A"]) },
        /* The library: no device, an owner instead. */
        { id: 5, device_id: null, owner_id: "local-user", source: 3, label: "party-mode", created_by: "local-user", created_at: minsAgo(60 * 24 * 5),
          config: demoGraph([{ id: 1, type: "gpi", label: "Button" }, { id: 2, type: "light", label: "Strip" }],
                            ["0A 00 0E", "31 00 00 01 02 03 05", "01 01 00 03 03 00 01 00"]) },
        { id: 6, device_id: null, owner_id: "local-user", source: 3, label: "macro-pad-default", created_by: "local-user", created_at: minsAgo(60 * 24 * 9),
          config: demoGraph([{ id: 1, type: "gpi", label: "Key 1" }, { id: 2, type: "gpi", label: "Key 2" }],
                            ["0A 00 0E", "31 00 00 01 02 03 05", "31 00 00 02 02 03 06"]) }
    ]);
}
