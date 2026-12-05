import type { DragEndEvent } from '@dnd-kit/core';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { Targeting } from '../../types';
import { useTargetingListController } from '../use-targeting-list-controller';

const rule = (name: string): Targeting => ({
  type: 'basic',
  name,
  rule: `instance.slug == "${name}"`,
  variant: 'on',
});

const A = rule('a');
const B = rule('b');
const C = rule('c');

const names = (targetings: Targeting[]) => targetings.map((t) => t.name);

function setup(targetings: Targeting[] = [A, B, C]) {
  const onChange = vi.fn<(targetings: Targeting[]) => void>();
  const rendered = renderHook(
    (props: { targetings: Targeting[] }) =>
      useTargetingListController({ onChange, targetings: props.targetings }),
    { initialProps: { targetings } },
  );

  return { ...rendered, onChange };
}

const dragEnd = (activeId: string, overId: string | null) =>
  ({
    active: { id: activeId },
    over: overId === null ? null : { id: overId },
  }) as DragEndEvent;

describe('adding a rule', () => {
  it('puts it last, after the rules there are', () => {
    const { result, onChange } = setup();
    const added = rule('d');

    act(() => result.current.handleAdd(added));

    expect(onChange).toHaveBeenCalledWith([A, B, C, added]);
  });

  it('puts the first rule in an empty list', () => {
    const { result, onChange } = setup([]);

    act(() => result.current.handleAdd(A));

    expect(onChange).toHaveBeenCalledWith([A]);
  });

  it('opens and closes the dialog of creation', () => {
    const { result } = setup();
    expect(result.current.isCreateDialogOpen).toBe(false);

    act(() => result.current.handleOpenCreateDialog());
    expect(result.current.isCreateDialogOpen).toBe(true);

    act(() => result.current.setIsCreateDialogOpen(false));
    expect(result.current.isCreateDialogOpen).toBe(false);
  });
});

describe('editing a rule', () => {
  it('replaces the rule at that index, keeps the others in place, and closes the dialog', () => {
    const { result, onChange } = setup();
    const edited = { ...B, name: 'b2' };

    act(() => result.current.setEditingIndex(1));
    expect(result.current.editingIndex).toBe(1);
    act(() => result.current.handleUpdate(1, edited));

    expect(onChange).toHaveBeenCalledWith([A, edited, C]);
    expect(result.current.editingIndex).toBeNull();
  });

  it('does not touch the list it was given', () => {
    const targetings = [A, B, C];
    const { result } = setup(targetings);

    act(() => result.current.handleUpdate(0, rule('z')));

    expect(names(targetings)).toEqual(['a', 'b', 'c']);
  });

  it('closes the dialog without changing anything when it is dismissed', () => {
    const { result, onChange } = setup();

    act(() => result.current.setEditingIndex(2));
    act(() => result.current.handleCloseEditDialog());

    expect(result.current.editingIndex).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('deleting a rule', () => {
  it('takes out the rule at that index only, and closes the confirmation', () => {
    const { result, onChange } = setup();

    act(() => result.current.setDeletingIndex(1));
    expect(result.current.deletingIndex).toBe(1);
    act(() => result.current.handleDelete(1));

    expect(onChange).toHaveBeenCalledWith([A, C]);
    expect(result.current.deletingIndex).toBeNull();
  });

  it('leaves an empty list when the last rule goes', () => {
    const { result, onChange } = setup([A]);

    act(() => result.current.handleDelete(0));

    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('keeps every rule when the confirmation is dismissed', () => {
    const { result, onChange } = setup();

    act(() => result.current.setDeletingIndex(0));
    act(() => result.current.handleCloseDeleteDialog());

    expect(result.current.deletingIndex).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('moving a rule with the arrows', () => {
  it('moves it up and down by one place', () => {
    const { result, onChange } = setup();

    act(() => result.current.handleMove(2, 1));
    expect(names(onChange.mock.lastCall![0])).toEqual(['a', 'c', 'b']);

    act(() => result.current.handleMove(0, 1));
    expect(names(onChange.mock.lastCall![0])).toEqual(['b', 'a', 'c']);
  });

  it('moves it to the ends', () => {
    const { result, onChange } = setup();

    act(() => result.current.handleMove(2, 0));
    expect(names(onChange.mock.lastCall![0])).toEqual(['c', 'a', 'b']);

    act(() => result.current.handleMove(0, 2));
    expect(names(onChange.mock.lastCall![0])).toEqual(['b', 'c', 'a']);
  });
});

describe('moving a rule by dragging it', () => {
  it('puts the dragged rule where the one it was dropped on stood', () => {
    const { result, onChange } = setup();
    const { getTargetingId } = result.current;

    act(() =>
      result.current.handleDragEnd(dragEnd(getTargetingId(C), getTargetingId(A))),
    );

    expect(names(onChange.mock.lastCall![0])).toEqual(['c', 'a', 'b']);

    act(() =>
      result.current.handleDragEnd(dragEnd(getTargetingId(A), getTargetingId(C))),
    );

    expect(names(onChange.mock.lastCall![0])).toEqual(['b', 'c', 'a']);
  });

  it('changes nothing when it is dropped nowhere, or where it was', () => {
    const { result, onChange } = setup();
    const { getTargetingId } = result.current;

    act(() => result.current.handleDragEnd(dragEnd(getTargetingId(B), null)));
    act(() =>
      result.current.handleDragEnd(dragEnd(getTargetingId(B), getTargetingId(B))),
    );

    expect(onChange).not.toHaveBeenCalled();
  });

  it('changes nothing for a rule the list does not hold', () => {
    const { result, onChange } = setup();
    const { getTargetingId } = result.current;

    act(() =>
      result.current.handleDragEnd(dragEnd('targeting-unknown', getTargetingId(A))),
    );
    act(() =>
      result.current.handleDragEnd(dragEnd(getTargetingId(A), 'targeting-unknown')),
    );

    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('the identity of a rule while it is dragged', () => {
  it('is the same for the same rule, and another for another rule', () => {
    const { result } = setup();
    const { getTargetingId } = result.current;

    expect(getTargetingId(A)).toBe(getTargetingId(A));
    expect(getTargetingId(A)).not.toBe(getTargetingId(B));
  });

  it('follows a rule to its new place instead of staying with its index', () => {
    const { result, rerender } = setup();
    const idOfC = result.current.getTargetingId(C);

    rerender({ targetings: [C, A, B] });

    expect(result.current.getTargetingId(C)).toBe(idOfC);
  });
});
