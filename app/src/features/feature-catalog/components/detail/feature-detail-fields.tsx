import type { TFunction } from 'i18next';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import { EMPTY_VALUE, EMPTY_VALUE_CLASS_NAME } from '@/domains/feature-catalog';
import {
  InlineEditFooter,
  InlineEditPopover,
  InlineText,
  useCommitOnDismiss,
} from '@/functionals/inline-edit';
import { isSameField } from '@/lib/api/fresh-write';
import type { SaveFeatureFields } from '../../hooks/use-save-feature-fields';
import { useFeatureTagSuggestions } from '../../hooks/use-feature-tag-suggestions';
import { addFeatureTags, createFeatureFormSchema } from '../../schemas';
import { featureTags } from '../../utils/feature-list';
import { FeatureTagsInput } from '../form/feature-tags-input';
import { FeatureTags } from '../shared/feature-tags';

export const INLINE_EDIT = 'Pages.Features.Detail.inlineEdit';

export type FeatureFieldProps = {
  feature: Feature;
  onSaveFields: SaveFeatureFields;
  /** The value is plain text: a session that may not write a Feature. */
  disabled: boolean;
};

/**
 * What is wrong with a description, in words, or `null`. The rule is the one of
 * the creation form (`createFeatureFormSchema`), which is the contract's, so that the page refuses
 * what the API would and says it the same way.
 */
function validateDescription(t: TFunction, value: string): string | null {
  const [issue] =
    createFeatureFormSchema.shape.description.safeParse(value).error?.issues ??
    [];

  return issue ? t(issue.message) : null;
}

type DescriptionValueProps = {
  description: string;
  /** A session that may not write is not offered to add one: it reads a dash. */
  editable: boolean;
};

function DescriptionValue({ description, editable }: DescriptionValueProps) {
  const { t } = useTranslation();

  if (description) {
    return <span className="whitespace-pre-line">{description}</span>;
  }

  return (
    <span className={EMPTY_VALUE_CLASS_NAME}>
      {editable ? t(`${INLINE_EDIT}.addDescription`) : EMPTY_VALUE}
    </span>
  );
}

/** Emptied, the Feature has no description: the API takes it as absent, never as "". */
export function FeatureDescriptionField({
  feature,
  onSaveFields,
  disabled,
}: FeatureFieldProps) {
  const { t } = useTranslation();

  function renderDescription(description: string) {
    return <DescriptionValue description={description} editable={!disabled} />;
  }

  return (
    <InlineText
      multiline
      disabled={disabled}
      label={t(`${INLINE_EDIT}.editDescription`)}
      fieldLabel={t('Pages.Features.Detail.Details.Fields.description')}
      placeholder={t('Pages.Features.Mutation.Form.Placeholders.description')}
      value={feature.description ?? ''}
      renderValue={renderDescription}
      validate={(description) => validateDescription(t, description)}
      onSave={(description) =>
        onSaveFields({ description: description.trim() || undefined })
      }
    />
  );
}

type TagsEditorProps = {
  initial: string[];
  label: string;
  onCommit: (tags: string[]) => void;
  onCancel: () => void;
  setDismissHandler: (handler: (() => void) | null) => void;
};

/**
 * The tags field of the creation form, in place. A tag left typed and not yet added is
 * added when the tags are saved, if it can be; one the contract refuses keeps the editor
 * open, the reason said under the field.
 */
function TagsEditor({
  initial,
  label,
  onCommit,
  onCancel,
  setDismissHandler,
}: TagsEditorProps) {
  const { t } = useTranslation();
  const suggestions = useFeatureTagSuggestions();
  const [draft, setDraft] = useState(initial);
  const [typed, setTyped] = useState('');
  const pending = typed.trim() === '' ? null : addFeatureTags(draft, [typed]);
  const next = pending && !pending.refusal ? pending.tags : draft;
  // The server sorts the tags: the order they were typed in changes nothing.
  const sorted = [...next].sort();
  const canCommit =
    pending?.refusal == null && !isSameField(sorted, [...initial].sort());

  useCommitOnDismiss({
    setDismissHandler,
    draft: sorted,
    canCommit,
    onCommit,
  });

  return (
    <div className="flex flex-col gap-3">
      <FeatureTagsInput
        aria-label={label}
        autoFocus
        onChange={setDraft}
        onTextChange={setTyped}
        suggestions={suggestions}
        value={draft}
      />
      <InlineEditFooter
        submitLabel={t('Common.save')}
        canSubmit={canCommit}
        onSubmit={() => onCommit(sorted)}
        onCancel={onCancel}
      />
    </div>
  );
}

function TagsValue({ tags }: { tags: string[] }) {
  const { t } = useTranslation();

  return tags.length > 0 ? (
    <FeatureTags className="justify-end" tags={tags} />
  ) : (
    <span className={EMPTY_VALUE_CLASS_NAME}>
      {t('Pages.Features.Detail.Details.noTags')}
    </span>
  );
}

function renderTags(tags: string[]) {
  return <TagsValue tags={tags} />;
}

/** The tags of the Feature, saved together when the editor closes. */
export function FeatureTagsField({
  feature,
  onSaveFields,
  disabled,
}: FeatureFieldProps) {
  const { t } = useTranslation();
  const fieldLabel = t('Pages.Features.Detail.Details.Fields.tags');

  return (
    <InlineEditPopover<string[]>
      disabled={disabled}
      label={t(`${INLINE_EDIT}.editTags`)}
      fieldLabel={fieldLabel}
      value={[...featureTags(feature)]}
      isEqual={isSameField}
      renderValue={renderTags}
      onSave={(tags) => onSaveFields({ tags })}
      contentClassName="w-80"
    >
      {({ value: initial, commit, cancel, setDismissHandler }) => (
        <TagsEditor
          initial={initial}
          label={fieldLabel}
          onCommit={commit}
          onCancel={cancel}
          setDismissHandler={setDismissHandler}
        />
      )}
    </InlineEditPopover>
  );
}
