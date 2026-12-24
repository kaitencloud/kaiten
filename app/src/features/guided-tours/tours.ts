import type { BillingAction } from '@/domains/billing';

/**
 * What a tour or a step needs, else it is left out: billing switched on for the
 * organization, or the right to do something.
 */
export type TourNeed = 'billing' | BillingAction;

/** One stop of a tour. Its texts are `Features.GuidedTours.<tour>.<id>.{title,text}`. */
export type TourStep = {
  id: string;
  /** The page the step stands on, when the tour can open it: Next and Previous go there before they show the step. */
  path?: string;
  /** The search of `path`, for a page told apart by it, such as a tab of the dashboard. */
  search?: Record<string, string>;
  /**
   * The page the step stands on, when only the person can open it, because its address holds
   * the name of what they just created: the route as the router names it
   * (`/customers/$customerSlug`). The step is shown while the console is on that page or under
   * it, and left out otherwise.
   */
  route?: string;
  /** A CSS selector: the address of a link, else a `data-tour` attribute. Absent: the step is centred. */
  target?: string;
  /** The person moves on by clicking the target themselves; the step then has no Next. */
  click?: boolean;
  /**
   * The person may use the page during the step, such as a form to fill and send. When that
   * makes the next step showable (the console opens its page, its target appears), the tour
   * moves on by itself.
   */
  interactive?: boolean;
  /** The step is left out unless every one is met. */
  needs?: TourNeed[];
  /** Where the popover stands, when under the target it would hide what the step is about. */
  side?: 'right';
};

const navLink = (path: string) =>
  `[data-slot="sidebar-menu-button"][href="${path}"]`;

const hook = (name: string) => `[data-tour="${name}"]`;

/** An entry of the side navigation: the popover stands beside it, not over the entries under it. */
const inNav = (target: string) => ({ target, side: 'right' }) as const;

/** A dialog of the console. The popover of a step is a dialog too, and has no slot. */
const dialog = '[data-slot="dialog-content"]';

export const tours = {
  // The map of the console, for everybody: it creates nothing and stays on the dashboard.
  welcome: [
    { id: 'welcome', path: '/dashboard' },
    { id: 'dashboard', path: '/dashboard', target: hook('dashboard-tabs') },
    { id: 'catalog', ...inNav(hook('nav-catalog')) },
    { id: 'customers', ...inNav(navLink('/customers')) },
    { id: 'featureFlags', ...inNav(navLink('/feature-flags')) },
    { id: 'releases', ...inNav(navLink('/releases')) },
    { id: 'invoices', ...inNav(navLink('/invoices')), needs: ['billing'] },
    { id: 'integrations', ...inNav(hook('nav-integrations')) },
    { id: 'audit', ...inNav(navLink('/audit-trail')) },
    { id: 'done', target: hook('guided-tours-menu') },
  ],
  catalog: [
    { id: 'welcome' },
    {
      id: 'entitlements',
      path: '/catalog/entitlements',
      target: 'a[href="/catalog/entitlements/new"]',
      click: true,
    },
    {
      id: 'type',
      path: '/catalog/entitlements/new',
      target: hook('entitlement-form'),
      interactive: true,
    },
    {
      id: 'licenses',
      path: '/catalog/licenses',
      target: 'a[href="/catalog/licenses/new"]',
      click: true,
    },
    {
      id: 'grant',
      path: '/catalog/licenses/new',
      target: hook('license-form'),
      interactive: true,
    },
    {
      id: 'matrix',
      path: '/catalog/licenses',
      target: hook('license-view-switch'),
    },
    { id: 'done' },
  ],
  customers: [
    { id: 'welcome' },
    { id: 'nav', ...inNav(navLink('/customers')), click: true },
    {
      id: 'create',
      path: '/customers',
      target: 'a[href="/customers/new"]',
      click: true,
    },
    {
      id: 'form',
      path: '/customers/new',
      target: dialog,
      interactive: true,
    },
    {
      id: 'instance',
      route: '/customers/$customerSlug',
      target: hook('new-instance'),
      click: true,
    },
    {
      id: 'instanceForm',
      route: '/customers/$customerSlug/instances/new',
      target: dialog,
      interactive: true,
    },
    {
      id: 'usage',
      route: '/customers/instances/$instanceSlug',
      target: 'main a[href$="/entitlements"]',
      click: true,
    },
    {
      id: 'exception',
      route: '/customers/instances/$instanceSlug/entitlements',
      target: 'a[href$="/entitlements/exceptions/new"]',
    },
    { id: 'done', path: '/dashboard' },
  ],
  integration: [
    { id: 'welcome' },
    {
      id: 'account',
      path: '/integrations/service-accounts',
      target: hook('new-service-account'),
      click: true,
    },
    {
      id: 'accountForm',
      path: '/integrations/service-accounts/new',
      target: dialog,
      interactive: true,
    },
    {
      id: 'token',
      path: '/integrations/service-accounts',
      target: hook('generate-token'),
      click: true,
    },
    {
      id: 'access',
      route: '/integrations/service-accounts/$serviceAccountSlug/tokens/new',
      target: hook('token-form'),
      interactive: true,
    },
    {
      id: 'value',
      route: '/integrations/service-accounts/$serviceAccountSlug/tokens/new',
      target: hook('token-value'),
    },
    {
      id: 'mcp',
      path: '/integrations/connectors/mcp-server',
      target: hook('mcp-server-url'),
    },
    { id: 'done' },
  ],
  featureFlags: [
    { id: 'welcome' },
    { id: 'nav', ...inNav(navLink('/feature-flags')), click: true },
    {
      id: 'create',
      path: '/feature-flags',
      target: 'a[href="/feature-flags/new"]',
      click: true,
    },
    {
      id: 'steps',
      path: '/feature-flags/new',
      target: hook('create-steps'),
    },
    {
      id: 'form',
      path: '/feature-flags/new',
      target: hook('feature-flag-form'),
      interactive: true,
    },
    {
      id: 'rule',
      path: '/feature-flags/new',
      target: hook('feature-flag-form'),
      interactive: true,
    },
    // The console goes back to the list once the flag is created.
    { id: 'done', path: '/feature-flags' },
  ],
  // It shows and creates nothing: a CI writes these, far more often than a person.
  releases: [
    { id: 'welcome' },
    { id: 'nav', ...inNav(navLink('/releases')), click: true },
    {
      id: 'components',
      path: '/releases',
      target: 'main a[href="/releases/components"]',
      click: true,
    },
    {
      id: 'component',
      path: '/releases/components',
      target: hook('new-component'),
    },
    { id: 'release', path: '/releases', target: hook('new-release') },
    {
      id: 'zones',
      path: '/releases',
      target: 'main a[href="/releases/deployment-zones"]',
      click: true,
    },
    {
      id: 'zone',
      path: '/releases/deployment-zones',
      target: hook('new-deployment-zone'),
    },
    { id: 'done' },
  ],
  // It shows and creates nothing: a price and a subscription are set on a license and an
  // instance of the person's own, which a tour cannot name.
  billing: [
    { id: 'welcome' },
    {
      id: 'stripe',
      path: '/integrations/connectors',
      target: hook('connector-stripe'),
    },
    { id: 'prices', path: '/catalog/licenses' },
    { id: 'subscribe', path: '/customers/instances' },
    { id: 'invoices', ...inNav(navLink('/invoices')) },
    {
      id: 'done',
      path: '/dashboard',
      search: { view: 'billing' },
      target: hook('dashboard-tabs'),
    },
  ],
} satisfies Record<string, TourStep[]>;

export type TourId = keyof typeof tours;

export const tourIds = Object.keys(tours) as TourId[];
