/** The path of a smooth line through points, flat at each, so it never overshoots one. */
export function smoothLine(points: [number, number][]): string {
  return points
    .map(([x, y], i) => {
      const before = points[i - 1];
      if (!before) return `M${x} ${y}`;
      const middle = (before[0] + x) / 2;
      return `C${middle} ${before[1]} ${middle} ${y} ${x} ${y}`;
    })
    .join(" ");
}
