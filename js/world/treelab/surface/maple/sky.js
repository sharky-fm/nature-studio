// Shortwave light through the leaves has already been attenuated by the
// sun's shadow map. Diffuse skylight falls off more gently with the depth
// of the crown, especially in sheltered pockets above a horizontal limb.
// Deposit each spray near the tip of its woody shoot. Accumulate the
// surrounding cover from the treetop down. A single byte per vertex carries
// that estimate through the static and seasonal colour passes.
export function crownDepth(tree) {
  const shoots = tree.shoots
  const { height: H, width: W } = tree.geometry?.userData?.crownSize ?? tree
  // Shoot tips on the cut face are shown in a temporary overlay before
  // their final attachment. Their addition must not resample older growth.
  const out = new Uint8Array(shoots.length)
  let living = 0
  for (const shoot of shoots) if (!shoot.regrowth) living++
  if (living < 12 || H < .04) return out
  const step = Math.max(.058,W*.029,H*.033)
  const cols = 44, layer = cols*cols, rows = Math.ceil(H/step) + 5
  const field = new Float32Array(layer*rows)
  const density = new Float32Array(layer*rows)
  const limit = v => Math.max(1, Math.min(cols-2.001,v/step + 21.5))
  function sample(index, deposit) {
    const { a, b, vigor, shade, regrowth } = shoots[index]
    if (regrowth) return
    const px = limit(.303*a.x+.697*b.x)
    const pz = limit(.303*a.z+.697*b.z)
    const py = Math.max(1, Math.min(rows-2.001,(.303*a.y+.697*b.y)/step+2))
    const x = px|0, z = pz|0, y = py|0
    const row = x + z*cols + y*layer
    const fx = px-x, fy = py-y, fz = pz-z
    const area = shade ? .014 : (.52+.57*vigor)
    let cover = 0
    for (let side=0; side<8; side++) {
      const i = row + (side&1) + (side&2 ? cols : 0) + (side&4 ? layer : 0)
      const w = (side&1 ? fx : 1-fx)*(side&2 ? fz : 1-fz)*(side&4 ? fy : 1-fy)
      if (deposit) field[i] += area*w
      else cover += density[i]*w
    }
    if (!deposit) out[index] = Math.round(255*(1-Math.exp(-cover*extinction)))
  }
  // Coarse crowns carry fewer sites with broader sprays. Account for
  // their effective cover, with a cap for the first seedling flushes.
  const extinction = .286*1280/Math.max(384,living)
  for (let i=0;i<shoots.length;i++) sample(i,true)
  // Adjacent columns account for light admitted laterally through gaps.
  for (let y=rows-2;y>0;y--) {
    for (let z=1;z<cols-1;z++) {
      const end = y*layer+(z+1)*cols-1
      for (let i=end-cols+2;i<end;i++) {
        const j=i+layer
        density[i] = .25*field[i] + .71*field[j] + .363*density[j] +
          .142*(density[j-1]+density[j+1]+density[j+cols]+density[j-cols])
      }
    }
  }
  for (let i=0;i<shoots.length;i++) sample(i,false)
  return out
}
