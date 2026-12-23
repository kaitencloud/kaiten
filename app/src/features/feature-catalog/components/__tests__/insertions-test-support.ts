// What a screen reader is told of: the elements put in the page. A live region or an alert that
// stays the same node with the same text says nothing again.

/** Watches the page from now on, and counts the elements put in it that match the selector. */
export function watchInsertions(selector: string) {
  let count = 0;
  const collect = (records: MutationRecord[]) => {
    for (const node of records.flatMap((record) => [...record.addedNodes])) {
      if (node instanceof Element) {
        count += node.querySelectorAll(selector).length;
        count += node.matches(selector) ? 1 : 0;
      }
    }
  };
  const observer = new MutationObserver(collect);

  observer.observe(document.body, { childList: true, subtree: true });

  return () => {
    collect(observer.takeRecords());

    return count;
  };
}
