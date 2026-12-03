/* ---- library — your own shelf of configs, for any of your devices ---- */

/* Where a library config is in use: "<name> on device" / "<name> waiting". */
function libraryUse(c, devices) {
    return devices.filter(function (d) {
        return d.applied_config_id === c.id || d.desired_config_id === c.id;
    }).map(function (d) {
        var waiting = d.desired_config_id === c.id && d.applied_config_id !== c.id;
        return '<a href="#/device/' + d.id + '">' + esc(d.name) + "</a>" +
            (waiting ? '<span class="tag tag--warn">Waiting</span>' : '<span class="tag tag--on">On device</span>');
    });
}

/* The inline rename form, shared with the device page's config rows. */
function configLabel(c, renamingId, extra) {
    if (c.id === renamingId) {
        return '<form class="rename" onsubmit="saveConfigLabel(event, ' + c.id + ')">' +
            '<input class="input" name="label" maxlength="80" required value="' + esc(c.label) + '" aria-label="Config name">' +
            '<button class="btn btn--primary btn--small" type="submit">Save</button>' +
            '<button class="btn btn--ghost btn--small" type="button" onclick="renameConfig(null)">Cancel</button>' +
        "</form>";
    }
    return esc(c.label) + ' <button class="icon-btn" onclick="renameConfig(' + c.id + ')" aria-label="Rename" title="Rename">✎</button>' + (extra || "");
}

function libraryRow(c, state) {
    var use = libraryUse(c, state.devices);
    var free = state.devices.filter(function (d) { return d.desired_config_id !== c.id; });
    var options = free.map(function (d) {
        return '<option value="' + d.id + '">' + esc(d.name) + "</option>";
    }).join("");
    return '<li class="config">' +
        '<div class="config__main">' +
            '<div class="config__label">' + configLabel(c, state.renamingId) + "</div>" +
            '<div class="config__meta">' +
                "<span>" + esc(stamp(c.created_at)) + "</span>" +
                "<span>" + c.nodes + " node" + (c.nodes === 1 ? "" : "s") + " · " + c.messages + " message" + (c.messages === 1 ? "" : "s") + "</span>" +
                (use.length ? "<span>Used by " + use.join(", ") + "</span>" : "") +
            "</div>" +
        "</div>" +
        '<div class="config__actions">' +
            (options ? '<select class="select" aria-label="Use on a device" onchange="useLibraryConfig(' + c.id + ', this)">' +
                '<option value="">Use on…</option>' + options + "</select>" : "") +
            '<a class="btn btn--small" href="#/edit/' + c.id + '">Edit</a>' +
            '<button class="btn btn--ghost btn--small" onclick="downloadLibraryConfig(' + c.id + ')">Download</button>' +
            '<button class="btn btn--ghost btn--small btn--danger" onclick="deleteLibraryConfig(' + c.id + ')">Delete</button>' +
        "</div>" +
    "</li>";
}

function libraryTemplate(state) {
    var head = '<div class="page-head">' +
        "<div><h1 class=\"page-title\">Library</h1>" +
        '<p class="page-sub">Configs of your own, for any of your devices. Switch a device to one here or on its page.</p></div>' +
        '<div class="page-actions">' +
            '<label class="btn">Upload graph file' +
                '<input type="file" accept=".json,application/json" hidden onchange="uploadLibraryConfig(event)">' +
            "</label>" +
            '<a class="btn btn--primary" href="#/edit/new">New config</a>' +
        "</div>" +
    "</div>";

    if (state.loading && !state.configs.length) return head + '<div class="empty">Loading…</div>';

    if (!state.configs.length) {
        return head + '<div class="empty card">' +
            '<div class="empty__title">No library configs yet</div>' +
            "<p>Make one in the editor, upload a graph file exported from neoGraph, or keep one of a " +
            "device's configs with “Add to library” on its page.</p>" +
            '<a class="btn btn--primary" href="#/edit/new">New config</a>' +
        "</div>";
    }

    return head + '<section class="card">' +
        '<h2 class="card__title">' + state.configs.length + " config" + (state.configs.length === 1 ? "" : "s") + "</h2>" +
        '<ul class="configs">' +
        state.configs.map(function (c) { return libraryRow(c, state); }).join("") +
    "</ul></section>";
}

var libraryView = mount(document.getElementById("library"),
    { configs: [], devices: [], loading: false, renamingId: null }, libraryTemplate);

function openLibrary(quiet) {
    if (!quiet) libraryView.loading = true;
    return Promise.all([api("library"), api("devices")]).then(function (res) {
        libraryView.configs = res[0].configs;
        libraryView.devices = res[1].devices;
    }).catch(function (e) {
        if (!quiet) notify(e);
    }).then(function () {
        libraryView.loading = false;
    });
}

/* Renaming a config, from here or a device's page: one at a time. */
function renameConfig(id) {
    libraryView.renamingId = id;
    deviceView.renamingId = id;
}

function saveConfigLabel(event, id) {
    event.preventDefault();
    api("rename_config", { config_id: id, label: event.target.label.value }).then(function (res) {
        [libraryView, deviceView].forEach(function (view) {
            ["configs", "library"].forEach(function (k) {
                if (!view[k]) return;
                view[k] = view[k].map(function (c) { return c.id === id ? res.config : c; });
            });
        });
        renameConfig(null);
        notify("Renamed");
    }).catch(notify);
}

function uploadLibraryConfig(event) {
    var file = event.target.files[0];
    if (!file) return;
    file.text().then(function (text) {
        var data;
        try { data = JSON.parse(text); } catch (e) { throw new Error("That file is not JSON"); }
        if (!data || data.format !== GRAPH_FORMAT) throw new Error("That is not a neoGraph graph file");
        return api("library_add", { label: file.name.replace(/\.json$/i, ""), config: data });
    }).then(function () {
        notify("Added to the library");
        return openLibrary(true);
    }).catch(notify);
    event.target.value = "";
}

function useLibraryConfig(id, select) {
    var deviceId = Number(select.value);
    if (!deviceId) return;
    var d = libraryView.devices.filter(function (x) { return x.id === deviceId; })[0];
    api("push", { device_id: deviceId, config_id: id }).then(function () {
        notify("Sent to " + (d ? d.name : "the device") + " — it switches on its next sync");
        return openLibrary(true);
    }).catch(function (e) {
        select.value = "";
        notify(e);
    });
}

function downloadLibraryConfig(id) {
    api("config", { config_id: id }).then(function (res) {
        downloadJson(slug(res.config.label) + ".json", res.config.data);
    }).catch(notify);
}

function deleteLibraryConfig(id) {
    var inUse = libraryView.devices.some(function (d) {
        return d.applied_config_id === id || d.desired_config_id === id;
    });
    if (!confirm(inUse
        ? "Delete this config? A device running it keeps it; one still waiting for it will not get it."
        : "Delete this config? This cannot be undone.")) return;
    api("delete_config", { config_id: id }).then(function () {
        notify("Deleted");
        return openLibrary(true);
    }).catch(notify);
}
