import preview from "../../.storybook/preview";
import { ActivityLink } from "./ActivityLink";

const meta = preview.meta({
  title: "Alerts/ActivityLink",
  component: ActivityLink,
  decorators: [
    (Story) => (
      <div className="flex justify-end">
        <Story />
      </div>
    ),
  ],
});

export const Default = meta.story({ args: { current: false } });

export const OnTheActivityPage = meta.story({ args: { current: true } });
