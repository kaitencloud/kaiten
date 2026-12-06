import { resolve } from 'node:path';
import {
  findStaleExcludeEntries,
  storybookTestExclude,
} from './storybook-test-exclude';

const appRoot = resolve(import.meta.dirname, '..');

describe('storybookTestExclude', () => {
  it('names only story files that exist', () => {
    expect(findStaleExcludeEntries(storybookTestExclude, appRoot)).toEqual([]);
  });

  it('holds story files and nothing else', () => {
    for (const entry of storybookTestExclude) {
      expect(entry).toMatch(/^src\/.+\.stories\.tsx?$/);
    }
  });
});

describe('findStaleExcludeEntries', () => {
  const existing = 'src/components/ui/stories/select.stories.tsx';

  it('accepts an entry that names a file', () => {
    expect(findStaleExcludeEntries([existing], appRoot)).toEqual([]);
  });

  it('reports an entry whose file was moved or deleted', () => {
    const moved = 'src/components/ui/stories/removed-long-ago.stories.tsx';

    expect(findStaleExcludeEntries([existing, moved], appRoot)).toEqual([moved]);
  });

  it('reports an entry listed twice', () => {
    expect(findStaleExcludeEntries([existing, existing], appRoot)).toEqual([
      existing,
    ]);
  });
});
