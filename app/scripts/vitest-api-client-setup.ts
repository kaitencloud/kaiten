/**
 * Vitest global setup, shared by the unit and storybook projects: it runs once
 * per run, before any test, and stops the run when the generated API client is
 * older than its inputs. Without it that shows as hundreds of "x is not a
 * function" failures that name no cause.
 */
import { staleReason } from './api-client-freshness';

export default function setup(): void {
  const reason = staleReason();
  if (reason) {
    const error = new Error(reason);
    // The message is the whole diagnosis: a stack trace would only bury it.
    error.stack = `Error: ${reason}`;
    throw error;
  }
}
