import { TitlePage } from "./TitlePage/title-page.js";

/** Loading-screen fade time; keep in step with .loading-screen's transition in index.html. */
const FADE_MS = 500;
/** Extra time a 3D zone gets to render its first frames before the loading screen lifts. */
const SCENE_SETTLE_MS = 200;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The stages of the game, in play order. Each one's `load()` fetches what
 * the stage needs and resolves to a function that creates its element;
 * `next` is the event that element fires to move on to the following stage.
 *
 *   title ──(play)──▶ lounge ──(explore)──▶ entrance ──(dooropened)──▶ lab
 *
 * Only the title page is in the entry bundle. The rest are separate chunks,
 * imported when needed or preloaded in the background (see #preloadAfter).
 */
const ZONES = {
    title: {
        next: "play",
        async load() {
            if (!customElements.get("title-page")) customElements.define("title-page", TitlePage);
            return () => new TitlePage();
        },
        ready: (el) => el.ready,
    },

    lounge: {
        next: "explore",
        async load() {
            const [{ LoungeSceneGame }, { SvgPlus }] = await Promise.all([
                import("./Lounge/index.js"),
                import("./SvgPlus/4.js"),
            ]);
            await LoungeSceneGame.load();
            // explicit tag name: the build minifies class names, so it can't be derived from LoungeSceneGame.name
            SvgPlus.defineHTMLElement(LoungeSceneGame, "lounge-scene-game");
            console.log("Loaded Lounge")
            return () => document.createElement("lounge-scene-game");
        },
        ready: () => {},
    },

    entrance: {
        next: "dooropened",
        async load() {
            const { EntranceScene } = await import("./Entrance/index.js");
            await EntranceScene.load();
            if (!customElements.get("entrance-scene")) customElements.define("entrance-scene", EntranceScene);
            console.log("Loaded Entrance")
            return () => new EntranceScene();
        },
        ready: () => wait(SCENE_SETTLE_MS),
    },

    lab: {
        next: null,
        async load() {
            const { LabGameScene } = await import("./Lab/index.js");
            await LabGameScene.load();
            if (!customElements.get("lab-scene")) customElements.define("lab-scene", LabGameScene);
            // Constructed with `new` rather than document.createElement, because
            // the Lab's constructor appends children (which createElement forbids).
            console.log("Loaded Lab")

            return () => new LabGameScene();
        },
        ready: () => wait(SCENE_SETTLE_MS),
    },
};

/**
 * Setup the game stages share: the database (the Lab's updateInfo needs it)
 * and the mobile fullscreen manager. Run before loading any stage after the
 * title page, so it's in place even when a stage is opened directly by its
 * #hash. Both initialisers are safe to call again (the Lounge does too).
 */
let sharedSetup = null;
function setupGame() {
    return sharedSetup ??= (async () => {
        const [{ initialise }, { FullscreenManager }] = await Promise.all([
            import("./Database/user.js"),
            import("./FullScreenManager/manager.js"),
        ]);
        initialise(); // signs in in the background; no need to wait for it
        FullscreenManager.initialise();
    })();
}

const ORDER = Object.keys(ZONES);
const DEFAULT_ZONE = ORDER[0];

/** Shows or hides the loading screen (body[loaded] = hidden). */
function setLoaded(loaded) {
    document.body.toggleAttribute("loaded", loaded);
}

/**
 * Top-level game element. Owns the stages (zones) and moves the player
 * between them, fading through the loading screen.
 *
 * The current zone is kept in the URL hash (#lounge, #entrance, #lab; no
 * hash for the title page), so any stage can be opened directly and a
 * reload comes back to the same point in the game.
 */
class GameMain extends HTMLElement {
    #zone = null;
    #current = null;
    #transitioning = false;
    /** zone name → Promise of its element factory. Each zone loads once. */
    #loading = new Map();
    #preloading = null;

    connectedCallback() {
        window.addEventListener("popstate", this.#onPopState);
        if (!this.#zone) this.goTo(GameMain.hashZone, { push: false });
    }

    disconnectedCallback() {
        window.removeEventListener("popstate", this.#onPopState);
    }

    /** Name of the zone currently shown. */
    get zone() { return this.#zone; }

    /** Zone named in the URL hash, or the title page if there isn't a valid one. */
    static get hashZone() {
        const zone = location.hash.slice(1).toLowerCase();
        return zone in ZONES ? zone : DEFAULT_ZONE;
    }

    /** Back/forward (or a hand-edited hash): move to the zone in the URL. */
    #onPopState = () => this.#syncToHash();

    #syncToHash() {
        if (this.#transitioning) return; // re-checked when the transition ends
        const zone = GameMain.hashZone;
        if (zone !== this.#zone) this.goTo(zone, { push: false });
    }

    /** Loads a zone (once) and resolves to its element factory. */
    #load(name) {
        let loading = this.#loading.get(name);
        if (!loading) {
            loading = name === DEFAULT_ZONE
                ? ZONES[name].load()
                : setupGame().then(() => ZONES[name].load());
            this.#loading.set(name, loading);
            // Let a failed load be retried later instead of caching the failure.
            loading.catch((e) => {
                console.error(`Failed to load zone "${name}"`, e);
                this.#loading.delete(name);
            });
        }
        return loading;
    }

    /**
     * Loads the zones after `name`, one at a time in play order, so the next
     * stage is usually ready before the player reaches it and never competes
     * with the stage currently loading.
     */
    #preloadAfter(name) {
        if (this.#preloading) return;
        this.#preloading = (async () => {
            for (const zone of ORDER.slice(ORDER.indexOf(name) + 1)) {
                try { await this.#load(zone); } catch { break; }
            }
            this.#preloading = null;
        })();
    }

    /**
     * Moves to a zone: fades the loading screen in, waits for the zone to
     * load, swaps it in and fades the loading screen out once it's ready.
     * @param {string} name a key of ZONES
     * @param {{push?: boolean}} options push: add a history entry, so back
     *   returns to the previous zone. Use false for the first zone and for
     *   moves that came from the history itself (back/forward).
     */
    async goTo(name, { push = true } = {}) {
        if (!(name in ZONES) || this.#transitioning || this.#zone === name) return;
        this.#transitioning = true;

        const loading = this.#load(name);
        setLoaded(false);
        if (this.#current) await wait(FADE_MS); // let the loading screen cover the old zone

        try {
            const create = await loading;
            const element = create();
            const cameFrom = this.#zone;
            element.addEventListener(ZONES[name].next, () => {
                const nextZone = ORDER[ORDER.indexOf(name) + 1];
                if (this.#current === element && nextZone) this.goTo(nextZone);
            }, { once: true });

            this.#setZone(name, element, push);
            // Controls guide, only when walking in from the Lounge (not on a
            // direct #entrance load or coming back from the Lab).
            if (name === "entrance" 
                && cameFrom === "lounge"
            ) {
                const { showInstructions } = await import("./Instructions/instructions.js");
                showInstructions(element);
            }
            await ZONES[name].ready(element);
        } catch (e) {
            console.error(e);
        }

        this.#transitioning = false;
        setLoaded(true);
        this.#preloadAfter(name);
        this.#syncToHash();
    }

    #setZone(name, element, push) {
        const old = this.#current;
        old?.remove(); // the Lounge disposes itself when disconnected
        old?.dispose?.();

        this.#current = element;
        this.#zone = name;
        this.setAttribute("zone", name);
        this.appendChild(element);

        // No hash for the title page, so the plain site URL stays clean.
        const url = name === DEFAULT_ZONE
            ? location.pathname + location.search
            : `#${name}`;
        const current = name === DEFAULT_ZONE ? location.hash === "" : location.hash === url;
        if (push && !current) history.pushState(null, "", url);
        else history.replaceState(history.state, "", url);
    }

    static load() {
        if (!customElements.get("game-main")) customElements.define("game-main", GameMain);
    }
}

export { GameMain };
