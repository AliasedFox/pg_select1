/** The look every drawing's outlines share: ink in the foreground color, so they follow the theme. */
export const ink = {
  stroke: "currentColor",
  strokeWidth: 3,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** The same ink, thinner, for the details within an outline. */
export const fine = { ...ink, strokeWidth: 2 } as const;

/** The fill of what faces the viewer: white in the light theme, dark grey in the dark. */
export const surface = "fill-white dark:fill-neutral-800";

/** The fill of a side turned from the light, so things have some depth. */
export const shade = "fill-neutral-300 dark:fill-neutral-600";

/** The fill of what's set into a surface, like a server in its rack. */
export const inset = "fill-neutral-100 dark:fill-neutral-900";

/** The stroke of what's there but not to be read, like a card's lines of text. */
export const faint = "stroke-neutral-400 dark:stroke-neutral-500";
