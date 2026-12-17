# matrix-grid

A grid of rows against columns: a head that stays on top, a first column that
stays on the left, rows grouped under headings that fold. It scrolls inside its
own frame, so the page never scrolls sideways for it. It is a plain table, so a
screen reader announces the row and the column of a cell.

Consumers: the AI rate card (`features/ai/pricing`, models against licence
versions), the licence matrix (`features/licenses`, entitlements against licence
versions), and the webhook event matrix (`features/webhooks`, events against
webhooks).

## API

`MatrixGrid` is a compound component ([composition](../../../docs/03-patterns/composition.md)):

```tsx
<MatrixGrid aria-label={t('…')} columns={versions.length + 1}>
  <MatrixGrid.Head>
    <MatrixGrid.Row>
      <MatrixGrid.Corner>…</MatrixGrid.Corner>
      <MatrixGrid.ColumnHead marked={…} description={t('…')}>…</MatrixGrid.ColumnHead>
    </MatrixGrid.Row>
  </MatrixGrid.Head>
  <MatrixGrid.Body>
    <MatrixGrid.Row>
      <MatrixGrid.GroupToggle open={open} onToggle={toggle}>…</MatrixGrid.GroupToggle>
    </MatrixGrid.Row>
    <MatrixGrid.Row>
      <MatrixGrid.RowHead>…</MatrixGrid.RowHead>
      <MatrixGrid.Cell>…</MatrixGrid.Cell>
    </MatrixGrid.Row>
    <MatrixGrid.Empty>…</MatrixGrid.Empty>
  </MatrixGrid.Body>
</MatrixGrid>
```

| Part          | What it is                                                                                                                                                                                                                               |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MatrixGrid`  | The table and the frame it scrolls in. `columns` counts every column, the first one included: the group headings and the empty row span them. `className` goes to the frame.                                                             |
| `Head`        | The head, sticky on top. A row placed in it stays in place too, such as a row of defaults pinned under the column heads.                                                                                                                 |
| `Body`        | The rows.                                                                                                                                                                                                                                |
| `Row`         | A row of the head or of the body.                                                                                                                                                                                                        |
| `Corner`      | Where the head row meets the first column.                                                                                                                                                                                               |
| `ColumnHead`  | The head of a column. `marked` draws a bar along its top, and `description` is what a screen reader adds to a marked column.                                                                                                             |
| `RowHead`     | The heading of a row, in the first column. In the head it stays above the body's row headings.                                                                                                                                           |
| `Cell`        | A cell. It has no padding: a cell is often one button that fills it.                                                                                                                                                                     |
| `GroupToggle` | The heading of a group, a button that folds it. `span="row"` (the default) spans the row; `span="column"` holds the first column only, and the row goes on with `GroupCell`s. The caller renders the group's rows only while it is open. |
| `GroupCell`   | A cell of a group's heading row, such as a count per column.                                                                                                                                                                             |
| `Empty`       | What the body says when it has no row.                                                                                                                                                                                                   |

`revealMatrixCell(element, panel?)` scrolls the grid's frame until the cell that
holds `element` is clear of the pinned head and first column. A `panel` laid
over the grid (fixed, on a narrow screen) is passed so that what it covers does
not count as in view. `revealOffset` is its pure arithmetic.

The grid carries no text of its own: every label is the caller's, translated.

## Limits

- No virtualization: every row is rendered. It is meant for tens of rows and
  tens of columns. Measure before raising that.
- No column chooser and no sort: what is shown, in which order, is the caller's.
  `DataTable` (`functionals/table`) is the list with those; it has no pinned
  column and no group heading.
