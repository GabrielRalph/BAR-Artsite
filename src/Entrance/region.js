import { Asset } from "../assets";
import * as THREE from 'three';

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

class CubeRegions extends Asset {
    constructor() {
        super();

        this.regions = [];
        this.ladders = [];

        this.traverse((child) => {
            let name = child.name;
            if (child.isMesh && child.material.name == "Ladder") {
                this.ladders.push(child)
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

        let regionSet = new Set([...this.regions.map(r => r.mesh), ...this.ladders]);
        let allOtherObjects = [];
        this.traverse((child) => {
            if (child.isMesh && !regionSet.has(child)) {
                allOtherObjects.push(child);
                child.castShadow = true;
                child.receiveShadow = true;
            }
        });
        this.objects = allOtherObjects;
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
        return import.meta.resolve("../../assets/Entrance/wss.glb")
    }
}



export { CubeRegions };