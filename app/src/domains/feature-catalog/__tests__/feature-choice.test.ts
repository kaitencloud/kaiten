import { describe, expect, it } from 'vite-plus/test';
import { buildFeature } from '../../../../e2e/app/_support/fixtures';
import { featureChoiceLabelOf } from '../logic/feature-choice';

const stageName = (stage: string) => stage.toLowerCase();

describe('what a picker shows of a Feature', () => {
  it('writes its name and its stage', () => {
    const checkout = buildFeature({
      name: 'New checkout',
      slug: 'new-checkout',
      stage: 'BETA',
    });

    expect(featureChoiceLabelOf([checkout], stageName)(checkout)).toBe(
      'New checkout · beta',
    );
  });

  it('adds the slug when another Feature offered has the same name, and only to those', () => {
    const offered = [
      buildFeature({ name: 'Exports', slug: 'exports', stage: 'GA' }),
      buildFeature({ name: 'Exports', slug: 'exports-2', stage: 'ALPHA' }),
      buildFeature({ name: 'Imports', slug: 'imports', stage: 'GA' }),
    ];
    const labelOf = featureChoiceLabelOf(offered, stageName);

    expect(offered.map(labelOf)).toEqual([
      'Exports (exports) · ga',
      'Exports (exports-2) · alpha',
      'Imports · ga',
    ]);
  });

  it('writes the name alone for a Feature the API sent without a stage', () => {
    const feature = {
      ...buildFeature({ name: 'Exports', slug: 'exports' }),
      stage: undefined,
    };

    expect(featureChoiceLabelOf([feature], stageName)(feature)).toBe('Exports');
  });
});
