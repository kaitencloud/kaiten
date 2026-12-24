import type { AnyRouter } from '@tanstack/react-router';
import { driver } from 'driver.js';
import type { TFunction } from 'i18next';
import { buttonVariants } from '@/components/ui/button';
import { type TourId, type TourNeed, type TourStep, tours } from './tours';
import './guided-tour.css';

/** How long a step waits for its target: the page or the dialog that holds it may still load. */
const TARGET_WAIT_MS = 5000;

const NEXT_TOUR_CLASS = 'guided-tour-next';
const DOCKED_CLASS = 'guided-tour-docked';

export type TourRun = {
  router: AnyRouter;
  t: TFunction;
  /** Whether a need of a step is met for this person: a step with an unmet need is left out. */
  meets: (need: TourNeed) => boolean;
  /** The tour offered at the end of this one, and how it starts. */
  next?: { id: TourId; start: () => void };
};

const classes = (variant: 'default' | 'outline') =>
  buttonVariants({ size: 'sm', variant }).split(' ');

/** The router names an index route with a trailing slash; a step does not. */
const withoutSlash = (path: string) =>
  path.length > 1 ? path.replace(/\/$/, '') : path;

/**
 * Starts a tour, and returns what ends it. Loaded on demand (see `useTours`), so that
 * driver.js stays out of the first load.
 */
export function runTour(
  id: TourId,
  { router, t, meets, next }: TourRun,
): () => void {
  const allSteps: TourStep[] = tours[id];
  const steps = allSteps.filter((step) => (step.needs ?? []).every(meets));
  const text = (step: TourStep, part: 'title' | 'text') =>
    t(`Features.GuidedTours.${id}.${step.id}.${part}`);

  /** Whether the console stands on the page of a step. */
  const isOn = (step: TourStep) => {
    const { location, matches } = router.state;
    if (step.route) {
      return matches.some(
        (match) => withoutSlash(match.fullPath) === step.route,
      );
    }
    if (!step.path) {
      return true;
    }
    const search: Record<string, unknown> = location.search;
    return (
      location.pathname === step.path &&
      Object.entries(step.search ?? {}).every(
        ([key, value]) => String(search[key]) === value,
      )
    );
  };
  /** Whether a step could be shown now: the console is on its page and its target is drawn. */
  const isReady = (step: TourStep) =>
    isOn(step) &&
    (!step.target || document.querySelector(step.target) !== null);

  /** Resolves once a navigation the person just started, if any, is over. */
  const settled = async () => {
    // First let the click reach the console, which navigates.
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (router.state.status !== 'pending' && !router.state.isLoading) {
      return;
    }
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timeout);
        unsubscribe();
        resolve();
      };
      const unsubscribe = router.subscribe('onResolved', done);
      const timeout = setTimeout(done, TARGET_WAIT_MS);
    });
  };

  // Where the person is heading, so that a step that cannot be shown is passed over that way.
  let heading: 1 | -1 = 1;
  // One move at a time. A move waits for pages to open, and a later one (Next then Previous,
  // the person leaving a form, the tour closed) takes over from it: `turn` says which is last.
  let turn = 0;
  const goTo = async (index: number, mine = ++turn) => {
    const isLast = () => mine === turn && tour.isActive();
    const step = steps[index];
    if (!step) {
      // Past the last step the tour is over; before the first one there is nothing to show.
      if (index >= steps.length) {
        tour.destroy();
      }
      return;
    }
    // A page only the person can open. Their click may be opening it right now: the tour
    // hears the click before the console does. If they did not open it, the step is left out.
    if (step.route && !isOn(step)) {
      await settled();
      if (!isLast()) {
        return;
      }
      if (!isOn(step)) {
        await goTo(index + heading, mine);
        return;
      }
    }
    if (step.path && !isOn(step)) {
      await router.navigate({ to: step.path, search: step.search });
      // Closed or moved on while the page was loading, or kept on the page they were on by
      // the console (unsent changes): the step has nothing to stand on.
      if (!isLast() || !isOn(step)) {
        return;
      }
    }
    // Where the step begins: a form sent in the very moment it appears is left from here.
    began.set(index, router.state.location.pathname);
    tour.moveTo(index);
    follow(index);
  };
  const move = (from: number, by: 1 | -1) => {
    stopFollowing();
    heading = by;
    void goTo(from + by);
  };

  /** The page each step began on. */
  const began = new Map<number, string>();
  /** Whether the person left the page of a step they act on: its form was sent, or given up. */
  const hasLeft = (index: number) => {
    const step = steps[index];
    const page = began.get(index);
    return (
      step?.interactive === true &&
      page !== undefined &&
      router.state.location.pathname !== page &&
      (!step.target || document.querySelector(step.target) === null)
    );
  };
  /**
   * The step that comes after one the person left. Those that stood on the same page are
   * behind them: opening it again would hand back an empty form.
   */
  const afterLeaving = (index: number) => {
    const page = began.get(index);
    let to = index + 1;
    while (steps[to]?.path === page) {
      to += 1;
    }
    return to;
  };

  // On a step the person acts on (a form to send), the tour follows them. It moves on when
  // the console has left the page of the step, which is what sending or leaving a form does,
  // and when the next step, which could not be shown when this one began, can be: its target
  // appeared on the same page. A target that is only drawn again is waited for, as on any step.
  let following: number | undefined;
  let stopFollowing = () => {};
  const follow = (index: number) => {
    if (following === index) {
      return;
    }
    stopFollowing();
    if (!steps[index]?.interactive) {
      return;
    }
    const after = steps[index + 1];
    const awaited = after && !isReady(after) ? after : undefined;
    let frame = 0;
    const check = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (following !== index) {
          return;
        }
        const to = hasLeft(index)
          ? afterLeaving(index)
          : awaited && isReady(awaited) && index + 1;
        if (to) {
          stopFollowing();
          heading = 1;
          void goTo(to);
        }
      });
    };
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    const unsubscribe = router.subscribe('onResolved', check);
    following = index;
    stopFollowing = () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      unsubscribe();
      following = undefined;
      stopFollowing = () => {};
    };
    // The person may have been quicker than the step.
    check();
  };

  // A form as wide as the page leaves no room beside it, and the library then puts the popover
  // over it, on the fields the person fills: it is docked at the foot of the window instead.
  // A docked step stays docked, since its popover no longer says where the library would have
  // put it; one that is not is measured again each time, as a form may grow.
  const docked = new Set<number>();
  const dock = (wrapper: HTMLElement, index: number) => {
    const target = steps[index]?.target;
    const element = target ? document.querySelector(target) : null;
    if (!steps[index]?.interactive || !element) {
      return;
    }
    if (!docked.has(index)) {
      const popover = wrapper.getBoundingClientRect();
      const stage = element.getBoundingClientRect();
      const isOverStage =
        popover.left < stage.right &&
        popover.right > stage.left &&
        popover.top < stage.bottom &&
        popover.bottom > stage.top;
      if (isOverStage) {
        docked.add(index);
      }
    }
    wrapper.classList.toggle(DOCKED_CLASS, docked.has(index));
  };

  /** The offer of the next tour, under the buttons of the last step. */
  const offerNext = (
    wrapper: HTMLElement,
    { id: nextId, start }: NonNullable<TourRun['next']>,
  ) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = [NEXT_TOUR_CLASS, ...classes('default')].join(' ');
    button.textContent = t('Features.GuidedTours.nextTour', {
      name: t(`Features.GuidedTours.${nextId}.name`),
    });
    button.addEventListener('click', () => {
      tour.destroy();
      start();
    });
    wrapper.append(button);
  };

  const tour = driver({
    animate: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    // A stray click does not lose the tour: Escape and the close button end it.
    overlayClickBehavior: 'none',
    overlayOpacity: 0.6,
    stagePadding: 6,
    stageRadius: 8,
    waitForElement: TARGET_WAIT_MS,
    showProgress: true,
    progressText: '{{current}} / {{total}}',
    nextBtnText: t('Features.GuidedTours.next'),
    prevBtnText: t('Features.GuidedTours.previous'),
    doneBtnText: t('Features.GuidedTours.finish'),
    closeBtnLabel: t('Features.GuidedTours.close'),
    onNextClick: (_element, _step, { index = 0 }) => move(index, 1),
    onPrevClick: (_element, _step, { index = 0 }) => move(index, -1),
    // The target is not there for this person (a narrow screen, a missing right) or went away
    // (the dialog was closed): carry on, rather than ask for a click on nothing.
    onElementMissing: (_element, _step, { index = 0 }) => {
      void goTo(
        heading === 1 && hasLeft(index) ? afterLeaving(index) : index + heading,
      );
      return false;
    },
    onDestroyed: () => stopFollowing(),
    onPopoverRender: ({ nextButton, previousButton, wrapper }, { index }) => {
      previousButton.classList.add(...classes('outline'));
      const offersNext = next !== undefined && index === steps.length - 1;
      // With another tour on offer, ending here is the second choice.
      nextButton.classList.add(...classes(offersNext ? 'outline' : 'default'));
      if (offersNext) {
        offerNext(wrapper, next);
      }
    },
    onPopoverPositioned: ({ wrapper }, { index = 0 }) => dock(wrapper, index),
    steps: steps.map((step) => ({
      element: step.target,
      advanceOn: step.click ? 'click' : false,
      disableActiveInteraction: !step.click && !step.interactive,
      // A form opens lists and calendars outside itself: the whole page stays usable.
      allowPageInteraction: step.interactive === true,
      popover: {
        side: step.side,
        align: step.side && 'start',
        title: text(step, 'title'),
        description: text(step, 'text'),
        showButtons: step.click
          ? ['previous', 'close']
          : ['next', 'previous', 'close'],
      },
    })),
  });

  let isStopped = false;
  const start = async () => {
    const first = steps[0];
    if (first?.path && !isOn(first)) {
      await router.navigate({ to: first.path, search: first.search });
      // Stopped meanwhile, or kept on their page by the console (unsent changes): no tour
      // starts later, on another page, out of nowhere.
      if (isStopped || !isOn(first)) {
        return;
      }
    }
    tour.drive();
  };
  void start();

  return () => {
    isStopped = true;
    if (tour.isActive()) {
      tour.destroy();
    }
  };
}
