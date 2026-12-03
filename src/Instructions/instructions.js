import STYLE from "./style.css?inline";
import HTML from "./instructions.html?raw";

/** Fade-out time; keep in step with .instructions-popup's transition in style.css. */
const FADE_MS = 600;
/** Ignore input for a moment so the click/keypress that brought the player here doesn't dismiss it. */
const ARM_DELAY_MS = 400;

let styleAdded = false;

/**
 * Shows the controls guide as a full-screen overlay inside `parent`, picking
 * the computer or phone version for this device. It fades away on the first
 * click, tap or key press, then removes itself.
 * @param {HTMLElement} parent element to show the popup in (e.g. the zone element)
 * @returns {HTMLElement} the popup element
 */
function showInstructions(parent) {
    if (!styleAdded) {
        styleAdded = true;
        const style = document.createElement("style");
        style.textContent = STYLE;
        document.head.appendChild(style);
    }

    const popup = document.createElement("div");
    popup.className = "instructions-popup";
    popup.innerHTML = HTML;

    // Same check the rest of the game uses for touch devices.
    const isPhone = matchMedia("(pointer: coarse)").matches;
    popup.querySelector(isPhone ? ".instructions.computer" : ".instructions.phone")?.remove();

    parent.appendChild(popup);

    const listeners = new AbortController();
    const dismiss = () => {
        listeners.abort();
        popup.classList.add("hidden");
        setTimeout(() => popup.remove(), FADE_MS);
    };

    setTimeout(() => {
        if (!popup.isConnected) return;
        const opts = { signal: listeners.signal, capture: true };
        window.addEventListener("pointerdown", dismiss, opts);
        window.addEventListener("keydown", dismiss, opts);
    }, ARM_DELAY_MS);

    return popup;
}

export { showInstructions };
