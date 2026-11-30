import { Card, Drawing } from "./parts";
import { ink } from "./style";

// The chart's line: it crosses the threshold once, at the fifth point, and comes back under it.
const points: [number, number][] = [
  [84, 330],
  [116, 306],
  [148, 316],
  [180, 282],
  [212, 296],
  [240, 214],
  [268, 270],
  [296, 304],
  [326, 292],
];
const threshold = 236;
const line = points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x} ${y}`).join(" ");

// The bell's top, where it hangs and swings from.
const bx = 300;
const by = 84;

/**
 * A chart whose line spikes over an alert's threshold and comes back, and a bell ringing with a
 * message on its way: one of the drawings beside short pages.
 */
export function AlertBell({ className }: { className?: string }) {
  return (
    <Drawing className={className}>
      {/* the chart */}
      <Card x={60} y={176} w={290} h={196} r={20} />
      <g {...ink} className="fill-none">
        <path d="M84 268 H326 M84 304 H326 M84 340 H326" strokeWidth={1.5} className="opacity-25" />
        <path
          d={`M84 ${threshold} H326`}
          strokeWidth={2.5}
          strokeDasharray="8 8"
          className="stroke-destructive"
        />
        <path d={`${line} L326 348 L84 348 Z`} stroke="none" className="fill-foreground/10" />
        <path d={line} strokeWidth={3.5} />
      </g>
      <g {...ink} strokeWidth={2.5}>
        <circle cx={240} cy={214} r={8} className="fill-destructive" />
        <circle cx={296} cy={304} r={8} className="fill-success" />
      </g>

      {/* the bell, swinging */}
      <g {...ink} transform={`rotate(-14 ${bx} ${by})`}>
        <circle cx={bx} cy={by + 104} r={11} className="fill-slate" />
        <path
          d={`M${bx - 54} ${by + 96} L${bx - 42} ${by + 78} C${bx - 42} ${by + 36} ${bx - 34} ${by + 6} ${bx} ${by + 6} C${bx + 34} ${by + 6} ${bx + 42} ${by + 36} ${bx + 42} ${by + 78} L${bx + 54} ${by + 96} Z`}
          className="fill-neutral-100 dark:fill-neutral-300"
        />
        <path d={`M${bx - 20} ${by + 26} q-12 10 -12 34`} className="fill-none opacity-50" />
        <circle cx={bx} cy={by} r={7} className="fill-slate" />
        <circle cx={bx + 40} cy={by + 14} r={13} className="fill-highlight" />
      </g>
      <g {...ink} className="fill-none opacity-60" strokeWidth={2}>
        <path d={`M${bx - 72} ${by + 30} q-14 26 2 52`} />
        <path d={`M${bx - 90} ${by + 20} q-22 38 2 76`} />
      </g>

      {/* the message it sends */}
      <g {...ink}>
        <path
          d="M238 396 h130 a14 14 0 0 1 14 14 v20 a14 14 0 0 1 -14 14 h-96 l-18 14 v-14 h-16 a14 14 0 0 1 -14 -14 v-20 a14 14 0 0 1 14 -14 Z"
          className="fill-background"
        />
        <path d="M244 414 h84 M244 428 h52" strokeWidth={4} className="opacity-60" />
        <circle cx={360} cy={420} r={7} className="fill-success" strokeWidth={2} />
      </g>
    </Drawing>
  );
}
