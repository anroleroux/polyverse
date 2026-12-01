/* ---- toast — one short message at the bottom of the screen ---- */

function toastTemplate(state) {
    if (!state.text) return "";
    return '<div class="toast toast--' + esc(state.kind) + '" role="status">' + esc(state.text) + "</div>";
}

var toast = mount(document.getElementById("toast"), { text: "", kind: "ok", timer: 0 }, toastTemplate);

/* notify("Saved") or notify(error) — an Error shows as a failure. */
function notify(message, kind) {
    var isError = message instanceof Error;
    clearTimeout(toast.timer);
    toast.kind = kind || (isError ? "error" : "ok");
    toast.text = isError ? message.message : message;
    toast.timer = setTimeout(function () { toast.text = ""; }, isError ? 6000 : 3000);
}
