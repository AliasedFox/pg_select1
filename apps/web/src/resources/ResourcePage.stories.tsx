import preview from "../../.storybook/preview";
import { ResourcePage } from "./ResourcePage";
import { findResource } from "./resources";

const meta = preview.meta({
  title: "Resources/ResourcePage",
  component: ResourcePage,
});

export const Faq = meta.story({ args: { resource: findResource("/faq")! } });

export const Support = meta.story({ args: { resource: findResource("/support")! } });

export const Careers = meta.story({ args: { resource: findResource("/careers")! } });

export const About = meta.story({ args: { resource: findResource("/about")! } });
