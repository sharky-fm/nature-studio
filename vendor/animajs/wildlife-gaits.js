import {animalSpecies} from './animals.js'

// Growth uses the actual proportions of both rigs. Columns are the juvenile
// multiplier at birth and handover, then juvenile / adult standing hip height
// and body length, first for females and optionally for males. Exclude antlers,
// plumes and trailing tails. These constants also work in a headless world.
const growth={
  'red-deer-calf':          [.74,1.29,.616,.52,.528,.426],
  'roe-fawn':               [.74,1.28,.625,.576,.604,.551],
  'boar-piglet':            [.62,1.55,.452,.428,.398,.35],
  leveret:                  [.56,1.45,.46,.484],
  'rabbit-kit':             [.54,1.14,.764,.699],
  foal:                     [.85,1.22,.743,.535],
  calf:                     [.79,1.27,.587,.473,.622,.447],
  lamb:                     [.7,1.3,.61,.545,.531,.456],
  'goat-kid':               [.73,1.38,.53,.446,.479,.364],
  piglet:                   [.63,1.7,.376,.317],
  kitten:                   [.6,1.36,.525,.591],
  'persian-kitten':         [.6,1.32,.579,.615],
  'norwegian-forest-kitten':[.6,1.39,.532,.56],
  'siamese-kitten':         [.6,1.38,.536,.578],
  chick:                    [.65,1.82,.316,.367,.212,.219],
}
const ease=t=>t<=0?0:t>=1?1:t*t*(3-2*t)
export function grow(a,p) {
  // Preserve the logical life-stage scale. Measure the rendered body, its
  // stride and the social clearance in the units of the current model.
  a.scale=.54+.46*Math.min(1,a.age)
  const row=growth[a.grewFrom??a.key]
  if(!row||!p.juvenile&&!a.grewFrom) {
    a.rigScale=a.rigLength=a.scale
    return
  }
  const i=a.sex==='m'&&row.length===6?4:2
  const y=row[i],x=row[i+1],end=row[1]
  // Foals grow into their long legs. Divide the change in aspect between
  // the two rigs instead of doubling the barrel length in a single frame.
  const aspect=Math.sqrt(y/x)
  if(!a.grewFrom) {
    a.rigScale=row[0]+(end-row[0])*ease(a.age)
    a.rigLength=a.rigScale*(1+(aspect-1)*ease((a.age-.32)/.68))
  } else {
    const remaining=1-ease((a.age-1)/.47)
    a.rigScale=1+(end*y-1)*remaining
    a.rigLength=1+(end*aspect*x-1)*remaining
    if(!remaining)a.grewFrom=null
  }
}

// Seconds per walk cycle, walk distance and gallop distance (metres).
// Authoring and the asset-free simulation use the same calibration.
export const hoofMeasures={
  'red-deer':         [1.41,1.2,2.96],
  'red-hind':         [1.23,1.13,2.77],
  'red-deer-calf':    [1.086,.679,1.81],
  'roe-deer':         [1.02,.827,2.59],
  'roe-doe':          [.973,.793,2.44],
  'roe-fawn':         [.993,.486,1.47],
  'fallow-deer':      [1.07,1.022,2.76],
  'fallow-doe':       [1.04,.875,2.31],
  'sika-deer':        [1.13,.895,2.52],
  chamois:            [1.13,.701,2.29],
  'alpine-ibex':      [1.331,.77,2.52],
  mouflon:            [1.104,.773,2.36],
  'european-bison':   [1.454,1.70,3.98],
  'eurasian-elk':     [1.412,1.65,4.23],
  reindeer:           [1.16,1.224,3.21],
  'wild-boar':        [1.037,.847,2.12],
  'wild-sow':         [.913,.726,1.84],
  'boar-piglet':      [.642,.386,1.05],
  horse:              [1.147,1.818,4.478],
  'grey-horse':       [1.136,1.793,4.391],
  'draft-horse':      [1.281,1.571,4.188],
  pony:               [1.052,1.074,2.88],
  foal:               [1.017,1.153,3.24],
  donkey:             [1.182,1.239,3.149],
  cow:                [1.305,1.511,3.461],
  'simmental-cow':    [1.323,1.399,3.361],
  'highland-cow':     [1.317,1.121,3.22],
  bull:               [1.388,1.491,3.737],
  calf:               [.891,.916,2.204],
  'water-buffalo':    [1.41,1.39,3.275],
  sheep:              [.884,.786,2.098],
  ram:                [.963,.896,2.349],
  lamb:               [.666,.486,1.429],
  goat:               [1.047,.798,2.234],
  'billy-goat':       [1.136,.857,2.556],
  'goat-kid':         [.727,.41,1.217],
  alpaca:             [1.083,.939,2.681],
  llama:              [1.19,1.154,2.909],
  pig:                [.902,.751,2.021],
  'saddleback-pig':   [1.028,.813,2.084],
  piglet:             [.618,.381,1.07],
}
const trotFactor={horse:1.451,'grey-horse':1.457,'draft-horse':1.361,foal:1.481,pig:1.16,'saddleback-pig':1.16,piglet:1.16,'boar-piglet':1.16,
  'wild-boar':1.16,'wild-sow':1.16,'european-bison':1.18}
const equines=new Set(['horse','grey-horse','draft-horse','pony','foal','donkey'])

// A 65 mm cycle at 20 m/min takes 195 ms. Adapt its scale and contact
// window to the other four ground walkers, with separate running distances.
// Walk distance, duration, fore duty, hind duty, ipsilateral lag, run distance.
export const smallMeasures={
  'wood-mouse':      [.065,.196,.521,.559,.413,.091],
  'common-vole':     [.046,.243,.599,.627,.376,.071],
  'common-shrew':    [.038,.184,.539,.574,.416,.056],
  'edible-dormouse': [.077,.435,.659,.683,.337,.108],
  'european-mole':   [.038,.474,.578,.679,.318,.053]
}

// Seconds per full walk, then walk, trot, gallop and bound travel in metres.
export const prowlMeasures={
  badger:          [.79,.316,.465,.683,.667],
  'pine-marten':   [.573,.309,.438,.718,.794],
  'stone-marten':  [.599,.283,.418,.694,.773],
  polecat:         [.569,.241,.374,.626,.714],
  stoat:           [.402,.134,.198,.315,.374],
  'least-weasel':  [.337,.097,.14,.233,.267],
  otter:           [.698,.357,.511,.786,.943,.61],
}

// Walk distance, duration and fast travel per cycle. The last column
// for semiaquatic species is distance per swim stroke.
export const bankMeasures={
  'alpine-marmot': [.18,.617,.342],
  'european-hamster': [.108,.368,.176],
  'european-ground-squirrel': [.118,.414,.207],
  'eurasian-beaver': [.279,.717,.459],
  muskrat: [.152,.487,.253],
  coypu: [.219,.575,.349],
  'water-vole': [.092,.383,.161],
}

// Bound period, distance per bound and full running stride, all in SI.
// The hind feet work as a pair. The forefeet take weight one at a time.
export const boundMeasures = {
  'brown-hare': [.701,.486,1.237],
  'wild-rabbit': [.587,.315,.79],
  'red-squirrel': [.489,.228,.468],
  hedgehog: [.703,.116,.116],
  leveret: [.471,.198,.491],
  'rabbit-kit': [.454,.176,.463],
  'mountain-hare': [.632,.414,1.074],
  'domestic-rabbit': [.553,.288,.695],
  'lop-rabbit': [.616,.303,.737]
}

// Ground coverage in one ordinary walk or bound. Juveniles have their
// own tracks rather than a sped-up adult gait.
export const walk={
  'persian-cat':0.277,
  'persian-kitten':0.148,
  'norwegian-forest-cat':0.436,
  'norwegian-forest-kitten':0.213,
  'siamese-cat':0.405,
  'siamese-kitten':0.207,
  'domestic-cat':.416,kitten:.19,wildcat:.46,lynx:.8,'red-fox':.605,wolf:1.126,
  'brown-bear':1.31,raccoon:.374,'raccoon-dog':.412,'golden-jackal':.784,
  'shepherd-dog':.933,'border-collie':.783,dachshund:.265,
  rooster:.174,hen:.111,chick:.036,turkey:.231,'guinea-fowl':.136,pheasant:.19,'pheasant-hen':.149,
  'grey-partridge':.086,'common-quail':.054,capercaillie:.212,'black-grouse':.151,
  'hazel-grouse':.116,'rock-ptarmigan':.098
}
// Foot travel per radian of yaw. Solitary hunters have no herd clearance.
export function pivotRadius(p) {
  return p.clearance?p.clearance*1.078:animalSpecies[p.key].motion==='stride'?walk[p.key]*.53:0
}
export function travelGait(key,p,state,speed,afloat=true) {
  const {motion}=animalSpecies[key]
  const fast=speed>p.speed*1.418,race=speed>p.speed*2.941
  if(smallMeasures[key])return fast?'run':'walk'
  if(motion==='hoof')return race?equines.has(key)&&speed<p.speed*4.75?'canter':'gallop':fast?'trot':'walk'
  if(motion==='stride')return state==='stalk'&&key!=='brown-bear'?'stalk':race?'run':fast?'trot':'walk'
  if(afloat&&(motion==='paddle'||key==='otter'))return 'swim'
  if(motion==='prowl')return race?key==='badger'?'run':'bound':fast?'trot':'walk'
  if(motion==='bound')return fast?'run':'bound'
  return motion==='amble'&&key!=='hedgehog'&&fast?'run':'walk'
}

export function gallopLength(key,run) {
  return run*(key==='foal'?1.187:equines.has(key)?1.365:1)
}

export const trotLength=(key,stride)=>stride*(trotFactor[key]??1.324)

// Distance per full cycle, not the distance between two opposite feet.
// This stays independent of whether the actor is in the view frustum.
export function strideLength(key,profile,state,speed=0,afloat=true) {
  const foot=walk[key],hoof=hoofMeasures[key]
  if(smallMeasures[key])return smallMeasures[key][travelGait(key,profile,state,speed,afloat)==='run'?5:0]
  if(bankMeasures[key])return bankMeasures[key][travelGait(key,profile,state,speed,afloat)==='walk'?0:2]
  if(prowlMeasures[key]){
    const gait=travelGait(key,profile,state,speed,afloat)
    return prowlMeasures[key][gait==='swim'?5:gait==='bound'?4:gait==='run'?3:gait==='trot'?2:1]
  }
  if(boundMeasures[key])return boundMeasures[key][travelGait(key,profile,state,speed,afloat)==='run'?2:1]
  if(!foot&&!hoof)return Math.max(.02,profile.speed*.76)
  const gait=travelGait(key,profile,state,speed,afloat)
  if(hoof){
    if(gait==='canter')return hoof[2]*.747
    if(gait==='gallop')return gallopLength(key,hoof[2])
    if(gait==='trot')return trotLength(key,hoof[1])
    return hoof[1]
  }
  if(gait==='walk'||gait==='swim')return foot
  const {motion}=animalSpecies[key]
  if(motion==='stride')return foot*(gait==='stalk'?.669:gait==='trot'?1.352:2.174)
  return foot*(gait==='run'?1.79:1)
}
