/** The look every drawing's lines share: ink in the foreground color, so they follow the theme. */
export const ink = {
  stroke: "currentColor",
  strokeWidth: 2.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** The fill of a drawing's surfaces, light grey in the light theme and dark grey in the dark. */
export const surface = "fill-neutral-100 dark:fill-neutral-800";

/** The fill of a surface's shadow, or of a part a shade darker than it. */
export const shade = "fill-neutral-300 dark:fill-neutral-700";
