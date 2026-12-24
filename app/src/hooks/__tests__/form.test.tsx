import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { createFormSubmitHandler, useAppForm } from '@/hooks/form';

function Harness() {
  const form = useAppForm({
    defaultValues: { amount: 1, kind: 'a', name: '', note: '' },
  });

  return (
    <form.AppForm>
      <form.AppField name="name">
        {(field) => <field.TextField label="Name" />}
      </form.AppField>
      <form.AppField name="note">
        {(field) => <field.TextAreaField label="Note" />}
      </form.AppField>
      <form.AppField name="amount">
        {(field) => <field.NumberField label="Amount" />}
      </form.AppField>
      <form.AppField name="kind">
        {(field) => (
          <field.SelectField
            getOptionLabel={(option) => String(option)}
            label="Kind"
            options={['a', 'b']}
          />
        )}
      </form.AppField>
      <form.SubmitButton label="Save" />
    </form.AppForm>
  );
}

// A field that suspends on its first render holds the nearest fallback on screen for
// about 300 ms, whatever its load time: the form would open behind a spinner. These
// render with no Suspense boundary and read straight away, so a field made `lazy`
// again fails here instead of in front of a person.
describe('useAppForm', () => {
  it('draws its fields and its submit button on the first render', () => {
    render(<Harness />);

    expect(screen.getByLabelText('Name')).toBeInTheDocument();
    expect(screen.getByLabelText('Note')).toBeInTheDocument();
    expect(screen.getByLabelText('Amount')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Kind' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });
});

function deferred() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });

  return { promise, reject, resolve };
}

const renderForm = (handleSubmit: () => void | Promise<void>, name = 'one') => {
  render(
    <form aria-label={name} onSubmit={createFormSubmitHandler(handleSubmit)} />,
  );

  return screen.getByRole('form', { name });
};

// Lets the handler see that the promise it waits on has settled.
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 0)));

describe('createFormSubmitHandler', () => {
  it('drops a submit that arrives while one runs, and still keeps the event to itself', async () => {
    const flight = deferred();
    const handleSubmit = vi.fn(() => flight.promise);
    const reachedParent = vi.fn();
    render(
      <div onSubmit={reachedParent}>
        <form aria-label="one" onSubmit={createFormSubmitHandler(handleSubmit)} />
      </div>,
    );
    const form = screen.getByRole('form', { name: 'one' });

    fireEvent.submit(form);
    // `false`: the default of the event was prevented.
    expect(fireEvent.submit(form)).toBe(false);

    expect(handleSubmit).toHaveBeenCalledTimes(1);
    expect(reachedParent).not.toHaveBeenCalled();
    flight.resolve();
    await settle();
  });

  it('lets a new submit through once the running one settled', async () => {
    const flight = deferred();
    const handleSubmit = vi.fn(() => flight.promise);
    const form = renderForm(handleSubmit);

    fireEvent.submit(form);
    flight.resolve();
    await settle();
    fireEvent.submit(form);

    expect(handleSubmit).toHaveBeenCalledTimes(2);
  });

  it('lets a new submit through after a rejection, which it leaves unhandled', async () => {
    const refusal = new Error('refused');
    const flight = deferred();
    let calls = 0;
    // Not a `vi.fn`: the runner's mock handles the promises it returns.
    const form = renderForm(() => {
      calls += 1;

      return calls === 1 ? flight.promise : Promise.resolve();
    });
    // The runner fails a run on a rejection nobody handles: hear it here instead.
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);

    try {
      fireEvent.submit(form);
      flight.reject(refusal);
      await settle();
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
    fireEvent.submit(form);
    await settle();

    expect(unhandled).toEqual([refusal]);
    expect(calls).toBe(2);
  });

  it('works with a handleSubmit that returns nothing', async () => {
    const handleSubmit = vi.fn(() => {});
    const form = renderForm(handleSubmit);

    fireEvent.submit(form);
    await settle();
    fireEvent.submit(form);

    expect(handleSubmit).toHaveBeenCalledTimes(2);
    await settle();
  });

  it('does not let a form that runs block another one', async () => {
    const flight = deferred();
    const handleSubmit = vi.fn(() => flight.promise);
    const first = renderForm(handleSubmit, 'first');
    const second = renderForm(handleSubmit, 'second');

    fireEvent.submit(first);
    fireEvent.submit(second);

    expect(handleSubmit).toHaveBeenCalledTimes(2);
    flight.resolve();
    await settle();
  });
});
