/* ---- signin — the landing screen while signed out ---- */

function signinTemplate(state) {
    var form;
    if (state.status === "sent") {
        form = '<div class="notice">' +
            '<div class="notice__title">Check your email</div>' +
            '<p>We sent a sign-in link to <strong>' + esc(state.email) + '</strong>. ' +
            'Open it on this device to continue.</p>' +
            '<button class="btn btn--ghost btn--small" onclick="resetSignIn()">Use a different email</button>' +
        "</div>";
    } else {
        form = '<form class="signin__form" onsubmit="submitSignIn(event)">' +
            '<label class="field">' +
                '<span class="field__label">Email</span>' +
                '<input class="input" type="email" name="email" required autocomplete="email" placeholder="you@example.com"' +
                (state.busy ? " disabled" : "") + ">" +
            "</label>" +
            '<button class="btn btn--primary" type="submit"' + (state.busy ? " disabled" : "") + ">" +
                (state.busy ? "Sending…" : "Send sign-in link") +
            "</button>" +
            '<p class="hint">No password. Same account as anroleroux.co.za.</p>' +
        "</form>";
    }

    return '<section class="signin">' +
        '<div class="signin__copy">' +
            '<div class="eyebrow">neoGraph device cloud</div>' +
            "<h1 class=\"signin__title\">Every board you own, in one place.</h1>" +
            '<p class="lead">Claim a neoGraph device when it first comes online, keep its graph ' +
            "backed up, and send it a new one without plugging anything in.</p>" +
            '<ul class="steps">' +
                "<li><span class=\"steps__n\">1</span>Power the device on your network</li>" +
                "<li><span class=\"steps__n\">2</span>Enter the code it shows</li>" +
                "<li><span class=\"steps__n\">3</span>Configure and back up from here</li>" +
            "</ul>" +
        "</div>" +
        '<div class="card signin__card">' + form + "</div>" +
    "</section>";
}

var signinView = mount(document.getElementById("signin"), { status: "loading", email: "", busy: false }, signinTemplate);

function submitSignIn(event) {
    event.preventDefault();
    var email = event.target.email.value.trim();
    if (!email) return;
    signinView.busy = true;
    signIn(email)
        .catch(notify)
        .then(function () { signinView.busy = false; });
}

function resetSignIn() {
    session.status = "out";
    render();
}
