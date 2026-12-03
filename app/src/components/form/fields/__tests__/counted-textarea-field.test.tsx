import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { countTextCharacters } from '@/components/form/fields/counted-textarea-field';
import { useAppForm } from '@/hooks/form';

const MAX = 5;

function Harness() {
  const form = useAppForm({
    defaultValues: { note: '' },
    validators: {
      onChange: z.object({
        note: z
          .string()
          .refine((note) => countTextCharacters(note) <= MAX, 'Too long'),
      }),
    },
  });

  return (
    <form.AppField name="note">
      {(field) => (
        <field.CountedTextAreaField
          counterLabel={(count, max) => `${count}/${max} characters`}
          label="Note"
          maxLength={MAX}
        />
      )}
    </form.AppField>
  );
}

describe('CountedTextAreaField', () => {
  it('counts code points of the trimmed text, as the API does', () => {
    expect(countTextCharacters('  ab  ')).toBe(2);
    expect(countTextCharacters('\u{1F600}\u{1F600}')).toBe(2);
  });

  it('says the count as its description while the text fits', async () => {
    render(<Harness />);
    const note = await screen.findByLabelText('Note');

    fireEvent.change(note, { target: { value: ' \u{1F600}abc ' } });

    expect(await screen.findByText('4/5 characters')).toBeInTheDocument();
    expect(screen.queryByText('Too long')).toBeNull();
  });

  it('says the count again below the refusal once the text is too long', async () => {
    render(<Harness />);
    const note = await screen.findByLabelText('Note');

    fireEvent.change(note, { target: { value: 'abcdef' } });
    fireEvent.blur(note);

    expect(await screen.findByText('Too long')).toBeInTheDocument();
    expect(screen.getByText('6/5 characters')).toHaveAttribute(
      'data-slot',
      'form-counter',
    );
  });
});
