import { useTranslation } from 'react-i18next';
import { FormDialog } from '@/components/dialog';
import { DialogFormSkeleton } from '@/components/dialog/dialog-form-skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ReadProblem } from './read-problem';

// The header of a dialog that links, and what it shows in place of its form: the lists it reads are
// on their way or were refused, or there is nothing to link. Each of those is a body and the footer
// that leaves the dialog.

type LinkDialogHeaderProps = {
  /** What the dialog asks to choose: a dialog with nothing to choose leaves it out. */
  description?: string;
  title: string;
};

export function LinkDialogHeader({
  description,
  title,
}: LinkDialogHeaderProps) {
  return (
    <FormDialog.Header>
      <FormDialog.Title>{title}</FormDialog.Title>
      {description ? (
        <FormDialog.Description>{description}</FormDialog.Description>
      ) : null}
    </FormDialog.Header>
  );
}

type ExitProps = {
  label: string;
  onClose: () => void;
};

function Exit({ label, onClose }: ExitProps) {
  return (
    <FormDialog.Footer>
      <Button onClick={onClose} type="button" variant="outline">
        {label}
      </Button>
    </FormDialog.Footer>
  );
}

/** The dialog while what the form offers is read: the shape of its `fields`. */
export function LinkDialogLoading({
  fields,
  onClose,
}: {
  fields: number;
  onClose: () => void;
}) {
  const { t } = useTranslation();

  return (
    <>
      <FormDialog.Content>
        <DialogFormSkeleton fields={fields} />
      </FormDialog.Content>
      <Exit label={t('Common.cancel')} onClose={onClose} />
    </>
  );
}

type LinkDialogProblemProps = {
  error: unknown;
  onClose: () => void;
  onRetry: () => void;
  testId: string;
  titleKey: string;
};

/** A read the form needs that failed: the API's words, with a way to ask again. */
export function LinkDialogProblem({
  onClose,
  ...problem
}: LinkDialogProblemProps) {
  const { t } = useTranslation();

  return (
    <>
      <FormDialog.Content>
        <ReadProblem {...problem} />
      </FormDialog.Content>
      <Exit label={t('Common.close')} onClose={onClose} />
    </>
  );
}

/** What the dialog says when there is nothing to link: no picker, and nothing to send. */
export function LinkDialogNotice({
  children,
  onClose,
}: {
  children: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();

  return (
    <>
      <FormDialog.Content>
        <Alert>
          <AlertDescription>{children}</AlertDescription>
        </Alert>
      </FormDialog.Content>
      <Exit label={t('Common.close')} onClose={onClose} />
    </>
  );
}
