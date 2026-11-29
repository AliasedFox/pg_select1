import preview from "../../.storybook/preview";
import { ResourcePage } from "./ResourcePage";
import { findResource } from "./resources";

const meta = preview.meta({
  title: "Resources/ResourcePage",
  component: ResourcePage,
});

export const Careers = meta.story({ args: { resource: findResource("/careers")! } });

// A page that isn't written yet: only its title and what it'll hold.
export const NotWrittenYet = meta.story({ args: { resource: findResource("/about")! } });
