import type { ComponentType } from "react";

import { AlertBell } from "./AlertBell";
import { Constellation } from "./Constellation";
import { Panels } from "./Panels";
import { QueryTable } from "./QueryTable";
import { ServerRack } from "./ServerRack";

/** The names of every drawing there is. */
export const DRAWING_NAMES = ["servers", "table", "alert", "constellation", "panels"] as const;

/** The name of a drawing. */
export type DrawingName = (typeof DRAWING_NAMES)[number];

/** Every drawing there is, by name. */
export const DRAWINGS: Record<DrawingName, ComponentType<{ className?: string }>> = {
  servers: ServerRack,
  table: QueryTable,
  alert: AlertBell,
  constellation: Constellation,
  panels: Panels,
};
