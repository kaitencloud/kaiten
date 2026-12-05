import type { ServiceAccount } from '@/api-client';
import { zServiceAccountWritable } from '@/api-client/zod.gen';
import { parseContract } from '../contracts/openapi-contract';

export type SerializedServiceAccountAppModel = {
  sequence: number;
  serviceAccounts: ServiceAccount[];
};

const clone = <T>(value: T): T => structuredClone(value);

const slugify = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/**
 * The service accounts of the organization, with the tokens each one holds, as `GET
 * /service-accounts` lists them, and the creation of one. A token is made on its own page, which
 * a spec that needs it serves through the read-only stub.
 */
export class ServiceAccountAppModel {
  private sequence: number;
  private serviceAccounts: ServiceAccount[];

  constructor(serviceAccounts: ServiceAccount[] = []) {
    this.serviceAccounts = clone(serviceAccounts);
    this.sequence = serviceAccounts.length + 1;
  }

  static fromSerialized(state: SerializedServiceAccountAppModel) {
    const model = new ServiceAccountAppModel(state.serviceAccounts);
    model.sequence = state.sequence;
    return model;
  }

  serializeForMsw(): SerializedServiceAccountAppModel {
    return {
      sequence: this.sequence,
      serviceAccounts: clone(this.serviceAccounts),
    };
  }

  listServiceAccounts(): ServiceAccount[] {
    return clone(this.serviceAccounts);
  }

  getServiceAccount(serviceAccountSlug: string): ServiceAccount {
    const serviceAccount = this.serviceAccounts.find(
      (entry) => entry.slug === serviceAccountSlug,
    );

    if (!serviceAccount) {
      throw new Error(`Service account "${serviceAccountSlug}" not found`);
    }

    return clone(serviceAccount);
  }

  createServiceAccount(body: unknown): ServiceAccount {
    const input = parseContract(
      zServiceAccountWritable,
      body as { name: string; slug?: string },
      'ServiceAccountAppModel.createServiceAccount body',
    );
    const slug = input.slug ?? slugify(input.name);

    if (this.serviceAccounts.some((entry) => entry.slug === slug)) {
      throw Object.assign(
        new Error(`Service account "${slug}" already exists`),
        { httpStatus: 409 },
      );
    }
    const serviceAccount: ServiceAccount = {
      createdAt: `2026-10-02T10:${String(this.sequence).padStart(2, '0')}:00Z`,
      id: `service-account-${this.sequence}`,
      name: input.name,
      slug,
      tokens: [],
    };

    this.sequence += 1;
    this.serviceAccounts.unshift(serviceAccount);

    return clone(serviceAccount);
  }
}
