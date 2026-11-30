import { BasicScene } from "../basic-scene";
import { CubeRegions } from "./region";
import * as THREE from "three";
import { Keyboard } from "../keyboard";
import { TouchControls } from "../TouchControls/touch-controls";
import { FirstPersonPlayer } from "../fpp";
import { CollisionWorld } from "../collision-world";


class FirstPersonControls extends THREE.Controls {
    #listeners = new AbortController();
    constructor(player, element) {
        super(player, element);

        this.touch = new TouchControls();
        this.touch.onLook((dx, dy) => this.player.look(dx, dy));
        this.touch.onJump(() => this.player.jump());

        this.keyboard = new Keyboard();
        this.keyboard.onKeyDown(" ", () => player.jump());
    }

    connect(domElement, requestPointerLock = true) {
        console.log("connecting controls")

        domElement.appendChild(this.touch);
        this.touch.connect(domElement);
        
        console.log('Connecting controls');
        if (requestPointerLock) {
            console.log('Requesting pointer lock on click');
            domElement.addEventListener('click', () => {
                domElement.requestPointerLock();
            }, {signal: this.#listeners.signal});
        }

        domElement.addEventListener('mousemove', (event) => {
            // if (document.pointerLockElement === document.body) {
                this.object.look(event.movementX, event.movementY);
            // }
        }, {signal: this.#listeners.signal});
    }

    disconnect() {
        this.#listeners.abort();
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

    constructor() {
        super();

        this.world = new CollisionWorld();
        this.player = new FirstPersonPlayer(this.world)
        this.player.position = new THREE.Vector3(6, 11, -5);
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
    }


    updateGravityDirection() {
        if (this.regions) {
            const [g, index] = this.regions.query(
                this.player.centerPosition
            );
            console.log(`Gravity region: ${g}, index: ${index}`);
            if (this.#lastGravityDirectionIndex !== index) {
                this.#lastGravityDirectionIndex = index;
                // Outside every region: keep whatever gravity we last had.
                if (g) {
                    console.log(`${g.x.toFixed(1)}, ${g.y.toFixed(1)}, ${g.z.toFixed(1)}`);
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
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

        const textureLoader = new THREE.TextureLoader();
        const tex = textureLoader.load(
            import.meta.resolve("../../assets/Entrance/Cloud.jpg")
        );
        tex.encoding = THREE.sRGBEncoding;
        tex.mapping = THREE.EquirectangularReflectionMapping;
        this.scene.environment = tex;
        this.scene.background = tex;

        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        // const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
        // directionalLight.position.set(5, 10, 7.5);
        // this.scene.add(directionalLight);
    }


    buildScene() {
        const regions = new CubeRegions();
        this.scene.add(regions);
        regions.objects.forEach(obj => this.world.add(obj));
        this.regions = regions;
        this.enableShadows();
    }


    /** Makes every mesh cast and receive shadows, and every light that can cast them do so. */
    enableShadows() {
        this.scene.traverse((obj) => {
            if (obj.isMesh) {
                obj.castShadow = true;
                obj.receiveShadow = true;
            } else if (obj.isLight && obj.shadow) {
                // Ambient / hemisphere lights have no shadow and are skipped.
                obj.castShadow = true;
                obj.shadow.mapSize.set(2048, 2048);
                obj.shadow.bias = -0.001;     // stops striped "shadow acne"
                obj.shadow.normalBias = 0.02;
                obj.shadow.radius = 1;
            }
        });
    }

    buildElement() {
        console.log('Building element');
        this.playerControls.connect(this, true);
    }


    static async load() {
        await CubeRegions.load();
    }
}

export { EntranceScene };