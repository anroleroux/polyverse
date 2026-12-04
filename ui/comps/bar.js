/* ---- bar — the top bar: brand, the two sections, and who is signed in ---- */

function barLink(state, href, name, label) {
    var here = state.route === name || (name === "devices" && (state.route === "device" || state.route === "add"))
        || (name === "library" && state.route === "edit");
    return '<a class="nav__link' + (here ? " nav__link--here" : "") + '" href="' + href + '"' +
        (here ? ' aria-current="page"' : "") + ">" + label + "</a>";
}

function barTemplate(state) {
    var nav = state.signedIn
        ? '<nav class="nav">' + barLink(state, "#/", "devices", "Devices") + barLink(state, "#/library", "library", "Library") + "</nav>"
        : "";
    var right = state.signedIn
        ? '<span class="bar__user">' + esc(state.email) + "</span>" +
          '<button class="btn btn--ghost btn--small" onclick="signOut()">Sign out</button>'
        : "";
    return '<div class="bar__inner">' +
        '<a class="brand" href="#/">' +
            '<svg class="brand__mark" viewBox="0 0 32 32" aria-hidden="true">' +
                '<circle cx="16" cy="16" r="5"/><circle cx="16" cy="16" r="12" fill="none"/>' +
                '<circle cx="27" cy="11" r="2.5"/><circle cx="7" cy="23" r="2"/>' +
            "</svg>" +
            '<span class="brand__name">polyverse</span>' +
        "</a>" + nav +
        '<div class="bar__right">' + right + "</div>" +
    "</div>";
}

var bar = mount(document.getElementById("bar"), { signedIn: false, email: "", route: "devices" }, barTemplate);
