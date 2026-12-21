import { Card, Dots, Drawing, Ring, Sparkle, Tick } from "./parts";
import { smoothLine } from "./smoothLine";
import { faint, fine, ink, shade, surface } from "./style";

// The chart's line: it crosses the threshold once, at its peak, and comes back under it.
const peak: [number, number] = [218, 218];
const line = smoothLine([
  [72, 318],
  [102, 298],
  [130, 308],
  [160, 280],
  [186, 290],
  peak,
  [250, 288],
  [282, 304],
  [314, 286],
]);
const threshold = 246;

/**
 * A chart whose line spikes over an alert's threshold and comes back, the bell it rang, and the
 * message that it's resolved: one of the drawings beside short pages.
 */
export function AlertBell({ className }: { className?: string }) {
  return (
    <Drawing className={className} turn={150}>
      <Dots x={56} y={86} cols={6} rows={4} />

      {/* the chart */}
      <Card x={48} y={150} w={290} h={214} r={20} />
      <path d="M72 176 h58" {...ink} strokeWidth={5} />
      <path d="M72 212 H314 M72 280 H314 M72 314 H314" {...fine} className="opacity-15" />
      <path d={`${line} V342 H72 Z`} className="fill-foreground/10" />
      <path
        d={`M72 ${threshold} H314`}
        {...ink}
        strokeWidth={2.5}
        strokeDasharray="7 8"
        className="stroke-destructive"
      />
      <path d={line} {...ink} strokeWidth={4} className="fill-none" />
      <circle cx={peak[0]} cy={peak[1]} r={16} className="fill-destructive/25" />
      <circle cx={peak[0]} cy={peak[1]} r={7.5} {...ink} className="fill-destructive" />

      {/* the bell, swinging from its loop */}
      <g transform="translate(306 54) rotate(14)" {...ink}>
        <circle cx={0} cy={2} r={9} className={surface} />
        <circle cx={0} cy={106} r={13} className="fill-slate" />
        <path
          d="M-50 94 C-38 84 -37 70 -37 50 C-37 22 -22 8 0 8 C22 8 37 22 37 50 C37 70 38 84 50 94 Z"
          className={surface}
        />
        <path
          d="M12 9.5 C28 13 37 27 37 50 C37 70 38 84 50 94 H24 C18 66 24 32 12 9.5 Z"
          stroke="none"
          className={shade}
        />
        <path
          d="M-50 94 C-38 84 -37 70 -37 50 C-37 22 -22 8 0 8 C22 8 37 22 37 50 C37 70 38 84 50 94 Z"
          className="fill-none"
        />
        <rect x={-57} y={88} width={114} height={16} rx={8} className="fill-highlight" />
        <path d="M-24 48 C-24 34 -19 27 -11 23" className={`fill-none ${faint}`} />
        <path d="M-60 34 q-9 16 -3 34 M-76 26 q-14 25 -4 52" className="fill-none" />
        <path d="M60 34 q9 16 3 34 M76 26 q14 25 4 52" className="fill-none" />
      </g>

      {/* the message that it's resolved */}
      <g transform="rotate(-3 288 370)">
        <Card x={194} y={336} w={186} h={64} r={17} depth={10} />
        <Tick x={226} y={368} r={16} />
        <path d="M258 359 h86" {...ink} strokeWidth={5} />
        <path d="M258 377 h56" {...ink} strokeWidth={5} className={faint} />
      </g>

      <Sparkle x={172} y={112} r={14} />
      <Sparkle x={156} y={404} r={9} />
      <Ring x={384} y={236} />
    </Drawing>
  );
}
