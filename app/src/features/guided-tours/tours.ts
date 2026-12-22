/** One stop of a tour. Its texts are `Features.GuidedTours.<tour>.<id>.{title,text}`. */
export type TourStep = {
  id: string;
  /** The page the step stands on. Next and Previous go there before they show the step. */
  path?: string;
  /** A CSS selector: the address of a link, else a `data-tour` attribute. Absent: the step is centred. */
  target?: string;
  /** The person moves on by clicking the target themselves; the step then has no Next. */
  click?: boolean;
  /** The person may use the target during the step, such as a field to fill. */
  interactive?: boolean;
};

const navLink = (path: string) =>
  `[data-slot="sidebar-menu-button"][href="${path}"]`;

export const tours = {
  customers: [
    { id: 'welcome' },
    { id: 'nav', target: navLink('/customers'), click: true },
    {
      id: 'create',
      path: '/customers',
      target: 'a[href="/customers/new"]',
      click: true,
    },
    {
      id: 'form',
      path: '/customers/new',
      target: '[role="dialog"] [data-slot="form-item"]',
      interactive: true,
    },
    { id: 'done', path: '/customers' },
  ],
  featureFlags: [
    { id: 'welcome' },
    { id: 'nav', target: navLink('/feature-flags'), click: true },
    {
      id: 'create',
      path: '/feature-flags',
      target: 'a[href="/feature-flags/new"]',
      click: true,
    },
    {
      id: 'steps',
      path: '/feature-flags/new',
      target: '[data-tour="create-steps"]',
    },
    { id: 'done' },
  ],
  releases: [
    { id: 'welcome' },
    { id: 'nav', target: navLink('/releases'), click: true },
    {
      id: 'components',
      path: '/releases',
      target: 'main a[href="/releases/components"]',
      click: true,
    },
    {
      id: 'zones',
      path: '/releases/components',
      target: 'main a[href="/releases/deployment-zones"]',
      click: true,
    },
    { id: 'done', path: '/releases/deployment-zones' },
  ],
  integration: [
    { id: 'welcome' },
    {
      id: 'account',
      path: '/integrations/service-accounts',
      target: '[data-tour="new-service-account"]',
    },
    {
      id: 'flag',
      path: '/feature-flags',
      target: 'a[href="/feature-flags/new"]',
    },
    { id: 'done' },
  ],
  catalog: [
    { id: 'welcome' },
    {
      id: 'entitlements',
      path: '/catalog/entitlements',
      target: 'a[href="/catalog/entitlements/new"]',
    },
    {
      id: 'licenses',
      path: '/catalog/licenses',
      target: 'a[href="/catalog/licenses/new"]',
    },
    { id: 'done' },
  ],
} satisfies Record<string, TourStep[]>;

export type TourId = keyof typeof tours;

export const tourIds = Object.keys(tours) as TourId[];
