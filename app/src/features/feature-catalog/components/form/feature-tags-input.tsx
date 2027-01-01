import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { TagsInput } from '@/components/ui/tags-input';
import {
  addFeatureTags,
  FEATURE_TAG_MAX_LENGTH,
  FEATURE_TAGS_MAX,
  type FeatureTagRefusal,
} from '../../schemas';

type FeatureTagsInputProps = Omit<
  ComponentProps<typeof TagsInput<FeatureTagRefusal>>,
  'announce' | 'describeRefusal' | 'labels' | 'onAdd' | 'refusalTestId'
>;

// Written out in full, since no check reads a key built from a value at run time.
const REFUSAL_KEYS = {
  duplicate: 'Pages.Features.Mutation.Form.Tags.Refusals.duplicate',
  invalid: 'Pages.Features.Mutation.Form.Tags.Refusals.invalid',
  limit: 'Pages.Features.Mutation.Form.Tags.Refusals.limit',
  tooLong: 'Pages.Features.Mutation.Form.Tags.Refusals.tooLong',
} as const satisfies Record<FeatureTagRefusal['reason'], string>;

/**
 * The tags of a Feature as the chips of `TagsInput`: what is typed is added trimmed and in
 * lowercase, and a tag the contract would refuse (not made of words joined by hyphens, too
 * long, already there, or the twenty-first) is not added: it stays in the input and the
 * reason is said under it. The rules are those of `addFeatureTags`.
 */
export function FeatureTagsInput(props: FeatureTagsInputProps) {
  const { t } = useTranslation();

  return (
    <TagsInput
      {...props}
      announce={{
        added: (tags, total) =>
          t('Pages.Features.Mutation.Form.Tags.Announcements.added', {
            count: total,
            tags: tags.join(', '),
          }),
        removed: (tags, total) =>
          t('Pages.Features.Mutation.Form.Tags.Announcements.removed', {
            count: total,
            tags: tags.join(', '),
          }),
      }}
      describeRefusal={(refusal) =>
        t(REFUSAL_KEYS[refusal.reason], {
          max:
            refusal.reason === 'limit'
              ? FEATURE_TAGS_MAX
              : FEATURE_TAG_MAX_LENGTH,
          tag: refusal.tag,
        })
      }
      labels={{
        remove: (tag) => t('Pages.Features.Mutation.Form.Tags.remove', { tag }),
        selected: t('Pages.Features.Mutation.Form.Tags.selected'),
        suggestions: t('Pages.Features.Mutation.Form.Tags.suggestions'),
      }}
      onAdd={addFeatureTags}
      placeholder={t('Pages.Features.Mutation.Form.Placeholders.tags')}
      refusalTestId="feature-tag-refusal"
    />
  );
}
