import type { Meta, StoryObj } from '@storybook/react-vite';
import { useTranslation } from 'react-i18next';
import { expect, within } from 'storybook/test';
import {
  FEATURE_STAGE_LABEL_KEYS,
  FEATURE_STAGES,
  type FeatureStage,
} from '../../logic';
import { FeatureStageBadge } from '../feature-stage-badge';
import { FeatureStageMark } from '../feature-stage-mark';
import { expectLightTheme } from './expect-light-theme';

const meta = {
  title: 'Domains/FeatureCatalog/FeatureStageBadge',
  component: FeatureStageBadge,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  args: { stage: 'GA' },
} satisfies Meta<typeof FeatureStageBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

const LABELS: Record<FeatureStage, string> = {
  PLANNED: 'Planned',
  ALPHA: 'Alpha',
  BETA: 'Beta',
  GA: 'Generally available',
  DEPRECATED: 'Deprecated',
  ARCHIVED: 'Archived',
};

// The six stages in lifecycle order, as a list or a page draws them: an icon and a name
// on a tinted fill, never a colour alone.
export const Stages: Story = {
  render: () => (
    <div className="grid max-w-sm grid-cols-[8rem_auto] items-center gap-x-6 gap-y-3">
      <span className="text-xs text-muted-foreground">Stage</span>
      <span className="text-xs text-muted-foreground">Badge</span>
      {FEATURE_STAGES.map((stage) => (
        <div className="contents" key={stage}>
          <span className="font-mono text-xs text-muted-foreground">
            {stage}
          </span>
          <span>
            <FeatureStageBadge stage={stage} />
          </span>
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    for (const stage of FEATURE_STAGES) {
      const badge = await canvas.findByText(LABELS[stage]);

      await expect(badge).toBeVisible();
      await expect(badge).toHaveAttribute('data-stage', stage);
    }
  },
};

// The storybook runs in the dark theme: the same stages in the light one, where a tint that
// reads on a dark page has to read on a light one.
export const StagesLight: Story = {
  ...Stages,
  globals: { theme: 'light' },
  play: async (context) => {
    await expectLightTheme();
    await Stages.play?.(context);
  },
};

const SURFACES = [
  { name: 'The page', className: 'bg-background' },
  { name: 'A card', className: 'border bg-card' },
  { name: 'A muted row', className: 'bg-muted' },
];

// A badge sits on a page, in a card and, under the pointer, on the muted row of a table: its
// text reads on each of them, in the dark theme here and in the light one in
// `OnEverySurfaceLight`.
export const OnEverySurface: Story = {
  render: () => (
    <div className="grid max-w-5xl gap-3">
      {SURFACES.map(({ className, name }) => (
        <div
          className={`flex flex-wrap items-center gap-3 rounded-md p-3 ${className}`}
          key={name}
        >
          <span className="w-28 text-sm text-muted-foreground">{name}</span>
          {FEATURE_STAGES.map((stage) => (
            <FeatureStageBadge key={stage} stage={stage} />
          ))}
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findAllByText('Generally available'),
    ).toHaveLength(SURFACES.length);
    await expect(canvas.getAllByText('Archived')).toHaveLength(SURFACES.length);
  },
};

export const OnEverySurfaceLight: Story = {
  ...OnEverySurface,
  globals: { theme: 'light' },
  play: async (context) => {
    await expectLightTheme();
    await OnEverySurface.play?.(context);
  },
};

function MarksBesideNames() {
  const { t } = useTranslation();

  return (
    <ul className="grid max-w-xs gap-2 text-sm">
      {FEATURE_STAGES.map((stage) => (
        <li className="flex items-center gap-2" key={stage}>
          <FeatureStageMark stage={stage} />
          {t(FEATURE_STAGE_LABEL_KEYS[stage])}
        </li>
      ))}
    </ul>
  );
}

// The solid fill of each stage, as a list of choices puts it before a name. The mark is
// decoration: the name beside it says the stage.
export const Marks: Story = {
  render: () => <MarksBesideNames />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    for (const stage of FEATURE_STAGES) {
      await expect(await canvas.findByText(LABELS[stage])).toBeVisible();
    }
    const marks = canvasElement.querySelectorAll('[data-stage-mark]');

    await expect(marks).toHaveLength(FEATURE_STAGES.length);
    for (const mark of marks) {
      await expect(mark).toHaveAttribute('aria-hidden', 'true');
    }
  },
};

// The contract types the stage optional: with none there is nothing to draw.
export const WithoutStage: Story = {
  args: { stage: undefined },
  render: (args) => (
    <div className="flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">Stage:</span>
      <FeatureStageBadge {...args} />
      <span className="text-muted-foreground">
        nothing is drawn, and no stage is made up.
      </span>
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[data-stage]')).toBeNull();
    await expect(
      within(canvasElement).getByText(/no stage is made up/),
    ).toBeVisible();
  },
};
