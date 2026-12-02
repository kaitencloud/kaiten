import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import FormField from '@/components/form/fields/form-field';
import FormControl from '@/components/form/form-control';
import { NO_SUGGESTIONS } from '@/components/ui/tags-input';
import {
  FEATURE_STAGE_LABEL_KEYS,
  FEATURE_STAGES,
  type FeatureStage,
} from '@/domains/feature-catalog';
import { generateSlug } from '@/functionals/slug';
import { withForm } from '@/hooks/form';
import { FEATURE_TAGS_MAX, featureFormOpts } from '../../schemas';
import { FeatureTagsInput } from './feature-tags-input';
import { FeatureTargetFields } from './feature-target-fields';

/**
 * What a Feature holds, in the order a person describes it: its name, the slug that names
 * it in an address, what it does, the stage it is created at, its tags and its target. The
 * stage is asked of a new Feature only, since it changes by a change of stage after that.
 * A new Feature's slug follows its name until the slug is typed in, and an edit locks it:
 * the API refuses another one.
 */
export const FeatureFormFields = withForm({
  ...featureFormOpts,
  props: { isEditing: false, suggestions: NO_SUGGESTIONS },
  render: function FeatureFormFieldsRender({ form, isEditing, suggestions }) {
    const { t } = useTranslation();
    // Set once the slug is typed in, and taken off when it is emptied: the name then fills it again.
    const slugTypedIn = useRef(false);

    return (
      <div className="space-y-6">
        <form.AppField name="name">
          {(field) => (
            <field.TextField
              label={t('Pages.Features.Mutation.Form.Labels.name')}
              onChange={(name) => {
                if (!isEditing && !slugTypedIn.current) {
                  // The slug is not the person's to have touched yet: it is neither marked
                  // so nor checked as a field of its own, which would mark it, and its
                  // refusal waits for them to leave it. The form checks it with the rest.
                  form.setFieldValue('slug', generateSlug(name), {
                    dontUpdateMeta: true,
                    dontValidate: true,
                  });
                  void form.validate('change');
                }
              }}
              placeholder={t('Pages.Features.Mutation.Form.Placeholders.name')}
              required
            />
          )}
        </form.AppField>
        <form.AppField name="slug">
          {(field) => (
            <field.TextField
              description={t(
                isEditing
                  ? 'Pages.Features.Mutation.Form.Descriptions.slugLocked'
                  : 'Pages.Features.Mutation.Form.Descriptions.slug',
              )}
              disabled={isEditing}
              label={t('Pages.Features.Mutation.Form.Labels.slug')}
              onChange={(slug) => {
                slugTypedIn.current = slug !== '';
              }}
              placeholder={t('Pages.Features.Mutation.Form.Placeholders.slug')}
              required
            />
          )}
        </form.AppField>
        <form.AppField name="description">
          {(field) => (
            <field.TextAreaField
              label={t('Pages.Features.Mutation.Form.Labels.description')}
              placeholder={t(
                'Pages.Features.Mutation.Form.Placeholders.description',
              )}
            />
          )}
        </form.AppField>
        {isEditing ? null : (
          <form.AppField name="stage">
            {(field) => (
              <field.SelectField
                description={t(
                  'Pages.Features.Mutation.Form.Descriptions.stage',
                )}
                getOptionLabel={(stage) =>
                  t(FEATURE_STAGE_LABEL_KEYS[stage as FeatureStage])
                }
                label={t('Pages.Features.Mutation.Form.Labels.stage')}
                options={[...FEATURE_STAGES]}
              />
            )}
          </form.AppField>
        )}
        <form.AppField name="tags">
          {() => (
            <FormField<string[]>
              description={t('Pages.Features.Mutation.Form.Descriptions.tags', {
                max: FEATURE_TAGS_MAX,
              })}
              label={t('Pages.Features.Mutation.Form.Labels.tags')}
            >
              {(field) => (
                <FormControl>
                  <FeatureTagsInput
                    onBlur={field.handleBlur}
                    onChange={field.handleChange}
                    onTextChange={(draft) => {
                      // What is typed is no tag yet and is no field of its own: it is held in
                      // the values, so that the form is checked with it, and neither marks
                      // the form as changed nor the field as touched.
                      form.setFieldValue('tagsDraft', draft, {
                        dontUpdateMeta: true,
                        dontValidate: true,
                      });
                      void form.validate('change');
                    }}
                    suggestions={suggestions}
                    value={field.value}
                  />
                </FormControl>
              )}
            </FormField>
          )}
        </form.AppField>
        <FeatureTargetFields form={form} />
      </div>
    );
  },
});
