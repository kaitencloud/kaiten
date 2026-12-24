/**
 * What a picker that links offers, in the order of the names as the language `locale` sorts them:
 * case and accents do not count, and a number in a name counts as a number, so that "Feature 2"
 * comes before "Feature 10". Two choices whose names compare as equal are in the order of their
 * slugs. The API answers the newest first, which reads as no order at all in a list to choose from.
 */
export function choicesByName<TChoice extends { name: string; slug: string }>(
  choices: readonly TChoice[],
  locale: string,
): TChoice[] {
  const { compare } = new Intl.Collator(locale, {
    numeric: true,
    sensitivity: 'base',
  });

  return [...choices].sort(
    (left, right) =>
      compare(left.name, right.name) || compare(left.slug, right.slug),
  );
}
