import { BasicScene } from "../basic-scene.js";
import * as THREE from "three";
import { Keyboard } from "../keyboard.js";
import { TouchControls } from "../TouchControls/touch-controls.js";

import { LabModel } from "./lab-model.js";

import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SelectiveGlowPass } from "../glow-pass.js";
import { UnderwaterPass } from "../underwater-pass.js";
import { FirstPersonPlayer } from "../fpp.js";
import { CollisionWorld } from "../collision-world.js";
import { PhysicsBody } from "../physics-body.js";
import { SoundSprites } from "../sound-sprites.js";
import { WaypointAnimation } from "../waypoint-animation.js";
import { updateInfo } from "../Database/user.js";
import { onPointerLook } from "../pointer-movement.js";



class LabGameScene extends BasicScene {
    /** Aborting this removes the document listeners added in build(). */
    #listeners = new AbortController();

    lastT = null;
    selectedObject = null;
    /** Solid scene geometry shared by the player and physics bodies. */
    world = new CollisionWorld();
    player = new FirstPersonPlayer(this.world);
    /** @type {Map<THREE.Object3D, PhysicsBody>} objects that fall when dropped */
    bodies = new Map();
    animations = []

    maxSelectDistance = 1.8;
 
    constructor() {
        super();
        this.player.position = new THREE.Vector3(5.585,0,0.18);
        this.player.yaw = -4.668;
        this.player.pitch = 0.05;

        this.keyboard = new Keyboard();
        this.keyboard.onKeyDown(" ", () => this.player.jump());
        this.keyboard.onKeyDown("e", () => this.interact());

        this.touch = new TouchControls(this);
        this.touch.onLook((dx, dy) => this.player.look(dx, dy));
        this.touch.onJump(() => this.player.jump());
        this.touch.onTap(() => this.interact());

        this.setupPostProcessing();
        this.build();

        this.crossHair = new Image()
        this.crossHair.src = import.meta.resolve("../../assets/cross-hair.svg");
        this.crossHair.className = "cross-hair";
        this.appendChild(this.crossHair);

        this.appendChild(this.touch);

        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.0;

        window.logPlayer =() => {
            console.log(this.player.position, this.player.yaw, this.player.pitch)
        }
    }

    

    setupPostProcessing() {
        const { width, height } = this.getViewportSize();

        // Multisampled target so we keep antialiasing when rendering through the composer.
        // The depth texture lets the underwater pass work out how far away each pixel is.
        const target = new THREE.WebGLRenderTarget(width, height, {
            type: THREE.HalfFloatType,
            samples: 4,
            depthTexture: new THREE.DepthTexture(width, height),
        });
        this.composer = new EffectComposer(this.renderer, target);
        this.composer.addPass(new RenderPass(this.scene, this.camera));

        // Must come right after the RenderPass so it can read that pass's depth.
        this.underwaterPass = new UnderwaterPass(this.camera);
        this.underwaterPass.enabled = false;
        this.composer.addPass(this.underwaterPass);

        this.glowPass = new SelectiveGlowPass(this.scene, this.camera, {
            color: 0xd8ecff,
            strength: 1.6,
            radius: 0.45,
            surface: 0.12,
        });
        this.composer.addPass(this.glowPass);

        // Color space conversion and tone mapping, which the renderer would normally do itself.
        this.composer.addPass(new OutputPass());
        this.composer.setSize(width, height);
    }

    render() {
        if (!this.composer) return super.render();
        this.glowPass.enabled = this.glowPass.numberOfSelectedObjects > 0;
        if (this.glowPass.enabled || this.underwaterPass.enabled) {
            this.composer.render();
        } else {
            super.render();
        }
    }

    resize() {
        super.resize();
        const { width, height } = this.getViewportSize();
        this.composer?.setSize(width, height);
    }


 
    // Renders the room once into a cube map so metal surfaces reflect the room instead of black.
    captureEnvironment() {
        const target = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
        const cubeCamera = new THREE.CubeCamera(0.05, 50, target);
        cubeCamera.position.set(0, 1.5, 0);

        // Hide the carousel so it doesn't appear in its own reflection.
        // this.carousel.visible = false;
        this.labScene.getNodePath("CarouselGroup").visible = false;
        cubeCamera.update(this.renderer, this.scene);
        this.labScene.getNodePath("CarouselGroup").visible = true;

        // PMREM pre-blurs the cube map so rough metals get a matching blurry reflection.
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        this.scene.environment = pmrem.fromCubemap(target.texture).texture;
        pmrem.dispose();
        target.dispose();
    }



    /**
     * @param {THREE.InstancedMesh} lights
     */
    getLightRegions(lights) {
        lights.material.emissiveIntensity = 8;
        lights.updateWorldMatrix(true, false);
        if (!lights.geometry.boundingBox) lights.geometry.computeBoundingBox();
        const localBox = lights.geometry.boundingBox.clone();

        const instanceMatrix = new THREE.Matrix4();
        const worldMatrix = new THREE.Matrix4();
        for (let i = 0; i < lights.count; i++) {
            lights.getMatrixAt(i, instanceMatrix);
            worldMatrix.multiplyMatrices(lights.matrixWorld, instanceMatrix);
            const ibox = localBox.clone().applyMatrix4(worldMatrix);
            this.createLightPanel(ibox.min.x, ibox.min.z, ibox.max.x, ibox.max.z);
        }
    }

    createLightPanel(x1, y1, x2, y2) {
        const cx = (x1 + x2) / 2;
        const cz = (y1 + y2) / 2;
        const spot = new THREE.SpotLight(0xffffff, 20, 8, Math.PI / 2.5, 0.8, 2);
        spot.position.set(cx, 3.9, cz);
        spot.target.position.set(cx, 0, cz);
        spot.castShadow = true;
        spot.shadow.mapSize.set(2048, 2048);
        spot.shadow.bias = -0.01;     // stops striped "shadow acne"
        spot.shadow.normalBias = 0.02;
        this.scene.add(spot, spot.target);
    }

    setupShadows() {
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFShadowMap;
        this.renderer.shadowMap.autoUpdate = false;
        this.renderer.shadowMap.needsUpdate = true;
        for (const [key, cast, recv] of [
            ["Room", false, true], 
            ["StaticObjects", true, false], 
            ["CarouselGroup", true, true],
            ["RedMetalDoor", true, true]
        ]) {
            const node = this.labScene.getNodePath(key);
            if (node) node.traverse((child) => {
                if (child.isMesh) {
                    child.castShadow = cast;
                    child.receiveShadow = recv;
                }
            });
        }
    }

    rayCastFromCenter() {
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
        //perform raycasting from the center of the screen
        const intersects = raycaster.intersectObjects(this.scene.children, true);
        const i0 = intersects[0] ?? null;
        let intersected = i0?.object ?? null;
        let hitDistance = i0?.distance ?? null;
        if (hitDistance < this.maxSelectDistance) {

            while (intersected && !intersected.isSelectable) {
                intersected = intersected.parent;
            }
            if (intersected) {
                return intersected;
            }
        }
        return null;
    }


    makeMoveable(object, options = { radius: 0.07, bounce: 0.35, friction: 0.5 }) {
        object.isSelectable = true;
        // Sphere collider about the coin's half-thickness, so it lands flat on the floor.
        const body = new PhysicsBody(this.world, object, options);
        this.bodies.set(object, body);
        object.onSelect = () => {
            if (this.selectedObject !== object) {
                this.dropSelected();
            }   
            this.bodies.get(object)?.hold();
            this.glowPass.add(object);
            this.selectedObject = object;
            this.sounds.play("pickup");
        };
        return body;
    }

  
    /**
     * Builds the scene from the assets fetched by LabGameScene.load(),
     * which must have finished before a LabGameScene is constructed.
     */
    build() {
        let promts = document.createElement("div");
        promts.id = "promts";
        this.appendChild(promts);
        this.prompts = promts;
        // Clicks on the prompt bubble up to the body click handler below, and
        // taps are handled by TouchControls, so it needs no listener of its own.

        const labScene = new LabModel();
        this.labScene = labScene;
        this.scene.add(labScene);
        labScene.setupWindowView();

        this.setupCollisions();

        // Make the coin selectable
        this.makeMoveable(this.labScene.getNodePath("Coin"));

        // Make the key selectable
        const key = this.labScene.getNodePath("Key")
        key.pickupScale = 0.3
        this.makeMoveable(key);

        const coinSlot = this.labScene.getNodePath("CoinSlot");
        coinSlot.isSelectable = true;
        coinSlot.onSelect = () => {
            if (this.selectedObject && this.selectedObject.name === "Coin") {
                this.playCoinInsertAnimation();
            } else if (this.selectedObject) {
                this.sounds.play("wrong");
            }
        };


        const door = this.labScene.getNodePath("RedMetalDoor/Door");
        door.isSelectable = true;
        door.onSelect = () => {
            if (this.spinCarousel) {
                this.labScene.openDoor();
                this.sounds.play("door");
                updateInfo({"key-b": 7243});
            }
        };

        const keyhole = this.labScene.getNodePath("CarouselGroup/KeyholeT");
        keyhole.isSelectable = true;
        keyhole.onSelect = () => {
            if (this.selectedObject && this.selectedObject.name === "Key") {
                this.playKeyInsertAnimation();
            } else if (this.selectedObject) {
                this.sounds.play("wrong");
            }
        };

        this.getLightRegions(this.labScene.getNodePath("Lights"));
        this.setupShadows();
        this.captureEnvironment();


        let lastPointerType = "mouse";
        const signal = this.#listeners.signal;
        document.addEventListener('pointerdown', (event) => {
            lastPointerType = event.pointerType;
        }, { signal });

        document.body.addEventListener('click', () => {
            // if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
            //     document.documentElement.requestFullscreen().catch(() => {});
            // }
            if (lastPointerType === "mouse") {
                document.body.requestPointerLock();
            }

            // Taps already interact via TouchControls; don't do it twice.
            if (lastPointerType === "mouse") this.interact();
        }, { signal });

        onPointerLook(document, (dx, dy) => {
            if (document.pointerLockElement === document.body) {
                this.player.look(dx, dy);
            }
        }, { signal });
    }

    /** Removes the document listeners added in build() and stops rendering. */
    dispose() {
        this.#listeners.abort();
        this.touch.disconnect?.();
        if (document.pointerLockElement === document.body) document.exitPointerLock();
        super.dispose();
    }

    playKeyInsertAnimation() {
        
        const keyholeB = this.labScene.getNodePath("CarouselGroup/KeyholeT/Keyhole/KeyholeB");
        const carousel = this.labScene.getNodePath("CarouselGroup");
        
        const T_w_rel_c = new THREE.Matrix4().copy(carousel.matrixWorld).invert();
        const T_w_rel_c0 = new THREE.Matrix4().copy(this.labScene.carouselMatrix).invert();


        const key = this.selectedObject;
        if (!key) return;
        this.glowPass.remove(key);
        this.selectedObject = null;
        this.bodies.delete(key);
        key.isSelectable = false;

        const t1 = 1;
        const t2 = 0.4;

        const m1 = new THREE.Matrix4().copy(T_w_rel_c).multiply(key.matrix);
        const m2 = new THREE.Matrix4().copy(T_w_rel_c0).multiply(key.waypoints[0]);
        const m3 = new THREE.Matrix4().copy(T_w_rel_c0).multiply(key.waypoints[1]);

        carousel.add(key);
        const a1 = new WaypointAnimation(key)
            .add({matrix: m1})
            .add({
                matrix: m2,  duration: t1,
                onStart: this.sounds.play.bind(this.sounds, "click")
            }).add({matrix: m3, duration: t2});
        this.animations.push(a1); 

        const khb1 = keyholeB.matrix;
        const khb2 = keyholeB.matrix.clone();
        khb2.multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2));
        const a2 = new WaypointAnimation(keyholeB)
            .add({matrix: khb1})
            .add({matrix: khb1, duration: t1})
            .add({matrix: khb2, duration: t2});
        this.animations.push(a2);
        
        a1.onEnded = () => {
            this.dropCrabs();
        }
        updateInfo({"key-c": 4835});
    }

    playCoinInsertAnimation() {
        const coin = this.labScene.getNodePath("Coin");
        this.glowPass.remove(coin);
        // The coin now belongs to the slot: stop holding it and stop simulating it,
        // otherwise picking up something else later "drops" it out of the slot.
        this.selectedObject = null;
        this.bodies.delete(coin);
        coin.isSelectable = false;

        const coinAnimation = new WaypointAnimation(coin);
        
        const pos2 = new THREE.Vector3(3.179, 1.62, 2.93);
        const rotation = new THREE.Euler(Math.PI/2, 0, -Math.PI/2); // Example rotation, adjust as needed
        const rot2 = new THREE.Euler(3 * Math.PI/4, 0, -Math.PI/2);
        coinAnimation.add({matrix: coin.matrix})
            .add({
                position: pos2, rotation, 
                scale: 1.2, 
                duration: 1, 
                timingFunction: (t) => t**0.5,
                onStart: this.sounds.play.bind(this.sounds, "coinslot")
            }).add({
                position: pos2.clone().add(new THREE.Vector3(0, -0.01, 0.1)),
                rotation: rot2,
                scale: 1.2,
                duration: 0.3,
                onEnd: () => {
                    setTimeout(this.sounds.play.bind(this.sounds, "sparkle"), 1000)
                    this.spinCarousel = true;
                }
            });
        this.animations.push(coinAnimation);

        updateInfo({"key-a": 8213});
    }

    dropCrabs() {
        const crabGroup = this.labScene.getNodePath("CarouselGroup/Crabs");
        const carousel = this.labScene.getNodePath("CarouselGroup");
        const CG_pos = carousel.getWorldPosition(new THREE.Vector3());

        let crabs = [...crabGroup?.children].map(c => c.children[0]);


        crabs.forEach((crab, i) => {
            let C_wtr_world = crab.matrixWorld.clone();

            crab.matrixAutoUpdate = false;
            crab.matrix.copy(C_wtr_world); 

            const C_pos = new THREE.Vector3();
            C_wtr_world.decompose(C_pos, new THREE.Quaternion(), new THREE.Vector3());

            this.labScene.add(crab);

            // The crab was baked as a solid part of the carousel collider and that
            // part would follow it around (so it collides with itself). Drop just
            // that part - cheap, unlike world.refresh() which rebuilds everything.
            this.world.exclude(crab);

            // Selectable like the coin/key, and walks around on its own once landed.
            const body = this.makeMoveable(crab, {
                radius: 0.07, bounce: 0.35, friction: 0.5,
                localUp: new THREE.Vector3(0, -1, 0),
                wander: true,
                walkSpeed: 0.15,
                localForward: new THREE.Vector3(0, 0, -1), // crabs walk sideways
            });

            crab.pickupScale = 0.1;

            // Fling outward from the carousel centre (horizontal), with a little upward pop.
            const outSpeed = 2;
            const upSpeed = 1;
            const velocity = C_pos.clone().sub(CG_pos).setY(0).normalize().multiplyScalar(outSpeed);
            velocity.y = upSpeed;

            body.drop(null, velocity);

        });

    }



    /** Click / "e": drop what we're holding, otherwise try to pick something up. */
    interact() {
        const selected = this.rayCastFromCenter();
        if (!selected && this.selectedObject) {
            this.dropSelected();
        } else if (selected) {
            selected.onSelect?.();
        } 
   
    }

    /** Lets go of the held object. If it has a PhysicsBody it falls to the floor. */
    dropSelected() {
        const object = this.selectedObject;
        if (!object) return;
        this.glowPass.remove(object);
        this.selectedObject = null;



        const body = this.bodies.get(object);
        if (body) {
            // Inherit the player's motion plus a gentle forward toss.
            const forward = new THREE.Vector3(0, 0, -1)
                .applyEuler(new THREE.Euler(this.player.pitch, this.player.yaw, 0, 'YXZ'));
            const velocity = this.player.velocity.addScaledVector(forward, 1.5);
            body.drop(null, velocity); // starts from where it's currently held
        }
    }

    /**
     * Tells the collision world which parts of the scene are solid.
     *
     * If the GLB has a top-level "Colliders" node, only its meshes are used
     * (and they're hidden) - this is the recommended setup: simple invisible
     * boxes / ramps modelled in Blender. Otherwise falls back to the visible
     * room, static furniture and carousel meshes.
     */
    setupCollisions() {
        const colliders = this.labScene.getNodePath("Colliders");
        if (colliders) {
            colliders.visible = false;
            this.world.add(colliders);
        } else {
            for (const name of ["Room", "StaticObjects"]) {
                const node = this.labScene.getNodePath(name);
                if (node) this.world.add(node);
            }
        }



        // The carousel spins (and its crabs/poles bob), so it's tracked as a
        // moving obstacle that the player and dropped objects can ride.
        const carousel = this.labScene.getNodePath("CarouselGroup");
        const door = this.labScene.getNodePath("RedMetalDoor/Door");
        if (carousel) this.world.add(carousel, { dynamic: true });
        if (door) this.world.add(door, { dynamic: true });
    }


    updateMotion() {
        const direction = new THREE.Vector2();
        if (this.keyboard.isDown("w") || this.keyboard.isDown("ArrowUp")) {
            direction.y -= 1;
        }
        if (this.keyboard.isDown("s") || this.keyboard.isDown("ArrowDown")) {
            direction.y += 1;
        }
        if (this.keyboard.isDown("a") || this.keyboard.isDown("ArrowLeft")) {
            direction.x -= 1;
        }
        if (this.keyboard.isDown("d") || this.keyboard.isDown("ArrowRight")) {
            direction.x += 1;
        }
        direction.x += this.touch.move.x;
        direction.y += this.touch.move.z;
       
        this.player.move(direction);
    }

    beforeRender() {
        if (this.lastT === null) this.lastT = performance.now();
        const now = performance.now();
        const deltaTime = (Math.min(now - this.lastT, 100)) / 1000;
        this.lastT = now;

        // Animate moving obstacles first, then let the collision world pick up
        // their new pose before anything collides with them.
        if (this.labScene && this.spinCarousel) {
           this.labScene.animation(deltaTime);
        }

        const water = this.labScene?.getNodePath("Water");

        this.world.update();

        this.updateMotion();
        this.player.update(deltaTime);
        this.player.transformCamera(this.camera);
        for (const body of this.bodies.values()) {
            let oldPos = body.position.clone();
            body.update(deltaTime);
            if (this.spinCarousel && water && oldPos.y >= water.height && body.position.y < water.height) {
                this.sounds.play("waterdrop");
            }
        }

        if (this.selectedObject) {
            const ps = this.selectedObject.pickupScale ?? 0.5;
            const matrixInFront = this.player.getMatrixInFront(0.25, -0.25, -0.25);
            const rotateX = new THREE.Matrix4().makeRotationX(Math.PI / 2);
            matrixInFront.multiply(rotateX);
            matrixInFront.scale(new THREE.Vector3(ps,ps,ps));
            this.selectedObject.matrixAutoUpdate = false;
            this.selectedObject.matrix.copy(matrixInFront);
        }
        for (const animation of this.animations) {
            animation.update(deltaTime);
        }

        this.updateUnderwater();
    }

    get sounds() {
        return LabGameScene.soundSprites;
    }

    /**
     * Fetches everything the Lab needs (sound sprites + the lab model).
     * Safe to call more than once; every call waits for the same load.
     */
    static load() {
        return this.loading ??= (async () => {
            const [sounds] = await Promise.all([
                SoundSprites.load(import.meta.resolve("../../assets/SFX/sound-sprites.smp3")),
                LabModel.load(),
            ]);
            this.soundSprites = sounds;
        })();
    }

    /** Turns the underwater look on when the camera is (or is about to go) below the water surface. */
    updateUnderwater() {
        const water = this.labScene?.getNodePath("Water");
        if (!water || !this.underwaterPass) return;
        this.camera.updateMatrixWorld();
        this.underwaterPass.enabled = water.updateForCamera(this.camera);
        this.underwaterPass.waterY = water.worldHeight;
    }
}

export { LabGameScene };
