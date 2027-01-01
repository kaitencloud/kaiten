import { describe, expect, it } from 'vite-plus/test';
import { choicesByName } from '../logic/choices-by-name';

const named = (...names: string[]) =>
  names.map((name, index) => ({ name, slug: `slug-${index}` }));
const sortedNames = (names: string[], locale = 'en') =>
  choicesByName(named(...names), locale).map((choice) => choice.name);

describe('the order of what a picker that links offers', () => {
  it('is the one of the names, whatever their case', () => {
    expect(sortedNames(['imports', 'Zones', 'audit log', 'Exports'])).toEqual([
      'audit log',
      'Exports',
      'imports',
      'Zones',
    ]);
  });

  it.each(['en', 'fr'])(
    'puts a letter with an accent beside the same letter without one, in %s',
    (locale) => {
      expect(
        sortedNames(['Zones', 'Étiquettes', 'Exports', 'écrans', 'Droits'], locale),
      ).toEqual(['Droits', 'écrans', 'Étiquettes', 'Exports', 'Zones']);
    },
  );

  it('is the one of the language it is read in', () => {
    const names = ['Zones', 'Ändring', 'Avtal'];

    expect(sortedNames(names, 'en')).toEqual(['Ändring', 'Avtal', 'Zones']);
    expect(sortedNames(names, 'sv')).toEqual(['Avtal', 'Zones', 'Ändring']);
  });

  it('counts a number in a name as a number', () => {
    expect(sortedNames(['Feature 10', 'Feature 2', 'Feature 1'])).toEqual([
      'Feature 1',
      'Feature 2',
      'Feature 10',
    ]);
  });

  it('is the one of the slugs for names that are the same, case and accents aside, however they came', () => {
    const choices = [
      { name: 'Exports', slug: 'exports-10' },
      { name: 'exports', slug: 'exports-2' },
      { name: 'Éxports', slug: 'exports' },
    ];
    const slugs = ['exports', 'exports-2', 'exports-10'];

    for (const came of [choices, [...choices].reverse()]) {
      expect(choicesByName(came, 'en').map((choice) => choice.slug)).toEqual(
        slugs,
      );
    }
  });

  it('leaves the list it was given as it was', () => {
    const choices = named('b', 'a');
    choicesByName(choices, 'en');

    expect(choices.map((choice) => choice.name)).toEqual(['b', 'a']);
  });
});
