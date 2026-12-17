import * as THREE from 'three'
import { barkProfile } from './bark.js'
import { bakeCalendar } from './year.js'

// glTF has no portable representation of the tree's wind or transmission
// equation. Bake the current palette and the leaf masks into standard PBR.
function plateForExport(map) {
  const fig = map.name==='banyan-crown.png'
  const source = map.image
  if (!source?.width || typeof document === 'undefined') return map
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  const ctx = canvas.getContext('2d')
  ctx.drawImage(source, 0, 0)
  const pixels = ctx.getImageData(0, 0, source.width, source.height)
  const d = pixels.data
  for (let i = 0; i < d.length; i += 4) {
    if (fig && ((i>>2)%source.width)>=1536 && (i>>2)<source.width*512) continue
    const density = d[i] / 255, vein = d[i+1] / 255, spot = d[i+2] / 255
    const value = Math.min(255, 148 + 109 * density + 34 * vein - 77 * spot)
    d[i] = value
    d[i+1] = value - 16 * spot
    d[i+2] = value - 27 * spot
  }
  ctx.putImageData(pixels, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function bakedGeometry(source, uniforms, leaves, species) {
  const src = source.geometry, dst = new THREE.BufferGeometry()
  for (const key of ['position', 'normal']) dst.setAttribute(key, src.getAttribute(key))
  const [red, green, blue, repeatU, repeatV, cover] = barkProfile(species)
  const uv = leaves ? src.attributes.uv : src.attributes.uv.clone()
  dst.setAttribute('uv', uv)
  dst.setIndex(src.index)
  const mask = src.getAttribute(leaves ? 'leafData' : 'barkData')
  const colors = new Uint8Array(mask.count * 3)
  const color = new THREE.Color(), normal = src.getAttribute('normal')
  const snow = uniforms.tlSnow.value, powder = new THREE.Color()
  const position = src.getAttribute('position')
  const { tlShade, tlMid, tlBright } = uniforms
  const shade = tlShade.value.clone(), mid = tlMid.value.clone(), bright = tlBright.value.clone()
  const bronze = new THREE.Color(.48,.18,.049)
  const rosette = src.getAttribute('rosette')
  const covered = src.getAttribute('crownShade')
  const russet = new THREE.Color(.383,.061,.036), olive = new THREE.Color(.183,.219,.039)
  const shadeColor = new THREE.Color()
  const resin = new THREE.Color(.82,.051,.018)
  const pineScale = new THREE.Color(.607,.477,.353)
  const pineSheath = new THREE.Color(.562,.487,.361)
  const pineTip = new THREE.Color(.107,.24,.081)
  const smooth = THREE.MathUtils.smoothstep
  for (let i = 0; i < mask.count; i++) {
    if (leaves) {
      let grade = mask.getX(i), shelter = 0, reserve = 0
      if (source.tint) {
        const t = source.tint[i]
        shade.lerpColors(tlShade.value,uniforms.tlNextShade.value,t)
        mid.lerpColors(tlMid.value,uniforms.tlNextMid.value,t)
        bright.lerpColors(tlBright.value,uniforms.tlNextBright.value,t)
      }
      if (species === 'maple') {
        const amber = smooth(mid.r-mid.g,.049,.377)
        const flush = smooth(grade,.282,.692)
        const late = covered ? amber*smooth(bright.g,.243,.423) : 0
        const depth = covered ? smooth(covered.getX(i),.046,.49) : 0
        const phase = mask.getY(i) - .5
        const lateShade = late*(1.-.382*smooth(grade,.636,.961))
        shelter = lateShade*depth*(.764-.214*grade)
        reserve = lateShade*smooth(depth+.276*(.573-grade)+.346*phase,.425,.982)*(.532+.235*mask.getY(i))
        grade = THREE.MathUtils.clamp(grade + amber * (.154*flush-.071)
          - .076*shelter + .063*phase*late, 0, 1)
      }
      color.copy(shade).lerp(mid, smooth(grade, .025, .515))
        .lerp(bright, smooth(grade, .47, .962))
      if (shelter > 0) {
        color.r *= 1.-.331*shelter
        color.g *= 1.-.391*shelter
        color.b *= 1.-.226*shelter
        shadeColor.lerpColors(russet,olive,smooth(mask.getY(i),.657,.94))
        color.lerp(shadeColor.multiplyScalar(.58+.89*grade),.583*reserve)
      }
      if (source.opening) color.lerp(bronze,.53*(1-source.opening[i]))
      if (rosette) {
        const role = rosette.getX(i)
        const v = uv.getY(i)
        if (role > .83) color.setRGB(.76,.193-.166*rosette.getY(i),.008)
        else if (role > .5) color.setRGB(.19+.31*v,.12+.11*v,.028)
        else if (role > .17) color.setRGB(.272+.21*v,.119+.154*v,.028+.05*v)
        else color.lerp(bronze,.51*(1-smooth(v,.01,.089)))
      }
      if (species==='banyan' && source.material?.map?.name==='banyan-crown.png' && uv.getX(i)>.75 && uv.getY(i)>.75)
        color.setRGB(1.15,1.13,1.04)
      const pineBud = species === 'pine' && Math.abs(uv.getX(i)-.509765625)<.00001
        && Math.abs(uv.getY(i)-.422526042)<.00001
      if (pineBud) {
        const role = Math.round(mask.getY(i)*255)-94
        const tint = smooth(grade,.087,.876)
        if (role === 0) color.setRGB(.011,.051,.031).lerp(pineTip,tint).lerp(mid,.256)
        else if (role === 1) color.setRGB(.113,.066,.029).lerp(pineSheath,tint)
        else if (role === 2) color.setRGB(.117,.037,.014).lerp(pineScale,tint)
        else if (role === 3) color.setRGB(.849,.819,.727)
        else if (role === 4) color.setRGB(.111,.078,.027)
        else if (role === 5) color.setRGB(.204,.131,.087)
        else color.setRGB(.294,.117,.011)
      }
      color.multiplyScalar(mask.getZ(i) * 1.27)
      if (snow && (species === 'pine' || species === 'sequoia')) {
        // Bake the larger powder patches at the same exposed sites as the
        // live shader. The physical drifts are exported as a separate mesh.
        const focal = pineBud || (Math.abs(uv.getX(i)-.513)<.004 && Math.abs(mask.getY(i)-94/255)<.0002)
        const band = (3.43*position.getX(i) + 4.93*position.getY(i) + 2.15*position.getZ(i)) * (focal ? 92 : 1)
        const patch = .5 + .5*Math.sin(band + .72*normal.getX(i))
        const shelf = .39*Math.abs(normal.getY(i)) + .27*mask.getZ(i) + .21*mask.getW(i) + .18*patch
        const load = snow*(.66 + .29*patch) + shelf - .34*mask.getY(i) - .745
        const coat = focal ? (.012 + .48*smooth(normal.getY(i)+.63*patch+.59*snow-.79,.38,1))*snow :
          smooth(load, .07, .56) * Math.min(.95, .46 + mask.getW(i)*.69)
        powder.setRGB(.77,.86,.92).multiplyScalar(.42 + .59*mask.getZ(i))
        color.lerp(powder,coat)
      }
    } else {
      uv.setXY(i, uv.getX(i) * repeatU, uv.getY(i) * repeatV)
      const trunk = src.attributes.branchId.getX(i) === uniforms.tlStem.value
      const callus = species === 'maple' && !trunk ? smooth(mask.getZ(i), .001, .017) : 0
      const lower = species === 'maple' ? 1 - smooth(position.getY(i),.126,.926) : 0
      const moss = smooth(normal.getY(i), .04, .84) * smooth(mask.getX(i), .012, .046) * (1 - callus) * (1 - .48*lower)
        * uniforms.tlMoisture.value * cover * uniforms.tlPatina.value
      const base = Math.max(red, green, blue, species === 'maple' ? 1 : 0)
      color.setRGB((1 - .55 * moss) * red / base, green / base, (1 - .74 * moss) * blue / base).multiplyScalar(mask.getY(i))
      if (trunk)
        color.multiplyScalar(1 - .84 * smooth(mask.getZ(i), .05, .58) * (.14 + .86 * uniforms.tlPatina.value))
      if (species === 'dragon') color.lerp(resin,smooth(mask.getZ(i),.25,.66))
      if (species === 'banyan' && mask.getW(i)<-.16) {
        const young = smooth(-mask.getW(i),.296,.915)
        color.r *= 1.+.79*young
        color.g *= 1.-.46*young
        color.b *= 1.-.76*young
      }
      if (species === 'pine' && mask.getW(i) < -.01) {
        // Stretched fibres remain visible on old stripped limbs in glTF.
        const exposed = smooth(-mask.getW(i),.1,.87)
        uv.setXY(i, uv.getX(i)*3.91,uv.getY(i)*.26)
        color.setRGB(1,.79+.19*exposed,.55+.36*exposed)
      }
    }
    colors[i*3] = Math.min(255, Math.round(color.r * 255))
    colors[i*3+1] = Math.min(255, Math.round(color.g * 255))
    colors[i*3+2] = Math.min(255, Math.round(color.b * 255))
  }
  dst.setAttribute('color', new THREE.BufferAttribute(colors, 3, true))
  return dst
}

function snowSnapshot(source, amount) {
  const { geometry: src, material } = source
  const position = src.attributes.position.clone(), offset = src.attributes.drift
  for (let i = 0; i < position.count; i++) {
    const remaining = 1 - THREE.MathUtils.smoothstep(amount, Math.abs(offset.getW(i)), 1)
    position.setXYZ(i, position.getX(i) - offset.getX(i)*remaining,
      position.getY(i) - offset.getY(i)*remaining, position.getZ(i) - offset.getZ(i)*remaining)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', position)
  for (const key of ['uv','normal','color']) geometry.setAttribute(key, src.attributes[key])
  geometry.setIndex(src.index)
  const powder = new THREE.MeshStandardMaterial({
    name: material.name, map: material.map, normalMap: material.normalMap,
    normalScale: new THREE.Vector2(.33,.33), side: THREE.DoubleSide, vertexColors: true, roughness: .93,
  })
  const snow = new THREE.Mesh(geometry, powder)
  snow.name = source.name
  return snow
}

export function snapshot(wood, foliage, uniforms, moss, species, snow, secondary) {
  const result = new THREE.Group()
  result.name = 'Tree Lab'
  const { map, normalMap, roughnessMap } = wood.material
  const bark = new THREE.MeshStandardMaterial({
    name: wood.material.name, map: map || null, normalMap: normalMap || null,
    // Zero metallic factor leaves blue unused. Sharing the image lets glTF
    // retain the original roughness plate without a second packing pass.
    roughnessMap: roughnessMap || null, metalnessMap: roughnessMap || null,
    metalness: 0, roughness: .92, vertexColors: true,
    color: map ? 0xffffff : 0x664a38,
  })
  const trunk = new THREE.Mesh(bakedGeometry(wood, uniforms, false, species), bark)
  trunk.name = wood.name
  result.add(trunk)
  let plate
  for (const mesh of [foliage, secondary]) {
    if (!mesh?.visible) continue
    const crown = bakeCalendar(mesh, uniforms)
    if (!crown) continue
    const bloom = crown.geometry.userData.blossoms
    if (!bloom) plate = plateForExport(crown.material.map)
    if (species === 'dragon' && plate && plate !== crown.material.map) {
      plate.wrapT = THREE.RepeatWrapping
      plate.repeat.y = 11
    }
    const material = new THREE.MeshStandardMaterial({
      name: crown.material.name, map: bloom ? crown.material.map : plate,
      alphaTest: crown.material.alphaTest,
      vertexColors: true, side: THREE.DoubleSide, roughness: bloom ? .73 : .69,
    })
    const geometry = bloom ? new THREE.BufferGeometry() : bakedGeometry(crown, uniforms, true, species)
    if (bloom) {
      for (const key of ['position', 'normal', 'uv', 'color'])
        geometry.setAttribute(key, crown.geometry.getAttribute(key))
      geometry.setIndex(crown.geometry.index)
    }
    const leaves = new THREE.Mesh(geometry, material)
    leaves.name = crown.name
    result.add(leaves)
  }
  if (moss?.visible) {
    const material = new THREE.MeshStandardMaterial({
      name: moss.material.name, map: moss.material.map, vertexColors: true,
      alphaTest: moss.material.alphaTest, roughness: .93, side: THREE.DoubleSide,
    })
    const tips = new THREE.Mesh(moss.geometry.clone(), material)
    // Retain the thinning rim of each cushion as standard glTF vertex
    // alpha. The upright moss blades already use their own texture mask.
    const { color, uv, mossCover } = tips.geometry.attributes
    if (mossCover) {
      const rgba = new Uint8Array(color.count*4)
      for (let i=0;i<color.count;i++) {
        rgba[i*4] = color.array[i*3]
        rgba[i*4+1] = color.array[i*3+1]
        rgba[i*4+2] = color.array[i*3+2]
        rgba[i*4+3] = uv.getY(i) < .79 ? mossCover.array[i] : 255
      }
      tips.geometry.setAttribute('color', new THREE.BufferAttribute(rgba, 4, true))
      tips.geometry.deleteAttribute('mossCover')
    }
    tips.geometry.userData = {}
    tips.name = 'Moss'
    result.add(tips)
  }
  if (snow?.visible) result.add(snowSnapshot(snow, uniforms.tlSnow.value))
  result.dispose = () => {
    if (plate && plate !== foliage.material.map && plate !== secondary?.material.map) plate.dispose()
    for (const item of result.children) {
      item.material.dispose()
      item.geometry.dispose()
    }
  }
  return result
}
