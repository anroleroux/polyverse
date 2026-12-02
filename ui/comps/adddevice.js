/* ---- adddevice — claim a device by the code it shows ----
   "Nearby" lists unclaimed devices that checked in recently from the
   same public IP as this browser — usually the ones on your own
   network. Seeing one is not enough to claim it: the code is the
   proof you have the device in hand. */

function nearbyRow(device) {
    var demo = device.demo_code
        ? '<button type="button" class="tag tag--demo" onclick="useDemoCode(\'' + esc(device.demo_code) + '\')">demo code ' + esc(device.demo_code) + "</button>"
        : "";
    return '<li class="nearby__row">' +
        '<span class="pill pill--on"><span class="dot"></span>' + esc(ago(device.last_seen)) + "</span>" +
        '<span class="mono">' + esc(device.device_name || "neoGraph " + device.board_id.slice(-4)) + "</span>" +
        '<span class="muted mono">' + esc(device.board_id) + "</span>" +
        '<span class="muted">' + esc(device.firmware || "") + "</span>" +
        demo +
    "</li>";
}

function adddeviceTemplate(state) {
    var nearby;
    if (state.loading) {
        nearby = '<p class="muted">Looking for devices on your network…</p>';
    } else if (!state.nearby.length) {
        nearby = '<p class="muted">None right now. A device shows up here a few seconds after it ' +
            "connects to the internet from your network.</p>";
    } else {
        nearby = '<ul class="nearby">' + state.nearby.map(nearbyRow).join("") + "</ul>";
    }

    return '<div class="page-head">' +
            '<div><a class="back" href="#/">← Devices</a><h1 class="page-title">Add a device</h1></div>' +
        "</div>" +
        '<div class="two-col">' +
            '<form class="card stack" onsubmit="submitClaim(event)">' +
                '<h2 class="card__title">Enter its claim code</h2>' +
                '<p class="muted">The device shows a six-character code on its own page, ' +
                "under Network (and on its serial console), until it is claimed.</p>" +
                '<label class="field"><span class="field__label">Claim code</span>' +
                    '<input class="input input--code" name="code" required maxlength="9" autocomplete="off" ' +
                    'spellcheck="false" placeholder="ABC-234" value="' + esc(state.code) + '"></label>' +
                '<label class="field"><span class="field__label">Name <span class="muted">(optional; empty takes the device\'s own)</span></span>' +
                    '<input class="input" name="name" maxlength="60" placeholder="Workshop lights" value="' + esc(state.name) + '"></label>' +
                '<button class="btn btn--primary" type="submit"' + (state.busy ? " disabled" : "") + ">" +
                    (state.busy ? "Claiming…" : "Claim device") + "</button>" +
            "</form>" +
            '<div class="card stack">' +
                '<div class="card__row"><h2 class="card__title">On your network</h2>' +
                '<button class="btn btn--ghost btn--small" onclick="openAdd()">Refresh</button></div>' +
                nearby +
            "</div>" +
        "</div>";
}

var addView = mount(document.getElementById("adddevice"),
    { nearby: [], loading: false, busy: false, code: "", name: "" }, adddeviceTemplate);

function openAdd() {
    addView.loading = true;
    api("nearby").then(function (res) {
        addView.nearby = res.devices;
    }).catch(notify).then(function () {
        addView.loading = false;
    });
}

function useDemoCode(code) {
    addView.code = code;
}

function submitClaim(event) {
    event.preventDefault();
    var form = event.target;
    addView.code = form.code.value;
    addView.name = form.name.value;
    addView.busy = true;
    api("claim", { code: form.code.value, name: form.name.value }).then(function (res) {
        addView.code = "";
        addView.name = "";
        notify(res.device.name + " added");
        location.hash = "#/device/" + res.device.id;
    }).catch(notify).then(function () {
        addView.busy = false;
    });
}
