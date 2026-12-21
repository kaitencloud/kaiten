import { cn } from '@/lib/utils';
import { useFormFieldContext } from './form-context';

function FormMessage({
  className,
  children,
  ...props
}: React.ComponentProps<'p'>) {
  const { formMessageId, errors } = useFormFieldContext();

  // Prioritize children (translated message) over errors (raw message)
  const body =
    children ??
    (errors?.length ? String(errors?.at(0)?.message ?? '') : undefined);

  if (!body) return null;

  // A message may quote what someone typed, such as a name in one long word: it breaks anywhere
  // rather than widening the form past the screen.
  return (
    <p
      data-slot="form-message"
      id={formMessageId}
      className={cn(
        'text-destructive-subtle-foreground text-[0.8rem] font-medium wrap-anywhere',
        className,
      )}
      {...props}
    >
      {body}
    </p>
  );
}

export default FormMessage;
