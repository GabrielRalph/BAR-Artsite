import { BasicScene } from "../basic-scene";
import { CubeRegions } from "./region";
import * as THREE from "three";
import { Keyboard } from "../keyboard";
import { TouchControls } from "../TouchControls/touch-controls";
import { FirstPersonPlayer } from "../fpp";
import { CollisionWorld } from "../collision-world";
import { FullscreenManager } from "../FullScreenManager/manager";
import { SoundSprites } from "../sound-sprites.js";
import { onPointerLook } from "../pointer-movement.js";


class FirstPersonControls extends THREE.Controls {
    #listeners = new AbortController();
    constructor(player, element) {
        super(player, element);

        this.touch = new TouchControls();
        this.touch.onLook((dx, dy) => this.object.look(dx, dy));
        this.touch.onJump(() => this.object.jump());

        this.keyboard = new Keyboard();
        this.keyboard.onKeyDown(" ", () => player.jump());
    }

    connect(domElement, requestPointerLock = true) {
        domElement.appendChild(this.touch);
        this.touch.connect(domElement);
        if (requestPointerLock) {
            domElement.addEventListener('click', () => {
                domElement.requestPointerLock();
            }, {signal: this.#listeners.signal});
        }

        onPointerLook(domElement, (dx, dy) => this.object.look(dx, dy), {signal: this.#listeners.signal});
    }

    disconnect() {
        this.#listeners.abort();
        this.#listeners = new AbortController();
        this.touch.disconnect();
    }

    update() {
        if (this.keyboard) {
            const direction = new THREE.Vector2();
            if (this.keyboard.areAnyDown(["w", "W", "ArrowUp"])) {
                direction.y -= 1;
            }
            if (this.keyboard.areAnyDown(["s", "S", "ArrowDown"])) {
                direction.y += 1;
            }
            if (this.keyboard.areAnyDown(["a", "A", "ArrowLeft"])) {
                direction.x -= 1;
            }
            if (this.keyboard.areAnyDown(["d", "D", "ArrowRight"])) {
                direction.x += 1;
            }

            direction.x += this.touch.move.x;
            direction.y += this.touch.move.z;
            
            this.object.move(direction);
        }
    }
}

class EntranceScene extends BasicScene {
    #lastGravityDirectionIndex = null;
    #doorOpened = false;

    constructor() {
        super();

        this.world = new CollisionWorld();
        this.player = new FirstPersonPlayer(this.world);

        // [this.player.position, this.player.yaw, this.player.pitch] = [
        //     new THREE.Vector3(-3.4, 21, 14.725),
        //     2.724,
        //     -0.068
        // ];

        FullscreenManager.initialise()
        this.player.position = new THREE.Vector3(12.5, 23.25, -18.8);
        this.player.yaw = -4.07;
        this.player.pitch = -.42;

        this.playerControls = new FirstPersonControls(this.player, this);
        this.camera.fov = 90;
        this.addUpdater(this.playerControls);
        this.addUpdater(this.updateGravityDirection.bind(this));
        this.addUpdater(this.updateLadder.bind(this));
        this.addUpdater((dt) => {
            this.player.update(dt);
            this.player.transformCamera(this.camera)
        })

        this.buildLighting();
        this.buildScene();

        window.logPlayerPos = () => {
            console.log(this.player.position, this.player.yaw, this.player.pitch)
        }
    }


    updateGravityDirection() {
        if (this.regions) {
            const [g, index] = this.regions.query(
                this.player.centerPosition
            );
            if (this.#lastGravityDirectionIndex !== index) {
                this.#lastGravityDirectionIndex = index;
                // Outside every region: keep whatever gravity we last had.
                if (g) {
                    this.player.gravityDirection = g;
                }
            }
        }
    }


    updateLadder() {
        if (this.regions) {
            const [start, end] = this.player.getCapsuleAxis();
            this.player.onLadder = this.regions.touchingLadder(start, end, this.player.radius) !== null;
        }
    }


    buildLighting() {
        // const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
        // this.scene.add(ambientLight);


        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFShadowMap

        const textureLoader = new THREE.TextureLoader();
        const tex = textureLoader.load(
            import.meta.resolve("../../assets/Entrance/Cloud.jpg")
        );
        tex.mapping = THREE.EquirectangularReflectionMapping;
        this.scene.environment = tex;
        this.scene.background = tex;

        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 0.2;
        // const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
        // directionalLight.position.set(5, 10, 7.5);
        // this.scene.add(directionalLight);
    }


    buildScene() {
        const regions = new CubeRegions();
        regions.sounds = this.sounds;
        this.scene.add(regions);
        regions.objects.forEach(obj => this.world.add(obj));
        this.regions = regions;
        // Phones run out of GPU memory with huge shadow maps (the tab crashes with
        // "A problem repeatedly occurred"), so keep them small there, and never
        // exceed what the GPU supports.
        const isMobile = matchMedia("(pointer: coarse)").matches;
        const shadowMapSize = Math.min(
            isMobile ? 2048 : 2**13,
            this.renderer.capabilities.maxTextureSize
        );
        regions.setupLighting(false, shadowMapSize); // true = show shadow camera helpers
        this.addUpdater(this.regions.updateKeyboardAndDoor.bind(this.regions))

        // GameMain listens for this to fade into the Lab once the door is open.
        if (regions.doorAnimation) {
            regions.doorAnimation.onEnded = () => {

                if (this.#doorOpened) return;
                this.#doorOpened = true;
                this.dispatchEvent(new CustomEvent("dooropened", { bubbles: true }));
            };
        }

        // Nothing that casts shadows moves, so render the shadow map once instead of
        // every frame. If something starts moving (or the sun does), set
        // `this.renderer.shadowMap.needsUpdate = true` whenever it changes.
        this.renderer.shadowMap.autoUpdate = false;
        this.renderer.shadowMap.needsUpdate = true;
    }

    buildElement() {
        this.playerControls.connect(this, true);

        this.onclick = (e) => {
            let bbox = this.getBoundingClientRect();
            const [i, k] = this.regions.clickKeyboard(bbox.x + bbox.width/2, bbox.y + bbox.height/2, this.camera);
            if (i && k) {
                this.sounds.play("keypress");
            }
        }

        const crossHair = new Image();
        crossHair.src = import.meta.resolve("../../assets/cross-hair.svg");
        crossHair.classList.add("cross-hair");
        this.appendChild(crossHair);
    }


    dispose() {
        this.playerControls.disconnect();
        this.onclick = null;
        super.dispose();
    }

    get sounds() {return this.constructor.sounds}
    /** Safe to call more than once; every call waits for the same load. */
    static load() {
        return this.loading ??= (async () => {
            await CubeRegions.load();
            this.sounds = await SoundSprites.load(import.meta.resolve("../../assets/SFX/sound-sprites.smp3"));
        })();
    }
}

export { EntranceScene };