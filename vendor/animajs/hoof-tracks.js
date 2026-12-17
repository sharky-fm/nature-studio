// Fitted over eleven complete cycles of the unrestrained Warmblood in
// Byström et al. (2018), S1 Video, CC BY. See docs/MOTION.md for credit,
// measurements and limits. Lengths are thousandths of wither height and
// rotations are milliradians. No footage or tracking model is needed at run time.

// Trot, left hind touchdown. Equal weight per horse, mirrored half cycles,
// fitted to the first three odd harmonics of 1,651 normalised strides.
// Byström et al. (2023), Supplementary Data 1. See docs/MOTION.md.
export const trotRoll=[
  [26],[21],[11],[22],[44],[62],[72],[70],[43],[-1],
  [-26],[-21],[-11],[-22],[-44],[-62],[-72],[-70],[-43],[1]
]

// From left hind touchdown, thorax / hindquarter heave, unilateral iliac
// rise and hip advance, then poll heave and reach.
export const horseBack=[
  [8,-14,-7,14,-11,7],
  [12,-23,-1,15,-23,13],
  [8,-19,10,13,-21,12],
  [0,-3,18,7,-7,4],
  [-8,14,16,-1,11,-7],
  [-12,23,8,-7,23,-13],
  [-8,19,4,-10,21,-12],
  [0,3,6,-12,7,-4],
  [8,-14,7,-14,-11,7],
  [12,-23,1,-15,-23,13],
  [8,-19,-10,-13,-21,12],
  [0,-3,-18,-7,-7,4],
  [-8,14,-16,1,11,-7],
  [-12,23,-8,7,23,-13],
  [-8,19,-4,10,21,-12],
  [0,3,-6,12,7,-4]
]

// From touchdown of the limb in question, the anteroposterior and vertical
// travel of its socket and first joint, then the inclinations of the
// cannon and pastern from vertical.
export const horseFore=[
  [46,3,96,-13,-399,371],
  [40,-3,69,-12,-298,377],
  [28,-6,41,-10,-238,379],
  [27,4,39,3,-71,384],
  [31,21,41,19,103,300],
  [25,22,28,20,159,149],
  [12,5,5,15,247,87],
  [-5,-8,-28,10,376,48],
  [-30,-12,-59,4,457,3],
  [-55,-12,-85,1,579,-120],
  [-67,-11,-103,-1,703,-538],
  [-59,-11,-89,-9,683,-959],
  [-34,-9,-46,-12,578,-925],
  [-8,1,-8,-3,361,-746],
  [14,9,26,-1,-66,-357],
  [34,8,73,-10,-405,122]
]
export const horseHind=[
  [21,-30,99,-7,-456,573],
  [20,-36,79,-23,-432,846],
  [11,-12,49,-12,-328,835],
  [3,20,24,11,-204,656],
  [-5,34,1,20,-100,588],
  [-10,30,-23,17,18,561],
  [-11,23,-36,13,139,535],
  [-8,11,-38,4,263,423],
  [-8,-8,-47,-13,403,259],
  [-11,-24,-69,-23,459,7],
  [-14,-23,-83,-19,379,-247],
  [-13,-10,-71,-9,252,-808],
  [-4,3,-36,0,81,-623],
  [5,13,8,9,-170,-205],
  [9,13,52,18,-374,101],
  [14,-4,89,14,-441,508]
]

// Swing travel per stride, vertical clearance and rotation of the hoof.
export const horseStepF=[
  [0,0,-638],
  [56,50,-1020],
  [140,59,-1310],
  [246,58,-1380],
  [346,53,-1240],
  [441,48,-1120],
  [535,46,-1040],
  [628,48,-935],
  [723,54,-650],
  [819,56,-310],
  [906,46,-12],
  [979,24,109],
  [1000,0,0]
]
export const horseStepH=[
  [0,0,-543],
  [28,39,-826],
  [64,56,-1129],
  [125,62,-1278],
  [209,60,-1178],
  [314,56,-967],
  [427,53,-797],
  [535,52,-681],
  [646,50,-484],
  [765,44,-248],
  [878,31,-41],
  [968,15,44],
  [1000,0,0]
]

// Phase-averaged left and right distal-limb angles. Digitised from
// Tijssen et al. (2021), Fig. 7, CC BY. Referenced to midstance and
// converted to milliradians in the +X, Y-up coordinate system. Sample
// from the touchdown of this limb. Join the ends before wrapping.
export const cattleCannon=[
  [-386,-382],[-396,-377],[-372,-372],[-317,-344],[-249,-283],
  [-180,-205],[-107,-109],[-34,-11],[41,86],[118,182],
  [198,283],[275,374],[367,456],[520,497],[750,440],
  [773,303],[564,60],[108,-225],[-266,-370],[-423,-404]
]

// Short arcs under the body, guided by the score-0 side view in
// Higaki et al. (2025), supplementary video 1. Hoof travel is measured
// between world contacts, with the animal's translation restored.
export const cattleStepF=[
  [0,0,-432],[51,47,-879],[164,72,-1152],[307,76,-1007],
  [452,63,-808],[601,48,-526],[765,47,-213],[924,36,47],[1000,0,0]
]
export const cattleStepH=[
  [0,0,-399],[39,32,-631],[149,51,-808],[271,54,-841],
  [419,47,-776],[578,39,-584],[767,34,-322],[927,26,-67],[1000,0,0]
]
