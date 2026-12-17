// The little panel over the left hand in a headset (the page's own menus cannot be seen in there): a title and up to eight
// rows, drawn on a canvas, turned to the eyes every frame. The right controller points at it (a thin ray shows where) and
// the right trigger chooses. js/xr/vr.js says what the rows are and does what they do.
//   const menu = new WristMenu();  scene.add(menu.group);   (world space, not in the room)
//   menu.show(title, rows)               rows: [{ text, act() }]
//   menu.place(hand, head)               world points: over the left hand, facing the head (null hand: hidden)
//   menu.aim(origin, dir) → row | -1     the ray of the right controller, world space; the row under it lights up
import * as THREE from 'three';

const W = 512,
  H = 512,
  TOP = 64,
  ROW = 54,
  SIZE = 0.2; // m across

export class WristMenu {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, fog: false, toneMapped: false });
    this.panel = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, (SIZE * H) / W), mat);
    this.panel.name = 'vr menu';
    this.panel.renderOrder = 10;
    this.group = new THREE.Group();
    this.group.add(this.panel);
    // the pointer: a thin line from the right hand to the panel, and a dot where it meets it
    this.ray = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1)]),
      new THREE.LineBasicMaterial({ color: 0xf2b84b, fog: false, toneMapped: false }),
    );
    this.dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.004, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xf2b84b, fog: false, toneMapped: false }),
    );
    this.ray.frustumCulled = this.dot.frustumCulled = false;
    this.ray.visible = this.dot.visible = false;
    this.group.add(this.ray, this.dot);
    this.title = '';
    this.rows = [];
    this.lit = -1;
    this.hidden = false; // put away (left stick press... see js/xr/vr.js)
    this.raycaster = new THREE.Raycaster();
  }
  show(title, rows) {
    this.title = title;
    this.rows = rows.slice(0, 8);
    this.lit = -1;
    this.draw();
  }
  draw() {
    const c = this.canvas.getContext('2d');
    c.clearRect(0, 0, W, H);
    c.fillStyle = 'rgba(33,29,24,0.92)';
    round(c, 0, 0, W, TOP + this.rows.length * ROW + 14, 28);
    c.fill();
    c.fillStyle = '#f2b84b';
    c.font = '600 30px system-ui, sans-serif';
    c.textBaseline = 'middle';
    c.fillText(this.title, 24, TOP / 2 + 4);
    this.rows.forEach((r, i) => {
      const y = TOP + i * ROW;
      c.fillStyle = i === this.lit ? '#f2b84b' : 'rgba(78,68,55,0.96)';
      round(c, 12, y + 4, W - 24, ROW - 8, 12);
      c.fill();
      c.fillStyle = i === this.lit ? '#2a2112' : '#f4f1e8';
      c.font = '500 27px system-ui, sans-serif';
      c.fillText(r.text, 28, y + ROW / 2 + 1, W - 56);
    });
    this.tex.needsUpdate = true;
  }
  // hand, head: THREE.Vector3 in the world (the room's parent space)
  place(hand, head) {
    this.group.visible = !!hand && !this.hidden;
    if (!this.group.visible) return;
    const p = this.panel.position.copy(hand);
    p.y += 0.11; // over the hand
    this.panel.lookAt(head);
    this.panel.updateMatrixWorld(true);
  }
  // the right controller's ray (world): the row it points at, or -1; draws the ray
  aim(origin, dir) {
    let row = -1;
    this.ray.visible = this.dot.visible = false;
    if (this.group.visible && origin) {
      this.raycaster.set(origin, dir);
      this.raycaster.far = 1.5;
      const hit = this.raycaster.intersectObject(this.panel, false)[0];
      if (hit && hit.uv) {
        const y = (1 - hit.uv.y) * H,
          k = Math.floor((y - TOP) / ROW);
        if (y >= TOP && k >= 0 && k < this.rows.length) row = k;
        this.dot.position.copy(hit.point);
        this.ray.position.copy(origin);
        this.ray.lookAt(hit.point);
        this.ray.scale.setScalar(1);
        this.ray.scale.z = hit.distance;
        this.ray.visible = this.dot.visible = true;
      }
    }
    if (row !== this.lit) {
      this.lit = row;
      this.draw();
    }
    return row;
  }
  // the middle of a row in the world (for the tests, which point the stand-in's controller at it)
  rowPoint(i, out = new THREE.Vector3()) {
    const y = TOP + (i + 0.5) * ROW,
      h = (SIZE * H) / W;
    return this.panel.localToWorld(out.set(0, h / 2 - (y / H) * h, 0));
  }
  pick() {
    const r = this.rows[this.lit];
    r?.act();
    return !!r;
  }
}

function round(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
