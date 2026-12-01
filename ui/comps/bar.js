/* ---- bar — the top bar: brand, and who is signed in ---- */

function barTemplate(state) {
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
        "</a>" +
        '<div class="bar__right">' + right + "</div>" +
    "</div>";
}

var bar = mount(document.getElementById("bar"), { signedIn: false, email: "" }, barTemplate);
