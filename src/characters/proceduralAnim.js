// ---------------------------------------------------------------------------
// proceduralAnim.js - moves a character that was rigged by autoRig.js.
//
// There are no animation files. Every frame the pose is worked out from a few
// numbers (how fast the character moves, where the ground is):
//
//   * WALK and RUN: a step cycle with the four phases contact - down - passing -
//     up. The heel lands first and the foot rolls onto the toes; the hips turn
//     and tilt, the spine turns the other way, the arms swing opposite to the
//     legs with the elbows a little late, the head stays level.
//   * FEET are placed with "IK": a foot that stands on the ground stays exactly
//     where it is in the world (no sliding) while the body moves over it. Feet
//     follow curbs and slopes, knees point where the foot points, and the body
//     sinks a little when the legs are far apart.
//   * IDLE: breathing, shifting the weight from foot to foot, slow looks around.
//   * DRIVING: sitting, hands on the steering wheel (they turn with it).
//   * SWIMMING (deep water): treading water when still (upright, the head out, the hands sculling), a front
//     crawl with the head up when moving (flat body that rolls, arms over the water, a fast small kick).
//   * STORY POSES: asleep on one side, fallen on the back, sitting on the edge
//     of a bed or in a car seat, arms crossed, hands on the hips, holding,
//     carrying, looking at a phone, aiming. Hands and feet are put ON things
//     (the bed, the ground, the thighs, the hips) with the same arm and leg
//     solver, and the body rests on the surface by its own measured shape - so
//     nothing floats in the air.
//   * TEST POSES for the rig test screen.
//
// JOINT LIMITS: every angle is clamped to what a human joint can do (LIMITS
// below). Elbows and knees only bend one way. Bones are only turned (and the
// small helper bones moved a few millimeters) - never stretched or scaled.
//
// Directions inside the character: +Y up, +Z forward, +X the character's left.
// ---------------------------------------------------------------------------

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const frac = (v) => v - Math.floor(v);
const TAU = Math.PI * 2;

// What a human joint can do, in degrees.
export const LIMITS = {
  elbow: [0, 150],            // bends one way only
  knee: [0, 140],             // bends backward only
  hipForward: [-30, 120],     // thigh back .. thigh up in front
  hipSide: [-20, 45],
  shoulderForward: [-60, 170],
  shoulderSide: [-15, 160],
  wrist: [-70, 80],
  ankle: [-20, 40],           // toes up .. toes down
  spine: [-25, 25],           // per spine bone
  neck: [-40, 40],
  head: [-50, 50],
  finger: [0, 90],
};
const lim = (name, deg) => clamp(deg, LIMITS[name][0], LIMITS[name][1]);

// ---------------------------------------------------------------------------
// WALKING STYLES. Nobody walks exactly like anybody else. A style changes a few numbers of the walk (and of the
// way the character stands); running is about the same for everybody. Made from watching game footage of walk
// styles (normal, femme, gangster, posh, tough guy, a soldier in gear) and real people.
//   stride    step length (x normal; a longer step is also a slower one)   width   feet apart while walking (x)
//   stance    feet apart while standing (x)          toeOut  feet turned out (degrees)
//   lift      how high a foot goes (x)               heel    toes up when the heel lands (x)
//   hipYaw    the hips turning with the legs (x)     hipDrop the hip of the swinging leg dropping (x)
//   sway      the body over the standing foot, side to side (x)          bounce  up and down at each step (x)
//   crouch    knees a little bent: the body lower (meters)
//   lean      the body forward (+) / back (-), degrees        chest  chest out (+) / round back (-), degrees
//   chin      head up (+) / down (-), degrees                 shoulders  the shoulders turning against the hips (x)
//   roll      the shoulders rocking side to side at each step (degrees)  shrug  shoulders pulled up (degrees)
//   arm       how far the arms swing (x)                      out    arms held away from the body (degrees)
//   elbow     elbows bent more (+) / straighter (-), degrees  wrist  hands turned out at the wrist (degrees)
//   fist      fingers closed more (+) / more open (-), degrees
//   lopsided  the right arm swings more than the left (0..1)
const WALK_BASE = { stride: 1, width: 1, stance: 1, toeOut: 3, lift: 1, heel: 1, hipYaw: 1, hipDrop: 1, sway: 1, bounce: 1, crouch: 0,
  lean: 0, chest: 0, chin: 0, shoulders: 1, roll: 0, shrug: 0, arm: 1, out: 0, elbow: 0, wrist: 0, fist: 0, lopsided: 0 };
export const WALK_STYLES = {
  // plain and natural: relaxed arms, a quiet head, the shoulders turning a little against the hips
  normal: {},
  // sure of himself: a slightly longer step, chest up, a bit more shoulder
  confident: { stride: 1.04, toeOut: 5, hipYaw: 1.05, bounce: 1.1, lean: -0.6, chest: 2, chin: 1.5, shoulders: 1.2, roll: 0.8, arm: 1.06, out: 2, elbow: 2, stance: 1.12 },
  // feet placed almost on one line, the hips swinging, arms close with a little turn of the hands
  femme: { stride: 0.9, width: 0.42, stance: 0.62, toeOut: 2, lift: 0.92, heel: 0.9, hipYaw: 1.45, hipDrop: 2.1, sway: 1.7, bounce: 1.05, lean: -1, chest: 2.5, chin: 2, shoulders: 0.75, arm: 0.72, elbow: 13, wrist: 12, fist: -8 },
  // quick and decided: short neat steps, a light hip swing, the arms working
  brisk: { stride: 0.97, width: 0.62, stance: 0.72, toeOut: 3, heel: 1.05, hipYaw: 1.2, hipDrop: 1.45, sway: 1.2, bounce: 0.95, lean: 1.5, chest: 2, chin: 1, shoulders: 0.9, arm: 0.92, elbow: 14, wrist: 6 },
  // the gangster roll: a bounce in every step, shoulders rocking, leaning back, arms out, one swings more
  swagger: { stride: 0.96, width: 1.3, stance: 1.38, toeOut: 11, lift: 0.9, heel: 0.8, hipYaw: 1.1, hipDrop: 1.2, sway: 1.65, bounce: 2.3, lean: -3, chest: 1, chin: 3, shoulders: 1.75, roll: 3.6, shrug: 2, arm: 1.15, out: 6, elbow: 10, wrist: 6, fist: 6, lopsided: 0.25 },
  // upright and measured: chest out, chin up, long even steps, stiff straight arms, hardly any sway
  posh: { stride: 1.1, width: 0.85, stance: 0.9, toeOut: 9, lift: 1.15, heel: 1.25, hipYaw: 0.7, hipDrop: 0.6, sway: 0.5, bounce: 0.6, lean: -2.5, chest: 5, chin: 6, shoulders: 0.55, shrug: -1, arm: 0.8, out: 2, elbow: -6, wrist: -4, fist: -6 },
  // posh, but light: narrow steps and a soft hip swing (a doctor, a captain)
  elegant: { stride: 1.02, width: 0.55, stance: 0.62, toeOut: 5, lift: 1.05, heel: 1.15, hipYaw: 1.2, hipDrop: 1.5, sway: 1.1, bounce: 0.7, lean: -1.5, chest: 4, chin: 4, shoulders: 0.6, shrug: -1, arm: 0.66, elbow: 6, wrist: 8, fist: -6 },
  // tough guy: wide steps, big shoulders, arms held out from the body (as if too strong to let them hang), fists
  tough: { stride: 1, width: 1.35, stance: 1.42, toeOut: 7, lift: 0.95, hipDrop: 0.9, sway: 1.3, bounce: 1.2, lean: 3, chest: 1.5, chin: -1.5, shoulders: 1.35, roll: 2, shrug: 3, arm: 0.85, out: 11, elbow: 10, fist: 30, lopsided: 0.15 },
  // a soldier in gear: low and steady, the body leaning into the step, no bounce, short arm swing, hands closed
  soldier: { stride: 0.95, width: 1.25, stance: 1.32, toeOut: 5, lift: 1.1, heel: 1.1, hipYaw: 0.6, hipDrop: 0.5, sway: 0.6, bounce: 0.5, crouch: 0.03, lean: 4, chest: 1, chin: -1, shoulders: 0.6, shrug: 1, arm: 0.55, out: 7, elbow: 20, fist: 28 },
  // heavy and old: short slow steps, a little stooped, the weight rolling from foot to foot
  old: { stride: 0.8, width: 1.25, stance: 1.25, toeOut: 10, lift: 0.7, heel: 0.6, hipYaw: 0.8, hipDrop: 1.3, sway: 1.6, bounce: 0.6, crouch: 0.014, lean: 6, chest: -4, chin: -2, shoulders: 0.7, roll: 1.5, shrug: 2, arm: 0.6, out: 5, elbow: 12, fist: 8, lopsided: 0.1 },
};
export const WALK_STYLE_NAMES = Object.keys(WALK_STYLES);
const walkStyle = (name) => ({ ...WALK_BASE, ...(WALK_STYLES[name] || {}) });

import { createFaceAnimator } from './faceAnim.js';
import { buildSpeech } from './speech.js';
import { planGestures, samplePlan, makeSample, HAND_POSES } from './gesture.js';

export function createAnimator(THREE, rig, opts = {}) {
  const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
  const B = rig.bones, R = rig.rest, names = rig.list.map((b) => b.name);
  const H = rig.height, k = H / 1.8;
  const X_AXIS = new THREE.Vector3(1, 0, 0), Y_AXIS = new THREE.Vector3(0, 1, 0), Z_AXIS = new THREE.Vector3(0, 0, 1);
  const SIDES = [{ tag: 'L', s: 1 }, { tag: 'R', s: -1 }];
  const HANDS_POSES = new Set(['work', 'spanner', 'putDown', 'roof', 'lean', 'give', 'callDesk']);
  const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];

  // ---- numbers of this body ----
  const restHead = (n) => new THREE.Vector3(...R[n].head);
  const thighLen = R.thigh_L.length, shinLen = R.shin_L.length, legLen = thighLen + shinLen;
  const upperLen = R.upperArm_L.length, foreLen = R.foreArm_L.length;
  const hipsRest = restHead('hips');
  const ankleH = R.foot_L.head[1];                               // height of the ankle above the sole
  const ballZ = R.toe_L.head[2] - R.foot_L.head[2];              // ankle -> ball of the foot (forward)
  const heelZ = Math.min(-0.04 * k, (rig.info.sides[0].heelZ ?? -0.06) - R.foot_L.head[2]);   // ankle -> back of the heel
  const hipW = Math.abs(R.thigh_L.head[0]);
  const footHomeX = (Math.abs(R.foot_L.head[0]) + Math.abs(R.foot_R.head[0])) / 2 * 0.82;     // feet a bit closer than in the A-pose
  const hipInv = R.hips.world.clone().invert();
  // How much higher the hips may stand than in the model's rest pose: many models stand with the knees a little bent
  // in their rest pose (here up to ~17 degrees), which made the whole body look sunk, and when walking the hips sank
  // even further ("lunges"). Standing upright, a person's knee is almost straight: about 5 degrees.
  const standLift = (() => {
    const d5 = Math.sqrt(thighLen * thighLen + shinLen * shinLen + 2 * thighLen * shinLen * Math.cos(5 * DEG));
    const dx = Math.abs(Math.abs(R.thigh_L.head[0]) - footHomeX);
    const now = R.thigh_L.head[1] - ankleH;
    // (+ the small sink the body below always has: a leg near straight bends a lot for a few millimeters down -
    //  7 mm made 17 degrees)
    return clamp(Math.sqrt(Math.max(0, d5 * d5 - dx * dx)) - now + 0.006 * k, 0, 0.06 * k);
  })();

  // ---- the pose we build every frame ----
  const world = {}, pos = {}, target = {}, delta = {}, hasTarget = {}, hasDelta = {};
  for (const n of names) { world[n] = Q(); pos[n] = V(); target[n] = Q(); delta[n] = Q(); }
  const resolvers = {};        // bone name -> function that sets targets when the bone's place is known
  const tq = Q(), tq2 = Q(), tv = V(), tv2 = V(), tv3 = V(), tm = new THREE.Matrix4();

  // a turn (quaternion) from angles around the bone's own axes: x = bend forward, y = twist, z = to the side
  const euler = new THREE.Euler();
  function setDelta(name, x, y = 0, z = 0) { delta[name].setFromEuler(euler.set(x, y, z, 'YXZ')); hasDelta[name] = true; }
  // the turn that makes a bone point along "dir" with its hinge along "hinge"
  const bx = V(), by = V(), bz = V();
  function aim(out, dir, hinge) {
    by.copy(dir).normalize();
    bx.copy(hinge).addScaledVector(by, -hinge.dot(by));
    if (bx.lengthSq() < 1e-8) bx.set(1, 0, 0).addScaledVector(by, -by.x);
    bx.normalize();
    bz.crossVectors(bx, by);
    return out.setFromRotationMatrix(tm.makeBasis(bx, by, bz));
  }
  function setTarget(name, dir, hinge) { aim(target[name], dir, hinge); hasTarget[name] = true; }

  // ---------------------------------------------------------------- arms (angles)
  // flex: arm forward (+) / back (-), side: away from the body, twist, elbow: bend. All in degrees.
  const aDir = V(), aHinge = V(), fDir = V();
  // (the arm as these angles put it, remembered for this frame: a gesture can start from it, see armResolver)
  const fkUp = [V(), V()], fkFore = [V(), V()], fkOn = [false, false];
  function armAngles(q, flex, side, twist, elbow, wrist = 0) {
    const { tag, s } = SIDES[q];
    flex = lim('shoulderForward', flex) * DEG; side = lim('shoulderSide', side) * DEG; elbow = lim('elbow', elbow) * DEG;
    // start hanging straight down, lift to the side, then swing forward
    aDir.set(0, -1, 0).applyAxisAngle(Z_AXIS, s * side).applyAxisAngle(X_AXIS, -flex);
    aHinge.set(-1, 0, 0).applyAxisAngle(Z_AXIS, s * side).applyAxisAngle(X_AXIS, -flex).applyAxisAngle(aDir, -s * twist * DEG);
    setTarget('upperArm_' + tag, aDir, aHinge);
    fDir.copy(aDir).applyAxisAngle(aHinge, elbow);
    setTarget('foreArm_' + tag, fDir, aHinge);
    fkUp[q].copy(aDir); fkFore[q].copy(fDir); fkOn[q] = true;
    // the wrist bends toward the palm (the hand's own z axis)
    setDelta('hand_' + tag, 0, 0, -s * lim('wrist', wrist) * DEG);
  }
  // fingers: curl in degrees (0 = straight .. 90 = fist). They only show on models with separate fingers.
  function fingers(q, curl, thumb = curl * 0.5, spread = 0) {
    const { tag, s } = SIDES[q];
    FINGERS.forEach((f, i) => {
      const c = lim('finger', f === 'thumb' ? thumb : curl * (1 + (i - 2.5) * 0.08)) * DEG;
      for (let j = 1; j <= 3; j++) setDelta(`${f}${j}_${tag}`, f === 'thumb' ? -c * 0.3 : 0, 0, -s * c * (j === 1 ? 0.75 : j === 2 ? 1 : 0.7) - (j === 1 && f !== 'thumb' ? s * spread * (i - 2.5) * 0.04 : 0));
    });
  }

  // ---------------------------------------------------------------- two-bone IK
  // Places the middle joint (knee / elbow) for a limb from "root" to "goal".
  // pole: the direction the middle joint points to. Returns the bend angle in degrees.
  const ikN = V(), ikP = V(), ikMid = V(), ikA = V(), ikB = V();
  function twoBone(root, goal, l1, l2, pole, maxBend, out1, out2) {
    ikN.subVectors(goal, root);
    let d = ikN.length();
    // the joint limit: the limb cannot fold further than maxBend, and cannot stretch past straight
    const dMin = Math.sqrt(l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(maxBend * DEG)), dMax = (l1 + l2) * 0.9995;
    d = clamp(d, dMin, dMax);
    ikN.normalize();
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    ikP.copy(pole).addScaledVector(ikN, -pole.dot(ikN));
    if (ikP.lengthSq() < 1e-8) ikP.set(0, 0, 1);
    ikP.normalize();
    ikMid.copy(root).addScaledVector(ikN, a).addScaledVector(ikP, h);
    out1.subVectors(ikMid, root).normalize();
    ikB.copy(root).addScaledVector(ikN, d);            // where the end really is (after the limits)
    out2.subVectors(ikB, ikMid).normalize();
    return Math.acos(clamp(out1.dot(out2), -1, 1)) / DEG;
  }

  // ---------------------------------------------------------------- legs (IK)
  // foot[q]: where the ankle should be, in character space, and how the foot is turned
  //   lying: the body lies on its back (the knee points up, the toes point up)
  //   pole + loose: the knee points along "pole", the foot simply follows the shin (a body curled up on its side)
  const foot = SIDES.map(({ s }) => ({ ankle: new THREE.Vector3(s * footHomeX, ankleH, R.foot_L.head[2]), yaw: 0, pitch: 0, toe: 0, knee: 0, lying: false, loose: false, pole: new THREE.Vector3() }));
  const thighD = V(), shinD = V(), hingeL = V(), poleL = V(), footQ = Q();
  let legIK = true;      // false: the legs are posed by hand (a character lying on the ground)
  function legResolver(q) {
    const { tag, s } = SIDES[q];
    return (hip) => {
      if (!legIK) return;
      const F = foot[q];
      // the knee points where the foot points (a little outward, like real legs). Lying on the back: it points up.
      if (F.loose) poleL.copy(F.pole);
      else if (F.lying) poleL.set(s * 0.22, 1, 0);
      else poleL.set(Math.sin(F.yaw + s * 0.07), 0, Math.cos(F.yaw + s * 0.07));
      F.knee = twoBone(hip, F.ankle, thighLen, shinLen, poleL, LIMITS.knee[1], thighD, shinD);
      hingeL.crossVectors(thighD, poleL);
      if (hingeL.lengthSq() < 1e-6) hingeL.set(-1, 0, 0);
      setTarget('thigh_' + tag, thighD, hingeL);
      setTarget('shin_' + tag, shinD, hingeL);
      if (F.loose) { setDelta('foot_' + tag, F.pitch, 0, 0); return; }
      // the foot: its rest direction, turned by yaw and pitch (pitch + = toes down). The ankle has limits too.
      const shinPitch = Math.atan2(shinD.z, -shinD.y);                       // how far the shin leans forward (+) or back (-)
      const pitch = F.lying ? F.pitch : clamp(F.pitch, (LIMITS.ankle[0] * DEG) - shinPitch, (LIMITS.ankle[1] * DEG) - shinPitch);
      footQ.setFromAxisAngle(Y_AXIS, F.yaw).multiply(tq.setFromAxisAngle(X_AXIS, pitch));
      if (F.lying) footQ.premultiply(bodyQ);                                 // (the foot lies down with the body)
      target['foot_' + tag].copy(footQ).multiply(R['foot_' + tag].world);
      hasTarget['foot_' + tag] = true;
      setDelta('toe_' + tag, -F.toe, 0, 0);
    };
  }
  resolvers.thigh_L = legResolver(0); resolvers.thigh_R = legResolver(1);

  // ---------------------------------------------------------------- hands on something (IK), used when driving
  // (mix: 1 = the hand goes to p; less = only that part of the way from where the arm hangs - a gesture coming up)
  const hand = [{ on: false, p: V(), dir: V(), pole: V(), hasPole: false, mix: 1 }, { on: false, p: V(), dir: V(), pole: V(), hasPole: false, mix: 1 }];
  const upD = V(), foD = V(), hingeA = V(), poleA = V(), mixGoal = V();
  function armResolver(q) {
    const { tag, s } = SIDES[q];
    return (shoulder) => {
      if (!hand[q].on) return;
      if (hand[q].hasPole) poleA.copy(hand[q].pole); else poleA.set(s * 0.55, -0.8, -0.25);   // elbows point down and a little out
      let goal = hand[q].p;
      if (hand[q].mix < 1 && fkOn[q]) {
        // the hand of the hanging arm (the same angles give the same arm), and on from it toward the gesture
        mixGoal.copy(shoulder).addScaledVector(fkUp[q], upperLen).addScaledVector(fkFore[q], foreLen + 0.03 * k).lerp(hand[q].p, hand[q].mix);
        poleA.lerpVectors(fkUp[q], poleA, hand[q].mix);
        goal = mixGoal;
      }
      twoBone(shoulder, goal, upperLen, foreLen + 0.03 * k, poleA, LIMITS.elbow[1], upD, foD);
      hingeA.crossVectors(upD, foD);
      if (hingeA.lengthSq() < 1e-6) hingeA.set(-1, 0, 0);
      setTarget('upperArm_' + tag, upD, hingeA);
      setTarget('foreArm_' + tag, foD, hingeA);
    };
  }
  resolvers.upperArm_L = armResolver(0); resolvers.upperArm_R = armResolver(1);
  // A HAND TURNED TO A DIRECTION OF THE BODY (the palm flat on the chest for "I"), mixed by a weight with how it
  // follows the forearm. (Turning the hand bone alone cannot do this one: the forearm comes up at many angles.)
  const handAimOn = [false, false], handAimW = [0, 0], handAimF = [V(), V()], handAimP = [V(), V()];
  const haA = Q(), haB = Q(), haH = V();
  function handResolver(q) {
    const { tag, s } = SIDES[q], name = 'hand_' + tag, par = R[name] && R[name].parent;
    return () => {
      if (!handAimOn[q] || !par) return;
      haA.copy(world[par]).multiply(R[name].quaternion);
      if (hasDelta[name]) haA.multiply(delta[name]);
      haH.copy(handAimP[q]).multiplyScalar(s);            // (the palm is on the +x side of a left hand, the -x side of a right one)
      aim(haB, handAimF[q], haH);
      target[name].slerpQuaternions(haA, haB, handAimW[q]); hasTarget[name] = true;
    };
  }
  resolvers.hand_L = handResolver(0); resolvers.hand_R = handResolver(1);

  // ---------------------------------------------------------------- write the pose into the bones
  const hipsPos = V(), bodyQ = Q();     // where the hips are and how the whole body is turned (character space)
  const snapshot = {}, snapPos = V();
  let blendT = 1, blendLen = 0.2;       // cross-fade after a change of mode
  for (const n of names) snapshot[n] = Q();
  const y0 = V(), y1 = V(), swing = Q(), ident = Q();
  function apply() {
    for (const n of names) {
      const bone = B[n], r = R[n];
      if (r.helper) continue;
      const p = r.parent;
      if (!p) { pos[n].copy(hipsPos); world[n].copy(bodyQ).multiply(r.world); bone.quaternion.copy(world[n]); bone.position.copy(hipsPos); continue; }
      pos[n].copy(r.position).applyQuaternion(world[p]).add(pos[p]);
      if (resolvers[n]) resolvers[n](pos[n]);
      if (hasTarget[n]) { world[n].copy(target[n]); bone.quaternion.copy(world[p]).invert().multiply(world[n]); }
      else {
        bone.quaternion.copy(r.quaternion);
        if (hasDelta[n]) bone.quaternion.multiply(delta[n]);
        world[n].copy(world[p]).multiply(bone.quaternion);
      }
    }
    // cross-fade from the pose before the last change of mode
    if (blendT < 1) {
      const t = smooth(blendT);
      for (const n of names) if (!R[n].helper) B[n].quaternion.slerpQuaternions(snapshot[n], B[n].quaternion, t);
      B.hips.position.lerpVectors(snapPos, B.hips.position, t);
    }
    // ---- helper bones ----
    for (const n of names) {
      const r = R[n], bone = B[n];
      if (r.helper === 'half') {
        // turns half as far as the limb next to it, and moves a few millimeters to the outside of the bend
        const of = B[r.of], ro = R[r.of];
        y0.set(0, 1, 0).applyQuaternion(ro.quaternion); y1.set(0, 1, 0).applyQuaternion(of.quaternion);
        swing.setFromUnitVectors(y0, y1);
        const ang = Math.acos(clamp(y0.dot(y1), -1, 1));
        bone.quaternion.copy(ident).slerp(swing, 0.5).multiply(r.quaternion);
        bone.position.copy(r.position);
        if (ang > 1e-3) bone.position.add(tv.subVectors(y0, y1).normalize().multiplyScalar(r.gain * r.radius * Math.sin(ang / 2) ** 2));
      } else if (r.helper === 'untwist') {
        // sits at the shoulder: it takes back most of the upper arm's twist, so the shoulder skin does not wring
        const par = B[r.parent], rp = R[r.parent];
        tq.copy(rp.quaternion).invert().multiply(par.quaternion);          // how the upper arm is turned from its rest
        const tw = Math.atan2(tq.y, tq.w) * 2;                             // the part of that around its own length
        bone.quaternion.setFromAxisAngle(Y_AXIS, -tw * 0.8);
      } else if (r.helper === 'twist') {
        // sits toward the wrist: it takes half of the hand's twist
        const tag = n.slice(-1), hb = B['hand_' + tag], rh = R['hand_' + tag];
        tq.copy(rh.quaternion).invert().multiply(hb.quaternion);
        bone.quaternion.setFromAxisAngle(Y_AXIS, Math.atan2(tq.y, tq.w));  // (half of 2 * atan2)
      }
    }
    for (const n of names) { hasTarget[n] = false; hasDelta[n] = false; }
    hand[0].on = hand[1].on = false; hand[0].hasPole = hand[1].hasPole = false; hand[0].mix = hand[1].mix = 1; fkOn[0] = fkOn[1] = false;
    handAimOn[0] = handAimOn[1] = false;
    foot[0].lying = foot[1].lying = false; foot[0].loose = foot[1].loose = false;
  }
  function startBlend(seconds = 0.2) {
    for (const n of names) snapshot[n].copy(B[n].quaternion);
    snapPos.copy(B.hips.position);
    blendT = 0; blendLen = seconds;
  }

  // ---------------------------------------------------------------- the step machine (feet that do not slide)
  // Every foot is either PLANTED at a fixed place in the world, or in the air on
  // its way to the next place. Places are stored in world coordinates.
  const step = SIDES.map(({ s }) => ({ planted: true, wx: 0, wz: 0, wy: 0, yaw: 0, fx: 0, fz: 0, fy: 0, fyaw: 0, t: 1, dur: 0.3, lift: 0, off: s > 0 ? 0 : 0.5, first: true, strikeT: 9, phase: 0 }));
  const st = { x: 0, z: 0, heading: 0, y: 0, ground: null, phase: 0, speed: 0, time: 0, bob: 0, drop: 0, lean: 0, moving: 0, run: 0, crouch: 0, lookHold: false };
  let vx = 0, vz = 0;       // virtual position, for walking on the spot (test screen)
  // the WALKING STYLE: G = the numbers in use; they glide to the chosen style's numbers (Gt) in about half a second
  const G = walkStyle('normal'), Gt = walkStyle('normal');
  let styleName = 'normal', styleSet = false;
  function styleStep(dt) { const a = 1 - Math.exp(-5 * dt); for (const key in Gt) G[key] += (Gt[key] - G[key]) * a; }
  const toWorld = (lx, lz, out) => { const c = Math.cos(st.heading), sn = Math.sin(st.heading); out.x = st.x + lx * c + lz * sn; out.z = st.z - lx * sn + lz * c; return out; };
  const toLocal = (wx, wz, out) => { const c = Math.cos(st.heading), sn = Math.sin(st.heading), dx = wx - st.x, dz = wz - st.z; out.x = dx * c - dz * sn; out.z = dx * sn + dz * c; return out; };
  // (no ground function: the character stands on a flat floor at its own height - a room, a roof, the highway)
  const groundAt = (wx, wz) => (st.ground ? st.ground(wx, wz) : st.y);
  const w2 = { x: 0, z: 0 }, l2 = { x: 0, z: 0 };

  function locomotion(dt, speed, turn) {
    const moving = smooth((Math.abs(speed) - 0.12) / 0.5), run = smooth((speed - 2.3) / 2.2);
    st.moving = lerp(st.moving, moving, 1 - Math.exp(-10 * dt)); st.run = lerp(st.run, run, 1 - Math.exp(-8 * dt));
    // how long a step is and how long a foot stays on the ground
    // (a walker takes about two steps a second; a runner's step is long but quick - the foot is on the ground only
    //  a short time. Crouching: short careful steps.)
    const stepLen = (0.38 + 0.22 * Math.abs(speed)) * (legLen / 0.86) * (speed < 0 ? 0.7 : 1) * lerp(G.stride, 0.94, st.run) * (1 - 0.32 * st.crouch);
    const duty = lerp(lerp(0.62, 0.7, st.crouch), 0.3, st.run);
    const cycleTime = Math.abs(speed) > 0.05 ? (2 * stepLen) / Math.abs(speed) : 1e9;
    if (moving > 0.01) st.phase = frac(st.phase + dt / cycleTime);
    const sign = speed < 0 ? -1 : 1;
    const lateral = lerp(footHomeX * G.width, footHomeX * 0.45, st.run);   // runners put their feet almost on one line

    for (let q = 0; q < 2; q++) {
      const S = step[q], { s } = SIDES[q], p = frac(st.phase + S.off);
      S.phase = p;
      S.strikeT += dt;
      // (the style: feet turned out a little - less when running - and how far apart they stand)
      const turnOut = s * G.toeOut * DEG * (1 - 0.7 * st.run), standX = s * footHomeX * G.stance;
      if (S.first) { toWorld(standX, 0, w2); S.wx = w2.x; S.wz = w2.z; S.wy = groundAt(w2.x, w2.z); S.yaw = st.heading + turnOut; S.first = false; }
      if (moving > 0.05) {
        // ---- walking / running: the phase says when to lift the foot ----
        if (S.planted && p >= duty) { S.planted = false; S.fx = S.wx; S.fz = S.wz; S.fy = S.wy; S.fyaw = S.yaw; S.t = 0; S.gait = true; }
        if (!S.planted && !S.gait) S.gait = true;       // (it was in the middle of a small standing step)
        if (!S.planted && S.gait) {
          const sw = clamp((p - duty) / (1 - duty), 0, 1);
          if (p < duty || sw >= 0.999) { S.planted = true; S.strikeT = 0; S.t = 1; }
          else {
            S.t = sw;
            // where it will land: in front of the hip by half of what the body travels while the foot stands
            const remain = (1 - sw) * (1 - duty) * cycleTime;
            // (walking: the foot lands as far in front of the hip as it leaves behind; running: it lands closer and leaves further back)
            const ahead = sign * duty * stepLen * 2 * lerp(0.5, 0.3, st.run) + speed * remain;
            toWorld(s * lateral, ahead, w2);
            const e = sw * sw * (3 - 2 * sw);
            S.wx = lerp(S.fx, w2.x, e); S.wz = lerp(S.fz, w2.z, e);
            const gy = groundAt(w2.x, w2.z);
            S.wy = lerp(S.fy, gy, e);
            S.yaw = S.fyaw + Math.atan2(Math.sin(st.heading + turnOut - S.fyaw), Math.cos(st.heading + turnOut - S.fyaw)) * e;
            S.lift = Math.sin(Math.PI * Math.pow(sw, 0.8)) * lerp(0.075 * G.lift, 0.2, st.run) * k + Math.max(0, Math.max(S.fy, gy) - S.wy) * Math.sin(Math.PI * sw);
          }
        }
      } else {
        // ---- standing: take a small step when a foot is too far from where it should stand ----
        S.gait = false;
        toWorld(standX, 0, w2);
        if (S.planted) {
          const err = Math.hypot(S.wx - w2.x, S.wz - w2.z), turnErr = Math.abs(Math.atan2(Math.sin(st.heading + turnOut - S.yaw), Math.cos(st.heading + turnOut - S.yaw)));
          if ((err > 0.09 * k || turnErr > 0.5) && step[1 - q].planted && step[1 - q].strikeT > 0.12) { S.planted = false; S.fx = S.wx; S.fz = S.wz; S.fy = S.wy; S.fyaw = S.yaw; S.t = 0; S.dur = 0.26; }
          else S.lift = 0;
        }
        if (!S.planted) {
          S.t = Math.min(1, S.t + dt / S.dur);
          const e = smooth(S.t), gy = groundAt(w2.x, w2.z);
          S.wx = lerp(S.fx, w2.x, e); S.wz = lerp(S.fz, w2.z, e); S.wy = lerp(S.fy, gy, e);
          S.yaw = S.fyaw + Math.atan2(Math.sin(st.heading + turnOut - S.fyaw), Math.cos(st.heading + turnOut - S.fyaw)) * e;
          S.lift = Math.sin(Math.PI * S.t) * 0.045 * k;
          if (S.t >= 1) { S.planted = true; S.strikeT = 0; S.lift = 0; }
        }
      }
      if (S.planted) { S.lift = 0; S.wy = groundAt(S.wx, S.wz); }

      // ---- from the world place to the ankle target in character space ----
      const F = foot[q];
      toLocal(S.wx, S.wz, l2);
      const yawL = Math.atan2(Math.sin(S.yaw - st.heading), Math.cos(S.yaw - st.heading));
      // the ground under the foot: a slope tilts it
      toWorld(l2.x + Math.sin(yawL) * ballZ, l2.z + Math.cos(yawL) * ballZ, w2);
      const gToe = groundAt(w2.x, w2.z);
      toWorld(l2.x + Math.sin(yawL) * heelZ, l2.z + Math.cos(yawL) * heelZ, w2);
      const gHeel = groundAt(w2.x, w2.z);
      let slope = S.planted || S.t > 0.85 ? Math.atan2(gHeel - gToe, ballZ - heelZ) : 0;   // + = toes lower
      slope = clamp(slope, -0.45, 0.45);
      let pitch = slope, heelUp = 0, lift = S.lift, toe = 0;
      if (st.moving > 0.05 && S.gait !== false) {
        const m = st.moving;
        if (S.planted) {
          // CONTACT: the heel lands first with the toes up, then the foot rolls flat (walking only)
          const strike = (1 - smooth(p / (duty * 0.22))) * lerp(18 * G.heel, 4, st.run) * DEG * m * sign;
          // UP / toe-off: late in the stance the heel rises while the ball of the foot stays down
          heelUp = smooth((p - duty * 0.58) / (duty * 0.42)) * lerp(38, 48, st.run) * DEG * m * (sign > 0 ? 1 : 0.3);
          pitch += heelUp - strike;
          toe = heelUp * 0.9;
        } else {
          // in the air: toes down right after toe-off, toes up before the heel lands
          const sw = S.t;
          pitch += (lerp(lerp(34, 46, st.run), -lerp(16 * G.heel, 4, st.run), smooth(sw * 1.25)) * DEG) * m * sign;
          toe = (1 - smooth(sw * 3)) * 0.5;
          // the knee folds in the swing: the heel comes up behind early in it (a walker a little, a runner a lot)
          lift += Math.sin(Math.PI * clamp(sw * 1.5, 0, 1)) * lerp(0.05, 0.16, st.run) * k;
        }
      }
      F.yaw = yawL; F.pitch = pitch; F.toe = toe;
      // ankle place: the sole point, plus the ankle height turned by the pitch around the ball (heel up) or the heel (toes up)
      // where the ankle is: a planted foot turns around the ball (heel up) or around the heel (toes up),
      // so the part that touches the ground stays where it is; a foot in the air just turns around the ankle
      let az = 0, ay = ankleH;
      if (S.planted) {
        const ph2 = pitch - slope, pivot = ph2 > 0 ? ballZ : heelZ;
        az = pivot - pivot * Math.cos(ph2) + ankleH * Math.sin(ph2);
        ay = Math.max(ankleH * 0.6, pivot * Math.sin(ph2) + ankleH * Math.cos(ph2));
      }
      F.ankle.set(l2.x + Math.sin(yawL) * az, S.wy - st.y + lift + ay, l2.z + Math.cos(yawL) * az);
    }
  }

  // ---------------------------------------------------------------- the body above the legs
  const look = { yaw: 0, pitch: 0, tYaw: 0, tPitch: 0, next: 2 }, elbowLag = [12, 12];
  // SPEAKING (faceAnim.js / speech.js): a small nod on a stressed word, the head tilted a little at a question
  let nod = 0, tiltQ = 0;
  function speechHead(dt) {
    nod += ((face ? face.stress : 0) - nod) * (1 - Math.exp(-14 * dt));
    tiltQ += ((face ? face.question : 0) - tiltQ) * (1 - Math.exp(-5 * dt));
    return { pitch: (nod * 3.2 - tiltQ * 1.5) * DEG, roll: tiltQ * 4 * DEG };
  }
  let sway = 0;
  function bodyAndArms(dt, speed) {
    const m = st.moving, r = st.run, t = st.time, ph = st.phase * TAU;
    const sgn = speed < 0 ? -1 : 1;
    // (the walking style counts fully when walking and standing; a runner runs like everybody else)
    const wk = 1 - r;
    // ---- hips: turn with the leading leg, drop on the side of the leg in the air, lean when running ----
    // (phase 0 = the left foot lands in front; turning by a positive angle around 'up' brings the RIGHT hip forward)
    const hipYaw = -Math.cos(ph) * lerp(5 * G.hipYaw, 9, r) * DEG * m * sgn;          // the hip of the leading leg goes forward
    const hipRoll = Math.sin(ph - 0.38) * lerp(3.2 * G.hipDrop, 4.5, r) * DEG * m;    // the hip of the swinging leg drops a little
    const leanF = (lerp(4, 9, r) * m * sgn + st.lean + G.lean * (1 - r * m)) * DEG;
    // ---- idle: breathing and shifting the weight ----
    const breathe = Math.sin(t * 1.45) * (1 - m * 0.6), idle = 1 - m;
    sway = Math.sin(t * 0.43) * 0.6 + Math.sin(t * 0.171 + 1.3) * 0.4;
    // (speaking or listening: the weight goes onto one foot - the hips over it, that hip a little higher)
    const gShift = gBody.shift * idle, gRoll = gShift * 1.8 * DEG;
    const shift = sway * 0.022 * k * idle + gShift * 0.03 * k;
    bodyQ.setFromEuler(euler.set(leanF, hipYaw, hipRoll + sway * 1.6 * DEG * idle + gRoll, 'YXZ'));
    // ---- hips height: as high as the legs allow (so the body sinks when the feet are far apart) ----
    const lateralSway = Math.sin(ph - 0.38) * lerp(0.018 * G.sway, 0.008, r) * k * m;          // over the standing foot
    // (a little up at each step, when the standing leg is straight under the body - more for a bouncy walk)
    // (highest when the standing leg passes under the body, lowest when both feet are down: twice in a cycle)
    const stepBob = (0.5 - 0.5 * Math.cos(2 * ph)) * 0.016 * G.bounce * k * m * wk;
    const nominal = hipsRest.y + standLift * (1 - st.crouch) - (0.004 + 0.038 * r) * k * m - 0.006 * k + breathe * 0.0025 * k - G.crouch * k * wk + stepBob;
    let y = nominal + st.bob;
    hipsPos.set(lateralSway + shift, y, hipsRest.z + lerp(0, 0.03, r) * k * m * sgn);
    // (how far a leg may stretch: to about 4 degrees of knee bend. 0.992 of the length looked safe, but a leg that is
    //  almost straight bends a lot for a small shortening - 0.992 kept every knee bent by ~15 degrees)
    const reach = Math.sqrt(thighLen * thighLen + shinLen * shinLen + 2 * thighLen * shinLen * Math.cos(4 * DEG));
    for (let q = 0; q < 2; q++) {
      tv.copy(restHead('thigh_' + SIDES[q].tag)).sub(hipsRest).applyQuaternion(bodyQ);     // hip joint relative to the hips bone
      const a = foot[q].ankle, dx = hipsPos.x + tv.x - a.x, dz = hipsPos.z + tv.z - a.z, flat = Math.min(reach * 0.98, Math.hypot(dx, dz));
      // a planted foot holds the body down; a foot in the air does not (it would pull the body up and down)
      if (step[q].planted || step[q].t > 0.8 || step[q].t < 0.12) y = Math.min(y, a.y + Math.sqrt(reach * reach - flat * flat) - tv.y);
    }
    // (soft, so the height does not jump from frame to frame)
    // (but never more than a few centimeters: a real walker's hips go up and down about 4 cm. Below that the legs stay
    //  straighter and the heel of the back foot comes up instead - the body does not sink into a lunge)
    st.drop += (Math.max(-lerp(0.035, 0.05, r) * k, Math.min(0, y - (nominal + st.bob))) - st.drop) * (1 - Math.exp(-22 * dt));
    hipsPos.y = nominal + st.bob + st.drop;
    // running: a short flight between the steps lifts the body
    st.bob = Math.max(0, Math.cos(ph * 2 - 5.4)) * 0.035 * k * r * m;

    // ---- spine: turns against the hips, so the shoulders swing opposite to them; breathing in the chest ----
    const counter = -hipYaw * 1.55 * lerp(G.shoulders, 1, r);
    const spineBend = (v) => lim('spine', v / DEG) * DEG;
    // (the style: chest out or a round back; the shoulders rocking side to side at each step)
    const chestOut = G.chest * DEG * wk, rock = Math.sin(ph - 0.38) * G.roll * DEG * m * wk;
    setDelta('spine', spineBend(-leanF * 0.25 + breathe * 0.2 * DEG), spineBend(counter * 0.3), spineBend(-hipRoll * 0.5 - sway * 0.9 * DEG * idle - gRoll * 0.6));
    setDelta('spine1', spineBend(-leanF * 0.2 - breathe * 0.7 * DEG - chestOut * 0.45), spineBend(counter * 0.35), spineBend(-hipRoll * 0.4 - sway * 0.5 * DEG * idle - rock * 0.4 - gRoll * 0.4));
    setDelta('chest', spineBend(-breathe * 0.9 * DEG - chestOut * 0.55), spineBend(counter * 0.35), spineBend(-hipRoll * 0.1 - rock * 0.6));
    // ---- head: stays level and looks where the body goes; when idle it looks around slowly ----
    look.next -= dt;
    if (look.next <= 0 && !st.lookHold) { look.next = 2.5 + Math.random() * 4; look.tYaw = (Math.random() - 0.5) * 50 * DEG * idle; look.tPitch = (Math.random() - 0.4) * 12 * DEG * idle; }
    if (m > 0.3 && !lookAt) { look.tYaw = 0; look.tPitch = 0; }
    // (speaking, a person looks ahead at the one they talk to - not around; after the line the eyes wander again)
    if (!lookAt && face && face.speaking) { look.tYaw = 0; look.tPitch = 0; look.next = Math.max(look.next, 1.2); }
    if (st.lookHold && !lookAt) { look.tYaw = 0; look.tPitch = 0; }
    if (lookAt) { look.tYaw = clamp(lookAt.yaw, -60 * DEG, 60 * DEG); look.tPitch = clamp(lookAt.pitch || 0, -0.5, 0.5); look.next = 1; }     // the story says where to look
    const quick = lookAt ? 5 : 1.6;
    look.yaw += (look.tYaw - look.yaw) * (1 - Math.exp(-quick * dt)); look.pitch += (look.tPitch - look.pitch) * (1 - Math.exp(-quick * dt));
    const sh = speechHead(dt);
    const chestYaw = hipYaw + counter, headYaw = -chestYaw + look.yaw, headPitch = -leanF * 0.55 + look.pitch + breathe * 0.2 * DEG - G.chin * DEG * wk + chestOut * 0.5 + sh.pitch;
    setDelta('neck', lim('neck', headPitch * 0.4 / DEG) * DEG, lim('neck', headYaw * 0.45 / DEG) * DEG, hipRoll * 0.15 + sh.roll * 0.4);
    setDelta('head', lim('head', headPitch * 0.6 / DEG) * DEG, lim('head', headYaw * 0.55 / DEG) * DEG, hipRoll * 0.15 + sh.roll * 0.6);

    // ---- arms: swing opposite to the leg of the same side; the elbow follows a little later ----
    for (let q = 0; q < 2; q++) {
      const { tag, s } = SIDES[q];
      const a = ph + (q === 0 ? Math.PI : 0);                               // left arm is forward when the right leg is
      const sw = Math.cos(a) * sgn, late = Math.cos(a - 0.5) * sgn;         // (the forearm is 0.5 rad late: overlap)
      // (the style: how far this arm swings - a lopsided walk swings the right arm more)
      const armK = G.arm * (1 + (q === 1 ? G.lopsided : -0.5 * G.lopsided));
      const flexWalk = 5 + (sw * 27 + (sw < 0 ? sw * 6 : 0)) * armK, flexRun = 4 + sw * 46;
      const elbowWalk = 20 + G.elbow + (Math.max(0, late) * 26 + Math.max(0, -late) * 5) * Math.min(1.3, armK), elbowRun = 90 + late * 18;
      const flex = lerp(lerp(2, flexWalk, m), flexRun, r) + breathe * 0.6 * idle;
      // (never closer to the body than the plain walk: the hands would go into the hips)
      const side = lerp(lerp(9, 8, m), 11, r) + Math.max(0, G.out) * wk + breathe * 0.5 * idle + Math.max(0, -s * sway) * 1.2 * idle;
      const want = lerp(lerp(10 + G.elbow * 0.6 + Math.sin(t * 0.7 + q * 2) * 2 * idle, elbowWalk, m), elbowRun, r);
      elbowLag[q] += (want - elbowLag[q]) * (1 - Math.exp(-18 * dt));
      armAngles(q, flex, side, lerp(8, 0, m), Math.max(0, elbowLag[q]), lerp(6 + G.wrist, 10, r));
      // shoulders: rise a little when breathing in, and swing with the arm (pulled up a little in some styles)
      setDelta('clavicle_' + tag, -sw * 2.5 * DEG * m, 0, s * (breathe * 1.3 + 1 + G.shrug * wk) * DEG * (1 - r * 0.5));
      // fingers: relaxed curl, a bit more when running, tiny movements when idle (fists in some styles)
      fingers(q, Math.max(0, lerp(26 + G.fist, 52, r) + Math.sin(t * 0.9 + q * 1.7) * 3 * idle + Math.sin(t * 2.3 + q) * 1.2 * idle), lerp(16 + G.fist * 0.4, 30, r), 1);
    }
  }

  // ---------------------------------------------------------------- driving: sitting, hands on the wheel
  // drive: { steer (-1..1), wheel: [x, y, z] its middle in character space, radius, tilt (radians) }
  let drive = null;
  function drivingPose(dt) {
    const d = drive || {}, t = st.time;
    if (d.bike) { ridingPose(d.bike, clamp(d.steer || 0, -1, 1), t); return; }
    const steer = clamp(d.steer || 0, -1, 1);
    bodyQ.setFromEuler(euler.set(-10 * DEG, 0, -steer * 2 * DEG, 'YXZ'));          // leaning back into the seat
    // the hips sit where the seat is: the caller puts the character's root on the seat cushion
    const seatY = 0.1 * k;
    hipsPos.set(0, seatY + (hipsRest.y - R.thigh_L.head[1]), 0);
    setDelta('spine', 6 * DEG, 0, 0); setDelta('spine1', 5 * DEG, -steer * 3 * DEG, 0); setDelta('chest', 3 * DEG + Math.sin(t * 1.4) * 0.5 * DEG, -steer * 3 * DEG, 0);
    { const sh = speechHead(dt); setDelta('neck', -2 * DEG + sh.pitch * 0.4, steer * 6 * DEG, sh.roll * 0.4); setDelta('head', -2 * DEG + sh.pitch * 0.6, steer * 8 * DEG, sh.roll * 0.6); }
    // legs: thighs forward, knees bent, feet on the pedals
    for (let q = 0; q < 2; q++) {
      const { s } = SIDES[q], F = foot[q];
      F.ankle.set(s * hipW * 1.15, seatY - 0.13 * k + ankleH * 0.3 + (q === 1 ? 0.012 * k : 0), thighLen * 0.93 + shinLen * 0.52);
      F.yaw = s * 0.12; F.pitch = -0.25; F.toe = 0;
    }
    // hands on the rim of the wheel; they turn with it (not too far, so the arms do not cross)
    const c = d.wheel || [0.0, seatY + 0.52 * k, 0.42 * k], rad = (d.radius || 0.17) * 0.96, tilt = d.tilt ?? 0.38, a = clamp(-steer * 1.15, -1.3, 1.3);
    for (let q = 0; q < 2; q++) {
      const { s } = SIDES[q];
      const ang = (s > 0 ? Math.PI - 0.32 : 0.32) + a;                              // "10 past 10": left hand at the left, right hand at the right
      const ux = -Math.cos(ang), uy = Math.sin(ang);                                 // on the wheel: across (+ = the character's left) and up
      hand[q].on = true;
      hand[q].p.set(c[0] + ux * rad, c[1] + uy * rad * Math.cos(tilt), c[2] + uy * rad * Math.sin(tilt) - 0.02 * k);   // (the top of the wheel is further away than the bottom)
      setDelta('hand_' + SIDES[q].tag, 0, 0, s * 12 * DEG);
      fingers(q, 68, 42, 0);                                                         // gripping the wheel, thumb around it
      setDelta('clavicle_' + SIDES[q].tag, -6 * DEG, 0, 0);
    }
  }

  // ---------------------------------------------------------------- riding a sports bike
  // b: { grip: [x, y, z] the left grip, peg: [x, y, z] the left footpeg (character space; the right ones are
  // mirrored), turn: how far the handlebars are turned (radians, + = to the left) }
  // The body leans forward over the tank, the head comes up to look down the road, the knees hold the tank,
  // the feet stand on the pegs and the hands hold the grips (they go with the bars when you steer).
  function ridingPose(b, steer, t) {
    bodyQ.setFromEuler(euler.set(16 * DEG, 0, -steer * 3 * DEG, 'YXZ'));
    const seatY = 0.1 * k;
    hipsPos.set(0, seatY + (hipsRest.y - R.thigh_L.head[1]), 0);
    setDelta('spine', 9 * DEG, 0, 0); setDelta('spine1', 7 * DEG, -steer * 3 * DEG, 0); setDelta('chest', 4 * DEG + Math.sin(t * 1.4) * 0.4 * DEG, -steer * 3 * DEG, 0);
    setDelta('neck', -15 * DEG, steer * 5 * DEG, 0); setDelta('head', -13 * DEG, steer * 7 * DEG, 0);
    for (let q = 0; q < 2; q++) {
      const { s } = SIDES[q], F = foot[q];
      // the ball of the foot on the peg: the ankle a little behind and above it, toes down
      F.ankle.set(s * b.peg[0], b.peg[1] + ankleH * 0.75, b.peg[2] - 0.05 * k);
      F.yaw = s * 0.22; F.pitch = 0.42; F.toe = 0;
    }
    const c = Math.cos(b.turn || 0), sn = Math.sin(b.turn || 0);
    for (let q = 0; q < 2; q++) {
      const { s } = SIDES[q];
      // the grip turns with the bars about the steering head: the left one comes back when the bars turn left
      const gx = s * b.grip[0], gz = b.grip[2];
      handAt(q, gx * c, b.grip[1], gz - gx * sn, s * 0.75, -0.6, -0.25);
      setDelta('hand_' + SIDES[q].tag, 0, 0, s * 8 * DEG);
      fingers(q, 70, 44, 0);
      setDelta('clavicle_' + SIDES[q].tag, -4 * DEG, 0, 0);
    }
  }

  // ---------------------------------------------------------------- poses for story characters
  // pose: what the arms (or the whole body) do. talk: 0..1 = speaking (a hand moves with the words).
  // lookAt: { yaw, pitch } in radians relative to the body, or null = look around freely.
  let pose = 'idle', talk = 0, talkNow = 0, lookAt = null, floorBelow = 0.45;
  let workAt = null;          // where the hands work (character space), for the poses of handsPose below - or null
  const face = createFaceAnimator(THREE, rig);
  let asleep = false, awake = 'neutral';

  // ---------------------------------------------------------------- BODY LANGUAGE while speaking (gesture.js)
  // A line that is said is also a plan for the body: on its words the hands come up and move (a beat, a palm held
  // out, both hands apart, a hand on the chest, a flat hand swept out for "no", a shrug), the chest leans in and
  // turns a little toward the hand that moves, the shoulders rise, the head nods, shakes or tilts, and the weight
  // goes from one foot to the other. All of it moves toward the plan softly and goes back to rest after the line.
  // (PALM_UP: which way the hand bone turns to bring the palm up - found by looking at the pictures)
  const PALM_UP = -1;
  const gSeed = Math.floor(Math.random() * 1e9);            // (two people say the same line a little differently)
  let gPlan = null, gT = 0, gHold = null;
  const gOut = makeSample();
  const gHand = [0, 1].map(() => ({ x: HAND_POSES.low.x, y: HAND_POSES.low.y, z: HAND_POSES.low.z, turn: 0, bend: 0, curl: 28, spread: 0, w: 0, px: 0, py: 0, pz: 0, aimW: 0, aim: null }));
  const gBody = { lean: 0, twist: 0, chest: 0, shrug: 0, nod: 0, shake: 0, tilt: 0, shift: 0 };
  // LISTENING (someone near is talking, see listen()): a small nod now and then, the weight on one foot
  let listenT = 0, listenNext = 0.8, listenNodT = 9, listenSide = 1;
  // how far in front of the hips the front of this body is at a height (y above the hips, both in k units): measured
  // once from the model itself, so a hand laid on the chest is ON it for a big man and for a thin woman alike
  const frontAt = {};
  function bodyFront(y) {
    const key = Math.round(y * 100);
    if (frontAt[key] !== undefined) return frontAt[key];
    const g = rig.mesh && rig.mesh.geometry && rig.mesh.geometry.attributes.position;
    let front = -1e9;
    if (g) {
      const hy = hipsRest.y + y * k, jump = Math.max(1, Math.floor(g.count / 12000));
      for (let i = 0; i < g.count; i += jump) {
        const x = g.getX(i), yy = g.getY(i), z = g.getZ(i);
        if (Math.abs(x) < 0.09 * k && Math.abs(yy - hy) < 0.035 * k && z > front) front = z;
      }
    }
    return (frontAt[key] = front > -1e8 ? (front - hipsRest.z) / k : 0.13);
  }
  function gestureStep(dt) {
    let size = 0.8, speed = 1;
    if (gPlan) {
      if (talk > 0.01) gT += dt;                             // (in step with the mouth: faceAnim.js counts the same way)
      samplePlan(gPlan, gT, gOut, talk <= 0.01);
      size = gPlan.size; speed = gPlan.speed;
      // (the line is over and everything is back at rest: the plan is done)
      if (talk <= 0.01 && gHand[0].w < 0.003 && gHand[1].w < 0.003 && Math.abs(gBody.lean) + Math.abs(gBody.shrug) + Math.abs(gBody.twist) < 0.05) gPlan = null;
    } else {
      for (const H of gOut.hands) { H.w = 0; H.kind = 'low'; H.push[0] = H.push[1] = H.push[2] = 0; }
      gOut.lean = gOut.twist = gOut.chest = gOut.shrug = gOut.nod = gOut.shake = gOut.tilt = 0;
    }
    // (tests: one gesture held still)
    if (gHold) for (let q = 0; q < 2; q++) { const H = gOut.hands[q]; if (gHold.hand === q || gHold.hand === 2) { H.kind = gHold.kind; H.w = 1; } }
    // ---- the hands go toward the pose of their gesture (a quiet mood makes a smaller gesture) ----
    const reach = 0.55 + 0.45 * Math.min(1, size), rate = 1 - Math.exp(-9 * speed * dt), wRate = 1 - Math.exp(-5.5 * dt);
    for (let q = 0; q < 2; q++) {
      const H = gOut.hands[q], P = HAND_POSES[H.kind] || HAND_POSES.low, L = HAND_POSES.low, G = gHand[q];
      // (only "waiting" with the hand up is smaller for a quiet mood; a real gesture comes up all the way)
      G.w += (H.w * (H.kind === 'low' ? Math.min(1, size * 1.25) : 1) - G.w) * wRate;
      const pz = P.onChest ? bodyFront(P.y) + P.z : P.z;
      G.x += (L.x + (P.x - L.x) * reach - G.x) * rate; G.y += (L.y + (P.y - L.y) * reach - G.y) * rate; G.z += (L.z + (pz - L.z) * reach - G.z) * rate;
      G.turn += (P.turn - G.turn) * rate; G.bend += (P.bend - G.bend) * rate; G.curl += (P.curl - G.curl) * rate; G.spread += (P.spread - G.spread) * rate;
      G.px = H.push[0]; G.py = H.push[1]; G.pz = H.push[2];
      // (a hand turned to the body - "I" - goes into that turn and out of it softly)
      if (P.aim) G.aim = P.aim;
      G.aimW += ((P.aim ? 1 : 0) - G.aimW) * rate;
    }
    // ---- the body ----
    const bRate = 1 - Math.exp(-8 * dt);
    gBody.lean += (gOut.lean - gBody.lean) * bRate; gBody.twist += (gOut.twist - gBody.twist) * bRate; gBody.chest += (gOut.chest - gBody.chest) * bRate;
    gBody.shrug += (gOut.shrug - gBody.shrug) * bRate; gBody.tilt += (gOut.tilt - gBody.tilt) * bRate;
    // (a nod and a shake are quick curves; still smoothed a little, so a line cut short never makes the head jump)
    let nodWant = gOut.nod;
    // the weight moves slowly from foot to foot (and back to the middle a while after the line)
    gBody.shift += ((gPlan ? gOut.shift : 0) - gBody.shift) * (1 - Math.exp(-(gPlan ? 1.8 : 0.6) * dt));
    // ---- listening: now and then a small nod; the weight on one foot ----
    if (listenT > 0 && !gPlan) {
      listenT -= dt; listenNext -= dt; listenNodT += dt;
      if (listenNext <= 0) { listenNext = 1.7 + Math.random() * 2.2; listenNodT = 0; if (Math.random() < 0.35) listenSide = -listenSide; }
      if (listenNodT < 0.55) nodWant += 3 * Math.sin((Math.PI * listenNodT) / 0.55);
      gBody.shift += (listenSide * 0.35 - gBody.shift) * (1 - Math.exp(-0.8 * dt));
    }
    const qRate = 1 - Math.exp(-25 * dt);
    gBody.nod += (nodWant - gBody.nod) * qRate; gBody.shake += (gOut.shake - gBody.shake) * qRate;
  }
  // the arms of the gesture, standing. scale: less while walking (then the arms swing)
  function gestureArms(scale) {
    for (let q = 0; q < 2; q++) {
      const G = gHand[q], w = G.w * scale;
      if (w < 0.004) continue;
      const { s } = SIDES[q];
      handAt(q, s * (G.x + G.px) * k, hipsPos.y + (G.y + G.py) * k, hipsPos.z + (G.z + G.pz) * k, s * 0.6, -0.75, -0.3);
      hand[q].mix = Math.min(1, w);                           // (part of the way from where the arm hangs)
      gestureHand(q, w);
    }
  }
  // the hand itself: turned (the palm up to offer, down for "no", toward the chest for "I"), the wrist bent back a
  // little for an open hand, the fingers as the gesture wants them
  function gestureHand(q, w) {
    const { s, tag } = SIDES[q], G = gHand[q];
    setDelta('hand_' + tag, 0, PALM_UP * s * G.turn * w * DEG, -s * (8 * (1 - w) - G.bend * w) * DEG);
    fingers(q, 28 + (G.curl - 28) * w, 14 + (G.curl * 0.6 - 14) * w, G.spread * w);
    if (G.aim && G.aimW * w > 0.01) {
      handAimOn[q] = true; handAimW[q] = Math.min(1, G.aimW * w);
      handAimF[q].set(s * G.aim.f[0], G.aim.f[1], G.aim.f[2]).normalize();
      handAimP[q].set(s * G.aim.p[0], G.aim.p[1], G.aim.p[2]).normalize();
    }
  }
  // (turns added to what the pose already did with a bone)
  const gq = Q();
  function addDelta(name, x, y = 0, z = 0) {
    if (!hasDelta[name]) { setDelta(name, x, y, z); return; }
    delta[name].multiply(gq.setFromEuler(euler.set(x, y, z, 'YXZ')));
  }
  // the rest of the body: the chest leans and turns, the shoulders rise, the head nods, shakes and tilts
  function bodyLanguage() {
    const b = gBody;
    if (Math.abs(b.lean) + Math.abs(b.twist) + Math.abs(b.chest) + Math.abs(b.shrug) + Math.abs(b.nod) + Math.abs(b.shake) + Math.abs(b.tilt) < 0.02) return;
    addDelta('spine1', b.lean * 0.45 * DEG, b.twist * 0.45 * DEG, 0);
    addDelta('chest', (b.lean * 0.35 - b.chest) * DEG, b.twist * 0.55 * DEG, 0);
    for (let q = 0; q < 2; q++) addDelta('clavicle_' + SIDES[q].tag, 0, 0, SIDES[q].s * b.shrug * DEG);
    addDelta('neck', b.nod * 0.4 * DEG, b.shake * 0.45 * DEG, b.tilt * 0.4 * DEG);
    addDelta('head', b.nod * 0.6 * DEG, b.shake * 0.55 * DEG, b.tilt * 0.6 * DEG);
  }
  // put a hand at a place (character space); the elbow points along (px, py, pz). The arm is then solved like
  // a real one, so a hand that should rest ON something really is there - it does not hang in the air.
  function handAt(q, x, y, z, px, py, pz) { const A = hand[q]; A.on = true; A.hasPole = true; A.p.set(x, y, z); A.pole.set(px, py, pz); }
  // A PHONE AT THE RIGHT EAR (Chapter 9): the elbow hangs down, the wrist is under the ear, the palm lies on the cheek,
  // the thumb points up to the ear and the fingers close round the handle - so a handset held in this hand lies along
  // the line from the thumb to the little finger: the earpiece on the ear, the mouthpiece by the mouth.
  // up, fwd: a little higher / further forward (when the body leans over a desk)
  // (the numbers were found by measuring Rask in Chapter 9: the earpiece ends up about 1 cm from his ear)
  const phoneDir = V().set(0, 0.85, 1).normalize(), phonePalm = V().set(-1, 0, 0);
  // (the watch pose: the left hand's fingers point to the right and a little forward, its palm down)
  const watchDir = V().set(-0.8, -0.1, 0.6).normalize(), watchPalm = V().set(0, -1, 0);
  function phoneHand(up = 0, fwd = 0) {
    handAt(1, -0.115 * k, hipsPos.y + (0.625 + up) * k, hipsPos.z + (0.17 + fwd) * k, -0.45, -0.85, 0.2);
    // (the palm is on the -x side of a right hand's own frame: x = -1 turns it in, toward the face)
    setTarget('hand_R', phoneDir, phonePalm);
    fingers(1, 62, 24);
  }
  // CARRY: a box in front of the belly, held with both hands - a palm flat on each side of it, the fingers forward
  // and a little down. The box sits where this body can hold it (it rides up and down with the hips while
  // walking), and the arms are solved to its sides like real arms (the elbows down and out), so the hands are ON
  // the box and never inside it. carrySize = { w, h, d }: the size of the box; carryAt: where its middle is.
  let carrySize = null, carryOn = false;
  const carryAt = V(), fingerDir = V(), palmIn = V().set(-1, 0, 0);
  const grip = [0, 0];       // fingers closed around a handle (degrees), left and right hand: 0 = the normal curl
  function carryPose() {
    const w = carrySize ? carrySize.w : 0.38 * k, h = carrySize ? carrySize.h : 0.26 * k, d = carrySize ? carrySize.d : 0.3 * k;
    const handY = hipsPos.y + 0.17 * k;                                 // the hands: about as high as the navel
    // (the back of the box a little in front of the belly; it sways a little with the hips)
    carryAt.set(hipsPos.x * 0.6, handY + h * 0.1, hipsPos.z + 0.15 * k + d / 2);
    const x = w / 2 + 0.026 * k;                                        // the wrist: half a hand outside the side of the box
    const z = carryAt.z - d * 0.16 - 0.035 * k;                         // the palm on the back half of the side, the fingers toward the front
    fingerDir.set(0, -0.3, 1).normalize();
    for (let q = 0; q < 2; q++) {
      const { s, tag } = SIDES[q];
      handAt(q, carryAt.x + s * x, handY, z, s * 0.8, -0.55, -0.25);   // the elbows point down and out
      // the hand lies along the side of the box: the fingers forward, the palm toward the box. (The palm is on the
      // +x side of a left hand's own frame and on the -x side of a right hand's, so x = -1 turns both palms inward.)
      setTarget('hand_' + tag, fingerDir, palmIn);
      fingers(q, 12, 26);
    }
    carryOn = true;
  }
  // standing poses: they only change the arms (and a little of the spine and head)
  function standingPose(dt) {
    const t = st.time;
    talkNow += (talk - talkNow) * (1 - Math.exp(-6 * dt));
    // small hand movements while speaking: with the words (a short downward beat on every stressed word), else slow
    const beat = face && face.speaking ? (nod * 1.6 - 0.4) + Math.sin(t * 2.3 + 1) * 0.25 : Math.sin(t * 5.2) * 0.5 + Math.sin(t * 3.1 + 1) * 0.5;
    if (pose === 'crossed') { for (let q = 0; q < 2; q++) { armAngles(q, 26 + q * 6, 2, -66, 102 - q * 8, 8); fingers(q, 30); } }
    else if (pose === 'hips') {
      // hands on the hips, the elbows out and a little back
      for (let q = 0; q < 2; q++) { const { s } = SIDES[q]; handAt(q, s * (hipW + 0.075 * k), hipsPos.y + 0.075 * k, hipsPos.z - 0.035 * k, s, -0.05, -0.7); setDelta('hand_' + SIDES[q].tag, 0, 0, -s * 25 * DEG); fingers(q, 40); }
    }
    else if (pose === 'hold') { for (let q = 0; q < 2; q++) { armAngles(q, 24, 3, -36, 70 + talkNow * beat * 4, 6); fingers(q, 62); } }
    else if (pose === 'watch') {
      // looking at the watch on the left wrist: the forearm across in front of the chest, the back of the wrist turned
      // up (the dial toward the eyes), the head bent over it; the right arm hangs
      armAngles(1, 4, 9, 8, 12);
      handAt(0, -0.03 * k, hipsPos.y + 0.37 * k, hipsPos.z + 0.3 * k, 0.75, -0.6, -0.2);
      // (the palm is on the +x side of a left hand's own frame: x = down turns the palm down, the back of it up)
      setTarget('hand_L', watchDir, watchPalm);
      fingers(0, 22, 16);
      setDelta('neck', 16 * DEG, 0, 0); setDelta('head', 18 * DEG, 0, 0);
    }
    else if (HANDS_POSES.has(pose)) handsPose(t);
    else if (pose === 'wipe') {
      // wiping the hands on a rag: both hands in front of the belly, rubbing slowly, the head down
      const r = Math.sin(t * 4.1) * 0.032 * k, r2 = Math.cos(t * 4.1) * 0.012 * k;
      const y = hipsPos.y + 0.11 * k, z = hipsPos.z + 0.27 * k;
      handAt(0, 0.04 * k + r, y + r2, z, 0.9, -0.6, -0.3);
      handAt(1, -0.045 * k - r, y - r2, z + 0.012 * k, -0.9, -0.6, -0.3);
      fingers(0, 28); fingers(1, 34);
      setDelta('neck', 15 * DEG, 0, 0); setDelta('head', 11 * DEG, 0, 0);
      breathe(t);
    }
    else if (pose === 'carry') carryPose();
    else if (pose === 'flag') { armAngles(0, 6, 9, 8, 12); armAngles(1, 166, 12, 0, 8); fingers(1, 60); }
    else if (pose === 'wave') {
      // one hand up high, waving slowly from side to side (a child on a roof, Chapter 9)
      const w = Math.sin(t * 5.2);
      armAngles(0, 6, 9, 8, 12); armAngles(1, 148, 26 + w * 12, 0, 34 + w * 26); fingers(1, 6);
    }
    else if (pose === 'phone') {
      // one hand holds something small in front of the chest, the head is bent over it
      armAngles(0, 4, 9, 8, 12);
      handAt(1, -0.07 * k, hipsPos.y + 0.34 * k, hipsPos.z + 0.29 * k, -0.6, -0.8, -0.25);
      fingers(1, 55); setDelta('neck', 14 * DEG, 0, 0); setDelta('head', 16 * DEG, -6 * DEG, 0);
    }
    else if (pose === 'call') {
      // a phone held at the right ear (the handset of an old desk phone, Chapter 9), the head bent a little toward it
      armAngles(0, 4, 9, 8, 12);
      phoneHand();
      setDelta('neck', 6 * DEG, 0, -4 * DEG); setDelta('head', 5 * DEG, 0, -6 * DEG);
    }
    else if (pose === 'aim') {
      // both hands forward on a rifle, the body turned a little, the head down on the sight
      armAngles(1, 76, 6, -10, 36, 0); armAngles(0, 68, -6, 18, 60, 0);
      for (let q = 0; q < 2; q++) fingers(q, 62);
      setDelta('spine1', 4 * DEG, -14 * DEG, 0); setDelta('chest', 4 * DEG, -10 * DEG, 0); setDelta('neck', 8 * DEG, 16 * DEG, -6 * DEG); setDelta('head', 4 * DEG, 8 * DEG, -8 * DEG);
    } else if (pose === 'pistol') {
      // a pistol in the right hand: the arm straight out in front, the other arm loose (src/world/weapons.js)
      armAngles(1, 84, 3, -6, 6, 0); fingers(1, 72);
      armAngles(0, 10, 6, 0, 16);
      setDelta('chest', 0, -6 * DEG, 0);
    } else if (pose === 'bat') {
      // a bat ready on the right shoulder: the upper arm a little forward, the elbow bent hard
      armAngles(1, 36, 16, 10, 126, 0); fingers(1, 80);
      armAngles(0, 6, 6, 0, 14);
    } else if (pose === 'batSwing') {
      // the end of a swing: the right arm across the body, forward and low, the body turned with it
      armAngles(1, 64, -30, -20, 22, 10); fingers(1, 80);
      armAngles(0, 14, 10, 0, 30);
      setDelta('spine1', 6 * DEG, 22 * DEG, 0); setDelta('chest', 4 * DEG, 18 * DEG, 0);
    } else gestureArms(1 - st.moving * 0.85);                  // speaking: the hands move with the words (gesture.js)
  }
  // ---------------------------------------------------------------- hands at work (Chapter 6)
  // The hands go to a place (workAt, set by the story: a part of the car, the bench, the roof); without one they work
  // in front of the belly. work: both hands on something; spanner: the right hand turns a spanner in short pulls, the
  // left one steadies the part; putDown: one hand lays something flat; roof: a flat hand resting on the car's roof (or on
  // a desk: low down, the back bends to it); lean: both hands on the edge of the bench, leaning on them; give: a hand
  // held out (a key in it); callDesk: the left hand flat on a desk, the right one holding a phone at the ear.
  const wq = V(), wsh = V();
  let reachBend = 0;              // (how far the back is bent forward right now: set by handsPose)
  // (a hand never reaches further than the arm: a point too far is pulled toward the shoulder - where the shoulder
  // really is: a back bent forward over a desk brings it forward and a little down, so the hand still reaches the desk)
  function reachable(out, q) {
    const s = SIDES[q].s, a = reachBend * 27 * DEG;
    wsh.set(s * 0.18 * k, hipsPos.y + 0.5 * k * Math.cos(a), hipsPos.z + 0.5 * k * Math.sin(a));
    const d = out.distanceTo(wsh), max = (upperLen + foreLen) * 0.97;
    if (d > max) out.sub(wsh).multiplyScalar(max / d).add(wsh);
    return out;
  }
  function handTo(q, x, y, z, px, py, pz) { reachable(wq.set(x, y, z), q); handAt(q, wq.x, wq.y, wq.z, px, py, pz); }
  // a slow breath: the shoulders rise and fall a little
  function breathe(t) { const b = Math.sin(t * 1.35) * 1.4 * DEG; setDelta('clavicle_L', -b, 0, 0); setDelta('clavicle_R', -b, 0, 0); }
  function handsPose(t) {
    const W = workAt ? workAt : wq.set(0, hipsPos.y + 0.05 * k, hipsPos.z + 0.42 * k);
    const wx = W.x, wy = W.y, wz = W.z;
    // (low work: the back bends to it)
    const bend = clamp((hipsPos.y + 0.15 * k - wy) / (0.55 * k), 0, 1);
    // (the hand on a car's roof is higher than the hips: no bend; on a desk it bends like the other poses - further:
    // to lay a hand flat on a desk a standing body leans well over it, else the arm is too short and the hand hangs
    // in the air above the desk)
    const lean = pose === 'putDown' ? 2 : pose === 'roof' || pose === 'callDesk' ? 1.55 : 1;
    if (pose !== 'give') { setDelta('spine1', bend * 18 * lean * DEG, 0, 0); setDelta('chest', bend * 9 * lean * DEG, 0, 0); }
    reachBend = pose !== 'give' ? bend * lean : 0;
    if (pose === 'work') {
      const a = Math.sin(t * 2.1) * 0.012 * k, b = Math.cos(t * 1.7) * 0.01 * k;
      handTo(0, wx + 0.12 * k + a, wy + b, wz - 0.02 * k, 0.8, -0.6, -0.3);
      handTo(1, wx - 0.1 * k - b, wy + a * 0.6, wz, -0.8, -0.6, -0.3);
      fingers(0, 50); fingers(1, 58);
      setDelta('neck', 10 * DEG, 0, 0); setDelta('head', 12 * DEG, 0, 0);
    } else if (pose === 'spanner') {
      // pull - let go - pull: a short arc of the wrist and the forearm
      const ph = (t * 0.85) % 1, arc = ph < 0.6 ? smooth(ph / 0.6) : 1 - smooth((ph - 0.6) / 0.4), ang = -0.55 + arc * 1.1;
      handTo(1, wx - 0.02 * k + Math.sin(ang) * 0.06 * k, wy + Math.cos(ang) * 0.045 * k, wz, -0.8, -0.5, -0.4);
      handTo(0, wx + 0.17 * k, wy - 0.02 * k, wz - 0.03 * k, 0.8, -0.6, -0.3);
      fingers(1, 84, 62); fingers(0, 40);
      setDelta('neck', 10 * DEG, 0, 0); setDelta('head', 12 * DEG, 0, 0);
    } else if (pose === 'putDown') {
      handTo(1, wx, wy + 0.025 * k, wz, -0.7, -0.7, -0.2);
      armAngles(0, 6, 8, 6, 14);
      fingers(1, 6, 10, 6);
      setDelta('neck', 12 * DEG, 0, 0); setDelta('head', 14 * DEG, 0, 0);
    } else if (pose === 'roof') {
      handTo(0, wx, wy + 0.02 * k, wz, 0.9, -0.5, -0.2);
      armAngles(1, 4, 8, 6, 12);
      fingers(0, 10, 12, 8);
      setDelta('head', 6 * DEG, 0, 0);
    } else if (pose === 'lean') {
      handTo(0, wx + 0.24 * k, wy + 0.02 * k, wz, 0.9, -0.5, -0.4);
      handTo(1, wx - 0.24 * k, wy + 0.02 * k, wz, -0.9, -0.5, -0.4);
      fingers(0, 24); fingers(1, 26);
      setDelta('spine1', 13 * DEG, 0, 0); setDelta('neck', 10 * DEG, 0, 0); setDelta('head', 12 * DEG, 0, 0);
    } else if (pose === 'callDesk') {
      handTo(0, wx, wy + 0.02 * k, wz, 0.9, -0.5, -0.2);
      phoneHand(-bend * 0.06, bend * 0.2);
      fingers(0, 10, 12, 8);
      setDelta('neck', 8 * DEG, 0, -4 * DEG); setDelta('head', 8 * DEG, 0, -6 * DEG);
    } else if (pose === 'give') {
      const gx = workAt ? wx : -0.1 * k, gy = workAt ? wy : hipsPos.y + 0.27 * k, gz = workAt ? wz : hipsPos.z + 0.4 * k;
      handTo(1, gx, gy, gz, -0.55, -0.8, -0.15);
      armAngles(0, 4, 8, 6, 12);
      fingers(1, 34, 22);
    }
    breathe(t);
  }
  // sitting: 'sit' = in a car seat (leaning back), 'sitEdge' = on the edge of a bed (leaning forward, head down)
  function sittingPose(dt) {
    const edge = pose === 'sitEdge', t = st.time;
    bodyQ.setFromEuler(euler.set((edge ? 16 : -10) * DEG, 0, 0, 'YXZ'));
    const seatY = 0.1 * k;
    hipsPos.set(0, seatY + (hipsRest.y - R.thigh_L.head[1]), 0);
    setDelta('spine', (edge ? 10 : 6) * DEG); setDelta('spine1', (edge ? 8 : 5) * DEG); setDelta('chest', 3 * DEG + Math.sin(t * 1.4) * 0.6 * DEG);
    if (lookAt) { look.yaw += (clamp(lookAt.yaw, -1.4, 1.4) - look.yaw) * (1 - Math.exp(-4 * dt)); look.pitch += (clamp(lookAt.pitch || 0, -0.5, 0.5) - look.pitch) * (1 - Math.exp(-4 * dt)); }
    else { look.yaw *= Math.exp(-2 * dt); look.pitch += ((edge ? 0.2 : 0) - look.pitch) * (1 - Math.exp(-2 * dt)); }
    const sh = speechHead(dt);
    setDelta('neck', (edge ? 10 : -2) * DEG + look.pitch * 0.4 + sh.pitch * 0.4, look.yaw * 0.45, sh.roll * 0.4); setDelta('head', (edge ? 8 : -2) * DEG + look.pitch * 0.6 + sh.pitch * 0.6, look.yaw * 0.55, sh.roll * 0.6);
    for (let q = 0; q < 2; q++) {
      const { s } = SIDES[q], F = foot[q];
      if (edge) F.ankle.set(s * hipW * 1.25, seatY - floorBelow + ankleH, thighLen * 0.92);        // feet flat on the floor in front of the bed
      else F.ankle.set(s * hipW * 1.1, seatY - 0.16 * k + ankleH * 0.3, thighLen * 0.9 + shinLen * 0.5);
      F.yaw = s * 0.1; F.pitch = edge ? 0 : -0.2; F.toe = 0;
      // the hands REST on the legs: on the edge of a bed the forearms lie on the thighs and the hands hang
      // between the knees; in a car seat each hand lies on its own thigh
      if (edge) handAt(q, s * 0.075 * k, seatY + 0.05 * k, thighLen * 0.8, s, 0.15, -0.5);
      else handAt(q, s * hipW * 1.12, seatY + 0.105 * k, thighLen * 0.5, s * 0.7, -0.6, -0.4);
      fingers(q, 35);
      // speaking, sitting: the forearm lifts from the leg and moves with the words (smaller than standing)
      const G = gHand[q], w = G.w * 0.8;
      if (w > 0.004) {
        hand[q].p.x += s * (G.x - 0.16 + G.px) * 0.6 * k * w;
        hand[q].p.y += (0.1 + (G.y - 0.05) * 0.5 + G.py * 0.7) * k * w;
        hand[q].p.z += (0.04 + (G.z - 0.2) * 0.5 + G.pz * 0.7) * k * w;
        gestureHand(q, w);
      }
    }
  }
  // LYING DOWN: 'lie' = asleep, curled up on one side. 'fallen' = on the back, where somebody fell.
  // The body lies ON the surface it was put on (a bed, the street): hip, shoulder, knees, heels and hands touch
  // it, nothing floats. How far the body sticks out from its bones is measured once from the model itself, so
  // it fits every character (also one with a backpack: then the upper back lies higher than the hips).
  let lieM = null;
  function lieMeasure() {
    if (lieM) return lieM;
    const g = rig.mesh.geometry.attributes.position;
    const hy = hipsRest.y, cy = R.chest ? R.chest.head[1] : hy + 0.3 * k, ny = R.head.head[1], sx = Math.abs(R.upperArm_L.head[0]);
    let low = 1e9, high = 1e9, headBack = 1e9, headSide = 0, hipSide = 0;
    const jump = Math.max(1, Math.floor(g.count / 9000));
    for (let i = 0; i < g.count; i += jump) {
      const x = Math.abs(g.getX(i)), y = g.getY(i), z = g.getZ(i);
      if (x < 0.18 * k && y > hy - 0.16 * k && y < hy + 0.05 * k && z < low) low = z;            // the seat
      if (x < 0.2 * k && y > cy - 0.1 * k && y < cy + 0.2 * k && z < high) high = z;             // the upper back (or a backpack)
      if (y > ny + 0.03 * k) { if (x < 0.1 * k && z < headBack) headBack = z; if (x > headSide) headSide = x; }
      if (y > hy - 0.12 * k && y < hy + 0.04 * k && x > hipSide && x < hipW + 0.14 * k) hipSide = x;
    }
    if (low > 1e8) low = hipsRest.z - 0.11 * k;
    if (high > 1e8) high = low;
    if (headBack > 1e8) headBack = R.head.head[2] - 0.1 * k;
    const span = Math.max(0.2 * k, cy + 0.05 * k - hy);                    // from the seat to the shoulder blades
    lieM = {
      seat: hipsRest.z - low,                                             // on the back: the hips are this far above the surface
      tilt: Math.asin(clamp((low - high) / span, 0, 0.5)),                // ... and the chest end lies this much higher (radians)
      headBack: R.head.head[2] - headBack,
      hipSide: hipSide || hipW + 0.09 * k,                                // on the side: half the width of the hips,
      shoulderSide: sx + 0.05 * k,                                        // of the shoulders,
      headSide: headSide || 0.09 * k,                                     // and of the head
      span, heelUp: -heelZ, handUp: 0.035 * k,
    };
    return lieM;
  }
  const qa = Q(), qb = Q();
  // ASLEEP: on the right side, curled up a little. The face looks to the character's right.
  function sleepPose() {
    const M = lieMeasure(), t = st.time;
    // the shoulders are wider than the hips: the head end lies a little higher
    const tilt = Math.asin(clamp((M.shoulderSide - M.hipSide) / M.span, -0.3, 0.3));
    bodyQ.setFromAxisAngle(X_AXIS, tilt).multiply(qa.setFromAxisAngle(Z_AXIS, Math.PI / 2)).multiply(qb.setFromAxisAngle(X_AXIS, -Math.PI / 2));
    hipsPos.set(0, M.hipSide + 0.004, 0);
    const breathe = Math.sin(t * 1.1) * 1.2 * DEG;
    // a rounded back, the head sunk toward the pillow, the chin toward the chest
    setDelta('spine', 9 * DEG); setDelta('spine1', 8 * DEG); setDelta('chest', 6 * DEG + breathe);
    setDelta('neck', 10 * DEG, 0, -11 * DEG); setDelta('head', 8 * DEG, 0, -10 * DEG);
    const hipZ = hipsRest.y - R.thigh_L.head[1];
    legIK = true;
    for (let q = 0; q < 2; q++) {
      const F = foot[q], under = q === 1;                                 // the right leg lies under the left one
      F.loose = true; F.pitch = 0.25; F.toe = 0;
      // knees forward (toward the face side, -x). The upper leg rests in front of the lower one, its knee on the bed.
      if (under) { F.ankle.set(0.06 * k, 0.05 * k, hipZ + legLen * 0.74); F.pole.set(-1, 0.05, 0.25); }
      else { F.ankle.set(-0.2 * k, 0.055 * k, hipZ + legLen * 0.6); F.pole.set(-1, -0.35, 0.3); }
    }
    for (let q = 0; q < 2; q++) {
      const A = hand[q], under = q === 1;
      A.on = true; A.hasPole = true;
      // the lower arm lies forward on the bed, the hand near the face. The upper arm rests in front of the chest.
      // (the hand under the face rests IN FRONT of the pillow, on the bed - not inside the pillow)
      if (under) { A.p.set(-0.42 * k, M.handUp, -(M.span + 0.2 * k)); A.pole.set(-0.7, 0.25, 0.65); }
      else { A.p.set(-0.3 * k, M.handUp + 0.01, -(M.span * 0.45)); A.pole.set(-0.3, 0.6, 0.75); }
      fingers(q, 32, 14);
    }
  }
  // FALLEN: on the back. One knee up and to the side, one arm thrown out with the hand open.
  function fallenPose() {
    const M = lieMeasure();
    bodyQ.setFromAxisAngle(X_AXIS, -Math.PI / 2 + M.tilt);
    hipsPos.set(0, M.seat * Math.cos(M.tilt) + 0.004, 0);
    setDelta('spine1', 0, 0, 4 * DEG); setDelta('chest', 0, 0, 3 * DEG);
    // the head falls back until it touches the ground (as far as a neck allows), turned away
    const headY = hipsPos.y + Math.sin(M.tilt) * (R.head.head[1] - hipsRest.y) + Math.cos(M.tilt) * (R.head.head[2] - hipsRest.z) - M.headBack;
    const drop = clamp(headY / (0.22 * k), 0, 0.55);
    setDelta('neck', -drop * 0.55, 20 * DEG, 0); setDelta('head', -drop * 0.45, 26 * DEG, 0);
    legIK = true;
    const hipZ = hipsRest.y - R.thigh_L.head[1];
    for (let q = 0; q < 2; q++) {
      const { s } = SIDES[q], F = foot[q];
      F.lying = true;
      F.ankle.set(s * hipW * (q ? 1.15 : 1.9), M.heelUp + 0.006, hipZ + legLen * (q ? 0.992 : 0.88));
      F.yaw = s * (q ? 0.3 : 0.7); F.pitch = 0.4; F.toe = 0;                // the feet fall outward, the toes relax
    }
    for (let q = 0; q < 2; q++) {
      const { s } = SIDES[q], A = hand[q];
      A.on = true; A.hasPole = true;
      if (q === 0) { A.p.set(s * (hipW + 0.5 * k), M.handUp, -0.34 * k); A.pole.set(s * 0.3, -0.2, 1); }     // thrown out, the open hand on the ground
      else { A.p.set(s * (hipW + 0.2 * k), M.handUp, 0.01 * k); A.pole.set(s, -0.25, 0); }                  // beside the body
      fingers(q, 16, 10);
    }
  }

  // ---------------------------------------------------------------- swimming
  // The caller puts the root of the character AT the water surface (y = 0 is the surface). Two strokes,
  // blended by the speed:
  //   * TREADING WATER (still): the body upright, the head and the top of the shoulders out of the water.
  //     The hands scull under the surface (small sweeps out and in), the legs turn slowly like an egg beater.
  //   * FRONT CRAWL with the head up (moving): the body lies almost flat just under the surface and rolls a
  //     little from side to side. One arm pulls under the water while the other one comes forward over it with
  //     a high elbow. The legs kick fast and small from the hips, the toes pointed.
  // The hands and feet are placed with the same arm and leg solver as always, so the joint limits still hold.
  const SW = { k: 0, ph: 0 };
  const shoulderRest = restHead('upperArm_L');
  const swP = V(), swE = V();
  // a point in BODY space (from the hips: +Y toward the head, +Z the chest side, +X the left) -> character space
  const fromBody = (out, x, y, z) => out.set(x, y, z).applyQuaternion(bodyQ).add(hipsPos);
  function swimPose(dt, speed) {
    const t = st.time;
    SW.k += (smooth((Math.abs(speed) - 0.15) / 0.7) - SW.k) * (1 - Math.exp(-3 * dt));
    const w = SW.k;                                         // 0 = treading water, 1 = swimming
    // one stroke = both arms once (faster swimming, faster strokes)
    SW.ph = frac(SW.ph + dt * lerp(0.62, 0.42 + 0.22 * Math.min(2.2, Math.abs(speed)), w));
    const ph = SW.ph * TAU;
    // ---- the body: upright when treading, almost flat when swimming; it rolls toward the arm that pulls ----
    const pitch = lerp(6, 74, w) * DEG, roll = -Math.sin(ph) * 22 * DEG * w;
    bodyQ.setFromAxisAngle(X_AXIS, pitch).multiply(qa.setFromAxisAngle(Y_AXIS, roll));
    // the shoulders stay just under the surface (treading: the body bobs a little with the kicks)
    const sy = shoulderRest.y - hipsRest.y, sz = shoulderRest.z - hipsRest.z;
    tv.set(0, sy, sz).applyQuaternion(bodyQ);
    const bob = Math.sin(t * TAU * 1.5) * 0.014 * k * (1 - w);
    hipsPos.set(0, -tv.y - lerp(0.05, 0.09, w) * k + bob, -0.3 * k * w);
    // ---- spine and head: a long body; the neck bends back so the face stays out of the water ----
    setDelta('spine', -3 * DEG * w, roll * 0.15, 0);
    setDelta('spine1', -3 * DEG * w, roll * 0.1, 0);
    if (lookAt) { look.yaw += (clamp(lookAt.yaw, -1.2, 1.2) - look.yaw) * (1 - Math.exp(-4 * dt)); look.pitch += (clamp(lookAt.pitch || 0, -0.4, 0.4) - look.pitch) * (1 - Math.exp(-4 * dt)); }
    else { look.yaw *= Math.exp(-2 * dt); look.pitch *= Math.exp(-2 * dt); }
    const lift = (pitch / DEG - 12);                       // degrees the head has to come up to look ahead
    const turnHead = look.yaw * (1 - w * 0.7);
    setDelta('neck', -lim('neck', lift * 0.45) * DEG + look.pitch * 0.4, lim('neck', (-roll * 0.4 + turnHead * 0.45) / DEG) * DEG, 0);
    setDelta('head', -lim('head', lift * 0.55) * DEG + look.pitch * 0.6, lim('head', (-roll * 0.3 + turnHead * 0.55) / DEG) * DEG, 0);
    // ---- arms ----
    const reach = (upperLen + foreLen) * 0.97;
    for (let q = 0; q < 2; q++) {
      const { tag, s } = SIDES[q];
      const shx = s * Math.abs(shoulderRest.x);
      // treading: the hands scull in front of the chest, a hand's length under the water
      const sc = Math.sin(t * TAU * 0.9 + q * 0.6);
      const tx = shx + s * (0.1 + 0.12 * sc) * k, ty = sy - 0.26 * k, tz = sz + (0.3 + 0.04 * Math.cos(t * TAU * 0.9 + q * 0.6)) * k;
      // the crawl: the hand goes round the shoulder in the plane of the body. 0 = reaching forward past the
      // head, a quarter = under the chest, a half = back at the hip (the pull, under the water); the second half
      // comes forward again over the water, the elbow high and the hand wide past the head.
      const p = frac(SW.ph + q * 0.5);
      let a, r, ox, ex, ey, ez;
      if (p < 0.5) {
        const u = p / 0.5;
        a = (u * 0.75 + smooth(u) * 0.25) * Math.PI;
        r = reach * (0.95 - 0.22 * Math.sin(a));                 // (the elbow bends most under the chest)
        ox = s * (0.03 - 0.1 * Math.sin(a)) * k;                 // (an S: the hand comes in under the body)
        ex = s * 0.9; ey = 0.1; ez = -0.45;                      // the elbow out to the side and up
      } else {
        const u = (p - 0.5) / 0.5;
        a = Math.PI * (1 + smooth(u));
        r = reach * (0.88 - 0.32 * Math.sin(u * Math.PI));
        ox = s * (0.08 + 0.24 * Math.sin(u * Math.PI)) * k;
        ex = s * 0.45; ey = -0.15; ez = -1;                      // the elbow up, out of the water
      }
      const hx = shx + ox, hy = sy + Math.cos(a) * r, hz = sz + Math.sin(a) * r;
      fromBody(swP, lerp(tx, hx, w), lerp(ty, hy, w), lerp(tz, hz, w));
      swE.set(lerp(s, ex, w), lerp(-0.35, ey, w), lerp(-0.6, ez, w)).applyQuaternion(bodyQ);
      handAt(q, swP.x, swP.y, swP.z, swE.x, swE.y, swE.z);
      setDelta('hand_' + tag, 0, 0, -s * lerp(12 * sc, 14, w) * DEG);
      fingers(q, lerp(16, 8, w), 12, 0);
    }
    // ---- legs ----
    legIK = true;
    const kick = SW.ph * 3;                                        // a six-beat kick: three kicks of each leg per stroke
    for (let q = 0; q < 2; q++) {
      const { tag, s } = SIDES[q], F = foot[q];
      const hj = tv2.copy(restHead('thigh_' + tag)).sub(hipsRest);  // the hip joint (body space)
      // treading: an egg beater (each foot goes round in a circle under its knee)
      const e = t * TAU * 0.75 + q * Math.PI;
      const tx = hj.x + s * 0.08 * k, ty = hj.y - legLen * 0.8 + Math.sin(e) * 0.06 * k, tz = hj.z + (0.14 + Math.cos(e) * 0.1) * k;
      // the crawl: an almost straight leg behind the body that kicks from the hip
      const f = Math.sin(TAU * kick + q * Math.PI);
      const cx = hj.x * 0.75, cy = hj.y - legLen * 0.95, cz = hj.z + f * 0.13 * k;
      fromBody(F.ankle, lerp(tx, cx, w), lerp(ty, cy, w), lerp(tz, cz, w));
      F.loose = true;
      F.pole.set(s * lerp(0.35, 0.05, w), lerp(0, -0.1, w), 1).applyQuaternion(bodyQ);   // the knees point forward (down, when swimming)
      F.pitch = (lerp(22, 55, w) + f * 8 * w) * DEG; F.toe = 0; F.yaw = 0;               // toes pointed
    }
  }

  // ---------------------------------------------------------------- test poses (rig test screen)
  function testPose(name) {
    bodyQ.identity(); hipsPos.copy(hipsRest);
    for (let q = 0; q < 2; q++) { const { s } = SIDES[q]; foot[q].ankle.set(R['foot_' + SIDES[q].tag].head[0], ankleH, R.foot_L.head[2]); foot[q].yaw = s * 0.0; foot[q].pitch = 0; foot[q].toe = 0; }
    if (name === 'armsForward') { for (let q = 0; q < 2; q++) { armAngles(q, 90, 0, 0, 0); fingers(q, 10); } }
    else if (name === 'deepBend') {
      // deep knee bend: the hips go down and back, the body leans forward to keep the balance; elbows bent 120 degrees
      const depth = 0.42 * legLen;
      hipsPos.y -= depth; hipsPos.z -= 0.17 * k;
      bodyQ.setFromAxisAngle(X_AXIS, 24 * DEG);
      setDelta('spine', 8 * DEG); setDelta('spine1', 6 * DEG); setDelta('neck', -14 * DEG); setDelta('head', -12 * DEG);
      for (let q = 0; q < 2; q++) { armAngles(q, 62, 12, 0, 120); fingers(q, 40); foot[q].yaw = SIDES[q].s * 0.14; }
    }
  }
  // the plain rest pose: no targets at all, exactly as the skin was bound
  function restPose() {
    for (const n of names) { const bone = B[n], r = R[n]; bone.quaternion.copy(r.quaternion); bone.position.copy(r.position); }
  }

  // ---------------------------------------------------------------- every frame
  let mode = 'auto', swimming = false;
  // s: { speed (m/s, forward +), x, z (where the character stands in the world), y (height of its root), heading (radians),
  //      groundAt(x, z) -> height, inPlace (walk on the spot), swim (true: in deep water, the root is at the surface) }
  function update(dt, s = {}) {
    // (up to 1/10 s - the longest frame the game makes. A smaller cap made the feet fall behind the body on a slow
    //  phone: the body moved the whole way, the steps only part of it, and the strides grew far too long)
    dt = Math.min(dt, 0.1);
    st.time += dt;
    blendT = Math.min(1, blendT + dt / blendLen);
    if (mode === 'apose') {
      restPose();
      if (blendT < 1) { const t = smooth(blendT); for (const n of names) B[n].quaternion.slerpQuaternions(snapshot[n], B[n].quaternion, t); B.hips.position.lerpVectors(snapPos, B.hips.position, t); }
      if (face) face.update(dt, 0, false);
      return;
    }
    const speed = s.speed || 0;
    carryOn = false;
    styleStep(dt);
    st.heading = s.heading || 0; st.ground = s.groundAt || null;
    if (s.inPlace) { vx += Math.sin(st.heading) * speed * dt; vz += Math.cos(st.heading) * speed * dt; st.x = vx; st.z = vz; st.y = 0; st.ground = null; }
    else { st.x = s.x || 0; st.z = s.z || 0; st.y = s.y || 0; }
    st.speed = speed;
    legIK = true;
    // into the water / out of it: a soft change of the whole body; out of it the feet stand where he is
    const swim = !!s.swim && mode === 'auto';
    if (swim !== swimming) {
      startBlend(0.45);
      swimming = swim;
      if (swim) SW.k = smooth((Math.abs(speed) - 0.15) / 0.7);
      else { for (const S of step) { S.first = true; S.planted = true; S.t = 1; S.gait = false; } st.drop = 0; }
    }
    gestureStep(dt);
    if (mode === 'drive') drivingPose(dt);
    else if (mode === 'armsForward' || mode === 'deepBend') testPose(mode);
    else if (swimming) swimPose(dt, speed);
    else if (pose === 'sit' || pose === 'sitEdge') sittingPose(dt);
    else if (pose === 'lie') sleepPose();
    else if (pose === 'fallen') fallenPose();
    else {
      locomotion(dt, speed, 0); bodyAndArms(dt, speed);
      if (pose !== 'idle' || talk > 0 || talkNow > 0.02 || gHand[0].w > 0.004 || gHand[1].w > 0.004) standingPose(dt);
      // ACTIONS on top of walking and standing (pick up, hit, jump, crouch ...: src/characters/animStates.js)
      if (overlay) overlay(OV, dt);
    }
    // the body language of speaking and listening (standing, sitting, driving - not lying, not swimming)
    if (!swimming && pose !== 'lie' && pose !== 'fallen' && mode !== 'armsForward' && mode !== 'deepBend') bodyLanguage();
    // a hand that holds something by its handle (a case): the fingers close around it
    for (let q = 0; q < 2; q++) if (grip[q] > 0 && mode !== 'drive') fingers(q, grip[q], grip[q] * 0.75);
    apply();
    // the face (faceAnim.js): its expression, blinking, the jaw while speaking; asleep = eyes shut
    if (face) { if (pose === 'lie' && !asleep) { asleep = true; awake = face.name; face.set('asleep', 0.6); } else if (pose !== 'lie' && asleep) { asleep = false; face.set(awake, 0.5); } face.update(dt, talk, asleep); }
  }
  // ---------------------------------------------------------------- the ACTION layer (animStates.js)
  // An action changes the pose after walking and standing were worked out: it turns the body and the spine a
  // little more, puts a hand somewhere (with "mix" it comes softly from where the arm swings), lowers the hips.
  let overlay = null;
  const OV = {
    THREE, k, DEG, legLen, hipsRest, hipsPos, bodyQ, euler, st, foot, step, hand, SIDES, upperLen, foreLen,
    setDelta, addDelta, armAngles, fingers, setTarget,
    // a hand to a place in the character's own space (x left, y up, z forward); w: 0 = the arm as it swings .. 1 = there
    handTo(q, x, y, z, px, py, pz, w = 1) { handAt(q, x, y, z, px, py, pz); hand[q].mix = clamp(w, 0, 1); },
    // a point of the world in the character's own space
    toLocal(wx, wy, wz, out) { const o = toLocal(wx, wz, { x: 0, z: 0 }); out.set(o.x, wy - st.y, o.z); return out; },
    startBlend,
  };
  function setMode(next, seconds = 0.2) {
    if (next === mode) return;
    startBlend(seconds);
    // coming back to walking: the feet stand where the character is now
    if (next === 'auto') for (const S of step) { S.first = true; S.planted = true; S.t = 1; S.gait = false; }
    mode = next;
  }
  // put the feet under the body at once (after the character was moved far in one go)
  function reset() { for (const S of step) { S.first = true; S.planted = true; S.t = 1; } st.drop = 0; }

  // story: change the pose (blends over "seconds")
  function setPose(next, seconds = 0.35) {
    if (next === pose) return;
    startBlend(seconds);
    const wasDown = pose === 'sit' || pose === 'sitEdge' || pose === 'fallen' || pose === 'lie';
    pose = next;
    if (wasDown) for (const S of step) { S.first = true; S.planted = true; S.t = 1; S.gait = false; }
  }

  return {
    update, setMode, reset, LIMITS, setPose,
    get pose() { return pose; },
    // how this character walks: a name from WALK_STYLES ('normal', 'swagger', 'posh' ...). It changes softly.
    set walkStyle(name) {
      styleName = WALK_STYLES[name] ? name : 'normal'; Object.assign(Gt, walkStyle(styleName));
      if (!styleSet) { styleSet = true; Object.assign(G, Gt); }          // (the first style is there at once, not glided into)
    },
    get walkStyle() { return styleName; },
    set talk(v) { talk = v; },
    // the words being said (a subtitle line) and how long the line stays: the mouth says them (speech.js), and the
    // body moves with them (gesture.js) - in the mood of the face
    say(text, seconds) {
      if (face) face.say(text, seconds);
      const sp = buildSpeech(text, seconds);
      gPlan = sp.words && sp.words.length ? planGestures(sp, face ? (asleep ? 'asleep' : face.name) : 'neutral', gSeed) : null;
      gT = 0; listenT = 0;
    },
    // someone near says something for "seconds": this one listens (a small nod now and then, the weight shifts)
    listen(seconds) { if (!gPlan) listenT = Math.max(listenT, seconds || 0); },
    // (for tests: the gestures planned for the line being said; one gesture held still - { kind, hand: 0 | 1 | 2 } or null)
    get gestures() { return gPlan ? gPlan.strokes : null; },
    set holdGesture(g) { gHold = g || null; },
    // the expression of the face: a name from FACES in faceAnim.js ('smile', 'sad', 'angry' ...). seconds: how softly it changes.
    setFace(name, seconds = 0.35) { if (!face) return; if (asleep) awake = name; else face.set(name, seconds); },
    set face(name) { this.setFace(name); },
    get face() { return face ? (asleep ? awake : face.name) : null; },
    get faces() { return face ? face.names : []; },
    set blinks(on) { if (face) face.blinks = on; },
    set look(v) { lookAt = v; },
    // 'sitEdge': how far the floor is below the character's root (meters)
    set floorBelow(v) { floorBelow = v; },
    // where the hands work (character space: a Vector3, or null) - poses work, spanner, putDown, roof, lean, give
    set workAt(v) { workAt = v || null; },
    // a box held with both hands (pose 'carry'): its size { w, h, d } (null = a parcel). carryAt: where the middle of
    // the box is right now, in the character's own space (null when no box is held this frame)
    set carry(c) { carrySize = c || null; },
    get carryAt() { return carryOn ? carryAt : null; },
    // a hand that holds something by its handle: tag 'L' or 'R', how far the fingers close (degrees, 0 = normal)
    setGrip(tag, curl) { grip[tag === 'L' ? 0 : 1] = curl || 0; },
    get mode() { return mode; },
    get swimming() { return swimming; },
    // where the stroke is (0..1, one stroke = both arms once) - for the splash of each hand
    get stroke() { return SW.ph; },
    set drive(d) { drive = d; },
    // for tests: is a foot on the ground, and where (world)
    get feet() { return step.map((S, q) => ({ planted: S.planted, x: S.wx, z: S.wz, knee: foot[q].knee })); },
    get phase() { return st.phase; },
    // the action layer (animStates.js): fn(OV, dt), called every frame after walking and standing
    set overlay(fn) { overlay = fn || null; },
    // how much the character crouches (0..1): the step gets short and careful (set by the action layer)
    set crouch(v) { st.crouch = clamp(v, 0, 1); },
    // the state of the feet and the walk, for the ANIM TEST screen
    get gait() { return { moving: st.moving, run: st.run, phase: st.phase, crouch: st.crouch }; },
    // (tests: the hips height in character space, under the rest height when the body sinks)
    get hipsY() { return hipsPos.y - hipsRest.y; },
    get legDims() { return { thighLen, shinLen, thighY: R.thigh_L.head[1], shinY: R.shin_L.head[1], footY: R.foot_L.head[1], ankleH, standLift, k, hipW, footHomeX }; },
  };
}
