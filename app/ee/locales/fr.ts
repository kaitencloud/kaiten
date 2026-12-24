// The Cloud edition's own text (fr): the same keys as ./en.ts.
export default {
  Cloud: {
    DemoActivation: {
      title: 'Organisation de démonstration',
      description:
        'Une organisation à part avec un jeu complet de données d’exemple, pour essayer Kaiten sans toucher à la vôtre. Il y en a une par client.',
      create: 'Créer une organisation de démonstration',
      docs: 'Guide de la démo',
      creating:
        '{{name}} est en cours de création. Cette page l’affichera dès qu’elle sera prête. Si elle n’est toujours pas là dans un moment, contactez le support.',
      open: 'Ouvrez-la avec le sélecteur d’organisation, en haut de la page. Si vous ne l’y voyez pas, rechargez la page, ou demandez l’accès à un administrateur de cette organisation. Les données d’exemple se chargent à la première ouverture.',
      openElsewhere:
        'Elle se trouve sur un autre déploiement de Kaiten que celui-ci : connectez-vous là-bas pour l’ouvrir.',
      failed:
        'L’organisation de démonstration n’a pas pu être créée. Réessayez dans un moment.',
    },
    StripeApp: {
      title: 'Connecter avec l’app Stripe',
      recommended: 'Recommandé',
      description:
        'Choisissez votre compte Stripe et autorisez-y l’accès de Kaiten : aucune clé à créer, à coller ni à renouveler. L’app de Kaiten ne demande que ce dont la facturation a besoin.',
      replaceTitle: 'Utiliser l’app Stripe plutôt que la clé',
      replaceDescription:
        'L’app Stripe remplace la clé restreinte : plus de clé à conserver ni à renouveler. Une fois connecté, supprimez la clé dans Stripe, ce que Kaiten ne peut pas faire.',
      modeLabel: 'Compte',
      modeHint:
        'Un compte en mode test n’encaisse rien : de quoi essayer la facturation.',
      connect: 'Connecter avec Stripe',
      reconnect: 'Reconnecter avec Stripe',
      Callback: {
        breadcrumb: 'Connexion',
        connecting: 'Connexion de Stripe…',
        title: 'Stripe n’a pas été connecté',
        declined:
          'Vous avez quitté Stripe sans autoriser l’accès de Kaiten. Rien n’a changé.',
        installedNotConnected:
          'L’app de Kaiten est installée sur votre compte Stripe, mais elle n’est pas connectée à cette organisation. Connectez-la à nouveau : Stripe vous demande de confirmer le compte, et Kaiten termine la connexion.',
        installedConnected:
          'L’app de Kaiten est installée sur le compte Stripe choisi, et cette organisation est déjà connectée à Stripe par l’app. Le connecteur Stripe indique quel compte, et c’est là que vous en connectez un autre.',
        stillConnected:
          'Cette organisation reste connectée à Stripe par l’app de Kaiten, comme avant. Pour connecter un autre compte ou un autre mode, partez du connecteur Stripe.',
        nothing: 'Stripe n’a rien renvoyé à connecter. Rien n’a changé.',
        connectAgain: 'Connecter à nouveau',
        appInstalled:
          'L’app de Kaiten reste installée sur ce compte Stripe : vous pouvez la désinstaller depuis Stripe.',
        back: 'Retour au connecteur Stripe',
        connectedTitle: 'Stripe est connecté',
        openConnector: 'Ouvrir le connecteur Stripe',
      },
      Toast: {
        deleteKey:
          'Kaiten n’utilise plus la clé restreinte : supprimez-la dans Stripe, sous Développeurs → Clés API.',
      },
      Connection: {
        settingsDescription:
          'Connecté par l’app Stripe de Kaiten : la façon dont Kaiten construit et envoie les factures. Une clé restreinte saisie ici remplace la connexion de l’app.',
        keyPlaceholder:
          'Autorisation de l’app Stripe enregistrée — saisissez une clé pour l’utiliser à la place',
        keyReplaced:
          'Kaiten ne peut pas reprendre l’accès donné à son app Stripe : désinstallez l’app de votre compte Stripe.',
        disconnectDescription:
          'Kaiten cesse d’envoyer les factures à Stripe et de les relire. Les factures déjà dans Stripe ne sont pas touchées. Kaiten ne peut pas reprendre l’accès donné à son app : désinstallez l’app de votre compte Stripe pour cela.',
        lostDescription:
          'L’accès de Kaiten à votre compte Stripe ne fonctionne plus : Stripe a refusé de le renouveler, comme il le fait quand l’app est désinstallée ou son accès révoqué, ou l’accès renouvelé n’a pas pu être enregistré. Rien n’atteint Stripe tant qu’il n’est pas reconnecté, et les factures attendent d’ici là.',
      },
    },
  },
} as const;
