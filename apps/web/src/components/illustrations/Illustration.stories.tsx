import preview from "../../../.storybook/preview";
import { DRAWING_NAMES } from "./drawings";
import { Illustration } from "./Illustration";

const meta = preview.meta({
  title: "Components/Illustration",
  component: Illustration,
  decorators: [
    (Story) => (
      <div className="w-[28rem]">
        <Story />
      </div>
    ),
  ],
  argTypes: { name: { control: "select", options: DRAWING_NAMES } },
});

export const Random = meta.story({});

export const Servers = meta.story({ args: { name: "servers" } });
export const Table = meta.story({ args: { name: "table" } });
export const Alert = meta.story({ args: { name: "alert" } });
export const Constellation = meta.story({ args: { name: "constellation" } });
export const Panels = meta.story({ args: { name: "panels" } });

/** Every drawing at once, to see them as a set. */
export const All = meta.story({
  decorators: [
    () => (
      <div className="grid w-[72rem] grid-cols-3 gap-8">
        {DRAWING_NAMES.map((name) => (
          <Illustration key={name} name={name} />
        ))}
      </div>
    ),
  ],
});
