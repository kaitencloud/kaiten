import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw/http';
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type {
  Instance,
  TargetingRuleRehearsal,
  TargetingRuleTrial,
} from '@/api-client';
import { handleGetInstances, handleTestTargetingRule } from '@/api-client/msw.gen';
// For its side effect: the REST client then throws an `ApiError`, which carries the
// words of the API's refusal.
import '@/lib/api/bootstrap';
import { CelTestDialog } from '../cel-test-dialog';

const EDITOR = 'Features.Targeting.Editor';
const RULE = "__kaiten.license.slug == 'scale'";

const instance = (slug: string, name: string) =>
  ({ id: `id-${slug}`, name, slug }) as Instance;

const rehearsalOf = (
  overrides: Partial<TargetingRuleRehearsal> = {},
): TargetingRuleRehearsal => ({
  entitlementTypes: {},
  facts: { license: { slug: 'scale' } },
  issues: [],
  matched: true,
  valid: true,
  ...overrides,
});

/** What the API was asked to rehearse, in order. */
let trials: TargetingRuleTrial[];
let answer: () => Response;

beforeEach(() => {
  trials = [];
  answer = () => HttpResponse.json(rehearsalOf());
  server.use(
    handleGetInstances({
      body: {
        hasMore: false,
        items: [
          instance('initech-prod', 'Initech Production'),
          instance('hooli-starter', 'Hooli Starter'),
        ],
      },
    }),
    handleTestTargetingRule(async ({ request }) => {
      trials.push((await request.json()) as TargetingRuleTrial);

      return answer();
    }),
  );
});

async function openDialog(rule = RULE) {
  const user = userEvent.setup();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <CelTestDialog rule={rule} />
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole('button', { name: `${EDITOR}.test` }));
  await screen.findByRole('dialog');

  return user;
}

const runButton = () => screen.getByRole('button', { name: `${EDITOR}.testRun` });

describe('the button that opens the rehearsal', () => {
  it('is disabled for an empty rule, and says why', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CelTestDialog rule="   " />
      </QueryClientProvider>,
    );

    const button = screen.getByRole('button', { name: `${EDITOR}.test` });
    expect(button).toBeDisabled();
    expect(button.closest('span')).toHaveAttribute(
      'title',
      `${EDITOR}.testDisabledHint`,
    );
  });

  it('shows the rule it will rehearse', async () => {
    await openDialog();

    expect(within(screen.getByRole('dialog')).getByText(RULE)).toBeVisible();
  });
});

describe('what a rehearsal sends', () => {
  it('sends the rule and the targeting key, with an empty context when none is given', async () => {
    const user = await openDialog();

    await user.type(
      screen.getByLabelText(`${EDITOR}.testTargetingKey`),
      'acme',
    );
    await user.click(runButton());

    await waitFor(() => expect(trials).toHaveLength(1));
    expect(trials[0]).toEqual({
      rule: RULE,
      targetingKey: 'acme',
      context: {},
    });
  });

  it('sends the context as the author typed it, parsed', async () => {
    const user = await openDialog();

    await user.click(screen.getByLabelText(`${EDITOR}.testContext`));
    await user.paste('{"plan": "pro", "seats": 3}');
    await user.click(runButton());

    await waitFor(() => expect(trials).toHaveLength(1));
    expect(trials[0].context).toEqual({ plan: 'pro', seats: 3 });
  });

  it('puts the chosen instance under context.kaiten, beside what the author wrote there', async () => {
    const user = await openDialog();

    await user.click(screen.getByLabelText(`${EDITOR}.testContext`));
    await user.paste('{"plan": "pro", "kaiten": {"extra": true}}');
    await user.click(screen.getByRole('combobox'));
    await user.click(
      await screen.findByRole('option', { name: 'Initech Production' }),
    );
    await user.click(runButton());

    await waitFor(() => expect(trials).toHaveLength(1));
    expect(trials[0].context).toEqual({
      plan: 'pro',
      kaiten: { extra: true, instanceSlug: 'initech-prod' },
    });
  });

  it('puts the chosen instance under context.kaiten when the author wrote no context', async () => {
    const user = await openDialog();

    await user.click(screen.getByRole('combobox'));
    await user.click(
      await screen.findByRole('option', { name: 'Hooli Starter' }),
    );
    await user.click(runButton());

    await waitFor(() => expect(trials).toHaveLength(1));
    expect(trials[0].context).toEqual({ kaiten: { instanceSlug: 'hooli-starter' } });
  });

  it('sends no instance when "none" is chosen again', async () => {
    const user = await openDialog();

    await user.click(screen.getByRole('combobox'));
    await user.click(
      await screen.findByRole('option', { name: 'Hooli Starter' }),
    );
    await user.click(screen.getByRole('combobox'));
    await user.click(
      await screen.findByRole('option', { name: `${EDITOR}.testInstanceNone` }),
    );
    await user.click(runButton());

    await waitFor(() => expect(trials).toHaveLength(1));
    expect(trials[0].context).toEqual({});
  });
});

describe('a context that is not JSON', () => {
  it('is refused with a message, and nothing is sent', async () => {
    const user = await openDialog();

    await user.click(screen.getByLabelText(`${EDITOR}.testContext`));
    await user.paste('{"plan": ');
    await user.click(runButton());

    expect(await screen.findByText(`${EDITOR}.testContextInvalid`)).toBeVisible();
    expect(trials).toEqual([]);
  });

  it('stops being refused once it is fixed', async () => {
    const user = await openDialog();
    const context = screen.getByLabelText(`${EDITOR}.testContext`);

    await user.click(context);
    await user.paste('nope');
    await user.click(runButton());
    expect(await screen.findByText(`${EDITOR}.testContextInvalid`)).toBeVisible();

    await user.clear(context);
    await user.paste('{}');
    await user.click(runButton());

    await waitFor(() => expect(trials).toHaveLength(1));
    expect(screen.queryByText(`${EDITOR}.testContextInvalid`)).not.toBeInTheDocument();
  });
});

describe('what an earlier run left on the screen', () => {
  it('is gone when the next run is refused for its context: only the hint shows after a failed run', async () => {
    answer = () => HttpResponse.json({ detail: 'Down', status: 500 }, { status: 500 });
    const user = await openDialog();
    await user.click(runButton());
    expect(await screen.findByRole('alert')).toBeVisible();

    await user.click(screen.getByLabelText(`${EDITOR}.testContext`));
    await user.paste('{"plan": ');
    await user.click(runButton());

    expect(await screen.findByText(`${EDITOR}.testContextInvalid`)).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(trials).toHaveLength(1);
  });

  it('is gone when the next run is refused for its context: only the hint shows after an outcome', async () => {
    const user = await openDialog();
    await user.click(runButton());
    expect(await screen.findByText(`${EDITOR}.testMatched`)).toBeVisible();

    await user.click(screen.getByLabelText(`${EDITOR}.testContext`));
    await user.paste('{"plan": ');
    await user.click(runButton());

    expect(await screen.findByText(`${EDITOR}.testContextInvalid`)).toBeVisible();
    expect(screen.queryByText(`${EDITOR}.testMatched`)).not.toBeInTheDocument();
    expect(screen.queryByText(`${EDITOR}.testFacts`)).not.toBeInTheDocument();
  });

  it('is gone when the dialog is closed and opened again', async () => {
    const user = await openDialog();
    await user.click(runButton());
    expect(await screen.findByText(`${EDITOR}.testMatched`)).toBeVisible();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: `${EDITOR}.test` }));
    await screen.findByRole('dialog');

    expect(screen.queryByText(`${EDITOR}.testMatched`)).not.toBeInTheDocument();
    expect(screen.queryByText(`${EDITOR}.testFacts`)).not.toBeInTheDocument();
  });

  it('keeps no error either when the dialog is closed and opened again', async () => {
    answer = () => HttpResponse.json({ detail: 'Down', status: 500 }, { status: 500 });
    const user = await openDialog();
    await user.click(runButton());
    expect(await screen.findByRole('alert')).toBeVisible();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: `${EDITOR}.test` }));
    await screen.findByRole('dialog');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('what a rehearsal shows', () => {
  it('says the rule matched, with the facts it read', async () => {
    const user = await openDialog();

    await user.click(runButton());

    expect(await screen.findByText(`${EDITOR}.testMatched`)).toBeVisible();
    expect(screen.getByText(`${EDITOR}.testFacts`)).toBeVisible();
    expect(
      screen.getByText((_, element) => element?.tagName === 'PRE' && /"slug": "scale"/.test(element.textContent ?? '')),
    ).toBeVisible();
  });

  it('says the rule did not match', async () => {
    answer = () => HttpResponse.json(rehearsalOf({ matched: false }));
    const user = await openDialog();

    await user.click(runButton());

    expect(await screen.findByText(`${EDITOR}.testNotMatched`)).toBeVisible();
    expect(screen.queryByText(`${EDITOR}.testMatched`)).not.toBeInTheDocument();
  });

  it('gives the engine\'s words when it could not answer, and not a verdict', async () => {
    answer = () =>
      HttpResponse.json(
        rehearsalOf({
          // `matched` means nothing next to an evaluation error.
          matched: true,
          evaluationError: 'no such key: region',
        }),
      );
    const user = await openDialog();

    await user.click(runButton());

    expect(await screen.findByText(`${EDITOR}.testEvaluationError`)).toBeVisible();
    expect(screen.getByText('no such key: region')).toBeVisible();
    expect(screen.queryByText(`${EDITOR}.testMatched`)).not.toBeInTheDocument();
    expect(screen.queryByText(`${EDITOR}.testNotMatched`)).not.toBeInTheDocument();
  });

  it('lists the problems of a rule that is not valid, and not a verdict', async () => {
    answer = () =>
      HttpResponse.json(
        rehearsalOf({
          valid: false,
          matched: true,
          issues: [
            { message: 'unknown entitlement "seatz"', line: 1, column: 3 },
            { message: 'expected a boolean', line: 1, column: 20 },
          ],
        }),
      );
    const user = await openDialog();

    await user.click(runButton());

    expect(await screen.findByText(`${EDITOR}.testInvalidRule`)).toBeVisible();
    expect(screen.getByText('unknown entitlement "seatz"')).toBeVisible();
    expect(screen.getByText('expected a boolean')).toBeVisible();
    expect(screen.queryByText(`${EDITOR}.testMatched`)).not.toBeInTheDocument();
  });

  it('replaces the previous outcome with the next one', async () => {
    const user = await openDialog();
    await user.click(runButton());
    expect(await screen.findByText(`${EDITOR}.testMatched`)).toBeVisible();

    answer = () => HttpResponse.json(rehearsalOf({ matched: false }));
    await user.click(runButton());

    expect(await screen.findByText(`${EDITOR}.testNotMatched`)).toBeVisible();
    expect(screen.queryByText(`${EDITOR}.testMatched`)).not.toBeInTheDocument();
  });
});

describe('a rehearsal that could not be run', () => {
  it('tells the author when the API answers with an error, and shows no outcome', async () => {
    answer = () =>
      HttpResponse.json(
        { detail: 'The rehearsal service is down', status: 500, title: 'Internal Server Error' },
        { status: 500 },
      );
    const user = await openDialog();

    await user.click(runButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The rehearsal service is down',
    );
    expect(screen.queryByText(`${EDITOR}.testMatched`)).not.toBeInTheDocument();
    expect(screen.queryByText(`${EDITOR}.testNotMatched`)).not.toBeInTheDocument();
  });

  it('tells the author when the API cannot be reached', async () => {
    server.use(handleTestTargetingRule(() => HttpResponse.error()));
    const user = await openDialog();

    await user.click(runButton());

    expect(await screen.findByRole('alert')).toBeVisible();
  });

  it('takes the previous outcome off the screen, and puts the error in its place', async () => {
    const user = await openDialog();
    await user.click(runButton());
    expect(await screen.findByText(`${EDITOR}.testMatched`)).toBeVisible();

    answer = () =>
      HttpResponse.json({ detail: 'Gateway timeout', status: 504 }, { status: 504 });
    await user.click(runButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('Gateway timeout');
    expect(screen.queryByText(`${EDITOR}.testMatched`)).not.toBeInTheDocument();
  });

  it('clears the error when the next run works', async () => {
    answer = () => HttpResponse.json({ detail: 'Down', status: 500 }, { status: 500 });
    const user = await openDialog();
    await user.click(runButton());
    expect(await screen.findByRole('alert')).toBeVisible();

    answer = () => HttpResponse.json(rehearsalOf());
    await user.click(runButton());

    expect(await screen.findByText(`${EDITOR}.testMatched`)).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
