export type Pt = [number, number];
export type Strip = { d: string; face: 0 | 1; i: number; c: number };

const f = (n: number) => n.toFixed(1);

/** Smooth a polyline with a Catmull-Rom spline, `per` samples per segment. */
export function smooth(points: Pt[], per: number): Pt[] {
  const p = [points[0], ...points, points[points.length - 1]];
  const out: Pt[] = [];
  for (let i = 1; i < p.length - 2; i++) {
    for (let s = 0; s < per; s++) {
      const t = s / per;
      const t2 = t * t;
      const t3 = t2 * t;
      const k = (a: number) =>
        0.5 *
        (2 * p[i][a] +
          (-p[i - 1][a] + p[i + 1][a]) * t +
          (2 * p[i - 1][a] - 5 * p[i][a] + 4 * p[i + 1][a] - p[i + 2][a]) * t2 +
          (-p[i - 1][a] + 3 * p[i][a] - 3 * p[i + 1][a] + p[i + 2][a]) * t3);
      out.push([k(0), k(1)]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Turn a centre line into a twisting glass band. The band's visible width
 * follows cos(twist), so it pinches to a fold and flips to its back face,
 * which is what gives the ribbon its folded-crystal look.
 */
export function ribbonStrips(
  center: Pt[],
  width: number,
  twist: (t: number) => number,
): { strips: Strip[]; edgeA: string; edgeB: string; shine: string } {
  const n = center.length;
  const a: Pt[] = [];
  const b: Pt[] = [];
  const m: Pt[] = [];
  const c: number[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = center[Math.max(0, i - 1)];
    const p1 = center[Math.min(n - 1, i + 1)];
    const tx = p1[0] - p0[0];
    const ty = p1[1] - p0[1];
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;
    const cv = twist(i / (n - 1));
    const h = (width / 2) * cv;
    c.push(cv);
    a.push([center[i][0] + nx * h, center[i][1] + ny * h]);
    b.push([center[i][0] - nx * h, center[i][1] - ny * h]);
    m.push([center[i][0] + nx * h * 0.42, center[i][1] + ny * h * 0.42]);
  }
  const strips: Strip[] = [];
  for (let i = 0; i < n - 1; i++) {
    strips.push({
      d: `M${f(a[i][0])} ${f(a[i][1])}L${f(a[i + 1][0])} ${f(a[i + 1][1])}L${f(b[i + 1][0])} ${f(b[i + 1][1])}L${f(b[i][0])} ${f(b[i][1])}Z`,
      face: (c[i] + c[i + 1]) / 2 >= 0 ? 0 : 1,
      i,
      c: Math.abs((c[i] + c[i + 1]) / 2),
    });
  }
  const line = (pts: Pt[]) => pts.map((p, i) => `${i ? "L" : "M"}${f(p[0])} ${f(p[1])}`).join("");
  return { strips, edgeA: line(a), edgeB: line(b), shine: line(m) };
}
