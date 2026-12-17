import * as THREE from 'three';
import { clamp, smooth, mix } from './core.js';
import { springMaterial, stem, dewDrops } from './seed-mesh.js';
import { seedLeaf, firstLeaf } from './seed-blade.js';
import { rootFuzz, rootFibres, traceStem } from './seed-root.js';
import { createHandoff } from './seed-handoff.js';

const V = THREE.Vector3;
const ease = (lo, hi, v) => smooth((v - lo) / (hi - lo));

/**
 * Germinating Japanese maple. Local geometry is in millimetres and all
 * returned landmarks are live Vector3s in world metres. The shell and the
 * seedling share a clock, from the initial split through the first leaves.
 */
export function createSeedling({ seed = 42, landing = new V(), normal, heading, ground } = {}) {
  const group = new THREE.Group();
  group.name = 'Maple · germination';
  const base = ground ? ground(landing.x, landing.z) : landing.y;
  group.position.set(landing.x, base, landing.z);
  group.scale.setScalar(.001);
  const yaw = heading && Math.hypot(heading.x, heading.z) > .001 ? Math.atan2(heading.z, heading.x) : 0;
  group.rotation.y = -yaw;
  const ca = Math.cos(yaw), sa = Math.sin(yaw);
  const localY = (x,z) => {
    const dx = ca * x - sa * z, dz = sa * x + ca * z;
    if (ground) return 1000 * (ground(landing.x + dx * .001, landing.z + dz * .001) - base);
    return normal ? -(normal.x * dx + normal.z * dz) / Math.max(.01, normal.y) : 0;
  };
  const clock = new THREE.Vector2();
  const material = springMaterial(clock);
  const cot = [seedLeaf(group,material,false), seedLeaf(group,material,true)];
  const leaves = [firstLeaf(group,material,false,seed), firstLeaf(group,material,true,seed)];
  const dew = dewDrops(group,cot[0].mesh,leaves[0].mesh);
  const root = stem(group,material,'Radicle',42,12,1);
  const hip = stem(group,material,'Hypocotyl',52,16);
  const shoot = stem(group,material,'Epicotyl',22,12,4);
  const trace = traceStem(localY);
  const fibres = rootFibres(group, material, seed);
  const fuzz = rootFuzz(group, material, seed);
  const overlap = createHandoff(ground);
  const tip = new V(), rootTip = new V(), node = new V(), kernel = new V();
  const bud = new V(), crown = new V(), nut = new V();
  const seedling = { group, tip, seed:kernel, node, rootTip, height:0, setTime, handoff, dispose };
  function world(out, point) {
    return out.copy(point).multiplyScalar(.001).applyQuaternion(group.quaternion).add(group.position);
  }
  const cotTips = [new V(), new V()], bladeTips = [new V(),new V()];
  Object.assign(seedling,{ cotTips, bladeTips });
  const arch = new V(), restAnchor = trace.anchor.clone();
  let lastTime = -1, lastAge = -1, disposed = false;
  function develop(t, age) {
    const hand = age > .014;
    const take = ease(.014,.021,age);
    const life = 1 - ease(.020,.031,age);
    const cotLife = 1 - ease(.022,.043,age);
    const bladeLife = 1 - ease(.031,.055,age);
    const wilt = ease(.020,.051,age);
    clock.set(t,wilt);
    group.visible = t > .001 && age < .055;
    trace.anchor.copy(restAnchor);
    trace.pose(t,nut,bud,crown);
    if (hand) {
      for (const point of trace.curve.points) overlap.place(point,group,take);
      bud.copy(trace.curve.points[0]);
      overlap.place(crown,group,take);
    }
    const out = ease(0,.202,t);
    const swell = ease(.025,.29,t);
    const stiffen = ease(.35,.93,t);
    // The tip runs over damp soil, turns into a crack, then sends finer
    // roots out on alternating sides. The exposed base retains its fuzz.
    if (out>0 && life>.001) {
      hip.update((u,p) => {
        trace.curve.getPoint(u*out,p);
        const point = mix(.04,1,ease(0,.12,1-u));
        const taper = mix(point,1,ease(.194,.24,t));
        const node = .31*Math.exp(-u*u*163);
        const radius = .295 + .224*swell + .288*stiffen + node + .10*u;
        return life*taper*radius*ease(0,.07,t);
      });
    } else hip.mesh.visible=false;
    const rooted = ease(.202,.579,t);
    const depth = Math.min(1,1.26*Math.sqrt(rooted));
    if (depth>0 && life>.001) {
      const dx = trace.anchor.x-restAnchor.x, dz = trace.anchor.z-restAnchor.z;
      root.update((u,p)=>{
        trace.underground.getPoint(u*depth,p);
        p.x += dx*(1-u); p.z += dz*(1-u);
        return life*(.541 + .264*stiffen)*(.045+.955*(1-u)**.83)*ease(.202,.248,t);
      });
      world(rootTip,root.knots.at(-1));
    } else {
      root.mesh.visible = false;
      world(rootTip,out>0 ? hip.knots.at(-1) : bud);
    }
    fibres(t,root,life);
    fuzz(t,root,life);
    const expand = ease(.664,.985,t);
    if (expand>.0001 && life>.001) {
      shoot.update((u,p)=>{
        p.lerpVectors(bud,crown,u);
        arch.set(-.61,-.02,.56).multiplyScalar(Math.sin(u*Math.PI)*expand * (1-take));
        p.add(arch);
        return life*ease(.664,.786,t)*(.562-.161*u+.191*u**7);
      });
    } else shoot.mesh.visible=false;
    // The two pairs form at different nodes and face at right angles.
    const yaw = .043 + .441 * ease(.475,.82,t);
    for (let i=0; i<2; i++) {
      cot[i].update(t,bud,yaw,cotLife,wilt);
      leaves[i].update(t,crown,yaw,bladeLife,wilt);
      world(cotTips[i],cot[i].tip);
      world(bladeTips[i],leaves[i].tip);
    }
    dew.update(t,age);
    world(node,bud);
    world(tip,crown);
    world(kernel,nut);
    let high = Math.max(0,bud.y,crown.y);
    for (const part of group.children) {
      if (!part.visible) continue;
      const array = part.geometry.attributes.position.array;
      for (let i=1; i<array.length; i+=3) high = Math.max(high,array[i]);
    }
    seedling.height = high*.001;
    lastTime = t; lastAge = age;
    return seedling;
  }
  function setTime(time) {
    const t = clamp(time);
    if (disposed || (lastTime===t && lastAge===0)) return seedling;
    return develop(t,0);
  }
  function handoff(rig) {
    if (disposed) return false;
    const age = rig.tree.age;
    if (age >= .060) {
      group.visible=false;
      lastAge=age;
      return false;
    }
    overlap.align(rig,group);
    if (lastTime!==1 || lastAge!==age) develop(1,age);
    return group.visible;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const mesh of group.children) mesh.geometry.dispose();
    dew.dispose();
    material.dispose();
    group.removeFromParent();
  }
  return setTime(0);
}
