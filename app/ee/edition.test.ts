import { describe, expect, it } from 'vite-plus/test';
import { edition } from './edition';
import { editionLocales } from './locales';

/** The text a key names in a locale tree; undefined when it names none. */
function textOf(tree: Record<string, unknown>, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (node, segment) =>
        node && typeof node === 'object'
          ? (node as Record<string, unknown>)[segment]
          : undefined,
      tree,
    );
}

// What the shared Stripe page says of a connection made through the Stripe App,
// word for word as it said it when that text lived in the shared locales.
const WORDING = {
  settingsDescription: {
    en: 'Connected through Kaiten’s Stripe App: how Kaiten builds and pushes invoices. A restricted key typed here replaces the app’s connection.',
    fr: 'Connecté par l’app Stripe de Kaiten : la façon dont Kaiten construit et envoie les factures. Une clé restreinte saisie ici remplace la connexion de l’app.',
  },
  keyPlaceholder: {
    en: 'Stripe App authorization stored — enter a key to use it instead',
    fr: 'Autorisation de l’app Stripe enregistrée — saisissez une clé pour l’utiliser à la place',
  },
  keyReplaced: {
    en: 'Kaiten cannot take back the access its Stripe App was given: uninstall the app from your Stripe account.',
    fr: 'Kaiten ne peut pas reprendre l’accès donné à son app Stripe : désinstallez l’app de votre compte Stripe.',
  },
  disconnectDescription: {
    en: 'Kaiten stops pushing invoices to Stripe and reading them back. Invoices already in Stripe are not touched. Kaiten cannot take back the access its app was given: uninstall the app from your Stripe account for that.',
    fr: 'Kaiten cesse d’envoyer les factures à Stripe et de les relire. Les factures déjà dans Stripe ne sont pas touchées. Kaiten ne peut pas reprendre l’accès donné à son app : désinstallez l’app de votre compte Stripe pour cela.',
  },
  lostDescription: {
    en: 'Kaiten’s access to your Stripe account stopped working: Stripe refused to renew it, as it does once the app is uninstalled or its access revoked, or the renewed access could not be saved. Nothing reaches Stripe until it is connected again, and invoices wait meanwhile.',
    fr: 'L’accès de Kaiten à votre compte Stripe ne fonctionne plus : Stripe a refusé de le renouveler, comme il le fait quand l’app est désinstallée ou son accès révoqué, ou l’accès renouvelé n’a pas pu être enregistré. Rien n’atteint Stripe tant qu’il n’est pas reconnecté, et les factures attendent d’ici là.',
  },
} as const;

describe('the words of the Cloud edition for a connection made through OAuth', () => {
  const { oauthWording } = edition.stripeConnector;

  it('fill every place the Stripe page leaves for them', () => {
    expect(Object.keys(oauthWording).sort()).toEqual(
      Object.keys(WORDING).sort(),
    );
  });

  it.each(Object.entries(WORDING))(
    'say %s in each language as the Stripe App always has',
    (place, texts) => {
      const key = oauthWording[place as keyof typeof oauthWording];

      expect(key).toMatch(/^Cloud\./);
      expect(textOf(editionLocales.en, key)).toBe(texts.en);
      expect(textOf(editionLocales.fr, key)).toBe(texts.fr);
    },
  );
});
