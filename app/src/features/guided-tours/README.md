# Guided tours

The onboarding of the console. A technical proof of concept: the areas, the texts and the tours are a first draft. A person is asked once what they come to do, then offered a tour of it: steps that highlight the real buttons, explain them and follow the person from page to page. The compass in the header (from md up) lists every tour by area of work, and changes the answer.

## Routes

The feature has no route. The root layout (`app/src/routes/__root.tsx`) mounts `GuidedTours`, lazily, behind the `onboarding` platform flag (`useOnboardingEnabled`). The flag is off by default; `dev:mock` has it on.

## How it works

- `work-areas.ts` holds the areas of work (integration, offer, customers, billing) and the tours of each. A person may tick several. An area is not a job title and gives no right.
- The answer is `workAreas` in the app settings (`@/lib/settings`, local storage): per browser, until the API keeps it per user. It is empty for a person who passed the question, who is not asked again.
- With several areas ticked, one tour is offered: the first of the first area, in the order of `work-areas.ts`. The others wait in the menu.
- Billing is offered only where billing is on (`useBillingCapabilities`), and has no tour yet.
- On a phone no tour is offered, and the compass is hidden, so the answer cannot be changed there.
- `tours.ts` holds the tours, as data: the page of a step, its target, and whether the person moves on by clicking it.
- `run-tour.ts` hands them to [driver.js](https://driverjs.com) (overlay, popover, focus, keyboard, wait for a target) and adds the router: Next and Previous open the page of a step before they show it. It is imported when a tour starts, so driver.js is not in the first load.
- `guided-tour.css` draws the popover with the tokens of the theme.
- A step whose target does not appear within 5 seconds, or goes away, is passed over.

## Add a tour

1. Add it to `tours.ts`, and to its area in `work-areas.ts`. Target a link by its address, anything else by a `data-tour` attribute put on it.
2. Add its name and the title and text of each step under `Features.GuidedTours.<tour>` in `en.ts` and `fr.ts`.

## Tests

- `__tests__/tours.test.ts`: every tour is in an area, and every area and every step has its texts (the keys are built at run time, `check:i18n-keys` does not see them).
- `app/e2e/app/navigation/guided-tours.spec.ts`: the question, and the customers and feature flags tours to their end.
