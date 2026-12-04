import { useTranslation } from 'react-i18next';
import { withForm } from '@/hooks/form';
import { cancelFormOpts } from '../../../../../schemas/cancel-form-options';
import {
  CANCEL_REASON_MAX_LENGTH,
  countReasonCharacters,
} from '../../../../../schemas/cancel-subscription.schema';

/**
 * Why the subscription is canceled: optional, and kept with the cancellation. Its
 * counter reads the characters the API counts, so the person sees the limit
 * before the API says it.
 */
export const CancelReasonField = withForm({
  ...cancelFormOpts,
  render: function CancelReasonFieldRender({ form }) {
    const { t } = useTranslation();

    return (
      <form.AppField name="reason">
        {(field) => (
          <field.CountedTextAreaField
            countCharacters={countReasonCharacters}
            counterLabel={(count, max) =>
              t(
                'Pages.Customers.Instances.Detail.Billing.Cancel.Fields.reasonCounter',
                { count, max },
              )
            }
            label={t(
              'Pages.Customers.Instances.Detail.Billing.Cancel.Fields.reason',
            )}
            maxLength={CANCEL_REASON_MAX_LENGTH}
            placeholder={t(
              'Pages.Customers.Instances.Detail.Billing.Cancel.Fields.reasonPlaceholder',
            )}
          />
        )}
      </form.AppField>
    );
  },
});
