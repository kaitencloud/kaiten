import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import { useLeaveRestrictedDialog } from '@/domains/billing';
import { StackedFormDialog } from '@/functionals/stacked-form-dialog';
import { useFeatureForm } from '../../hooks/use-feature-form';
import { useFeatureWriteAccess } from '../../hooks/use-feature-write-access';
import { FeatureForm } from './feature-form';

type FeatureFormDialogProps = {
  /** The Feature to change; without one the dialog creates a new one. */
  feature?: Feature;
  onOpenChange: (open: boolean) => void;
  /** Called with the Feature the API answered; the dialog closes when it is left out. */
  onSuccess?: (feature: Feature) => void;
  open: boolean;
};

/**
 * The dialog a Feature is created or changed in, which a route opens over a page. The
 * buttons that lead to it are not drawn for a session that may not write a Feature, but
 * its address can be opened by hand: such a session is told so and the dialog closes,
 * which takes the address back to the page behind it. It draws nothing meanwhile, and
 * while the token is still being read.
 */
export function FeatureFormDialog({
  feature,
  onOpenChange,
  onSuccess,
  open,
}: FeatureFormDialogProps) {
  const access = useFeatureWriteAccess();

  useLeaveRestrictedDialog(access, () => onOpenChange(false), open);
  if (!access.allowed) {
    return null;
  }

  return (
    <WritingDialog
      key={feature?.slug}
      feature={feature}
      onOpenChange={onOpenChange}
      onSuccess={onSuccess}
      open={open}
    />
  );
}

/**
 * The dialog of a session that may write, which holds the form so as to know when the write
 * is out. Nothing closes it then: neither Cancel, nor Escape, nor a click outside, nor the
 * cross, for closing does not call the write off, and a person who closed the dialog would be
 * told of a write they thought they had called off. The back button is not held: the route
 * that opens the dialog acts on the answer only while it is still at the dialog's address.
 */
function WritingDialog({
  feature,
  onOpenChange,
  onSuccess,
  open,
}: FeatureFormDialogProps) {
  const { t } = useTranslation();
  const writing = useFeatureForm({
    feature,
    onSaved: onSuccess ?? (() => onOpenChange(false)),
  });

  const handleOpenChange = (next: boolean) => {
    if (!next && writing.pending) {
      return;
    }
    onOpenChange(next);
  };

  return (
    <StackedFormDialog
      confirmOnClose={false}
      onOpenChange={handleOpenChange}
      open={open}
      title={
        feature
          ? t('Pages.Features.Mutation.titleUpdate')
          : t('Pages.Features.Mutation.titleNew')
      }
    >
      <FeatureForm
        {...writing}
        feature={feature}
        onCancel={() => handleOpenChange(false)}
      />
    </StackedFormDialog>
  );
}
