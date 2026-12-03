import { Asset } from "../assets";
import * as THREE from 'three';
import { Keypad3D } from "../keypad-3d.js";
import { WaypointAnimation } from "../waypoint-animation.js";

const DIRECTIONS = {
    NY: new THREE.Vector3(0, -1, 0),
    "-Y": new THREE.Vector3(0, -1, 0),

    PY: new THREE.Vector3(0, 1, 0),
    "+Y": new THREE.Vector3(0, 1, 0),

    NX: new THREE.Vector3(-1, 0, 0),
    "-X": new THREE.Vector3(-1, 0, 0),
    
    PX: new THREE.Vector3(1, 0, 0),
    "+X": new THREE.Vector3(1, 0, 0),

    NZ: new THREE.Vector3(0, 0, -1),
    "-Z": new THREE.Vector3(0, 0, -1),

    PZ: new THREE.Vector3(0, 0, 1),
    "+Z": new THREE.Vector3(0, 0, 1),
}

const _inverse = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _closest = new THREE.Vector3();

class Passcode extends Keypad3D {
    value = "";

    constructor(body, keys, screen) {
        super(body, keys, screen, {
            valueMap: {"enter": "*"},
            defaultSize: 70,
            keyOptions: {
                y: 0.55,
                fontFamily: "monospace"
            },
            pushDelta: new THREE.Vector3(0, 0, .1)
        })
    }

    renderValue() {
        this.renderScreenText([[
            this.value,
            {
                fontSize: 20,
                fontFamily: "monospace"
            }
        ]])
    }

    raycast(x,y,c) {
        const [i, k, v] = super.raycast(x, y, c);

        if (i && k) {
            if (k == "enter") {
                this.value = "";
            } else {
                if (this.value.length == 4) this.value = "";
                this.value += v;
            }
            this.renderValue();
        }


        return [i, k, v];
    }
}

class CubeRegions extends Asset {
    constructor() {
        super();

        this.regions = [];
        this.ladders = [];
        this.lightGroups = [];
        this.keypad = null;
        this.door = null;

        this.traverse((child) => {
            let name = child.name;
            if (name === "MainDoor") {
                this.door = child.children.find(c => c.name == "Door");
            }

            if (name === "KeyPad") {
                this.keypad = Passcode.buildFromGroup(child);
            } else if (name.startsWith("LightGroup")) {
                let light = child.children.find(c => c.name.startsWith("Light"));
                let shadowBox = child.children.find(c => c.name.startsWith("ShadowBox"))
                if (light) {
                    this.lightGroups.push({
                        light,
                        shadowBox
                    })
                }
            } else if (child.isMesh && child.material.name == "Ladder") {
                this.ladders.push(child)
                child.visible = false;
            
            } else if (child.isMesh && child.material.name == "CollisionOnly") {
                child.visible = false;

            } else if (name.endsWith("GravityRegion")) {
                const dir = name.split("_")[0].toUpperCase();
                if (dir in DIRECTIONS) {
                    let region = DIRECTIONS[dir].clone();

                    // transform from blenders z-up to three.js y-up
                    region.applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2));

                    let meshes = [];
                    if (!child.isMesh) {
                        child.traverse((c) => {
                            if (c.isMesh) meshes.push(c);
                        });
                    } else {
                        meshes.push(child);
                    }

                    for (const mesh of meshes) {
                        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
                        const worldBox = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
                        this.regions.push({
                            name, region, worldBox, mesh
                        });
                    }

                    child.visible = false;
                }
            }       
        });

        this.regions.forEach((r, i) => {
            r.index = i;
        });

        let exclusionSet = new Set([
            ...this.regions.map(r => r.mesh), 
            ...this.ladders, 
            ...this.lightGroups.map(({shadowBox}) => shadowBox)
        ]);

        let allOtherObjects = [];
        this.traverse((child) => {
            if (child.isMesh && !exclusionSet.has(child)) {
                allOtherObjects.push(child);
                child.castShadow = true;
                child.receiveShadow = true;
            }
        });

        this.objects = allOtherObjects;

        if (this.door) {
            this.doorAnimation = new WaypointAnimation(this.door, true)
                .add({
                    position: this.door.position.clone(),
                }).add({
                    position: this.door.position.clone(),
                    rotation: new THREE.Euler(0, -1, 0),
                    duration: 1.5,
                })
        }
    }


    updateKeyboardAndDoor(dt) {
        this.keypad.update(dt);
        this.doorAnimation?.update(dt);
    }


    clickKeyboard(x, y, cam) {
        const res = this.keypad.raycast(x, y, cam);
        if (this.keypad.value === "0445") {
            this.doorAnimation?.start();
            this.sounds?.play("door")
        }
        return res;
    }


    /**
     * Turns on shadows for every LightGroup light and, for directional lights,
     * fits the shadow camera exactly to the group's ShadowBox.
     * @param {boolean} showHelpers Draw each shadow camera's frustum for debugging.
     * @param {number} mapSize Shadow map resolution (per side) for each light.
     */
    setupLighting(showHelpers = false, mapSize = 2048) {
        this.updateMatrixWorld(true);

        for (const { light, shadowBox } of this.lightGroups) {
            light.castShadow = true;
            // The shadow map is only rendered once (see EntranceScene.buildScene),
            // so a large map costs GPU memory but not per-frame time. Memory grows
            // with mapSize² (16384² ≈ 1 GB per light), which crashes mobile tabs.
            light.shadow.mapSize.set(mapSize, mapSize);

            light.shadow.bias = 0.000;
            light.shadow.normalBias = 0.003;
            // Blur radius in shadow-map texels: smooths the stair-stepped edges.
            light.shadow.radius = 2;
            light.intensity *= 0.01;


            if (light.isDirectionalLight) {
                // Asset clones the glTF scene, and cloning a light gives it a
                // detached copy of its target, which then sits at the world origin.
                // Re-parent it so the light points along its own -Z like in Blender.
                light.add(light.target);
                light.updateMatrixWorld(true);

                if (shadowBox) {
                    CubeRegions.fitShadowCamera(light, shadowBox);
                    shadowBox.visible = showHelpers;
                }

                if (showHelpers) this.add(new THREE.CameraHelper(light.shadow.camera));
            }
        }
    }


    /**
     * Sets a directional light's orthographic shadow camera so its frustum
     * matches `box` (a mesh whose bounding box is the area to shadow).
     */
    static fitShadowCamera(light, box) {
        const cam = light.shadow.camera;
        if (!box.geometry.boundingBox) box.geometry.computeBoundingBox();

        // Roll the camera so its "up" follows one of the box's own axes, keeping
        // the box square-on to the camera instead of rotated inside it.
        const lightDir = new THREE.Vector3()
            .subVectors(light.target.getWorldPosition(new THREE.Vector3()), light.getWorldPosition(new THREE.Vector3()))
            .normalize();
        const axes = [0, 1, 2].map(i =>
            new THREE.Vector3().setFromMatrixColumn(box.matrixWorld, i).normalize()
        );
        axes.sort((a, b) => Math.abs(a.dot(lightDir)) - Math.abs(b.dot(lightDir)));
        cam.up.copy(axes[0]);

        // Position/orient the shadow camera the same way the renderer will.
        light.shadow.updateMatrices(light);

        // Box corners in shadow-camera space give the frustum directly
        // (the camera looks down -Z, so near/far are negated z values).
        const toCamera = new THREE.Matrix4().multiplyMatrices(cam.matrixWorldInverse, box.matrixWorld);
        const bounds = box.geometry.boundingBox.clone().applyMatrix4(toCamera);

        cam.left = bounds.min.x;
        cam.right = bounds.max.x;
        cam.bottom = bounds.min.y;
        cam.top = bounds.max.y;
        cam.near = -bounds.max.z;
        cam.far = -bounds.min.z;
        cam.updateProjectionMatrix();
    }


    query(point) {
        // Use an off-axis direction to minimize hitting exact triangle edges/vertices
        const direction = new THREE.Vector3(0.73, 0.41, 0.54).normalize();
        const raycaster = new THREE.Raycaster();
        raycaster.set(point, direction);

        let pointRegion = [new THREE.Vector3(0, -1, 0), -1];
        for (const {region, worldBox, mesh, index} of this.regions) {
            if (worldBox.containsPoint(point)) {
                const intersects = raycaster.intersectObject(mesh, false);
                if (intersects.length % 2 === 1) {
                    pointRegion = [ region, index ];
                    break;
                }
            }
        }


        return pointRegion;
    }


    /**
     * Whether a capsule (e.g. the player's body) touches any ladder.
     * Each ladder is treated as its bounding box in its own local space, so
     * rotated ladders work. The capsule's axis is sampled at points no more
     * than `radius` apart and each one is tested against the box.
     * @param {THREE.Vector3} start Bottom of the capsule axis (world space).
     * @param {THREE.Vector3} end Top of the capsule axis (world space).
     * @param {number} radius Capsule radius.
     * @returns {THREE.Mesh|null} The ladder being touched, or null.
     */
    touchingLadder(start, end, radius) {
        const steps = Math.max(1, Math.ceil(start.distanceTo(end) / radius));
        for (const mesh of this.ladders) {
            if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
            const box = mesh.geometry.boundingBox;
            _inverse.copy(mesh.matrixWorld).invert();

            for (let i = 0; i <= steps; i++) {
                _p.lerpVectors(start, end, i / steps);
                // Closest point on the box, measured in world space so the
                // ladder's scale doesn't distort the radius.
                _closest.copy(_p).applyMatrix4(_inverse);
                box.clampPoint(_closest, _closest).applyMatrix4(mesh.matrixWorld);
                if (_closest.distanceToSquared(_p) <= radius * radius) return mesh;
            }
        }
        return null;
    }


    static get url() {
        return import.meta.resolve("../../assets/Entrance/wss-n.glb")
    }
}



export { CubeRegions };