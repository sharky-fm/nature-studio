// The picture of the dance floor, painted here: plywood boards with a taped edge and scuffs. (js/move/break-mode.js)
import * as THREE from 'three';
export function canvasTexture() {
  const S = 1024,
    c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  let s = 7;
  const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.fillStyle = '#b98f5e';
  g.fillRect(0, 0, S, S);
  const n = 4;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < 2; j++) {
      // sheets of plywood, each of its own tone, with the grain along it
      const x = (i * S) / n,
        y = (j * S) / 2,
        w = S / n,
        h = S / 2,
        t = R() * 14 - 7;
      g.fillStyle = `rgb(${186 + t}, ${146 + t}, ${98 + t * 0.8})`;
      g.fillRect(x, y, w, h);
      g.save();
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
      for (let k = 0; k < 90; k++) {
        const gx = x + R() * w,
          a = R() * 6,
          b = 0.6 + R() * 2;
        g.strokeStyle = `rgba(${R() < 0.6 ? '110,74,38' : '226,190,140'}, ${0.05 + R() * 0.12})`;
        g.lineWidth = b;
        g.beginPath();
        for (let q = 0; q <= h; q += 24) g.lineTo(gx + Math.sin(q * 0.012 + a) * 7 * Math.sin(a), y + q);
        g.stroke();
      }
      g.restore();
      g.strokeStyle = 'rgba(60,40,22,.55)';
      g.lineWidth = 2.5;
      g.strokeRect(x, y, w, h);
    }
  for (let k = 0; k < 46; k++) {
    const x = S / 2 + (R() + R() - 1) * S * 0.42,
      y = S / 2 + (R() + R() - 1) * S * 0.42,
      r = 12 + R() * 110,
      a = R() * 6.3;
    g.strokeStyle = `rgba(${R() < 0.5 ? '40,34,30' : '236,224,204'}, ${0.04 + R() * 0.12})`;
    g.lineWidth = 2 + R() * 7;
    g.beginPath();
    g.arc(x, y, r, a, a + 0.5 + R() * 1.6);
    g.stroke();
  } // where shoes and hands went round
  g.strokeStyle = 'rgba(38,40,42,.9)';
  g.lineWidth = 22;
  g.strokeRect(20, 20, S - 40, S - 40);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
