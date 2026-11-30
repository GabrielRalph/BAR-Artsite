import * as THREE from "three";

/**
 * @typedef {Object} WaypointOptions
 * @property {THREE.Matrix4} [matrix] Full transform for the waypoint. When given,
 *   it is decomposed and overrides `position`, `rotation` and `scale`.
 * @property {THREE.Vector3} [position] Defaults to (0, 0, 0).
 * @property {THREE.Euler} [rotation] Defaults to no rotation.
 * @property {THREE.Vector3|number} [scale=1] A vector, or a number for uniform scale.
 * @property {number} [duration=1] Seconds taken to travel from the previous waypoint
 *   to this one. Ignored for the first waypoint, which is the starting pose.
 * @property {(t: number) => number} [timingFunction] Easing applied on the way to this
 *   waypoint; maps 0..1 to 0..1. Defaults to linear.
 * @property {() => void} [onStart] Called when the animation reaches this waypoint.
 * @property {() => void} [onEnd] Called when the animation moves on from this waypoint
 *   (for the last waypoint, when the animation finishes).
 */

/**
 * @typedef {Object} Waypoint
 * @property {THREE.Vector3} position
 * @property {THREE.Euler} rotation
 * @property {THREE.Vector3} scale
 * @property {number} duration
 * @property {(t: number) => number} timingFunction
 * @property {(() => void)|null} onStart
 * @property {(() => void)|null} onEnd
 */

/**
 * Animates an object's transform through a sequence of waypoints, interpolating
 * position and scale linearly and rotation spherically between them.
 *
 * @example
 * const anim = new WaypointAnimation(mesh)
 *     .add({ position: new THREE.Vector3(0, 0, 0) })
 *     .add({ position: new THREE.Vector3(0, 1, 0), duration: 0.5 });
 * // each frame:
 * anim.update(dt);
 */
class WaypointAnimation {
    /** @type {Waypoint[]} */
    #waypoints = [];
    /** Seconds since the animation started. */
    #time = 0;
    #ended = false;
    /** Index of the last waypoint whose onStart has fired (-1 = none yet). */
    #current = -1;

    /**
     * Called once when the animation finishes, after the last waypoint's `onEnd`.
     * @type {(() => void)|undefined}
     */
    onEnded;

    /**
     * @param {THREE.Object3D} object The object to animate. Its `matrixAutoUpdate`
     *   is turned off while the animation drives it.
     * @param {boolean} [ended=false] Start in the finished state, so nothing plays
     *   until {@link WaypointAnimation#start} is called.
     */
    constructor(object, ended = false) {
        this.object = object;
        this.#ended = ended;
    }


    /**
     * Appends a waypoint to the end of the animation.
     * @param {WaypointOptions} [options]
     * @returns {this} The animation, so calls can be chained.
     */
    add(options) {
        let {
            matrix = null,
            rotation = null,
            position = null,
            scale = 1,
            duration = 1,
            onEnd = null,
            onStart = null,
            timingFunction = null,
        } = options || {};

        if (matrix) {
            position = new THREE.Vector3();
            rotation = new THREE.Euler();
            scale = new THREE.Vector3();
            matrix.decompose(position, rotation, scale);
        }

        timingFunction = timingFunction instanceof Function 
            ? timingFunction
            : (t) => t;
         
        position = position instanceof THREE.Vector3 
            ? position : new THREE.Vector3();
        rotation = rotation instanceof THREE.Euler 
            ? rotation : new THREE.Euler();
        scale = scale instanceof THREE.Vector3 
            ? scale : new THREE.Vector3(scale, scale, scale);

        const waypoint = { position, rotation, scale, duration, timingFunction, onEnd, onStart };
        this.#waypoints.push(waypoint);
        return this;
    }

    /**
     * Length of the whole animation in seconds (the sum of every waypoint's
     * duration except the first).
     * @type {number}
     */
    get totalDuration() {
        return this.#waypoints.slice(1).reduce((sum, wp) => sum + wp.duration, 0);
    }


    /**
     * The waypoint the animation is leaving at time `t`, i.e. the start of the
     * segment that `t` falls in. Before the start this is the first waypoint;
     * after the end it is the last.
     * @param {number} t Time in seconds from the start of the animation.
     * @returns {Waypoint|null} `null` if there are no waypoints.
     */
    getWaypointAt(t) {
        let waypoint = null;
        if (this.#waypoints.length > 0) {
            if (this.#waypoints.length === 1 || t < 0) {
                waypoint = this.#waypoints[0];
            } else {
                let durations = this.#waypoints.slice(1).map(wp => wp.duration);
                let cumlativeDurations = durations.map((d, i) => durations.slice(0, i + 1).reduce((a, b) => a + b, 0));
                if (t > cumlativeDurations[cumlativeDurations.length - 1]) return this.#waypoints[this.#waypoints.length - 1];
                let i = cumlativeDurations.findIndex(cd => t < cd);
                waypoint = this.#waypoints[i];
            }
        }
        return waypoint;
    }

    /**
     * The interpolated transform at time `t`. Times before the start or after
     * the end are clamped to the first or last waypoint.
     * @param {number} t Time in seconds from the start of the animation.
     * @returns {THREE.Matrix4} A new matrix (identity if there are no waypoints).
     */
    getMatrixAt(t) {
        if (this.#waypoints.length === 0) return new THREE.Matrix4();
        else if (this.#waypoints.length === 1 || t < 0) {
            const wp = this.#waypoints[0];
            const m = new THREE.Matrix4();
            m.makeRotationFromEuler(wp.rotation);
            m.setPosition(wp.position);
            m.scale(wp.scale);
            return m;
        } else {
            let durations = this.#waypoints.slice(1).map(wp => wp.duration);
            let cumlativeDurations = durations.map((d, i) => durations.slice(0, i + 1).reduce((a, b) => a + b, 0));
            if (t >= cumlativeDurations[cumlativeDurations.length - 1]) {
                const wp = this.#waypoints[this.#waypoints.length - 1];
                const m = new THREE.Matrix4();
                m.makeRotationFromEuler(wp.rotation);
                m.setPosition(wp.position);
                m.scale(wp.scale);
                return m;
            } else {
                let i = cumlativeDurations.findIndex(cd => t < cd);
                const wp0 = this.#waypoints[i];
                const wp1 = this.#waypoints[i + 1];
                const t0 = i === 0 ? 0 : cumlativeDurations[i - 1];
                const localT = (t - t0) / wp1.duration;

                const easedT = wp1.timingFunction(localT);

                const position = new THREE.Vector3().lerpVectors(wp0.position, wp1.position, easedT);
                const rotation = new THREE.Euler().setFromQuaternion(
                    new THREE.Quaternion().slerpQuaternions(
                        new THREE.Quaternion().setFromEuler(wp0.rotation),
                        new THREE.Quaternion().setFromEuler(wp1.rotation),
                        easedT
                    )
                );
                const scale = new THREE.Vector3().lerpVectors(wp0.scale, wp1.scale, easedT);
                const m = new THREE.Matrix4();
                m.makeRotationFromEuler(rotation);
                m.setPosition(position);
                m.scale(scale);
                return m;
            }
        }
    }

    /**
     * Sets the object's transform to the pose at time `t`, without advancing the
     * animation or firing any callbacks.
     * @param {number} t Time in seconds from the start of the animation.
     */
    moveTo(t) {
        this.object.matrixAutoUpdate = false;
        this.object.matrix.copy(this.getMatrixAt(t));
    }

    /**
     * Index of the last waypoint reached at time `t` (waypoint 0 is reached at t = 0).
     * @param {number} t Time in seconds from the start of the animation.
     * @returns {number}
     */
    #reachedIndexAt(t) {
        let arrival = 0;
        let index = 0;
        for (let i = 1; i < this.#waypoints.length; i++) {
            arrival += this.#waypoints[i].duration;
            if (t >= arrival) index = i;
            else break;
        }
        return index;
    }

    /**
     * Advances the animation by `dt` seconds, moves the object, and fires the
     * callbacks of every waypoint passed since the last update, even if a long
     * frame skipped over some. Does nothing once the animation has ended.
     *
     * Each waypoint's `onStart` fires when it is reached and its `onEnd` when the
     * animation moves on from it (for the last waypoint, when the animation
     * finishes, just before {@link WaypointAnimation#onEnded}).
     * @param {number} dt Seconds since the last update.
     */
    update(dt) {
        if (this.#ended || this.#waypoints.length === 0) return;

        this.#time += dt;

        // Walk through every waypoint reached since the last update, so a long
        // frame that skips over one still fires its callbacks.
        const reached = this.#reachedIndexAt(this.#time);
        while (this.#current < reached) {
            this.#waypoints[this.#current]?.onEnd?.();
            this.#current++;
            this.#waypoints[this.#current].onStart?.();
        }

        this.moveTo(this.#time);

        if (this.#time >= this.totalDuration) {
            this.#ended = true;
            this.#waypoints[this.#current]?.onEnd?.();
            this.onEnded?.();
        }
    }

    /** Restarts the animation from the first waypoint (also replays a finished one). */
    start() {
        this.#time = 0;
        this.#current = -1;
        this.#ended = false;
    }

}

export {WaypointAnimation}