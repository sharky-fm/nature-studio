// Text labels in the 3D view (tree ranks, scores, hammock pairs).
//
// Today's way is js/ui/label-atlas.js: labelSprite() hands back an anchor (a Sprite that is never drawn), and one mesh
// with one texture draws the few that are worth showing. ?classic=1 (below): one Sprite and one texture per label, laid
// out in the picture itself. Dispose either with its group.
import * as THREE from 'three';
import { newMat } from '../render/materials.js';
import { CLASSIC, NEW } from './flags.js';

export function labelSprite(text, color, w = 128) {
  return CLASSIC.value ? classicLabel(text, color, w) : new NEW.Label(text, color, w);
}

function classicLabel(text, color, w) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = 128;
  const x = cv.getContext('2d');
  x.fillStyle = 'rgba(15,26,20,.85)';
  x.beginPath();
  if (x.roundRect) x.roundRect(6, 6, w - 12, 116, 58);
  else x.arc(64, 64, 58, 0, 7);
  x.fill();
  x.lineWidth = 8;
  x.strokeStyle = color;
  x.stroke();
  x.fillStyle = color;
  x.font = 'bold 60px system-ui';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(text, w / 2, 68);
  const s = new THREE.Sprite(newMat('label', { map: new THREE.CanvasTexture(cv) }));
  s.renderOrder = 10;
  return s;
}
