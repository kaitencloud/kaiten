import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, screen, userEvent, within } from 'storybook/test';
import { FeatureTagsInput } from '../form/feature-tags-input';

const meta = {
  title: 'Features/FeatureCatalog/TagsInput',
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

const SUGGESTIONS = [
  'access',
  'appearance',
  'enterprise',
  'export',
  'reporting',
  'security',
];

// The input as a field holds it: the tags are the field's, and a label names the input.
function TagsStory({ initial = [] }: { initial?: string[] }) {
  const [tags, setTags] = useState(initial);

  return (
    <div className="max-w-md space-y-2 p-4">
      <label className="text-sm font-medium" htmlFor="story-tags">
        Tags
      </label>
      <FeatureTagsInput
        id="story-tags"
        onChange={setTags}
        suggestions={SUGGESTIONS}
        value={tags}
      />
      <p className="text-xs text-muted-foreground">
        Press Enter or a comma to add a tag. Lowercase letters and digits, with
        single hyphens between words. Up to 20 tags.
      </p>
    </div>
  );
}

const tagsInput = (canvas: ReturnType<typeof within>) =>
  canvas.getByRole('combobox', { name: 'Tags' });

// Nothing yet: the input says what it takes.
export const Empty: Story = {
  render: () => <TagsStory />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(tagsInput(canvas)).toHaveAttribute('placeholder', 'Add a tag');
  },
};

// A tag is typed and added with Enter, or before a comma; it is trimmed and in lowercase.
export const TypedAndAdded: Story = {
  render: () => <TagsStory />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.type(tagsInput(canvas), '  Beta{Enter}Early-Access,');

    await expect(
      canvas.getByRole('button', { name: 'Remove beta' }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Remove early-access' }),
    ).toBeVisible();
    await expect(tagsInput(canvas)).toHaveValue('');
  },
};

// Each tag has a button that removes it, named by the tag; Backspace takes the last back.
export const WithTags: Story = {
  render: () => <TagsStory initial={['appearance', 'enterprise', 'ui']} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.click(canvas.getByRole('button', { name: 'Remove enterprise' }));
    await expect(
      canvas.queryByRole('button', { name: 'Remove enterprise' }),
    ).toBeNull();

    // The button gave the focus back to the input.
    await expect(tagsInput(canvas)).toHaveFocus();
    await userEvent.keyboard('{Backspace}');
    await expect(canvas.queryByRole('button', { name: 'Remove ui' })).toBeNull();
    await expect(
      canvas.getByRole('button', { name: 'Remove appearance' }),
    ).toBeVisible();
  },
};

// The tags other Features carry are offered while a tag is typed, minus the ones chosen.
export const Suggestions: Story = {
  render: () => <TagsStory initial={['export']} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.type(tagsInput(canvas), 're');
    const option = await screen.findByRole('option', { name: 'reporting' });
    await expect(screen.getAllByRole('option')).toHaveLength(1);

    await userEvent.click(option);

    await expect(
      canvas.getByRole('button', { name: 'Remove reporting' }),
    ).toBeVisible();
  },
};

// A tag that is not words joined by hyphens stays in the input, with the reason under it.
export const Refused: Story = {
  render: () => <TagsStory />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.type(tagsInput(canvas), 'Not valid{Enter}');

    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      '“not valid” is not a valid tag. Use lowercase letters and digits, with single hyphens between words.',
    );
    await expect(tagsInput(canvas)).toHaveValue('Not valid');
    await expect(tagsInput(canvas)).toHaveAttribute('aria-invalid', 'true');
  },
};

// Twenty tags is the most: the twenty-first stays in the input, with the reason under it.
export const Full: Story = {
  render: () => (
    <TagsStory
      initial={Array.from({ length: 20 }, (_, index) => `tag-${index + 1}`)}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.type(tagsInput(canvas), 'one-more{Enter}');

    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'A feature has at most 20 tags.',
    );
    await expect(canvas.getAllByRole('button', { name: /^Remove / })).toHaveLength(20);
  },
};
