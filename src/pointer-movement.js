/**
 * Mouse movement for first-person look, measured the same way in every browser.
 *
 * Browsers merge mouse samples into about one pointermove per frame. Chrome
 * makes the merged event's movementX/Y the total of its samples, but Safari
 * can report much less, so looking around there gets slower as the frame rate
 * drops. getCoalescedEvents() returns the individual samples, so adding them
 * up gives the real distance. Per axis we use whichever is bigger (the
 * event's own value or the sum), so a browser that already reports the total
 * isn't counted twice.
 *
 * @param {PointerEvent} event
 * @returns {[number, number]} [dx, dy] in the event's movement units
 */
function pointerMovement(event) {
    let dx = event.movementX || 0;
    let dy = event.movementY || 0;

    const samples = event.getCoalescedEvents?.() ?? [];
    if (samples.length > 1) {
        let sx = 0, sy = 0;
        for (const s of samples) {
            sx += s.movementX || 0;
            sy += s.movementY || 0;
        }
        if (Math.abs(sx) > Math.abs(dx)) dx = sx;
        if (Math.abs(sy) > Math.abs(dy)) dy = sy;
    }
    return [dx, dy];
}

/**
 * Calls `look(dx, dy)` for mouse/pen movement on `target`. Touch is ignored,
 * since TouchControls handles that.
 * @param {EventTarget} target
 * @param {(dx: number, dy: number) => void} look
 * @param {AddEventListenerOptions} [options] e.g. { signal } to remove it later
 */
function onPointerLook(target, look, options) {
    target.addEventListener("pointermove", (event) => {
        if (event.pointerType === "touch") return;
        look(...pointerMovement(event));
    }, options);
}

export { pointerMovement, onPointerLook };
