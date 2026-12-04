import type { E2EMswConfig } from '../../../e2e/app/_support/contracts/msw-slots';
import { BillingAppModel } from '../../../e2e/app/_support/model/billing-app-model';
import { CustomerAppModel } from '../../../e2e/app/_support/model/customer-app-model';
import { EntitlementAppModel } from '../../../e2e/app/_support/model/entitlement-app-model';
import { InstanceAppModel } from '../../../e2e/app/_support/model/instance-app-model';
import { LicenseAppModel } from '../../../e2e/app/_support/model/license-app-model';
import {
  dig,
  fill,
  type Variables,
} from '../../../e2e/app/_support/shared-scenarios/compare';
import type { SetupStep } from '../../../e2e/app/_support/shared-scenarios/format';

// The mock cannot build its world over REST: each slot of createMockHandlers is
// an island, with its own copy of the facts of the others (the billing slot
// holds a catalogue of instances and prices that POST /instances of the
// instances slot never feeds). So the setup steps of a scenario, written as the
// REST calls the Go side plays as they are, are replayed here against the
// models, and the billing slot is seeded from what they made. The vocabulary is
// closed: a setup call that is not below fails and names the seed to add.

type Row = Record<string, unknown>;

export type World = { config: E2EMswConfig; vars: Variables };

export function compileWorld(setup: SetupStep[], now: () => Date): World {
  const vars: Variables = {};
  const save = (step: SetupStep, document: unknown) => {
    for (const [name, path] of Object.entries(step.save ?? {})) {
      const [found, value] = dig(document, path);
      if (!found) throw new Error(`setup: cannot save ${name} from ${path}`);
      vars[name] = typeof value === 'string' ? value : JSON.stringify(value);
    }
  };
  const entitlements = new EntitlementAppModel();
  const customers = new CustomerAppModel();
  // The catalogue of the licenses is seeded with the entitlements: they are
  // created first, whatever their place in the setup.
  for (const step of setup) {
    if (step.call === 'POST /entitlements') {
      save(
        step,
        entitlements.createEntitlement(fill(step.body, vars, now) as never),
      );
    }
  }
  const licenses = new LicenseAppModel({
    entitlements: entitlements.listEntitlements(),
  });
  const instanceSteps: SetupStep[] = [];

  for (const step of setup) {
    const [method, template] = step.call.split(' ');
    const path = fill(template, vars, now);
    const body = fill(step.body, vars, now) as never;
    const call = `${method} ${path}`;
    let match: RegExpMatchArray | null;
    if (call === 'POST /entitlements') continue;
    if (call === 'POST /customers') {
      save(step, customers.createCustomer(body));
    } else if (call === 'POST /licenses') {
      save(step, licenses.createLicense(body));
    } else if (
      method === 'POST' &&
      (match = path.match(/^\/licenses\/([^/]+)\/entitlements$/))
    ) {
      licenses.associateGrant(match[1], body);
    } else if (
      method === 'POST' &&
      (match = path.match(/^\/licenses\/([^/]+)\/prices$/))
    ) {
      save(step, licenses.createPrice(match[1], body));
    } else if (
      method === 'POST' &&
      (match = path.match(/^\/licenses\/([^/]+)\/prices\/([^/]+)\/deprecate$/))
    ) {
      licenses.deprecatePrice(match[1], match[2]);
    } else if (call === 'POST /instances') {
      // Instances read the customers and licenses made above: made last.
      instanceSteps.push(step);
    } else {
      throw new Error(
        `the mock has no seed for the setup step ${step.call}: add it to compileWorld`,
      );
    }
  }

  const licenseList = licenses.listLicenses();
  const customerList = customers.listCustomers();
  const instances = new InstanceAppModel({
    customers: customerList,
    licenses: licenseList,
  });
  for (const step of instanceSteps) {
    save(step, instances.createInstance(fill(step.body, vars, now) as never));
  }

  const familySlugOf = (familyId: string) =>
    licenseList.find((l) => l.familyId === familyId && l.version === '1')?.slug;
  const prices: Record<string, unknown[]> = {};
  for (const license of licenseList) {
    prices[license.slug as string] = licenses.listPrices(
      license.slug as string,
      {},
    ) as unknown[];
  }
  const billing = new BillingAppModel({
    addonCatalogue: {
      licenseFamilies: [
        ...new Set(licenseList.map((l) => familySlugOf(l.familyId as string))),
      ],
    },
    catalogue: {
      instances: instances.listInstances().map((instance: Row) => {
        const license = licenseList.find((l) => l.id === instance.licenseId)!;
        const customer = customerList.find(
          (c) => c.id === instance.customerId,
        )!;
        return {
          customerName: customer.name,
          customerSlug: customer.slug,
          instanceName: instance.name,
          instanceSlug: instance.slug,
          licenseFamilySlug: familySlugOf(license.familyId as string),
          licenseId: license.id,
          licenseSlug: license.slug,
          licenseState: license.lifecycleState ?? 'PUBLISHED',
        };
      }),
      prices,
    },
  } as never);

  return {
    config: {
      billing: billing.serializeForMsw(),
      customers: customers.serializeForMsw(),
      entitlements: entitlements.serializeForMsw(),
      instances: instances.serializeForMsw(),
      licenses: licenses.serializeForMsw(),
    },
    vars,
  };
}
