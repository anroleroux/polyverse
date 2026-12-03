/* ---- device — one device: its details, configs and their versions, and which
   library config it runs ---- */

var SOURCE_LABEL = { 1: "Upload", 2: "From device", 3: "Library" };

function configRow(c, device, state) {
    var marks = "";
    if (c.id === device.applied_config_id) marks += '<span class="tag tag--on">On device</span>';
    if (c.id === device.desired_config_id && c.id !== device.applied_config_id) {
        marks += '<span class="tag tag--warn">Waiting for device</span>';
    }
    return '<li class="config">' +
        '<div class="config__main">' +
            '<div class="config__label">' + configLabel(c, state.renamingId, marks) + "</div>" +
            '<div class="config__meta">' +
                '<span class="tag tag--' + (c.source === 2 ? "backup" : "upload") + '">' + SOURCE_LABEL[c.source] + "</span>" +
                versionMeta(c) +
                "<span>" + c.nodes + " node" + (c.nodes === 1 ? "" : "s") + " · " + c.messages + " message" + (c.messages === 1 ? "" : "s") + "</span>" +
            "</div>" +
        "</div>" +
        '<div class="config__actions">' +
            versionsButton(c, state) +
            '<a class="btn btn--ghost btn--small" href="#/edit/' + c.id + '">Edit</a>' +
            '<button class="btn btn--ghost btn--small" onclick="downloadConfig(' + c.id + ')">Download</button>' +
            '<button class="btn btn--ghost btn--small" onclick="keepInLibrary(' + c.id + ')">Add to library</button>' +
            (c.id === device.desired_config_id ? "" :
                '<button class="btn btn--small" onclick="pushConfig(' + c.id + ')">Send to device</button>') +
            '<button class="btn btn--ghost btn--small btn--danger" onclick="deleteConfig(' + c.id + ', this)">Delete</button>' +
        "</div>" +
        versionsList(c, state) +
    "</li>";
}

/* The device's library card: add a copy of a library config to its configs,
   to send from there. A device switched to a library config before copies
   came in still shows which. */
function libraryCard(d, library) {
    function find(id) { return library.filter(function (c) { return c.id === id; })[0]; }
    var running = find(d.applied_config_id);
    var waiting = d.desired_config_id !== d.applied_config_id ? find(d.desired_config_id) : null;
    var now = "";
    if (running) now += '<p class="running">Running <strong>' + esc(running.label) + "</strong> from the library</p>";
    if (waiting) now += '<p class="running">Switching to <strong>' + esc(waiting.label) + '</strong><span class="tag tag--warn">Waiting for device</span></p>';

    var add = library.length
        ? '<form class="switcher" onsubmit="addFromLibrary(event)">' +
              '<select class="select" name="config" aria-label="Library config" required>' +
                  '<option value="">Choose a config…</option>' +
                  library.map(function (c) { return '<option value="' + c.id + '">' + esc(c.label) + "</option>"; }).join("") +
              "</select>" +
              '<button class="btn btn--primary btn--small" type="submit">Add</button>' +
          "</form>"
        : '<p class="hint">Your library is empty. <a href="#/library">Open the library</a> to add configs.</p>';

    return '<section class="card">' +
        '<div class="card__row"><h2 class="card__title">Library</h2><a class="btn btn--ghost btn--small" href="#/library">Manage</a></div>' +
        '<p class="running muted">Add a library config to this device\'s configs, then send it from there.</p>' +
        now + add +
    "</section>";
}

function deviceTemplate(state) {
    var d = state.device;
    if (!d) {
        return backLink("#/", "Devices") +
            '<div class="empty">' + (state.missing ? "That device is not in your account." : "Loading…") + "</div>";
    }

    var url = localUrl(d);
    var title = state.renaming
        ? '<form class="rename" onsubmit="saveName(event)">' +
              '<input class="input input--title" name="name" maxlength="60" required value="' + esc(d.name) + '">' +
              '<button class="btn btn--primary btn--small" type="submit">Save</button>' +
              '<button class="btn btn--ghost btn--small" type="button" onclick="deviceView.renaming = false">Cancel</button>' +
          "</form>"
        : '<h1 class="page-title">' + esc(d.name) +
              " " + renameButton("deviceView.renaming = true") + "</h1>";

    var configs = state.configs.length
        ? '<ul class="configs">' + state.configs.map(function (c) { return configRow(c, d, state); }).join("") + "</ul>"
        : '<p class="muted">No configs yet. The device sends its config when it syncs, or upload one exported from neoGraph.</p>';

    return '<div class="page-head">' +
            "<div>" + backLink("#/", "Devices") + title +
            '<div class="page-sub">' + statusPill(d) + "</div></div>" +
            (url ? '<a class="btn btn--primary" href="' + esc(url) + '" target="_blank" rel="noopener">Open on your network ↗</a>' : "") +
        "</div>" +

        '<div class="two-col two-col--wide">' +
            '<section class="card stack">' +
                '<div class="card__row"><h2 class="card__title">Configs</h2>' +
                '<label class="btn btn--small">Upload graph file' +
                    '<input type="file" accept=".json,application/json" hidden onchange="uploadConfig(event)">' +
                "</label></div>" +
                configs +
            "</section>" +

            '<aside class="stack">' +
                libraryCard(d, state.library) +
                '<section class="card">' +
                    '<h2 class="card__title">Details</h2>' +
                    '<dl class="facts facts--rows">' +
                        "<div><dt>Board id</dt><dd class=\"mono\">" + esc(d.board_id) + "</dd></div>" +
                        "<div><dt>Device name</dt><dd class=\"mono\">" + esc(d.device_name || "—") + "</dd></div>" +
                        "<div><dt>Local name</dt><dd class=\"mono\">" + esc(d.hostname || "—") + "</dd></div>" +
                        "<div><dt>LAN address</dt><dd class=\"mono\">" + esc(d.lan_ip || "—") + "</dd></div>" +
                        "<div><dt>Firmware</dt><dd class=\"mono\">" + esc(d.firmware || "—") + "</dd></div>" +
                        "<div><dt>Last sync</dt><dd>" + esc(ago(d.last_seen)) + "</dd></div>" +
                        "<div><dt>Added</dt><dd>" + esc(d.claimed_at ? stamp(d.claimed_at) : "—") + "</dd></div>" +
                    "</dl>" +
                    (url ? '<p class="hint">"Open on your network" works only from the same network as the device.</p>' : "") +
                "</section>" +
                '<section class="card card--danger">' +
                    '<h2 class="card__title">Remove device</h2>' +
                    '<p class="muted">Takes it out of your account and deletes its saved configs. ' +
                    "It shows a new claim code so it can be added again.</p>" +
                    '<button class="btn btn--danger btn--small" onclick="releaseDevice(this)">Remove ' + esc(d.name) + "</button>" +
                "</section>" +
            "</aside>" +
        "</div>";
}

var deviceView = mount(document.getElementById("device"),
    { device: null, configs: [], library: [], missing: false, renaming: false, renamingId: null, versionsId: null, versions: null }, deviceTemplate);

function openDevice(id, quiet) {
    if (!quiet && (!deviceView.device || deviceView.device.id !== id)) {
        deviceView.device = null;
        deviceView.configs = [];
        deviceView.library = [];
        deviceView.missing = false;
        deviceView.renaming = false;
        deviceView.renamingId = null;
        deviceView.versionsId = null;
        deviceView.versions = null;
    }
    /* The device list holds the details; configs and the library come separately. */
    return Promise.all([api("devices"), api("configs", { device_id: id }), api("library")]).then(function (res) {
        var d = res[0].devices.filter(function (x) { return x.id === id; })[0];
        deviceView.device = d || null;
        deviceView.missing = !d;
        deviceView.configs = res[1].configs;
        deviceView.library = res[2].configs;
    }).catch(function (e) {
        deviceView.missing = true;
        if (!quiet) notify(e);
    });
}

function saveName(event) {
    event.preventDefault();
    var name = event.target.name.value;
    api("rename", { device_id: deviceView.device.id, name: name }).then(function (res) {
        deviceView.device = res.device;
        deviceView.renaming = false;
        notify("Renamed");
    }).catch(notify);
}

function uploadConfig(event) {
    var file = event.target.files[0];
    if (!file) return;
    file.text().then(function (text) {
        var data;
        try { data = JSON.parse(text); } catch (e) { throw new Error("That file is not JSON"); }
        if (!data || data.format !== GRAPH_FORMAT) throw new Error("That is not a neoGraph graph file");
        return api("upload", {
            device_id: deviceView.device.id,
            label: file.name.replace(/\.json$/i, ""),
            config: data
        });
    }).then(function () {
        notify("Uploaded");
        return openDevice(deviceView.device.id, true);
    }).catch(notify);
    event.target.value = "";
}

function downloadConfig(id) {
    api("config", { config_id: id }).then(function (res) {
        var c = res.config;
        downloadJson(slug(c.label) + "-v" + c.version + ".json", Object.assign({ name: c.label }, c.data));
    }).catch(notify);
}

function pushConfig(id) {
    api("push", { device_id: deviceView.device.id, config_id: id }).then(function (res) {
        deviceView.device = res.device;
        notify("Sent — the device applies it on its next sync");
    }).catch(notify);
}

function addFromLibrary(event) {
    event.preventDefault();
    var id = Number(event.target.config.value);
    if (!id) return;
    addToDevice(id, deviceView.device.id).then(function () {
        return openDevice(deviceView.device.id, true);
    });
}

function keepInLibrary(id) {
    api("library_add", { config_id: id }).then(function (res) {
        deviceView.library = [res.config].concat(deviceView.library);
        notify("Added to the library");
    }).catch(notify);
}

function deleteConfig(id, button) {
    if (!sure(button)) return;
    api("delete_config", { config_id: id }).then(function () {
        deviceView.configs = deviceView.configs.filter(function (c) { return c.id !== id; });
        notify("Deleted");
    }).catch(notify);
}

function releaseDevice(button) {
    var d = deviceView.device;
    if (!sure(button)) return;
    api("release", { device_id: d.id }).then(function () {
        notify(d.name + " removed");
        location.hash = "#/";
    }).catch(notify);
}
