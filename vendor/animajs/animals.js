import { insectPacks, insectSpecies, centralEuropeanKeys, packFiles } from './species.js'

export const animalPacks = Object.freeze({
  ...insectPacks,
  litter: 'Soil & leaf litter', mammals: 'Small mammals', amphibians: 'Frogs & salamanders',
  hedges: 'Garden birds', farmland: 'Farmland birds', treetops: 'Woodland birds',
  streets: 'Town birds', raptors: 'Raptors & owls', riverside: 'River birds', waterbirds: 'Swimming birds',
  twilight: 'Twilight flight', freshwater: 'Freshwater fish', gastropods: 'Snails & slugs',
  carnivores: 'Cat & fox', woodlandEdge: 'Woodland mammals', reptiles: 'Lizards & snakes',
  deer: 'Deer & fawns',
  boars: 'Wild boar family',
  highlands: 'Mountains & northern forests',
  mustelids: 'Badger, otter & martens',
  predators: 'Forest carnivores',
  burrows: 'Hares & burrowers',
  riverbank: 'River mammals',
  gamebirds: 'Pheasants & grouse',
  equines: 'Horses & donkey',
  cattle: 'Cattle & buffalo',
  flock: 'Sheep, goats & camelids',
  farmyard: 'Pigs & rabbits',
  companions: 'Dogs & kitten',
  cats: 'Pedigree cats',
  poultry: 'Chickens & farm birds',
})

// Length and open span in cm are art targets for this model, and the beat
// rate is deliberately slowed for display. A profile describes the planform
// and flight style. Habitat packs are loading choices, not occurrence maps.
const birds={
  poultry:[
    ['rooster','Rooster','Gallus gallus domesticus',70,93,'poultry',3.9],
    ['hen','Laying hen','Gallus gallus domesticus',47,74,'poultry',4.7],
    ['chick','Chicken hatchling','Gallus gallus domesticus',16,24,'poultry',7],
    ['turkey','Domestic turkey','Meleagris gallopavo',112,145,'poultry',2.8],
    ['guinea-fowl','Helmeted guineafowl','Numida meleagris',55,72,'poultry',4.1],
    ['domestic-duck','Pekin duck','Anas platyrhynchos domesticus',52,82,'duck',4.5],
    ['domestic-goose','Farm goose','Anser anser domesticus',86,155,'goose',3.1],
  ],
  gamebirds:[
    ['pheasant-hen','Pheasant hen','Phasianus colchicus',58,78,'gamebird',4.45],
    ['grey-partridge','Grey partridge','Perdix perdix',31,48,'gamebird',5.6],
    ['common-quail','Common quail','Coturnix coturnix',18,34,'gamebird',7.2],
    ['capercaillie','Western capercaillie','Tetrao urogallus',90,125,'gamebird',2.7],
    ['black-grouse','Black grouse','Lyrurus tetrix',52,74,'gamebird',4],
    ['hazel-grouse','Hazel grouse','Tetrastes bonasia',36,54,'gamebird',5.3],
    ['rock-ptarmigan','Rock ptarmigan','Lagopus muta',35,55,'gamebird',4.8],
  ],
  hedges:[
    ['robin','European robin','Erithacus rubecula',14,21,'round',6.9],
    ['blackbird','Common blackbird','Turdus merula',25,37,'thrush',5.38],
    ['blue-tit','Eurasian blue tit','Cyanistes caeruleus',11.5,19,'round',8.2],
    ['great-tit','Great tit','Parus major',14,24,'round',7.63],
    ['house-sparrow','House sparrow','Passer domesticus',15,23,'finch',6.4],
    ['wren','Eurasian wren','Troglodytes troglodytes',9.5,14,'wren',8.54],
    ['goldfinch','European goldfinch','Carduelis carduelis',13,24,'finch',7.26],
    ['chaffinch','Common chaffinch','Fringilla coelebs',15,27,'finch',6.57],
  ],
  farmland:[
    ['yellowhammer','Yellowhammer','Emberiza citrinella',16,27,'finch',6.1],
    ['skylark','Eurasian skylark','Alauda arvensis',18,33,'lark',6.83],
    ['white-wagtail','White wagtail','Motacilla alba',18,28,'wagtail',6.28],
    ['starling','Common starling','Sturnus vulgaris',21,39,'starling',6.02],
    ['linnet','Common linnet','Linaria cannabina',13.5,23,'finch',7.08],
    ['tree-sparrow','Eurasian tree sparrow','Passer montanus',13,21,'finch',7.15],
    ['barn-swallow','Barn swallow','Hirundo rustica',19,34,'swallow',5.66],
    ['pheasant','Common pheasant','Phasianus colchicus',81,83,'pheasant',4.45],
  ],
  treetops:[
    ['great-spotted-woodpecker','Great spotted woodpecker','Dendrocopos major',23,38,'woodpecker',5.84],
    ['green-woodpecker','European green woodpecker','Picus viridis',32,46,'woodpecker',5.37],
    ['jay','Eurasian jay','Garrulus glandarius',34,55,'jay',4.71],
    ['nuthatch','Eurasian nuthatch','Sitta europaea',14,25,'nuthatch',6.74],
    ['song-thrush','Song thrush','Turdus philomelos',22,35,'thrush',5.75],
    ['wood-pigeon','Wood pigeon','Columba palumbus',41,76,'pigeon',4.31],
    ['bullfinch','Eurasian bullfinch','Pyrrhula pyrrhula',16,25,'finch',6.23],
    ['cuckoo','Common cuckoo','Cuculus canorus',33,58,'cuckoo',4.84],
  ],
  streets:[
    ['feral-pigeon','Feral pigeon','Columba livia',32,66,'pigeon',5.15],
    ['collared-dove','Eurasian collared dove','Streptopelia decaocto',32,52,'dove',5.23],
    ['house-martin','House martin','Delichon urbicum',13.5,28,'martin',6.45],
    ['swift','Common swift','Apus apus',17,43,'swift',5.21],
    ['magpie','Eurasian magpie','Pica pica',46,57,'magpie',4.96],
    ['carrion-crow','Carrion crow','Corvus corone',48,97,'crow',3.36],
    ['jackdaw','Western jackdaw','Coloeus monedula',34,70,'crow',4.54],
    ['black-redstart','Black redstart','Phoenicurus ochruros',14,25,'wagtail',7.34],
  ],
  raptors:[
    ['buzzard','Common buzzard','Buteo buteo',54,127,'soar',2.93],
    ['red-kite','Red kite','Milvus milvus',63,158,'kite',2.58],
    ['kestrel','Common kestrel','Falco tinnunculus',35,75,'falcon',4.67],
    ['peregrine','Peregrine falcon','Falco peregrinus',44,101,'falcon',4.07],
    ['sparrowhawk','Eurasian sparrowhawk','Accipiter nisus',36,70,'hawk',4.44],
    ['tawny-owl','Tawny owl','Strix aluco',40,94,'owl',3.73],
    ['barn-owl','Barn owl','Tyto alba',35,89,'owl',3.55],
    ['eagle-owl','Eurasian eagle-owl','Bubo bubo',65,166,'owl',2.63],
  ],
  riverside:[
    ['white-stork','White stork','Ciconia ciconia',105,202,'stork',2.52],
    ['crane','Common crane','Grus grus',116,221,'crane',2.36],
    ['grey-heron','Grey heron','Ardea cinerea',96,176,'heron',2.24],
    ['great-egret','Great egret','Ardea alba',94,154,'heron',2.31],
    ['kingfisher','Common kingfisher','Alcedo atthis',16,25,'kingfisher',8.75],
    ['black-headed-gull','Black-headed gull','Chroicocephalus ridibundus',38,99,'gull',3.16],
    ['common-tern','Common tern','Sterna hirundo',34,78,'tern',4.14],
    ['cormorant','Great cormorant','Phalacrocorax carbo',87,142,'cormorant',3.88],
  ],
  waterbirds:[
    ['mallard','Mallard','Anas platyrhynchos',57,88,'duck',5.44],
    ['mute-swan','Mute swan','Cygnus olor',147,228,'swan',2.59],
    ['greylag-goose','Greylag goose','Anser anser',82,163,'goose',3.36],
    ['canada-goose','Canada goose','Branta canadensis',96,172,'goose',3.21],
    ['coot','Eurasian coot','Fulica atra',38,74,'rail',5.1],
    ['moorhen','Common moorhen','Gallinula chloropus',33,54,'rail',5.63],
    ['great-crested-grebe','Great crested grebe','Podiceps cristatus',50,75,'grebe',5.57],
    ['tufted-duck','Tufted duck','Aythya fuligula',44,70,'duck',5.65],
  ],
}
const entries=Object.values(insectSpecies).map(s=>({...s,kind:'insect'}))
entries.push(
  {key:'glow-worm',name:'Common glow-worm',latin:'Lampyris noctiluca',kind:'insect',pack:'litter',motion:'glimmer'},
  {key:'earthworm',name:'Common earthworm',latin:'Lumbricus terrestris',kind:'annelid',pack:'litter',motion:'burrow'},
  {key:'european-mole',name:'European mole',latin:'Talpa europaea',kind:'mammal',pack:'mammals',motion:'dig'},
  {key:'edible-dormouse',name:'Edible dormouse',latin:'Glis glis',kind:'mammal',pack:'mammals',motion:'creep'},
  {key:'common-vole',name:'Common vole',latin:'Microtus arvalis',kind:'mammal',pack:'mammals',motion:'creep'},
  {key:'common-shrew',name:'Common shrew',latin:'Sorex araneus',kind:'mammal',pack:'mammals',motion:'creep'},
  {key:'common-frog',name:'Common frog',latin:'Rana temporaria',kind:'amphibian',pack:'amphibians',motion:'hop'},
  {key:'tree-frog',name:'European tree frog',latin:'Hyla arborea',kind:'amphibian',pack:'amphibians',motion:'hop'},
  {key:'marsh-frog',name:'Marsh frog',latin:'Pelophylax ridibundus',kind:'amphibian',pack:'amphibians',motion:'hop'},
  {key:'fire-salamander',name:'Fire salamander',latin:'Salamandra salamandra',kind:'amphibian',pack:'amphibians',motion:'crawl'},
  {key:'alpine-salamander',name:'Alpine salamander',latin:'Salamandra atra',kind:'amphibian',pack:'amphibians',motion:'crawl'},
)
for(const [pack,rows] of Object.entries(birds)) for(const [key,name,latin,length,span,profile,beat] of rows) {
  const habitat=pack==='waterbirds'||pack==='poultry'&&profile!=='poultry'?'swim':
    pack==='riverside'&&['stork','crane','heron'].includes(profile)?'wade':
    ['poultry','gamebird','pheasant','lark','pigeon','crow','wagtail','gull'].includes(profile)?'ground':'perch'
  const preferred=pack==='raptors'&&profile!=='owl'||['swallow','martin','swift','gull','tern','crane','stork','cormorant'].includes(profile)
  entries.push({key,name,latin,pack,kind:'bird',motion:'bird',length:length*0.01,span:span*0.01,
    profile,beat,habitat,activity:preferred?'flight':habitat})
}
for (const [pack, kind, animals] of [
  ['carnivores','mammal',[
    ['domestic-cat','Domestic cat','Felis catus','stride'],
    ['red-fox','Red fox','Vulpes vulpes','stride'],
  ]],
  ['woodlandEdge','mammal',[
    ['red-squirrel','Eurasian red squirrel','Sciurus vulgaris','bound'],
    ['hedgehog','European hedgehog','Erinaceus europaeus','amble'],
    ['brown-hare','European brown hare','Lepus europaeus','bound'],
    ['wild-rabbit','European rabbit','Oryctolagus cuniculus','bound'],
  ]],
  ['reptiles','reptile',[
    ['sand-lizard','Sand lizard','Lacerta agilis','scuttle'],
    ['wall-lizard','Common wall lizard','Podarcis muralis','scuttle'],
    ['slow-worm','Slow worm','Anguis fragilis','slither'],
    ['grass-snake','Grass snake','Natrix natrix','slither'],
    ['smooth-snake','Smooth snake','Coronella austriaca','slither'],
    ['adder','European adder','Vipera berus','slither'],
  ]],
  ['mammals','mammal',[
    ['wood-mouse','Wood mouse','Apodemus sylvaticus','creep'],
  ]],
  ['gastropods','mollusc',[
    ['roman-snail','Roman snail','Helix pomatia','glide'],
    ['red-slug','Red slug','Arion rufus','glide'],
  ]],
  ['twilight','insect',[
    ['common-mosquito','Common house mosquito','Culex pipiens','swarm'],
    ['common-midge','Plumed midge','Chironomus plumosus','swarm'],
    ['lesser-glow-worm','Lesser glow-worm','Lamprohiza splendidula','signal'],
  ]],
  ['twilight','mammal',[
    ['common-pipistrelle','Common pipistrelle','Pipistrellus pipistrellus','hawking'],
  ]],
  ['freshwater','fish',[
    ['roach','Common roach','Rutilus rutilus','school'],
    ['stickleback','Three-spined stickleback','Gasterosteus aculeatus','school'],
  ]],
  ['deer','mammal',[
    ['red-deer','Red deer stag','Cervus elaphus','hoof'],
    ['red-hind','Red deer hind','Cervus elaphus','hoof'],
    ['red-deer-calf','Red deer calf','Cervus elaphus','hoof'],
    ['roe-deer','Roe deer buck','Capreolus capreolus','hoof'],
    ['roe-doe','Roe deer doe','Capreolus capreolus','hoof'],
    ['roe-fawn','Roe deer fawn','Capreolus capreolus','hoof'],
    ['fallow-deer','Fallow deer buck','Dama dama','hoof'],
    ['fallow-doe','Fallow deer doe','Dama dama','hoof'],
    ['sika-deer','Sika deer','Cervus nippon','hoof'],
  ]],
  ['boars','mammal',[
    ['wild-boar','Wild boar','Sus scrofa','hoof'],
    ['wild-sow','Wild boar sow','Sus scrofa','hoof'],
    ['boar-piglet','Wild boar piglet','Sus scrofa','hoof'],
  ]],
  ['highlands','mammal',[
    ['chamois','Alpine chamois','Rupicapra rupicapra','hoof'],
    ['alpine-ibex','Alpine ibex','Capra ibex','hoof'],
    ['mouflon','European mouflon','Ovis gmelini musimon','hoof'],
    ['european-bison','European bison','Bison bonasus','hoof'],
    ['eurasian-elk','Eurasian elk','Alces alces','hoof'],
    ['reindeer','Reindeer','Rangifer tarandus','hoof'],
  ]],
  ['mustelids','mammal',[
    ['badger','European badger','Meles meles','prowl'],
    ['pine-marten','European pine marten','Martes martes','prowl'],
    ['stone-marten','Stone marten','Martes foina','prowl'],
    ['polecat','European polecat','Mustela putorius','prowl'],
    ['stoat','Stoat','Mustela erminea','prowl'],
    ['least-weasel','Least weasel','Mustela nivalis','prowl'],
    ['otter','Eurasian otter','Lutra lutra','prowl'],
  ]],
  ['predators','mammal',[
    ['wolf','Grey wolf','Canis lupus','stride'],
    ['lynx','Eurasian lynx','Lynx lynx','stride'],
    ['wildcat','European wildcat','Felis silvestris','stride'],
    ['brown-bear','Brown bear','Ursus arctos','stride'],
    ['raccoon','Raccoon','Procyon lotor','stride'],
    ['raccoon-dog','Raccoon dog','Nyctereutes procyonoides','stride'],
    ['golden-jackal','Golden jackal','Canis aureus','stride'],
  ]],
  ['burrows','mammal',[
    ['leveret','Brown hare leveret','Lepus europaeus','bound'],
    ['rabbit-kit','Wild rabbit kit','Oryctolagus cuniculus','bound'],
    ['mountain-hare','Mountain hare','Lepus timidus','bound'],
    ['alpine-marmot','Alpine marmot','Marmota marmota','amble'],
    ['european-hamster','European hamster','Cricetus cricetus','amble'],
    ['european-ground-squirrel','European ground squirrel','Spermophilus citellus','amble'],
  ]],
  ['riverbank','mammal',[
    ['eurasian-beaver','Eurasian beaver','Castor fiber','paddle'],
    ['coypu','Coypu','Myocastor coypus','paddle'],
    ['muskrat','Muskrat','Ondatra zibethicus','paddle'],
    ['water-vole','European water vole','Arvicola amphibius','paddle'],
  ]],
  ['equines','mammal',[
    ['horse','Bay horse','Equus caballus','hoof'],
    ['grey-horse','Dapple grey horse','Equus caballus','hoof'],
    ['draft-horse','South German Coldblood','Equus caballus','hoof'],
    ['pony','Shetland pony','Equus caballus','hoof'],
    ['foal','Foal','Equus caballus','hoof'],
    ['donkey','Donkey','Equus asinus','hoof'],
  ]],
  ['cattle','mammal',[
    ['cow','Holstein cow','Bos taurus','hoof'],
    ['simmental-cow','Fleckvieh cow','Bos taurus','hoof'],
    ['highland-cow','Highland cow','Bos taurus','hoof'],
    ['bull','Cattle bull','Bos taurus','hoof'],
    ['calf','Dairy calf','Bos taurus','hoof'],
    ['water-buffalo','Water buffalo','Bubalus bubalis','hoof'],
  ]],
  ['flock','mammal',[
    ['sheep','Ewe','Ovis aries','hoof'],
    ['ram','Farm ram','Ovis aries','hoof'],
    ['lamb','Lamb','Ovis aries','hoof'],
    ['goat','Dairy goat','Capra hircus','hoof'],
    ['billy-goat','Billy goat','Capra hircus','hoof'],
    ['goat-kid','Goat kid','Capra hircus','hoof'],
    ['alpaca','Alpaca','Vicugna pacos','hoof'],
    ['llama','Llama','Lama glama','hoof'],
  ]],
  ['farmyard','mammal',[
    ['pig','Domestic pig','Sus scrofa domesticus','hoof'],
    ['saddleback-pig','Swabian-Hall pig','Sus scrofa domesticus','hoof'],
    ['piglet','Piglet','Sus scrofa domesticus','hoof'],
    ['domestic-rabbit','Domestic rabbit','Oryctolagus cuniculus','bound'],
    ['lop-rabbit','Lop rabbit','Oryctolagus cuniculus','bound'],
  ]],
  ['companions','mammal',[
    ['border-collie','Border collie','Canis lupus familiaris','stride'],
    ['shepherd-dog','German shepherd','Canis lupus familiaris','stride'],
    ['dachshund','Dachshund','Canis lupus familiaris','stride'],
    ['kitten','Farm kitten','Felis catus','stride'],
  ]],
  ['cats','mammal',[
    ['persian-cat','Blue Persian','Felis catus','stride'],
    ['persian-kitten','Persian kitten','Felis catus','stride'],
    ['norwegian-forest-cat','Norwegian Forest Cat','Felis catus','stride'],
    ['norwegian-forest-kitten','Norwegian Forest kitten','Felis catus','stride'],
    ['siamese-cat','Seal point Siamese','Felis catus','stride'],
    ['siamese-kitten','Siamese kitten','Felis catus','stride'],
  ]],
]) for(const [key,name,latin,motion] of animals) entries.push({key,name,latin,kind,pack,motion})
export const animalSpecies=Object.freeze(Object.fromEntries(entries.map(e=>[e.key,Object.freeze(e)])))
export const birdKeys=Object.freeze(entries.filter(e=>e.kind==='bird').map(e=>e.key))
export const regionalAnimalKeys=Object.freeze([...centralEuropeanKeys,...entries.filter(e=>!insectSpecies[e.key]).map(e=>e.key)])
export function animalPackFiles(pack) {
  if(Object.hasOwn(insectPacks,pack)) return packFiles(pack)
  if(!Object.hasOwn(animalPacks,pack)) throw new RangeError('Unknown animal pack '+String(pack))
  return {near:'animals-'+pack+'.glb',far:'animals-'+pack+'-far.glb'}
}
