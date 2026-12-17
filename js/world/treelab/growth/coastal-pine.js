import { point, radius, mix, smooth } from './core.js';

// An old Japanese black pine on a headland. The exposed face has lost
// leaders. The windswept crown is still carried on live horizontal arms.
// Only the first three nodes of a limb are free of permanent foliage.
const { sin, cos, exp, atan2, hypot } = Math;
export function coastalPine(tree, trunk, axes) {
  const rnd = tree.rng(18253);
  const p = trunk.points;
  const w = rnd(.84,1.07), turn = rnd(-.19,.16);
  p[1].x -= .046*w;
  p[2].x -= .124*w;
  p[2].z -= .022 + turn*.2;
  p[3].x -= .344*w;
  p[3].z -= .139 + turn*.1;
  p[4].x -= .38*w;
  p[4].z -= .066 - turn*.42;
  p[5].x -= .145*w;
  trunk.radii[1] *= 1.046;
  trunk.radii[2] *= .961;
  trunk.radii[3] *= .932;
  trunk.radii[5] *= .947;
  trunk.knots = [[2.63, .409, .237],[4.29,-1.09,.254],[6.17,.458,.228],[8.1,-.31,.234],[10.9,.34,.17]];

  // A second low leader takes a wide bend before levelling off. Choose
  // from the windward branches using the position of the first fork.
  let best = -Infinity, second;
  for (let k = 1; k <= 4; k++) {
    const a = axes[k][0], q = a.points[3];
    const score = q.x + .51*q.z - .164*k;
    if (score > best) { second = a; best = score; }
  }
  for (let k = 1; k < axes.length; k++) {
    const a = axes[k][0], path = a.points, r = a.radii;
    const end = path[3];
    const rand = tree.rng(a.id+17353);
    if (second === a) {
      a.at = 1.87;
      path[0] = point(trunk, a.at);
      const p = path[0], dx = end.x-p.x, dz = end.z-p.z;
      const d = Math.max(.15,hypot(dx,dz));
      const s = rand(-.165,.203);
      path[1].set(p.x + dx*.304 - s*dz/d, mix(p.y,end.y,.394), p.z+dz*.304 + s*dx/d);
      path[2].set(p.x + dx*.584 + s*dz/d, mix(p.y,end.y,.855), p.z+dz*.584 - s*dx/d);
      r[0] = .282;
      r[1] = .245;
      r[2] = mix(.207,r[3],.31);
      a.knots = [[1.416,-.472,.38]];
    } else {
      path[0] = point(trunk,a.at);
      const start = path[0], theta = atan2(end.z-start.z,end.x-start.x);
      const dx = sin(theta), dz = -cos(theta);
      const flex = rand(-.175,.162) * Math.min(1, start.distanceTo(end)/1.73);
      const lift = rand(-.17,.182)*Math.min(1,r[0]*6);
      path[1].x += dx*flex; path[2].x -= dx*flex*.64;
      path[1].z += dz*flex; path[2].z -= dz*flex*.64;
      path[1].y += lift; path[2].y -= lift*.61;
      r[0] *= .932;
      r[1] *= 1.027;
      r[2] *= .934;
    }
  }

  if (tree.lod === 2) return;
  // Empty spurs on and below the crown recall storm damage and the
  // shedding of shaded branches. Their birth dates keep a sapling clean.
  let next = 51500;
  function remnant(parent,at,direction,reach,rise,width,birth,steps=4) {
    const start = point(parent,at);
    const id = next++, rand = tree.rng(id);
    const path = [], sweep = rand(-.137,.196);
    const arch = rand(-.138,.119);
    const tip = rand(.252,.459), r = Math.min(width,radius(parent,at)*.745);
    const a = sin(direction), b = cos(direction);
    for (let j=1;j<=steps;j++) {
      const u = j/steps, w = sin(Math.PI*u);
      const cross = (sweep*w + rand(-.063,.066))*reach;
      const h = start.y + rise*u + reach*(arch*w + rand(-.056,.055));
      path.push([start.x + b*reach*u + a*cross,h,start.z+a*reach*u - b*cross,
        r*mix(1,tip,u)*rand(.923,1.107)]);
    }
    const spur = tree.axis(parent,at,path,r,{
      id, kind:'snag', order:Math.min(parent.order+1,3), birth, duration:.175,
    });
    if (parent.kind === 'snag') {
      spur.exposedBase = true;
      if (!tree.lod && parent.order === 1) {
        parent.spurHost = true;
        spur.grainStart = .25 + .75 * at / (parent.points.length - 1);
      }
    }
    return spur;
  }
  const side = remnant(trunk,3.17,3.512,1.093,.198,.152,.314);
  remnant(side,3.1,2.94,.374,.273,.052,.396,3);
  remnant(trunk,4.079,5.382,.763,.216,.13,.374);
  remnant(trunk,5.011,1.611,.597,.314,.122,.339);
  remnant(trunk,7.15,3.011,.783,-.057,.081,.398);
  remnant(trunk,10.62,1.203,.63,.024,.071,.344);
  for (let k = 1; k <= 13; k++) {
    const [axis, theta] = axes[k], rand = tree.rng(8115+k);
    const bearing = theta + (k%2 ? -1 : 1) * rand(.79,1.415);
    const u = rand(1.725,3.075);
    const width = Math.min(.074, radius(axis,u) * rand(.261,.369));
    const reach = rand(.357,.748)*Math.min(1,width/.046);
    const spur = remnant(axis,u,bearing,reach,reach*rand(-.396,.692),width,rand(.316,.481));
    if (k % 3 !== 1) {
      remnant(spur,rand(1.58,3.341),bearing+.78,reach*.484,reach*.325,width*.421,.486,3);
    }
    const a = rand(4.23,5.86);
    if (k<10) remnant(axis,a,theta-.72,rand(.22,.67),rand(-.26,.122),width*.613,.479,3);
  }
}

// Black pine bark forms irregular, deeply separated plates. Wider channels
// sweep around the bole and finer cross checks weaken the outer scales.
// The relief is in metres and recedes with younger, smoother bark.
export function pineSkin(axis, tree, phase, ground) {
  const trunk = axis.kind === 'trunk', foot = axis.kind === 'root';
  const shoulder = foot && axis.parentId === 1;
  const old = smooth((tree.age - .056) / .449);
  const seams = trunk ? 21 : foot ? 8 : 11;
  const pattern = phase * .72;
  const skin = { row, sample, delta:0, occlusion:0, lift:0, pinch:0 };
  let along=0, radius=0, strength=0, channel=0, taper=0, root=0;
  let nyX=0, nyY=0, soil=0, turn=0, weakness=0, bend=0;
  function row(q,r,p,x,y,distance) {
    along=distance;
    radius=Math.max(.001,r);
    strength=old*smooth(r/.047);
    nyX=x.y; nyY=y.y;
    channel=Math.min(trunk ? .042 : .029, radius*(trunk ? .106 : .115))/radius;
    taper=trunk || foot ? 0 : .088*smooth((q-2.14)/2.2)*(1-smooth((q-5.32)/2.4));
    turn=.227*sin(distance*2.107+pattern)+.21*sin(distance*4.27-phase);
    weakness=sin(distance*6.1+.76*phase);
    bend=.33*sin(distance*2.8+pattern);
    if (foot) {
      const y0=ground ? ground(p.x,p.z) : 0;
      soil=(p.y-y0)/radius;
      root=shoulder ? smooth((q-.52)/.87)*(1-smooth((q-1.82)/2.17)) : 0;
    }
  }
  function sample(ca,sa,theta) {
    const up=nyX*ca+nyY*sa;
    const wave=sin(theta*5+phase+.32*along);
    const crack=theta*seams+phase+1.06*wave+turn+.51*sin(theta*3+along*4.93+pattern);
    const groove=exp(2.08*(cos(crack)-1));
    const sheet=cos(along*(trunk ? 16.6 : 24.11)+1.22*wave+2.14*sin(8*theta-phase+turn));
    const edge=exp(4*(sheet-1));
    const deep=groove*(.81+.116*weakness+.073*cos(theta*7+along));
    const gap=Math.min(1,deep+edge*(.36-.24*deep));
    const ridge=.216-gap;
    const swale=cos(theta*4+phase*.851+bend);
    let delta=ridge*channel+.028*swale-taper;
    let shade=.276*gap+.061*smooth(-up);
    if (trunk) {
      const low=1-smooth((along-.53)/1.42);
      const rib=exp((cos(theta*7+turn*.62+pattern)-1)*1.69);
      delta+=low*(.136*swale+.17*rib-.032);
      shade+=low*.128*(1-rib);
      if (along<2) shade+=.056*(1-rib);
    } else if (foot) {
      const slope=root*smooth(.96*up)*(.49+.22*sin(phase*3.71+theta*2));
      skin.lift=strength*slope*up*radius*.953;
      skin.pinch=strength*slope*.264;
      shade+=.285*smooth((.446-soil-up*.62)*.96)+.147*(1-up)*.5;
      delta+=.029*sin(theta*3+turn+pattern);
    }
    skin.delta=strength*delta*(trunk ? .91 : 1);
    skin.occlusion=strength*shade;
  }
  return skin;
}
