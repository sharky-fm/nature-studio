// Side-view reconstruction, Animal Locomotion 706, 707, 716, 720.
// See docs/MOTION.md for the sampling, limits and retargeting method.
// A swing is bracketed by stationary ground contacts. Each key stores
// world travel between the two contacts, clearance in leg lengths, paw
// roll and carpus / hock inclination in radians. All joints use +X forward.
const catStepF=[
  [0,0,0,0],
  [.068,.024,-.473,.424],
  [.224,.055,-.984,.668],
  [.36,.079,-1.341,.574],
  [.56,.088,-1.278,-.123],
  [.757,.086,-.896,-.74],
  [.882,.071,-.445,-.908],
  [.978,.041,-.149,-.87],
  [1,0,0,0]
]
const catStepH=[
  [0,0,0,0],
  [.051,.022,-.442,.172],
  [.212,.062,-.751,-.023],
  [.367,.125,-.789,-.433],
  [.555,.14,-.509,-.846],
  [.734,.113,-.224,-1.175],
  [.854,.076,-.069,-1.339],
  [.97,.034,.026,-1.33],
  [1,0,0,0]
]
const dogTrotF=[
  [0,0,0,0],
  [.018,.026,-.31,.389],
  [.148,.057,-.905,.468],
  [.334,.098,-1.375,.079],
  [.548,.133,-1.256,-.626],
  [.718,.135,-.867,-.858],
  [.842,.109,-.415,-.879],
  [.967,.055,-.088,-.736],
  [1,0,0,0]
]
const dogTrotH=[
  [0,0,0,0],
  [.038,.035,-.549,.552],
  [.185,.076,-.801,.453],
  [.342,.088,-.559,.066],
  [.53,.08,-.301,-.358],
  [.706,.063,-.192,-.507],
  [.831,.041,-.086,-.36],
  [.964,.022,.005,-.33],
  [1,0,0,0]
]
const dogRunF=[
  [0,0,0,0],
  [.061,.084,-1.13,.603],
  [.232,.13,-1.542,.328],
  [.383,.159,-1.703,-.071],
  [.566,.167,-1.496,-.487],
  [.744,.175,-.975,-.802],
  [.88,.179,-.275,-.966],
  [.986,.113,.001,-.902],
  [1,0,0,0]
]
const dogRunH=[
  [0,0,0,0],
  [.044,.11,-.808,.724],
  [.204,.186,-1.418,.775],
  [.372,.2,-1.285,.273],
  [.55,.192,-.75,-.248],
  [.716,.173,-.395,-.492],
  [.849,.126,-.239,-.524],
  [.972,.066,-.119,-.448],
  [1,0,0,0]
]
const catRunF=[
  [0,0,0,0],
  [.078,.103,-.642,.769],
  [.281,.17,-1.254,.492],
  [.429,.236,-1.584,-.022],
  [.586,.287,-1.366,-.742],
  [.74,.277,-.927,-1.085],
  [.863,.226,-.436,-1.118],
  [.978,.127,-.102,-1.076],
  [1,0,0,0]
]
const catRunH=[
  [0,0,0,0],
  [.048,.108,-.9,.891],
  [.199,.179,-1.58,.718],
  [.349,.199,-1.704,.22],
  [.526,.192,-1.363,-.407],
  [.689,.193,-.658,-.87],
  [.809,.173,-.167,-1.059],
  [.959,.099,-.004,-1.153],
  [1,0,0,0]
]

// One gallop cycle from first fore contact. Span ratio and vertical
// displacements for pelvis, shoulder and head, relative to neutral.
const catBack=[
  [1.089,-.128,-.11,-.281],
  [1.035,-.087,-.13,-.303],
  [.943,-.057,-.155,-.311],
  [.802,-.017,-.163,-.311],
  [.776,-.029,-.213,-.327],
  [.799,-.056,-.25,-.329],
  [.869,-.091,-.282,-.329],
  [.945,-.122,-.278,-.297],
  [.988,-.163,-.229,-.271],
  [1.073,-.19,-.17,-.273],
  [1.121,-.2,-.103,-.26],
  [1.128,-.166,-.091,-.272]
]
const dogBack=[
  [1.09,-.118,-.065,-.165],
  [1.003,-.096,-.089,-.205],
  [.882,-.059,-.118,-.205],
  [.881,-.05,-.097,-.182],
  [.905,-.047,-.083,-.183],
  [.913,-.031,-.058,-.137],
  [.975,-.05,-.046,-.126],
  [1.062,-.101,-.053,-.142]
]

export const step={front:catStepF,hind:catStepH}
export const trot={front:dogTrotF,hind:dogTrotH}
export const dogRun={front:dogRunF,hind:dogRunH,back:dogBack,land:[0,.149,.734,.61]}
export const catRun={front:catRunF,hind:catRunH,back:catBack,land:[0,.151,.593,.486]}

// Brown et al. (2018), Fig. 6, CC0. One hind limb's mean 3D walk.
// Hip, stifle and tarsal flexion-extension, then hip abduction, in tenths
// of a degree. Phase starts with contact of the hind paw in question.
export const catAngles=[
  [878,1372,1164,60],[886,1337,1132,34],[896,1315,1119,39],[918,1323,1129,45],
  [944,1331,1148,45],[980,1328,1166,46],[1027,1311,1169,35],[1082,1289,1168,33],
  [1140,1280,1174,19],[1197,1300,1198,17],[1258,1336,1240,16],[1295,1349,1298,14],
  [1250,1275,1321,45],[1145,1127,1233,67],[1041,1050,1149,73],[959,1038,1082,101],
  [881,1071,1038,136],[848,1182,1055,142],[855,1333,1130,113],[870,1407,1196,86]
]

// Forward reconstruction of the hind swing from the angular profile,
// with stationary endpoints. World travel, lift / hip height, pad pitch.
export const catHindStep=[
  [0,0,0],[.033,.036,-.207],[.108,.089,-.438],[.218,.114,-.561],
  [.342,.116,-.597],[.481,.113,-.527],[.63,.108,-.391],[.771,.092,-.243],
  [.894,.067,-.076],[.972,.038,.019],[1,0,0]
]

// Cubic interpolation with reflected endpoint samples for contact, and
// wrapped neighbours for continuous axial motion. No per-frame arrays.
export function readTrack(track,phase,lane,loop=false) {
  const end=track.length-1,count=loop?end+1:end
  const p=phase*count,i=Math.min(count-1,Math.floor(p)),j=(i+1)%track.length
  const f=p-i
  const a=track[i?i-1:loop?end:1][lane],b=track[i][lane],c=track[j][lane]
  const d=track[loop?(i+2)%track.length:i+1===end?i:i+2][lane]
  return b+.5*f*(c-a+f*(2*a-5*b+4*c-d+f*(3*(b-c)+d-a)))
}
