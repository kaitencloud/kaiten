# Guided tours

The onboarding of the console. A person is asked once what they come to do, is shown the map of the console, then offered the tour of what they came for: steps that highlight the real buttons, explain them and follow the person from page to page, forms included. The compass in the header (from md up) lists every tour the person is offered, and changes the answer.

Still a proof of concept: the areas, the texts and the tours are to be reviewed with the people who sell and support the product.

## Routes

The feature has no route. The root layout (`app/src/routes/__root.tsx`) mounts `GuidedTours`, lazily, behind the `onboarding` platform flag (`useOnboardingEnabled`). The flag is off by default; `dev:mock` has it on.

## The tours

| Tour           | Area                                             | What it does                                                                                                                                                           |
| -------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `welcome`      | none: offered first to a person who just arrived | The map of the console, on the dashboard, in the order the product is told: what is sold, who has it, flags, releases, invoices, integrations, audit. Creates nothing. |
| `catalog`      | Offer                                            | Creates an entitlement, then a license that grants it, and shows the matrix.                                                                                           |
| `customers`    | Customers                                        | Creates a customer, gives it an instance on a license, and shows its usage and an exception.                                                                           |
| `integration`  | Integration                                      | Creates a service account and a token, and shows the MCP server.                                                                                                       |
| `featureFlags` | Offer                                            | Creates a flag whose rule reads the license.                                                                                                                           |
| `releases`     | Integration                                      | Shows components, releases and zones. Creates nothing: a CI writes these far more often than a person.                                                                 |
| `billing`      | Billing                                          | Shows where a price, a subscription and the invoices are. Creates nothing.                                                                                             |

The tours that create make the person create for real, in their own organization: the texts say so and ask for real names. Every step that creates can be passed with Next.

`catalog` leads to `customers`, then `integration`, then `featureFlags`: the order of the public quickstart, which works on an empty organization. The last step of a tour offers the next one.

## How it works

- `work-areas.ts` holds the areas of work (integration, offer, customers, billing: the four tabs of the dashboard) and the tours of each, what a tour needs to be offered (`tourNeeds`), and the tour that follows each (`tourAfter`). A person may tick several areas. An area is not a job title and gives no right.
- The answer is `workAreas` in the app settings (`@/lib/settings`, local storage): per browser, until the API keeps it per user. It is empty for a person who passed the question, who is not asked again.
- A first answer starts `welcome`, which leads to the first tour of the first area ticked, in the order of `work-areas.ts`. A person who changes their answer gets that tour directly. The others wait in the menu.
- A tour is offered only to a person it can work for: `catalog` and `customers` need the right to create (`canPerformAction`, as the buttons they point at), `billing` needs billing on (`useBillingCapabilities`). A step may have needs too, and is left out when one is unmet. Unknown scopes offer everything, as the console does.
- On a phone no tour is offered, and the compass is hidden, so the answer cannot be changed there.
- `tours.ts` holds the tours, as data. A step is one of three kinds:
  - read: it has a Next;
  - `click`: the person moves on by clicking the target themselves, and the step has no Next;
  - `interactive`: the person uses the page, such as a form to fill and send. The tour then moves on by itself when the console leaves the page of the step, or when the target of the next step appears.
- A step stands on a page the tour can open (`path`, with `search` for a tab told apart by it) or on one only the person can open, because its address holds the name of what they just created (`route`, as the router names it: `/customers/$customerSlug`). A `route` step is shown while the console is on that page or under it, and left out otherwise: a person who passes a creation gets a shorter tour, never a step that points at nothing.
- `run-tour.ts` hands the steps to [driver.js](https://driverjs.com) (overlay, popover, focus, keyboard, wait for a target) and adds the router, the needs, the following of the person and the offer of the next tour. It is imported when a tour starts, so driver.js is not in the first load.
- `guided-tour.css` draws the popover with the tokens of the theme. Over a form as wide as the page the popover is docked as a low bar at the foot of the window, between the buttons of the form.
- A step whose target does not appear within 5 seconds, or goes away, is passed over, in the direction the person was heading.

## Add a tour

1. Add it to `tours.ts`, to its area in `work-areas.ts`, and to `tourNeeds` if it makes the person do something they may not be allowed to.
2. Target a link by its address, anything else by a `data-tour` attribute put on it. A component that takes no attribute, such as `GradientButton`, is wrapped in a `div` that carries it. A form is hooked on the element that holds its fields and its own buttons.
3. After a `click` step on a link, the next step stands on the page the link opens: the click of the person does the navigation, not the tour.
4. Add its name and the title and text of each step under `Features.GuidedTours.<tour>` in `en.ts` and `fr.ts`. A text may hold a link or `<code>`: the popover shows it as HTML, so never put there anything a person typed.

## Tests

- `__tests__/tours.test.ts`: every tour is in the menu, the order of the tours never loops, every tour begins and ends on a step that can always be shown, a clicked link is followed by the step of its page, and every area and every step has its texts in both languages and none is left over (the keys are built at run time, `check:i18n-keys` does not see them).
- `app/e2e/app/navigation/guided-tours.spec.ts`: the question, the menu, and the tours to their end.
