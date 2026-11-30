import {
  BriefcaseIcon,
  CircleHelpIcon,
  InfoIcon,
  LifeBuoyIcon,
  type LucideIcon,
} from "lucide-react";

/** pg_select1's repository on GitHub, where its source and issues are. */
export const REPO_URL = "https://github.com/AliasedFox/pg_select1";

/** AliasedFox, the company that makes pg_select1, whose site lists its open roles. */
export const ALIASEDFOX_URL = "https://aliasedfox.com";

/** Where people write for help with pg_select1 that isn't a bug or an idea for GitHub. */
export const SUPPORT_EMAIL = "select1@aliasedfox.com";

/** A page about pg_select1 rather than of the app, which anyone can open, signed in or not. */
export interface Resource {
  path: string;
  label: string;
  description: string;
  icon: LucideIcon;
}

/** The pages about pg_select1, in the order the header's Resources menu and the footer list them. */
export const RESOURCES: Resource[] = [
  { path: "/faq", label: "FAQ", description: "Answers to common questions", icon: CircleHelpIcon },
  { path: "/support", label: "Support", description: "Where to get help", icon: LifeBuoyIcon },
  { path: "/careers", label: "Careers", description: "Working on pg_select1", icon: BriefcaseIcon },
  {
    path: "/about",
    label: "About pg_select1",
    description: "What it is and who makes it",
    icon: InfoIcon,
  },
];

/** Answers the resource at `path`, if there's one. */
export function findResource(path: string): Resource | undefined {
  return RESOURCES.find((resource) => resource.path === path);
}
