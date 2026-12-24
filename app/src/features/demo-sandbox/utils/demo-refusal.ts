import { toast } from 'sonner';
import {
  getApiErrorMessage,
  isApiError,
  lookupProblemCode,
  type ProblemCodeTable,
} from '@/lib/errors';

interface DemoRefusal {
  /** What to say, and whether the person asked for something they cannot do. */
  messageKey: string;
  tone: 'info' | 'error';
}

const ALREADY_RUNNING: DemoRefusal = {
  messageKey: 'Features.DemoSandbox.Toasts.alreadyRunning',
  tone: 'info',
};

// The first four are expected: a double click, or a page that another tab or
// person left behind.
const REFUSAL_BY_CODE: ProblemCodeTable<DemoRefusal> = {
  'Demo.SeedAlreadyRunning': ALREADY_RUNNING,
  'Demo.ResetAlreadyRunning': ALREADY_RUNNING,
  'Demo.AlreadySeeded': {
    messageKey: 'Features.DemoSandbox.Toasts.alreadySeeded',
    tone: 'info',
  },
  'Demo.NotSeeded': {
    messageKey: 'Features.DemoSandbox.Toasts.nothingToReset',
    tone: 'info',
  },
  'Demo.SeedForbidden': {
    messageKey: 'Features.DemoSandbox.Toasts.seedForbidden',
    tone: 'error',
  },
  'Demo.ResetForbidden': {
    messageKey: 'Features.DemoSandbox.Toasts.resetForbidden',
    tone: 'error',
  },
  'Demo.NotDemoInstance': {
    messageKey: 'Features.DemoSandbox.Toasts.notSandbox',
    tone: 'error',
  },
};

function refusalOf(error: unknown): DemoRefusal | undefined {
  const code = isApiError(error)
    ? (error.data as { code?: unknown } | null | undefined)?.code
    : undefined;

  return typeof code === 'string'
    ? lookupProblemCode(REFUSAL_BY_CODE, code)
    : undefined;
}

/** The key of what a refusal means, when it is one the console words. */
export function demoRefusalKey(error: unknown): string | undefined {
  return refusalOf(error)?.messageKey;
}

/** Says why `POST /demo/seed` or `POST /demo/reset` was refused. */
export function showDemoRefusal(error: unknown, t: (key: string) => string) {
  const refusal = refusalOf(error);

  if (!refusal) {
    toast.error(getApiErrorMessage(error));
    return;
  }
  toast[refusal.tone](t(refusal.messageKey));
}
