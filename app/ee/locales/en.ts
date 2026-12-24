// The Cloud edition's own text (en), under `Cloud`, a root the shared locales
// never use: merged into the console's at start (src/lib/i18n/resources.ts).
// A plain object, so that the i18n checks read it as they read the shared ones.
export default {
  Cloud: {
    DemoActivation: {
      title: 'Demo organization',
      description:
        'A separate organization with a complete set of sample data, to try Kaiten without touching yours. There is one per customer.',
      create: 'Create a demo organization',
      docs: 'Demo guide',
      creating:
        '{{name}} is being created. This page shows it as soon as it is ready. If it is still not there in a while, contact support.',
      open: 'Open it with the organization switcher, at the top of the page. If you do not see it there, reload the page, or ask an administrator of that organization for access. The sample data loads at its first opening.',
      openElsewhere:
        'It is on another Kaiten deployment than this one: sign in there to open it.',
      failed:
        'The demo organization could not be created. Try again in a moment.',
    },
    StripeApp: {
      title: 'Connect with the Stripe App',
      recommended: 'Recommended',
      description:
        'Choose your Stripe account and allow Kaiten’s access there: no key to create, paste or rotate. Kaiten’s app asks only for what invoicing needs.',
      replaceTitle: 'Use the Stripe App instead of the key',
      replaceDescription:
        'The Stripe App replaces the restricted key: no key to keep or rotate. Once connected, delete the key in Stripe, which Kaiten cannot do.',
      modeLabel: 'Account',
      modeHint:
        'An account in test mode charges nothing: a way to try invoicing out.',
      connect: 'Connect with Stripe',
      reconnect: 'Reconnect with Stripe',
      Callback: {
        breadcrumb: 'Connection',
        connecting: 'Connecting Stripe…',
        title: 'Stripe was not connected',
        declined:
          'You left Stripe without allowing Kaiten’s access. Nothing has changed.',
        installedNotConnected:
          'Kaiten’s app is installed in your Stripe account, but it is not connected to this organization. Connect again: Stripe asks you to confirm the account, and Kaiten completes the connection.',
        installedConnected:
          'Kaiten’s app is installed in the Stripe account you chose, and this organization is already connected to Stripe through the app. The Stripe connector shows which account, and is where to connect another one.',
        stillConnected:
          'This organization stays connected to Stripe through Kaiten’s app, as it was. To connect another account or mode, start from the Stripe connector.',
        nothing: 'Stripe sent nothing back to connect. Nothing has changed.',
        connectAgain: 'Connect again',
        appInstalled:
          'Kaiten’s app stays installed in that Stripe account: you can uninstall it from Stripe.',
        back: 'Back to the Stripe connector',
        connectedTitle: 'Stripe is connected',
        openConnector: 'Open the Stripe connector',
      },
      Toast: {
        deleteKey:
          'Kaiten no longer uses the restricted key: delete it in Stripe, under Developers → API keys.',
      },
      // What the shared Stripe page says of a connection made through the app
      // (`stripeConnector.oauthWording` of ee/edition.ts).
      Connection: {
        settingsDescription:
          'Connected through Kaiten’s Stripe App: how Kaiten builds and pushes invoices. A restricted key typed here replaces the app’s connection.',
        keyPlaceholder:
          'Stripe App authorization stored — enter a key to use it instead',
        keyReplaced:
          'Kaiten cannot take back the access its Stripe App was given: uninstall the app from your Stripe account.',
        disconnectDescription:
          'Kaiten stops pushing invoices to Stripe and reading them back. Invoices already in Stripe are not touched. Kaiten cannot take back the access its app was given: uninstall the app from your Stripe account for that.',
        lostDescription:
          'Kaiten’s access to your Stripe account stopped working: Stripe refused to renew it, as it does once the app is uninstalled or its access revoked, or the renewed access could not be saved. Nothing reaches Stripe until it is connected again, and invoices wait meanwhile.',
      },
    },
  },
} as const;
