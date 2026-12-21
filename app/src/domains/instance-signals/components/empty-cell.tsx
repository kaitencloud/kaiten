/** A cell with nothing to say: a dash for the eye, and its words for a screen reader. */
export function EmptyCell({ label }: { label?: string }) {
  return (
    <span className="text-muted-foreground">
      <span aria-hidden="true">—</span>
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  );
}
