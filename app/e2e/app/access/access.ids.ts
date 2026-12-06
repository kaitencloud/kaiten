import { stableUuid } from '../_support/model/stable-uuid';

/** The id the mocks give a user, for a spec that asserts a request addressed to them. */
export const accessUserId = (key: string) => stableUuid(`access-${key}`);
