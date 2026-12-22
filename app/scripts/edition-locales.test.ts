import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  editionLocalesDir,
  loadEditionLocales,
  sharedRoots,
} from './edition-locales';

describe('the edition’s text, as the i18n checks read it', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'kaiten-edition-locales-'));
  });

  afterEach(() => {
    rmSync(directory, { force: true, recursive: true });
  });

  test('is under ee/locales', () => {
    expect(editionLocalesDir('/app')).toBe('/app/ee/locales');
  });

  test('is none in a Community export, which has no app/ee', async () => {
    const load = vi.fn();

    await expect(loadEditionLocales(directory, load)).resolves.toBeUndefined();
    expect(load).not.toHaveBeenCalled();
  });

  // The files are imported by the checks' own runner (tsx): the test's, a dev
  // server, serves no file outside the app, so it stands in for the import.
  test('is read in both languages', async () => {
    writeFileSync(join(directory, 'en.ts'), '');
    writeFileSync(join(directory, 'fr.ts'), '');
    const load = vi.fn(async (file: string) => ({
      Cloud: { title: file.endsWith('fr.ts') ? 'Titre' : 'Title' },
    }));

    await expect(loadEditionLocales(directory, load)).resolves.toEqual({
      en: { Cloud: { title: 'Title' } },
      fr: { Cloud: { title: 'Titre' } },
    });
    expect(load.mock.calls).toEqual([
      [join(directory, 'en.ts')],
      [join(directory, 'fr.ts')],
    ]);
  });

  test('names the roots it shares with the shared text', () => {
    expect(
      sharedRoots(
        { Common: {}, Pages: {} },
        { Cloud: {}, Pages: { Stripe: {} } },
      ),
    ).toEqual(['Pages']);
    expect(sharedRoots({ Common: {}, Pages: {} }, { Cloud: {} })).toEqual([]);
  });
});
