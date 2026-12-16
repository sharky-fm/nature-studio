// The air of a place with mountains (numbers only; js/world/place/index.js puts them in, tools/places/picture.mjs draws with them):
// haze lies in the valley, everywhere else the air is thin but there is a lot of it, so the far is paler and bluer.
export const PLACE_AIR = { low: 0.0012, fall: 0.024, floor: 20, all: 0.0005, blue: [0.6, 0.8, 1.06], share: 0.55 }; // low: thickness on the valley floor (its height in metres: floor), thinning by `fall` per metre up; all: everywhere
