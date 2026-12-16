// What the rocks do to the water round the camera, as one picture of SIZE x SIZE places, STEP m apart, laid over the creek:
//   R  how far a thread of water is pushed sideways to get round a rock (-1.5 .. 1.5 m, across the stream)
//   G  how high it stands: the cushion before a rock, the v behind it, the small standing waves in the v (-0.08 .. 0.08 m)
//   B  foam      A  how still it is (the eddy behind a rock)
// All of it stands still where it is; only js/world/creek/water-look.js lets ripples and foam run through it. Plain numbers, no
// three.js. fillWake is a generator: it works a little at a time, so that no frame waits for it.
export const SIZE = 576,
  STEP = 0.1,
  SIDE = 1.5,
  HIGH = 0.08;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// speed of the water there, m/s
export const speedAt = (riffle) => 0.22 + 1.0 * riffle;

// out: Uint8Array(SIZE * SIZE * 4); x0, z0: the middle of its first place. Yields after every rock; → true when it is whole
export function* fillWake(rocks, x0, z0, out) {
  for (let i = 0; i < out.length; i += 4) {
    out[i] = 128;
    out[i + 1] = 128;
    out[i + 2] = 0;
    out[i + 3] = 0;
  }
  yield;
  for (const rock of rocks) {
    const w = rock.wake;
    if (!w) continue;
    const [tx, tz] = rock.flow,
      R = Math.max(0.12, w.r),
      L = Math.max(0.12, w.l),
      U = speedAt(rock.riffle),
      under = w.over < 0 ? clamp(1 + w.over / 0.12, 0, 1) : 1,
      reach = 2.2 * R + (2.5 + 5 * U) * R + L + 0.5;
    const back = L + 1.3 * R + 0.5,
      wide = 2.6 * R + 0.4 + 0.3 * reach,
      cx = w.x + (tx * (reach - back)) / 2,
      cz = w.z + (tz * (reach - back)) / 2,
      hx = (Math.abs(tx) * (reach + back)) / 2 + Math.abs(tz) * wide,
      hz = (Math.abs(tz) * (reach + back)) / 2 + Math.abs(tx) * wide;
    const u0 = Math.max(0, Math.ceil((cx - hx - x0) / STEP)),
      u1 = Math.min(SIZE - 1, Math.floor((cx + hx - x0) / STEP)),
      v0 = Math.max(0, Math.ceil((cz - hz - z0) / STEP)),
      v1 = Math.min(SIZE - 1, Math.floor((cz + hz - z0) / STEP));
    if (u0 > u1 || v0 > v1) continue;
    const pile = (0.008 + 0.03 * U * U) * under,
      arm = (0.006 + 0.016 * U) * under,
      k = 9.81 / Math.max(0.12, U * U * 0.8),
      white = clamp((U - 0.35) * 1.5, 0, 1),
      kk = Math.min(k, 24);
    for (let v = v0; v <= v1; v++)
      for (let u = u0; u <= u1; u++) {
        const dx = x0 + u * STEP - w.x,
          dz = z0 + v * STEP - w.z,
          a = dx * tx + dz * tz,
          c = -dx * tz + dz * tx,
          s = Math.abs(c);
        if (a < -back || a > reach || s > 2.4 * R + 0.35 + 0.3 * Math.max(0, a + L)) continue;
        const d2 = (a / L) ** 2 + (c / R) ** 2,
          i = (v * SIZE + u) * 4,
          d = Math.sqrt(d2),
          off = ((d - 1) * (R + L)) / 2,
          end = 1 - Math.max(0, a / reach) ** 2; // off: metres from its side
        // round it, as a stream goes round a pillar
        const push = d2 > 1 ? 1 / d2 : 1,
          far = clamp(1.5 - d / 3.2, 0, 1);
        let side = -c * push * far * 0.9;
        if (a > L) side *= Math.exp(-(a - L) / (2.5 * R));
        const edge = R * 0.92 + Math.max(0, a + L * 0.4) * 0.3,
          t = (s - edge) / (0.06 + 0.05 * Math.max(0, a)),
          vee = a > -L * 0.5 && t * t < 9 ? Math.exp(-t * t) * Math.exp(-Math.max(0, a) / (reach * 0.42)) : 0;
        const cushion =
            a < 0 && off < 0.5 && off > -0.5 ? Math.exp(-((off / 0.16) ** 2)) * (a / L / Math.max(d, 1)) ** 2 : 0,
          inV = a > L * 0.8 && s < edge ? (1 - s / edge) * Math.exp(-(a - L) / (0.5 + 1.6 * R)) : 0;
        let h =
          pile * cushion +
          arm * vee * end +
          arm *
            0.55 *
            inV *
            Math.sin(kk * (a - L + (0.35 * s * s) / R) + rock.tone * 6 + 1.6 * Math.sin(c * 2.1 + rock.tone * 40)) *
            (0.3 + white) -
          pile * 0.5 * (a > 0 && s < R ? Math.exp(-(((a - L) / (0.6 * R + 0.1)) ** 2)) : 0);
        if (w.over < 0.03 && d < 1.3) h += pile * 0.8 * (1.3 - d); // water that runs over it stands up
        // foam: where the cushion breaks, the two seams behind its sides, the patch that turns in its lee, a thin line all round
        const seam =
            a > -L * 0.2
              ? Math.exp(-(((s - R * 0.86 - 0.05 * a) / (0.05 + 0.03 * Math.max(0, a))) ** 2)) *
                Math.exp(-Math.max(0, a) / (0.5 + 2.6 * R * U))
              : 0,
          lee = a > L * 0.6 && s < R ? Math.exp(-(a - L * 0.9) / (0.22 + 0.9 * R * U)) * (1 - (s / R) ** 2) : 0;
        const ring = off > -0.06 && off < 0.14 ? 1 - Math.abs(off - 0.03) / 0.11 : 0,
          f =
            clamp(
              white * (0.95 * cushion * (0.4 + U * 0.5) + 0.9 * seam + 0.85 * lee) * under +
                0.3 * ring * (0.25 + white) * (w.over > 0 ? 1 : 0) +
                (w.over <= 0.03 && d < 1.2 ? 0.5 * white * under : 0),
              0,
              1,
            ) * end;
        const still = a > 0 && s < R * 1.1 ? Math.exp(-Math.max(0, a - L) / (1.6 * R)) * (1 - (s / R / 1.1) ** 2) : 0;
        out[i] = clamp(out[i] + (side / SIDE) * 127, 0, 255);
        out[i + 1] = clamp(out[i + 1] + (h / HIGH) * 127, 0, 255);
        out[i + 2] = Math.max(out[i + 2], f * 255);
        out[i + 3] = Math.max(out[i + 3], still * 255);
      }
    yield;
  }
  return true;
}
