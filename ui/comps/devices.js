/* ---- devices — the home view: every device you own ---- */

function statusPill(device) {
    return isOnline(device)
        ? '<span class="pill pill--on"><span class="dot"></span>Online</span>'
        : '<span class="pill"><span class="dot"></span>Seen ' + esc(ago(device.last_seen)) + "</span>";
}

function syncNote(device) {
    if (device.desired_config_id && device.desired_config_id !== device.applied_config_id) {
        return '<span class="tag tag--warn">Config waiting</span>';
    }
    return "";
}

function deviceCard(device) {
    return '<a class="card device-card" href="#/device/' + device.id + '">' +
        '<div class="device-card__top">' + statusPill(device) + syncNote(device) + "</div>" +
        '<div class="device-card__name">' + esc(device.name) + "</div>" +
        '<dl class="facts">' +
            "<div class=\"facts__wide\"><dt>Address</dt><dd class=\"mono\">" + esc(device.hostname || device.lan_ip || "—") + "</dd></div>" +
            "<div><dt>Board</dt><dd class=\"mono\">" + esc(device.board_id) + "</dd></div>" +
            "<div><dt>Firmware</dt><dd class=\"mono\">" + esc(device.firmware || "—") + "</dd></div>" +
        "</dl>" +
    "</a>";
}

function devicesTemplate(state) {
    var head = '<div class="page-head">' +
        "<div><h1 class=\"page-title\">Devices</h1>" +
        '<p class="page-sub">' + (state.list.length
            ? state.list.length + " device" + (state.list.length === 1 ? "" : "s") + " · " +
              state.list.filter(isOnline).length + " online"
            : "Nothing here yet") + "</p></div>" +
        '<a class="btn btn--primary" href="#/add">Add device</a>' +
    "</div>";

    if (state.loading && !state.list.length) return head + '<div class="empty">Loading…</div>';

    if (!state.list.length) {
        return head + '<div class="empty card">' +
            '<div class="empty__title">No devices yet</div>' +
            "<p>Power on a neoGraph device on your network. It shows a short claim code — " +
            "enter it here to add the device to your account.</p>" +
            '<a class="btn btn--primary" href="#/add">Add your first device</a>' +
        "</div>";
    }

    return head + '<div class="grid">' + state.list.map(deviceCard).join("") + "</div>";
}

var devicesView = mount(document.getElementById("devices"), { list: [], loading: false }, devicesTemplate);

function loadDevices(quiet) {
    if (!quiet) devicesView.loading = true;
    return api("devices").then(function (res) {
        devicesView.list = res.devices;
    }).catch(function (e) {
        if (!quiet) notify(e);
    }).then(function () {
        devicesView.loading = false;
    });
}
