/**
 * The look of a sheet on a screen narrower than `md` (768 px): rounded at the
 * top only, no side or bottom border, at most 90 % of the screen's height. For
 * a surface drawn inside a dialog that places itself (the card of a
 * `StackedFormDialog`).
 */
export const BOTTOM_SHEET_SURFACE_BELOW_MD =
  'max-md:max-h-[90dvh] max-md:rounded-t-xl max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0';

/**
 * On a screen narrower than `md`, a dialog is a sheet that rises from the
 * bottom edge: the whole width, sliding in and out instead of zooming. A thumb
 * reaches its buttons, and the page above stays in sight. From `md` the dialog
 * is the centred box it always was.
 *
 * `!` where a dialog's own size wins otherwise: `sm:max-w-lg`, a size variant
 * (`data-[size=sm]:max-w-xs`), or the width a caller passes.
 */
export const BOTTOM_SHEET_BELOW_MD = [
  'max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0! max-md:translate-y-0!',
  'max-md:w-full max-md:max-w-none!',
  BOTTOM_SHEET_SURFACE_BELOW_MD,
  'max-md:data-open:slide-in-from-bottom max-md:data-closed:slide-out-to-bottom',
  'max-md:data-open:zoom-in-100 max-md:data-closed:zoom-out-100',
].join(' ');
