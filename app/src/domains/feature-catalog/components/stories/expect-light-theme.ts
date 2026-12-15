import { expect } from 'storybook/test';

/**
 * What a story run in the light theme asserts first: the storybook starts in the dark theme, so
 * a light twin that did not get the light classes would pass its checks on the wrong surface.
 */
export async function expectLightTheme() {
  await expect(document.documentElement).toHaveClass('light');
  await expect(document.documentElement).not.toHaveClass('dark');
}
