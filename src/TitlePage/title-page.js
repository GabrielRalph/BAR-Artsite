import STYLE from "./style.css?inline";

/**
 * Paths are relative to the document (index.html), not this module, so they
 * match the preloads started by the inline script in index.html's <head>.
 */
const IMAGES = {
    background: "./assets/bg-big.png",
    title: "./assets/title.png",
    play: "./assets/play-glow.svg",
};

const HTML = `
<div class="bg color"></div>
<div class="bg slow"></div>

<svg width="0" height="0" style="position: absolute;">
    <filter id="water-ripple">
        <feTurbulence type="turbulence" baseFrequency=".023 0.2" numOctaves="5" result="turbulence" />
        <feDisplacementMap in="SourceGraphic" in2="turbulence" scale="4" xChannelSelector="R" yChannelSelector="G" />
    </filter>
    <filter id="dissolve-approx">
        <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="1" result="noise" />
        <feColorMatrix type="matrix" values="
        0 0 0 0 0
        0 0 0 0 0
        0 0 0 0 0
        0 0 0 20 -9" in="noise" result="specks" />
        <feComposite in="SourceGraphic" in2="specks" operator="in" />
    </filter>

    <filter id="glow" x="-20%" y="-50%" width="140%" height="200%" color-interpolation-filters="sRGB">
        <feColorMatrix in="SourceGraphic" type="matrix" result="white"
            values="0 0 0 0 1
                    0 0 0 0 1
                    0 0 0 0 1
                    0 0 1.3 0 -0.3"/>
        <feGaussianBlur in="white" stdDeviation="10" result="haloWide"/>
        <feGaussianBlur in="white" stdDeviation="3" result="bloom"/>
        <feComponentTransfer in="bloom" result="bloomSoft">
            <feFuncA type="linear" slope="1.6"/>
        </feComponentTransfer>

        <!-- matches the CSS drop-shadow(8px 10px 8px) used in the non-hover state -->
        <feGaussianBlur in="SourceAlpha" stdDeviation="4" result="shadowBlur"/>
        <feOffset in="shadowBlur" dx="8" dy="10" result="shadowOffset"/>
        <feFlood flood-color="#000" flood-opacity="0.35"/>
        <feComposite in2="shadowOffset" operator="in" result="shadow"/>

        <feMerge>
            <feMergeNode in="shadow"/>
            <feMergeNode in="haloWide"/>
            <feMergeNode in="SourceGraphic"/>
            <feMergeNode in="bloomSoft"/>
        </feMerge>
    </filter>
</svg>

<div class="title">
    <div class="ps-stack">
        <img src="${IMAGES.title}" class="layer-hard-mix" alt="" />
        <img src="${IMAGES.title}" class="layer-dissolve" alt="" />
    </div>
</div>

<div class="credits">
    Created by Shimmy <br>
    Produced by Gabriel
</div>

<img class="play" src="${IMAGES.play}" alt="Play">
`;

let styleAdded = false;

/**
 * The title screen. Fires a bubbling `play` event when the play button is
 * clicked. `ready` resolves once its images have loaded, so GameMain can keep
 * the loading screen up until then.
 */
class TitlePage extends HTMLElement {
    #built = false;

    /** Resolves when the background, title and play images are loaded. */
    ready = Promise.all(Object.values(IMAGES).map((src) => {
        const img = new Image();
        img.src = src;
        // A missing image shouldn't leave the player stuck on the loading screen.
        return img.decode().catch(() => {});
    }));

    connectedCallback() {
        if (this.#built) return;
        this.#built = true;

        if (!styleAdded) {
            styleAdded = true;
            const style = document.createElement("style");
            style.textContent = STYLE;
            document.head.appendChild(style);
        }

        this.innerHTML = HTML;
        this.querySelector(".bg.slow").style.backgroundImage = `url(${IMAGES.background})`;
        this.querySelector(".play").addEventListener("click", () => {
            this.dispatchEvent(new CustomEvent("play", { bubbles: true }));
        }, { once: true });
    }
}

export { TitlePage };
