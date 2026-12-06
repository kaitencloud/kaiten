import { describe, expect, it } from 'vite-plus/test';
import {
  createProblemCodeRecorder,
  describeProblemCodeViolations,
  problemCodeViolation,
  type MockedAnswer,
} from '../e2e/msw/problem-code-check';

const answer = (overrides: Partial<MockedAnswer> = {}): MockedAnswer => ({
  body: JSON.stringify({ code: 'GetCustomer.NotFound' }),
  contentType: 'application/problem+json',
  method: 'GET',
  status: 404,
  url: 'http://api.test/api/customers/acme',
  ...overrides,
});

describe('problemCodeViolation', () => {
  it('accepts a code the API answers, with its status', () => {
    expect(
      problemCodeViolation(
        answer({ body: JSON.stringify({ code: 'Customer.NotFound' }) }),
      ),
    ).toBeUndefined();
  });

  it('accepts a code of the API in a plain JSON body', () => {
    expect(
      problemCodeViolation(
        answer({
          body: JSON.stringify({ code: 'Customer.NotFound' }),
          contentType: 'application/json',
        }),
      ),
    ).toBeUndefined();
  });

  it('refuses a code the API does not know, and says so', () => {
    const violation = problemCodeViolation(
      answer({ body: JSON.stringify({ code: 'Billing.Down' }), status: 503 }),
    );

    expect(violation).toMatchObject({
      code: 'Billing.Down',
      expected: undefined,
      status: 503,
    });
    expect(describeProblemCodeViolations([violation!])).toContain(
      'GET http://api.test/api/customers/acme answered 503 Billing.Down: the code is unknown to the API',
    );
  });

  it('refuses a known code with another status, and names the status of the API', () => {
    const violation = problemCodeViolation(
      answer({ body: JSON.stringify({ code: 'Customer.NotFound' }), status: 422 }),
    );

    expect(violation).toMatchObject({ code: 'Customer.NotFound', expected: [404] });
    expect(describeProblemCodeViolations([violation!])).toContain(
      'answered 422 Customer.NotFound: the API answers 404',
    );
  });

  it('accepts the codes the API derives from the kind of an error', () => {
    expect(
      problemCodeViolation(
        answer({ body: JSON.stringify({ code: 'NOT_FOUND' }) }),
      ),
    ).toBeUndefined();
    expect(
      problemCodeViolation(
        answer({ body: JSON.stringify({ code: 'NOT_FOUND' }), status: 403 }),
      ),
    ).toMatchObject({ expected: [404] });
  });

  it('accepts a code of the saas-api service', () => {
    expect(
      problemCodeViolation(
        answer({
          body: JSON.stringify({ code: 'RequireScope.MissingScope' }),
          status: 403,
        }),
      ),
    ).toBeUndefined();
  });

  it('accepts the codes that app/error-codes.exceptions.json lists, at any status', () => {
    expect(
      problemCodeViolation(
        answer({ body: JSON.stringify({ code: 'NETWORK' }), status: 502 }),
      ),
    ).toBeUndefined();
  });

  it('accepts the reserved test prefix', () => {
    expect(
      problemCodeViolation(
        answer({ body: JSON.stringify({ code: 'Test.Unknown' }), status: 418 }),
      ),
    ).toBeUndefined();
  });

  it.each([
    ['a success', answer({ status: 200 })],
    ['a redirect', answer({ status: 302 })],
    ['a body with no code', answer({ body: '{"title":"x"}' })],
    ['a code that is not a string', answer({ body: '{"code":404}' })],
    ['a body that is not JSON', answer({ body: 'Jwt verification fails', contentType: 'text/plain' })],
    ['JSON that cannot be read', answer({ body: '{' })],
    ['an array', answer({ body: '[{"code":"Billing.Down"}]' })],
    ['an answer with no content type', answer({ contentType: null })],
  ])('passes %s', (_name, value) => {
    expect(problemCodeViolation(value)).toBeUndefined();
  });
});

describe('createProblemCodeRecorder', () => {
  it('records the refusals of the answers it sees, and empties itself when they are taken', async () => {
    const recorder = createProblemCodeRecorder();
    const request = new Request('http://api.test/api/customers');

    recorder.record(
      request,
      Response.json({ code: 'Billing.Down' }, { status: 503 }),
    );
    recorder.record(
      request,
      Response.json({ code: 'Customer.NotFound' }, { status: 404 }),
    );
    recorder.record(request, Response.json({ items: [] }));

    expect(await recorder.take()).toEqual([
      {
        code: 'Billing.Down',
        expected: undefined,
        method: 'GET',
        status: 503,
        url: 'http://api.test/api/customers',
      },
    ]);
    expect(await recorder.take()).toEqual([]);
  });

  it('leaves the body of the response to its reader', async () => {
    const recorder = createProblemCodeRecorder();
    const response = Response.json({ code: 'Billing.Down' }, { status: 503 });

    recorder.record(new Request('http://api.test/api/x'), response);

    expect(await response.json()).toEqual({ code: 'Billing.Down' });
  });
});
