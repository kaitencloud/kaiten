import { describe, expect, it } from 'vite-plus/test';
import type { DeploymentZoneFormValues } from '../../schemas/deployment-zone.schema';
import { deploymentZoneFormValuesToWriteBody } from '../deployment-zone-form.shared';

const formValues: DeploymentZoneFormValues = {
  name: 'AWS eu-west-1',
  type: 'production',
  description: 'Primary production zone',
  metadata: { region: 'eu-west-1' },
  releaseId: 'release-1',
  slug: 'aws-eu-west-1',
};

// The body of a creation. A zone is edited in place on its page, with a body
// that never carries a release or a slug (`deploymentZoneToUpdateBody`).
describe('deploymentZoneFormValuesToWriteBody', () => {
  it('keeps releaseId', () => {
    const body = deploymentZoneFormValuesToWriteBody(formValues);

    expect(body.releaseId).toBe('release-1');
  });

  it('normalizes a null releaseId to undefined', () => {
    const body = deploymentZoneFormValuesToWriteBody({
      ...formValues,
      releaseId: null,
    });

    expect(body.releaseId).toBeUndefined();
  });

  it('keeps the other writable fields intact', () => {
    const body = deploymentZoneFormValuesToWriteBody(formValues);

    expect(body).toMatchObject({
      name: 'AWS eu-west-1',
      type: 'production',
      description: 'Primary production zone',
      metadata: { region: 'eu-west-1' },
    });
  });

  it('keeps the slug', () => {
    const body = deploymentZoneFormValuesToWriteBody(formValues);

    expect(body.slug).toBe('aws-eu-west-1');
  });

  it('omits an empty slug so the API generates it', () => {
    const body = deploymentZoneFormValuesToWriteBody({
      ...formValues,
      slug: '  ',
    });

    expect(body.slug).toBeUndefined();
  });
});
