import * as THREE from "three";
import { WaypointAnimation } from "./waypoint-animation";

/**
 * @typedef {Object} TextOptions
 * @property {string} [textAlign = "center"]
 * @property {string} [textBaseline = "middle"]
 * @property {string} [fontFamily = "sans-serif"]
 * @property {number} [x = 0.5]
 * @property {number} [y = 0.5]
 * @property {number} [fontSize = 40]
 * @property {string} [fontColor = null]
 */

class TextMaterial extends THREE.MeshStandardMaterial {
    #canvas = null;
    #context = null;
    constructor(baseMaterial, {
            textureSize = 256,
            fontColor = null,
            flipY = false
        } = {}) {
        super();
        this.copy(baseMaterial);

        const keyColor = baseMaterial.color;
        const luminance = 0.2126 * keyColor.r + 0.7152 * keyColor.g + 0.0722 * keyColor.b;
        this.backgroundColor = keyColor.getStyle();
        this.color.set(0xffffff);
        this.fontColor = fontColor || (luminance > 0.5 ? "black" : "white");

        const canvas = document.createElement("canvas");
        this.#context = canvas.getContext("2d");
        this.#canvas = canvas;
        canvas.width = textureSize;
        canvas.height = textureSize;
        
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.flipY = flipY; 
        this.map = texture;
        this.name = "TextMaterial";
        this.needsUpdate = true;
    }

    clear() {
        const ctx = this.#context;
        ctx.fillStyle = this.backgroundColor;
        ctx.fillRect(0, 0, this.#canvas.width, this.#canvas.height);
        this.needsUpdate = true;
        this.map.needsUpdate = true;

        return this;
    }

    add(text, {
        textAlign = "center",
        textBaseline = "middle",
        fontFamily = "sans-serif",
        x = 0.5,
        y = 0.5,
        fontSize = 40,
        fontColor = null,
    }) {
        const ctx = this.#context;
        const fs = (fontSize * this.#canvas.width / 100).toFixed(1) + "px";
        ctx.fillStyle = fontColor || this.fontColor;
        ctx.font = fs + " " + fontFamily;
        ctx.textAlign = textAlign;
        ctx.textBaseline = textBaseline;
        ctx.fillText(text, this.#canvas.width * x, this.#canvas.height * y);
        this.needsUpdate = true;
        this.map.needsUpdate = true;
        return this;
    }
}

class Keypad3D {
    KEY_VALUE_MAP = {};
    KEY_SIZE_MAP = {};
    DEFAULT_FONT_SIZE = 40;
    KEY_OPTIONS = {}
    
    // screenHeight = 0.218;
    // screenPadding = 0.01;
    // screenLineRatio = 0.45;
    pushDelta = new THREE.Vector3(-.2, 0, 0);
    keyPressDuration = 0.2;
    

    #value = "";
    #bodyObjects = [];
    #keys = {};
    #screen = null;

    constructor(bodyObjects, keys, screen, options) {
        const {
            defaultSize = 40,
            valueMap = {},
            sizeMap = {},
            keyOptions = {},
            pushDelta = new THREE.Vector3(-.2, 0, 0)
        } = options || {};
        this.KEY_SIZE_MAP = sizeMap;
        this.KEY_VALUE_MAP = valueMap;
        this.DEFAULT_FONT_SIZE = defaultSize;
        this.KEY_OPTIONS = keyOptions;
        this.pushDelta = pushDelta;
        this.#bodyObjects = bodyObjects;

        keys.forEach(k => this.#buildKey(k));
        this.#buildScreen(screen);
    }


    raycast(screenX, screenY, camera) {
        const raycaster = new THREE.Raycaster();
        const mouse = new THREE.Vector2();

        let interacted = false;
        let keyName = null;
        let keyValue = null;


        mouse.x = (screenX / window.innerWidth) * 2 - 1;
        mouse.y = -(screenY / window.innerHeight) * 2 + 1;
        raycaster.setFromCamera(mouse, camera);

        const intersects = raycaster.intersectObjects([
            ...Object.values(this.#keys),
            this.#screen,
            ...this.#bodyObjects
        ].filter(Boolean), true)

        if (intersects.length > 0) {
            interacted = true;
            const key = intersects[0].object;
            if (key.isKey) {
                ({keyName, keyValue} = key);
                key.animation.start();
            } 
        } 

        return [interacted, keyName, keyValue];
    }
  

    update(dt) {
        for (const key of Object.values(this.#keys)) {
            key.animation.update(dt);
        }
    }


    #buildKey(key) {
        console.log(this.DEFAULT_FONT_SIZE, this.KEY_VALUE_MAP)
        let keyName = key.name.replace("Key_", "");
        let keyValue = this.KEY_VALUE_MAP[keyName] ?? keyName.toUpperCase();

        if (keyValue !== "_NONE_") {
            key.material = new TextMaterial(key.material);
            key.material.clear().add(
                keyValue, {
                    ...this.KEY_OPTIONS,
                    fontSize: this.KEY_SIZE_MAP[keyName] ?? this.DEFAULT_FONT_SIZE,
                },

            )
        }

        key.isKey = true;
        key.keyValue = keyValue;
        key.keyName = keyName;

        key.animation = new WaypointAnimation(key, true);
        key.animation.add({
            position: key.position.clone(),
        }).add({
            position: key.position.clone().add(this.pushDelta),
            duration: this.keyPressDuration / 2,
            timingFunction: t => t**3
        }).add({
            position: key.position.clone(),
            duration: this.keyPressDuration / 2,
        });
        this.#keys[keyName] = key;
    }

    #buildScreen(screen) {
        if (screen) {
            this.#screen = screen;
            screen.material = new TextMaterial(screen.material, {
                fontSize: 1,
                textureSize: 512,
                fontColor: "black"
            });
            screen.material.clear();
        }
    }

    /**
     * 
     * @param {Array<[string, TextOptions]>} textData 
     */
    renderScreenText(textData) {
        if (this.#screen) {
            this.#screen.material.clear()
            for (const [text, ops] of textData) {
                this.#screen.material.add(text, ops)
            }
        }
    }

    // #updateScreen() {
    //     const p = this.screenPadding;
    //     const h = this.screenHeight;
    //     const r = this.screenLineRatio

    //     const lineTop = (h - 3 * p) * r;
    //     const lineBottom = (h - 3 * p) * (1 - r);

    //     const fsTop = lineTop * 0.8 * 100;
    //     const fsBottom = lineBottom * 0.8 * 100;

    //     if (this.screen) {
    //         let ans = this.#lastAnswer;
    //         if (typeof ans === "number") {
    //             let str = ans + "";
    //             let dp = str.indexOf(".");
    //             if (dp !== -1) {
    //                 dp = str.length - dp;
    //             } else {
    //                 dp = 0;
    //             }
                
    //             if (dp > 5) {
    //                 str = ans.toFixed(5);
    //             }

    //             ans = str;
    //         }
    //         this.screen.material.clear()
    //             .add(ans, {
    //                 x: 1- p*2,
    //                 y: 0.5 + lineBottom / 2,
    //                 fontSize: fsBottom,
    //                 fontFamily: "monospace",
    //                 textAlign: "right",
    //             })
    //             .add(this.#value || "0", {
    //                 x: p*2,
    //                 y: 0.5 - lineTop / 2,
    //                 fontSize: fsTop,
    //                 fontFamily: "monospace",
    //                 textAlign: "left",
    //             })
    //     }
    // }

    static buildFromGroup(group, options) {
        let keys = [];
        let body = [];
        let screen = null;;
        group.traverse((child) => {
             // Build key or screen based on
            // the child mesh name or material
            if (child.name.startsWith("Key_")) {
                keys.push(child);
            } else if (child.material?.name?.startsWith?.("LCD")) {
                screen = child;
            } else if (child.isMesh) {
                body.push(child);
            }
        })

        return new this(body, keys, screen, options)
    }
  
}

export { Keypad3D, TextMaterial }