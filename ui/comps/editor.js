/* ---- editor — a config in neoGraph's own editor ----
   The editor is neoGraph's browser-only UI (its Graph view, and the Settings
   view of the node picked in it), which the build copies to
   editor/index.html (see the Makefile). It runs framed, as editor/index.html?embed,
   and speaks postMessage with this page only (neoGraph's graph.js, "Embedded"):
     to it:   neograph:load { file }    neograph:get
     from it: neograph:ready            neograph:save { file }    neograph:error { message }
   The frame is in layout.html, outside this component's template, so a state
   change re-renders the bar above it and never reloads the editor.

   What Save does depends on the config:
     new              a new library config; the editor then edits it
     library          changed in place (update_config); optionally sent again to
                      the devices running it
     upload           changed in place
     device backup    kept as a new upload for the device (backups are its
                      history); the editor then edits that
   Sending a device's own config stays on the device page ("Send to device"). */

var EDITOR_URL = "editor/index.html?embed";
var EDITOR_WAIT_MS = 10000;     /* no "ready" by then: this build has no editor */

var editorFrame = document.getElementById("editor-frame");
var editorReady = false;        /* the frame said neograph:ready */
var editorHave = false;         /* the config to hand over is here */
var editorLoaded = false;       /* and has been handed the config */
var editorFile = null;          /* the graph file to hand it (null: a new, empty one) */
var editorShown = "";           /* its messages as handed over or last saved, to spot unsaved changes */
var editorNext = null;          /* what the next neograph:save is for: "close", else a save */
var editorKeep = null;          /* a config id just saved under a new id: open it without a reload */
var editorTimer = null;
/* The name in the box. Not in the view's state: typing would re-render the
   box and lose its focus. Set it before a state change that should show it. */
var editorLabel = "";

function sameMessages(file) {
    return JSON.stringify(file ? file.messages : []);
}

function editorTemplate(state) {
    if (state.status === "missing") {
        return backLink(editorBack(state), "Back") +
            '<div class="empty card"><div class="empty__title">The editor is not in this build</div>' +
            "<p>polyverse's editor is neoGraph's own page, built from a neoGraph checkout " +
            "(<span class=\"mono\">make dev NEOGRAPH=…</span>). Download the config and edit it on a device instead.</p></div>";
    }
    if (state.status === "gone") {
        return backLink("#/library", "Library") + '<div class="empty">That config is not in your account.</div>';
    }

    var c = state.config;
    var kind = !c ? "New library config"
        : c.device_id === null ? "Library config"
        : c.source === 2 ? "Backup of " + (state.device ? state.device.name : "a device")
        : "Config of " + (state.device ? state.device.name : "a device");

    var note = !c ? "Save adds it to your library."
        : c.source === 2 ? "A backup is kept as it is: Save keeps your changes as a new config of the device."
        : "Save changes this config.";

    var send = "";
    if (c && c.device_id === null && state.running.length) {
        send = '<label class="check"><input type="checkbox" ' + (state.send ? "checked " : "") +
            'onchange="editorView.send = this.checked"> Also send the change to ' +
            state.running.map(function (d) { return esc(d.name); }).join(", ") + "</label>";
    }

    var busy = state.status !== "ready";
    return '<div class="editor-head">' +
        '<div class="editor-head__main">' +
            backLink(editorBack(state), c && c.device_id !== null ? "Device" : "Library") +
            '<div class="eyebrow">' + esc(kind) + "</div>" +
            '<input class="input input--title" maxlength="80" aria-label="Config name" placeholder="Name this config" value="' +
                esc(editorLabel) + '" oninput="editorLabel = this.value">' +
            '<p class="hint">' + note + " The device's name and networking stay on the device.</p>" +
        "</div>" +
        '<div class="editor-head__actions">' +
            send +
            '<div class="editor-head__buttons">' +
                '<button class="btn btn--ghost btn--small" onclick="closeEditor()">Close</button>' +
                '<button class="btn btn--primary btn--small" onclick="saveEditor()"' + (busy ? " disabled" : "") + ">" +
                    (state.status === "saving" ? "Saving…" : state.status === "loading" ? "Loading…" : "Save") + "</button>" +
            "</div>" +
        "</div>" +
    "</div>";
}

var editorView = mount(document.getElementById("editor-head"), {
    config: null, device: null, running: [], send: false, status: "loading"
}, editorTemplate);

function editorBack(state) {
    var c = (state || editorView).config;
    return c && c.device_id !== null ? "#/device/" + c.device_id : "#/library";
}

/* Open config `id` ("new": an empty library config) in the editor. */
function openEditor(id) {
    if (editorKeep !== null && id === editorKeep) {
        editorKeep = null;
        return;
    }
    editorKeep = null;
    editorReady = editorHave = editorLoaded = false;
    editorFile = null;
    editorShown = sameMessages(null);
    editorNext = null;
    editorView.config = null;
    editorView.device = null;
    editorView.running = [];
    editorLabel = "";
    editorView.send = false;
    editorView.status = "loading";

    editorFrame.hidden = false;
    editorFrame.src = EDITOR_URL + "&open=" + Date.now();       /* a fresh editor every time */
    clearTimeout(editorTimer);
    editorTimer = setTimeout(function () {
        if (!editorReady) {
            editorView.status = "missing";
            editorFrame.hidden = true;
        }
    }, EDITOR_WAIT_MS);

    if (id === "new") {
        editorLabel = "New config";
        editorHave = true;
        handOver();
        return;
    }
    Promise.all([api("config", { config_id: id }), api("devices")]).then(function (res) {
        var c = res[0].config;
        var devices = res[1].devices;
        /* A plain copy: the view's state turns what it holds into proxies, which
           postMessage cannot send. */
        editorFile = JSON.parse(JSON.stringify(c.data));
        editorLabel = c.source === 2 ? c.label + " (edited)" : c.label;
        editorView.config = c;
        bar.route = c.device_id !== null ? "device" : "library";
        editorView.device = devices.filter(function (d) { return d.id === c.device_id; })[0] || null;
        editorView.running = devices.filter(function (d) {
            return d.desired_config_id === c.id && d.applied_config_id === c.id;
        });
        editorShown = sameMessages(editorFile);
        editorHave = true;
        handOver();
    }).catch(function () {
        editorView.status = "gone";
        editorFrame.hidden = true;
    });
}

/* Hand the config over once the editor is listening and the config is here. */
function handOver() {
    if (!editorReady || !editorHave || editorLoaded || editorView.status !== "loading") return;
    editorLoaded = true;
    editorFrame.contentWindow.postMessage({ type: "neograph:load", file: editorFile }, editorOrigin());
    editorView.status = "ready";
}

function editorOrigin() {
    return location.protocol === "file:" ? "*" : location.origin;
}

window.addEventListener("message", function (e) {
    if (e.source !== editorFrame.contentWindow) return;
    if (location.protocol !== "file:" && e.origin !== location.origin) return;
    var msg = e.data || {};
    if (msg.type === "neograph:ready") {
        editorReady = true;
        clearTimeout(editorTimer);
        handOver();
    } else if (msg.type === "neograph:save") {
        var why = editorNext;
        editorNext = null;
        if (why === "close") leaveEditor(msg.file);
        else storeEdit(msg.file);
    } else if (msg.type === "neograph:error") {
        editorNext = null;
        if (editorView.status === "saving") editorView.status = "ready";
        notify(new Error(msg.message));
    }
});

/* Save: ask the editor for the graph; storeEdit saves it. The editor's own Save
   button sends it too. */
function saveEditor() {
    if (!editorLoaded || editorView.status !== "ready") return;
    editorNext = "save";
    editorFrame.contentWindow.postMessage({ type: "neograph:get" }, editorOrigin());
}

function storeEdit(file) {
    if (!editorLoaded || editorView.status === "saving") return;
    var c = editorView.config;
    var label = editorLabel.trim() || (c ? c.label : "New config");
    editorView.status = "saving";

    var done;
    if (!c) {
        done = api("library_add", { label: label, config: file }).then(function (res) {
            return reopenAs(res.config.id, "Added to the library");
        });
    } else if (c.source === 2) {
        done = api("upload", { device_id: c.device_id, label: label, config: file }).then(function (res) {
            return reopenAs(res.config.id, "Saved as a new config");
        });
    } else {
        var rename = label !== c.label
            ? api("rename_config", { config_id: c.id, label: label }) : Promise.resolve();
        done = rename.then(function () {
            return api("update_config", { config_id: c.id, config: file, resend: c.device_id === null && editorView.send });
        }).then(function (res) {
            c.label = label;
            return res.resent ? "Saved and sent to " + res.resent + " device" + (res.resent === 1 ? "" : "s") : "Saved";
        }).then(function (message) {
            editorShown = sameMessages(file);
            editorView.status = "ready";
            notify(message);
        });
    }
    done.catch(function (e) {
        editorView.status = "ready";
        notify(e);
    });
}

/* The editor keeps the graph; the page moves to the config it was saved as. */
function reopenAs(id, message) {
    return api("config", { config_id: id }).then(function (res) {
        editorShown = sameMessages(res.config.data);
        editorLabel = res.config.label;
        editorView.config = res.config;
        editorView.running = [];
        editorView.send = false;
        editorView.status = "ready";
        editorKeep = id;
        location.replace("#/edit/" + id);
        notify(message);
    });
}

/* Close: leave at once, or after a confirm if the graph has unsaved changes. */
function closeEditor() {
    if (!editorLoaded) {
        location.hash = editorBack();
        return;
    }
    editorNext = "close";
    editorFrame.contentWindow.postMessage({ type: "neograph:get" }, editorOrigin());
}

function leaveEditor(file) {
    var c = editorView.config;
    var named = !c ? "New config" : c.source === 2 ? c.label + " (edited)" : c.label;
    var renamed = editorLabel.trim() !== named;
    if ((sameMessages(file) !== editorShown || renamed) && !confirm("Close without saving your changes?")) return;
    location.hash = editorBack();
}
