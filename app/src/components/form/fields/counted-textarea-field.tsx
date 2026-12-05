import TextareaField from '@/components/form/fields/textarea-field';
import { useFieldContext } from '@/components/form/form-context';

/** Code points of the trimmed text: how the API counts a text it limits. */
export const countTextCharacters = (text: string) =>
  Array.from(text.trim()).length;

type CountedTextareaFieldProps = {
  className?: string;
  /** Counts the value as the API does; code points of the trimmed text by default. */
  countCharacters?: (value: string) => number;
  /** The counter's words, for example "12/500 characters". */
  counterLabel: (count: number, max: number) => string;
  disabled?: boolean;
  label: string;
  maxLength: number;
  placeholder?: string;
  required?: boolean;
};

/**
 * A textarea with a counter of its characters against a limit, so the person
 * sees the limit before the API says it. The counter is the field's
 * description; once the text is too long the field's error takes that place,
 * and the counter is said again below it, since the person still has to see by
 * how much. The limit itself is the form schema's to enforce.
 */
const CountedTextareaField = ({
  countCharacters = countTextCharacters,
  counterLabel,
  maxLength,
  ...props
}: CountedTextareaFieldProps) => {
  const field = useFieldContext<string | null>();
  const count = countCharacters(field.state.value ?? '');
  const counter = counterLabel(count, maxLength);

  return (
    <div className="space-y-1.5">
      <TextareaField {...props} description={counter} />
      {count > maxLength ? (
        <p
          className="text-destructive-subtle-foreground text-[0.8rem] font-medium"
          data-slot="form-counter"
        >
          {counter}
        </p>
      ) : null}
    </div>
  );
};

export default CountedTextareaField;
