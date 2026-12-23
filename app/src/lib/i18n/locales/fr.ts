// Each AI namespace below that is not written inline lives in a fragment under
// ./ai/, one per work lot, so that a lot edits its own fragment and never this
// file. The fragments are plain objects, so the i18n checks read them as usual.
import aiAccessFr from './ai/access.fr';
import aiModelsFr from './ai/models.fr';
import aiNavFr from './ai/nav.fr';
import aiPanelFr from './ai/panel.fr';
import aiPoolFr from './ai/pool.fr';
import aiPricingFr from './ai/pricing.fr';
import aiReceiptFr from './ai/receipt.fr';
import aiUsageFr from './ai/usage.fr';

export default {
  AI: {
    Minimal: {
      modelDetails: 'Détails et tarifs fournisseur',
      affectedVersions: 'Versions concernées',
      impactUnavailable:
        'La liste des versions nécessite un accès en lecture aux licences.',
      vendorUnits:
        'USD par unité indiquée · vide = inconnu. Hors tarifs en crédits client.',
      lifecycleHelp: 'À propos du statut',
      sumFixed: 'Somme · fixe',
      thresholdHelp:
        '0 ou vide = désactivé. Pas d’alerte pour les droits illimités.',
      unitsDetails: 'Unités et unités de vente',
      fixed: 'Fixe après création',
    },
    OpenRouter: {
      unavailablePrices:
        'Certains tarifs source ne sont pas indiqués. Les tarifs enregistrés sont conservés.',
      notListed: 'Non indiqué',
      savedPrices:
        'USD enregistrés / million de tokens : entrée {{input}} · sortie {{output}}',
      importTitle: 'Importer depuis OpenRouter',
      manualCreate: 'Créer manuellement',
      reviewImport: 'Vérifier l’import du modèle',
      importModel: 'Importer le modèle',
      sourcePricing: 'Source et tarifs',
      consentRequired: 'Confirmez l’association à la source avant d’importer.',
      importConsent:
        'Importer et associer à la source OpenRouter {{id}}. Les vérifications ne modifient jamais les tarifs en crédits client.',
      linkConsent:
        'Associer ce modèle à la source OpenRouter {{id}}. Seules les modifications sélectionnées seront appliquées.',
      manualPricing:
        'Tarification manuelle requise ; importer uniquement l’identité.',
      vendorOnly:
        'Tarifs fournisseur en USD uniquement. Les règles de crédits client restent inchangées.',
      sourceDetails: 'Détails de la source et tarifs bruts',
      loading: 'Chargement du catalogue public OpenRouter…',
      search: 'Rechercher un modèle fournisseur',
      results: '{{count}} modèles',
      millionUnits: 'Entrée / sortie : USD par million de tokens',
      chooseModality: 'Choisir un type de modèle connu',
      registered: 'Déjà enregistré · vérifier la source',
      review: 'Vérifier',
      pricePair: 'Entrée {{input}} · Sortie {{output}}',
      reviewPricing: 'Tarifs variables ou incomplets · vérification requise',
      showMore: 'Afficher plus',
      sourceGone:
        'Le modèle source n’est plus répertorié. Les tarifs et le statut enregistrés restent inchangés.',
      updated: 'Modifications sélectionnées appliquées.',
      unchanged:
        'Aucune modification disponible. Les valeurs enregistrées restent inchangées.',
      lastChecked: 'Source vérifiée le {{date}}',
      unlinked:
        'Aucune source fournisseur associée. Choisissez-la explicitement ; les noms et alias ne créent pas d’association.',
      check: 'Vérifier les tarifs',
      chooseSource: 'Choisir la source',
      modalityMismatch:
        'Le type source diffère ou est inconnu. Le type du modèle existant est fixe ; créez un nouveau modèle si nécessaire.',
      optionalDetails: 'Modifications facultatives du nom et de la description',
      requestUnit: 'requête',
      tokenUnit: 'token',
      linkSource: 'Associer la source',
      apply: 'Appliquer la sélection',
      readOnly:
        'Lecture seule. Appliquer des modifications nécessite un accès en écriture aux modèles.',
      issues: {
        missingPrice: 'Tarifs manquants',
        invalidPrice: 'Tarifs non représentables',
        dynamicPricing: 'Tarifs de routage dynamiques',
        conditionalPricing: 'Tarifs conditionnels',
        unsupportedPrice: 'Dimension tarifaire non prise en charge',
        unsupportedModality: 'Type de modèle inconnu',
      },
      errors: {
        invalidCatalogue:
          'Lecture du catalogue fournisseur impossible. Réessayez.',
        catalogueTooLarge:
          'Le catalogue fournisseur dépasse la taille prise en charge.',
        incompleteCatalogue:
          'Le catalogue fournisseur est incomplet. Aucun import effectué.',
        duplicateSourceId:
          'Identifiants fournisseur en double. Aucun import effectué.',
        invalidIdentity:
          'Vérifiez le nom, l’identifiant, le fournisseur et le type du modèle.',
        identityConflict:
          'Cet identifiant ou alias fournisseur existe déjà. Vérifiez la source du modèle existant.',
        sourceNamespaceConflict:
          'Les métadonnées source sont incompatibles. Les métadonnées enregistrées restent inchangées.',
        sourceMismatch:
          'La source associée a changé. Vérifiez à nouveau avant d’appliquer.',
        sourceNotAssociated:
          'Choisissez une source et confirmez explicitement son association.',
        localChanged:
          'Un champ sélectionné a changé depuis l’aperçu. Vérifiez à nouveau avant d’appliquer. Votre sélection est conservée.',
        modelRecreated:
          'Ce modèle a été remplacé ou supprimé. Rouvrez-le avant de modifier.',
        priceNotAvailable:
          'Les tarifs sélectionnés nécessitent une vérification manuelle. Aucun tarif modifié.',
        modelFieldNotAvailable:
          'Le détail fournisseur sélectionné est indisponible. Les valeurs enregistrées sont conservées.',
      },
    },

    slugInvalid:
      'Utilisez au moins deux lettres minuscules, chiffres ou tirets ; commencez et terminez par une lettre ou un chiffre.',
    Errors: {
      unavailable: 'Les fonctionnalités IA sont actuellement indisponibles.',
      aiIdempotencyKeyUnsupported:
        'L’usage IA utilise son identifiant de transaction. Retirez l’en-tête Idempotency-Key et réessayez.',
      slugConflict: 'Ce slug de modèle est déjà utilisé.',
      externalIdConflict:
        'Un identifiant fournisseur est utilisé par un autre modèle ou son slug.',
      immutableSlug: 'Le slug du modèle ne peut pas changer.',
      immutableModality: 'La modalité du modèle ne peut pas changer.',
      modelInUse:
        'Une règle référence ce modèle. Archivez-le ou retirez ses règles avant suppression.',
      modelNotFound: 'Ce modèle n’existe plus.',
      ruleConflict:
        'Une règle active tarife déjà cette version, ce pool, ce modèle et ce type.',
      notCreditPool: 'Choisissez un pool de crédits IA avec agrégation SUM.',
      modelDeprecated:
        'Un modèle obsolète ne peut pas recevoir de nouvelle règle.',
      modelArchived:
        'Un modèle archivé n’autorise aucun usage et ne reçoit aucune nouvelle règle.',
      ruleArchived:
        'Une règle archivée ne peut pas être modifiée. Créez-en une nouvelle.',
      immutableRule:
        'L’identité est fixe. Archivez cette règle et créez-en une nouvelle pour la changer.',
      ruleNotFound: 'Cette règle de conversion n’existe plus.',
      invalidRange: 'La date de début doit précéder la date de fin.',
      invalidCursor:
        'Ce curseur d’historique est invalide. Rechargez la liste.',
      poolNotFound:
        'Cette instance ou cette réserve de crédits IA est introuvable.',
      refundInferenceNotFound:
        'Cette inférence est introuvable sur cette instance et cette réserve de crédits.',
      refundNotCommitted:
        'Seule une inférence engagée peut être remboursée. Celle-ci n’a jamais été facturée.',
      refundNothingLeft:
        'Il ne reste rien à rembourser : cette inférence n’a rien coûté, ou son montant est déjà remboursé en totalité.',
      refundExceeds:
        'Le remboursement dépasse ce qu’il reste à rembourser sur cette inférence.',
      refundPoolNotGranted:
        'Cette instance ne détient plus cette réserve de crédits : le remboursement ne peut pas être compté.',
      refundKeyReused:
        'Cette clé de remboursement a déjà servi à un autre remboursement ou rapport : un remboursement précédent a probablement été appliqué. Vérifiez les remboursements de la facturation avant de rembourser à nouveau.',
      refundKeyInvalid:
        'Le remboursement nécessite une clé d’idempotence valide. Relancez le remboursement.',
      refundInvalidAmount:
        'Saisissez un nombre de crédits positif, avec six décimales au plus.',
      refundInvalidReason: 'Le motif doit compter de 1 à 500 caractères.',
      transactionRequired: 'Un identifiant d’opération IA est requis.',
      transactionInvalid:
        'Le format de l’identifiant d’opération IA est invalide.',
      transactionReused:
        'Cet identifiant d’opération IA a déjà été utilisé pour une autre requête ou une opération terminée.',
      invalidUsage:
        'Le rapport d’usage IA est invalide. Vérifiez la phase et les valeurs d’usage positives ou nulles.',
      modelNotAuthorized:
        'Ce modèle ne possède aucune règle de conversion autorisée pour le quota sélectionné.',
      insufficientCredits:
        'Il ne reste pas assez de crédits disponibles pour cette réservation.',
      appendOnly:
        'Les pools IA acceptent uniquement l’ajout de consommation ou de remboursements.',
    },
    nameRequired: 'Le nom est requis',
    vendorRequired: 'Le fournisseur est requis',
    credits: 'Crédits',
    name: 'Nom',
    slug: 'Slug',
    vendor: 'Fournisseur',
    modality: 'Modalité',
    status: 'État',
    description: 'Description',
    any: 'Tous les types de requête',
    anyModel: 'Tout modèle',
    saved: 'Enregistrement effectué',
    sumRequired:
      'Les pools IA additionnent toujours les consommations et remboursements. L’agrégation est fixée à SUM.',
    warningThreshold: 'Seuil d’avertissement (%)',
    wildcardWarning:
      'Les règles génériques tarifent tous les modèles non archivés du catalogue, y compris ceux créés à l’avenir. Les versions et pools ci-dessous peuvent autoriser ce nouveau modèle immédiatement.',
    noRate:
      'Au moins un tarif positif ou nul est requis. Un tarif vide ne tarife pas la dimension, sauf les tokens du cache et écrits en cache qui héritent du tarif d’entrée. Un 0 explicite est gratuit.',
    invalidMaximum: 'Le maximum doit être supérieur ou égal au minimum.',
    copyRules: 'Copier les règles IA de la version de base',
    copyDescription:
      'Les règles sont copiées après les droits, avant publication. Chaque résultat est indiqué ; une copie partielle laisse la version en brouillon.',
    copySuccess: 'Règle copiée : {{name}}',
    copyFailed: 'Échec de copie de {{name}} : {{reason}}',
    copyPartial:
      'Certaines règles n’ont pas été copiées. Vérifiez le brouillon avant publication.',
    rates: {
      perRequest: 'Par requête',
      perInputToken: 'Par token en entrée',
      perCachedInputToken: 'Par token lu du cache',
      perCacheWriteToken: 'Par token écrit en cache',
      perOutputToken: 'Par token en sortie',
      perUnit: 'Par unité',
      perSecond: 'Par seconde',
    },
    enums: {
      ACTIVE: 'Actif',
      DEPRECATED: 'Déprécié',
      ARCHIVED: 'Archivé',
      TEXT: 'Texte',
      IMAGE: 'Image',
      AUDIO: 'Audio',
      VIDEO: 'Vidéo',
      EMBEDDING: 'Vectorisation',
      MULTIMODAL: 'Multimodal',
      ANY: 'Tous',
      COMPLETION: 'Complétion',
      IMAGE_GENERATION: 'Génération d’image',
      NEVER: 'Jamais',
      ALWAYS: 'Toujours',
      PROVIDER_ERROR_ONLY: 'Erreurs fournisseur uniquement',
      DRAFT: 'Brouillon',
      PUBLISHED: 'Publié',
      RETIRED: 'Retiré',
      PER_REQUEST: 'Par requête',
      PER_INPUT_TOKEN: 'Par token en entrée',
      PER_OUTPUT_TOKEN: 'Par token en sortie',
      PER_TOTAL_TOKEN: 'Tous les tokens',
      PER_UNIT: 'Par unité',
      PER_SECOND: 'Par seconde',
      COMPOSITE: 'Toutes les dimensions',
      ANY_ALL: 'Tout modèle · tout type de requête',
      ANY_TYPED: 'Tout modèle · type de requête exact',
      EXACT_ALL: 'Modèle exact · tout type de requête',
      EXACT_TYPED: 'Modèle exact · type de requête exact',
    },
    Models: aiModelsFr,
    Usage: aiUsageFr,
    Access: aiAccessFr,
    Nav: aiNavFr,
    Pricing: aiPricingFr,
    Panel: aiPanelFr,
    Receipt: aiReceiptFr,
    Pool: aiPoolFr,
  },
  Common: {
    stepOf: 'Étape {{current}} sur {{total}}',
    viewList: 'Voir la liste',
    requiredFieldsHint: 'Renseignez les champs obligatoires',
    fixMarkedFieldHint:
      'Modifiez ce qui est signalé plus haut pour enregistrer',
    edit: 'Modifier',
    delete: 'Supprimer',
    actions: 'Actions',
    moveUp: 'Déplacer vers le haut',
    moveDown: 'Déplacer vers le bas',
    reorder: 'Réordonner',
    systemActor: 'Kaiten (système)',
    cancel: 'Annuler',
    confirm: 'Confirmer',
    undo: 'Annuler',
    continue: 'Continuer',
    search: 'Rechercher',
    close: 'Fermer',
    increaseValue: 'Augmenter la valeur',
    decreaseValue: 'Diminuer la valeur',
    toggleSection: 'Afficher ou masquer la section',
    save: 'Enregistrer',
    apply: 'Appliquer',
    format: 'Formater',
    create: 'Créer',
    new: 'Nouveau',
    update: 'Mettre à jour',
    loading: 'chargement...',
    noResults: 'Aucun résultat',
    none: 'Aucun',
    useValue: 'Utiliser « {{value}} »',
    retry: 'Réessayer',
    reset: 'Réinitialiser',
    table: 'Table',
    list: 'Liste',
    filter: 'Filtrer',
    filterBy: 'Filtrer par :',
    addFilter: 'Ajouter un filtre',
    clearFilter: 'Effacer le filtre',
    removeFilterForField: 'Retirer le filtre {{field}}',
    advancedFilter: 'Filtre avancé',
    where: 'Où',
    addRule: 'Ajouter une règle',
    deleteRule: 'Supprimer la règle',
    clearRules: 'Effacer les règles',
    and: 'et',
    pickDate: 'Choisir une date',
    clear: 'Effacer',
    datePicker: {
      dateDialog: 'Choisir une date',
      timeUtc: 'Heure (UTC)',
      timeUtcWithLocal:
        'Heure (UTC), votre heure locale est affichée ci-dessous',
      localEquivalent: '= {{time}} à {{place}} ({{zone}})',
      localEquivalentNoPlace: '= {{time}} ({{zone}})',
      timeInvalid: 'Saisissez une heure complète, par exemple 09:30.',
      timeOutOfRange: 'Saisissez une heure de 00:00 à 23:59.',
      dayMissing: 'Choisissez aussi un jour, en plus de l’heure.',
      hours: 'Heures',
      minutes: 'Minutes',
      timeEmpty: 'Vide',
      chooseTime: 'Choisir une heure',
      previousHour: 'Heure précédente',
      nextHour: 'Heure suivante',
      previousMinute: 'Minute précédente',
      nextMinute: 'Minute suivante',
    },
    all: 'Tous',
    trueValue: 'Vrai',
    falseValue: 'Faux',
    filterFieldPlaceholder: 'Filtrer {{field}}...',
    selectedCount: '{{count}} sélectionnés',
    rulesCount_one: '{{count}} règle',
    rulesCount_other: '{{count}} règles',
    noFilterAvailable: 'Aucun filtre disponible',
    or: 'ou',
    confirmDeleteTitle: 'Êtes-vous sûr ?',
    confirmDeleteDescription:
      'Cette action ne peut pas être annulée. Cela supprimera {{name}}',
    discardFormChangesTitle: 'Abandonner les modifications ?',
    discardFormChangesDescription:
      'Si vous fermez maintenant, les informations non enregistrées seront perdues.',
    discardFormChangesConfirm: 'Abandonner',
    deleteSuccess: 'Élément supprimé avec succès',
    deleteError: "Échec de la suppression de l'élément",
    moreInformation: "Plus d'informations",
    charts: {
      emptyState: 'Aucune donnée disponible',
    },
    tableSortAriaAsc: 'Tri croissant : {{column}}',
    tableSortAriaDesc: 'Tri décroissant : {{column}}',
    tableSortAriaNone: 'Non trié, cliquer pour trier : {{column}}',
    tableShowingRecords:
      'Affichage des enregistrements {{start}}-{{end}} sur {{total}}',
    rowsPerPage: 'Lignes par page',
    firstPage: 'Première page',
    previous: 'Précédent',
    next: 'Suivant',
    nextBlocked:
      'Renseignez correctement les champs obligatoires pour continuer.',
    lastPage: 'Dernière page',
  },
  Functionals: {
    InlineEdit: {
      saved: 'Modification enregistrée : {{field}}',
      saveHint: 'Entrée pour enregistrer',
      saveHintMultiline: '{{modifier}} + Entrée pour enregistrer',
      extendBy: 'Prolonger de',
      plusOneMonth: '+1 mois',
      plusOneYear: '+1 an',
      dayCount_one: '{{count}} jour',
      dayCount_other: '{{count}} jours',
    },
    CelEditor: {
      checking: 'Vérification…',
      noIssues: 'Aucun problème',
      issueCount_one: '{{count}} problème',
      issueCount_other: '{{count}} problèmes',
      issueLine: 'Ligne {{line}}',
      context: 'Contexte',
      contextTitle: "Ce qu'une règle peut lire",
      contextOpenWorld:
        "Liste non fermée : les attributs de vos propres contextes d'évaluation sont aussi ciblables.",
      contextMayBeAbsent: 'peut être absent',
      contextCurrentKeys: 'Clés actuelles :',
      templates: 'Modèles',
      templateProductionZone: 'Zone de production',
      templateHealthyInstance: 'Instance saine',
      templateEntitlementGranted: 'Fonctionnalité accordée par la licence',
      templateEntitlementNearLimit: 'Entitlement proche de sa limite',
      templateEntitlementExhausted: 'Entitlement épuisé',
      templateHostAttribute: 'Un de vos propres attributs',
      editRule: 'Modifier la règle',
      writeRule: 'Écrire la règle…',
      dialogTitle: 'Règle CEL',
      dialogDescription:
        "La complétion et la documentation suivent votre contexte ; les problèmes sont vérifiés pendant la frappe. Rien n'est enregistré avant d'appliquer.",
    },
    FormRecovery: {
      offer: {
        title: 'Reprendre votre saisie ?',
        description:
          'Une saisie non envoyée de ce formulaire a été conservée ({{when}}).',
        descriptionAtStep:
          "Une saisie non envoyée de ce formulaire a été conservée ({{when}}), à l'étape {{current}} sur {{total}} ({{step}}).",
        omitted_one:
          "Par sécurité, un champ n'est jamais conservé et sera à saisir de nouveau : {{fields}}.",
        omitted_other:
          'Par sécurité, certains champs ne sont jamais conservés et seront à saisir de nouveau : {{fields}}.',
        formChanged:
          "Le formulaire a changé depuis : vérifiez chaque étape avant d'envoyer.",
        others_one: '{{count}} autre saisie non envoyée est conservée.',
        others_other: '{{count}} autres saisies non envoyées sont conservées.',
        showOther_one: "Voir l'autre saisie",
        showOther_other: 'Voir la saisie suivante',
        discardOne: 'Effacer celle-ci',
      },
      time: { justNow: "à l'instant" },
      resume: 'Reprendre',
      startOver: 'Recommencer',
      uncertain: {
        title: 'Votre dernier envoi a peut-être abouti',
        description:
          "Un envoi a commencé le {{date}} à {{time}} sans que la page reçoive de réponse. Vérifiez la liste avant d'envoyer de nouveau, pour ne pas créer de doublon.",
        resumeAnyway: 'Reprendre quand même',
        discard: 'Effacer cette saisie',
      },
      condensed: {
        description: 'Une saisie précédente ({{when}}) est conservée.',
        restore: 'La reprendre',
        hide: 'Masquer',
      },
      openElsewhere: {
        description:
          'Ce formulaire est aussi ouvert dans un autre onglet, avec une saisie en cours. Cet onglet garde la sienne.',
      },
      notKept: {
        otherTab:
          "Cette saisie est aussi ouverte dans un autre onglet, qui la conserve. Ce que vous saisissez ici n'est plus conservé sur cet appareil.",
        discarded:
          "Cette saisie a été effacée depuis un autre onglet. Ce que vous saisissez ici n'est plus conservé sur cet appareil.",
        unknown: "Cette saisie n'est plus conservée sur cet appareil.",
        keepHere: 'La conserver ici',
      },
      sentElsewhere: {
        description:
          "Cette saisie a été envoyée depuis un autre onglet : l'envoyer ici créerait un doublon.",
      },
      unknownOutcome: {
        description:
          "Le dernier envoi n'a pas reçu de réponse et a peut-être abouti. Vérifiez la liste avant de réessayer.",
      },
      followUp: {
        pending:
          "La création a abouti, mais pas l'étape suivante. Si vous quittez cette page, vos corrections ne seront pas conservées ici.",
        later: "L'envoi de « {{name}} » ne s'est pas terminé.",
      },
      lost: {
        description:
          "Votre saisie du {{date}} n'a pas pu être reprise : le formulaire a changé depuis.",
      },
      notes: {
        title: 'Saisie reprise',
        intro: 'Certaines valeurs ne sont plus valables et ont été retirées :',
        unavailable: "« {{name}} » ({{kind}}) n'est plus disponible.",
        unavailableUnnamed:
          "Un élément choisi n'est plus disponible ({{kind}}).",
        reset:
          'Valeur initiale rétablie pour {{field}} : le formulaire a changé depuis.',
        itemRemoved:
          'Un élément de {{field}} a été retiré : le formulaire a changé depuis.',
        sourceFallback: 'La source de ces valeurs',
        sourceChanged:
          '{{source}} a changé depuis : ses valeurs ont été rechargées.',
      },
      omitted: {
        reminder_one:
          "Par sécurité, ce champ n'est jamais conservé : {{fields}}. Saisissez-le de nouveau.",
        reminder_other:
          'Par sécurité, ces champs ne sont jamais conservés : {{fields}}. Saisissez-les de nouveau.',
        continueWithout_one: 'Continuer sans ce champ',
        continueWithout_other: 'Continuer sans ces champs',
      },
      announce: {
        resumed: 'Saisie reprise.',
        resumedAtStep:
          'Saisie reprise, étape {{current}} sur {{total}} ({{step}}).',
        unknownOutcome:
          "Attention : le dernier envoi a peut-être abouti. Vérifiez la liste avant d'envoyer de nouveau.",
        sentElsewhere:
          "Attention : cette saisie a été envoyée depuis un autre onglet. L'envoyer de nouveau créerait un doublon.",
      },
      dismiss: 'OK',
      toast: {
        discarded: 'Saisie précédente effacée',
        undo: 'Rétablir',
        cancelled: 'Saisie effacée',
        replaced: 'Saisie en cours remplacée',
      },
    },
    StatCard: {
      stripLabel: 'Chiffres clés',
    },
    Page: {
      actionsMenu: 'Actions',
    },
    TableColumns: {
      button: 'Colonnes',
      buttonWithHidden_one: 'Colonnes, {{count}} masquée',
      buttonWithHidden_other: 'Colonnes, {{count}} masquées',
      menuLabel: 'Afficher les colonnes',
      reset: 'Réinitialiser',
    },
  },
  Errors: {
    title: 'Une erreur est survenue',
    description: 'Une erreur est survenue lors du chargement de cette page.',
    errorTitle: 'Erreur',
    unknownError: 'Une erreur inconnue est survenue',
    goHome: "Retour à l'accueil",
    retry: 'Réessayer',
    notFound: 'Page introuvable',
    notFoundDescription: "La page que vous cherchez n'existe pas.",
    backTo: 'Retour à {{section}}',
    restricted: 'Accès restreint',
    restrictedDescription: "Vous n'avez pas accès à cette page.",
    restrictedAction: "Vous n'avez pas accès à cette action.",
    restrictedScope: 'Scope requis manquant : {{scope}}',
    api: {
      UNKNOWN: 'Une erreur inattendue est survenue.',
      NETWORK:
        'Impossible de se connecter au serveur. Vérifiez votre connexion.',
      UNAUTHORIZED: 'Vous n’êtes pas connecté. Connectez-vous et réessayez.',
      FORBIDDEN: "Vous n'avez pas les droits pour effectuer cette action.",
      NOT_FOUND: 'La ressource demandée est introuvable.',
      VALIDATION:
        'Certaines données envoyées sont invalides. Vérifiez-les et réessayez.',
      CONFLICT:
        'Cette action entre en conflit avec l’état actuel. Actualisez et réessayez.',
      RATE_LIMITED: 'Trop de requêtes. Patientez un instant et réessayez.',
      SERVER_ERROR: 'Le serveur a rencontré une erreur. Réessayez plus tard.',
      GRAPHQL_ERROR: 'La requête n’a pas pu aboutir. Réessayez.',
    },
  },
  Sign: {
    email: 'Adresse e-mail',
    password: 'Mot de passe',
    continue: 'Continuer',
    resend: "Vous n'avez pas reçu de code ? Renvoyer",
    In: {
      title: 'Connexion',
      subTitle: 'Bienvenue ! Veuillez vous connecter pour continuer',
      signUpLink: "Vous n'avez pas de compte ? Inscrivez-vous",
      forgotPassword: 'Mot de passe oublié ?',
      signUp: 'Inscription',
      welcomeBack: 'Bon retour',
      goBack: 'Retour',
      ChooseStrategy: {
        title: 'Utiliser une autre méthode',
        description:
          "Vous rencontrez des problèmes ? Vous pouvez utiliser l'une de ces méthodes pour vous connecter.",
        emailCode: 'Code par e-mail',
      },
      Verifications: {
        title: 'Vérifiez votre e-mail',
        subTitle:
          'Entrez le code de vérification envoyé à votre adresse e-mail',
        anotherMethod: 'Utiliser une autre méthode',
        Password: {
          title: 'Entrez votre mot de passe',
        },
        EmailCode: {
          title: 'Vérifiez votre e-mail',
          subTitle:
            'Entrez le code de vérification envoyé à votre adresse e-mail',
          emailVerification: 'Code de vérification par e-mail',
        },
      },
      ForgotPassword: {
        title: 'Mot de passe oublié ?',
        resetPassword: 'Réinitialiser le mot de passe',
      },
      ResetPassword: {
        title: 'Réinitialiser le mot de passe',
        subTitle: 'Entrez votre nouveau mot de passe',
        confirmPassword: 'Confirmer le mot de passe',
        confirm: 'Confirmer',
      },
    },
    Up: {
      title: 'Inscription',
      subTitle: 'Bienvenue ! Veuillez remplir les détails pour commencer.',
      signInLink: 'Vous avez déjà un compte ? Connectez-vous',
      Continue: {
        title: "Poursuivre l'inscription",
        username: "Nom d'utilisateur",
      },
      Verifications: {
        title: 'Vérifiez votre e-mail',
        subTitle:
          'Utilisez le lien de vérification envoyé à votre adresse e-mail',
      },
    },
  },
  Pages: {
    Dashboard: {
      title: 'Tableau de bord',
      loading: 'Chargement',
      subtitle: 'Vos clients sur Kaiten',
      tabs: {
        customers: 'Clients',
        offer: 'Offre',
        integration: 'Intégration',
        billing: 'Facturation',
      },
      range: {
        label: 'Période',
        asOf: 'Au {{time}}',
        cut: {
          usageHistory_one:
            "Les reports d'usage acceptés couvrent le dernier jour : votre organisation ne conserve pas d'historique d'usage plus ancien.",
          usageHistory_other:
            "Les reports d'usage acceptés couvrent les {{count}} derniers jours : votre organisation ne conserve pas d'historique d'usage plus ancien.",
          auditTrail_one:
            "Les reports refusés, les lectures de droits et les évaluations de flags couvrent le dernier jour : votre organisation ne conserve pas d'audit trail plus ancien.",
          auditTrail_other:
            "Les reports refusés, les lectures de droits et les évaluations de flags couvrent les {{count}} derniers jours : votre organisation ne conserve pas d'audit trail plus ancien.",
        },
      },
      window: {
        period: 'sur la période',
        lastDays_one: 'sur le dernier jour',
        lastDays_other: 'sur les {{count}} derniers jours',
      },
      silence: {
        same: "Aucun report d'usage ni lecture de droit {{window}}",
        split:
          "Aucun report d'usage accepté {{reports}}, ni report refusé ni lecture de droit {{reads}}",
      },
      time: {
        today: "aujourd'hui",
        inDays_one: 'dans {{count}} jour',
        inDays_other: 'dans {{count}} jours',
      },
      attention: {
        title: 'À traiter',
        customersDescription:
          "Ce que vos clients demandent comme décision aujourd'hui. Chaque ligne ouvre l'endroit où agir.",
        offerDescription:
          "Ce qui est à ranger dans votre offre. Chaque ligne ouvre l'endroit où agir.",
        integrationDescription:
          "Des vérifications de l'intégration, faites à la lecture. Chaque ligne ouvre l'endroit où agir.",
        billingDescription:
          'Ce qui est en retard, retenu ou décalé dans la facturation.',
        items_one: '{{count}} élément',
        items_other: '{{count}} éléments',
        allClear: 'Rien ne demande votre attention',
        checkedAt: 'Vérifié à {{time}} : {{checks}}.',
        alsoChecked: 'Vérifié aussi, rien à signaler : {{checks}}.',
        more_one: '{{count}} de plus',
        more_other: '{{count}} de plus',
        checks: {
          limitsReached: 'limites atteintes',
          nearThreshold: 'compteurs proches de leur limite',
          rejectedReports24h: 'reports refusés (24 h)',
          silentInstances: 'instances silencieuses',
          instancesNotHealthy: 'statut des instances',
          licensesEnding30d: 'licences qui se terminent (30 j)',
          archivedVersions: 'versions archivées',
          neverEvaluated: 'flags sans évaluation enregistrée',
          tokensExpiring30d: 'tokens qui expirent (30 j)',
          zonesBehind: 'zones en retard',
          latePayments: 'paiements en retard',
          cardsExpiring: 'cartes de paiement qui expirent (30 j)',
          held: 'factures retenues',
          pushFailures: 'factures refusées par le fournisseur de paiement',
          overdue: 'factures en retard',
          handoff: 'factures en attente de votre comptabilité',
          mismatches: 'montants différents (30 j)',
          closeBacklog: 'périodes non clôturées',
          pastDue: 'abonnements en impayé',
        },
        lines: {
          limitReached: {
            title:
              '{{customer}} a atteint sa limite {{entitlement}} sur {{license}}',
            detailHard: '{{used}} sur {{max}} · limite ferme · {{instance}}',
            detailSoft:
              '{{used}} sur {{max}} autorisés · la marge de {{allowance}} % est épuisée · {{instance}}',
            action: "Ouvrir l'instance",
          },
          limitsReached: {
            title_one: '{{count}} compteur à sa limite',
            title_other: '{{count}} compteurs à leur limite',
            detail: '{{meters}}',
            action: 'Instances',
          },
          nearThreshold: {
            title: '{{customer}} approche de sa limite {{entitlement}}',
            detail:
              '{{used}} sur {{max}} autorisés · {{percent}} % · {{license}} · {{instance}}',
            action: 'Revoir la dotation',
          },
          nearThresholds: {
            title_one: "{{count}} compteur au-dessus de son seuil d'alerte",
            title_other: "{{count}} compteurs au-dessus de leur seuil d'alerte",
            detail: '{{meters}}',
            action: 'Instances',
          },
          rejectedReports: {
            title_one:
              "{{count}} report d'usage refusé ces 24 dernières heures",
            title_other:
              "{{count}} reports d'usage refusés ces 24 dernières heures",
            detail: '{{instances}}',
            action: "Piste d'audit",
          },
          silent: {
            title: "{{customer}} n'a pas utilisé {{instance}} {{window}}",
            action: "Ouvrir l'instance",
          },
          silents: {
            title_one: '{{count}} instance silencieuse {{window}}',
            title_other: '{{count}} instances silencieuses {{window}}',
            detail: '{{instances}}',
            action: 'Instances',
          },
          notHealthy: {
            title: '{{instance}} de {{customer}} : {{status}}',
            detail: "Statut posé sur l'instance",
            action: "Ouvrir l'instance",
          },
          licenseEnding: {
            title: 'La licence de {{customer}} se termine {{when}}',
            detail: '{{license}} · {{instance}} · {{billing}}',
            detailNoBilling: '{{license}} · {{instance}}',
            action: "Ouvrir l'instance",
          },
          archived: {
            title:
              '{{customer}} tourne sur une version archivée de {{license}}',
            detail: 'Version {{version}} · {{default}} · {{instance}}',
            noDefault: "la famille n'a pas de version publiée par défaut",
            defaultIs: '{{name}} est la version par défaut',
            action: 'Changer de licence',
          },
          cardsExpiring: {
            title_one: '{{count}} carte de paiement expire dans les 30 jours',
            title_other:
              '{{count}} cartes de paiement expirent dans les 30 jours',
            detail:
              "Dans la piste d'audit, cherchez « Moyen de paiement bientôt expiré »",
            action: "Piste d'audit",
          },
          archivedVersion: {
            title_one:
              '{{license}} est archivée et {{count}} instance la fait tourner',
            title_other:
              '{{license}} est archivée et {{count}} instances la font tourner',
            action: 'Ouvrir la licence',
          },
          neverEvaluated: {
            title_one: "{{count}} flag activé n'a pas été évalué {{window}}",
            title_other:
              "{{count}} flags activés n'ont pas été évalués {{window}}",
            action: 'Feature flags',
          },
          tokenExpiring: {
            title: 'Le token {{name}} expire {{when}}',
            detail: '{{account}} · token de compte de service',
            action: 'Comptes de service',
          },
          zoneBehind: {
            title_one: '{{zone}} a {{count}} release de retard',
            title_other: '{{zone}} a {{count}} releases de retard',
            detail: 'Exécute {{release}} · {{instances}} instances',
            action: 'Releases',
          },
          billing: {
            pastDue_one: '{{count}} abonnement est en impayé',
            pastDue_other: '{{count}} abonnements sont en impayé',
            overdue_one: '{{count}} facture est en retard',
            overdue_other: '{{count}} factures sont en retard',
            held_one: '{{count}} facture est retenue',
            held_other: '{{count}} factures sont retenues',
            pushFailures_one:
              '{{count}} facture que le fournisseur de paiement refuse encore',
            pushFailures_other:
              '{{count}} factures que le fournisseur de paiement refuse encore',
            handoff_one: '{{count}} facture attend votre comptabilité',
            handoff_other: '{{count}} factures attendent votre comptabilité',
            mismatches_one:
              '{{count}} facture diffère de celle du fournisseur de paiement',
            mismatches_other:
              '{{count}} factures diffèrent de celles du fournisseur de paiement',
            closeBacklog_one:
              "{{count}} période est terminée et n'est pas clôturée",
            closeBacklog_other:
              '{{count}} périodes sont terminées et ne sont pas clôturées',
            connection: {
              lost: 'La connexion à {{provider}} a été perdue',
              lostDetail:
                "Rien n'atteint {{provider}} tant qu'il n'est pas reconnecté, et les factures attendent d'ici là",
            },
            sync: {
              failing: 'La synchronisation avec {{provider}} échoue',
              partial:
                'La dernière synchronisation avec {{provider}} a laissé des factures de côté',
              lastSuccess: 'Dernière réussite {{ago}}',
              neverSucceeded: "Elle n'a pas encore réussi",
            },
            oldest: {
              pushFailures: 'La plus ancienne a échoué {{ago}}',
              handoff: 'La plus ancienne a été émise {{ago}}',
              closeBacklog: 'La plus ancienne était due {{ago}}',
            },
            details: {
              pastDue: 'Le paiement est en retard',
              overdue: 'Échéance dépassée, sans paiement',
              held: "En attente d'une libération ou d'une recomposition",
              pushFailures: "L'envoi a été tenté plusieurs fois",
              handoff: 'À comptabiliser de votre côté',
              mismatches: 'Sur les 30 derniers jours',
              closeBacklog: "Aucune facture n'a encore été composée",
            },
            actions: {
              invoices: 'Factures',
              instances: 'Instances',
              settings: 'Réglages',
              connector: 'Connecteur',
            },
          },
        },
      },
      figures: {
        customers: 'Clients',
        newInPeriod_one: '{{count}} nouveau sur la période',
        newInPeriod_other: '{{count}} nouveaux sur la période',
        instances: 'Instances',
        active_one: '{{count}} active',
        active_other: '{{count}} actives',
        silent_one: '{{count}} silencieuse',
        silent_other: '{{count}} silencieuses',
        activeDefinition:
          "Active : a reporté de l'usage ou lu un droit {{window}}",
        activeDefinitionSplit:
          "Active : un report d'usage accepté {{reports}}, ou un report refusé ou une lecture de droit {{reads}}",
        atLimit: 'À leur limite',
        atLimitHelper_one: '{{count}} compteur à une limite',
        atLimitHelper_other: '{{count}} compteurs à une limite',
        nearLimitHelper_one: "{{count}} proche d'une limite",
        nearLimitHelper_other: "{{count}} proches d'une limite",
        licensesEnding: 'Licences qui se terminent',
        licensesEndingHelper_one: '{{count}} sous 30 jours',
        licensesEndingHelper_other: '{{count}} sous 30 jours',
        licensesEndingHorizon: 'sous 180 jours',
        invoiced: 'Facturé ce mois-ci',
        invoices_one: '{{count}} facture',
        invoices_other: '{{count}} factures',
        paid_one: '{{count}} payée',
        paid_other: '{{count}} payées',
        overdue_one: '{{count}} en retard',
        overdue_other: '{{count}} en retard',
        subscriptions:
          '{{active}} actifs · {{trial}} en essai · {{pastDue}} en impayé',
        usageReports: "Reports d'usage",
        refused_one: '{{count}} refusé',
        refused_other: '{{count}} refusés',
        flagEvaluations: 'Évaluations de flags',
        atLeast: 'au moins : le publieur en perd sous charge',
        flagsEnabled: '{{enabled}} flags activés sur {{total}}',
        notEvaluated_one: '{{count}} jamais évalué',
        notEvaluated_other: '{{count}} jamais évalués',
        credentials: 'Identifiants',
        tokens_one: '{{count}} token',
        tokens_other: '{{count}} tokens',
        keys_one: '{{count}} clé publiable',
        keys_other: '{{count}} clés publiables',
        tokensExpiring_one: '{{count}} expire sous 30 jours',
        tokensExpiring_other: '{{count}} expirent sous 30 jours',
        noExpiry_one: '{{count}} sans expiration',
        noExpiry_other: '{{count}} sans expiration',
      },
      fleet: {
        title: 'Vos clients',
        description:
          'Chaque instance, et où elle en est. Triées par ce qui vous demande en premier.',
        customer: 'Client',
        license: 'Licence',
        standing: 'Situation',
        usage: "L'usage qui compte",
        lastActivity: 'Dernière activité',
        noUsage: "Pas d'usage {{window}}",
        noMeter: 'Aucun droit mesuré reporté',
        never: 'Jamais {{window}}',
        of: '{{used}} sur {{max}}',
        unlimited: '{{used}} · illimité',
        viewAll: 'Toutes les instances',
        more_one: '{{count}} instance de plus',
        more_other: '{{count}} instances de plus',
        empty:
          "Pas encore d'instance. Créez un client, puis une instance sous une licence, et ce tableau se remplit de ce que Kaiten enregistre.",
      },
      toWatch: {
        title: 'Clients à surveiller',
        description:
          "Les clients où il y a quelque chose à faire ou à regarder, les plus urgents d'abord.",
        viewAll: 'À surveiller',
        more_one: '{{count}} autre client à surveiller',
        more_other: '{{count}} autres clients à surveiller',
        empty: 'Rien à signaler chez vos clients.',
        unknown: 'Aucun signal connu chez vos clients.',
      },
      licenseMix: {
        title: 'Qui tourne sur quoi',
        description:
          'Instances par famille de licences et par version. Une famille sert sa version par défaut.',
        default: 'par défaut',
        published: 'publiée',
        archived: 'archivée',
        draft: 'brouillon',
        instances_one: '{{count}} instance',
        instances_other: '{{count}} instances',
        viewAll: 'Licences',
        empty: 'Pas encore de licence.',
      },
      comingUp: {
        title: 'À venir',
        description:
          'Les licences qui se terminent dans les 180 prochains jours.',
        ends: 'se termine {{when}}',
        noSubscription: "Pas d'abonnement",
        renews: 'Se renouvelle',
        trial: 'Essai',
        pastDue: 'Impayé',
        canceled: 'Résilié',
        incomplete: 'Incomplet',
        endsAtPeriodEnd: 'Se termine',
        other: '{{status}}',
        more_one: '{{count}} de plus sous 180 jours',
        more_other: '{{count}} de plus sous 180 jours',
        empty: 'Aucune licence ne se termine sous 180 jours.',
      },
      billing: {
        title: 'Ce mois-ci',
        description:
          'Ce que Kaiten a composé depuis le début du mois, et les abonnements derrière.',
        invoiced: '{{amount}} facturés',
        invoices:
          '{{count}} factures · {{paid}} payées · {{overdue}} en retard',
        nothingInvoiced: 'Rien de facturé ce mois-ci.',
        subscriptions: 'Abonnements',
        viewAll: 'Factures',
      },
      invoicesToHandle: {
        title: 'Factures à traiter',
        description:
          'En retard, retenues ou refusées par le fournisseur de paiement. Celles qui attendent depuis le plus longtemps en premier.',
        due: 'échéance le {{date}}',
        issued: 'émise le {{date}}',
        composed: 'composée le {{date}}',
        more_one: '{{count}} autre, depuis les lignes ci-dessus',
        more_other: '{{count}} autres, depuis les lignes ci-dessus',
        empty: "Aucune facture n'est en retard, retenue ou refusée.",
      },
      trials: {
        title: 'Essais qui se terminent',
        description:
          "Les instances en essai, celles qui se terminent le plus tôt d'abord.",
        stops: 'Ne continuera pas',
        more_one: '{{count}} autre en essai',
        more_other: '{{count}} autres en essai',
        empty: 'Aucun essai en cours.',
        unavailable: "Les abonnements n'ont pas pu être lus.",
      },
      usage: {
        title: "Reports d'usage par jour",
        description:
          "Acceptés et refusés {{window}}. Un report refusé dépasse la dotation : rien n'est écrit.",
        accepted: 'Acceptés',
        refused: 'Refusés',
        byInstance: 'Par instance',
        lastReport: 'Dernier report',
        never: 'jamais',
        silent: 'silencieuse',
        more_one: '{{count}} instance de plus',
        more_other: '{{count}} instances de plus',
        empty:
          "Aucun report d'usage {{window}}. Envoyez-en un avec un SDK ou le quickstart, et le graphique le dessine.",
      },
      flags: {
        title: 'Flags évalués',
        description:
          "Évaluations par flag {{window}}, au moins : le publieur en perd sous charge. Un flag que personne n'évalue est un flag à retirer.",
        never: 'jamais',
        retire: 'À retirer ?',
        disabled: 'désactivé',
        viewAll: 'Feature flags',
        empty: 'Pas encore de feature flag.',
      },
      flagsToReview: {
        title: 'Flags à revoir',
        description:
          "Les flags où il reste quelque chose à nettoyer ou à corriger, les plus pressants d'abord.",
        more_one: '{{count}} autre à revoir',
        more_other: '{{count}} autres à revoir',
        empty: 'Rien à nettoyer ni à corriger.',
      },
      rollouts: {
        title: 'Rollouts',
        description: 'Les rollouts par date en cours, puis ceux à venir.',
        viewAll: 'Calendrier des rollouts',
        more_one: '{{count}} autre rollout',
        more_other: '{{count}} autres rollouts',
        empty: "Aucun rollout par date n'est en cours ni prévu.",
      },
      zones: {
        title: 'Ce qui tourne où',
        description:
          'Le dernier déploiement de chaque zone, depuis le journal des déploiements.',
        zone: 'Zone',
        release: 'Release',
        deployed: 'Déployée',
        instances: 'Instances',
        latest: 'dernière',
        behind_one: '{{count}} release de retard',
        behind_other: '{{count}} releases de retard',
        nothingDeployed: 'Rien de déployé',
        by: 'par {{who}}',
        viewAll: 'Releases',
        empty: 'Pas encore de zone de déploiement.',
      },
      integrations: {
        title: 'Intégrations',
        description: 'Qui parle à Kaiten, et si cela fonctionne toujours.',
        serviceAccounts: 'Comptes de service',
        serviceAccountsDetail:
          '{{accounts}} comptes · {{tokens}} tokens actifs · {{noExpiry}} sans expiration',
        publishableKeys: 'Clés publiables',
        lastUsed: 'utilisée {{when}}',
        neverUsed: 'jamais utilisée',
        connectors: 'Connecteurs',
        activated: 'Activé',
        off: 'Inactif',
        expiring_one: '{{count}} token expire sous 30 jours',
        expiring_other: '{{count}} tokens expirent sous 30 jours',
        healthy: 'Sain',
        viewAll: 'Intégrations',
      },
      changes: {
        title: 'Changements récents',
        customersDescription:
          'Clients, exceptions, codes promo et abonnements.',
        offerDescription: 'Licences, droits, flags, add-ons et codes promo.',
        integrationDescription: 'Instances, releases, flags et tokens.',
        billingDescription: 'Factures, paiements et abonnements.',
        empty: 'Aucun changement enregistré pour le moment.',
        unavailable: "La piste d'audit n'a pas pu être lue.",
        system: 'Kaiten',
        viewAll: "Piste d'audit",
      },
      empty: {
        title: 'Rien ici pour le moment',
        description:
          "Créez un client et une instance, ou envoyez un premier report d'usage : le tableau de bord se remplit de ce que Kaiten enregistre.",
      },
    },
    Customers: {
      title: 'Clients',
      subtitle: 'Clients finaux et leurs instances',
      Tabs: {
        customers: 'Clients',
        instances: 'Instances',
        checkoutSessions: 'Checkouts',
        hosts: 'Hôtes',
      },
      Views: {
        label: 'Affichage des clients',
        table: 'Tableau',
        watch: 'À surveiller',
      },
      CheckoutSessions: {
        title: 'Checkouts',
        subtitle:
          'Checkouts anonymes démarrés depuis vos clés publiables, et les clients qu’ils ont créés',
        loading: 'Chargement des checkouts',
        noRecord: 'Non créé',
        expiredRemains: 'Reste après l’expiration',
        expiredNote:
          'Ce checkout a expiré après la création de son client et de son instance. Tous deux restent en place : l’instance est sur la version de repli de la licence, avec un abonnement annulé, et c’est à vous de les supprimer.',
        Status: {
          OPEN: 'Ouvert',
          AWAITING_PAYMENT: 'En attente de paiement',
          COMPLETED: 'Terminé',
          ABANDONED: 'Abandonné',
          EXPIRED: 'Expiré',
        },
        Columns: {
          status: 'Statut',
          email: 'E-mail',
          license: 'Licence',
          dueToday: 'Dû aujourd’hui',
          key: 'Clé publiable',
          customer: 'Client',
          instance: 'Instance',
          created: 'Créé',
          expires: 'Expire',
        },
        Filters: {
          search: 'Recherche',
          searchPlaceholder:
            'Rechercher par e-mail, référence, licence, client ou clé…',
          status: 'Statut',
          period: 'Période',
          email: 'E-mail',
          emailPlaceholder: 'Adresse e-mail',
          clientReference: 'Référence client',
          clientReferencePlaceholder: 'Votre référence',
          clear: 'Effacer les filtres',
        },
        Empty: {
          title: 'Aucun checkout pour l’instant',
          description:
            'Un checkout apparaît ici quand un visiteur en démarre un depuis une page qui envoie une clé publiable autorisée à ouvrir le checkout anonyme.',
          filteredTitle: 'Aucun checkout ne correspond',
          filteredDescription:
            'Modifiez ou effacez les filtres pour en voir davantage.',
        },
        Drawer: {
          title: 'Checkout',
          loading: 'Chargement du checkout',
          gone: 'Ce checkout n’existe plus : l’API supprime un checkout 90 jours après sa clôture.',
          email: 'E-mail',
          clientReference: 'Référence client',
          license: 'Licence',
          period: 'Période',
          price: 'Prix',
          addOns: 'Add-ons',
          addOn: '{{slug}} × {{quantity}}',
          key: 'Clé publiable',
          trial: 'Essai',
          trialEnds: 'Se termine le {{date}}',
          noTrial: 'Pas d’essai',
          trialAlreadyConsumed:
            'Cet e-mail a déjà eu l’essai de cette formule : le checkout facture donc la première période.',
          customer: 'Client créé',
          instance: 'Instance créée',
          created: 'Créé le',
          expires: 'Expire le',
          completed: 'Terminé le',
          closed: 'Clôturé le',
          dueToday: 'Dû aujourd’hui',
          DueToday: {
            noLines: 'Rien n’est dû aujourd’hui.',
            subtotal: 'Sous-total',
            discount: 'Remise',
            total: 'Total',
          },
        },
      },
      Table: {
        Columns: {
          name: 'Nom',
          externalId: 'ID Externe',
          domain: 'Domaine',
          crmSync: 'Synchro CRM',
          instances: 'Instances',
          customerName: 'Nom du client',
          licenseType: 'Type de license',
          features: 'Fonctionnalités',
          host: 'Hôte',
          plan: 'Plan',
        },
        warningDelete:
          "Certaines instances sont toujours associées à ce client.\nVous devez d'abord mettre à jour leur client pour vous assurer qu'aucune instance reste liée au client actuel",
        instanceCount_one: '{{count}} instance',
        instanceCount_other: '{{count}} instances',
        Dialogs: {
          instancesTitle: 'Instances pour ce client',
          instancesDescription: 'Déploiements actifs liés à ce client.',
          Columns: {
            instance: 'Instance',
            licenseType: 'Type de licence',
          },
        },
      },
      Detail: {
        figures: {
          instances: 'Instances',
          nearestTerm: 'Fin de terme la plus proche',
          noDate: 'Aucune date',
          trialNext: 'Prochaine fin le {{date}}',
          trialEnded: 'Terminée le {{date}}',
        },
        editName: 'Modifier le nom',
        inlineEdit: {
          editExternalId: "Modifier l'identifiant externe",
          editDomain: 'Modifier le domaine',
          editBillingEmail: "Modifier l'e-mail de facturation",
        },
        customerDetails: {
          title: 'Détails du client',
          description: 'Nom, lien CRM et dates d’audit.',
          fields: {
            name: 'Nom',
            externalId: 'ID externe',
            domain: 'Domaine',
            billingEmail: 'E-mail de facturation',
            createdAt: 'Créé le',
            updatedAt: 'Mis à jour le',
          },
          by: 'par',
          billingEmailNone: 'Non renseigné',
        },
        paymentMethod: {
          title: 'Moyen de paiement',
          description:
            'La carte que Stripe prélève pour les contrats de ce client qui encaissent automatiquement. Kaiten en garde la marque, les quatre derniers chiffres et l’expiration, jamais le numéro.',
          loading: 'Chargement du moyen de paiement',
          add: 'Ajouter un moyen de paiement',
          replace: 'Remplacer',
          portal: 'Gérer dans Stripe',
          remove: 'Retirer',
          openInStripe: 'Ouvrir le client dans Stripe',
          setupFailed:
            'Le moyen de paiement n’a pas été enregistré. Si le client a terminé sur la page de Stripe, vérifiez à nouveau ; sinon, recommencez avec le bouton ci-dessus.',
          checkAgain: 'Vérifier à nouveau',
          None: {
            title: 'Aucun moyen de paiement enregistré',
            description:
              'Sans lui, aucun contrat de ce client ne peut être prélevé automatiquement. Un contrat qui envoie la facture n’en a pas besoin.',
          },
          Card: {
            brandAndLast4: '{{brand}} se terminant par {{last4}}',
            last4Only: 'Carte se terminant par {{last4}}',
            expires: 'Expire le {{month}}/{{year}}',
          },
          Status: {
            active: 'Active',
            expiresSoon: 'Expire bientôt',
            expired: 'Expirée',
            failed: 'Dernier prélèvement refusé',
          },
          Unusable: {
            expired:
              'Cette carte a expiré. Stripe ne peut pas la prélever : enregistrez-en une autre.',
            failed:
              'Un prélèvement a indiqué que cette carte ne peut plus servir. Enregistrez-en une autre.',
          },
          Currency: {
            title: 'Devise du moyen de paiement',
            description:
              'Ce client n’a aucun abonnement en cours dont reprendre la devise : indiquez la devise dans laquelle le moyen de paiement est configuré.',
            label: 'Devise',
            hint: 'Le moyen de paiement est configuré dans cette devise, et prélevé pour les contrats facturés dans celle-ci.',
            placeholder: 'Choisissez une devise',
            search: 'Rechercher une devise',
            confirm: 'Continuer vers Stripe',
            Errors: {
              currency: 'Choisissez l’une des devises de la liste',
            },
          },
          Remove: {
            title: 'Retirer le moyen de paiement ?',
            description:
              'Stripe ne pourra plus prélever ce client. Un contrat qui envoie la facture n’est pas concerné.',
            confirm: 'Retirer',
            inUse:
              'Passez les contrats de ce client qui sont prélevés automatiquement à l’envoi de la facture, dans l’onglet Facturation de leur instance, puis retirez le moyen de paiement.',
          },
          Toasts: {
            saved: 'Moyen de paiement enregistré',
            removed: 'Moyen de paiement retiré',
          },
        },
        Billing: {
          Invoices: {
            description:
              'Les factures de toutes les instances de ce client, de la plus récente à la plus ancienne.',
            empty: 'Aucune instance de ce client n’a encore été facturée.',
          },
        },
        instances: {
          title: 'Instances',
          description: 'Déploiements de ce client.',
          empty: 'Aucune instance trouvée pour ce client.',
          columns: {
            name: 'Nom',
            license: 'Licence',
            type: 'Type',
            status: 'Statut',
            billing: 'Facturation',
            lifecycle: 'Cycle de vie',
            start: 'Début',
            end: 'Fin',
          },
        },
      },
      Mutation: {
        titleNew: 'Nouveau Client',
        titleUpdate: 'Modifier le Client',
        deleteSuccess: 'Client supprimé avec succès',
        Form: {
          Labels: {
            name: 'Nom',
            customId: 'ID externe',
            domain: 'Domaine',
            slug: 'Slug',
            billingEmail: 'E-mail de facturation',
          },
          Placeholders: {
            name: 'Acme Inc.',
            customId: 'ID HubSpot',
            domain: 'acme.com',
            slug: 'acme-inc',
            billingEmail: 'facturation@acme.com',
          },
          Descriptions: {
            name: "L'entreprise ou l'organisation, telle que votre équipe la connaît.",
            customId:
              "Relie ce client à sa fiche dans vos propres systèmes, comme Salesforce ou HubSpot. Il n'a pas besoin d'être unique.",
            domain:
              'Domaine principal du client (ex: acme.com). Optionnel, utilisé notamment par les intégrations CRM.',
            slug: 'Généré automatiquement — modifiable.',
            slugLocked:
              'Défini à la création du client, il ne peut plus changer.',
            billingEmail:
              'L’adresse que portent les factures de ce client, pour votre comptabilité. Facultatif : videz le champ pour la retirer.',
          },
          Errors: {
            name: 'Le nom est requis',
            domain:
              'Le domaine doit être un nom de domaine valide (ex: acme.com)',
            billingEmail:
              'Saisissez une adresse e-mail valide, par exemple facturation@acme.com',
            billingEmailTooLong:
              'L’adresse e-mail est trop longue (254 caractères au plus)',
            slugShadowed:
              'Ce slug est l’adresse d’une page de la console. Choisissez-en un autre.',
          },
          createSuccess: 'Client créé avec succès',
          updateSuccess: 'Client mis à jour avec succès',
          createButton: 'Créer le Client',
          updateButton: 'Mettre à jour le Client',
        },
      },
      Watch: {
        level: {
          act: 'À traiter',
          look: 'À regarder',
          calm: 'Rien à signaler',
          unknown: 'Aucun signal connu',
        },
        counts: {
          label: 'Clients par niveau',
          scope:
            "Ces compteurs portent sur tous les clients, quelle que soit la recherche. Appuyer sur l'un réduit le tableau à ses clients.",
          act_one: 'Client à traiter',
          act_other: 'Clients à traiter',
          look_one: 'Client à regarder',
          look_other: 'Clients à regarder',
          calm_one: 'Client sans signal',
          calm_other: 'Clients sans signal',
          unknown_one: 'Client sans signal connu',
          unknown_other: 'Clients sans signal connu',
        },
        columns: {
          customer: 'Client',
          level: 'Niveau',
          signals: 'Signaux',
          status: 'Pire statut',
          standing: 'Situation la plus grave',
          term: 'Fin de terme la plus proche',
          activity: 'Dernière activité',
        },
        instances_one: '{{count}} instance',
        instances_other: '{{count}} instances',
        instancesOf: 'Instances de {{name}}',
        signal: {
          incident: 'Incident',
          atLimit: 'À la limite',
          pastDue: 'Impayé',
          termExpired: 'Terme échu',
          degraded: 'Dégradée',
          watch: 'À surveiller',
          silent: 'Silencieuse',
          termSoon: 'Terme sous 30 jours',
          trial: 'Essai en cours',
          archivedVersion: 'Version archivée',
          noZone: 'Sans zone',
        },
        empty: 'Aucun client avec une instance pour le moment.',
      },
      Instances: {
        title: 'Instances',
        subtitle: 'Instances déployées sur tous les clients',
        confirmDeleteTitle: 'Supprimer cette instance ?',
        confirmDeleteDescription:
          'Cette action supprimera définitivement {{name}} ainsi que toutes les données associées — historique d’utilisation, métriques rapportées et liens d’intégration. Cette action est irréversible.',
        Signals: {
          label: 'Instances à suivre',
          scope:
            "Ces compteurs portent sur toutes les instances de l'organisation, quels que soient les autres filtres de la liste : un compteur peut donc dépasser le nombre de lignes affichées. Appuyer sur l'un réduit la liste à ses instances.",
          filters: {
            term: 'Fin de terme',
            trial: 'Essai en cours',
            pastDue: 'Impayé',
            standing: 'Situation',
          },
          termFacets: {
            expired: 'Échu',
            soon: 'Sous 30 jours',
            later: 'Plus tard',
            open: 'Sans date de fin',
          },
        },
        Table: {
          Columns: {
            name: 'Nom',
            description: 'Description',
            customer: 'Client',
            crmSync: 'Synchro CRM',
            license: 'Licence',
            status: 'Statut',
            billing: 'Facturation',
            lifecycleStage: 'Cycle de vie',
            term: 'Fin de terme',
            trialEnd: 'Fin d’essai',
            nextDue: 'Prochaine échéance',
            standing: 'Situation',
            lastActivity: 'Dernière activité',
            metadata: 'Métadonnées',
            extraMetadata: 'Métadonnées hors schema',
            customerName: 'Nom du client',
            licenseType: 'Type de licence',
            features: 'Fonctionnalités',
            host: 'Hôte',
            plan: 'Plan',
          },
          Dialogs: {
            metadataTitle: "Métadonnées de l'instance",
            metadataDescription:
              "Métadonnées opérationnelles renvoyées par le contrat de l'API instance.",
            metadataTrigger: "Ouvrir les métadonnées de l'instance",
            extraMetadataTitle: 'Métadonnées hors schema',
            extraMetadataDescription:
              'Valeurs reportées sur cette instance qui ne sont couvertes par aucun schema de metadata field actif.',
            extraMetadataTrigger: 'Ouvrir les métadonnées hors schema',
          },
        },
        Mutation: {
          titleNew: 'Nouvelle Instance',
          deleteSuccess: 'Instance supprimée avec succès',
          Form: {
            mainTitle: 'Informations principales',
            licenseTitle: 'Licence',
            Labels: {
              name: 'Nom',
              description: 'Description',
              customerId: 'Nom du client',
              slug: 'Slug',
              licenseId: 'Licence',
              licenseKey: 'Version de la licence',
              licenseDate: 'Date de licence',
              deploymentZoneId: 'Zone de déploiement',
            },
            Placeholders: {
              name: 'Acme Production',
              description: 'Instance de production Acme Inc.',
              customerId: 'Sélectionner un client',
              customerIdSearch: 'Rechercher un client',
              slug: 'acme-production',
              licenseId: 'Sélectionner une licence',
              licenseKey: 'Sélectionner une version',
              deploymentZoneId: 'Sélectionner une zone de déploiement',
              deploymentZoneIdSearch: 'Rechercher une zone de déploiement',
              noDeploymentZone: 'Aucune zone de déploiement',
            },
            Descriptions: {
              name: 'Distingue ce déploiement, par exemple par son environnement.',
              customerId: 'Le client auquel appartient cette instance.',
              slug: 'Généré automatiquement — modifiable.',
              licenseId:
                'La version de licence qui fixe les droits de cette instance. Les versions archivées ne sont plus proposées.',
              licenseKey: "La version de cette licence qu'utilise l'instance.",
              licenseDate: "Date d'expiration de la licence",
              deploymentZoneId:
                'Optionnel. Laissez vide pour créer l’instance sans zone et la déployer plus tard.',
            },
            LicenseOptions: {
              label: '{{name}} v{{version}}',
              draft: '{{label}} (brouillon)',
              archived: '{{label}} (archivée)',
            },
            Steps: {
              instanceInformations: "Informations de l'instance",
              chooseLicense: 'Choisir la licence',
              deployment: 'Déploiement',
              metadata: 'Métadonnées',
            },
            Recovery: {
              finish: "Ouvrir l'instance",
            },
            createButton: "Créer l'Instance",
            createSuccess: 'Instance créée avec succès',
            updateSuccess: 'Instance mise à jour avec succès',
            updateError: "Erreur lors de la mise à jour de l'instance",
          },
        },
        Deployment: {
          deployAction: 'Déployer',
          migrateAction: 'Migrer',
          deployTitle: 'Déployer {{name}}',
          migrateTitle: 'Migrer {{name}}',
          deployDescription:
            'Cette instance n’a pas encore de zone de déploiement. Choisissez celle sur laquelle elle doit tourner.',
          migrateDescription:
            'Déplacez cette instance vers une autre zone de déploiement. Elle reprendra la release déployée sur la zone cible.',
          currentZone: 'Zone de déploiement actuelle',
          targetZone: 'Zone de déploiement',
          targetZonePlaceholder: 'Sélectionner une zone de déploiement',
          noZoneAvailable: 'Aucune autre zone de déploiement n’est disponible.',
          deploySuccess: 'Instance déployée avec succès',
          migrateSuccess: 'Instance migrée avec succès',
        },
        Detail: {
          editName: 'Modifier le nom',
          inlineEdit: {
            nameTooShort: 'Utilisez au moins 3 caractères.',
            descriptionInvalid: 'Cette description est trop longue.',
            editDescription: 'Modifier la description',
            addDescription: 'Ajouter une description',
            descriptionPlaceholder: 'À quoi sert cette instance ?',
            editCustomer: 'Changer de client',
            editLifecycleStage: "Changer l'étape du cycle de vie",
            editLicense: 'Changer de licence',
            searchLicense: 'Rechercher une licence',
            licenseChangeHint:
              "L'instance reçoit aussitôt les droits de la nouvelle licence.",
            editLicensePeriod: 'Modifier la période de licence',
            licenseStart: 'Début',
            licenseEnd: 'Fin',
            editMetadataField: 'Modifier : {{field}}',
            editMetadata: 'Modifier les métadonnées',
            metadataSaved: 'Métadonnées enregistrées',
          },
          Billing: {
            loading: 'Chargement de la facturation',
            NotSubscribed: {
              title: 'Non abonnée',
              description:
                'Aucun abonnement ne facture encore cette instance. Souscrivez-la à un prix de sa licence pour commencer à facturer.',
            },
            Subscribe: {
              title: 'Souscrire',
              open: 'Souscrire',
              dialogTitle: 'Souscrire un abonnement pour {{name}}',
              description:
                'Rattachez cette instance à un prix de sa licence et commencez à la facturer. Les factures sont enregistrées ici puis transmises à votre propre système.',
              confirm: 'Souscrire',
              provider: 'Fournisseur de paiement',
              providerHint:
                'Les factures sont enregistrées ici puis transmises à votre ERP. Rien n’est encaissé auprès du client.',
              basePrice: 'Prix de base',
              basePriceHint:
                'Le forfait auquel cet abonnement est rattaché. Seuls les forfaits actifs de la version de licence sont proposés.',
              priceOption: '{{label}} · {{price}} · {{timing}}',
              daysUntilDue: 'Délai de paiement (jours)',
              daysUntilDueHint:
                'Nombre de jours entre l’émission d’une facture et son échéance. Laissez vide pour appliquer le délai de votre organisation.',
              daysUntilDuePlaceholder: 'Défaut de l’organisation : {{days}}',
              daysUntilDuePlaceholderUnknown: 'Défaut de l’organisation',
              trialDays: 'Essai (jours)',
              trialDaysHint:
                'Rien n’est facturé pendant l’essai, et son usage n’est jamais facturé. La première facture est émise à sa fin ; 0 démarre la facturation tout de suite. La licence peut porter un défaut.',
              trialDaysArrears:
                'Un essai n’est pas proposé sur une offre facturée à terme échu : l’abonnement démarre sans essai.',
              startAt: 'Début de la facturation (UTC)',
              startAtHint:
                'Laissez vide pour démarrer maintenant. Un contrat commencé plus tôt peut démarrer jusqu’à une période de facturation en arrière, jamais dans le futur.',
              licenseNotPublished:
                'Cette instance utilise {{name}} v{{version}} ({{state}}). Seule une version de licence publiée peut faire l’objet d’un abonnement.',
              licenseNotPublishedDialog:
                '{{name}} v{{version}} n’est pas publiée, et seule une version de licence publiée peut faire l’objet d’un abonnement. Passez d’abord l’instance sur une version publiée.',
              noBasePrice:
                '{{name}} v{{version}} n’a aucun forfait actif auquel souscrire. Ajoutez-en un sur la licence d’abord.',
              Summary: {
                trial:
                  'Aucune facture maintenant. La première facture est émise à la fin de l’essai, le {{date}}.',
                now: 'La première facture est émise dès le démarrage de l’abonnement.',
                arrears:
                  'Rien n’est facturé avant la clôture de la première période : la première facture est émise le {{date}}.',
                arrearsDue:
                  'La première période s’est déjà close le {{date}} : sa facture est émise peu après le démarrage de l’abonnement.',
              },
              Started: {
                title: 'Abonnement démarré',
                trial:
                  'L’essai dure jusqu’au {{date}}, et la première facture est émise alors.',
                period: 'Période en cours :',
                activation: 'Facture d’activation :',
                viewInvoice: 'Voir la facture',
                noActivation:
                  'Rien n’est encore facturé : la première facture est émise le {{date}}.',
              },
              Addons: {
                title: 'Add-ons',
                description:
                  'Facultatif. Elles sont attachées au démarrage de l’abonnement et facturées dès sa première facture. Si l’une ne peut pas l’être, l’abonnement ne démarre pas.',
                maxQuantity_one: 'Jusqu’à {{count}} unité',
                maxQuantity_other: 'Jusqu’à {{count}} unités',
              },
              UnavailableSelections: {
                description:
                  'Certains choix sont actuellement indisponibles. Ils n’ont pas été supprimés. Retirez-les pour vous abonner sans eux.',
                clear: 'Retirer les choix indisponibles',
                addon_one: '{{slug}} — {{count}} unité',
                addon_other: '{{slug}} — {{count}} unités',
              },
              BillingEmail: {
                title: '{{customer}} n’a pas d’e-mail de facturation',
                description:
                  'Les factures portent cette adresse pour votre comptabilité. Renseignez-la maintenant, ou plus tard depuis la page du client.',
                label: 'E-mail de facturation',
                placeholder: 'facturation@exemple.fr',
                save: 'Enregistrer l’e-mail',
                saved: 'E-mail de facturation enregistré',
              },
              Errors: {
                addOns:
                  'Saisissez un nombre entier d’unités pour chaque add-on, dans la limite qu’il autorise',
                basePrice: 'Choisissez un prix de base',
                daysUntilDue: 'Saisissez un nombre entier de jours, de 0 à 365',
                trialDays: 'Saisissez un nombre entier de jours, de 0 à 365',
                startAt: 'Saisissez une date et une heure valides',
                startAtFuture:
                  'La facturation ne peut pas démarrer dans le futur',
                startAtTooEarly:
                  'La facturation ne peut pas démarrer plus d’une période de facturation en arrière',
                startAtBeforeCancellation:
                  'La facturation ne peut pas démarrer avant l’annulation de l’abonnement précédent',
              },
              Voucher: {
                label: 'Code promo',
                placeholder: 'Collez le code',
                hint: 'Facultatif. Le code est utilisé avec l’abonnement ; s’il ne peut pas l’être, l’abonnement n’est pas démarré. Vous pouvez le vérifier avant, pour le prix choisi.',
                check: 'Vérifier le code',
                validNote:
                  'Il peut être utilisé avec cet abonnement, sur le prix choisi. L’abonnement le vérifie de nouveau quand il démarre.',
              },
            },
            Subscription: {
              title: 'Abonnement',
              description: 'La façon dont cette instance est facturée.',
              descriptionEnded:
                'Cet abonnement est terminé. Souscrivez à nouveau pour reprendre la facturation de l’instance.',
              fields: {
                status: 'Statut',
                pastDueSince: 'En retard depuis',
                provider: 'Fournisseur',
                collection: 'Encaissement',
                terms: 'Délai de paiement',
                basePrice: 'Prix de base',
                currentPeriod: 'Période en cours',
                canceledAt: 'Annulé le',
                cancellationReason: 'Motif',
                nextBoundary: 'Prochaine échéance',
                endsAt: 'Se termine le',
                trialEndsAt: 'Fin de l’essai',
                firstInvoice: 'Première facture',
                pendingLicense: 'Passe à',
                startedAt: 'Démarré le',
              },
              incompleteExpiry: 'Expire le {{date}}',
              pendingLicenseHint:
                'La version de licence que prend l’instance une fois le paiement fait.',
              collectionMethod: {
                CHARGE_AUTOMATICALLY: 'Prélevé automatiquement',
                SEND_INVOICE: 'Facture envoyée au client',
              },
              termsSource: {
                contract: 'Ce contrat',
                organization: 'Défaut de l’organisation',
              },
              daysUntilDue_one: 'Payable sous {{count}} jour',
              daysUntilDue_other: 'Payable sous {{count}} jours',
              priceLine: '{{price}} · {{timing}}',
              nextBoundaryHint:
                'La période se termine alors et sa facture est composée.',
              endsAtHint:
                'L’abonnement prend fin alors, après sa facture finale.',
            },
            Upcoming: {
              title: 'Prochaine facture',
              description:
                'Ce que la prochaine échéance émettra, composé d’après l’usage à ce jour. Rien n’est enregistré ni facturé.',
              loading: 'Chargement de la prochaine facture',
              view: 'Voir les lignes',
              kind: 'Type',
              issuedAt: 'Émise le',
              period: 'Période de service',
              lines: 'Lignes',
              lineCount_one: '{{count}} ligne',
              lineCount_other: '{{count}} lignes',
              total: 'Total',
              asOf: 'Composée {{date}} d’après l’usage à ce jour.',
              dialogTitle: 'Prochaine facture',
              dialogDescription:
                'La facture que la prochaine échéance émettrait. C’est un aperçu : rien n’est enregistré, envoyé ni facturé.',
              WouldHold: {
                title: 'Cette facture serait bloquée',
                description:
                  'Le journal d’usage de ces compteurs échoue à un contrôle, et la facturation n’émet pas une facture dont elle ne peut pas répondre :',
                item: '{{entitlement}} : {{reason}}.',
                unknownEntitlement: 'Un droit',
                history: 'Voir son historique d’usage',
              },
              OutsideRetention: {
                title:
                  'Pas d’aperçu : l’historique d’usage ne couvre plus cette période',
                explanation:
                  'La prochaine facture facture l’usage depuis le début de cette période de facturation, et les rapports de ses premiers jours sont plus anciens que l’usage que votre organisation conserve. Kaiten ne peut pas les valoriser pour afficher la facture ici.',
                keptFor_one:
                  'Votre organisation conserve l’usage pendant {{count}} mois.',
                keptFor_other:
                  'Votre organisation conserve l’usage pendant {{count}} mois.',
                invoiceUnaffected:
                  'La facture elle-même n’est pas touchée : elle est composée à la clôture de la période, d’après l’usage enregistré.',
              },
            },
            Invoices: {
              description:
                'Toutes les factures de cette instance, sur l’ensemble des périodes où elle a été abonnée, de la plus récente à la plus ancienne.',
              empty: 'Aucune facture n’a encore été émise pour cette instance.',
            },
            Reactivate: {
              action: 'Réactiver',
              success: 'L’annulation a été retirée',
              subscribeAgain: 'Souscrire de nouveau',
            },
            Notices: {
              Incomplete: {
                title: 'En attente de paiement jusqu’au {{date}}',
                titleNoExpiry: 'En attente du premier paiement',
                left_one:
                  'Il reste {{count}} heure pour payer la facture d’activation. Sans paiement d’ici là, l’abonnement est annulé et l’instance garde sa licence.',
                left_other:
                  'Il reste {{count}} heures pour payer la facture d’activation. Sans paiement d’ici là, l’abonnement est annulé et l’instance garde sa licence.',
                lapsing:
                  'Le délai de paiement est écoulé : le prochain passage du cycle de facturation annule l’abonnement, et l’instance garde sa licence.',
                noExpiry:
                  'Si la facture d’activation n’est pas payée à temps, l’abonnement est annulé et l’instance garde sa licence.',
                leftFree_one:
                  'Il reste {{count}} heure pour payer la facture d’activation. Si elle n’est pas payée d’ici là, le checkout expire et l’abonnement gratuit continue comme avant.',
                leftFree_other:
                  'Il reste {{count}} heures pour payer la facture d’activation. Si elle n’est pas payée d’ici là, le checkout expire et l’abonnement gratuit continue comme avant.',
                lapsingFree:
                  'Le délai pour payer est écoulé : le prochain passage du cycle de facturation abandonne le checkout, et l’abonnement gratuit continue comme avant.',
                noExpiryFree:
                  'Si la facture d’activation n’est pas payée à temps, le checkout expire et l’abonnement gratuit continue comme avant.',
                pending:
                  'Une fois la facture payée, l’instance passe à {{license}}. D’ici là elle garde sa licence, ses add-ons et ses codes promo actuels : rien de ce que le checkout a vendu ne s’applique.',
                pendingUnknown:
                  'Tant qu’il n’est pas payé, rien de ce que le checkout a vendu ne s’applique : l’instance garde sa licence, ses add-ons et ses codes promo.',
                vendor:
                  'Les add-ons et les changements de plan attendent que la facture soit payée. Vous pouvez annuler le checkout à tout moment : il prend fin aussitôt, la facture est annulée et ce qu’il avait vendu est abandonné.',
                invoice: 'Voir la facture d’activation',
                hosted: 'Ouvrir la facture hébergée',
              },
              Trial: {
                title: 'Essai jusqu’au {{date}}',
                description_one:
                  'Il reste {{count}} jour. Rien n’est facturé pendant l’essai, et son usage n’est jamais facturé.',
                description_other:
                  'Il reste {{count}} jours. Rien n’est facturé pendant l’essai, et son usage n’est jamais facturé.',
                firstInvoice: 'La première facture est émise le {{date}}.',
              },
              PastDue: {
                title_one:
                  'En retard de paiement depuis le {{date}} ({{count}} jour)',
                title_other:
                  'En retard de paiement depuis le {{date}} ({{count}} jours)',
                titleUnknown: 'En retard de paiement',
                invoice:
                  'La facture de type {{kind}} pour {{period}} est impayée depuis son échéance du {{due}}.',
                invoiceUnknown:
                  'Une facture de cet abonnement est impayée après son échéance.',
                viewInvoice: 'Voir la facture',
                accessUnchanged:
                  'L’accès est inchangé : Kaiten ne restreint pas un client qui a une facture impayée dans cette version.',
              },
              Cancellation: {
                title: 'Prend fin le {{date}}',
                description:
                  'La période est payée, rien ne change donc d’ici là. À cette échéance, une facture finale facture ce qui a été utilisé à terme échu, éventuellement rien, et l’abonnement s’arrête. Vous pouvez retirer l’annulation jusque-là.',
                reason: 'Motif : {{reason}}',
              },
              ScheduledChange: {
                title: 'Passe à {{plan}} ({{amount}}) le {{date}}',
                description:
                  'Rien n’est proratisé : la facture de ce jour facture ce que l’offre actuelle doit à terme échu et la première période de la nouvelle offre à terme à échoir.',
              },
            },
            Cancel: {
              title: 'Annuler',
              open: 'Annuler l’abonnement',
              dialogTitle: 'Annuler l’abonnement de {{name}}',
              dialogDescription:
                'Met fin à la facturation de cette instance. Rien d’autre ne change, sauf si vous le choisissez ci-dessous.',
              confirm: 'Annuler l’abonnement',
              confirmTrial: 'Terminer l’essai',
              confirmIncomplete: 'Annuler le checkout',
              keep: 'Garder l’abonnement',
              keepTrial: 'Garder l’essai',
              keepIncomplete: 'Garder le checkout',
              notSubscribed: 'Cette instance n’a pas d’abonnement à annuler.',
              alreadyCanceled: 'Cet abonnement est déjà annulé.',
              Fields: {
                mode: 'Quand',
                reason: 'Motif',
                reasonPlaceholder:
                  'Pourquoi l’abonnement prend-il fin ? (facultatif)',
                reasonCounter: '{{count}}/{{max}} caractères',
              },
              Mode: {
                AT_PERIOD_END: 'À la fin de la période : {{date}}',
                IMMEDIATE: 'Immédiatement',
              },
              Explain: {
                scheduled: {
                  title: 'L’abonnement prend fin le {{date}}',
                  already:
                    'Il est déjà programmé pour se terminer à cette date : confirmer de nouveau ne change rien. Choisissez Immédiatement pour y mettre fin maintenant.',
                  paid: 'La période est payée : l’accès et les droits ne changent pas avant le {{date}}.',
                  invoice:
                    'À cette échéance, une facture finale facture ce qui a été utilisé à terme échu, éventuellement rien, et aucune nouvelle période ne commence.',
                  undo: 'Vous pouvez réactiver l’abonnement depuis l’onglet Facturation jusque-là.',
                },
                immediate: {
                  title: 'L’abonnement prend fin maintenant',
                  invoice:
                    'Une facture finale est émise maintenant pour l’usage à ce jour. Sans proratisation. Le forfait déjà payé pour cette période n’est pas remboursé.',
                  arrears:
                    'Ce qui se facture à terme échu l’est en entier pour la part de la période écoulée.',
                  final:
                    'C’est irréversible : pour facturer à nouveau l’instance, souscrivez-la de nouveau.',
                },
                incomplete: {
                  title: 'Le checkout prend fin maintenant',
                  invoice:
                    'La facture d’activation qu’il attend est d’abord annulée chez le prestataire de paiement. Rien n’est prélevé et aucune facture finale n’est émise.',
                  nothing:
                    'Ce qu’il avait vendu n’a jamais été appliqué, donc rien n’est défait : l’instance garde sa licence, ses add-ons et ses codes promo. Cette action est irréversible : pour facturer l’instance, il faut l’abonner à nouveau.',
                  nothingFree:
                    'Ce qu’il avait vendu n’a jamais été appliqué, donc rien n’est défait : l’abonnement gratuit continue comme avant, avec sa licence, ses add-ons et ses codes promo.',
                },
                planChangeDropped:
                  'Le changement d’offre prévu le {{date}} est abandonné par cette annulation.',
                trial: {
                  title: 'L’essai prend fin maintenant',
                  nothing:
                    'Rien n’est facturé : aucune facture n’est émise, et l’usage de l’essai n’est jamais facturé.',
                },
              },
              FollowUps: {
                title: 'En plus de l’annulation',
                description:
                  'Annuler ne change que la facturation. Les add-ons, les utilisations de codes promo et les dates de la licence restent tels quels, et les factures déjà émises restent recouvrables, sauf si vous choisissez autrement ici.',
                removeAddons: 'Retirer aussi les add-ons',
                removeAddonsDescription:
                  'Retire {{addons}} de l’instance maintenant. Leurs droits s’arrêtent aussitôt et rien n’est remboursé.',
                removeAddonsLoading: 'Lecture des add-ons de cette instance…',
                removeAddonsNone: 'Cette instance n’a aucun add-on.',
                removeAddonsUnknown:
                  'Les add-ons de cette instance n’ont pas pu être lus.',
                setEndDate: 'Fixer aussi la date de fin de licence',
                setEndDateDescription:
                  'La licence de cette instance se termine le {{date}}. Les droits la suivent, pas l’abonnement.',
                endDate: 'Fin de la licence (UTC)',
              },
              Done: {
                scheduledTitle: 'Annulation programmée',
                scheduled:
                  'L’abonnement prend fin le {{date}}. D’ici là rien ne change, et vous pouvez le réactiver depuis l’onglet Facturation.',
                immediateTitle: 'Abonnement annulé',
                immediate:
                  'L’abonnement est terminé et sa facture finale a été émise.',
                finalInvoice: 'Facture finale :',
                viewInvoice: 'Voir la facture',
                noFinalInvoice: 'L’API n’a renvoyé aucune facture finale.',
                trialTitle: 'Essai terminé',
                incompleteTitle: 'Checkout annulé',
                incomplete:
                  'Le checkout est terminé et sa facture est annulée. Rien de ce qu’il avait vendu n’a été appliqué, et l’instance a gardé sa licence.',
                incompleteFree:
                  'Le checkout est terminé et sa facture est annulée. Rien de ce qu’il avait vendu n’a été appliqué, et l’abonnement gratuit continue comme avant.',
                trial: 'L’abonnement est annulé. Rien n’a été facturé.',
                addonsRemoved: 'Add-ons retirés : {{addons}}.',
                addonFailed: '{{addon}} n’a pas pu être retiré. {{detail}}',
                endDateSet: 'La licence se termine maintenant le {{date}}.',
                endDateFailed:
                  'La fin de la licence n’a pas pu être fixée. {{detail}}',
                retryFollowUps: 'Réessayer',
              },
              Errors: {
                reason: 'Le motif fait au plus 500 caractères',
                endDate: 'Saisissez une date et une heure valides',
              },
            },
            PlanChange: {
              title: 'Changement d’offre',
              open: 'Changer d’offre',
              dialogTitle: 'Changer l’offre de {{name}}',
              dialogDescription:
                'Fait passer l’abonnement à une autre offre à la fin de la période en cours.',
              version: '{{name}} v{{version}}',
              currentPlan: 'Offre actuelle :',
              currentPlanValue: '{{price}} · {{amount}}',
              timeline:
                'Le changement prend effet le {{date}}, quand la période en cours se termine. La facture de ce jour facture ce que l’offre actuelle doit à terme échu et la première période de la nouvelle offre à terme à échoir. Rien n’est proratisé.',
              upcoming:
                'Sans le changement, la prochaine facture serait une facture de type {{kind}} de',
              upcomingScheduled:
                'La prochaine facture applique déjà le changement programmé : une facture de type {{kind}} de',
              noPreview:
                'Kaiten ne peut pas composer la facture d’un changement qui n’est pas encore programmé : celle-ci est la facture en l’état.',
              target: 'Nouvelle offre',
              targetHint:
                'Les forfaits actifs des versions de licence en vente, dans la devise de l’abonnement.',
              targetPlaceholder: 'Choisissez une offre',
              option: '{{version}} · {{price}} · {{amount}} · {{timing}}',
              optionBlocked: '{{label}} — Devise différente ({{currency}})',
              noPlan:
                'Aucune autre offre n’est accessible : aucune autre version de licence publiée n’a de forfait actif.',
              confirm: 'Programmer le changement',
              alreadyScheduled:
                'Un passage à {{plan}} ({{amount}}) est déjà programmé pour le {{date}}. Choisir une autre offre le remplace.',
              drop: 'Annuler le changement',
              scheduledToast: 'Le changement d’offre est programmé',
              droppedToast: 'Le changement d’offre a été annulé',
              notSubscribed: 'Cette instance n’a pas d’abonnement.',
              alreadyCanceled:
                'Cet abonnement est terminé : souscrivez de nouveau l’instance pour choisir une offre.',
              trial:
                'Une offre ne peut pas changer pendant un essai. Annulez l’essai et souscrivez de nouveau l’instance avec la nouvelle offre.',
              cancellationScheduled:
                'Une annulation est programmée pour la fin de la période. Réactivez d’abord l’abonnement pour changer son offre.',
              Errors: {
                target: 'Choisissez une offre',
              },
            },
            Terms: {
              title: 'Conditions de paiement',
              open: 'Conditions de paiement',
              dialogTitle: 'Conditions de paiement de {{name}}',
              dialogDescription:
                'Le nombre de jours entre l’émission d’une facture et son échéance, pour ce contrat.',
              currentContract_one:
                'Les factures sont payables sous {{count}} jour (conditions de ce contrat).',
              currentContract_other:
                'Les factures sont payables sous {{count}} jours (conditions de ce contrat).',
              currentOrganization_one:
                'Les factures sont payables sous {{count}} jour (défaut de votre organisation).',
              currentOrganization_other:
                'Les factures sont payables sous {{count}} jours (défaut de votre organisation).',
              daysUntilDue: 'Délai de paiement (jours)',
              daysUntilDueHint:
                'De 0 à 365 jours. Laissez vide pour appliquer le délai de votre organisation.',
              placeholder: 'Défaut de l’organisation : {{days}}',
              placeholderUnknown: 'Défaut de l’organisation',
              nextInvoice:
                'Le changement prend effet à la prochaine facture. Les factures déjà émises gardent leur propre échéance.',
              save: 'Enregistrer',
              useDefault: 'Appliquer le défaut de l’organisation',
              notSubscribed: 'Cette instance n’a pas d’abonnement.',
              alreadyCanceled:
                'Cet abonnement est terminé : il n’a pas de conditions à changer.',
              openWithProvider: 'Fournisseur et conditions',
              dialogTitleWithProvider: 'Fournisseur et conditions de {{name}}',
              dialogDescriptionWithProvider:
                'Qui encaisse les factures de ce contrat et comment, et les jours entre l’émission d’une facture et son échéance.',
              Provider: {
                label: 'Encaissé par',
                description:
                  'Qui émet et encaisse les factures, à partir de la prochaine. Les factures déjà composées gardent leur propre fournisseur.',
                NOOP: 'Transmission manuelle',
                STRIPE: 'Stripe',
                STRIPE_notConnected: 'Stripe (non connecté)',
                notConnected:
                  'Stripe n’est pas encore connecté pour votre organisation : connectez-le pour encaisser les factures de ce contrat par son intermédiaire.',
                connect: 'Connecter Stripe',
              },
              Collection: {
                label: 'Mode d’encaissement',
                description:
                  'Envoyer la facture laisse le client la payer. Prélever automatiquement utilise le moyen de paiement que le client a enregistré dans Stripe.',
                SEND_INVOICE: 'Envoyer la facture',
                CHARGE_AUTOMATICALLY: 'Prélever automatiquement',
                unavailable: '{{method}} (nécessite Stripe)',
              },
              Warnings: {
                customer: 'Ouvrir le client',
                billingEmail:
                  'Ce client n’a pas d’e-mail de facturation, et Stripe y envoie les factures.',
                paymentMethod:
                  'Ce client n’a aucun moyen de paiement que Stripe puisse prélever.',
                fromNextInvoice:
                  'Le changement prend effet à partir de la prochaine facture ; les factures déjà émises gardent leur fournisseur.',
              },
              Switch: {
                title: 'Factures encore ouvertes',
                description:
                  'Chaque facture garde son propre fournisseur, mode d’encaissement et conditions. Voici ce qui arrive à chacune.',
                empty: 'Ce contrat n’a aucune facture ouverte.',
                Fate: {
                  manual:
                    'Prête à facturer : elle ne se règle qu’en la marquant payée ou en la passant en perte, et elle compte toujours pour un retard de paiement.',
                  held: 'Bloquée : la débloquer l’émet avec le fournisseur pour lequel elle a été composée, et la recomposer utilise le nouveau fournisseur.',
                  queued:
                    'Elle continue d’être envoyée à Stripe tant que Stripe reste connecté.',
                  review:
                    'Elle attend dans Stripe d’être finalisée, ou un envoi depuis ici.',
                  collected:
                    'Stripe l’encaisse et Kaiten la reflète. Stripe ne peut pas être déconnecté tant qu’elle est ouverte.',
                  other: 'Elle garde son propre fournisseur et ses conditions.',
                },
                Move: {
                  choose:
                    'La débloquer pour garder son fournisseur, ou la recomposer pour la déplacer : choisissez délibérément.',
                  voidAndRecompose:
                    'Pour la déplacer : l’annuler, puis la recomposer.',
                  voidDeletesDraft:
                    'Pour la déplacer : l’annuler, ce qui supprime le brouillon dans Stripe, puis la recomposer.',
                  voidInBoth:
                    'Pour la déplacer : l’annuler dans les deux systèmes, puis la recomposer. À ne faire que si le client doit cesser de payer par Stripe.',
                },
              },
              Toasts: {
                saved: 'Les conditions de paiement sont enregistrées',
                reset:
                  'Les conditions de votre organisation s’appliquent de nouveau',
              },
              Errors: {
                daysUntilDue: 'Saisissez un nombre entier de jours, de 0 à 365',
              },
            },
            Addons: {
              title: 'Add-ons',
              description:
                'Des droits supplémentaires que cette instance détient en plus de sa licence, facturés avec son abonnement.',
              loading: 'Chargement des add-ons',
              attach: 'Ajouter un add-on',
              note: 'Le droit change tout de suite ; facturé dès le prochain renouvellement ; ni proratisation ni remboursement.',
              Pending: {
                decrease: 'Passe à {{quantity}} le {{date}}.',
                decreaseNoDate: 'Passe à {{quantity}} à la prochaine échéance.',
                removal: 'Retiré le {{date}}.',
                removalNoDate: 'Retiré à la prochaine échéance.',
                hint: 'La quantité détenue compte jusque-là. Une modification faite ici la remplace.',
              },
              incompleteNote:
                'Les add-ons sont figés tant que le checkout n’est pas payé : on ne peut ni en ajouter, ni les modifier, ni les retirer d’ici là.',
              notLive:
                'Des add-ons peuvent être ajoutés tant que l’abonnement est actif. Avant cela, ajoutez-les en abonnant l’instance.',
              Empty: {
                title: 'Aucun add-on',
                description:
                  'Cette instance ne détient aucun add-on. Ajoutez-en un pour relever ses limites ou activer une fonctionnalité.',
              },
              Table: {
                Columns: {
                  addon: 'Add-on',
                  quantity: 'Quantité',
                  price: 'Prix à l’unité',
                  since: 'Depuis',
                },
                free: 'Gratuit',
                onRequest: 'Sur demande',
                notBilled: 'Non facturée',
                withdrawn: 'Retirée de la vente',
                withdrawnHint:
                  'Cette version a été retirée de la vente. L’instance la garde jusqu’à ce qu’on la retire.',
              },
              Quantity: {
                group: 'Quantité de {{name}}',
                decrease: 'Une unité de moins de {{name}}',
                increase: 'Une unité de plus de {{name}}',
              },
              Remove: {
                action: 'Retirer',
                aria: 'Retirer {{name}}',
                title: 'Retirer {{name}} de cette instance ?',
                description: 'Ses droits prennent fin tout de suite.',
                refund:
                  'La période en cours n’est pas remboursée, et l’add-on n’est plus facturé à partir de la prochaine facture.',
                arrears:
                  'Cet add-on est facturé à terme échu : la période en cours reste facturée en entier, à la dernière quantité détenue, sur la prochaine facture. Rien n’est remboursé.',
                usage:
                  'Son utilisation jusqu’à son retrait est facturée sur la prochaine facture.',
                confirm: 'Retirer',
              },
              Toasts: {
                attached: '{{name}} ajoutée (× {{quantity}})',
                quantity: '{{name}} : désormais × {{quantity}}',
                removed: '{{name}} retirée',
              },
              Effect: {
                change: '{{entitlement}} : {{before}} → {{after}}',
                configured: 'Configuré',
                none: 'Non accordé',
              },
              Unread: {
                all: 'Les add-ons n’ont pas pu être lus, aucun n’est donc proposé.',
                partial:
                  'Certains add-ons n’ont pas pu être comparés à la licence de cette instance, ils ne sont donc pas listés.',
              },
              Attach: {
                title: 'Ajouter un add-on',
                dialogTitle: 'Ajouter un add-on à {{name}}',
                description:
                  'Attachez un add-on à cette instance. Ses droits s’appliquent tout de suite.',
                addon: 'Add-on',
                addonHint:
                  'Les add-ons en vente qui conviennent à la licence de cette instance.',
                addonPlaceholder: 'Choisissez un add-on',
                quantity: 'Quantité',
                quantityHint: 'Au moins 1.',
                quantityHintMax: 'De 1 à {{max}}.',
                confirm: 'Ajouter l’add-on',
                none: 'Aucun add-on ne peut être ajouté : aucun de ceux en vente ne convient à la licence de cette instance, ou elle en détient déjà une version de chacun.',
                notLive:
                  'Des add-ons ne peuvent être ajoutés que tant que l’abonnement est actif : en essai, actif ou en retard de paiement.',
                Price: {
                  perUnit: 'l’unité, facturé dès le prochain renouvellement.',
                  free: 'Gratuit : rien n’est facturé pour lui.',
                  custom:
                    'Vendue sur demande : aucun prix n’est fixé, donc rien n’est facturé ici pour elle.',
                  none: 'Cet add-on n’a pas de prix par défaut pour la période de facturation de l’abonnement ({{period}}), et l’API le refusera.',
                  metered: 'Son utilisation est aussi facturée : {{prices}}.',
                  meteredEntry: '{{label}} : {{amount}}',
                  meteredOnly:
                    'Facturé à l’utilisation, à la fin de chaque période : {{prices}}.',
                  unpriced:
                    'Cet add-on n’a aucun prix en vente : rien n’est facturé ici pour lui.',
                  loading: 'Lecture de son prix…',
                  unknown: 'Son prix n’a pas pu être lu.',
                },
                BelowLicense: {
                  message:
                    '{{addon}} remplace {{entitlement}} par {{value}}, alors que la licence de cette instance, {{name}}, en accorde {{license}}.',
                  consequence:
                    'L’attacher fait passer la limite de cette instance sous ce que sa licence accorde. L’API l’accepte ; vérifiez que c’est voulu.',
                },
                Errors: {
                  addon: 'Choisissez un add-on',
                  quantity: 'Saisissez un nombre entier d’unités, au moins 1',
                  quantityLimit: 'Saisissez 2 147 483 647 unités au plus',
                  quantityMax: 'Cet add-on autorise moins d’unités',
                },
              },
            },
            Vouchers: {
              apply: 'Appliquer un code',
              description:
                'Les codes promo que cette instance a utilisés. Un bonus de droits modifie ses limites tant qu’il dure ; une remise réduit les factures qui lui sont émises.',
              empty:
                'Cette instance n’a utilisé aucun code promo. Appliquez-en un pour lui donner un bonus de droits ou une remise.',
              Redeem: {
                breadcrumb: 'Appliquer un code',
                title: 'Appliquer un code à {{name}}',
                description:
                  'Le code est d’abord vérifié : rien n’est utilisé tant que vous ne confirmez pas.',
                doneTitle: 'Code appliqué à {{name}}',
                doneDescription:
                  'Ce qui suit est lu sur l’instance avant et après l’utilisation.',
                code: 'Code promo',
                codePlaceholder: 'Collez le code',
                codeHint:
                  'Lettres et chiffres ; la casse et les tirets n’ont pas d’importance.',
                check: 'Vérifier le code',
                confirm: 'Utiliser le code',
                validTitle: '{{name}} peut être utilisé',
                validNote:
                  '{{instance}} remplit toutes les conditions de ce code promo. L’utiliser l’applique tout de suite ; seule une révocation l’annule.',
                invalidTitle: 'Ce code ne peut pas être utilisé',
                Errors: {
                  code: 'Saisissez le code',
                  codeTooLong: 'Un code compte 64 caractères au plus',
                },
              },
              Reasons: {
                NOT_FOUND: 'Ce code promo n’existe pas.',
                NOT_ACTIVE:
                  'Ce code promo n’est pas actif : c’est un brouillon ou il a été archivé.',
                NOT_YET_VALID:
                  'Ce code promo ne peut pas encore être utilisé : sa période n’a pas commencé.',
                EXPIRED: 'Ce code promo a expiré.',
                EXHAUSTED:
                  'Ce code promo a été utilisé autant de fois qu’il le permet.',
                ALREADY_REDEEMED:
                  'Cette instance a déjà utilisé ce code promo.',
                NOT_ELIGIBLE:
                  'Cette instance n’est pas éligible à ce code promo.',
                CURRENCY_MISMATCH:
                  'Cette remise est dans une autre devise que celle de l’abonnement.',
                DISCOUNT_LIMIT_EXCEEDED:
                  'Une ligne des factures de cette instance porte déjà 20 remises, le maximum qu’un fournisseur de paiement accepte sur un article.',
              },
              Rules: {
                RESTRICTED_CUSTOMER:
                  'Ce code promo est réservé à un autre client.',
                LICENSE_NOT_APPLICABLE:
                  'Ce code promo ne s’applique pas à la licence de cette instance.',
                ADDON_NOT_APPLICABLE:
                  'Ce code promo exige un add-on que cette instance ne détient pas.',
                FIRST_TIME_ONLY:
                  'Ce code promo est destiné aux clients qui n’ont encore payé aucune facture.',
                ANNUAL_ONLY: 'Ce code promo exige un abonnement annuel.',
                MINIMUM_SUBSCRIPTION_AMOUNT:
                  'L’abonnement est en dessous du montant minimum que ce code promo exige.',
                NOTHING_TO_BOOST:
                  'Ce bonus ne modifie rien de ce que détient l’instance : aucun des droits qu’il vise n’est un nombre que l’instance possède.',
              },
              Outcome: {
                voucher: 'Code promo',
                status: 'Statut',
                until: 'S’applique jusqu’au',
                applications: 'Remise sur',
                invoices_one: 'La prochaine facture',
                invoices_other: 'Les {{count}} prochaines factures',
                everyInvoice: 'Toutes les factures',
                changes: 'Ce qui a changé',
                nextInvoice: 'La prochaine facture',
                before: 'Avant',
                after: 'Après',
                discount: 'Remise',
                discountNote:
                  'La remise apparaîtra sur la prochaine facture émise pour cette instance.',
              },
            },
          },
          tabs: {
            overview: 'Vue d’ensemble',
            entitlements: 'Droits & utilisation',
            billing: 'Facturation',
            auditTrail: 'Journal d’audit',
          },
          status: {
            healthy: 'Saine',
            degraded: 'Dégradée',
            incident: 'Incident',
            maintenance: 'Maintenance',
          },
          lifecycleStage: {
            trial: 'Essai',
            active: 'Actif',
            atRisk: 'À risque',
            churned: 'Perdu',
          },
          fallback: {
            unknownCustomer: 'Client inconnu',
            unknownLicense: 'Licence inconnue',
          },
          quickStats: {
            licenseExpires: 'Expiration licence',
            instanceStatus: "Statut de l'instance",
            entitlements: 'Droits',
            entitlementsUnderLimit: 'sous leur limite',
            licenseType: 'Type de licence',
            usageAlerts: "Alertes d'utilisation",
            nearLimit: 'proches de la limite',
            limitReached_one: 'limite atteinte',
            limitReached_other: 'limites atteintes',
            nearLimitCurrentPeriod_one:
              '{{count}} se réinitialise avec sa fenêtre en cours',
            nearLimitCurrentPeriod_other:
              '{{count}} se réinitialisent avec leur fenêtre en cours',
            days: 'jours',
            expired: 'Expirée',
            unknown: 'Inconnu',
          },
          instanceDetails: {
            title: "Détails de l'instance",
            description: 'Informations générales sur cette instance',
          },
          statusEditor: {
            title: 'Statut opérationnel',
            label: 'Statut',
            changed: 'Statut passé à {{status}}',
          },
          lifecycleStageEditor: {
            title: 'Cycle de vie commercial',
            label: 'Cycle de vie',
            placeholder: 'Sélectionner ou saisir une étape',
            searchPlaceholder: 'Rechercher ou créer une étape',
            none: 'Aucun cycle de vie',
          },
          fields: {
            name: 'Nom',
            description: 'Description',
            customer: 'Client',
            instanceId: "ID de l'instance",
          },
          license: {
            title: 'Licence',
            plan: 'Plan',
            type: 'Type',
            version: 'Version',
            period: 'Période de licence',
          },
          metadata: {
            title: 'Métadonnées',
            description:
              'Valeurs déclarées par votre schéma de metadata fields',
            empty: 'Aucun metadata field déclaré',
            emptyHelper:
              'Déclarez des metadata fields d’instance dans les paramètres pour les voir ici.',
            extra: 'Métadonnées hors schema',
          },
          release: {
            title: 'Release',
            description: 'Release actuellement déployée sur cette instance',
            version: 'Version',
            status: 'Statut',
            deploymentZone: 'Zone de déploiement',
            deployedAt: 'Déployée le',
            empty: {
              title: 'Pas encore déployée',
              description:
                'Cette instance n’est rattachée à aucune zone de déploiement. Déployez-la pour voir la release qu’elle exécute.',
            },
          },
          audit: {
            createdAt: 'Créée',
            updatedAt: 'Dernière mise à jour',
            by: 'par',
          },
          links: {
            viewLicense: 'Voir la licence',
            openRelease: 'Ouvrir la release',
            viewDeploymentZone: 'Voir la zone de déploiement',
          },
          entitlements: {
            unknownEntitlement: 'Droit inconnu',
            empty: "Aucune donnée d'utilisation des droits",
            unlimited: 'Illimité',
            softLimitHint: '(+{{percent}} % de dépassement)',
            softLimitDescription:
              "Limite souple : l'utilisation est acceptée jusqu'à {{max}} avant d'être rejetée.",
            lifetime: 'À vie',
            periodRange: '{{start}} → {{end}}',
            filters: {
              allGroups: 'Tous les groupes',
              clear: 'Effacer le filtre',
              groupLabel: 'Filtrer les droits par groupe',
            },
            usage: {
              title: "Vue d'ensemble de l'utilisation",
              description:
                'Vue visuelle de la consommation des droits pour cette instance',
              currentWindow: 'Fenêtre courante : {{start}} → {{end}}',
            },
            combined: {
              trigger: 'Sources',
              triggerName: 'Sources de {{name}}',
              title: 'Calculé à partir de ses sources',
              source:
                '{{name}} : {{usage}} sur {{limit}} × {{weight}} = {{counted}} sur {{countedLimit}}',
              unlimited: 'illimité',
              hint: "Calculé à la lecture, pour l'affichage seulement. Rien n'est appliqué sur la somme : chaque source garde sa propre limite.",
            },
            provenance: {
              title: 'Comment cette limite est composée',
              trigger:
                '{{limit}} : comment la limite de {{entitlement}} est composée',
              fromAddons: 'via les add-ons',
              unlimitedBy: 'Illimité, accordé par {{sources}}',
              grantedBy: {
                license: 'la licence',
                addon: 'un add-on',
                voucher: 'un code promo',
              },
              terms: {
                license: '{{amount}} licence',
                addon: '{{amount}} add-on',
                addonReplace: '{{amount}} add-on (remplace la licence)',
                highest: 'max({{terms}})',
                voucher: '{{amount}} code promo',
                voucherSet:
                  '{{amount}} code promo (remplace la licence et les add-ons)',
              },
            },
            table: {
              title: 'Tous les droits',
              description:
                'Vue détaillée de tous les droits associés via la licence',
              headers: {
                entitlement: 'Droit',
                type: 'Type',
                usage: 'Utilisation',
                threshold: 'Seuil',
                currentPeriod: 'Fenêtre courante',
                status: 'Statut',
                history: 'Historique',
              },
            },
            status: {
              enabled: 'Activé',
              disabled: 'Désactivé',
              unknown: 'Inconnu',
            },
            history: {
              open: 'Historique',
              openLabel: 'Historique d’usage de {{entitlement}}',
              title: 'Historique d’usage',
              description:
                '{{entitlement}} sur {{instance}} : tous les rapports acceptés pour ce compteur, dans l’ordre où ils l’ont été.',
              region: 'Rapports d’usage de {{entitlement}}',
              loading: 'Chargement de l’historique d’usage',
              period: 'Période (UTC)',
              defaultPeriod:
                'Sans période, les 30 derniers jours sont affichés, dans la limite de ce que votre organisation conserve.',
              export: 'Exporter en CSV',
              exportTooLong:
                'Un CSV couvre 366 jours au plus : réduisez la période pour l’exporter.',
              Empty: {
                title: 'Aucun rapport d’usage',
                description:
                  'Aucun rapport n’a été accepté pendant cette période.',
              },
              loadMore: 'Charger plus de rapports',
              resourceFilter: 'Ressource : {{resource}}',
              clearResource: 'Afficher les rapports de toutes les ressources',
              OutsideRetention: {
                title_one: 'Au-delà de votre rétention de {{count}} mois',
                title_other: 'Au-delà de votre rétention de {{count}} mois',
                titleUnknown: 'Au-delà de ce que votre organisation conserve',
                showFrom: 'Afficher à partir du {{date}}',
              },
            },
            resources: {
              summary_one: '{{count}} ressource, {{atLimit}} à la limite',
              summary_other: '{{count}} ressources, {{atLimit}} à la limite',
              none: 'Aucune ressource pour l’instant',
              highest_one: 'Le chiffre est le compteur de l’unique ressource',
              highest_other:
                'Le chiffre est le compteur le plus haut parmi {{count}} ressources',
              title: 'Ressources',
              description:
                '{{entitlement}} sur {{instance}} : un compteur par ressource, chacun mesuré face à la même limite ({{limit}}).',
              region: 'Ressources de {{entitlement}}',
              loading: 'Chargement des ressources',
              loadMore: 'Charger plus de ressources',
              historyLabel:
                'Historique d’usage de {{entitlement}} pour {{resource}}',
              columns: {
                resource: 'Ressource',
                usage: 'Utilisation',
                status: 'Statut',
                reports: 'Rapports',
              },
              Empty: {
                title: 'Aucune ressource',
                description:
                  'Aucune ressource ne détient de compteur pour ce droit. Le premier rapport accepté pour une ressource en crée un.',
              },
            },
          },
          auditTrail: {
            stats: {
              totalEvents: 'Total des événements',
              read: 'Lectures',
              accepted: 'Acceptés',
              rejected: 'Rejetés',
              warnings: 'Avertissements',
              today: "Aujourd'hui",
            },
            charts: {
              activityTimeline: {
                title: "Chronologie d'activité",
                description:
                  "Événements d'accès aux droits sur la dernière période",
                allEntitlements: 'Tous les droits',
                allGroups: 'Tous les groupes',
                empty: "Aucune donnée d'activité pour cette période",
                entitlementFilterLabel: 'Filtrer la chronologie par droit',
                groupFilterLabel: 'Filtrer la chronologie par groupe',
                modeLabel: "Changer le mode de la chronologie d'activité",
                modes: {
                  status: 'Par statut',
                  group: 'Par groupe',
                },
                showLabel: 'Afficher :',
                visibleGroupsLabel: 'Groupes visibles',
                visibleGroupsPlaceholder: 'Groupes visibles',
                visibleGroupsSearchPlaceholder: 'Rechercher des groupes',
                visibleGroupsEmpty: 'Aucun groupe correspondant',
                visibleGroupsCount_one: '{{count}} groupe visible',
                visibleGroupsCount_other: '{{count}} groupes visibles',
                series: {
                  read: 'Lecture',
                  accepted: 'Accepté',
                  rejected: 'Rejeté',
                  warning: 'Avertissement',
                },
              },
              valueOverTime: {
                title: 'Valeur dans le temps',
                description:
                  "Suivez l'évolution de la valeur d'un droit numérique à travers les événements d'audit",
                currentLabel: 'Actuel :',
                currentTotalLabel: 'Total à vie actuel :',
                empty: 'Aucune donnée numérique pour ce droit',
                emptyGroup: 'Aucune donnée numérique pour ce groupe',
                groupBadge: 'Groupe',
                groupFilterLabel: 'Sélectionner un groupe numérique',
                groupTotalLabel: 'Total du groupe (compteurs à vie)',
                noGroupTotal:
                  'Aucun compteur à vie à totaliser dans ce groupe. Sélectionnez des droits pour les tracer individuellement.',
                periodicBadge: 'Réinitialisé par fenêtre',
                periodicSuffix: 'par fenêtre',
                modeLabel: 'Changer le mode de la valeur dans le temps',
                modes: {
                  entitlement: 'Par droit',
                  group: 'Par groupe',
                },
                numericEntitlementsCount_one: '{{count}} droit numérique',
                numericEntitlementsCount_other: '{{count}} droits numériques',
                allEntitlements: 'Tous les droits',
                selectAll: 'Tout sélectionner',
                clearIndividualLines: 'Masquer les lignes individuelles',
                entitlementFilterLabel: 'Sélectionner un droit numérique',
                visibleEntitlementsEmpty: 'Aucun droit correspondant',
                visibleEntitlementsLabel: 'Droits visibles',
                visibleEntitlementsSearchPlaceholder: 'Rechercher des droits',
                visibleEntitlementsCount_one: '{{count}} droit visible',
                visibleEntitlementsCount_other: '{{count}} droits visibles',
                visibleEntitlementLinesCount_one:
                  '{{count}} ligne de droit affichée',
                visibleEntitlementLinesCount_other:
                  '{{count}} lignes de droit affichées',
                valueLabel: 'Valeur',
              },
            },
            table: {
              title: 'Journal des événements',
              description:
                'Enregistrement immuable de toutes les opérations de droits sur cette instance',
              autoRefresh: 'Actualisation automatique',
              searchPlaceholder: 'Rechercher par droit, événement...',
              empty: "Aucune entrée d'audit trouvée",
              actions: {
                viewDetails: 'Voir les détails',
              },
              headers: {
                id: '#',
                event: 'Événement',
                entitlement: 'Droit',
                actor: 'Acteur',
                status: 'Statut',
                timestamp: 'Horodatage',
              },
              filters: {
                allEvents: 'Tous les événements',
                allGroups: 'Tous les groupes',
                allStatuses: 'Tous les statuts',
                accepted: 'Accepté',
                clear: 'Effacer les filtres',
                eventFilterLabel: 'Filtrer par événement',
                groupFilterLabel: 'Filtrer par groupe',
                read: 'Lecture',
                rejected: 'Rejeté',
                resultsCount_one: '{{count}} résultat',
                resultsCount_other: '{{count}} résultats',
                statusFilterLabel: 'Filtrer par statut',
                warning: 'Avertissement',
              },
            },
            detail: {
              eventId: "ID de l'événement",
              status: 'Statut',
              timestamp: 'Horodatage',
              instance: 'Instance',
              actor: 'Acteur',
              eventName: "Nom de l'événement",
              entitlement: 'Droit',
              reason: 'Motif',
              fullPayload: 'Payload complet',
            },
            howItWorks: {
              title: "Comment fonctionne l'audit trail",
              items: {
                entitlementRead: {
                  title: 'Lecture de droit',
                  description:
                    "Chaque lecture d'une valeur de droit via l'API Data Plan enregistre un événement avec la valeur courante.",
                },
                usageAccepted: {
                  title: 'Usage accepté',
                  description:
                    'Quand un client remonte un usage et que le nouveau total reste sous le seuil configuré, le rapport est accepté.',
                },
                usageRejected: {
                  title: 'Usage rejeté',
                  description:
                    "Si l'usage remonté dépasse le seuil configuré, l'opération est rejetée et l'usage n'est pas persisté.",
                },
              },
            },
          },
        },
      },
    },
    Catalog: {
      title: 'Catalogue',
    },
    Licenses: {
      title: 'Licences',
      subtitle: 'Gérez les licences et les limites de droits',
      Views: {
        label: 'Affichage des licences',
        list: 'Liste',
        matrix: 'Matrice',
      },
      Matrix: {
        region: 'Licences comparées, droit par droit',
        corner: 'Droit',
        group: '{{name}} · {{count}}',
        groupIncluded: '{{included}} sur {{total}}',
        noGroup: 'Dans aucun groupe',
        noColumn:
          'Aucune licence n’est affichée. Choisissez-en sous « Licences ».',
        noMatch: 'Aucun droit ne correspond à « {{q}} ».',
        noDifference: 'Chaque droit est identique dans les licences affichées.',
        noEntitlement: 'Le catalogue n’a encore aucun droit.',
        Toolbar: {
          search: 'Rechercher un droit',
          differencesOnly: 'Différences seulement',
          rowCount_one: '{{count}} droit',
          rowCount_other: '{{count}} droits',
          columnCount_one: '{{count}} version',
          columnCount_other: '{{count}} versions',
          columns_one: '{{count}} licence',
          columns_other: '{{count}} licences',
          columnsLabel: 'Licences affichées',
          archived: 'Archivée',
          export: 'Exporter en CSV',
          exportSaved: 'Exporte les valeurs enregistrées seulement',
        },
        Head: {
          chooseVersion: 'Version de {{name}} affichée',
          versionOption: 'v{{number}} · {{state}}',
          versionNumber: 'v{{number}}',
          allVersions: 'Afficher toutes les versions de {{name}}',
          oneVersion: 'Afficher une version de {{name}}',
          draftExists: 'Brouillon v{{number}} →',
          publishUnsaved:
            'Enregistrez ou abandonnez les modifications de cette version avant de la publier',
          publishToDecide:
            'Décidez les cellules de cette version marquées « À décider » avant de la publier',
          publishContinued:
            'Enregistrez ou abandonnez d’abord les modifications d’une version publiée de cette licence : les enregistrer les met sur ce brouillon',
          publishSaving:
            'Attendez la fin de l’enregistrement avant de publier cette version',
          toDecide_one: '{{count}} à décider',
          toDecide_other: '{{count}} à décider',
          noInstance: 'Aucune instance',
          instances_one: '{{count}} instance',
          instances_other: '{{count}} instances',
        },
        Row: {
          combined: 'Combiné',
          perResource: 'Par ressource',
          otherGroups_one: 'Aussi dans {{count}} autre groupe',
          otherGroups_other: 'Aussi dans {{count}} autres groupes',
        },
        Cell: {
          notIncluded: 'Non inclus',
          included: 'Inclus',
          unlimited: 'Illimité',
          softLimit: '{{limit}}, limite souple +{{percent}} %',
          softShort: 'souple +{{percent}} %',
          perResource: '{{value}} par ressource',
          perResourceShort: 'par ressource',
          computed: '{{total}}, calculé à partir de ses sources : {{parts}}',
          computedNone:
            "Non inclus : cette version n'accorde aucune de ses sources",
          followsUnsaved:
            'Lit des modifications non enregistrées de ses sources ; enregistré : {{saved}}.',
          addon: 'Add-on',
          addonNamed: 'Add-on · {{name}}',
          changed: '{{value}}, modifié (avant : {{before}}), non enregistré',
          changedNewDraft:
            '{{value}}, modifié (avant : {{before}}), non enregistré : ira dans un nouveau brouillon de cette licence',
          toDecide: 'À décider',
          note: 'Note : {{note}}',
          noteChanged: 'Note modifiée, non enregistrée.',
          quoted: '« {{note}} »',
          noNote: 'Aucune note',
        },
        Csv: {
          group: 'Groupe',
          entitlement: 'Droit',
          slug: 'Slug',
          column: '{{name}} v{{number}}',
          note: '{{column}} · note',
          toDecide: '{{column}} · à décider',
          toDecideMark: 'À décider',
        },
        Editor: {
          title: 'Modifier {{name}}',
          mode: 'Ce que cette version inclut de {{name}}',
          limitMode: 'Limite',
          limit: 'Limite',
          atLimit: 'À la limite',
          hard: 'Stricte',
          soft: 'Souple',
          overage: 'Tolérance de dépassement (%)',
          configMode: 'Configuration',
          config: 'Configuration de {{name}}',
          revert: 'Annuler la modification',
          note: 'Note sur {{name}}',
          notePlaceholder: 'Pourquoi, ce qui reste ouvert, qui consulter',
          noteCounter: '{{count}}/{{max}} caractères',
          noteTitle: 'Note sur {{name}}',
          openNote: 'Note et « À décider » : {{name}}',
          Errors: {
            noteTooLong: 'Une note compte 500 caractères au plus',
            limitRequired: 'Saisissez une limite',
            limitInvalid: 'Une limite est un nombre entier, 0 ou plus',
            overageInvalid:
              'Le dépassement est un pourcentage entier, jusqu’à 32 767 %',
            overageRequired:
              'Une limite souple permet un dépassement supérieur à 0 %',
            configInvalidJson: 'Ce n’est pas du JSON valide',
            configNotObject: 'Une configuration est un objet JSON',
          },
        },
        Changes: {
          region: 'Modifications non enregistrées',
          count_one: '{{count}} modification non enregistrée',
          count_other: '{{count}} modifications non enregistrées',
          versions_one: 'sur {{count}} version de licence',
          versions_other: 'sur {{count}} versions de licence',
          discard: 'Abandonner',
          review: 'Revoir les modifications',
          copies_one:
            '{{count}} brouillon créé par un enregistrement n’est pas terminé',
          copies_other:
            '{{count}} brouillons créés par un enregistrement ne sont pas terminés',
        },
        Addons: {
          readFailed:
            'Ce que les add-ons accordent sur {{families}} n’a pas pu être lu : ces cellules ne disent pas quel add-on les accorde.',
          retry: 'Réessayer',
        },
        Discard: {
          title_one: 'Abandonner {{count}} modification non enregistrée ?',
          title_other: 'Abandonner {{count}} modifications non enregistrées ?',
          description:
            'Les cellules modifiées dans la matrice reprennent leur valeur enregistrée. Rien n’a été envoyé.',
          edits:
            'Les cellules modifiées dans la matrice reprennent leur valeur enregistrée ; aucune de ces modifications n’a été envoyée.',
          partial_one:
            'Un enregistrement interrompu a déjà écrit une partie des modifications sur le brouillon {{drafts}} : elles y restent, et ce brouillon n’aura pas le reste.',
          partial_other:
            'Un enregistrement interrompu a déjà écrit une partie des modifications sur les brouillons {{drafts}} : elles y restent, et ces brouillons n’auront pas le reste.',
          unfinished_one:
            'Le brouillon {{drafts}} a été créé par un enregistrement qui ne s’est pas terminé. Il reste un brouillon avec ce que cet enregistrement a écrit : {{lacks}} qui restaient à reprendre de {{bases}} ne seront pas écrits, et rien ne le signalera plus comme inachevé.',
          unfinished_other:
            'Les brouillons {{drafts}} ont été créés par un enregistrement qui ne s’est pas terminé. Ils restent des brouillons avec ce que cet enregistrement a écrit : {{lacks}} qui restaient à reprendre de {{bases}} ne seront pas écrits, et rien ne les signalera plus comme inachevés.',
          unfinishedComplete_one:
            'Le brouillon {{drafts}} a été créé par un enregistrement qui ne s’est pas terminé. Il reste un brouillon avec ce que cet enregistrement a écrit, et rien ne le signalera plus comme inachevé.',
          unfinishedComplete_other:
            'Les brouillons {{drafts}} ont été créés par un enregistrement qui ne s’est pas terminé. Ils restent des brouillons avec ce que cet enregistrement a écrit, et rien ne les signalera plus comme inachevés.',
          version: '{{name}} v{{number}}',
          Lacks: {
            grants: 'les droits',
            notes: 'les notes',
            prices: 'les prix',
            rules: 'les règles de conversion',
          },
          keep: 'Continuer à modifier',
          confirm: 'Abandonner',
        },
        Review: {
          title: 'Revoir les modifications',
          description:
            'Ce que l’enregistrement écrit, licence par licence. Une version publiée garde ses valeurs : leurs modifications vont dans un brouillon, et seules ses notes sont écrites sur elle. Rien n’est publié.',
          reading: 'Nouvelle lecture des licences…',
          readFailed: 'Les licences n’ont pas pu être relues : {{reason}}',
          retry: 'Réessayer',
          keepEditing: 'Continuer à modifier',
          save: 'Enregistrer en brouillons',
          saving: 'Enregistrement…',
          overwrite: 'Écraser et enregistrer',
          routeNew: 'v{{from}}, publiée → v{{to}}, brouillon',
          routeNewUnknown: 'v{{from}}, publiée → nouveau brouillon',
          routeDraft: 'v{{from}}, brouillon',
          routeArchived: 'v{{from}}, archivée',
          routeGone: 'v{{from}}, supprimée',
          routePublished: 'v{{from}}, publiée',
          routeNotesInPlace:
            'v{{from}} : ses notes, écrites sur elle. Ce que reçoivent ses instances ne change pas.',
          noteOf: 'Note sur {{name}}',
          notesCopied_one: 'Reprend la note de la v{{from}}.',
          notesCopied_other: 'Reprend les {{count}} notes de la v{{from}}.',
          noteNew:
            'v{{from}} reste telle quelle, et ce que reçoivent ses instances aussi. Les modifications vont dans un nouveau brouillon.',
          noteContinue:
            'v{{from}} reste telle quelle, et ce que reçoivent ses instances aussi. Les modifications vont dans son brouillon, v{{to}}.',
          choice: 'Où vont les modifications de {{name}}',
          choiceContinue: 'Continuer le brouillon v{{number}}',
          choiceNew: 'Nouveau brouillon depuis v{{number}}',
          finishCopy:
            'Termine ce brouillon : les modifications listées, et les prix de la version dont il est issu.',
          copied:
            'Copie aussi, tels qu’ils sont dans la version dont il est issu : {{names}}.',
          forgotten:
            'Cette version n’est plus un brouillon : la matrice ne la termine plus.',
          drop: 'Abandonner ces modifications',
          upToDate: 'Il ne reste rien à écrire.',
          change: 'de {{before}} à {{after}}',
          Blocked: {
            archived:
              'Cette version est archivée : ses modifications ne peuvent pas être enregistrées. Abandonnez-les.',
            aiUnavailable:
              'Les crédits IA sont désactivés : aucun brouillon ne peut être créé d’une version qui accorde des crédits IA.',
            gone: 'Cette version a été supprimée depuis la lecture de la matrice : ses modifications ne peuvent pas être enregistrées.',
            meteredByPrice:
              'Un prix que ce brouillon copie mesure {{names}}, que le brouillon n’accorderait pas. Incluez-le à nouveau, ou dépréciez d’abord le prix sur la page de la licence.',
            secondNewDraft:
              'Cet enregistrement crée déjà un brouillon de cette licence à partir de la v{{number}}. Enregistrez d’abord : ces modifications pourront ensuite aller dans ce brouillon.',
          },
          Moved: {
            title: 'La destination de certaines modifications a changé',
            description:
              'Un brouillon que ces modifications devaient poursuivre a été publié ou supprimé depuis cette revue : elles vont désormais dans un nouveau brouillon. Rien n’a été écrit : vérifiez ci-dessous où va chaque licence, puis enregistrez à nouveau.',
          },
          Conflicts: {
            title: 'Modifié depuis la lecture de la matrice',
            description:
              'Ces cellules ont été enregistrées par quelqu’un d’autre après la lecture de la matrice. Enregistrer écrit vos valeurs à la place des leurs ; Recharger reprend les leurs.',
            item: '{{name}} dans {{license}} v{{number}} : maintenant {{now}}, votre valeur {{after}}',
            noteItem:
              'La note sur {{name}} dans {{license}} v{{number}} : maintenant {{now}}, la vôtre {{after}}',
            reload: 'Recharger',
          },
        },
        Save: {
          saved_one: 'Enregistré sur {{count}} brouillon. Rien n’a été publié.',
          saved_other:
            'Enregistré sur {{count}} brouillons. Rien n’a été publié.',
          notesSaved: 'Notes enregistrées. Rien d’autre n’a changé.',
          notDraft:
            'la v{{number}} a été publiée entre-temps, donc rien n’y a été écrit ; enregistrer à nouveau met ces modifications sur un nouveau brouillon',
          failed:
            'L’enregistrement de {{name}} s’est arrêté : {{reason}}. Ce qui a été écrit reste ; le reste est toujours marqué dans la matrice, et enregistrer à nouveau le termine.',
        },
        NewLicense: {
          open: 'Nouvelle licence',
          title: 'Nouvelle licence',
          description:
            'Une nouvelle licence, créée en brouillon et affichée en colonne. Rien n’est publié.',
          name: 'Nom',
          start: 'Commence avec',
          startEmpty: 'Aucun droit',
          startFrom: 'Les droits de {{name}} v{{number}}',
          create: 'Créer le brouillon',
          created: '{{name}} a été créée en brouillon.',
          Errors: {
            name: 'Saisissez un nom',
            nameTooLong: 'Un nom compte 100 caractères au plus',
          },
        },
        Refusals: {
          cellsToDecide:
            'Cette version a encore des droits à décider : {{names}}. Décidez-les, ou retirez leur marque, avant de la publier.',
          toDecideOnDraftOnly:
            'Seul un brouillon a des cellules à décider. La note peut être enregistrée sans la marque.',
          entitlementGranted:
            'Cette version accorde {{names}} : une cellule accordée est décidée, et ne peut pas être marquée à décider.',
          entitlementIsCombined:
            'Un droit combiné n’est jamais accordé : il n’a rien à décider.',
        },
      },
      Public: {
        label: 'Catalogue public',
        switchLabel: 'Lister {{name}} dans le catalogue public',
        badge: 'Public',
        listed: 'La licence est listée dans le catalogue public',
        unlisted: 'La licence n’est plus listée dans le catalogue public',
      },
      FallbackWarning: {
        ending:
          'Cette licence est publique et a une version payante, mais ne nomme aucun repli. Quand un abonnement à cette licence se termine, l’instance garde une version payante de la licence sans être facturée.',
        anonymousCheckout:
          'Elle ne peut pas non plus être vendue par un checkout anonyme avec un montant dû aujourd’hui : ce checkout est refusé tant que la licence ne nomme pas de repli.',
        chooseInSettings:
          'Choisissez une licence gratuite de repli dans les réglages de la licence.',
        chooseInField:
          'Choisissez une licence gratuite de repli dans le champ ci-dessus.',
      },
      FamilySettings: {
        link: 'Réglages',
        linkLabel: 'Réglages de {{name}}',
        dialogTitle: 'Réglages de la licence',
        dialogDescription:
          'Ce que fait {{name}} quand un abonnement à cette licence se termine ou qu’un essai va se terminer. Ces réglages valent pour toutes les versions de la licence.',
        save: 'Enregistrer les réglages',
        noFallback: 'Aucun repli',
        Labels: {
          fallback: 'À la fin d’un abonnement, se replier sur',
          trialEnd: 'Un essai qui se termine sans moyen de paiement',
          trialReminder: 'Rappel d’essai (jours avant la fin)',
        },
        Descriptions: {
          fallback:
            'Une autre licence de l’organisation dont toutes les versions sont gratuites. Quand un abonnement à cette licence se termine, l’instance passe à la version publiée par défaut de cette licence.',
          trialEnd:
            'Ce que devient, à sa fin, un essai prélevé automatiquement pour un total supérieur à 0 quand le client n’a aucun moyen de paiement actif. S’il est annulé, l’abonnement est annulé. S’il est converti, l’abonnement devient actif, et son premier prélèvement échoue alors.',
          trialReminder:
            'Combien de jours avant la fin d’un essai il annonce sa fin, de 1 à 30. La valeur par défaut est 3. Un essai qui n’est pas plus long que cela l’annonce tout de suite. Le réglage vaut pour les essais qui commencent après le changement : un essai déjà en cours garde l’avance avec laquelle il a commencé.',
        },
        TrialEnd: {
          CANCEL: 'L’annuler',
          CONVERT: 'Le convertir en abonnement actif',
        },
        Errors: {
          trialReminderDays: 'Saisissez un nombre entier de jours de 1 à 30',
        },
        Refusals: {
          invalidFallback:
            'Choisissez une autre licence dont toutes les versions sont gratuites, ou aucun repli.',
          invalidTrialEnd:
            'Choisissez ce que devient un essai à sa fin : l’annuler ou le convertir.',
        },
        Toasts: {
          updated: 'Les réglages de la licence sont enregistrés',
        },
      },
      Freeze: {
        billed: {
          title: 'Cette version est facturée',
          description:
            'Un abonnement actif facture cette version : ses droits et ses prix sont gelés, car les modifier changerait un contrat déjà vendu. Créez une nouvelle version pour changer ce qui est vendu. Elle part des droits et des prix de celle-ci, en brouillon modifiable, et les abonnements restent sur cette version jusqu’à ce qu’ils passent à la nouvelle.',
        },
        published: {
          title: 'Les prix d’une version publiée sont immuables',
          description:
            'Dépréciez un prix pour le retirer, ou créez une nouvelle version pour changer ce qui est vendu. La nouvelle version part des droits et des prix de celle-ci, en brouillon modifiable.',
        },
        archived: {
          title: 'Cette version n’accepte aucun nouveau prix',
          description:
            'Une version retirée de la vente n’accepte aucun nouveau prix. Créez une nouvelle version pour changer ce qui est vendu. Elle part des droits et des prix de celle-ci, en brouillon modifiable.',
        },
        createNewVersion: 'Créer une nouvelle version',
      },
      PriceCopy: {
        title: 'La copie des prix s’est arrêtée',
        description:
          'Les prix de {{name}} v{{version}} étaient copiés vers cette version, et {{copied}} sur {{total}} sont passés. Le reste peut être copié à partir de là où elle s’est arrêtée. Rien n’a été supprimé, et rien n’a été modifié sur {{name}} v{{version}}.',
        copiedHeading: 'Copiés',
        pendingHeading: 'Restent à copier',
        resume: 'Reprendre la copie',
        Toasts: {
          done: 'Prix copiés',
        },
      },
      Commercial: {
        cardTitle: 'Conditions commerciales',
        cardDescription: 'Comment cette version est vendue.',
        inlineEdit: {
          editPricingType: 'Modifier le type de tarification',
          editTrial: 'Modifier l’essai gratuit',
          editPaymentMethod: 'Modifier le moyen de paiement',
          editCtaUrl: 'Modifier l’URL d’appel à l’action',
        },
        Fields: {
          pricingType: 'Type de tarification',
          trial: 'Essai gratuit',
          paymentMethod: 'Moyen de paiement',
          ctaUrl: 'URL d’appel à l’action',
        },
        PricingTypes: {
          FREE: 'Gratuit',
          PAID: 'Payant',
          CUSTOM: 'Sur mesure',
        },
        Values: {
          noTrial: 'Pas d’essai',
          trialDays_one: '{{count}} jour',
          trialDays_other: '{{count}} jours',
          paymentRequired: 'Saisi à l’inscription',
          paymentNotRequired: 'Non requis',
        },
        Form: {
          Descriptions: {
            pricingType:
              'Une version gratuite ou payante peut être achetée en libre-service ; une version sur mesure envoie l’acheteur vers l’URL d’appel à l’action ou vers une conversation.',
            trial:
              'Un abonnement à cette version démarre avec cet essai. Laissez vide pour aucun essai.',
            paymentMethod:
              'L’inscription en libre-service saisit un moyen de paiement avant de s’activer.',
            ctaUrl:
              'Où l’acheteur est envoyé quand cette version ne peut pas être achetée en libre-service : une URL http ou https de 2 048 caractères au plus. Laissez vide pour aucune.',
          },
          Placeholders: {
            trial: '14',
            ctaUrl: 'https://acme.test/contact',
          },
          Errors: {
            trialMin: 'Doit être d’au moins 1',
            trialMax: 'Doit être de 365 au plus',
            trialWhole: 'Saisissez un nombre entier de jours',
            urlScheme: 'Saisissez une URL http ou https',
            urlLength: '2 048 caractères au plus',
          },
        },
      },
      Prices: {
        title: 'Prix',
        tabDescription:
          'Un prix est une chose facturable, et devient une ligne de facture.',
        defaultBadge: 'Par défaut',
        deprecatedOn: 'Déprécié le {{date}}',
        Summary: {
          empty: 'Aucun prix actif pour l’instant',
          or: 'ou',
          overage: '{{price}} au-delà de l’allocation',
        },
        Notes: {
          draft:
            'Les prix d’un brouillon se modifient. Une fois la version publiée, ils deviennent immuables : dépréciez-en un, ou créez une nouvelle version pour changer ce qui est vendu.',
          published:
            'Les prix d’une version publiée sont immuables. Dépréciez un prix pour le retirer, ou créez une nouvelle version pour changer ce qui est vendu. Un prix peut encore être ajouté tant qu’aucun abonnement ne facture cette version.',
          archived:
            'Cette version est retirée de la vente. Ses prix sont immuables et elle n’accepte aucun nouveau prix ; les abonnements qui la facturent continuent de l’être.',
        },
        Actions: {
          add: 'Ajouter un prix',
          edit: 'Modifier',
          editAria: 'Modifier {{label}}',
          deprecate: 'Déprécier',
          deprecateAria: 'Déprécier {{label}}',
        },
        Drawer: {
          titleNew: 'Nouveau prix',
          titleEdit: 'Modifier le prix',
          description:
            '{{name}}, version {{version}}. Un prix devient une ligne de facture.',
          create: 'Créer le prix',
          update: 'Enregistrer le prix',
        },
        Form: {
          Labels: {
            model: 'Forme',
            timing: 'Moment de facturation',
            period: 'Période de facturation',
            currency: 'Devise',
            label: 'Libellé sur la facture',
            amount: 'Montant',
            amountPer: 'Montant par {{unit}}',
            isDefault: 'Prix par défaut de cette période',
          },
          Descriptions: {
            modelLocked:
              'La forme d’un prix ne change plus une fois créé. Dépréciez-le et ajoutez-en un autre pour la changer.',
            timingLocked:
              'Un prix mesuré est toujours facturé à terme échu : l’usage ne peut pas être facturé avant d’avoir eu lieu.',
            period: 'À quelle fréquence le montant est facturé.',
            currency:
              'Une version facture dans une seule devise, fixée par son premier prix.',
            currencyLocked:
              'Cette version facture en {{currency}}, devise fixée par son premier prix.',
            label:
              'Le nom de la ligne sur la facture. Laissé vide, Kaiten en déduit un.',
            amountFlat:
              'Facturé une fois par période. Saisissez le montant dans l’unité de la devise (par exemple 49,00).',
            amountUsage:
              'Appliqué dès la première unité. Saisissez le montant dans l’unité de la devise (par exemple 0,075).',
            amountOverage:
              'Appliqué seulement aux unités au-delà de la limite. Saisissez le montant dans l’unité de la devise (par exemple 0,075).',
            isDefault:
              'Le prix que le catalogue et l’aperçu de facture utilisent pour cette période de facturation. Une période n’en a qu’un.',
          },
          Placeholders: {
            amount: '0,00',
            currency: 'Choisir une devise',
            currencySearch: 'Rechercher une devise',
            label: 'Pro, mensuel',
          },
          livePreview: 'Se lit {{price}}',
          Errors: {
            label: 'Le libellé fait 200 caractères au plus.',
            currency: 'Choisissez une devise prise en charge par Kaiten.',
            amount:
              'Saisissez un montant valide : zéro ou plus, avec au plus 12 décimales au-delà de celles de la devise et 12 chiffres dans sa plus petite unité.',
            meter: 'Choisissez le droit que ce prix mesure.',
            period: 'Choisissez la période de facturation.',
          },
        },
        Deprecate: {
          PlanChangeTarget: {
            looking: 'Recherche des instances concernées…',
            instances:
              'Ces instances sont programmées pour passer à ce prix. Annulez le changement dans l’onglet Facturation de chacune, puis dépréciez le prix :',
            moves: '({{customer}}, à partir du {{date}})',
          },
          title: 'Déprécier « {{label}} » ?',
          descriptionFlat:
            'Les abonnements déjà épinglés à ce prix continuent d’être facturés à partir de lui. Il n’est plus proposé aux nouvelles souscriptions, ni comme cible d’un changement de plan. Cette action est irréversible.',
          descriptionMetered:
            'Ce prix ne produit plus de ligne à partir de la prochaine facture, et il n’est plus proposé. Ce qu’il a déjà facturé ne change pas. Cette action est irréversible.',
          defaultNote:
            'C’est le prix par défaut de sa période : le déprécier retire l’indicateur par défaut dans la même écriture.',
          confirm: 'Déprécier',
        },
        Toasts: {
          created: 'Prix créé',
          updated: 'Prix mis à jour',
          deprecated: 'Prix déprécié',
        },
        Preview: {
          open: 'Aperçu de facture',
          unavailable:
            'Ajoutez d’abord un forfait actif : une facture part toujours d’un forfait.',
          title: 'Aperçu d’une facture',
          description:
            'Ce que facturerait, à son prochain renouvellement, un abonnement à {{name}}, version {{version}}. Rien n’est créé.',
          hint: 'Lancez l’aperçu pour voir la facture.',
          run: 'Lancer l’aperçu',
          addAddOn: 'Ajouter un add-on',
          removeAddOn: 'Retirer l’add-on {{position}}',
          Labels: {
            base: 'Prix de base',
            samples: 'Usage simulé',
            usage: 'Usage',
            instance: 'Instance',
            addOns: 'Add-ons',
            addOn: 'Add-on',
            addOnQuantity: 'Unités',
            voucher: 'Code promo',
          },
          Source: {
            samples: 'Une simulation',
            samplesDetail: 'Saisissez ce que chaque droit a consommé.',
            instance: 'Une instance',
            instanceDetail:
              'Son propre usage depuis le début de sa période de facturation en cours.',
          },
          Descriptions: {
            base: 'Le forfait dont part la facture.',
            samples:
              'Ce que chaque droit a consommé sur la période qui se termine, dans ses propres unités. Laissez un champ vide pour aucun usage.',
            instance:
              'On évalue l’usage qu’elle a fait sur sa période de facturation en cours, ou sur la dernière si elle n’a pas d’abonnement.',
            addOns:
              'Leurs frais pour la période du prix de base et leurs prix mesurés sont inclus, et ce qu’ils accordent relève la limite sur laquelle l’usage simulé est évalué.',
            voucher:
              'La remise d’un code promo actif, appliquée comme le ferait une utilisation. Rien n’est utilisé.',
          },
          Placeholders: {
            quantity: '0',
            instance: 'Choisir une instance',
            instanceLoading: 'Chargement des instances',
            instanceSearch: 'Rechercher une instance',
            addOn: 'Choisir un add-on',
            addOnSearch: 'Rechercher un add-on',
            voucher: 'LANCEMENT-2027',
          },
          Errors: {
            quantity:
              'Saisissez une quantité : zéro ou plus, avec un point pour les décimales.',
            instance: 'Choisissez l’instance à évaluer.',
            addon: 'Choisissez un add-on.',
            addonQuantity: 'Saisissez un nombre entier d’unités, un ou plus.',
            outsideRetention:
              'L’usage avant le {{date}} n’est plus conservé, et la période de cette instance a commencé plus tôt.',
          },
        },
        Table: {
          Columns: {
            price: 'Prix',
            shape: 'Forme',
            meter: 'Mesure',
            amount: 'Montant',
            billed: 'Facturation',
            status: 'Statut',
          },
          empty: 'Cette version n’a pas encore de prix.',
        },
      },
      Table: {
        Columns: {
          name: 'Nom',
          version: 'Version',
          isActive: 'Actif',
          description: 'Description',
          type: 'Type',
          features: 'Fonctionnalités',
        },
        warningDelete:
          "Certaines instances sont toujours associées à cette licence.\nVous devez d'abord mettre à jour leur licence pour vous assurer qu'aucune instance reste liée à la licence actuelle.",
      },
      Mutation: {
        titleNew: 'Nouvelle Licence',
        titleUpdate: 'Modifier la Licence',
        licenseNotFound: 'Licence introuvable',
        Form: {
          mainTitle: 'Informations principales',
          mainDescription:
            'Nom, type, nom de version. Ajoutez ensuite les droits ci-dessous.',
          Labels: {
            name: 'Nom',
            description: 'Description',
            type: 'Type',
            versionName: 'Nom de la version',
            slug: 'Slug',
            features: 'Fonctionnalités',
            createAsDraft: 'Enregistrer comme brouillon',
          },
          Types: {
            Trial: 'Essai',
            Development: 'Développement',
            Paid: 'Payante',
            Community: 'Communauté',
          },
          Placeholders: {
            name: 'Bronze',
            description: 'Fonctionnalités limitées',
            type: 'Sélectionner un type de licence',
            versionName: 'Nom de la version',
            slug: 'bronze-license',
          },
          Descriptions: {
            features: 'Fonctionnalités disponibles dans cette licence',
            slug: 'Généré automatiquement — modifiable.',
            createAsDraft:
              "Un brouillon n'est pas encore en vente : il ne peut pas devenir la version par défaut, et la licence ne le sert pas tant que vous ne l'avez pas publié. Vous pouvez tout de même l'attribuer à une instance pour l'essayer.",
          },
          Errors: {
            name: 'Le nom est requis',
            nameTooLong: 'Un nom compte 100 caractères au plus',
            savedAsDraft:
              'Enregistrée comme brouillon, sans être publiée : {{reason}}',
          },
          createSuccess: 'Licence créée avec succès',
          updateSuccess: 'Licence mise à jour avec succès',
          createButton: 'Créer la Licence',
          updateButton: 'Mettre à jour la Licence',
        },
      },
      Version: {
        titleNew: 'Nouvelle Version',
        titleNewOf: 'Nouvelle version de {{name}}',
        description: 'Créer une nouvelle version de cette licence',
        createButton: 'Créer la Version',
        newVersionButton: 'Nouvelle Version',
        Form: {
          description:
            'Sélectionnez un nom de licence, puis la version existante à utiliser comme base. Le type est hérité de la licence de base.',
          baseLicense: 'Licence de Base',
          selectLicense:
            'Sélectionner un nom de licence pour créer une version',
          Labels: {
            licenseName: 'Nom de la licence',
            versionName: 'Nom de version',
            baseVersion: 'Version de base (existante)',
            copyPrices: 'Copier les prix de la version de base',
          },
          Recovery: {
            baseSource: 'La version de base',
          },
          Descriptions: {
            copyPrices:
              "Chaque prix actif de la version de base est ajouté à la nouvelle, dans le même ordre, une fois ses droits en place. Les abonnements restent sur leur version tant que chacun n'est pas programmé vers la nouvelle.",
          },
          Placeholders: {
            selectLicenseName: 'Sélectionner un nom de licence',
            selectBaseVersion: 'Sélectionner une version de base',
            versionName: 'ex. Dev',
          },
          entitlementsDescription:
            'Droits attachés à cette licence, leur seuil (limite) et leur tolérance de dépassement. Pour le type NUMBER, le seuil est la valeur max; utilisez Illimité ou laissez vide pour ne pas fixer de plafond. La tolérance de dépassement est le pourcentage au-delà du seuil accepté avant de rejeter la consommation : 0 en fait une limite stricte. Quand vous changez la version de base, les droits sont préremplis depuis cette version. Utilisez Réinitialiser pour les vider.',
          Errors: {
            baseLicenseRequired: 'La licence de base est requise',
            licenseNameRequired: 'Le nom de la licence est requis',
            versionNameRequired: 'Le nom de version est requis',
            baseLicenseNotFound: 'Licence sélectionnée introuvable',
          },
          typeInherited:
            'Le type est hérité de la licence de base et ne peut pas être modifié',
        },
      },
      List: {
        licenseName: 'Nom de la licence',
        unknownVersion: 'Version inconnue',
        versionName: 'Nom de version',
        versionCount: '{{count}} version',
        versionCount_other: '{{count}} versions',
        defaultBadge: 'Par défaut : {{version}}',
      },
      Lifecycle: {
        DRAFT: 'Brouillon',
        PUBLISHED: 'Publiée',
        ARCHIVED: 'Archivée',
      },
      LifecycleActions: {
        publish: {
          label: 'Publier',
          title: 'Publier {{name}} v{{version}} ?',
          description:
            'La version est mise en vente et peut devenir la version par défaut. Une licence sans version par défaut sert sa version publiée la plus récente, qui peut être celle-ci.',
          confirm: 'Publier',
          success: 'Version publiée',
          Billing: {
            prices:
              'Ses prix deviennent immuables : ils ne pourront plus qu’être dépréciés.',
            grants:
              'Ses droits sont gelés dès qu’un abonnement facture cette version.',
            others:
              'Les abonnements des autres versions ne sont pas touchés, et rien n’est archivé.',
          },
        },
        archive: {
          label: 'Archiver',
          title: 'Archiver {{name}} v{{version}} ?',
          description:
            "La version est retirée de la vente : la licence ne la sert plus et elle ne peut plus être attribuée à une instance. Les instances qui l'utilisent déjà la conservent. Vous pourrez la désarchiver plus tard.",
          confirm: 'Archiver',
          success: 'Version archivée',
        },
        unarchive: {
          label: 'Désarchiver',
          title: 'Désarchiver {{name}} v{{version}} ?',
          description:
            'La version est remise en vente : elle peut de nouveau être attribuée à des instances et devenir la version par défaut. Une licence sans version par défaut sert sa version publiée la plus récente, qui peut être celle-ci.',
          confirm: 'Désarchiver',
          success: 'Version désarchivée',
        },
        archiveDefaultUnavailable:
          "La version par défaut ne peut pas être archivée. Définissez d'abord une autre version par défaut, ou retirez le défaut.",
      },
      DefaultActions: {
        unset: 'Retirer le défaut',
        setSuccess: 'Version par défaut mise à jour',
        unsetSuccess: 'Version par défaut retirée',
      },
      DeleteDraft: {
        label: 'Supprimer',
        title: 'Supprimer le brouillon {{name}} v{{version}} ?',
        description:
          "Le brouillon et les droits qu'il accorde sont supprimés. Il n'a jamais été en vente : aucun client ne le perd. Une instance qui l'utilise encore empêche la suppression.",
        descriptionBilling:
          "Le brouillon, ses prix et les droits qu'il accorde sont supprimés. Il n'a jamais été en vente : aucun client ne le perd. Une instance qui l'utilise encore empêche la suppression.",
        confirm: 'Supprimer',
        success: 'Brouillon supprimé',
      },
      VersionsTable: {
        Columns: {
          versionName: 'Nom de version',
          version: 'Version',
          type: 'Type',
          lifecycleState: 'État',
          pricingType: 'Tarification',
          default: 'Par défaut',
          instances: 'Instances',
          actions: 'Actions',
        },
        default: 'Par défaut',
        setAsDefault: 'Définir par défaut',
        setDefaultUnavailable:
          'Seule une version publiée peut devenir la version par défaut',
      },
      Detail: {
        Tabs: {
          overview: 'Vue d’ensemble',
        },
        cardTitle: 'Détails de la licence',
        cardDescription:
          'Nom, type, version. Les droits et limites sont gérés ci-dessous.',
        defaultBadge: 'Version par défaut',
        setDefaultButton: 'Définir comme version par défaut',
        setDefaultUnavailable:
          'Seule une version publiée peut devenir la version par défaut',
        Fields: {
          name: 'Nom',
          type: 'Type',
          lifecycleState: 'État',
          version: 'Version',
          description: 'Description',
        },
        Toasts: {
          addEntitlementSuccess: 'Droit ajouté avec succès',
          addEntitlementError: "Erreur lors de l'ajout du droit",
          updateEntitlementSuccess: 'Limite du droit mise à jour avec succès',
          updateEntitlementError:
            'Erreur lors de la mise à jour de la limite du droit',
          removeEntitlementSuccess: 'Droit supprimé avec succès',
          removeEntitlementError: 'Erreur lors de la suppression du droit',
        },
      },
      Entitlements: {
        cardTitle: 'Droits & limites',
        cardDescription:
          'Droits attachés à cette licence, leur seuil (limite) et leur tolérance de dépassement. Pour le type NUMBER, le seuil est la valeur maximale ; utilisez Illimité ou laissez vide pour aucune limite. La tolérance de dépassement est le pourcentage au-delà du seuil accepté avant de rejeter la consommation : 0 en fait une limite stricte.',
        emptyMessage:
          'Aucun droit attaché. Cliquez sur « Ajouter un droit » pour en ajouter un.',
        addButton: 'Ajouter un droit',
        resetButton: 'Réinitialiser',
        removeAction: 'Retirer',
        removeAriaLabel: 'Retirer {{name}}',
        confirmRemoveTitle: 'Retirer {{name}} de cette licence ?',
        confirmRemoveDescription:
          'Les instances de cette licence perdent ce droit jusqu’à ce qu’il soit rajouté.',
        Columns: {
          entitlement: 'Droit',
          type: 'Type',
          threshold: 'Seuil / limite',
          overagePercent: 'Tolérance de dépassement',
          userFacing: 'Visible côté client',
          actions: 'Actions',
        },
        Dialog: {
          title: 'Ajouter un droit',
          description: 'Attacher un nouveau droit à cette licence.',
          entitlementLabel: 'Droit',
          entitlementPlaceholder: 'Sélectionner un droit',
          thresholdLabel: 'Seuil / limite',
          thresholdPlaceholder: 'ex. 1000',
          overagePercentLabel: 'Tolérance de dépassement (%)',
          overagePercentPlaceholder: 'ex. 10',
          maximumAllowedUsage:
            "La consommation est acceptée jusqu'à {{max}} avant d'être rejetée.",
          overagePercentDescription:
            'Pourcentage au-delà du seuil accepté avant de rejeter la consommation, de 0 à 100. Zéro est une limite stricte.',
          booleanLabel: 'Valeur',
          booleanEnabled: 'Activé',
          booleanDisabled: 'Désactivé',
          configLabel: 'Configuration (JSON)',
          cancelButton: 'Annuler',
          addButton: 'Ajouter',
        },
        saveButton: 'Enregistrer',
        cancelButton: 'Annuler',
        thresholdPlaceholder: 'ex. 1000 ou Illimité',
        inlineEditHint: 'Entrée pour enregistrer · Échap pour annuler',
        userFacingSwitch:
          'Afficher {{name}} dans les composants destinés aux clients',
        userFacingHint:
          'Affiché dans les composants destinés aux clients (pages de plans et tarifs). Ce réglage est celui du droit : il vaut pour toutes les licences qui l’accordent.',
        overageNeedsLimit:
          "Définissez d'abord une limite : un droit illimité n'a rien à dépasser.",
        allAttachedHint:
          'Tous les droits du catalogue sont déjà attachés à cette licence.',
        Computed: {
          title: 'Droits calculés',
          description:
            "Un droit combiné n'est pas accordé : c'est la somme pondérée des sources que cette version accorde, calculée à la lecture. Modifiez les droits accordés de ses sources pour changer ce qu'il vaut.",
          Columns: {
            entitlement: 'Droit',
            limit: 'Limite',
            parts: 'Calculé à partir de',
          },
          unlimited: 'Illimité',
          part: '{{weight}} × {{name}} ({{grant}})',
          partUnlimited: '{{weight}} × {{name}} (illimité)',
        },
        thresholdError: 'Le seuil doit être un entier ou Illimité',
        configError: 'La configuration doit être un JSON valide',
        overagePercentPlaceholder: 'ex. 10',
        overagePercentError:
          'La tolérance de dépassement doit être un pourcentage entier de 0 à 32 767',
        Status: {
          enabled: 'Activé',
          disabled: 'Désactivé',
          unlimited: 'Illimité',
          configured: 'Configuré',
          hardLimit: 'Limite stricte',
          softLimit: '+{{percent}} % de dépassement',
        },
      },
    },
    Releases: {
      title: 'Releases',
      titleManagement: 'Gestion des releases',
      subtitle:
        'Gérez les releases, components, zones de déploiement et déploiements sur tous les environnements',
      tabs: {
        releases: 'Releases',
        components: 'Components',
        deploymentZones: 'Zones de déploiement',
        deployments: 'Déploiements',
      },
      Form: {
        createRelease: 'Créer une release',
        createZone: 'Créer une zone de déploiement',
      },
      Releases: {
        title: 'Releases',
        subtitle:
          'Parcourez la vue historique complète des releases, components, zones et instances liées',
        Table: {
          Columns: {
            components: 'Components',
            instances: 'Instances',
          },
          empty: 'Aucune release pour l’instant. Créez-en une pour commencer.',
          componentCount_one: '{{count}} component',
          componentCount_other: '{{count}} components',
          instanceCount_one: '{{count}} instance',
          instanceCount_other: '{{count}} instances',
          zoneCount_one: '{{count}} zone',
          zoneCount_other: '{{count}} zones',
        },
        Dialogs: {
          componentsTitle: 'Components de cette release',
          componentsDescription:
            'Components versionnés inclus dans ce snapshot de release.',
          instancesTitle: 'Instances liées à cette release',
          instancesDescription:
            'Instances actuelles exécutées dans des zones où cette release a déjà été déployée.',
          Columns: {
            customer: 'Customer',
            deploymentZone: 'Zone de déploiement',
            instance: 'Instance',
          },
        },
      },
      Detail: {
        actions: {
          deploy: 'Déployer',
        },
        fallback: {
          noDescription: 'Aucune description fournie.',
        },
        links: {
          openDeploymentZone: 'Ouvrir la zone de déploiement',
          openDeploymentZoneNamed: 'Ouvrir la zone de déploiement {{name}}',
        },
        stats: {
          deploymentZones: 'Zones de déploiement',
          productionZones: 'Zones de production',
          lastDeployment: 'Dernier déploiement',
          never: 'Jamais',
        },
        tabs: {
          overview: 'Vue d’ensemble',
          deploymentZones: 'Zones de déploiement',
        },
        Overview: {
          general: {
            title: 'Informations générales',
            description:
              'Métadonnées de la release et historique d’audit immuable.',
            fields: {
              version: 'Version',
              slug: 'Slug',
              id: 'ID',
              status: 'Statut',
              description: 'Description',
            },
            audit: {
              createdAt: 'Créée le',
              by: 'par',
            },
          },
          deployment: {
            title: 'Couverture de déploiement',
            description:
              'Couverture par type de zone, avec un accès direct aux zones liées.',
            fields: {
              totalZones: 'Zones liées',
            },
            empty:
              'Aucune zone de déploiement n’est encore liée à cette release.',
          },
          components: {
            title: 'Components',
            description: 'Ce que cette release embarque, figé à sa création.',
            columns: {
              name: 'Nom',
              version: 'Version',
              description: 'Description',
            },
            empty: 'Cette release ne contient aucun component.',
          },
          features: {
            title: 'Fonctionnalités',
            description:
              'Les fonctionnalités que l’on a notées comme livrées par cette release.',
            needsScope:
              'Afficher les fonctionnalités de cette release demande le scope read:features, que votre session n’a pas.',
            empty: 'Aucune fonctionnalité n’est encore liée à cette release.',
            unlink: 'Délier',
            unlinkAria: 'Délier de la fonctionnalité {{name}}',
            Dialog: {
              description:
                'Choisissez une fonctionnalité que cette release livre.',
              nothingLeft:
                'Cette release est déjà liée à toutes les fonctionnalités non archivées.',
              Descriptions: {
                feature:
                  'Les fonctionnalités archivées et celles déjà liées ne sont pas proposées.',
              },
            },
            Unlink: {
              title: 'Délier de « {{name}} » ?',
              description:
                'Le lien prend fin. Il reste dans l’historique de la fonctionnalité, et la release pourra être liée de nouveau.',
              confirm: 'Délier',
            },
            Toasts: {
              linked: 'Liée à la fonctionnalité {{name}}',
              unlinked: 'Déliée de la fonctionnalité {{name}}',
            },
          },
          releaseNote: {
            title: 'Notes de release',
            description: 'Rédigées avec la release, à sa création.',
          },
        },
        DeploymentZones: {
          title: 'Zones de déploiement liées',
          description:
            'Zones actuellement liées à cette release par un déploiement actif.',
          emptyTitle: 'Déployée nulle part pour l’instant',
          emptyDescription:
            'Choisissez une zone de déploiement où exécuter cette release.',
          emptyCta: 'Déployer sur une zone',
        },
      },
      Deployments: {
        title: 'Déploiements',
        subtitle:
          'Pilotez les releases courantes sur les zones de déploiement et préparez la prochaine version',
        Form: {
          title: 'Créer une release',
          description:
            'Créez une nouvelle release depuis zéro ou à partir d’une release existante, puis sélectionnez, créez et mettez à jour les components qu’elle doit contenir.',
          Steps: {
            base: 'Base de release',
            metadata: 'Informations',
            components: 'Components',
          },
          Buttons: {
            next: 'Suivant',
            back: 'Retour',
          },
          steps: {
            base: {
              title: 'Choisir une base de release',
              description:
                'Partez de zéro ou héritez des components d’une release existante avant de préparer la nouvelle version.',
            },
            metadata: {
              title: 'Release Informations',
              description:
                'Définissez la version et la description de cette release.',
            },
            inherited: {
              title: 'Components hérités',
              description:
                'Passez en revue les components copiés depuis la release de base et modifiez ou supprimez ceux qui changent dans cette version.',
            },
            select: {
              title: 'Sélectionner des components existants',
              description:
                'Ajoutez à cette release des components déjà présents dans le catalogue partagé.',
            },
            add: {
              title: 'Créer des components',
              description:
                'Créez les nouveaux components qui apparaissent pour la première fois dans cette release.',
            },
          },
          modes: {
            scratch: {
              title: 'Partir de zéro',
              description:
                'Créez une release sans component hérité. Vous pourrez ensuite sélectionner des components existants ou en créer de nouveaux.',
            },
            existing: {
              title: 'Utiliser une release existante',
              description:
                'Partez d’une release précédente, révisez les components hérités, ajoutez des components déjà présents dans le catalogue et créez-en de nouveaux si besoin.',
            },
          },
          previousRelease: 'Release précédente',
          selectPreviousRelease: 'Sélectionner une release de base',
          clearPreviousRelease: 'Effacer la release de base',
          changeBaseDialog: {
            title: 'Réinitialiser les changements de components ?',
            description:
              'Changer la release de base supprimera les sélections, les modifications en cours sur les components ainsi que les nouveaux components ajoutés. Les métadonnées de la release seront conservées.',
            confirm: 'Réinitialiser les changements',
          },
          inheritedComponentsTitle: 'Components hérités',
          inheritedComponentsDescription:
            'Components copiés depuis {{version}}.',
          noPreviousReleaseSelected:
            'Choisissez une release précédente pour hériter de ses components, ou partez d’une release vide.',
          noInheritedComponents:
            'Cette release de base ne contient encore aucun component.',
          selectComponentsTitle: 'Components disponibles',
          selectComponentsDescription:
            'Choisissez les components existants du catalogue partagé à inclure dans cette release.',
          selectedComponentsCount_one: '{{count}} sélectionné',
          selectedComponentsCount_other: '{{count}} sélectionnés',
          noAvailableComponents:
            'Aucun component standalone n’est encore disponible. Créez-en un à l’étape suivante si besoin.',
          noMatchingComponents:
            'Aucun component ne correspond à cette recherche.',
          searchComponentsPlaceholder: 'Rechercher des components...',
          editComponent: 'Modifier',
          deleteComponent: 'Supprimer',
          revertComponent: 'Annuler',
          componentRemoved:
            'Ce component sera supprimé de la nouvelle release.',
          addComponentsTitle: 'Nouveaux components',
          addComponentsDescription:
            'Créez les components qui apparaissent pour la première fois dans cette release.',
          addComponentDescription:
            'Définissez les métadonnées d’un component créé depuis ce wizard de release.',
          addComponent: 'Ajouter un component',
          noAddedComponents:
            'Aucun nouveau component pour le moment. Ajoutez-en un si cette release doit créer un nouveau component.',
          newComponentLabel: 'Nouveau component {{index}}',
          statuses: {
            edited: 'Modifié',
            removed: 'Supprimé',
          },
          componentPatchesTitle: 'Patches de components',
          componentPatchesDescription:
            'Ajoutez, mettez à jour ou retirez des components par-dessus la release héritée.',
          componentPatchesAddOnly:
            'Sans release précédente, seuls les patches d’ajout sont disponibles.',
          addPatch: 'Ajouter un patch',
          noComponentPatches:
            'Aucun patch de component pour le moment. Ajoutez-en un si cette release fait évoluer le catalogue.',
          patchLabel: 'Patch {{index}}',
          operation: 'Opération',
          component: 'Component',
          selectComponent: 'Sélectionner un component',
          componentSlug: 'Slug du component',
          componentNamePlaceholder: 'API Gateway',
          operations: {
            add: 'Ajouter un component',
            update: 'Mettre à jour un component',
            remove: 'Retirer un component',
          },
          basedOn: 'Basé sur {{version}}',
          Columns: {
            name: 'Nom',
            version: 'Version',
            source: 'Source',
            actions: 'Actions',
          },
          sources: {
            new: 'Nouveau',
            catalog: 'Catalogue',
            inherited: 'Hérité',
          },
          componentsCard: {
            title: 'Components',
            description: 'Gérez les components inclus dans cette release.',
            addFromCatalog: 'Ajouter depuis le catalogue',
            createNew: 'Créer un nouveau',
            emptyMessage:
              'Aucun component pour le moment. Ajoutez depuis le catalogue ou créez-en un nouveau.',
            missingSlug:
              'Ce component n’a pas encore de slug ; actualisez le catalogue ou recréez-le.',
          },
          addCatalogDialog: {
            title: 'Ajouter des components du catalogue',
            description:
              'Sélectionnez des components existants à inclure dans cette release.',
            addButton_one: 'Ajouter {{count}} component',
            addButton_other: 'Ajouter {{count}} components',
          },
          createComponentDialog: {
            title: 'Créer un nouveau component',
            description:
              'Définissez un component qui sera créé avec cette release.',
            namePlaceholder: 'API Gateway',
            createButton: 'Créer le component',
          },
        },
      },
      Components: {
        title: 'Components',
        subtitle:
          'Parcourez et créez des components versionnés sur votre plateforme, y compris ceux liés aux releases',
        Actions: {
          create: 'Créer un component',
        },
        Stats: {
          totalComponents: 'Total des components',
          releasesUsingComponents: 'Releases avec components',
          sharedAcrossReleases: 'Partagés entre releases',
          versionedComponents: 'Components versionnés',
        },
        Form: {
          titleCreate: 'Créer un component',
          titleEdit: 'Modifier le component',
          Labels: {
            name: 'Nom',
            version: 'Version',
            slug: 'Slug',
            description: 'Description',
          },
          Placeholders: {
            name: 'API Gateway',
            version: 'v1.2.3',
            slug: 'api-gateway',
            description:
              'Route le trafic tenant vers les API REST et GraphQL publiques',
          },
          Descriptions: {
            name: 'Nom lisible du component.',
            version:
              'Version affichée dans le catalogue et les flux de release.',
            slug: 'Généré automatiquement — modifiable.',
            description: 'Contexte optionnel affiché dans le catalogue.',
          },
          Errors: {
            nameRequired: 'Le nom est requis',
            versionRequired: 'La version est requise',
          },
        },
        Table: {
          Columns: {
            name: 'Nom',
            version: 'Version',
            releases: 'Releases',
            createdAt: 'Créé',
            createdBy: 'Créé par',
          },
          releaseCount_one: '{{count}} release',
          releaseCount_other: '{{count}} releases',
          versionCount_one: '{{count}} version',
          versionCount_other: '{{count}} versions',
          versionsOf: 'Versions de {{name}}',
          empty: "Aucun component pour l'instant. Créez-en un pour commencer.",
        },
        Dialog: {
          title: 'Releases pour {{name}}',
          description: 'Liste de toutes les releases qui incluent ce component',
          Columns: {
            release: 'Release',
            status: 'Statut',
            created: 'Créé',
          },
        },
        fallback: {},
        Success: {
          created: 'Component créé avec succès',
          updated: 'Component mis à jour avec succès',
        },
      },
      DeploymentZones: {
        title: 'Zones de déploiement',
        subtitle:
          'Gérez les environnements dans lesquels les releases sont préproduites et déployées',
        Table: {
          releaseCount_one: '{{count}} release',
          releaseCount_other: '{{count}} releases',
          instanceCount_one: '{{count}} instance',
          instanceCount_other: '{{count}} instances',
        },
        Dialogs: {
          releasesTitle: 'Historique des releases de cette zone',
          releasesDescription:
            'Releases déjà déployées dans cette zone de déploiement.',
          instancesTitle: 'Instances de cette zone',
          instancesDescription:
            'Instances actuellement liées à cette zone de déploiement.',
        },
        Detail: {
          fallback: {
            noDescription: 'Aucune description fournie.',
          },
          inlineEdit: {
            editName: 'Modifier le nom',
            editType: 'Modifier le type',
            editDescription: 'Modifier la description',
            editMetadata: 'Modifier les métadonnées',
            editMetadataField: 'Modifier {{field}}',
            nameRequired: 'Saisissez un nom.',
            descriptionRequired: 'Saisissez une description.',
          },
          links: {
            openZone: 'Ouvrir la zone',
          },
          stats: {
            type: 'Type',
            currentRelease: 'Release courante',
            metadataKeys: 'Clés de métadonnées',
            sharedReleaseZones: 'Zones sur la même release',
          },
          status: {
            deployed: 'Déployée',
            notDeployed: 'Non déployée',
          },
          tabs: {
            overview: 'Vue d’ensemble',
            peers: 'Zones sœurs',
          },
          Overview: {
            general: {
              title: 'Informations générales',
              description:
                'Identité de la zone de déploiement et historique d’audit immuable.',
              fields: {
                slug: 'Slug',
                id: 'ID',
              },
              audit: {
                createdAt: 'Créée le',
                updatedAt: 'Mise à jour le',
                by: 'par',
              },
            },
            release: {
              title: 'Release courante',
              description:
                'Release actuellement associée à cette zone de déploiement.',
            },
            features: {
              title: 'Métadonnées de features',
              empty:
                'Aucune métadonnée de features configurée pour cette zone.',
            },
          },
          Peers: {
            title: 'Zones sœurs',
            description:
              'Les autres zones de déploiement qui exécutent actuellement la même release.',
            empty: 'Aucune autre zone de déploiement n’exécute cette release.',
            notDeployedTitle: 'Aucune zone sœur',
            notDeployedDescription:
              'Aucune release n’est encore liée à cette zone : impossible de déterminer ses zones sœurs.',
          },
        },
      },
    },
    EntitlementGroups: {
      Mutation: {
        titleNew: 'Nouveau groupe de droits',
        Form: {
          inlineDescription:
            'Créez un nouveau groupe et associez-le immédiatement à ce droit.',
          Labels: {
            name: 'Nom',
            description: 'Description',
          },
          Placeholders: {
            name: 'Quotas d’usage',
            description: 'Description optionnelle',
          },
          Descriptions: {
            name: 'Le libellé affiché dans les filtres de droits',
            description: 'Contexte optionnel pour les administrateurs',
          },
          createButton: 'Créer le groupe',
          updateButton: 'Mettre à jour le groupe',
        },
      },
    },
    Entitlements: {
      title: 'Droits',
      subtitle: 'Fonctionnalités et limites accordées par vos licences',
      Table: {
        Columns: {
          name: 'Nom',
          description: 'Description',
          groups: 'Groupes',
          type: 'Type',
          usageSource: "Source de l'usage",
          aggregationMethod: "Méthode d'agrégation",
        },
      },
      Delete: {
        checkingLicenses: 'Vérification des licences qui accordent ce droit…',
        grantedByLicenses_one:
          'Ce droit est accordé par {{count}} licence. Retirez-le de cette licence avant de le supprimer.',
        grantedByLicenses_other:
          'Ce droit est accordé par {{count}} licences. Retirez-le de ces licences avant de le supprimer.',
      },
      Mutation: {
        titleNew: 'Nouveau Droit',
        deleteSuccess: 'Droit supprimé avec succès',
        Form: {
          mainTitle: 'Informations principales',
          Labels: {
            name: 'Nom',
            slug: 'Slug',
            description: 'Description',
            groups: 'Groupes',
            type: 'Type',
            aggregationMethod: "Méthode d'agrégation",
            limitScope: "La limite s'applique à",
            icon: 'Icône',
            userFacing: 'Visible côté client',
            displayOrder: "Ordre d'affichage",
            units: 'Unités',
            unitSingular: 'Unité (singulier)',
            unitPlural: 'Unité (pluriel)',
            saleUnitsToggle:
              'La fonctionnalité est vendue dans une unité différente',
            saleUnitSingular: 'Unité de vente (singulier)',
            saleUnitPlural: 'Unité de vente (pluriel)',
            saleUnitFactor: 'Calcul',
            saleUnitFactorOne: 'Une unité de vente',
            saleUnitFactorValue: 'Unités de base par unité de vente',
            resetPeriod: "Remise à zéro de l'usage",
            resetAnchor: 'Fenêtre alignée sur',
            usageSource: "Source de l'usage",
            sources: 'Sources',
            sourceEntitlement: 'Droit',
            sourceWeight: 'Poids',
            combinedWindow: "Fenêtre d'usage",
          },
          Placeholders: {
            name: 'Nom du droit',
            slug: 'appels-api',
            description: 'Description du droit',
            groups: 'Rechercher ou créer des groupes',
            groupSearch: 'Rechercher des groupes',
            type: 'Sélectionner un type',
            aggregationMethod: "Sélectionner une méthode d'agrégation",
            limitScope: "Choisir à quoi la limite s'applique",
            displayOrder: '0',
            unitSingular: 'siège',
            unitPlural: 'sièges',
            saleUnitSingular: 'pack',
            saleUnitPlural: 'packs',
            saleUnitFactor: '3',
            resetPeriod: 'Choisir une cadence de remise à zéro',
            resetAnchor: 'Choisir un alignement de fenêtre',
            usageSource: "Sélectionner une source d'usage",
            sourceEntitlement: 'Choisir un droit',
            sourceEntitlementSearch: 'Rechercher des droits',
            sourceWeight: '1',
          },
          Descriptions: {
            name: 'Le nom du droit',
            slugGenerated:
              'Facultatif. Laissé vide, il est construit à partir du nom (minuscules, mots reliés par des tirets) suivi de 6 caractères aléatoires, ex. « {{example}} ». Il ne pourra plus être modifié.',
            slugSet:
              'Utilisé tel quel : lettres minuscules, chiffres et tirets (2 à 100 caractères), unique dans votre organisation. Il ne pourra plus être modifié.',
            description: 'Une description détaillée de ce que ce droit fournit',
            groups:
              'Associez ce droit à un ou plusieurs groupes pour le filtrage et le reporting.',
            type: 'Le type de droit (Booléen, Nombre ou Config)',
            aggregationMethod:
              "Comment plusieurs événements d'utilisation sont combinés",
            limitScope:
              "Un compteur par instance mesure l'instance entière face à la limite. Un compteur par ressource donne à chaque ressource de l'instance (un concurrent, une source, un projet) son propre compteur face à la même limite ; aucun prix ne peut le mesurer, et un droit combiné ne peut pas l'additionner. Ce choix ne pourra plus être modifié.",
            limitScopeCombined:
              'Un droit combiné additionne des compteurs qui s’appliquent à l’instance entière : il compte donc lui aussi par instance.',
            icon: 'Choisissez une icône pour représenter ce droit',
            userFacing:
              'Affiche ce droit dans les composants destinés aux clients (pages de plans et tarifs) et dans le portail client',
            displayOrder:
              'Ordre de tri dans les composants destinés aux clients (les valeurs les plus basses apparaissent en premier)',
            resetPeriod:
              "À quelle fréquence le compteur d'usage repart de zéro. Un compteur à vie ne se réinitialise jamais, et la cadence et son alignement ne peuvent être posés qu'une seule fois, sans jamais changer.",
            resetPeriodLocked:
              "La cadence est figée une fois posée : l'usage déjà stocké deviendrait ininterprétable si elle changeait.",
            resetAnchor:
              "Les fenêtres calendaires commencent sur les frontières du calendrier UTC. Les fenêtres « début de licence » sont calées sur la date de début de licence propre à chaque instance. Les fenêtres « date de facturation » sont calées sur l'ancre de facturation de l'abonnement de l'instance, et sur la date de début de licence pour une instance sans abonnement. Elles demandent une cadence mensuelle ou annuelle.",
            resetAnchorLocked:
              "L'alignement est figé avec la cadence une fois posé : l'usage déjà compté appartient à des fenêtres qu'un autre alignement découperait autrement.",
            resetPeriodLatest:
              "L'agrégation « Dernier » ne conserve que la valeur la plus récente : elle ne peut pas être combinée à une remise à zéro périodique.",
            usageSource:
              "Calculé : votre code envoie l'usage et Kaiten replie chaque envoi. Combiné : la somme pondérée de l'usage d'autres droits, calculée à la lecture et pour l'affichage seulement. Ce choix ne peut plus changer ensuite.",
            sources:
              "Les droits que celui-ci additionne, chacun avec un poids : une unité d'une source vaut ce nombre d'unités ici. Les poids n'ont pas à totaliser 1. Pour ne montrer qu'un seul chiffre aux clients, désactivez « Visible côté client » sur les sources et activez-le ici.",
            combinedWindow:
              "Un droit combiné prend la fenêtre d'usage que ses sources partagent. Elle ne se choisit pas.",
            combinedWindowEmpty: 'Choisissez les sources pour voir la fenêtre.',
          },
          Icon: {
            trigger: 'Choisir une icône',
            search: 'Rechercher des icônes…',
            empty: 'Aucune icône trouvée',
            clear: "Retirer l'icône",
          },
          Actions: {
            createGroup: 'Créer "{{name}}"',
            creatingGroup: 'Création de "{{name}}"',
            removeGroup: 'Retirer le groupe {{name}}',
          },
          Empty: {
            noGroupsSelected: 'Aucun groupe sélectionné',
            noGroupResults: 'Aucun groupe correspondant',
          },
          Units: {
            fallbackSingular: 'unité',
            fallbackPlural: 'unités',
          },
          Errors: {
            name: 'Le nom est requis',
            slug: 'Utilisez uniquement des lettres minuscules, des chiffres et des tirets (2 à 100 caractères), sans tiret au début ni à la fin',
            unitPair: "Renseignez le singulier et le pluriel de l'unité",
            saleUnitTrio:
              "Renseignez les libellés de l'unité de vente et le facteur de conversion ensemble",
            saleUnitRequiresBase:
              "Les unités de vente nécessitent les libellés de l'unité de base",
            saleUnitFactor: 'Le facteur de conversion doit être supérieur à 0',
            unitLabelTooLong:
              "Les libellés d'unité sont limités à 100 caractères",
            displayOrder: 'Saisissez un nombre entier',
            resetAnchorCadence:
              'La date de facturation demande une cadence mensuelle ou annuelle. Choisissez un autre alignement ou une autre cadence.',
            slugConflict:
              'Un autre droit de l’organisation a déjà ce slug. Choisissez-en un autre.',
            sourcesMin: 'Choisissez au moins deux droits à additionner.',
            sourceRequired: 'Choisissez un droit.',
            sourceDuplicate:
              'Chaque droit ne peut être additionné qu’une fois.',
            sourceWeight:
              'Saisissez un poids supérieur à 0, avec au plus 8 chiffres avant la virgule et 10 après.',
          },
          Refusals: {
            immutableResetAnchor:
              "L'alignement des fenêtres d'usage a été posé une fois et ne peut plus changer. Fermez le formulaire et rouvrez le droit pour voir ce qu'il contient maintenant.",
            immutableResetPeriod:
              "La cadence de remise à zéro a été posée une fois et ne peut ni changer ni être retirée. Fermez le formulaire et rouvrez le droit pour voir ce qu'il contient maintenant.",
            sourceWindowMismatch:
              "Les sources ne partagent pas une même fenêtre d'usage. Un droit combiné additionne des sources qui se remettent à zéro à la même cadence et au même alignement, ou qui sont toutes des compteurs à vie.",
            sourceUnsupportedAggregation:
              "Une source doit être agrégée par Somme ou Comptage : une somme pondérée d'une moyenne, d'un minimum, d'un maximum ou d'une dernière valeur n'a pas de sens.",
            sourceIsCombined:
              'Une source ne peut pas être elle-même un droit combiné : un droit combiné n’en additionne pas un autre.',
            sourceIsPerResource:
              'Une source ne peut pas compter par ressource : un droit combiné additionne des compteurs qui s’appliquent à l’instance entière.',
            sourceUnsupportedType:
              'Une source doit être un droit de type Nombre ou Crédit.',
            sourceNotFound:
              "L'une des sources n'existe plus. Choisissez-en une autre.",
            sourceWindowLocked:
              "Ce droit est une source d'un droit combiné, dont les sources partagent une même fenêtre d'usage : il ne peut donc pas prendre de cadence de remise à zéro. Retirez-le d'abord du droit combiné, ou gardez-le en compteur à vie.",
            combinedLimitScope:
              'Un droit combiné compte par instance : il additionne des compteurs qui s’appliquent à l’instance entière. Un droit qui compte par ressource a un usage calculé.',
          },
          Notices: {
            resetAnchorBackToCalendar:
              "L'alignement est revenu sur le calendrier : la date de facturation demande une cadence mensuelle ou annuelle.",
          },
          Hints: {
            resetAnchorBillingPeriod:
              "Avec la date de facturation, les fenêtres suivent la date de facturation d'une instance qui a un abonnement en cours, et la date de début de licence sinon. Quand la date de facturation change, par exemple à la conversion d'un essai, à un nouvel abonnement ou à une annulation, la fenêtre en cours se termine plus tôt et l'usage repart de zéro dans la suivante.",
            combinedRevalue:
              "L'enregistrement revalorise le présent. L'usage et la limite sont calculés à la lecture : une nouvelle source ou un nouveau poids change ce que chaque client lit, aussitôt, fenêtre en cours comprise.",
          },
          Steps: {
            identity: 'Informations du droit',
            type: 'Configuration du type',
          },
          Recovery: {
            viewList: 'Voir la liste',
          },
          createButton: 'Créer le Droit',
          createSuccess: 'Droit créé avec succès',
          updateSuccess: 'Droit mis à jour avec succès',
          sourceRow: 'Source {{position}}',
          removeSource: 'Retirer la source {{position}}',
          addSource: 'Ajouter une source',
        },
      },
      Detail: {
        active: 'Actif',
        editName: 'Modifier le nom',
        loading: 'Chargement...',
        stats: {
          linkedLicenses: {
            label: 'Licences liées',
            helper: 'Licences contenant ce droit',
            helperCombined: 'Licences accordant une source',
          },
          licenseAlerts: {
            label: 'Alertes de licence',
            near: 'Proches de la limite',
            over: 'Au-delà de la limite',
            ratio: '{{percent}} % des licences liées',
          },
          unlimitedMappings: {
            label: 'Associations illimitées',
            helper: 'Licences liées sans limite',
          },
          impactScope: {
            label: "Périmètre d'impact",
            customers_one: 'client impacté',
            customers_other: 'clients impactés',
            atRisk_one: 'instance à risque',
            atRisk_other: 'instances à risque',
          },
        },
        Customers: {
          coverageTable: {
            title: 'Couverture par client',
            description:
              'Impact, alertes et saturation maximale observée, client par client.',
            empty: 'Aucune donnée de couverture client pour ce droit.',
            columns: {
              customer: 'Client',
              impactedInstances: 'Instances impactées',
              near: 'Proches',
              over: 'Dépassées',
              maxUsage: 'Usage maximal',
              mostExposedLicense: 'Licence la plus exposée',
            },
          },
        },
        Usage: {
          noCaps:
            "Aucune licence liée ne plafonne ce droit : il n'y a pas encore de saturation à mesurer.",
          saturationBuckets: {
            title: 'Tranches de saturation',
            description:
              'Répartition globale de la saturation des instances pour ce droit.',
          },
          topRiskLicenses: {
            title: 'Licences les plus à risque',
            description:
              "Licences classées par ratio d'usage observé le plus élevé.",
            empty: 'Aucune licence à risque détectée.',
            instances_one: 'instance impactée',
            instances_other: 'instances impactées',
          },
          atRiskInstances: {
            title: 'Instances à risque',
            description:
              'Instances actuellement proches ou au-delà du seuil pour ce droit.',
            empty:
              "Aucune instance n'est actuellement proche ou au-delà de la limite.",
            lifetime: 'À vie',
            unlimited: 'Illimité',
            softLimitHint: '(+{{percent}} % de dépassement)',
            softLimitDescription:
              "Limite souple : l'utilisation est acceptée jusqu'à {{max}} avant d'être rejetée.",
            columns: {
              instance: 'Instance',
              customer: 'Client',
              license: 'Licence',
              usage: 'Usage',
              threshold: 'Seuil',
              currentPeriod: 'Fenêtre courante',
              saturation: 'Saturation',
              status: 'Statut',
            },
          },
        },
        inlineEdit: {
          editDescription: 'Modifier la description',
          editUserFacing: 'Changer la visibilité',
          editDisplayOrder: "Modifier l'ordre d'affichage",
          editWarningThreshold: "Modifier le seuil d'alerte",
          editGroups: 'Modifier les groupes',
          editBaseUnit: "Modifier l'unité de base",
          editSaleUnit: "Modifier l'unité de vente",
          editResetPeriod: 'Modifier la remise à zéro',
          editSources: 'Modifier les sources',
          sourcesDialogTitle: 'Modifier les sources',
          thresholdInvalid: 'Saisissez un nombre entier de 0 à 100.',
          thresholdValue: '{{percent}} %',
          thresholdOff: 'Désactivé',
          resetPeriodOnce:
            'La cadence et son alignement se définissent une seule fois et ne peuvent ensuite être ni modifiés ni retirés.',
        },
        iconDialog: {
          title: 'Choisir une icône',
          editLabel: "Modifier l'icône",
        },
        tabs: {
          overview: 'Vue d’ensemble',
          usage: 'Usage',
        },
        fallback: {
          unit: 'événements',
          noDescription: 'Aucune description fournie.',
          notAvailable: 'n/a',
        },
        Overview: {
          general: {
            title: 'Informations générales',
            description:
              'Métadonnées principales du droit alignées avec le contrat de schéma.',
            fields: {
              name: 'Nom',
              type: 'Type',
              aggregationMethod: "Méthode d'agrégation",
              usageSource: "Source de l'usage",
              limitScope: "La limite s'applique à",
              resetPeriod: "Remise à zéro de l'usage",
              resetPeriodDerived:
                "Remise à zéro de l'usage (celle de ses sources)",
              resetAnchor: 'Fenêtre alignée sur',
              resetAnchorDerived: 'Fenêtre alignée sur (celle de ses sources)',
              baseUnit: 'Unité de base',
              saleUnit: 'Unité de vente',
              calculation: 'Calcul',
              userFacing: 'Visible côté client',
              groups: 'Groupes',
              description: 'Description',
            },
            values: {
              visible: 'Visible',
              hidden: 'Masqué',
            },
            unitPair: '{{singular}} / {{plural}}',
            calculationFormula: '1 {{saleUnit}} = {{factor}} {{baseUnit}}',
            audit: {
              createdAt: 'Créé le',
              updatedAt: 'Dernière mise à jour',
              by: 'par',
            },
          },
          licenses: {
            title: 'Licences liées',
            description: 'Ce que chaque licence accorde pour ce droit.',
            empty: "Aucune licence n'accorde encore ce droit.",
            descriptionCombined:
              'Ce que chaque licence accorde des sources de ce droit, additionnées avec leurs poids.',
            emptyCombined:
              "Aucune licence n'accorde encore une source de ce droit.",
            instances_one: 'instance',
            instances_other: 'instances',
            more_one: 'Afficher {{count}} autre licence',
            more_other: 'Afficher {{count}} autres licences',
          },
          features: {
            title: 'Fonctionnalités',
            description: 'Les fonctionnalités que ce droit accorde.',
            empty: 'Aucune fonctionnalité n’est encore liée à ce droit.',
            emptyCombined:
              'Un droit combiné n’est jamais accordé, donc aucune fonctionnalité ne lui est liée. Les fonctionnalités sont liées à ses sources.',
            needsScope:
              'Afficher les fonctionnalités de ce droit demande le scope read:features, que votre session n’a pas.',
            unlink: 'Délier',
            unlinkAria: 'Délier de la fonctionnalité {{name}}',
            Dialog: {
              description:
                'Choisissez une fonctionnalité que ce droit accorde.',
              nothingLeft:
                'Ce droit est déjà lié à toutes les fonctionnalités non archivées.',
              Descriptions: {
                feature:
                  'Les fonctionnalités archivées et celles déjà liées ne sont pas proposées.',
              },
            },
            Unlink: {
              title: 'Délier de « {{name}} » ?',
              description:
                'Le lien prend fin. Il reste dans l’historique de la fonctionnalité, et le droit pourra être lié de nouveau.',
              confirm: 'Délier',
            },
            Toasts: {
              linked: 'Lié à la fonctionnalité {{name}}',
              unlinked: 'Délié de la fonctionnalité {{name}}',
            },
          },
          sources: {
            title: 'Sources',
            description:
              "L'usage et la limite sont calculés à la lecture, comme la somme pondérée de ces droits. Rien n'est stocké pour la somme et rien n'est appliqué sur elle : chaque source garde sa propre limite.",
            empty: "Ce droit n'a aucune source.",
            columns: {
              name: 'Droit',
              slug: 'Slug',
              weight: 'Poids',
              unit: 'Unité',
            },
          },
          contract: {
            title: 'Contrat de calcul',
            description:
              "Comment les événements d'ingestion sont transformés en usage de droit.",
            fields: {
              eventKey: 'Clé événement',
              unit: 'Unité',
              aggregationMethod: 'Agrégation',
            },
            formula: {
              title: 'Formule',
            },
          },
          payload: {
            title: 'Aperçu du payload API',
            description:
              'Capture des champs de schéma utilisés par les endpoints create/update.',
          },
        },
      },
      EntitlementTypes: {
        BOOLEAN: 'Booléen',
        NUMBER: 'Nombre',
        CONFIG: 'Config',
        NUMBER_AI_CREDIT: 'Crédit IA',
      },
      AggregationMethods: {
        COUNT: 'Comptage',
        SUM: 'Somme',
        AVERAGE: 'Moyenne',
        MIN: 'Minimum',
        MAX: 'Maximum',
        LATEST: 'Dernier',
      },
      UsageSources: {
        CALCULATED_USAGE: 'Calculé',
        COMBINED_USAGE: 'Combiné',
        combinedUnavailable: 'Combiné (pas avec un compteur par ressource)',
      },
      LimitScopes: {
        INSTANCE: 'Un compteur par instance',
        RESOURCE: 'Un compteur par ressource',
      },
      ResetPeriods: {
        NONE: 'Jamais (à vie)',
        HOUR: 'Toutes les heures',
        DAY: 'Tous les jours',
        WEEK: 'Toutes les semaines',
        MONTH: 'Tous les mois',
        YEAR: 'Tous les ans',
      },
      ResetAnchors: {
        CALENDAR: 'Calendrier',
        LICENSE_START: 'Date de début de licence',
        BILLING_PERIOD: 'Date de facturation',
        billingPeriodUnavailable:
          'Date de facturation (mensuelle ou annuelle seulement)',
      },
    },
    Features: {
      title: 'Fonctionnalités',
      subtitle:
        'Ce que votre produit promet, livre et retire, fonctionnalité par fonctionnalité.',
      List: {
        Columns: {
          name: 'Nom',
          stage: 'Étape',
          target: 'Cible',
          tags: 'Tags',
          since: 'Depuis',
          created: 'Créée',
        },
        Empty: {
          title: 'Aucune fonctionnalité pour l’instant',
          description:
            'Une fonctionnalité est ce que votre produit promet, livre ou retire. Elle a une étape, une cible si vous en fixez une, et l’historique de chacun de ses changements.',
          filteredTitle: 'Aucune fonctionnalité ne correspond',
          filteredDescription:
            'Aucune fonctionnalité ne correspond à cette recherche ou à ces filtres.',
        },
        Filters: {
          search: 'Recherche',
          searchPlaceholder: 'Nom ou slug',
          stage: 'Étape',
          tags: 'Tags',
          clear: 'Effacer les filtres',
        },
        moreTags_one: '{{count}} autre tag : {{tags}}',
        moreTags_other: '{{count}} autres tags : {{tags}}',
        new: 'Créer une fonctionnalité',
        Actions: {
          changeStage: 'Changer l’étape de {{name}}',
          delete: 'Supprimer {{name}}',
          deleteForbidden:
            'Cette fonctionnalité a déjà quitté une fois l’étape Planifiée : elle ne peut plus qu’être archivée.',
          deleteForbiddenArchived:
            'Une fonctionnalité archivée reste dans l’historique et ne peut pas être supprimée.',
        },
      },
      Detail: {
        Actions: {
          changeStage: 'Changer d’étape',
          archive: 'Archiver',
        },
        inlineEdit: {
          editName: 'Modifier le nom',
          editDescription: 'Modifier la description',
          addDescription: 'Ajouter une description',
          editTags: 'Modifier les tags',
          editTarget: 'Modifier la cible',
        },
        Details: {
          title: 'Détails',
          description:
            'Ce qui identifie cette fonctionnalité, et quand elle a été créée puis mise à jour pour la dernière fois.',
          Fields: {
            slug: 'Slug',
            description: 'Description',
            tags: 'Tags',
            created: 'Créée le',
            createdBy: 'Créée par',
            updated: 'Mise à jour le',
            updatedBy: 'Mise à jour par',
          },
          noTags: 'Aucun tag',
        },
        Lifecycle: {
          title: 'Cycle de vie',
          description: 'Où en est cette fonctionnalité, et où elle va.',
          Fields: {
            stage: 'Étape',
            target: 'Cible',
          },
          since: 'Depuis le {{date}}',
        },
        Links: {
          showEnded: 'Afficher les liens terminés',
          Flags: {
            title: 'Flags',
            description:
              'Les flags qui déploient cette fonctionnalité, et le rôle de chacun.',
            loading: 'Chargement des flags',
            Columns: {
              flag: 'Flag',
              type: 'Type',
              role: 'Rôle',
              betaStage: 'Étape de la bêta',
              linked: 'Lié le',
            },
            Ended: {
              UNLINKED: 'Lien retiré le {{date}}',
              DELETED: 'Flag supprimé le {{date}}',
            },
            Actions: {
              link: 'Lier un flag',
              unlink: 'Délier',
              unlinkAria: 'Délier {{name}}',
            },
            needsFlagsScope:
              'Lier un flag demande le droit de lire les flags, que votre session n’a pas.',
            flagsFailed:
              'Les flags n’ont pas pu être lus : aucun ne peut être lié pour l’instant.',
            Problem: {
              title: 'Les flags liés n’ont pas pu être lus',
            },
            Empty: {
              title: 'Aucun flag lié',
              description: 'Cette fonctionnalité n’est liée à aucun flag.',
              descriptionWriter:
                'Cette fonctionnalité n’est liée à aucun flag. Liez-en un pour dire quel flag la déploie.',
            },
            Dialog: {
              title: 'Lier un flag',
              description:
                'Choisissez un flag de votre organisation à lier à cette fonctionnalité, et le rôle que la fonctionnalité lui donne s’il y en a un.',
              submit: 'Lier',
              needsInput: 'Choisissez un flag à lier.',
              noFlag: 'Votre organisation n’a pas encore de flag.',
              nothingLeft:
                'Il ne reste aucun flag à lier à cette fonctionnalité.',
              searchPlaceholder: 'Rechercher par nom ou slug',
              Labels: {
                flag: 'Flag',
                role: 'Rôle',
              },
              Placeholders: {
                flag: 'Choisir un flag',
              },
              Descriptions: {
                flag: 'Un flag sert une seule fonctionnalité à la fois : celui d’une autre est refusé, et le refus nomme cette fonctionnalité.',
                role: 'La façon dont cette fonctionnalité utilise le flag. Facultatif.',
              },
              Errors: {
                flagRequired: 'Choisissez un flag.',
              },
            },
            Unlink: {
              title: 'Délier {{name}} ?',
              description:
                'Le lien prend fin. Il reste dans l’historique de cette fonctionnalité, et le flag pourra être lié de nouveau.',
              confirm: 'Délier',
            },
            Toasts: {
              linked: 'Lié au flag {{name}}',
              unlinked: 'Flag {{name}} délié',
            },
          },
          Entitlements: {
            title: 'Droits',
            description: 'Les droits qui accordent cette fonctionnalité.',
            loading: 'Chargement des droits',
            Columns: {
              entitlement: 'Droit',
              type: 'Type',
              linked: 'Lié le',
            },
            Ended: {
              UNLINKED: 'Lien retiré le {{date}}',
              DELETED: 'Droit supprimé le {{date}}',
            },
            Actions: {
              link: 'Lier un droit',
              unlink: 'Délier',
              unlinkAria: 'Délier {{name}}',
            },
            needsEntitlementsScope:
              'Lier un droit demande l’autorisation de lire les droits, que votre session n’a pas.',
            entitlementsFailed:
              'Les droits n’ont pas pu être lus : aucun ne peut être lié pour l’instant.',
            Problem: {
              title: 'Les droits liés n’ont pas pu être lus',
            },
            Empty: {
              title: 'Aucun droit lié',
              description: 'Cette fonctionnalité n’est liée à aucun droit.',
              descriptionWriter:
                'Cette fonctionnalité n’est liée à aucun droit. Liez-en un pour dire quel droit l’accorde.',
            },
            Dialog: {
              title: 'Lier un droit',
              description:
                'Choisissez un droit de votre organisation à lier à cette fonctionnalité.',
              submit: 'Lier',
              needsInput: 'Choisissez un droit à lier.',
              noEntitlement: 'Votre organisation n’a pas encore de droit.',
              nothingLeft:
                'Il ne reste aucun droit à lier à cette fonctionnalité.',
              searchPlaceholder: 'Rechercher par nom ou slug',
              Labels: {
                entitlement: 'Droit',
              },
              Placeholders: {
                entitlement: 'Choisir un droit',
              },
              Descriptions: {
                entitlement:
                  'Un droit combiné n’est pas proposé : il n’est jamais accordé, liez les droits qu’il additionne.',
              },
              Errors: {
                entitlementRequired: 'Choisissez un droit.',
              },
            },
            Unlink: {
              title: 'Délier {{name}} ?',
              description:
                'Le lien prend fin. Il reste dans l’historique de cette fonctionnalité, et le droit pourra être lié de nouveau.',
              confirm: 'Délier',
            },
            Toasts: {
              linked: 'Lié au droit {{name}}',
              unlinked: 'Droit {{name}} délié',
            },
          },
          Releases: {
            title: 'Releases',
            description: 'Les releases qui livrent cette fonctionnalité.',
            loading: 'Chargement des releases',
            Columns: {
              release: 'Release',
              linked: 'Liée le',
            },
            Ended: {
              UNLINKED: 'Lien retiré le {{date}}',
              DELETED: 'Release supprimée le {{date}}',
            },
            Actions: {
              link: 'Lier une release',
              unlink: 'Délier',
              unlinkAria: 'Délier {{name}}',
            },
            needsReleasesScope:
              'Lier une release demande le droit de lire les releases, que votre session n’a pas.',
            releasesFailed:
              'Les releases n’ont pas pu être lues : aucune ne peut être liée pour l’instant.',
            Problem: {
              title: 'Les releases liées n’ont pas pu être lues',
            },
            Empty: {
              title: 'Aucune release liée',
              description: 'Aucune release n’est liée à cette fonctionnalité.',
              descriptionWriter:
                'Aucune release n’est liée à cette fonctionnalité. Liez-en une pour dire quelle release la livre.',
            },
            Dialog: {
              title: 'Lier une release',
              description:
                'Choisissez une release de votre organisation à lier à cette fonctionnalité.',
              submit: 'Lier',
              needsInput: 'Choisissez une release à lier.',
              noRelease: 'Votre organisation n’a pas encore de release.',
              nothingLeft:
                'Il ne reste aucune release à lier à cette fonctionnalité.',
              searchPlaceholder: 'Rechercher par version',
              Labels: {
                release: 'Release',
              },
              Placeholders: {
                release: 'Choisir une release',
              },
              Descriptions: {
                release:
                  'La release la plus récente vient en premier. Une release déjà liée à cette fonctionnalité n’est pas proposée.',
              },
              Errors: {
                releaseRequired: 'Choisissez une release.',
              },
            },
            Unlink: {
              title: 'Délier {{name}} ?',
              description:
                'Le lien prend fin. Il reste dans l’historique de cette fonctionnalité, et la release pourra être liée de nouveau.',
              confirm: 'Délier',
            },
            Toasts: {
              linked: 'Lié à la release {{name}}',
              unlinked: 'Release {{name}} déliée',
            },
          },
        },
        Timeline: {
          title: 'Chronologie',
          description:
            'Chaque changement d’étape, de cible et de liens, du plus récent au plus ancien.',
          loading: 'Chargement de la chronologie',
          loadMore: 'Charger plus',
          loadedMore_one:
            '{{count}} entrée de plus chargée. {{total}} au total.',
          loadedMore_other:
            '{{count}} entrées de plus chargées. {{total}} au total.',
          Problem: {
            title: 'La chronologie n’a pas pu être lue',
          },
          Empty: {
            title: 'Rien d’enregistré pour l’instant',
            description:
              'Chaque changement d’étape, de cible et de liens est consigné ici, avec son auteur.',
          },
          by: 'par {{name}}',
          withRelease: 'avec la release',
          note: '« {{note}} »',
          Stage: {
            created: 'Créée à l’étape',
            movedFrom: 'Passée de l’étape',
            movedTo: 'à l’étape',
          },
          Target: {
            set: 'Cible annoncée',
            postponed: 'Cible reportée',
            broughtForward: 'Cible avancée',
            changed: 'Cible modifiée',
            removed: 'Cible retirée',
            was: 'était',
            becoming: 'devenant',
          },
          FlagLink: {
            linked: 'Lié au flag <object/>',
            unlinked: 'Lien avec le flag <object/> retiré',
            deleted: 'Flag <object/> supprimé alors qu’il était lié',
            roleChanged: 'Rôle modifié sur le flag <object/>',
            changed: 'Lien avec le flag <object/> modifié',
            linkedWithRole: 'Lié au flag <object/> avec le rôle « {{role}} »',
            unlinkedWithRole:
              'Lien avec le flag <object/> retiré (rôle : « {{role}} »)',
            deletedWithRole:
              'Flag <object/> supprimé alors qu’il était lié (rôle : « {{role}} »)',
            roleChangedFromTo:
              'Rôle modifié sur le flag <object/> : de « {{from}} » à « {{role}} »',
            roleGiven: 'Rôle « {{role}} » attribué au flag <object/>',
            roleRemoved: 'Rôle « {{from}} » retiré du flag <object/>',
          },
          EntitlementLink: {
            linked: 'Lié au droit <object/>',
            unlinked: 'Lien avec le droit <object/> retiré',
            deleted: 'Droit <object/> supprimé alors qu’il était lié',
            changed: 'Lien avec le droit <object/> modifié',
          },
          ReleaseLink: {
            linked: 'Lié à la release <object/>',
            unlinked: 'Lien avec la release <object/> retiré',
            deleted: 'Release <object/> supprimée alors qu’elle était liée',
            changed: 'Lien avec la release <object/> modifié',
          },
        },
      },
      Mutation: {
        titleNew: 'Nouvelle fonctionnalité',
        Form: {
          Labels: {
            name: 'Nom',
            slug: 'Slug',
            description: 'Description',
            stage: 'Étape',
            tags: 'Tags',
            targetStage: 'Étape visée',
            targetPeriod: 'Période cible',
            targetUnit: 'Unité',
            targetYear: 'Année',
          },
          Placeholders: {
            name: 'Rapports planifiés',
            slug: 'rapports-planifies',
            description: 'Ce que cette fonctionnalité apporte à vos clients',
            tags: 'Ajouter un tag',
            targetYear: '2027',
          },
          Descriptions: {
            slug: 'Lettres minuscules, chiffres et tirets. Il suit le nom tant que vous ne saisissez pas de slug vous-même, et ne pourra plus changer après la création.',
            stage:
              'Une fonctionnalité créée à une autre étape que Planifiée ne pourra jamais être supprimée, seulement archivée.',
            tags: 'Entrée ou virgule pour ajouter un tag. Lettres minuscules et chiffres, avec un seul tiret entre les mots. {{max}} tags au plus.',
            targetStage:
              'L’étape que vise cette fonctionnalité. Choisissez « Sans cible » s’il n’y en a pas.',
          },
          Errors: {
            nameRequired: 'Saisissez un nom.',
            nameTooLong: 'Un nom compte 100 caractères au plus.',
            slugRequired: 'Saisissez un slug.',
            slugLength: 'Un slug compte de 2 à 100 caractères.',
            slugFormat:
              'Utilisez des lettres minuscules, des chiffres et des tirets, en commençant et en finissant par une lettre ou un chiffre.',
            slugReserved:
              '« new » est réservé : c’est l’adresse de la page qui crée une fonctionnalité.',
            slugTaken: 'Une autre fonctionnalité a déjà ce slug.',
            descriptionTooLong:
              'Une description compte 2000 caractères au plus.',
            tagsLimit: 'Une fonctionnalité a 20 tags au plus.',
            tagInvalid:
              'Un tag est fait de lettres minuscules et de chiffres, avec un seul tiret entre les mots.',
            tagTooLong: 'Un tag compte 50 caractères au plus.',
            tagDraft:
              'Le tag saisi dans le champ des tags ne peut pas être ajouté.',
            targetYear: 'Saisissez une année à quatre chiffres, comme 2027.',
          },
          Tags: {
            remove: 'Retirer {{tag}}',
            selected: 'Tags choisis',
            suggestions: 'Tags suggérés',
            Announcements: {
              added_one: 'Ajouté : {{tags}}. {{count}} tag au total.',
              added_other: 'Ajouté : {{tags}}. {{count}} tags au total.',
              removed_one: 'Retiré : {{tags}}. {{count}} tag restant.',
              removed_other: 'Retiré : {{tags}}. {{count}} tags restants.',
            },
            Refusals: {
              duplicate: '« {{tag}} » est déjà présent.',
              invalid:
                '« {{tag}} » n’est pas un tag valide. Utilisez des lettres minuscules et des chiffres, avec un seul tiret entre les mots.',
              limit: 'Une fonctionnalité a {{max}} tags au plus.',
              tooLong: 'Un tag compte {{max}} caractères au plus.',
            },
          },
          createSuccess: 'Fonctionnalité créée avec succès',
          createButton: 'Créer la fonctionnalité',
          invalidHint: 'Complétez ou corrigez les champs',
        },
      },
      Stage: {
        title: 'Changer d’étape',
        description:
          'Fait passer {{name}} à une autre étape. N’importe quelle étape peut en suivre une autre.',
        success: 'Étape changée : {{stage}}',
        Form: {
          Labels: {
            stage: 'Nouvelle étape',
            release: 'Release',
            note: 'Note',
          },
          Placeholders: {
            release: 'Aucune',
            note: 'Facultative : pourquoi ce changement.',
          },
          Descriptions: {
            release:
              'La release dans laquelle ce changement a été livré, si vous la connaissez.',
            note: 'Visible dans la chronologie. 500 caractères au plus.',
          },
          Errors: {
            stageRequired: 'Choisissez l’étape vers laquelle passer.',
            noteTooLong: 'Une note compte 500 caractères au plus.',
            releaseNotFound:
              'Cette release n’existe plus. Choisissez-en une autre, ou aucune.',
          },
          current: 'Étape actuelle',
          submit: 'Changer d’étape',
        },
        Release: {
          searchPlaceholder: 'Rechercher une release',
          loading: 'Chargement des releases…',
          failed:
            'Les releases n’ont pas pu être lues. Vous pouvez changer l’étape sans en nommer une.',
          empty: 'Il n’y a pas encore de release à nommer.',
          needsScope:
            'Nommer une release demande le scope read:releases, que votre session n’a pas.',
        },
        Result: {
          warnings: 'Avertissements',
          done: 'Terminé',
        },
        Refusals: {
          alreadyInStage: 'Cette fonctionnalité est déjà à l’étape {{stage}}.',
        },
        Warnings: {
          GA_WITHOUT_CARRIER:
            'Rien n’indique où cette fonctionnalité est livrée : aucune release ne lui est liée, et aucun changement de son étape ne nomme la release qui l’a livrée.',
          ARCHIVED_WITH_GRANTED_INSTANCES: {
            counted_one:
              'Un droit auquel cette fonctionnalité est liée est encore accordé à {{count}} instance.',
            counted_other:
              'Un droit auquel cette fonctionnalité est liée est encore accordé à {{count}} instances.',
            uncounted:
              'Un droit auquel cette fonctionnalité est liée est encore accordé à des instances.',
          },
          ARCHIVED_WITH_CARRYING_ZONES: {
            named_one:
              '{{count}} zone de déploiement exécute actuellement une release liée à cette fonctionnalité : {{zones}}.',
            named_other:
              '{{count}} zones de déploiement exécutent actuellement une release liée à cette fonctionnalité : {{zones}}.',
            counted_one:
              '{{count}} zone de déploiement exécute actuellement une release liée à cette fonctionnalité.',
            counted_other:
              '{{count}} zones de déploiement exécutent actuellement une release liée à cette fonctionnalité.',
            uncounted:
              'Des zones de déploiement exécutent actuellement une release liée à cette fonctionnalité.',
          },
        },
      },
      Delete: {
        title: 'Supprimer {{name}} ?',
        description:
          'Cette fonctionnalité n’a jamais quitté l’étape Planifiée : elle peut donc être supprimée. Son historique est supprimé avec elle, et son slug redevient libre pour une autre fonctionnalité. Cette action est irréversible.',
        success: 'Fonctionnalité supprimée avec succès',
      },
    },
    FeatureFlags: {
      Calendar: {
        disabledDefault:
          'Flag désactivé : son rollout par défaut s’applique toujours',
        view: 'Calendrier',
        title: 'Calendrier des rollouts par date',
        today: 'Aujourd’hui',
        default: 'Rollout par défaut',
        rule: '{{name}} · règle {{position}} sur {{count}}',
        flagRule: 'Flag et règle',
        standing: 'État et part',
        disabled: 'Flag désactivé : la rampe ne s’applique pas',
        states: {
          running: 'En cours',
          scheduled: 'Planifié',
          complete: 'Terminé',
        },
        counts: {
          running: 'En cours',
          scheduled: 'À venir',
          complete: 'Terminés',
        },
        countsLabel: 'Rollouts par date, selon leur état',
        countsScope:
          'Les compteurs incluent tous les rollouts par date, même ceux des flags désactivés, indépendamment de la recherche par nom et des filtres rapides.',
        share: '{{from}} → {{to}}, {{percent}} aujourd’hui',
        variants: 'Variantes : {{from}} → {{to}}',
        dates: 'Début : {{from}}. Fin : {{to}} (UTC).',
        halfway: '{{percent}} atteint le {{date}} (UTC).',
        noHalfway:
          'Cette rampe n’a pas de date unique à laquelle elle atteint {{percent}}.',
        above_zero: 'Aucune règle au-dessus : cette rampe est lue la première.',
        above_one:
          '{{count}} règle au-dessus : une instance qu’elle sert d’abord n’entre pas dans la rampe.',
        above_other:
          '{{count}} règles au-dessus : une instance qu’elles servent d’abord n’entre pas dans la rampe.',
        defaultDetails:
          'Rollout par défaut : aucune condition propre ; il s’applique quand aucune règle de ciblage ne résout de variante.',
        population:
          'La part porte sur les clés de ciblage admises par la condition, pas sur le nombre ni l’identité des instances.',
        vouchers:
          'Un bon accordant une variante a priorité sur les règles de ciblage.',
        condition: 'Condition : {{condition}}',
        belowFull:
          'La rampe s’arrête à {{percent}} ; juste après sa date de fin, tout le monde passe à {{variant}}.',
        sameVariant:
          'Les deux étapes servent la même variante : tout le monde la reçoit du début à la fin.',
        falling:
          'Rampe décroissante : la part de la variante de fin diminue entre les dates.',
        reversed:
          'La fin précède le début : tout le monde garde la variante de départ jusqu’au début, puis passe à la variante de fin.',
        days: {
          starts_zero: 'débute aujourd’hui',
          starts_one: 'débute dans {{count}} jour',
          starts_other: 'débute dans {{count}} jours',
          ends_zero: 'fin aujourd’hui',
          ends_one: 'fin dans {{count}} jour',
          ends_other: 'fin dans {{count}} jours',
          since_zero: 'terminé aujourd’hui',
          since_one: 'terminé depuis {{count}} jour',
          since_other: 'terminé depuis {{count}} jours',
        },
        summary_one: '{{count}} rollout par date affiché sur {{total}}',
        summary_other: '{{count}} rollouts par date affichés sur {{total}}',
        asOf: 'Aujourd’hui : {{date}} (UTC)',
        bar: '{{flag}}, {{rule}}, {{state}}',
        scroll: 'Axe temporel des rollouts, défilement horizontal',
        axis: 'Axe temporel du {{from}} au {{to}} ; aujourd’hui {{today}} (UTC).',
        upcoming: 'Dans les 30 prochains jours',
        noUpcoming:
          'Aucune rampe active ne commence ni n’atteint sa fin dans les 30 prochains jours.',
        events: {
          starts: 'Débute',
          ends: 'Atteint sa fin',
        },
        fixed: 'Paliers fixes, sans date',
        fixedNote:
          'Un palier fixe ne bouge pas tout seul : sa répartition reste la même tant que personne ne la modifie.',
        fixedShare: '{{variant}} : {{percent}}',
        noShares: 'Aucune part positive configurée.',
        noFixed: 'Aucun palier fixe ne correspond aux filtres actuels.',
        empty: {
          none: 'Aucun rollout par date configuré. Ajoutez une règle de ciblage par date ou un rollout par défaut par date à un flag.',
          state: 'Aucun rollout dans cet état.',
          search:
            'Aucun rollout par date ne correspond à la recherche par nom et aux filtres rapides.',
        },
      },
      Attention: {
        counts: {
          label: 'Filtrer les flags par signal',
          scope:
            'Les compteurs couvrent tous les flags de l’organisation, quels que soient la recherche et les autres filtres.',
          rollout: 'Rollouts en cours',
          cleanup: 'À nettoyer',
          'never-evaluated': 'Sans évaluation',
          disabled: 'Désactivés',
          'no-rule': 'Sans règle',
          voucher: 'Code promo',
        },
        signals: {
          'never-evaluated': 'Sans évaluation',
          'rollout-complete': 'Rollout terminé',
          'names-license-version': 'Nomme une version de licence',
          'unused-variant': 'Variante inutilisée',
          disabled: 'Désactivé',
          'rollout-running': 'Rollout en cours',
          'rollout-scheduled': 'Rollout planifié',
          'voucher-grant': 'Code promo',
          'no-rule': 'Sans règle',
        },
        explanations: {
          'never-evaluated':
            'Activé, mais aucune évaluation enregistrée sur cette période.',
          'rollout-complete':
            'Une règle par date est allée au bout : tous ceux qui la vérifient reçoivent sa variante de fin. La règle peut être simplifiée.',
          'names-license-version':
            'Le texte d’une règle nomme __kaiten.license.slug. Elle peut cesser de s’appliquer à la version suivante ; la clé stable est __kaiten.license.familySlug. C’est une lecture du texte, pas une analyse CEL.',
          'unused-variant':
            'Ni règle, ni défaut, ni code promo ACTIF connu ne sert cette variante.',
          disabled:
            'Aucune règle n’est évaluée. Tout le monde reçoit le défaut ; un code promo ne rallume pas le flag.',
          'rollout-running':
            'Un rollout par date est entre ses deux dates, bornes comprises.',
          'rollout-scheduled': 'Un rollout par date n’a pas encore commencé.',
          'voucher-grant':
            'Un code promo ACTIF accorde une variante définie. Ce n’est pas un décompte des utilisations actives.',
          'no-rule':
            'Aucune règle : tout le monde reçoit la stratégie par défaut.',
        },
        ladder: {
          label: 'Échelle de décision du flag {{name}}',
          rule: 'Règle {{position}} : {{name}}',
          otherwise: 'sinon',
          disabled: 'Règles non évaluées',
          skipped: 'Ignorée : aucun poids positif',
          ruleSingle: 'Sert {{variant}}',
          defaultSingle: '{{variant}} pour tous les autres',
          noDefaultVariant:
            'Aucune variante : le défaut n’a aucun poids positif',
          share: '{{variant}} {{percent}} %',
          scheduled: 'Planifié dès le {{date}}',
          running: 'En cours · {{percent}} % sur {{variant}} aujourd’hui',
          complete: 'Terminé depuis le {{date}}',
        },
        evaluations: {
          title: 'Évaluations',
          floor:
            'Les décomptes sont des planchers : Kaiten laisse tomber des événements sous charge. Zéro signifie aucune évaluation enregistrée depuis le début de la période, pas que personne ne lit le flag.',
          none: 'Aucune depuis le {{date}}',
          since: 'Depuis le {{date}}',
        },
        period: {
          label: 'Période des évaluations',
          '7d': '7 jours',
          '30d': '30 jours',
          '90d': '90 jours',
          last_one: 'Évaluations sur {{count}} jour',
          last_other: 'Évaluations sur les {{count}} derniers jours',
          since: 'Évaluations comptées depuis le {{date}}.',
          short_one:
            'Évaluations comptées depuis le {{date}}. Le journal d’audit ne garde que {{count}} jour, ce qui raccourcit cette période.',
          short_other:
            'Évaluations comptées depuis le {{date}}. Le journal d’audit ne garde que {{count}} jours, ce qui raccourcit cette période.',
        },
        detail: {
          toggle: 'Lire les détails de {{name}}',
          region: 'Lecture complète du flag {{name}}',
          rules: 'Règles, dans l’ordre',
          variants: 'Variantes',
          default: 'Servie par défaut',
          served: 'Servie par la règle {{position}}',
          voucher: 'Accordée par {{name}}',
          unused: 'Servie par rien',
          unknownUse:
            'Ni règle ni défaut ne sert cette variante ; les codes promo sont indisponibles.',
          value: 'Valeur',
          vouchers: 'Codes promo qui accordent une variante',
          grants: '{{name}} accorde {{variant}}',
          starts: 'À partir du {{date}}',
          expires: 'Jusqu’au {{date}}',
          noEnd: 'Sans date de fin',
          redemptions_one: '{{count}} utilisation',
          redemptions_other: '{{count}} utilisations',
          ignored: 'Ce flag est désactivé : un code promo ne le rallume pas.',
          unknown: 'Cette variante n’existe plus : le serveur ignore le code.',
        },
      },
      title: 'Feature Flags',
      Views: {
        label: 'Affichage des feature flags',
      },
      subtitle:
        'Bascules dynamiques pour la configuration en temps réel et le déploiement progressif',
      Table: {
        Columns: {
          name: 'Nom',
          description: 'Description',
          type: 'Type',
          enabled: 'Activé',
          variants: 'Variantes',
          targetings: 'Règles de ciblage',
          signals: 'Signaux',
          metadata: 'Métadonnées',
        },
        Dialogs: {
          metadataTitle: 'Métadonnées du feature flag',
          metadataDescription:
            "Métadonnées opérationnelles utilisées par l'évaluation et les outils de pilotage.",
          metadataTrigger: 'Ouvrir les métadonnées du feature flag',
        },
      },
      Detail: {
        enabled: 'Activé',
        disabled: 'Désactivé',
        editName: 'Modifier le nom',
        inlineEdit: {
          editDescription: 'Modifier la description',
          editStatus: 'Modifier le statut',
          editBetaStage: 'Modifier l’étape de bêta',
          editBetaTitle: 'Modifier le titre affiché aux clients',
          editBetaDescription: 'Modifier la description affichée aux clients',
        },
        buttons: {
          tryIt: 'Tester',
          configure: 'Configurer',
        },
        badges: {
          event: 'event: {{eventName}}',
        },
        fallback: {
          noDescription: 'Aucune description fournie.',
          notAvailable: 'n/a',
          unknownVariant: 'variante inconnue',
        },
        defaultVariantTypes: {
          basic: 'Variante simple',
          rolloutDate: 'Déploiement par date',
          rolloutPercentage: 'Déploiement par pourcentage',
        },
        stats: {
          variants: {
            label: 'Variantes',
            helper: 'Variantes configurées',
          },
          targetingRules: {
            label: 'Règles de ciblage',
            helper: '{{count}} règles de rollout',
          },
          evaluations: {
            label: 'Évaluations (session)',
            helper: 'Capturées via Tester',
          },
          defaultStrategy: {
            label: 'Stratégie par défaut',
            helperDistribution: '{{count}}% de distribution totale',
            helperSingle: 'Stratégie de fallback unique',
          },
        },
        tabs: {
          overview: 'Vue d’ensemble',
          variants: 'Variantes',
          targeting: 'Ciblage',
          evaluation: 'Historique Try it',
        },
        Overview: {
          general: {
            title: 'Informations générales',
            description:
              'Identité principale et métadonnées de propriété du flag.',
            fields: {
              name: 'Nom',
              description: 'Description',
              type: 'Type',
              eventName: 'Nom de l’événement',
              slug: 'Slug',
              id: 'ID',
              enabled: 'Statut',
              owner: 'Propriétaire',
            },
            audit: {
              createdAt: 'Créé',
              updatedAt: 'Dernière mise à jour',
              by: 'par',
            },
          },
          feature: {
            title: 'Fonctionnalité',
            description:
              'La fonctionnalité que ce flag déploie auprès des clients.',
            empty: 'Ce flag ne déploie aucune fonctionnalité.',
            needsScope:
              'Afficher la fonctionnalité de ce flag demande le scope read:features, que votre session n’a pas.',
            roleLoading: 'Chargement du rôle',
            roleProblem: 'Le rôle n’a pas pu être lu',
            unlink: 'Délier',
            unlinkAria: 'Délier de la fonctionnalité {{name}}',
            Dialog: {
              description:
                'Choisissez la fonctionnalité que ce flag déploie, et le rôle qu’elle lui donne s’il en a un.',
              Descriptions: {
                feature:
                  'Un flag sert une seule fonctionnalité à la fois. Les fonctionnalités archivées ne sont pas proposées.',
                role: 'La façon dont la fonctionnalité utilise ce flag. Facultatif.',
              },
            },
            Unlink: {
              title: 'Délier de « {{name}} » ?',
              description:
                'Le lien prend fin. Il reste dans l’historique de la fonctionnalité, et le flag pourra être lié de nouveau.',
              confirm: 'Délier',
            },
            Toasts: {
              linked: 'Lié à la fonctionnalité {{name}}',
              unlinked: 'Délié de la fonctionnalité {{name}}',
            },
          },
          defaultVariant: {
            title: 'Stratégie de variante par défaut',
            description:
              'Renvoyée quand aucune règle de ciblage ne correspond ou quand le ciblage est ignoré.',
            total: 'total: {{count}}%',
            basicValue: 'Retourne la variante {{variant}}',
            start: 'Début',
            end: 'Fin',
          },
          metadata: {
            title: 'Métadonnées',
            description:
              'Métadonnées opérationnelles utilisées par les outils de pilotage.',
            empty: 'Aucune métadonnée.',
          },
        },
        Variants: {
          definition: {
            title: 'Définition des variantes',
            description:
              'Les noms de variantes sont référencés par la stratégie par défaut et les règles de ciblage.',
            columns: {
              variant: 'Variante',
              description: 'Description',
              payloadPreview: 'Aperçu du payload',
              usedInDefault: 'Utilisée par défaut',
            },
            empty: 'Aucune variante configurée.',
          },
          defaultUsage: {
            dateBased: 'basé sur la date',
            default: 'Par défaut',
          },
        },
        Targeting: {
          rules: {
            title: 'Règles de ciblage (ordonnées)',
            description:
              'L’évaluation suit first-match-wins. Placez les règles les plus spécifiques en haut.',
            empty: 'Aucune règle de ciblage configurée.',
            index: '#{{index}}',
            returnVariant: 'Retourne la variante',
            distribution: 'Distribution par bucket de variantes',
            total: 'total: {{total}}%',
            start: 'Début',
            end: 'Fin',
          },
          fallback: {
            title: 'Étape de fallback',
            description:
              'Si aucune règle de ciblage ne correspond, résolution via la stratégie par défaut {{type}}.',
          },
        },
        Evaluation: {
          samples: {
            title: 'Historique Try it',
            description:
              'Ce que Try it a renvoyé dans cette session navigateur. Rien n’est enregistré.',
            columns: {
              context: 'Contexte',
              variant: 'Variante',
              reason: 'Raison',
              value: 'Valeur',
            },
            empty:
              'Aucune évaluation pour le moment. Lancez Tester pour remplir ce tableau.',
          },
          session: {
            title: 'Cette session',
            description:
              'Compteurs des essais Try it de cette session navigateur.',
            evaluations: 'Évaluations',
            distinctVariants: 'Variantes distinctes',
            targetingRules: 'Règles de ciblage',
            owner: 'Propriétaire: {{owner}}',
            defaultStrategy: 'Stratégie par défaut: {{type}}',
          },
          contextDialog: {
            trigger: '</>',
            title: 'Contexte d’évaluation',
            description:
              'Payload JSON brut pour l’évaluation {{evaluationId}}.',
          },
        },
      },
      Mutation: {
        titleNew: 'Nouveau Feature Flag',
        titleUpdate: 'Modifier le Feature Flag',
        Form: {
          Steps: {
            step1: 'Informations générales',
            step2: 'Configuration des variantes',
            step3: 'Variante par défaut',
            step4: 'Règles de ciblage',
          },
          Step1: {
            title: 'Informations générales',
            Labels: {
              name: 'Nom',
              description: 'Description',
              slug: 'Slug',
              type: 'Type',
              enabled: 'Activer ce feature flag',
              statusEnabled: 'Activé',
              statusDisabled: 'Désactivé',
            },
            Placeholders: {
              name: 'Accès bêta',
              description: 'Contrôle l’accès aux fonctionnalités bêta',
              slug: 'acces-beta',
              type: 'Sélectionner un type',
            },
            Descriptions: {
              name: 'Nom lisible du flag (ex. "Accès bêta")',
              description:
                'Description optionnelle de ce que contrôle ce feature flag',
              slug: 'Identifiant unique utilisé pour l’évaluation (kebab-case, généré automatiquement depuis le nom)',
              type: 'Type de donnée utilisé pour les variantes (booléen, string, nombre, objet)',
              enabled:
                'Quand il est désactivé, le feature flag retournera toujours la variante par défaut, quel que soit le ciblage',
            },
            Beta: {
              title: 'Bêta',
              description:
                'Indiquez le stade d’une fonctionnalité qui n’est pas encore ouverte à tous. Le stade est renvoyé avec chaque évaluation ; ce sont toujours les règles de ciblage qui décident qui reçoit la fonctionnalité.',
              Labels: {
                stage: 'Stade',
                title: 'Titre affiché aux clients',
                description: 'Description affichée aux clients',
              },
              Stages: {
                none: 'Pas une bêta',
                private_beta: 'Bêta privée',
                public_beta: 'Bêta publique',
                open_beta: 'Bêta ouverte',
              },
              StageDescriptions: {
                none: 'Le flag n’indique aucun stade : la fonctionnalité est sortie, ou ce n’est pas une bêta.',
                private_beta:
                  'Sur invitation : vous décidez qui reçoit la fonctionnalité. Elle n’est pas proposée dans une liste de bêtas.',
                public_beta:
                  'Désactivée tant qu’un client ne l’active pas : elle peut être proposée dans une liste de bêtas.',
                open_beta:
                  'Activée sauf si un client la désactive : elle peut être proposée dans une liste de bêtas.',
              },
              ownStage:
                'Ce flag indique un stade qui lui est propre, {{stage}}. Il est conservé tant que vous n’en choisissez pas un autre ici.',
              copyHint:
                'Renvoyés avec chaque évaluation, sous title et description, pour la page où vos clients activent ou désactivent les bêtas.',
            },
          },
          Step2: {
            title: 'Configuration des variantes',
            availableVariants: 'Variantes disponibles',
            Labels: {
              variants: 'Variantes',
              defaultVariant: 'Variante par défaut',
            },
            Placeholders: {
              variants:
                '[{"name": "on", "description": "Fonctionnalité activée", "value": true}, {"name": "off", "description": "Fonctionnalité désactivée", "value": false}]',
              defaultVariant: '"off"',
            },
            Descriptions: {
              variants:
                'Liste des valeurs autorisées. Chaque variante doit avoir un nom, une description et une valeur compatibles avec le type du flag',
              defaultVariant:
                'Nom de la variante par défaut (doit exister dans la liste) ou configuration de rollout',
            },
            noVariantsWarning:
              'Veuillez créer au moins une variante avant de sélectionner la variante par défaut.',
            Errors: {
              atLeastOneVariant: 'Au moins une variante est requise',
              allVariantsMustBeValid:
                'Toutes les variantes doivent avoir un nom et une valeur valide',
              defaultVariantRequired:
                'Veuillez sélectionner une variante par défaut dans la liste',
            },
          },
          Step3: {
            title: 'Variante par défaut',
            DefaultVariant: {
              title: 'Configuration de la variante par défaut',
              description:
                'Configurez la variante à retourner quand aucune règle de ciblage ne correspond, ou comme stratégie de rollout progressif',
              typeLabel: 'Type de variante par défaut',
              variantLabel: 'Variante par défaut',
              fallbackVariantLabel: 'Variante par défaut du codegen',
              fallbackVariantDescription:
                'Variante utilisée comme fallback par défaut dans le code généré uniquement. Elle n’est pas utilisée pour l’évaluation runtime.',
              fallbackValueLabel: 'Valeur de fallback du codegen',
              fallbackValueDescription:
                'Valeur embarquée comme fallback par défaut dans le code généré. Utilisée uniquement lors de la consommation du flag via les SDK générés. Pré-remplie à partir de la variante sélectionnée, mais modifiable.',
              Types: {
                simple: 'Variante simple',
                rolloutDate: 'Rollout progressif (par date)',
                rolloutPercentage: 'A/B test (par pourcentage)',
              },
            },
            Errors: {
              defaultVariantRequired:
                'Veuillez sélectionner une variante par défaut dans la liste',
            },
          },
          Step4: {
            title: 'Règles de ciblage',
            subtitle:
              'Définissez des conditions CEL pour une évaluation dynamique du flag',
            exampleBasicTargeting: 'Ciblage simple (règle basique)',
            exampleRolloutDate: 'Rollout par date (progressif)',
            exampleRolloutPercentage: 'Rollout par pourcentage (A/B test)',
            Labels: {
              targetings: 'Règles de ciblage',
              eventName: 'Nom de l’événement',
              metadata: 'Métadonnées',
            },
            Placeholders: {
              targetings: '[]',
              eventName: 'feature_flag_evaluated',
              metadata: '{}',
            },
            Descriptions: {
              targetings:
                'Liste de règles de ciblage basées sur CEL, évaluées à l’exécution dans l’ordre jusqu’à trouver une correspondance.',
              eventName:
                'Nom de l’événement de tracking (généré automatiquement si vide)',
              metadata:
                'Métadonnées optionnelles à des fins de documentation ou d’intégration',
            },
            Examples: {
              basic:
                '{"type": "basic", "name": "Clients Enterprise", "rule": "__kaiten.license.familySlug == \\"scale\\" && __kaiten.deploymentZone.type == \\"production\\"", "variant": "on"}',
              rolloutDate:
                '{"type": "rollout_date", "name": "Rollout progressif EU", "rule": "__kaiten.deploymentZone.type == \\"production\\"", "start": {"date": "2025-01-01T00:00:00Z", "percentage": 0, "variant": "on"}, "end": {"date": "2025-01-31T23:59:59Z", "percentage": 100, "variant": "on"}}',
              rolloutPercentage:
                '{"type": "rollout_percentage", "name": "A/B test Premium", "rule": "__kaiten.license.familySlug == \\"premium\\"", "distribution": {"on": 50, "off": 50}}',
            },
            Errors: {
              defaultVariantRequired:
                'Veuillez sélectionner une variante par défaut',
            },
          },
          Buttons: {
            next: 'Suivant',
            back: 'Retour',
            create: 'Créer le Feature Flag',
            update: 'Mettre à jour le Feature Flag',
          },
          SubmitBlockers: {
            title:
              'Vous devez encore corriger les points suivants avant de soumettre :',
            stepTitle: 'Complétez cette étape avant de continuer :',
            iconLabel: 'Pourquoi la soumission est indisponible',
            Reasons: {
              submissionInProgress: 'La soumission est déjà en cours.',
              validationInProgress: 'La validation est encore en cours.',
              noChangesCreate:
                'Remplissez le formulaire avant de créer le feature flag.',
              noChangesUpdate:
                'Modifiez au moins un champ avant de mettre à jour le feature flag.',
              nameRequired: 'Le nom est requis.',
              slugRequired: 'Le slug est requis.',
              slugInvalid:
                'Le slug doit être en kebab-case et contenir entre 2 et 100 caractères.',
              reviewForm:
                'Vérifiez les champs mis en évidence et la configuration avant de soumettre.',
            },
          },
          Dialog: {
            createSuccess: 'Feature flag créé avec succès',
            updateSuccess: 'Feature flag mis à jour avec succès',
          },
          TypeChangeDialog: {
            title: 'Confirmer le changement de type',
            description:
              'Changer le type du feature flag réinitialisera toutes les variantes et règles de ciblage. Cette action est irréversible. Voulez-vous continuer ?',
            cancel: 'Annuler',
            confirm: 'Changer le type',
          },
        },
      },
      Card: {
        enabled: 'Activé',
        disabled: 'Désactivé',
        enableAction: 'Activer',
        disableAction: 'Désactiver',
        enabledSuccess: 'Feature flag activé avec succès',
        disabledSuccess: 'Feature flag désactivé avec succès',
        confirmEnableTitle: 'Activer {{name}} ?',
        confirmDisableTitle: 'Désactiver {{name}} ?',
        confirmToggleDescription:
          'Le changement s’applique immédiatement à toutes les évaluations de ce flag.',
        tryIt: 'Tester',
        view: 'Voir',
        configure: 'Configurer',
        targetingRules_one: 'règle de ciblage',
        targetingRules_other: 'règles de ciblage',
        variants_one: 'variante',
        variants_other: 'variantes',
        noTargeting:
          'Aucune règle de ciblage — toutes les évaluations retournent la valeur par défaut.',
        empty: 'Aucun feature flag pour le moment. Créez-en un pour commencer.',
      },
      TryIt: {
        title: 'Tester',
        description: 'Évaluer le flag',
        contextLabel: "Contexte d'évaluation",
        contextHint: 'Objet JSON — doit inclure "targetingKey".',
        invalidJson:
          'JSON invalide — veuillez corriger la syntaxe et réessayer.',
        missingTargetingKey:
          'Le contexte d\'évaluation doit inclure un champ "targetingKey".',
        result: 'Résultat',
        evaluatedValue: 'Valeur évaluée :',
        variant: 'Variante',
        close: 'Fermer',
        evaluate: 'Évaluer',
        evaluating: 'Évaluation…',
      },
      Types: {
        boolean: 'Booléen',
        string: 'String',
        number: 'Nombre',
        object: 'Objet (JSON)',
      },
      TargetingTypes: {
        basic: 'Ciblage simple',
        rollout_date: 'Rollout par date',
        rollout_percentage: 'Rollout par pourcentage',
      },
      CEL: {
        title: 'CEL (Common Expression Language)',
        description:
          'Évaluation de règles typée et sécurisée pour les feature flags',
        docs: 'Voir : https://github.com/google/cel-spec',
      },
      OpenFeature: {
        title: 'Compatible OpenFeature & OFREP',
        description:
          'Kaiten implémente les standards OpenFeature pour une évaluation de flags interopérable',
      },
    },
    Integrations: {
      title: 'Intégrations',
      PublishableKeys: {
        title: 'Clés publiables',
        subtitle:
          'Les clés qu’une page web utilise pour lire votre catalogue public et, si vous l’autorisez, démarrer des checkouts anonymes',
        Intro: {
          purpose:
            'Une clé publiable permet à une page web de lire votre catalogue public : elle envoie la clé dans l’en-tête Kaiten-Publishable-Key vers GET /public/catalog. Ce n’est pas un secret. Elle ne lit rien d’autre, et ne démarre de checkouts anonymes que si vous l’y autorisez.',
          listing:
            'Ce que le catalogue liste est décidé par l’interrupteur « Catalogue public » de chaque licence et de chaque add-on :',
          licenses: 'Licences',
          addons: 'Add-ons',
        },
        List: {
          new: 'Nouvelle clé publiable',
          includeRevoked: 'Inclure les clés révoquées',
          keyHint: '…{{hint}}',
          neverUsed: 'Jamais utilisée',
          noOrigins: 'Aucune origine de navigateur',
          showMore: 'Afficher {{count}} de plus',
          showFewer: 'Afficher moins',
          Columns: {
            label: 'Libellé',
            key: 'Clé',
            origins: 'Origines autorisées',
            created: 'Créée le',
            lastUsed: 'Dernière utilisation',
            status: 'Statut',
          },
          Status: {
            live: 'Active',
            revoked: 'Révoquée',
            anonymousCheckout: 'Checkout anonyme',
          },
          Actions: {
            edit: 'Modifier {{label}}',
            revoke: 'Révoquer {{label}}',
          },
          Filters: {
            search: 'Recherche',
            searchPlaceholder: 'Rechercher par libellé, fin de clé ou origine',
            clear: 'Effacer la recherche',
          },
          Empty: {
            title: 'Aucune clé publiable',
            description:
              'Créez une clé pour qu’une page web puisse lire votre catalogue public.',
            filteredTitle: 'Aucune clé ne correspond',
            filteredDescription:
              'Aucune clé publiable ne correspond à cette recherche.',
          },
        },
        Create: {
          title: 'Nouvelle clé publiable',
          description: 'La clé n’est affichée qu’une fois, à sa création.',
          submit: 'Créer la clé',
          Created: {
            title: 'Clé publiable créée',
            description:
              'Copiez la clé maintenant et placez-la dans votre page web.',
            warning:
              'Vous ne reverrez plus cette clé. Seuls ses quatre derniers caractères, {{hint}}, restent visibles dans la liste.',
            keyLabel: 'Clé {{label}}',
            copy: 'Copier la clé',
            copied: 'Clé copiée',
            copyFailed: 'La clé n’a pas pu être copiée',
            done: 'Terminé',
            Leave: {
              title: 'Fermer sans la clé ?',
              description:
                'Vous n’avez pas copié cette clé et elle ne sera plus affichée. Si vous fermez maintenant, vous devrez créer une nouvelle clé.',
              stay: 'Revenir à la clé',
              leave: 'Fermer sans copier',
            },
          },
        },
        Edit: {
          title: 'Modifier {{label}}',
          description:
            'Changez à quoi sert la clé, les origines qui peuvent l’envoyer et si elle ouvre le checkout anonyme. La clé elle-même ne change pas.',
          save: 'Enregistrer',
          saved: '{{label}} enregistrée',
          revoked:
            'Cette clé a été révoquée entre-temps. Une clé révoquée ne peut plus changer : créez-en une nouvelle à sa place.',
        },
        Form: {
          Labels: {
            label: 'Libellé',
            origins: 'Origines autorisées',
            anonymousCheckout: 'Autoriser le checkout anonyme',
            turnstileSiteKey: 'Clé de site Turnstile',
            turnstileSecret: 'Secret Turnstile',
          },
          Placeholders: {
            label: 'Site marketing',
            origins: 'https://www.example.com',
            turnstileSiteKey: '0x4AAAAAAA…',
          },
          Descriptions: {
            label:
              'À quoi sert la clé, pour distinguer vos clés (100 caractères au plus).',
            origins:
              'Une origine par ligne, {{max}} au plus : https://hôte, ou http://localhost, avec un port s’il y en a un. Sans chemin. Laissez vide pour n’autoriser aucune origine de navigateur.',
            anonymousCheckout:
              'Une fois activé, tout visiteur des origines de cette clé peut démarrer un checkout et créer un client. Il faut une clé de site et un secret.',
            turnstileSiteKey:
              'La clé publique de votre widget Turnstile : lettres, chiffres, tirets et tirets bas. La page dessine le widget avec elle.',
            turnstileSecret:
              'Le secret du même widget. Kaiten le stocke dans Vault et ne l’affiche plus jamais.',
            vaultMissing:
              'Le checkout anonyme nécessite un Vault configuré : ce déploiement ne peut pas stocker de secret Turnstile.',
          },
          Anonymous: {
            title: 'Checkout anonyme',
            description:
              'Permet à un visiteur sans compte d’acheter depuis votre page. Cloudflare Turnstile le protège, avec la clé de site et le secret d’un widget enregistré pour les origines ci-dessus.',
          },
          Secret: {
            stored:
              'Un secret est stocké pour cette clé. Il n’est jamais affiché.',
            removing: 'Le secret sera retiré à l’enregistrement.',
            replace: 'Remplacer',
            remove: 'Retirer',
            undo: 'Garder le secret',
            keep: 'Garder le secret actuel',
          },
          rejected: 'Pas une origine : {{origins}}',
          Errors: {
            label: 'Saisissez un libellé',
            labelTooLong: 'Ce libellé est trop long',
            origins:
              'Chaque origine est https://hôte[:port], ou http://localhost[:port], sans chemin, paramètres ni fragment',
            tooManyOrigins: 'C’est trop d’origines pour une seule clé',
            turnstileSiteKey:
              'Une clé de site compte de 1 à 255 lettres, chiffres, tirets ou tirets bas',
            turnstileSecretTooLong: 'Ce secret est trop long',
            turnstileSecretRequired:
              'Saisissez le nouveau secret, ou gardez l’actuel',
            turnstileSecretRemoved:
              'Le checkout anonyme a besoin d’un secret. Gardez le secret actuel, ou désactivez le checkout anonyme.',
            turnstileRequired:
              'Le checkout anonyme nécessite une clé de site et un secret. Renseignez les deux, ou désactivez-le.',
            vaultNotConfigured:
              'Ce déploiement n’a pas de Vault : il ne peut pas stocker de secret Turnstile. Configurez un Vault, ou laissez le checkout anonyme désactivé.',
          },
        },
        Revoke: {
          title: 'Révoquer {{label}} ?',
          description:
            'La clé qui se termine par {{hint}} cesse de fonctionner à la requête suivante : toute page qui l’envoie cesse de lire votre catalogue et ne peut plus démarrer de checkout anonyme. Une clé révoquée ne peut pas être rétablie : créez-en une nouvelle pour la remplacer.',
          confirm: 'Révoquer la clé',
          success: '{{label}} révoquée',
        },
      },
      Connectors: {
        title: 'Connecteurs',
        pageDescription:
          'Connectez à Kaiten votre CRM, vos outils de facturation et des assistants IA. Chaque connecteur fonctionne indépendamment et se configure par organisation.',
        Status: {
          connected: 'Connecté',
          lost: 'Connexion perdue',
          available: 'Disponible',
          unavailable: 'Indisponible',
          comingSoon: 'Bientôt disponible',
        },
        Sections: {
          connected: 'Connectés ({{count}})',
          crm: 'CRM',
          billing: 'Facturation',
          aiAssistants: 'Assistants IA',
          noConnectors: 'Aucun connecteur actif.',
        },
        Taglines: {
          attio: 'CRM B2B moderne',
          hubspot: 'Plateforme CRM',
          stripe: 'Facturation d’abonnements',
        },
        Assistants: {
          claude: {
            name: 'Claude',
            tagline:
              'Travaillez sur vos clients, instances et licences depuis Claude.',
          },
          chatgpt: {
            name: 'ChatGPT',
            tagline:
              'Travaillez sur vos clients, instances et licences depuis ChatGPT ou Codex.',
          },
          gemini: {
            name: 'Gemini',
            tagline:
              'Travaillez sur vos clients, instances et licences depuis Gemini.',
          },
          mcpServer: {
            name: 'Serveur MCP',
            tagline: 'Connectez tout autre client MCP à votre organisation.',
          },
        },
        Card: {
          connect: 'Connecter',
          manage: 'Gérer',
          reconnect: 'Reconnecter',
          connectExternal: 'Connecter {{name}} (s’ouvre dans un nouvel onglet)',
        },
        McpServer: {
          description:
            'Connectez un agent IA, comme Claude ou VS Code, à cette organisation par le serveur MCP de Kaiten. L’agent peut faire ce que peut la personne ou le jeton derrière lui, et rien de plus.',
          docs: 'Lire la documentation',
          urlLabel: 'URL du serveur MCP',
          copy: 'Copier l’URL du serveur MCP',
          copied: 'URL du serveur MCP copiée',
          copyFailed: 'L’URL n’a pas pu être copiée',
          auth: 'Chaque requête porte un jeton de compte de service dans son en-tête :',
          serviceAccounts: 'Créer un jeton dans Comptes de service',
          signInTitle: 'Se connecter depuis votre client',
          signIn:
            'Ajoutez cette URL à un client qui prend en charge la connexion. Il ouvre une fenêtre de connexion Kaiten, vous choisissez l’organisation, et l’agent agit avec votre rôle.',
          tokenTitle: 'Ou utiliser un jeton de compte de service',
          tokenAuth:
            'Pour une automatisation, ou un client sans connexion, chaque requête porte un jeton de compte de service dans son en-tête :',
          notHosted:
            'Ce déploiement n’héberge pas le serveur MCP. Le serveur est open source : faites-le tourner à côté de Kaiten, pointé sur l’API de ce déploiement.',
        },
        Toast: {
          connected: 'Connecteur Attio connecté.',
          disconnected: 'Connecteur Attio déconnecté.',
          mappingUpdated: 'Associations de champs Attio mises à jour.',
        },
        Stripe: {
          title: 'Connecteur Stripe',
          subtitle:
            'Kaiten compose ce que chaque client doit. Stripe l’encaisse.',
          openInStripe: 'Ouvrir dans Stripe',
          disconnect: 'Déconnecter',
          Mode: {
            test: 'Mode test',
            live: 'Mode production',
          },
          Lost: {
            title: 'La connexion à Stripe a été perdue',
            description:
              'L’accès de Kaiten à votre compte Stripe ne fonctionne plus : Stripe a refusé de le renouveler, comme il le fait quand cet accès est révoqué, ou l’accès renouvelé n’a pas pu être enregistré. Rien n’atteint Stripe tant qu’il n’est pas reconnecté, et les factures attendent d’ici là.',
            tile: 'Les factures attendent sa reconnexion',
          },
          Unavailable: {
            VAULT_NOT_CONFIGURED: {
              title: 'Stripe nécessite un Vault configuré',
              description:
                'Kaiten stocke la clé restreinte de votre compte Stripe dans Vault, et ce déploiement n’en a pas. Configurez Vault (VAULT_ADDR), puis revenez ici pour connecter Stripe. Les factures restent composées et transmises à votre outil de comptabilité en attendant.',
              tile: 'Stripe nécessite un Vault configuré',
            },
            NOT_ENTITLED: {
              title: 'Non inclus dans votre offre',
              description:
                'Le connecteur Stripe ne fait pas partie de l’offre de cette organisation. Changez d’offre pour connecter Stripe. Les factures restent composées et transmises à votre outil de comptabilité en attendant.',
              tile: 'Non inclus dans votre offre',
            },
            UNKNOWN: {
              title: 'Stripe n’est pas disponible ici',
              description:
                'Ce déploiement ne propose pas Stripe à l’organisation. Les factures sont composées et transmises à votre outil de comptabilité.',
              tile: 'Indisponible sur ce déploiement',
            },
            vaultDocs: 'Paramètres d’auto-hébergement',
          },
          Settings: {
            title: 'Connexion',
            description:
              'La clé restreinte de votre compte Stripe, et la façon dont Kaiten construit et envoie les factures.',
            descriptionOAuth:
              'Connecté par une autorisation accordée par Stripe : la façon dont Kaiten construit et envoie les factures. Une clé restreinte saisie ici la remplace.',
            oauthAccount: 'Compte {{account}}',
            readOnly:
              'Vous pouvez lire ces paramètres sans les modifier : le connecteur est configuré par quelqu’un qui peut écrire les paramètres de l’organisation.',
            connect: 'Connecter Stripe',
            reconnect: 'Connecter Stripe avec la clé enregistrée',
            reconnectOAuth: 'Connecter Stripe avec l’autorisation enregistrée',
            save: 'Enregistrer les modifications',
            keyLabel: 'Clé API restreinte',
            keyPlaceholder: 'rk_test_…',
            keyOnFilePlaceholder:
              'Clé enregistrée ({{mode}}) — saisissez-en une nouvelle pour la remplacer',
            keyOnFilePlaceholderNoMode:
              'Clé enregistrée — saisissez-en une nouvelle pour la remplacer',
            oauthPlaceholder:
              'Autorisation Stripe enregistrée — saisissez une clé pour l’utiliser à la place',
            keyHint:
              'Créez-la dans Stripe, sous Développeurs → Clés API. Kaiten la stocke dans Vault, la vérifie par un appel en lecture seule et ne l’affiche plus jamais.',
            keyReaches: 'Cette clé atteint un compte Stripe en {{mode}}.',
            taxBehaviorLabel: 'Taxes',
            taxBehaviorHint:
              'Si les montants composés par Kaiten excluent la taxe (Stripe l’ajoute) ou l’incluent déjà.',
            TaxBehavior: {
              EXCLUSIVE: 'Montants hors taxes',
              INCLUSIVE: 'Montants toutes taxes comprises',
            },
            automaticTaxLabel: 'Calculer la taxe automatiquement',
            automaticTaxHint:
              'Stripe Tax calcule la taxe de chaque facture. Il exige une adresse complète sur le client dans Stripe, sans quoi l’envoi de ses factures échoue.',
            autoFinalizeLabel: 'Finaliser les factures automatiquement',
            autoFinalizeHint:
              'Désactivé, une facture reste un brouillon dans Stripe, où quelqu’un la relit, et Kaiten la finalise à la demande.',
            Errors: {
              keyRequired: 'Collez la clé restreinte de votre compte Stripe.',
              secretKey:
                'Utilisez une clé restreinte (rk_…) : une clé secrète (sk_…) donne à Kaiten un accès bien plus large que nécessaire.',
              publishableKey:
                'Une clé publiable (pk_…) ne peut pas créer de factures. Utilisez une clé restreinte (rk_…).',
              keyFormat:
                'Une clé restreinte commence par rk_test_ ou rk_live_, suivi de lettres et de chiffres.',
            },
          },
          Split: {
            title: 'Qui fait quoi',
            kaiten: 'Kaiten gère',
            stripe: 'Stripe gère',
            Kaiten: {
              catalogue: 'Le catalogue et ses prix',
              entitlements: 'Ce à quoi chaque instance a droit',
              usage: 'Le journal d’usage',
              subscription: 'L’abonnement de chaque instance',
              content: 'Ce que dit chaque facture',
            },
            Stripe: {
              tax: 'La taxe',
              numbering: 'La numérotation des factures',
              presentation: 'L’aspect d’une facture et son envoi',
              payment: 'Le paiement et les reçus',
              dunning: 'Les relances',
            },
          },
          Permissions: {
            title: 'Permissions de la clé',
            description:
              'Créez la clé restreinte avec exactement ces permissions : ni plus, ni moins.',
            write: '{{resource}} : écriture',
            read: '{{resource}} : lecture',
          },
          Toast: {
            connected: 'Stripe est connecté.',
            saved: 'Paramètres Stripe enregistrés.',
            disconnected: 'Stripe est déconnecté.',
            oauthReplaced:
              'Kaiten ne peut pas reprendre l’accès que Stripe lui a accordé : révoquez-le dans votre compte Stripe.',
          },
          Disconnect: {
            title: 'Déconnecter Stripe ?',
            description:
              'Kaiten cesse d’envoyer les factures à Stripe et de les relire. La clé reste enregistrée, pour que se reconnecter ne la redemande pas. Les factures déjà dans Stripe ne sont pas touchées.',
            descriptionOAuth:
              'Kaiten cesse d’envoyer les factures à Stripe et de les relire. Les factures déjà dans Stripe ne sont pas touchées. Kaiten ne peut pas reprendre l’accès que Stripe lui a accordé : révoquez-le dans votre compte Stripe pour cela.',
            confirm: 'Déconnecter',
            subscriptions_one:
              '{{count}} abonnement non annulé est encore encaissé par Stripe.',
            subscriptions_other:
              '{{count}} abonnements non annulés sont encore encaissés par Stripe.',
            invoices_one:
              '{{count}} facture non réglée est encore dans Stripe.',
            invoices_other:
              '{{count}} factures non réglées sont encore dans Stripe.',
          },
        },
        Wizard: {
          headerTitle: 'Connecter Attio',
          headerSubtitle:
            'Configurez le sens de synchronisation Kaiten → Attio',
          cancel: 'Annuler',
          back: 'Retour',
          continue: 'Continuer',
          finish: 'Terminer',
          stepProgress: 'Étape {{current}} sur {{total}}',
          Steps: {
            connect: 'Connexion',
            schema: 'Schéma',
          },
          Connect: {
            title: 'Connectez-vous à votre espace de travail Attio',
            description:
              "Collez un jeton d'API Attio. Vous pouvez en générer un dans Attio → Settings → Developers → API tokens. Le jeton est limité à un seul espace de travail Attio, où Kaiten synchronisera.",
            tokenLabel: "Jeton d'API Attio",
            tokenPlaceholder: 'atk_live_••••••••••••••••••',
            tokenHint:
              'Stocké chiffré. Révocable à tout moment depuis votre espace de travail Attio.',
            syncPolicyLabel: 'Politique de synchronisation',
            syncPolicyHint:
              "Comportement lorsqu'une fiche liée est absente lors d'une synchro.",
            SyncPolicy: {
              createAndBind: 'Créer & lier (recommandé)',
              failAndRetry: 'Échouer & réessayer',
            },
          },
          Schema: {
            title: 'Associez les données Kaiten à Attio',
            description:
              "Customer → Company Attio, Instance → Workspace Attio. Les valeurs sont synchronisées en texte. Les défauts ci-dessous sont toujours appliqués ; ajoutez des associations optionnelles vers des slugs d'attributs Attio existants.",
            defaultsTitle: 'Toujours synchronisé (défauts)',
            optionalTitle: 'Associations de champs optionnelles',
            addRow: 'Ajouter une association',
            selectSourceField: 'Sélectionnez un champ source…',
            searchSourceField: 'Rechercher un champ…',
            kaitenTable: 'Table Kaiten : {{table}}',
            attioSlugPlaceholder: 'attio_attribute_slug',
            invalidSlug:
              'Les slugs Attio sont en snake_case minuscule (lettres, chiffres, underscores).',
            incompleteMapping:
              'Choisissez un champ source Kaiten et un slug d’attribut Attio.',
            duplicateSource:
              'Chaque champ source Kaiten ne peut être associé qu’une fois.',
            duplicateTarget:
              'Deux champs d’un même objet Attio ne peuvent pas cibler le même slug d’attribut.',
            defaultBadge: 'Défaut',
            removeMapping: "Supprimer l'association",
            SourceFieldGroup: {
              company: 'Company (depuis Customer)',
              workspace: 'Workspace (depuis Instance)',
            },
            Table: {
              sourceField: 'Champ source Kaiten',
              attioObject: 'Objet Attio',
              attioSlug: 'Attribut Attio (slug)',
            },
            FooterNote: {
              title: 'Les attributs Attio doivent exister au préalable',
              description:
                "Les associations ciblent des slugs d'attributs Attio existants et sont écrites en texte. Créez d'abord l'attribut dans votre espace de travail Attio.",
              helpLink: 'Comment créer un attribut personnalisé dans Attio',
            },
          },
        },
        Detail: {
          subtitle:
            'Connecteur Attio limité au workspace, configuré pour cette organisation.',
          openInAttio: 'Ouvrir dans Attio',
          disconnect: 'Déconnecter',
          DisconnectDialog: {
            title: 'Déconnecter Attio ?',
            description:
              'Cette action supprime la configuration Attio enregistrée (clé API, politique de synchro, associations de champs) et arrête les synchronisations futures. Les enregistrements déjà créés dans Attio sont conservés.',
            confirmButton: 'Déconnecter',
          },
          Config: {
            syncPolicy: 'Politique de synchro',
            fieldMappings: 'Associations de champs',
            apiUrl: 'URL API Attio',
          },
          EditMapping: {
            title: 'Modifier les associations de champs',
            description:
              "Ajustez les associations optionnelles champ source → attribut Attio. Les défauts s'appliquent toujours ; les changements ne concernent que les prochaines synchros.",
          },
          SyncedRecords: {
            title: 'Enregistrements synchronisés',
            description:
              'Customers et instances Kaiten liés à une fiche Attio.',
            refresh: 'Rafraîchir',
            loading: 'Chargement des enregistrements…',
            error: 'Échec du chargement des enregistrements.',
            empty:
              'Aucun enregistrement synchronisé vers Attio pour le moment.',
            never: 'Jamais',
            statusSynced: 'Synchronisé',
            statusError: 'Erreur',
            Table: {
              record: 'Enregistrement Kaiten',
              object: 'Objet Attio',
              recordId: 'Id de fiche Attio',
              syncedAt: 'Synchronisé le',
              status: 'Statut',
            },
          },
        },
        EntitySync: {
          title: 'Synchronisation Attio',
          customerDescription: 'Ce client est lié à une société du CRM',
          instanceDescription: 'Cette instance est liée à un workspace du CRM',
          domain: 'Domaine',
          syncStatus: 'Statut de synchro',
          lastSynced: 'Dernière synchro',
          never: 'Jamais',
          viewInCrm: 'Voir dans le CRM',
          openInAttio: 'Ouvrir dans Attio',
          tooltipTitle: 'Synchronisé avec Attio',
          statusSynced: 'Synchronisé avec Attio',
          statusError: 'Erreur de synchro Attio',
          statusPending: 'Synchronisation Attio en cours',
          statusPendingShort: 'En cours',
          statusDelayed:
            'La synchronisation Attio prend plus de temps que prévu',
          pendingDescription:
            'Kaiten crée l’enregistrement correspondant dans Attio.',
          updatingDescription:
            'Kaiten met à jour l’enregistrement correspondant dans Attio.',
          delayedDescription:
            'La synchronisation continue ou sera relancée en arrière-plan.',
          errorDialog: {
            openLabel: 'Voir le détail de l’erreur de synchronisation Attio',
            title: 'Erreur de synchronisation Attio',
            description:
              'Consultez la dernière erreur retournée lors de la synchronisation de cet enregistrement avec Attio.',
            recordId: 'ID de fiche Attio',
            lastAttempt: 'Dernière tentative',
            errorDetails: 'Détail de l’erreur',
          },
        },
      },
      ServiceAccounts: {
        title: 'Comptes de service',
        description:
          "Les comptes de service permettent d'authentifier des applications et services avec des permissions granulaires par scope",
        createButton: 'Créer un compte de service',
        emptyState:
          "Aucun compte de service pour l'instant. Créez-en un pour commencer.",
        tokensCount: '{{count}} token',
        tokensCount_other: '{{count}} tokens',
        createdAt: 'Créé le',
        generateToken: 'Générer un token',
        noTokens:
          'Aucun token pour ce compte de service. Générez-en un pour commencer.',
        noActiveTokens: 'Aucun token actif. Tous les tokens ont été révoqués.',
        noRevokedTokens: 'Aucun token révoqué.',
        deleteServiceAccount: 'Supprimer le compte de service',
        deleteConfirmTitle: 'Supprimer le compte de service',
        deleteConfirmDescription:
          'Voulez-vous vraiment supprimer le compte de service « {{name}} » ? Tous ses tokens sont révoqués aussitôt, et ce qui les utilise cesse de s’authentifier. Cette action est irréversible.',
        deleteSuccess: 'Compte de service supprimé',
        Filters: {
          activeTokens: 'Tokens actifs',
          revokedTokens: 'Tokens révoqués',
        },
        Dialog: {
          createTitle: 'Créer un compte de service',
          createDescription:
            'Créer un nouveau compte de service pour authentifier vos applications et services.',
          nameLabel: 'Nom',
          namePlaceholder: 'ex. Pipeline CI/CD',
          nameDescription:
            'Choisissez un nom descriptif pour ce compte de service',
          nameRequired: 'Le nom est requis',
          createButton: 'Créer',
        },
        NewToken: {
          title: 'Nouveau token',
          description: 'Pour le compte de service {{name}}',
          Details: {
            title: 'Détails',
            nameLabel: 'Nom',
            namePlaceholder: 'ex. SDK de production',
            nameDescription:
              'Indiquez où le token sert, pour savoir lequel révoquer',
            nameRequired: 'Le nom du token est requis',
            expirationLabel: "Date d'expiration",
            expirationDescription:
              "Laissez vide pour un token qui n'expire jamais",
          },
          Access: {
            title: 'Accès',
            description:
              "Ce que ce token peut atteindre : partez d'un préréglage, puis ajustez chaque ressource.",
            adjust: 'Ajuster par ressource',
            dialogTitle: 'Accès par ressource',
            dialogDescription: "Choisissez l'accès de chaque ressource.",
            done: 'Terminé',
            clear: 'Effacer',
            accessRequired: 'Accordez un accès à au moins une ressource',
            summary: '{{count}} scope',
            summary_other: '{{count}} scopes',
            empty: 'Aucun accès sélectionné',
          },
          onceWarning:
            "Le token n'est affiché qu'une fois, juste après sa création : Kaiten n'en garde qu'une empreinte.",
          submit: 'Créer le token',
          Created: {
            title: 'Token créé',
            description: '{{token}}, pour le compte de service {{name}}',
            copyTitle: 'Copiez votre token maintenant',
            copyWarning:
              'Vous ne pourrez plus le voir une fois cette page quittée.',
            copyToken: 'Copier le token',
            copied: 'Token copié dans le presse-papiers',
            copyFailed: 'Le token n’a pas pu être copié',
            detailsTitle: 'Détails',
            scopes: 'Scopes',
            expires: 'Expire',
            never: 'Jamais',
            done: 'Retour aux comptes de service',
          },
        },
        Scopes: {
          presetGrants: '{{level}} : {{resources}}',
          levelsLabel: 'Accès : {{resource}}',
          Levels: {
            none: 'Aucun accès',
            read: 'Lecture',
            write: 'Lecture et écriture',
          },
          Groups: {
            customers: { label: 'Clients' },
            licensing: { label: 'Licences' },
            featureFlags: { label: 'Feature flags' },
            releases: { label: 'Releases' },
            billing: { label: 'Facturation' },
            organization: { label: 'Organisation' },
          },
          Presets: {
            dataPlane: {
              label: 'Plan de données',
              description:
                "Un SDK dans votre produit : évalue les flags, lit les licences, remonte l'usage",
            },
            controlPlane: {
              label: 'Plan de contrôle',
              description:
                'Une automatisation qui pilote votre parc : clients, licences, releases, déploiements',
            },
          },
          Resources: {
            models: {
              label: 'Mod\u00e8les',
              description: 'G\u00e9rer le catalogue des mod\u00e8les IA',
            },
            components: {
              label: 'Composants',
              description:
                'Accès aux versions de composants livrées dans les releases',
            },
            customers: {
              label: 'Clients',
              description: 'Accès aux données et à la gestion des clients',
            },
            featureFlags: {
              label: 'Feature flags',
              description: 'Accès à la configuration des feature flags',
            },
            instances: {
              label: 'Instances',
              description:
                "Accès à la gestion des instances et aux remontées d'usage",
            },
            licenses: {
              label: 'Licences',
              description: 'Accès à la gestion des licences',
            },
            entitlements: {
              label: 'Droits',
              description: 'Accès aux définitions de droits',
            },
            addons: {
              label: 'Add-ons',
              description:
                "Accès au catalogue des add-ons : versions, prix et droits qu'ils accordent",
            },
            features: {
              label: 'Fonctionnalités',
              description:
                "Accès au catalogue des fonctionnalités : l'étape, la cible et l'historique de chacune",
            },
            deploymentZones: {
              label: 'Zones de déploiement',
              description: 'Accès à la gestion des zones de déploiement',
            },
            releases: {
              label: 'Releases',
              description: 'Accès à la gestion des releases',
            },
            metadataFields: {
              label: 'Champs de métadonnées',
              description: 'Accès aux définitions des champs de métadonnées',
            },
            notifications: {
              label: 'Notifications',
              description:
                'Accès à son propre fil de notifications et à ses préférences',
            },
            billing: {
              label: 'Facturation',
              description:
                'Accès aux abonnements, aux factures, à la file de transmission et aux réglages de facturation',
            },
            vouchers: {
              label: 'Codes promo',
              description:
                "Accès aux codes promo : création, publication, archivage et révocation d'une utilisation",
            },
            voucherRedemptions: {
              label: 'Utilisations de codes promo',
              description:
                "Accès aux codes promo d'une instance : vérifier un code et l'utiliser",
            },
            customerSessions: {
              label: 'Sessions client',
              description:
                "Accès aux sessions client : en ouvrir une pour la page de facturation en libre-service d'un client, et y mettre fin",
            },
            publishableKeys: {
              label: 'Clés publiables',
              description:
                'Accès aux clés publiables : émettre et révoquer les clés pk_ avec lesquelles une page web lit le catalogue public',
            },
            organizations: {
              label: 'Organisations',
              description:
                "Accès aux paramètres de l'organisation et aux connecteurs",
            },
            tokens: {
              label: 'Tokens',
              description: 'Accès aux comptes de service et à leurs tokens',
            },
            webhooks: {
              label: 'Webhooks',
              description:
                'Accès aux webhooks sortants et à leurs livraisons ; la lecture donne accès au contenu des événements livrés, qui peut contenir des données personnelles de vos clients',
            },
            betaFeatures: {
              label: 'Fonctionnalités bêta',
              description:
                "Activer ou désactiver les fonctionnalités bêta de l'organisation",
            },
          },
        },
        Token: {
          expired: 'Expiré',
          expires: 'Expire',
          revoked: 'Révoqué',
          scopes: 'Scopes',
          externalId: 'ID externe',
          createdBy: 'Créé par',
          revokedOn: 'Révoqué',
          by: 'par',
          revoke: 'Révoquer',
          revokeConfirmTitle: 'Révoquer le token',
          revokeConfirmDescription:
            'Voulez-vous vraiment révoquer le token « {{name}} » ? Cette action est irréversible.',
          revokeSuccess: 'Token révoqué avec succès',
          typeCustom: 'Personnalisé',
          filterAll: 'Tous',
          filterActive: 'Actifs',
          filterRevoked: 'Révoqués',
        },
      },
      Webhooks: {
        sectionTitle: 'Webhooks',
        sectionDescription:
          'Configurez des webhooks pour les événements du cycle de vie',
        pageDescription:
          "Configurez des webhooks d'événements et consultez l'historique récent des livraisons.",
        title: "Webhooks d'événements",
        description:
          'Configurez des webhooks déclenchés lorsque des événements du cycle de vie spécifiques se produisent. Vous pouvez sélectionner plusieurs événements pour un même webhook.',
        newButton: 'Nouveau webhook',
        emptyState: 'Aucun webhook configuré pour le moment.',
        emptyStateHint:
          'Créez un webhook pour recevoir des notifications quand des événements se produisent.',
        Tabs: {
          event: 'Événements',
          history: 'Historique',
        },
        EventGroups: {
          model: 'Modèles',
          customer: 'Clients',
          instance: 'Instances',
          license: 'Licences',
          licenseFamily: 'Familles de licences',
          addon: 'Add-ons',
          entitlement: 'Droits',
          entitlementGroup: 'Groupes de droits',
          usage: 'Utilisation',
          subscription: 'Abonnements',
          invoice: 'Factures',
          voucher: 'Codes promo',
          payment: 'Paiements',
          checkout: 'Checkouts',
          feature: 'Fonctionnalités',
          featureFlag: 'Feature flags',
          release: 'Releases',
          deploymentZone: 'Zones de déploiement',
          component: 'Components',
          metadataField: 'Champs de métadonnées',
          identity: 'Identité et accès',
          other: 'Autres événements',
        },
        Views: {
          label: 'Affichage des webhooks',
          matrix: 'Matrice',
        },
        Matrix: {
          region: 'Matrice des événements des webhooks',
          search: 'Rechercher des événements',
          onlyUnheard: 'Événements sans webhook uniquement',
          status: '{{count}} sur {{total}} sans webhook',
          editDestination: 'Modifier le webhook {{host}} ({{destination}})',
          event: 'Événement',
          coverage: 'Couverture',
          events_one: '{{count}} événement',
          events_other: '{{count}} événements',
          group_one: '{{name}} · {{count}} événement',
          group_other: '{{name}} · {{count}} événements',
          groupReceived_one: '{{count}} événement reçu sur {{total}}',
          groupReceived_other: '{{count}} événements reçus sur {{total}}',
          groupUnheard_one: '{{count}} sans webhook',
          groupUnheard_other: '{{count}} sans webhook',
          allReceived: 'Tous reçus',
          received: 'Reçu',
          receivedEveryEvent: 'Reçu (tous les événements)',
          notReceived: 'Non reçu',
          noWebhook: 'Sans webhook',
          receivers_one: '{{count}} webhook',
          receivers_other: '{{count}} webhooks',
          notOffered: 'Non proposé',
          unknownType: 'Type inconnu',
          notOfferedReason:
            'Non proposé dans le sélecteur : cet événement est émis à chaque lecture ou évaluation. Un webhook recevrait donc une requête à chaque fois.',
          unknownReason:
            'Cette version ne connaît pas ce type d’événement. Un webhook peut tout de même le recevoir.',
          noMatch: 'Aucun événement ne correspond à « {{query}} ».',
          noUnheard: 'Chaque événement proposé est reçu par un webhook.',
          noUnheardMatch:
            'Aucun événement sans webhook ne correspond à « {{query}} ».',
          incomplete:
            'Seuls les {{count}} premiers webhooks sont lus. Un événement affiché sans webhook peut en avoir un au-delà de cette liste.',
          legend: 'Légende de la matrice',
        },
        Filters: {
          queryPlaceholder: 'Rechercher des webhooks',
        },
        Table: {
          events: 'Événements',
          url: 'URL du webhook',
          signingSecret: 'Secret de signature',
          created: 'Créé',
          showSigningSecret: 'Afficher le secret de signature',
          hideSigningSecret: 'Masquer le secret de signature',
          copySigningSecret: 'Copier le secret de signature',
          signingSecretCopied: 'Secret de signature copié',
          signingSecretLoadError:
            'Impossible de charger le secret de signature',
          signingSecretCopyError: 'Impossible de copier le secret de signature',
          edit: 'Modifier le webhook {{host}}',
          deliveries: 'Livraisons',
          everyEvent: 'Tous les événements',
        },
        Form: {
          titleNew: 'Nouveau webhook',
          titleEdit: 'Modifier le webhook',
          descriptionNew:
            "Choisissez les événements à recevoir et l'URL qui les reçoit.",
          descriptionEdit:
            "Modifiez l'URL ou les événements. Le secret de signature reste le même.",
          createButton: 'Créer le webhook',
          createSuccess: 'Webhook créé',
          updateSuccess: 'Webhook mis à jour',
          eventsRequired: 'Sélectionnez au moins un événement.',
          urlRequired: "L'URL du webhook est obligatoire.",
          urlInvalid: 'Saisissez une URL http ou https valide.',
          destination: {
            title: 'Destination',
            urlLabel: 'URL du webhook',
            urlPlaceholder: 'https://api.example.com/webhooks/kaiten',
            urlDescription:
              "Le webhook reçoit une requête POST avec le contenu de l'événement dès que l'un des événements sélectionnés se produit.",
            chatNoticeTitle: 'Envoyé comme messages de chat',
            chatNotice:
              "Ceci est un webhook entrant {{service}}. Kaiten met chaque événement en forme de message {{service}} au lieu d'envoyer l'événement brut.",
          },
          events: {
            title: 'Événements',
            description:
              'Choisissez les événements qui déclenchent ce webhook.',
            keepEveryEvent: 'Continuer à recevoir tous les événements',
            keepEveryEventDescription:
              "Ce webhook n'a pas de filtre d'événements : il reçoit tous les événements, y compris les types d'événements ajoutés plus tard.",
            narrowingNotice:
              'Une fois enregistré, ce webhook ne recevra plus que les événements choisis. La console ne pourra plus lui faire recevoir tous les événements.',
          },
          picker: {
            searchLabel: 'Rechercher des événements',
            searchPlaceholder: 'Rechercher par libellé, nom ou type',
            searchClear: 'Effacer la recherche',
            searchResults_one: '{{count}} événement correspond',
            searchResults_other: '{{count}} événements correspondent',
            noResults: 'Aucun événement ne correspond à « {{query}} ».',
            presets: {
              label: 'Préréglages',
              instanceLifecycle: 'Cycle de vie des instances',
              billing: 'Facturation',
              usageAlerts: "Alertes d'usage",
            },
            presetCount: '{{count}} événements',
            selectGroup: 'Sélectionner tous les événements « {{group}} »',
            selectMatching: 'Sélectionner les événements « {{group}} » trouvés',
            groupCount: '{{selected}} / {{total}}',
            groupCountLabel: '{{selected}} sur {{total}} sélectionnés',
            otherNote:
              'Déjà abonnés, mais non proposés par cette console. Décochez pour retirer.',
          },
          selection: {
            title: 'Sélection',
            count_one: '{{count}} événement sélectionné',
            count_other: '{{count}} événements sélectionnés',
            empty: 'Aucun événement sélectionné.',
            everyEvent: 'Tous les événements',
            clear: 'Tout effacer',
            allOfGroup: 'Les {{count}} événements',
            removeEvent: 'Retirer {{event}}',
            removeGroup: 'Retirer les {{count}} événements « {{group}} »',
          },
        },
        Deliveries: {
          title: 'Livraisons',
          cell: {
            none: "Aucune livraison pour l'instant",
            loadError: 'Livraisons indisponibles',
            summary: '{{when}} · {{outcome}}',
            allDelivered: 'toutes livrées',
            failures_one: '{{count}} échec',
            failures_other: '{{count}} échecs',
            retrying_one: '{{count}} nouvel essai prévu',
            retrying_other: '{{count}} nouveaux essais prévus',
            inFlight_one: '{{count}} en cours',
            inFlight_other: '{{count}} en cours',
            ariaLabel:
              'Livraisons de {{host}} : {{summary}}. Ouvrir les détails.',
            tooltip_one:
              'Dernière livraison. Livrées : {{delivered}}, en échec : {{failed}}, nouvel essai prévu : {{retrying}}, en cours : {{inFlight}}.',
            tooltip_other:
              '{{count}} dernières livraisons. Livrées : {{delivered}}, en échec : {{failed}}, nouvel essai prévu : {{retrying}}, en cours : {{inFlight}}.',
          },
          Dialog: {
            rate: '{{delivered}} / {{total}} livrées · {{percent}}',
            rateHint_one: 'Sur la livraison la plus récente de ce webhook.',
            rateHint_other:
              'Sur les {{count}} livraisons les plus récentes de ce webhook.',
            empty:
              "Aucune livraison pour l'instant. Elles apparaissent ici dès qu'un des événements de ce webhook est publié.",
            loadError: 'Échec du chargement des livraisons.',
            back: 'Retour aux livraisons',
          },
          Chronology: {
            label: 'Livraisons',
            created: 'Webhook créé',
            updated: 'Webhook modifié',
            older: 'Les livraisons plus anciennes ne sont pas affichées',
          },
          Outcome: {
            duration: '{{value}} ms',
            attempts_one: '{{count}} tentative',
            attempts_other: '{{count}} tentatives',
            noResponse: 'Aucune réponse',
            pending: 'En attente · tentative {{count}}',
            sending: 'En cours · tentative {{count}}',
            retrying_one: 'Nouvel essai après {{count}} tentative',
            retrying_other: 'Nouvel essai après {{count}} tentatives',
            nextAttempt: 'prochaine tentative le {{when}}',
          },
          Detail: {
            title: 'Détails de la livraison',
            description: '{{eventName}}, le {{deliveredAt}}',
            unknownEvent: 'Événement inconnu',
            messageId: 'ID du message',
            resend: 'Renvoyer',
            resending: 'Renvoi…',
            resendNoMessage:
              "Cette livraison ne peut pas être renvoyée : l'API n'a pas indiqué son message.",
            resendNoScope:
              'Votre jeton doit avoir le scope write:webhooks pour renvoyer une livraison.',
            resendSending: 'Cette livraison est en cours d’envoi.',
            resendNoBody:
              "Cette livraison ne peut pas être renvoyée : son corps n'est plus disponible.",
            bodySent: 'Corps envoyé',
            bodyFidelity:
              'Resérialisé par le fournisseur de livraison : équivalent à ce qui a été envoyé, mais pas identique octet pour octet, il ne permet donc pas de vérifier la signature.',
            bodyLabel: 'Corps envoyé, en JSON',
            chatEvent: 'Événement',
            chatEventHint:
              "Ce point de terminaison reçoit un message {{service}} construit à partir de cet événement ; le message lui-même n'est pas conservé.",
            chatEventLabel: 'Événement, en JSON',
            copyBody: 'Copier le corps',
            bodyCopied: 'Corps copié',
            bodyCopyError: 'Impossible de copier le corps',
            bodyGone: 'Corps plus disponible',
            bodyGoneHint:
              'Le fournisseur de livraison ne conserve les corps des messages que pendant une durée limitée : celui-ci ne peut plus être affiché. Les tentatives et réponses ci-dessous restent disponibles.',
            bodyNotReported:
              "Cette version de l'API n'indique pas le message d'une livraison : son corps ne peut pas être chargé. Les tentatives et réponses ci-dessous proviennent de l'historique.",
            deliveryNotFound:
              'Cette livraison est introuvable. Le webhook a peut-être été supprimé, ou le fournisseur de livraison ne la conserve plus.',
            bodyLoadError: 'Impossible de charger le corps.',
            response: 'Réponse · tentative {{index}} sur {{count}}',
            responseBodyLabel: 'Corps de la réponse du point de terminaison',
            noResponseBody: "Le point de terminaison n'a renvoyé aucun corps.",
            noResponseReceived: "Le point de terminaison n'a pas répondu.",
            resentManually: 'Renvoyée manuellement',
            attempts: 'Tentatives',
            attemptLabel: 'Afficher la tentative {{index}}',
            noAttempt: 'Aucune tentative pour le moment.',
            Columns: {
              attempt: 'Tentative',
              time: 'Heure',
              trigger: 'Déclenchement',
              result: 'Résultat',
              duration: 'Durée',
            },
            resendQueued:
              'Renvoi programmé. La nouvelle tentative apparaîtra dans un instant.',
            resendPayloadUnavailable:
              "Le corps de cette livraison n'est plus disponible : elle ne peut pas être renvoyée.",
            resendNotDelivered:
              'Cette livraison ne peut plus être renvoyée. Elle a peut-être été supprimée.',
            resendRefused: 'Le fournisseur de livraison a refusé ce renvoi.',
            resendUnavailable:
              'Le fournisseur de livraison est occupé. Réessayez dans un instant.',
          },
          Trigger: {
            scheduled: 'Planifié',
            manual: 'Manuel',
          },
        },
        History: {
          sectionTitle: 'Historique des webhooks',
          sectionDescription:
            "Historique des livraisons de webhooks avec le statut et les détails d'échec",
          description:
            "Tentatives de livraison récentes pour vos webhooks. Les livraisons échouées incluent les détails de l'erreur.",
          emptyState: 'Aucune livraison de webhook pour le moment.',
          emptyStateHint:
            'Les livraisons apparaîtront ici après le déclenchement de vos webhooks.',
          Filters: {
            queryPlaceholder: 'Rechercher des livraisons',
          },
          filterBy: 'Filtrer par',
          eventFilter: 'Événement',
          hookFilter: 'URL du webhook',
          allEvents: 'Tous les événements',
          allWebhooks: 'Tous les webhooks',
          Stats: {
            total: 'Total : {{count}}',
            success: 'OK : {{count}}',
            failed: 'Échecs : {{count}}',
          },
          Status: {
            success: 'OK',
            pending: 'En attente',
            fail: 'Échec',
            sending: 'En cours',
            retrying: 'Nouvel essai prévu',
          },
          Table: {
            date: 'Date',
            hookUrl: 'URL du webhook',
            event: 'Événement',
            status: 'Statut',
            response: 'Réponse',
            actions: 'Actions',
            viewDetails: 'Voir les détails',
            emptyState:
              'Aucune livraison ne correspond aux filtres sélectionnés.',
          },
        },
      },
    },
    Billing: {
      title: 'Facturation',
      Invoices: {
        title: 'Factures',
        Subtitles: {
          all: 'Toutes les factures de votre organisation, tous clients et instances confondus.',
          overdue:
            'Les factures dont l’échéance est passée et qui restent impayées, tous clients et instances confondus.',
          held: 'Les factures bloquées avant leur émission. Chacune attend qu’on la vérifie, puis qu’on la débloque ou la recompose.',
          waiting:
            'Les factures en attente de votre ERP, les plus anciennes d’abord. Un job ou la CLI les prend dans la file et les acquitte une fois comptabilisées.',
          acknowledged:
            'Les factures que votre ERP a prises dans la file et acquittées une fois comptabilisées.',
        },
        Views: {
          all: 'Toutes',
          overdue: 'En retard',
          held: 'Bloquées',
          waiting: 'Transmission',
          acknowledged: 'Acquittées',
        },
        Lines: {
          title: 'Lignes',
        },
        Empty: {
          title: 'Aucune facture pour le moment',
          description:
            'Une facture est composée lorsqu’un abonnement atteint une échéance. Abonnez une instance pour commencer à facturer.',
          instances: 'Aller aux instances',
          filteredTitle: 'Aucune facture ne correspond à ces filtres',
          filteredDescription: 'Effacez les filtres pour en voir davantage.',
          scopedCustomerTitle: 'Aucune facture pour ce client',
          scopedInstanceTitle: 'Aucune facture pour cette instance',
          scopedDescription:
            'Rien n’a encore été facturé. Une facture est composée lorsqu’un abonnement atteint une échéance.',
          showAll: 'Afficher toutes les factures',
          overdueTitle: 'Aucune facture en retard',
          overdueDescription:
            'Une facture impayée dont l’échéance est dépassée apparaît ici.',
          heldTitle: 'Aucune facture bloquée',
          heldDescription:
            'Une facture bloquée par un contrôle apparaît ici jusqu’à ce que quelqu’un la libère ou la recompose.',
        },
        Filters: {
          clear: 'Effacer les filtres',
          remove: 'Retirer le filtre {{filter}}',
          chip: '{{field}} : {{value}}',
          search: 'Recherche',
          searchPlaceholder: 'Client, instance ou facture',
          status: 'Statut',
          kind: 'Type',
          provider: 'Fournisseur',
          handoff: 'Transmission',
          overdue: 'En retard',
          held: 'Bloquées',
          customer: 'Client',
          instance: 'Instance',
          issued: 'Émission',
          servicePeriod: 'Début de la période de service',
        },
        Toasts: {
          released: 'Facture débloquée',
          paid: 'Facture marquée comme payée',
          writtenOff: 'Facture passée en perte',
          voided: 'Facture annulée',
          recomposed: 'Facture recomposée',
          replaced: 'Facture de remplacement composée',
          pushRequested:
            'Envoi demandé. Kaiten vérifie à nouveau toutes les quelques secondes.',
          finalized: 'Facture finalisée dans Stripe',
          synced: 'Facture lue dans Stripe',
          syncedPaid: 'Facture lue dans Stripe : elle est payée',
          pushed: 'Stripe a la facture',
          pushFailedAgain: 'L’envoi a de nouveau échoué',
          awaitingFinalization:
            'Stripe a le brouillon. Finalisez-le une fois relu.',
        },
        Detail: {
          title: '{{kind}} · facture du {{date}}',
          subtitle: '{{customer}} · {{instance}}',
          Actions: {
            menu: 'Actions',
            markPaid: 'Marquer comme payée',
            recompose: 'Recomposer',
            releaseHold: 'Débloquer la facture',
            void: 'Annuler la facture',
            voidThenRecompose: 'Annuler et recomposer',
            writeOff: 'Passer en perte',
            retryPush: 'Relancer l’envoi',
            push: 'Envoyer maintenant',
            finalize: 'Finaliser dans Stripe',
            sync: 'Lire dans Stripe',
            purgedUsage:
              'L’usage de cette période n’est plus conservé (avant le {{date}}) : elle ne peut pas être recomposée.',
            instanceDeleted:
              'L’instance de cette facture a été supprimée : rien ne peut être recomposé pour elle.',
          },
          Provider: {
            title: 'Fournisseur de paiement',
            Collection: {
              SEND_INVOICE:
                'Stripe envoie la facture au client et encaisse le paiement.',
              CHARGE_AUTOMATICALLY:
                'Stripe prélève le moyen de paiement enregistré à l’échéance de la facture.',
            },
            status: 'Statut dans Stripe',
            Status: {
              draft: 'Brouillon',
              open: 'Ouverte',
              paid: 'Payée',
              uncollectible: 'Irrécouvrable',
              void: 'Annulée',
            },
            number: 'Numéro de facture',
            externalInvoice: 'Facture Stripe',
            externalCustomer: 'Client Stripe',
            pushedAt: 'Envoyée',
            syncedAt: 'Dernière lecture dans Stripe',
            amounts: 'Montants',
            Reconciliation: {
              MATCHED: 'Identiques',
              MISMATCH: 'Différents',
            },
            notPushed: 'Stripe n’a pas encore cette facture.',
            hostedInvoice: 'Facture hébergée',
            pdf: 'PDF',
            Push: {
              waiting: {
                title: 'Envoi à Stripe en cours…',
                description:
                  'La facture est en file d’attente. Kaiten vérifie toutes les 5 secondes, pendant deux minutes au plus.',
              },
              expired: {
                title: 'Toujours en file d’attente',
                description:
                  'L’envoi n’a pas encore eu lieu. Il aura lieu au prochain passage et Kaiten continue d’essayer seul : rechargez la page pour vérifier.',
              },
            },
            Review: {
              title: 'En attente de finalisation dans Stripe',
              description:
                'Stripe garde cette facture en brouillon. Relisez-la là-bas, puis finalisez-la ici ou dans Stripe : elle est envoyée au client une fois finalisée.',
            },
            PushError: {
              title: 'L’envoi à Stripe a échoué',
              attempts_one: 'Tentative {{count}}.',
              attempts_other: '{{count}} tentatives.',
              next: 'Prochaine tentative : {{date}}.',
              manual: 'Relancez-le depuis les actions ci-dessus.',
            },
            PaymentError: {
              title: 'Stripe n’a pas pu encaisser le paiement',
              Codes: {
                authentication_required:
                  'Le client doit confirmer le paiement sur la page de la facture hébergée.',
                card_declined: 'La carte a été refusée.',
                expired_card: 'La carte a expiré.',
                no_payment_method:
                  'Le client n’a aucun moyen de paiement à prélever.',
              },
            },
          },
          Reconciliation: {
            title: 'Rapprochement',
            matched: 'Stripe détient les mêmes montants que Kaiten.',
            mismatch:
              'Stripe détient autre chose que ce que Kaiten a composé. Kaiten fait foi : l’écart ne se règle pas dans Stripe, la facture est annulée puis composée de nouveau.',
            chargeWaits:
              'Rien n’est encaissé tant que Stripe ne correspond pas à Kaiten.',
            mismatchPaid:
              'Stripe détient autre chose que ce que Kaiten a composé, et la facture est déjà payée : elle ne peut pas y être annulée. Kaiten la garde comme payée avec cet écart : réglez-le dans Stripe à la main, avec un avoir et un remboursement.',
            mismatchVoid:
              'Stripe détenait autre chose que ce que Kaiten a composé lors de la vérification de cette facture. Elle a été annulée depuis.',
            openInStripe: 'Ouvrir la facture dans Stripe',
            checked: 'Vérifié le {{date}}.',
            kaitenTotal: 'Total composé par Kaiten',
            providerTotal: 'Total dans Stripe, hors taxes',
            providerSubtotal: 'Sous-total dans Stripe',
            providerDiscounts: 'Remises dans Stripe',
            inclusiveTax:
              'La taxe est comprise dans les montants : le sous-total de Stripe, remises déduites, a été comparé.',
            line: 'Ligne',
            kaiten: 'Kaiten',
            provider: 'Stripe',
            differingLines: 'Lignes dont le montant diffère',
            lineNumber: 'Ligne {{seq}}',
            differingDiscounts: 'Remises appliquées avec un autre montant',
            discountOnLine: 'Remise {{seq}} sur la ligne {{target}}',
            missingInProvider: 'Lignes composées par Kaiten que Stripe n’a pas',
            extraInProvider: 'Lignes de Stripe que Kaiten n’a pas composées',
            extraDiscounts:
              'Remises appliquées par Stripe que Kaiten n’a pas créées',
            extraDiscountsHint:
              'Comme un coupon ajouté dans le tableau de bord Stripe.',
            discount: 'Remise',
            providerLine: 'Sur la ligne Stripe',
            differingDueDate: 'Échéance',
            dueDateHint:
              'Stripe donne à cette facture une échéance autre que celle avec laquelle Kaiten l’a émise. Kaiten compte un retard de paiement à partir de sa propre date.',
            kaitenDueAt: 'Échéance dans Kaiten',
            providerDueAt: 'Échéance dans Stripe',
          },
          Chain: {
            replaces: 'Remplace',
            replacedBy: 'Remplacée par',
          },
          Stats: {
            total: 'Total',
            totalLines_one: '{{count}} ligne',
            totalLines_other: '{{count}} lignes',
            due: 'Échéance de paiement',
            noDueDate: 'Sans échéance',
            overdue_one: 'en retard de {{count}} jour',
            overdue_other: 'en retard de {{count}} jours',
            overdueToday: 'en retard depuis aujourd’hui',
            paid: 'Payée',
            writtenOff: 'Passée en perte',
            voided: 'Annulée',
            period: 'Période de service',
            totalLinesDiscounted_one:
              '{{count}} ligne, après {{discount}} de remises',
            totalLinesDiscounted_other:
              '{{count}} lignes, après {{discount}} de remises',
          },
          Hold: {
            title: 'Bloquée : {{reason}}',
            description:
              'Après la clôture de la période, le journal d’usage de cette facture a échoué à un contrôle de cohérence. La facture a été composée mais pas émise : la facturation ne facture pas un montant dont elle ne peut pas répondre.',
            descriptionItemLimit_one:
              '{{provider}} accepte au plus {{count}} ligne sur une facture, et ce brouillon en demande {{items}}. La facture a été composée mais pas émise.',
            descriptionItemLimit_other:
              '{{provider}} accepte au plus {{count}} lignes sur une facture, et ce brouillon en demande {{items}}. La facture a été composée mais pas émise.',
            descriptionProviderLimit:
              'Le fournisseur de paiement accepte moins de lignes que ce brouillon n’en a. La facture a été composée mais pas émise.',
            Columns: {
              meter: 'Compteur',
              check: 'Contrôle',
              expected: 'Attendu',
              found: 'Constaté',
              reports: 'Rapports',
              counter: 'Rapport du compteur',
            },
            atReport: 'Au rapport {{seq}}',
            release_NOOP:
              'Le déblocage accepte les montants tels que composés. La facture est émise sans fournisseur de paiement et attend votre ERP dans la file de transmission.',
            release_STRIPE:
              'Le déblocage accepte les montants tels que composés. La facture est envoyée à Stripe, qui l’encaisse.',
            recompose:
              'La recomposition compose à nouveau la facture à partir du journal d’usage tel qu’il est maintenant, avec le fournisseur actuel de l’abonnement.',
          },
          Summary: {
            title: 'Résumé',
            boundary: 'Échéance de facturation',
            provider: 'Fournisseur',
            heldSince: 'Bloquée depuis',
            issued: 'Émise le',
            terms: 'Conditions de paiement',
            termsValue_one: '{{count}} jour',
            termsValue_other: '{{count}} jours',
            due: 'Échéance de paiement',
            voidReason: 'Motif d’annulation',
            released: 'Blocage levé',
            releasedValue:
              '{{date}}, par une personne, pour ce motif : {{reason}}',
            releasedAutomatically:
              '{{date}}, automatiquement : un contrôle ultérieur a jugé le journal d’usage sain',
          },
          Lines: {
            title: 'Lignes',
            viewReports_one: 'Voir {{count}} rapport d’usage',
            viewReports_other: 'Voir {{count}} rapports d’usage',
          },
          Handoff: {
            title: 'Transmission',
            waiting:
              'Un job ou la CLI la prend dans la file, la comptabilise et l’acquitte.',
            waiting_VOID:
              'Cette facture est annulée et sa transmission reste en attente : le système qui lit la file la voit comme annulée, et l’acquitte.',
            waiting_UNCOLLECTIBLE:
              'Cette facture a été passée en perte et sa transmission reste en attente : le système qui lit la file la voit comme passée en perte, et l’acquitte.',
            status: 'Statut',
            claims: 'Réservations',
            leasedUntil: 'Réservée jusqu’au',
            reference: 'Référence ERP',
            noReference: 'Acquittée sans référence',
            acknowledgedAt: 'Acquittée le',
          },
          Identity: {
            title: 'Facturée à',
            description:
              'Tel qu’au moment de la composition de la facture. Un changement de nom depuis ne la modifie pas.',
            customer: 'Client',
            instance: 'Instance',
            license: 'Licence',
            billingEmail: 'E-mail de facturation',
            customerInvoices: 'Factures de ce client',
            instanceInvoices: 'Factures de cette instance',
          },
          MarkPaid: {
            title: 'Marquer comme payée',
            description:
              'Enregistrez que cette facture a été payée. Les heures sont lues en UTC.',
            descriptionPending:
              'Enregistrez que cette facture a été payée. Cela acquitte aussi la facture dans la file de transmission, sous la référence indiquée.',
            reference: 'Référence externe',
            referenceHint:
              'Le numéro de la facture dans votre ERP, {{max}} caractères au plus. Facultatif.',
            paidAt: 'Payée le (UTC)',
            paidAtHint: 'Maintenant ou avant. Laissez vide pour maintenant.',
            note: 'Note',
            noteHint:
              'Par exemple la référence du virement. Elle n’est conservée que dans l’événement de paiement.',
            confirm: 'Marquer comme payée',
          },
          Release: {
            title: 'Débloquer la facture',
            description:
              'Accepter les montants tels que composés, bien que le journal d’usage n’ait pas pu les garantir. La facture est ensuite émise.',
            reason: 'Motif',
            reasonHint:
              'Pourquoi les montants sont fiables. Conservé avec votre nom dans le journal d’audit.',
            effect_NOOP:
              'La facture est émise sans fournisseur de paiement et attend votre ERP dans la file de transmission.',
            effect_STRIPE: 'La facture est envoyée à Stripe, qui l’encaisse.',
            confirm: 'Débloquer',
          },
          Recompose: {
            title: 'Recomposer la facture',
            descriptionHeld:
              'Composer à nouveau ce brouillon bloqué à partir du journal d’usage tel qu’il est maintenant.',
            descriptionVoid:
              'Composer une facture de remplacement pour l’échéance que cette facture annulée facturait.',
            effectHeld:
              'Le brouillon est réécrit sur place. Si le journal est sain, la facture est émise avec le fournisseur actuel de l’abonnement.',
            effectVoid:
              'La remplaçante est émise avec le fournisseur actuel de l’abonnement, et cette facture pointe vers elle.',
            confirm: 'Recomposer',
          },
          Void: {
            title: 'Annuler la facture',
            descriptionNoop:
              'L’annulation retire la facture de l’échéance qu’elle facturait, qu’une recomposition peut ensuite remplir. Une transmission en attente reste en attente, avec l’annulation dans sa charge utile.',
            descriptionProvider:
              'La facture est d’abord annulée chez votre fournisseur de paiement, puis ici. Cette action est irréversible.',
            reason: 'Motif',
            confirm: 'Annuler la facture',
            PaidAtProvider: {
              title: 'Stripe indique que cette facture est payée',
              description:
                'Une facture payée ne peut pas être annulée. Kaiten n’a pas pu lire le paiement dans Stripe à l’instant : lisez de nouveau la facture, et elle apparaîtra comme payée.',
              sync: 'La lire dans Stripe',
              notVoided:
                'Facture non annulée : Stripe indique qu’elle est payée.',
            },
          },
          VoidThenRecompose: {
            title: 'Annuler et recomposer',
            description:
              'Cette facture n’est pas un brouillon bloqué : elle ne peut pas être modifiée. Elle est annulée, puis une remplaçante est composée à partir du journal d’usage tel qu’il est maintenant. Un seul motif couvre les deux.',
            descriptionMismatch:
              'Stripe détient autre chose que ce que Kaiten a composé. Kaiten fait foi : la facture est annulée dans Stripe et dans Kaiten, puis une remplaçante est composée à partir du journal d’usage tel qu’il est maintenant, envoyée à Stripe, vérifiée de nouveau et encaissée à son tour. Un seul motif couvre les deux.',
            confirm: 'Annuler et recomposer',
          },
          WriteOff: {
            title: 'Passer la facture en perte',
            description:
              'Renoncer à encaisser cette facture. Elle devient irrécouvrable, ce qui est définitif. Une transmission en attente reste en attente.',
            reason: 'Motif',
            confirm: 'Passer en perte',
          },
        },
        Drilldown: {
          subtitle: 'Usage derrière une ligne de cette facture : {{invoice}}',
          backToInvoice: 'Retour à la facture',
          region: 'Rapports d’usage de la ligne',
          export: 'Exporter en CSV',
          loading: 'Chargement des rapports d’usage',
          Empty: {
            title: 'Aucun rapport d’usage',
            description:
              'Aucun rapport n’a été accepté pendant la période de cette ligne.',
          },
          Summary: {
            title: 'Cette ligne',
            period: 'Période de service',
            addon: 'Add-on',
            addonRemoved: '{{name}}, retiré le {{date}}',
            measured: 'Quantité mesurée',
            billed: 'Quantité facturée',
            saleUnit: 'Unités mesurées par unité de vente',
            windows: 'Fenêtres de remise à zéro',
            windowsValue_one: '{{count}} fenêtre',
            windowsValue_other: '{{count}} fenêtres',
            windowsFloored_one:
              '{{count}} fenêtre a un mouvement négatif, comptée pour 0',
            windowsFloored_other:
              '{{count}} fenêtres ont un mouvement négatif, comptées pour 0',
            amount: 'Montant de la ligne',
          },
          lifetime: 'Toute la durée de vie',
          windowUsage_one: '{{count}} rapport · usage {{sum}}',
          windowUsage_other: '{{count}} rapports · usage {{sum}}',
          windowOverage_one: '{{count}} rapport · dépassement {{sum}}',
          windowOverage_other: '{{count}} rapports · dépassement {{sum}}',
          windowPartial_one:
            '{{count}} rapport pour l’instant · d’autres à charger',
          windowPartial_other:
            '{{count}} rapports pour l’instant · d’autres à charger',
          loadMore: 'Charger plus de rapports',
          OutsideRetention: {
            title: 'Les rapports de cette ligne ne sont plus conservés',
            description:
              'L’usage derrière cette ligne est plus ancien que l’historique conservé par votre organisation. La facture en a gardé l’empreinte : les rapports dont elle a été mesurée et leur somme.',
            kept: 'Ce que la facture a conservé',
          },
        },
      },
      Handoff: {
        Columns: {
          issued: 'Émise le',
          booked: 'Comptabilisée',
          claims: 'Réservations',
        },
        claims_one: '{{count}} réservation',
        claims_other: '{{count}} réservations',
        reservedUntil: 'Réservée jusqu’au {{date}}',
        noReference: 'Sans référence',
        acknowledge: 'Acquitter',
        Empty: {
          pendingTitle: 'Rien n’attend votre ERP',
          pendingDescription:
            'Les factures qu’aucun fournisseur de paiement n’encaisse attendent ici qu’un job ou un terminal les prenne. Pour les prendre depuis un terminal, lancez :',
          acknowledgedTitle: 'Rien n’a encore été acquitté',
          acknowledgedDescription:
            'Les factures comptabilisées dans votre ERP apparaissent ici une fois acquittées.',
          filteredTitle: 'Aucune facture ne correspond à ces filtres',
          filteredDescription: 'Effacez les filtres pour en voir davantage.',
          clearFilters: 'Effacer les filtres',
        },
        Acknowledge: {
          title: 'Acquitter la facture',
          description:
            'Enregistrez que votre ERP a comptabilisé cette facture. Ne le faites que pour une facture que vous avez comptabilisée vous-même : un job ou la CLI acquitte celles qu’il prend.',
          leased:
            'Un consommateur détient cette facture jusqu’au {{date}}. L’acquitter maintenant peut la comptabiliser deux fois.',
          reference: 'Référence externe',
          referenceHint:
            'Le numéro de la facture dans votre ERP, {{max}} caractères au plus. Facultatif.',
          confirm: 'Acquitter',
        },
        Toasts: {
          acknowledged: 'Facture acquittée',
        },
      },
    },
    Addons: {
      title: 'Add-ons',
      subtitle:
        'Des quantités supplémentaires vendues en plus d’une licence : sièges, instances, historique.',
      PricingTypes: {
        FREE: 'Gratuit',
        PAID: 'Payant',
        CUSTOM: 'Sur mesure',
      },
      Lifecycle: {
        DRAFT: 'Brouillon',
        PUBLISHED: 'Publiée',
        ARCHIVED: 'Archivée',
      },
      Public: {
        label: 'Catalogue public',
        switchLabel: 'Lister {{name}} dans le catalogue public',
        badge: 'Public',
        listed: 'L’add-on est listé dans le catalogue public',
        unlisted: 'L’add-on n’est plus listé dans le catalogue public',
      },
      List: {
        addonName: 'Nom de l’add-on',
        versionCount_one: '{{count}} version',
        versionCount_other: '{{count}} versions',
        defaultBadge: 'Par défaut : {{version}}',
        newVersionButton: 'Nouvelle version',
        Empty: {
          title: 'Aucun add-on pour l’instant',
          description:
            'Un add-on est une quantité supplémentaire d’un droit, vendue à l’unité : sièges, instances, historique. Créez-en un, donnez-lui des droits et un prix, dites quelles licences il complète, puis publiez-le.',
        },
      },
      VersionsTable: {
        Columns: {
          versionName: 'Nom de version',
          version: 'Version',
          pricingType: 'Tarification',
          lifecycleState: 'État',
          default: 'Par défaut',
          maxQuantity: 'Quantité max.',
          actions: 'Actions',
        },
        default: 'Par défaut',
        unbounded: 'Illimitée',
      },
      LifecycleActions: {
        publish: {
          label: 'Publier',
          title: 'Publier {{name}} v{{version}} ?',
          description:
            'La version est mise en vente : une instance dont la licence lui convient peut l’attacher, et elle peut devenir la version par défaut de l’add-on.',
          confirm: 'Publier',
          success: 'Version publiée',
          Notes: {
            prices:
              'Ses prix ne peuvent plus être modifiés : ils ne peuvent qu’être dépréciés, et un prix peut encore être ajouté tant qu’aucune instance avec un abonnement actif ne détient la version.',
            grants:
              'Ses droits sont gelés dès qu’une instance avec un abonnement actif détient la version.',
            compatibility:
              'Elle ne peut être attachée qu’aux licences qu’elle complète : une version qui n’en complète aucune ne peut être attachée à rien.',
          },
        },
        archive: {
          label: 'Archiver',
          title: 'Archiver {{name}} v{{version}} ?',
          description:
            'La version est retirée de la vente : aucune instance ne peut plus l’attacher. Les instances qui la détiennent la conservent, et continuent d’être facturées pour elle. Vous pourrez la désarchiver plus tard.',
          confirm: 'Archiver',
          success: 'Version archivée',
        },
        unarchive: {
          label: 'Désarchiver',
          title: 'Désarchiver {{name}} v{{version}} ?',
          description:
            'La version est remise en vente : les instances peuvent de nouveau l’attacher, et elle peut redevenir la version par défaut de l’add-on.',
          confirm: 'Désarchiver',
          success: 'Version désarchivée',
        },
        archiveDefaultUnavailable:
          'La version par défaut ne peut pas être archivée. Définissez d’abord une autre version par défaut, ou retirez le défaut.',
      },
      DefaultActions: {
        set: 'Définir par défaut',
        unset: 'Retirer le défaut',
        setUnavailable:
          'Seule une version publiée peut devenir la version par défaut',
        setSuccess: 'Version par défaut mise à jour',
        unsetSuccess: 'Version par défaut retirée',
      },
      DeleteDraft: {
        label: 'Supprimer',
        title: 'Supprimer le brouillon {{name}} v{{version}} ?',
        description:
          'Le brouillon, ses prix, les licences qu’il complète et les droits qu’il accorde sont supprimés. Ses prix mesurés encore actifs sont d’abord dépréciés, car l’API garde les octrois qu’ils mesurent jusque-là. Il n’a jamais été en vente : aucun client ne le perd. Une version qui a déjà été attachée à une instance fait partie de l’historique et ne peut pas être supprimée : archivez-la.',
        confirm: 'Supprimer',
        success: 'Brouillon supprimé',
      },
      Form: {
        titleNew: 'Nouvel add-on',
        titleNewVersion: 'Nouvelle version de {{name}}',
        descriptionNew:
          'Un nouvel add-on commence par sa première version, créée en brouillon.',
        descriptionNewVersion:
          'Une nouvelle version part de zéro : rien n’est copié de la précédente. Donnez-lui ses droits, ses prix et les licences qu’elle complète, puis publiez-la.',
        createButton: 'Créer l’add-on',
        Labels: {
          name: 'Nom',
          slug: 'Slug',
          description: 'Description',
          pricingType: 'Tarification',
          versionName: 'Nom de version',
          maxQuantity: 'Quantité maximale',
          increaseBilling: 'Hausses en cours de période',
          createAsDraft: 'Créer en brouillon',
        },
        Placeholders: {
          name: 'Sièges supplémentaires',
          slug: 'sieges-supplementaires',
          description: 'Cinq sièges de plus par unité',
          versionName: 'Version - 1',
          maxQuantity: 'Illimitée',
        },
        Descriptions: {
          name: 'Le nom de l’add-on. Toutes les versions de l’add-on le partagent.',
          slug: 'Généré automatiquement — modifiez-le pour en choisir un autre.',
          description: 'Ce qu’une unité apporte à une instance, en une phrase.',
          pricingType:
            'Un add-on gratuit ou payant peut être attaché par qui en a le droit ; un add-on payant a besoin d’un prix par défaut pour la période de facturation de l’abonnement auquel on l’attache. Un add-on sur mesure se vend sur demande.',
          versionName: 'Laissé vide, la version s’appelle « Version - {n} ».',
          maxQuantity:
            'Le nombre maximal d’unités qu’une instance peut détenir. Laissez vide pour aucun maximum.',
          increaseBilling:
            'Pour toutes les versions de l’add-on facturées à l’avance : comment se facture une quantité augmentée, ou un add-on attaché, en cours de période. Une régularisation facture la période écoulée au prochain renouvellement, pour la plus haute quantité détenue ; sinon la facturation commence à la prochaine échéance. Un changement s’applique dès la prochaine facture.',
          createAsDraft:
            'Un brouillon n’est pas encore en vente : on peut lui donner ses droits, ses prix et les licences qu’il complète avant qu’il le soit. Une instance que personne ne facture peut tout de même l’essayer.',
        },
        Errors: {
          name: 'Le nom est requis',
          maxQuantity:
            'Saisissez un nombre entier d’unités, 1 ou plus, ou laissez vide pour aucun maximum.',
        },
        increaseBillingHint:
          'Un client peut alors utiliser une quantité augmentée, ou un nouvel add-on, sans payer jusqu’à la prochaine échéance. Une régularisation le facturerait à cette échéance pour la période écoulée.',
        Toasts: {
          created: 'Add-on créé',
        },
      },
      Detail: {
        Tabs: {
          overview: 'Aperçu',
          entitlements: 'Droits',
          prices: 'Prix',
          compatibility: 'Licences compatibles',
        },
        cardTitle: 'Détails de l’add-on',
        cardDescription:
          'Comment cette version s’appelle et se vend. Ses droits, ses prix et ses licences compatibles sont dans les onglets voisins.',
        defaultBadge: 'Version par défaut',
        unbounded: 'Illimitée',
        Fields: {
          name: 'Nom',
          version: 'Version',
          lifecycleState: 'État',
          default: 'Par défaut',
          pricingType: 'Tarification',
          maxQuantity: 'Quantité max.',
          increaseBilling: 'Hausses en cours de période',
          description: 'Description',
        },
        inlineEdit: {
          editName: 'Modifier le nom',
          editVersionName: 'Modifier le nom de version',
          editMaxQuantity: 'Modifier la quantité maximale',
          editIncreaseBilling: 'Modifier les hausses en cours de période',
          editDescription: 'Modifier la description',
        },
      },
      IncreaseBilling: {
        TRUE_UP: 'Régularisation au prochain renouvellement',
        NEXT_BOUNDARY: 'Facturée dès la prochaine échéance',
      },
      Freeze: {
        billed: {
          title: 'Cette version est détenue par une instance facturée',
          description:
            'Une instance avec un abonnement actif détient cette version : ses droits et ses prix sont gelés, car les modifier changerait un contrat déjà vendu. Créez une nouvelle version pour changer ce qui est vendu. Elle part de zéro : donnez-lui ses droits, ses prix et les licences qu’elle complète, puis faites passer les instances dessus en détachant cette version et en attachant la nouvelle.',
        },
        archived: {
          title: 'Cette version n’accepte aucun nouveau prix',
          description:
            'Une version retirée de la vente n’accepte aucun nouveau prix. Créez une nouvelle version pour changer ce qui est vendu. Elle part de zéro : donnez-lui ses droits, ses prix et les licences qu’elle complète.',
        },
        createNewVersion: 'Créer une nouvelle version',
      },
      Grants: {
        title: 'Droits',
        tabDescription:
          'Ce qu’une unité de cet add-on accorde à une instance qui le détient. Un nombre compte une fois par unité de quantité.',
        Actions: {
          add: 'Ajouter un droit',
          edit: 'Modifier',
          editAria: 'Modifier {{name}}',
          remove: 'Retirer',
          removeAria: 'Retirer {{name}}',
        },
        Notes: {
          DRAFT:
            'Les droits d’un brouillon peuvent être modifiés tant qu’aucune instance avec un abonnement actif ne détient la version.',
          PUBLISHED:
            'Les droits d’une version publiée sont gelés dès qu’une instance avec un abonnement actif la détient. Jusque-là, ils peuvent encore être modifiés.',
          ARCHIVED:
            'Cette version est retirée de la vente. Les instances qui la détiennent conservent ses droits ; pour changer ce qui est vendu, créez une nouvelle version.',
        },
        Table: {
          Columns: {
            entitlement: 'Droit',
            type: 'Type',
            value: 'Accorde',
            behavior: 'Se combine',
            overage: 'Dépassement toléré',
          },
          empty: 'Cette version n’accorde encore rien.',
        },
        Values: {
          unlimited: 'Illimité',
          perUnit: '{{value}} par unité',
          enabled: 'Activé',
          disabled: 'Désactivé',
          configured: 'Configuré',
        },
        Behaviors: {
          ADD: {
            label: 'Additionner',
            blurb:
              'Ajoute valeur × quantité à ce que la licence accorde : 5 sièges par unité, 3 unités, 15 sièges de plus.',
          },
          OVERRIDE: {
            label: 'Remplacer',
            blurb:
              'Remplace la valeur de la licence par valeur × quantité. Entre plusieurs remplacements, le plus grand l’emporte, quel que soit l’ordre d’attache.',
          },
          MAX: {
            label: 'Maximum',
            blurb:
              'Garde la plus grande de la valeur de la licence et de valeur × quantité.',
          },
        },
        Overage: {
          inherit: 'Hériter',
          hard: 'Limite stricte',
          soft: '+{{percent}} %',
          unlimited: 'Illimité',
        },
        OverageWarning: {
          message:
            'Cet add-on tolère un dépassement de {{addon}} %, et {{name}} en tolère {{license}} %.',
          consequence:
            'Sur chaque instance qui attache l’add-on, son pourcentage remplace celui de la licence : l’usage est refusé plus tôt que la licence ne le dit.',
        },
        ValueWarning: {
          message:
            'En remplacement, cet add-on fixe {{value}} par unité là où {{name}} en accorde {{license}} : une valeur plus basse.',
          consequence:
            'Sur chaque instance de cette licence qui attache l’add-on, la limite passe sous ce que la licence accorde. L’API l’accepte ; vérifiez que c’est voulu.',
        },
        Remove: {
          title: 'Retirer {{name}} de cet add-on ?',
          description:
            'Les instances qui détiennent cette version perdent ce droit immédiatement.',
          confirm: 'Retirer',
        },
        Form: {
          titleNew: 'Ajouter un droit',
          titleEdit: 'Modifier le droit',
          description: 'Ce qu’une unité de {{name}} accorde.',
          create: 'Ajouter le droit',
          update: 'Enregistrer le droit',
          Labels: {
            entitlement: 'Droit',
            number: 'Valeur par unité',
            unlimited: 'Illimité',
            behavior: 'Se combine avec la licence',
            overage: 'Dépassement toléré (%)',
            boolean: 'Activé',
            config: 'Configuration (JSON)',
          },
          Descriptions: {
            entitlement: 'Une version accorde un droit une seule fois.',
            number:
              'Ce qu’une unité de quantité accorde. Trois unités d’une valeur de 5 en accordent 15. Une valeur de 0 est ignorée : elle ne change rien.',
            behavior:
              'Comment la valeur multipliée par la quantité se combine avec ce que la licence accorde pour le même droit : ajoutée, en remplacement, ou la plus grande des deux.',
            overage:
              'Laissez vide pour hériter de la tolérance de la licence. Renseignée, elle remplace celle de la licence sur chaque instance qui attache l’add-on : 0 est une limite stricte.',
            boolean:
              'Un indicateur se combine par OU avec celui de la licence.',
            config:
              'Une configuration remplace celle de la licence. L’add-on attaché en dernier l’emporte.',
          },
          Placeholders: {
            entitlement: 'Choisir un droit',
            number: '5',
            overage: 'Hériter',
          },
          Errors: {
            entitlement: 'Choisissez un droit.',
            number:
              'Saisissez un nombre entier, 0 ou plus, ou choisissez illimité.',
            overage:
              'Saisissez un pourcentage entier, 0 ou plus, ou laissez vide.',
            config: 'Saisissez un objet JSON.',
          },
        },
        Toasts: {
          assigned: 'Droit ajouté',
          updated: 'Droit mis à jour',
          unassigned: 'Droit retiré',
        },
      },
      Prices: {
        title: 'Prix',
        tabDescription:
          'Ce que facture cet add-on : un forfait par unité et par période de facturation, et le tarif de son utilisation. Un prix ne se modifie jamais : changez-le par un nouveau prix et la dépréciation de l’ancien.',
        defaultBadge: 'Par défaut',
        deprecatedOn: 'Déprécié le {{date}}',
        Notes: {
          DRAFT:
            'Les prix d’un brouillon peuvent être ajoutés et dépréciés tant qu’aucune instance avec un abonnement actif ne détient la version.',
          PUBLISHED:
            'Un prix peut encore être ajouté tant qu’aucune instance avec un abonnement actif ne détient cette version. Un prix ne se modifie jamais, et le prix par défaut d’une période ne peut pas être déprécié : pour le changer, ajoutez un prix et faites-en le prix par défaut.',
          ARCHIVED:
            'Cette version est retirée de la vente et n’accepte aucun nouveau prix. Les instances qui la détiennent continuent d’être facturées d’après ses prix.',
        },
        Slots: {
          label: 'Prix par défaut de chaque période de facturation',
          title: 'Prix par défaut de chaque période de facturation',
          missing:
            'Aucun prix par défaut : cet add-on ne peut pas être attaché à un abonnement {{period}}.',
          noDefault:
            'Payant, mais aucun prix n’est le prix par défaut : cet add-on ne peut pas être attaché à un abonnement {{period}}.',
        },
        Actions: {
          add: 'Ajouter un prix',
          deprecate: 'Déprécier',
          deprecateAria: 'Déprécier {{label}}',
          deprecateDefaultHint:
            'Le prix par défaut d’une période facture chaque instance qui détient cette version. Retirez-le par une nouvelle version de l’add-on, ou ajoutez un prix et faites-en le prix par défaut.',
        },
        Table: {
          Columns: {
            price: 'Prix',
            shape: 'Forme',
            meter: 'Mesure',
            amount: 'Montant par unité',
            billed: 'Facturé',
            status: 'Statut',
          },
          empty: 'Cette version n’a encore aucun prix.',
        },
        Drawer: {
          titleNew: 'Nouveau prix',
          description:
            '{{name}}, version {{version}}. Un prix devient une ligne de facture.',
          create: 'Créer le prix',
        },
        Form: {
          Labels: {
            model: 'Forme',
            period: 'Période de facturation',
            timing: 'Échéance de facturation',
            currency: 'Devise',
            amount: 'Montant par unité',
            amountPer: 'Montant par {{unit}}',
            label: 'Libellé sur la facture',
            isDefault: 'Prix par défaut de cette période',
          },
          Descriptions: {
            timingLocked:
              'Un prix mesuré est toujours facturé à terme échu : l’usage ne peut pas être facturé avant d’avoir eu lieu.',
            period: 'À quelle fréquence le montant est facturé.',
            currency:
              'Une version est facturée dans une seule devise, fixée par son premier prix.',
            currencyLocked:
              'Cette version est facturée en {{currency}}, devise fixée par son premier prix.',
            amount:
              'Facturé pour chaque unité détenue, par période. Saisissez le montant dans l’unité propre à la devise (par exemple 10,00).',
            amountUsage:
              'Appliqué dès la première unité mesurée pendant que l’add-on est détenu. Saisissez le montant dans l’unité propre à la devise (par exemple 0,075).',
            amountOverage:
              'Appliqué seulement aux unités au-delà de la limite que détient l’instance, sa licence et ses add-ons réunis. Saisissez le montant dans l’unité propre à la devise (par exemple 0,075).',
            label:
              'Le nom de la ligne de facture. Laissé vide, Kaiten en déduit un.',
            isDefault:
              'Le prix par défaut d’une période est celui qui facture les instances qui détiennent cette version sur un abonnement de cette période. Une période n’en a qu’un.',
          },
          Placeholders: {
            currency: 'Choisir une devise',
            currencySearch: 'Rechercher une devise',
            amount: '0,00',
            label: 'Siège supplémentaire, mensuel',
          },
          livePreview: 'Se lit {{price}} par unité',
          livePreviewMetered: 'Se lit {{price}}',
          Errors: {
            label: 'Le libellé fait 200 caractères au plus.',
            currency: 'Choisissez une devise que Kaiten prend en charge.',
            amount:
              'Saisissez un montant valide : zéro ou plus, avec au plus 12 décimales au-delà de celles de la devise et 12 chiffres dans sa plus petite unité.',
            meter: 'Choisissez le droit que ce prix mesure.',
          },
        },
        ReplaceDefault: {
          title: 'Remplacer le prix par défaut {{period}} ?',
          description:
            'Ce prix devient celui qui facture les abonnements {{period}}, à la place de « {{label}} » ({{price}}). L’ancien prix reste listé et actif, et pourra être déprécié dès qu’il n’est plus le prix par défaut.',
          confirm: 'Remplacer le prix par défaut',
        },
        Deprecate: {
          title: 'Déprécier « {{label}} » ?',
          description:
            'Les instances déjà facturées d’après ce prix continuent de l’être. Il n’est plus proposé. Cette action est irréversible.',
          descriptionMetered:
            'Ce prix ne produit plus de ligne à partir de la prochaine facture, et il n’est plus proposé. Ce qu’il a déjà facturé ne change pas. Cette action est irréversible.',
          confirm: 'Déprécier',
        },
        Toasts: {
          created: 'Prix créé',
          deprecated: 'Prix déprécié',
        },
      },
      Compatibility: {
        title: 'Licences compatibles',
        description:
          'Une instance ne peut attacher cette version que si sa licence est l’une de celles-ci. Toutes les versions d’une licence comptent : une nouvelle version de licence ne laisse donc jamais l’add-on orphelin.',
        listLabel: 'Licences compatibles',
        noFamilies: 'Il n’y a encore aucune licence.',
        Empty: {
          title: 'Attachable à rien',
          description:
            'Aucune licence n’est compatible : aucune instance ne peut attacher cette version. Vous pouvez tout de même la publier : choisissez les licences qu’elle complète.',
        },
      },
    },
    EntitlementExceptions: {
      provenanceName: 'Provenance de {{name}}',
      title: 'Exceptions de droits',
      description:
        'Dérogations datées pour cette instance, appliquées après la licence, les add-ons et les boosts. La facturation ne change pas.',
      create: 'Créer une exception',
      save: 'Créer l’exception',
      end: 'Mettre fin à l’exception',
      endTitle: 'Mettre fin à cette exception ?',
      endDescription:
        'Une exception active cesse immédiatement. Une exception planifiée ne commencera pas. Son historique et son motif sont conservés.',
      entitlement: 'Droit',
      kind: 'Opération',
      value: 'Valeur',
      reason: 'Motif',
      reasonHelp:
        'Obligatoire, 500 caractères maximum. Visible uniquement du vendeur ; jamais renvoyé dans la provenance publique.',
      startsAt: 'Début (UTC)',
      endsAt: 'Fin (UTC)',
      startsHelp:
        'Laissez vide pour commencer maintenant. Une date future planifie l’exception ; les dates passées sont acceptées.',
      endsHelp:
        'Laissez vide pour ne pas fixer de fin. Sinon, choisissez une date après le début et après maintenant.',
      status: 'État',
      statuses: {
        ACTIVE: 'Active',
        SCHEDULED: 'Planifiée',
        EXPIRED: 'Expirée',
        REVOKED: 'Terminée',
      },
      kinds: {
        SET: 'Fixer la valeur',
        ADD: 'Ajouter',
        UNLIMITED: 'Rendre illimité',
        MULTIPLY: 'Multiplier',
      },
      enabled: 'Activé',
      disabled: 'Désactivé',
      unlimited: 'Illimité',
      noEnd: 'Sans fin',
      empty: 'Cette instance n’a aucune exception de droits.',
      loading: 'Chargement des exceptions',
      forbidden: 'Votre session ne permet pas cette action.',
      notFound: 'Cette exception est introuvable.',
      lowerWarning:
        'Ce SET réduit la valeur dont l’instance dispose actuellement. L’exception est prioritaire, y compris sur un droit illimité, pendant toute sa période.',
      overlap:
        'Une autre exception couvre déjà cette période. Consultez-la avant de réessayer.',
      openOverlap: 'Consulter l’exception existante',
      errors: {
        entitlement: 'Choisissez un droit.',
        reason: 'Saisissez un motif de 1 à 500 caractères.',
        kind: 'BOOLEAN et CONFIG acceptent uniquement SET.',
        value:
          'Saisissez un nombre positif ou nul pour SET, strictement positif pour ADD.',
        json: 'Saisissez un objet JSON, sans tableau ni valeur null.',
        date: 'Saisissez une date UTC valide.',
        window: 'La fin doit être après le début et après maintenant.',
      },
      refusals: {
        InvalidValue: 'Cette valeur ne correspond pas au type du droit.',
        InvalidKind: 'Cette opération ne convient pas au type du droit.',
        InvalidWindow: 'La fin doit être après le début et après maintenant.',
        ReasonRequired: 'Saisissez un motif de 1 à 500 caractères.',
        EntitlementNotFound: 'Ce droit n’existe plus.',
      },
      provenance: 'Provenance',
      exception: 'Exception',
      beforeException: '{{amount}} avant l’exception',
      exceptionTerm: '{{amount}} exception',
      exceptionSet: 'fixé à {{amount}} par l’exception',
      fromException: 'une exception',
      fromLicense: 'Licence',
      fromAddon: 'Add-on',
      fromBoost: 'Boost de voucher',
      window: 'Du {{start}} au {{end}}',
      cascade:
        'Supprimer ce droit supprime aussi toutes les exceptions de ses clients.',
    },
    Vouchers: {
      Extensions: {
        flagsLoading: 'Chargement des flags',
        flagsReadRequired:
          'Votre session doit pouvoir lire les flags pour choisir un octroi.',
        flagsEmpty:
          'Aucun flag disponible. Créez un flag et ses variantes avant de créer un octroi.',
        booleanWarning:
          'Ce SET désactive {{entitlement}}, même si la licence l’accorde. Il s’applique à chaque instance qui utilise ce voucher.',
        enabled: 'Activé',
        disabled: 'Désactivé',
        flagDetail:
          'Accorde une variante de flag pendant la durée de l’utilisation.',
        compositeDetail:
          'Réunit au moins deux éléments parmi une remise, un boost et des octrois de flags.',
        compositeRequired:
          'Choisissez au moins deux éléments pour le voucher composite.',
        flagsRequired: 'Ajoutez au moins un octroi de flag.',
        flagRequired: 'Choisissez un flag, une seule fois chacun.',
        variantRequired: 'Choisissez une variante de ce flag.',
        setOnly: 'Les droits BOOLEAN et CONFIG acceptent uniquement SET.',
        jsonObject: 'Saisissez un objet JSON, sans tableau ni valeur null.',
        flags: 'Octrois de flags',
        flag: 'Flag',
        variant: 'Variante',
        addFlag: 'Ajouter un octroi de flag',
        removeFlag: 'Retirer l’octroi de flag {{position}}',
        flagOffer: 'Octrois de flags : {{grants}}, {{duration}}',
        compositeDuration:
          'La remise compte les factures à partir de la prochaine ; les boosts et octrois de flags comptent les périodes de facturation à partir de l’utilisation.',
      },
      title: 'Codes promo',
      subtitle:
        'Des codes qui donnent à une instance une remise sur ses factures ou un bonus de droits.',
      Actions: {
        addBoost: 'Ajouter un bonus de droits',
        publish: {
          label: 'Publier',
          title: 'Publier {{name}} ?',
          description:
            'Publier rend le code utilisable. Un code promo publié garde son offre : seuls son nom, sa description, sa date de fin et son nombre maximal d’utilisations peuvent changer ensuite.',
          confirm: 'Publier',
          success: 'Code promo publié',
        },
        archive: {
          label: 'Archiver',
          title: 'Archiver {{name}} ?',
          description:
            'Plus aucune instance ne pourra utiliser le code. Les utilisations déjà faites continuent de s’appliquer, et le code promo reste consultable.',
          confirm: 'Archiver',
          success: 'Code promo archivé',
        },
        delete: {
          label: 'Supprimer',
          title: 'Supprimer {{name}} ?',
          description:
            'Aucune instance n’a utilisé ce code promo. Il est supprimé avec son offre, et son code peut être donné à un autre code promo. Un code promo utilisé au moins une fois fait partie de l’historique et ne peut pas être supprimé : archivez-le plutôt.',
          confirm: 'Supprimer',
          success: 'Code promo supprimé',
        },
      },
      Code: {
        label: 'Code promo',
        copy: 'Copier le code',
        copied: 'Code copié',
        copyFailed: 'Le code n’a pas pu être copié',
      },
      Detail: {
        subtitle: 'Code se terminant par {{hint}}',
        Offer: {
          title: 'Ce qu’il fait',
          description: 'En clair, tel que vous pouvez l’envoyer avec le code.',
        },
        Details: {
          title: 'Détails',
          description: 'Son statut, ses utilisations et sa date de création.',
        },
        Fields: {
          name: 'Nom',
          description: 'Description',
          type: 'Type',
          status: 'Statut',
          redeemed: 'Utilisations',
          expiresAt: 'Valide jusqu’au',
          created: 'Créé le',
          updated: 'Dernière modification',
        },
        Redemptions: {
          description: 'Les instances qui ont utilisé ce code promo.',
          empty: 'Aucune instance n’a encore utilisé ce code promo.',
        },
        inlineEdit: {
          editName: 'Modifier le nom',
          editDescription: 'Modifier la description',
          addDescription: 'Ajouter une description',
          editMaxRedemptions: 'Modifier le nombre maximal d’utilisations',
          editExpiresAt: 'Modifier la date de fin',
        },
      },
      Edit: {
        Descriptions: {
          expiresAt:
            'Date et heure en UTC. Laissez vide pour aucune date de fin.',
          maxRedemptions_one:
            'Laissez vide pour aucune limite. Il ne peut pas être inférieur à l’utilisation déjà faite ({{count}}).',
          maxRedemptions_other:
            'Laissez vide pour aucune limite. Il ne peut pas être inférieur aux {{count}} utilisations déjà faites.',
        },
        Errors: {
          name: 'Saisissez un nom',
          nameTooLong: 'Un nom compte 200 caractères au plus',
          descriptionTooLong: 'Une description compte 2000 caractères au plus',
          date: 'Saisissez une date et une heure valides',
          maxRedemptions:
            'Saisissez un nombre entier à partir de 1, ou laissez vide pour aucune limite',
          belowCount: 'Le code promo a déjà été utilisé plus de fois que cela',
        },
      },
      List: {
        new: 'Nouveau code promo',
        Columns: {
          name: 'Nom',
          code: 'Code',
          type: 'Type',
          status: 'Statut',
          redeemed: 'Utilisations',
          expires: 'Valide jusqu’au',
          customer: 'Client',
        },
        Empty: {
          title: 'Aucun code promo pour l’instant',
          description:
            'Un code promo donne à une instance une remise sur ses factures ou un bonus de droits. Créez-en un, puis donnez son code à un client.',
          filteredTitle: 'Aucun code promo ne correspond',
          filteredDescription:
            'Aucun code promo ne correspond à cette recherche ou à ces filtres.',
        },
        Filters: {
          search: 'Recherche',
          searchPlaceholder: 'Nom, code ou client',
          status: 'Statut',
          type: 'Type',
          clear: 'Effacer les filtres',
        },
        anyCustomer: 'Tous les clients',
        codeHint: 'se termine par {{hint}}',
        noEnd: 'Sans date de fin',
        redeemed: '{{count}} sur {{max}}',
        redeemedUnbounded: '{{count}} (sans limite)',
        startsOn: 'Débute le {{date}}',
      },
      Published: {
        title: 'Code promo publié',
        subtitle: '{{name}} peut maintenant être utilisé.',
        codeTitle: 'Son code',
        codeDescription:
          'Copiez-le et donnez-le au client. Quiconque possède le code peut utiliser l’offre.',
        codeHidden:
          'Le code se termine par {{hint}}. Il n’est montré qu’aux sessions qui peuvent lire les codes promo.',
        summaryTitle: 'Ce qu’il fait',
        summaryDescription: 'En clair, à envoyer avec le code.',
        boostTitle: 'Ajouter un bonus de droits pour la même offre',
        boostDescription:
          'Démarrez un bonus de droits qui dure autant que cette remise, avec les mêmes conditions et les mêmes limites. Vous choisissez les droits qu’il modifie.',
        boostAction: 'Ajouter un bonus de droits',
        another: 'Créer un autre code promo',
        view: 'Voir le code promo',
      },
      References: {
        license: '{{name}} v{{version}}',
        draft: '{{label}} (brouillon)',
        archived: '{{label}} (archivée)',
        unknown: 'une version absente de la liste',
      },
      Review: {
        name: 'Nom',
        code: 'Code',
        codeGenerated: 'Un code est généré à la publication',
        summary: 'Le code promo en clair',
        publishNote:
          'Publier rend le code utilisable. Enregistrez plutôt un brouillon pour continuer à y travailler : un brouillon ne peut pas être utilisé.',
        unlimited: 'il n’a pas de limite d’utilisations',
        limited_one: 'il ne peut être utilisé qu’une fois',
        limited_other: 'il peut être utilisé {{count}} fois',
        reservedFor: 'il est réservé à {{customer}}',
        anyCustomer: 'tout client peut l’utiliser, une fois par instance',
        licenses: 'il ne s’applique qu’aux instances sous {{licenses}}',
        addons: 'il ne s’applique qu’aux instances qui détiennent {{addons}}',
        licensesAndAddons:
          'il ne s’applique qu’aux instances sous {{licenses}} qui détiennent {{addons}}',
        window: 'il peut être utilisé du {{from}} au {{to}}',
        until: 'il peut être utilisé jusqu’au {{date}}',
        from: 'il peut être utilisé à partir du {{date}}',
        noWindow: 'il n’a pas de date de fin',
        firstTimeOnly:
          'seuls les clients qui n’ont encore payé aucune facture peuvent l’utiliser',
        annualOnly:
          'seules les instances avec un abonnement annuel peuvent l’utiliser',
        minimumAmount:
          'le prix de base de l’abonnement doit être d’au moins {{amount}}',
      },
      Wizard: {
        Recovery: {
          finish: 'Terminer le code promo',
        },
        title: 'Nouveau code promo',
        titleDraft: 'Terminer le brouillon',
        subtitle:
          'Dites ce qu’il offre, qui peut l’utiliser et combien de fois, puis relisez-le en clair avant de le publier.',
        boostName: '{{name}} (bonus)',
        draftKept:
          'Le code promo a été enregistré en brouillon. Envoyer de nouveau le remplace par ce que contient cette page et le publie.',
        anyCustomer: 'Tous les clients',
        unlimitedNote:
          'Aucune limite sur ce droit tant que le code promo s’applique.',
        addChange: 'Ajouter une modification',
        removeChange: 'Retirer la modification {{position}}',
        Steps: {
          type: 'Type',
          offer: 'Offre',
          eligibility: 'Qui et quand',
          review: 'Relecture',
        },
        Buttons: {
          back: 'Retour',
          next: 'Suivant',
          saveDraft: 'Enregistrer en brouillon',
          publish: 'Publier',
        },
        Toasts: {
          draftSaved: 'Brouillon enregistré',
          published: 'Code promo publié',
        },
        Type: {
          label: 'De quel type de code promo s’agit-il ?',
          later: 'Disponible dans une prochaine version',
          FLAG_GRANT: 'Activation de fonctionnalité',
          COMPOSITE: 'Lot',
          Detail: {
            PRICE:
              'Un pourcentage ou un montant en moins sur les factures de l’instance.',
            ENTITLEMENT_BOOST:
              'Fixe, augmente, multiplie ou lève la limite de droits numériques.',
          },
        },
        Labels: {
          name: 'Nom',
          description: 'Description',
          discountType: 'Comment la remise est-elle calculée ?',
          percentage: 'Pourcentage',
          currency: 'Devise',
          amount: 'Montant',
          appliesTo: 'À quoi s’applique-t-elle ?',
          prices: 'Prix',
          grants: 'Ce qu’il modifie',
          entitlement: 'Droit',
          modifier: 'Modification',
          value: 'Valeur',
          duration: 'Combien de temps dure-t-elle ?',
          durationInInvoices: 'Nombre de factures',
          durationInPeriods: 'Nombre de périodes de facturation',
          code: 'Code personnalisé',
          restrictedCustomer: 'Réservé à',
          maxRedemptions: 'Nombre maximal d’utilisations',
          startsAt: 'Utilisable à partir du',
          expiresAt: 'Utilisable jusqu’au',
          licenseVersions: 'Versions de licence',
          addonVersions: 'Versions d’add-on',
          firstTimeOnly: 'Nouveaux clients uniquement',
          annualOnly: 'Abonnements annuels uniquement',
          minimumCurrency: 'Devise du minimum',
          minimumAmount: 'Prix de base minimum',
        },
        Descriptions: {
          name: 'Le nom que vous lui donnez dans la console ; les clients ne le voient pas.',
          description: 'Facultatif. À quoi il sert, en quelques mots.',
          percentage:
            'Plus de 0 et jusqu’à 100. Les décimales sont acceptées, par exemple 12,5.',
          currency:
            'Un montant fixe ne s’applique qu’aux abonnements facturés dans cette devise.',
          amount:
            'Dans la devise, en unités principales : 50,00 pour cinquante dollars.',
          prices:
            'Cochez les prix auxquels la remise s’applique. Les prix d’une version qui n’est plus en vente sont aussi listés.',
          grants:
            'Chaque ligne modifie un droit numérique. Un droit ne peut être modifié qu’une fois.',
          durationInInvoices: 'À combien de factures la remise s’applique.',
          durationInPeriods:
            'Pendant combien de périodes de facturation le bonus dure. Un mois, un trimestre ou un an, selon la facturation de l’abonnement.',
          code: 'Laissez vide pour qu’un long code soit généré. Sinon, de 8 à 64 lettres, chiffres, tirets ou tirets bas ; la casse et les tirets n’ont pas d’importance à l’utilisation.',
          restrictedCustomer:
            'Seules les instances de ce client peuvent l’utiliser.',
          restrictedCustomerSlug:
            'Le slug du client. Les clients n’ont pas pu être listés avec cette session.',
          maxRedemptions:
            'Laissez vide pour aucune limite. Chaque instance ne peut l’utiliser qu’une fois.',
          startsAt:
            'Date et heure en UTC. Laissez vide pour démarrer dès la publication.',
          expiresAt:
            'Date et heure en UTC. Laissez vide pour aucune date de fin.',
          licenseVersions:
            'Seules les instances sur l’une des versions cochées peuvent l’utiliser.',
          addonVersions:
            'Seules les instances qui détiennent l’une des versions cochées peuvent l’utiliser.',
          firstTimeOnly:
            'Uniquement les clients dont aucune instance n’a payé de facture.',
          annualOnly:
            'Uniquement les instances avec un abonnement annuel actif.',
          minimumCurrency:
            'Le minimum est comparé au prix de base de l’abonnement, dans cette devise.',
          minimumAmount:
            'Facultatif. L’abonnement doit coûter au moins ce montant.',
        },
        Placeholders: {
          name: 'Remise de lancement',
          percentage: '20',
          currency: 'Choisissez une devise',
          currencySearch: 'Rechercher une devise',
          amount: '50,00',
          entitlement: 'Choisissez un droit',
          entitlementSearch: 'Rechercher un droit',
          value: '50000',
          code: 'LANCEMENT-20',
          customerSearch: 'Rechercher un client',
        },
        DiscountType: {
          PERCENTAGE: 'Un pourcentage',
          FIXED_AMOUNT: 'Un montant fixe',
        },
        AppliesTo: {
          LICENSE_BASE: 'Le prix de base',
          ADDONS: 'Les add-ons',
          BOTH: 'Les deux',
          SELECTED_PRICES: 'Des prix choisis',
          Blurb: {
            LICENSE_BASE:
              'Le prix de la licence, hors add-ons et consommation.',
            ADDONS:
              'Ce que coûtent les add-ons détenus par une instance, consommation comprise.',
            BOTH: 'Le prix de la licence et les add-ons ensemble.',
            SELECTED_PRICES: 'Uniquement les prix que vous cochez ci-dessous.',
          },
        },
        Prices: {
          label: 'Prix auxquels la remise s’applique',
          loading: 'Chargement des prix',
          none: 'Aucun prix à choisir.',
          deprecated: '{{amount}} · déprécié',
        },
        Modifier: {
          SET: 'Fixer à',
          ADD: 'Ajouter',
          MULTIPLY: 'Multiplier par',
          UNLIMITED: 'Rendre illimité',
        },
        Duration: {
          ONE_TIME: 'Une fois',
          REPEATING: 'Un nombre de fois',
          FOREVER: 'Sans fin',
          Blurb: {
            priceONE_TIME:
              'La remise s’applique à une seule facture : la première émise après l’utilisation du code.',
            priceREPEATING:
              'La remise s’applique à un nombre de factures, compté en factures et non en mois.',
            priceFOREVER:
              'La remise s’applique à toutes les factures jusqu’à ce que l’utilisation soit révoquée.',
            boostONE_TIME:
              'Le bonus dure une période de facturation à partir de l’utilisation.',
            boostREPEATING:
              'Le bonus dure un nombre de périodes de facturation, compté en périodes et non en factures.',
            boostFOREVER:
              'Le bonus n’a pas de fin jusqu’à ce que l’utilisation soit révoquée.',
          },
        },
        Sections: {
          code: 'Code',
          customer: 'Client',
          customerDescription:
            'Réservez le code promo à un client, ou laissez n’importe quel client l’utiliser.',
          limits: 'Limites',
          limitsDescription:
            'Combien de fois il peut être utilisé, et quand. Les dates sont en UTC.',
          versions: 'Versions de licence et d’add-on',
          versionsDescription:
            'Limitez le code promo aux instances sur certaines versions. Rien de coché, c’est aucune limite.',
          conditions: 'Conditions',
          conditionsDescription:
            'Ce qu’une instance doit remplir pour utiliser le code promo.',
        },
        WeakCode: {
          title: 'Un code court peut être deviné',
          description:
            'Ajoutez un nombre maximal d’utilisations ou une date de fin, ou laissez le code vide pour qu’un code long soit généré.',
        },
        BelowLicense: {
          message:
            'Ce bonus fixe {{entitlement}} à {{value}}, alors que {{name}} en accorde {{license}}.',
          consequence:
            'Sur une instance de cette licence, utiliser ce code fait passer la limite en dessous tant que le bonus s’applique. L’API l’accepte ; vérifiez que c’est voulu.',
        },
        Checklist: {
          loading: 'Chargement',
          notAllowed:
            'Cette session ne peut pas les lister. Ce qui est déjà coché reste.',
        },
        Errors: {
          name: 'Saisissez un nom',
          nameTooLong: 'Un nom compte 200 caractères au plus',
          descriptionTooLong: 'Une description compte 2000 caractères au plus',
          percentage: 'Saisissez un pourcentage supérieur à 0 et jusqu’à 100',
          currency: 'Devise requise',
          amount:
            'Saisissez un montant supérieur à 0, sans plus de décimales que la devise n’en a',
          prices: 'Cochez au moins un prix',
          durationInPeriods: 'Saisissez un nombre entier à partir de 1',
          grants: 'Ajoutez au moins une modification',
          entitlement: 'Choisissez un droit',
          duplicate: 'Ce droit est déjà modifié par une autre ligne',
          setValue: 'Saisissez un nombre, 0 ou plus',
          positiveValue: 'Saisissez un nombre supérieur à 0',
          code: 'Utilisez de 8 à 64 lettres, chiffres, tirets ou tirets bas, ou laissez vide',
          minimumAmount:
            'Saisissez un montant, sans plus de décimales que la devise n’en a',
          minimumAmountPositive:
            'Saisissez un montant supérieur à 0, ou laissez vide pour aucun minimum',
          date: 'Saisissez une date et une heure valides',
          window: 'La fin doit être postérieure au début',
          maxRedemptions:
            'Saisissez un nombre entier à partir de 1, ou laissez vide pour aucune limite',
        },
      },
    },
    Notifications: {
      title: 'Notifications',
      subtitle: "Tout ce qui s'est passé dans votre organisation.",
      markAllRead: 'Tout marquer comme lu',
      preferences: 'Préférences',
      tabs: {
        all: 'Toutes',
        unread: 'Non lues',
        unreadWithCount_one: 'Non lue ({{count}})',
        unreadWithCount_other: 'Non lues ({{count}})',
        label: 'Filtrer par statut',
      },
      item: {
        unread: 'Non lue',
        read: 'Lue',
      },
      table: {
        event: 'Événement',
        status: 'Statut',
        time: 'Heure',
      },
      filters: {
        objectType: 'Objet',
        objectTypes: {
          instance: 'Instance',
          customer: 'Client',
          release: 'Release',
          deployment_zone: 'Zone de déploiement',
          component: 'Composant',
          license: 'Licence',
          token: 'Jeton',
        },
      },
      bell: {
        label: 'Notifications',
        labelUnread_one: 'Notifications, {{count}} non lue',
        labelUnread_other: 'Notifications, {{count}} non lues',
        unreadBadge_one: '{{count}} non lue',
        unreadBadge_other: '{{count}} non lues',
        viewAll: 'Voir toutes les notifications',
      },
      feed: {
        empty: 'Vous êtes à jour',
        emptyDescription: 'Les nouvelles notifications apparaîtront ici.',
        emptyUnread: 'Aucune notification non lue',
        emptyUnreadDescription: 'Tout a été lu.',
        emptyFiltered: 'Aucune notification ne correspond à ces filtres',
        emptyFilteredDescription:
          "Essayez un autre type d'objet, ou réinitialisez les filtres.",
        error: 'Impossible de charger les notifications.',
        loadMore: 'Charger plus',
        today: "Aujourd'hui",
        yesterday: 'Hier',
        eventsCount_one: '{{count}} notification',
        eventsCount_other: '{{count}} notifications',
      },
    },
    AuditTrail: {
      title: "Journal d'audit",
      subtitle:
        'Un flux antéchronologique des événements de toutes les instances.',
      autoRefresh: 'Actualisation automatique',
      export: 'Exporter',
      exported_one: '{{count}} événement exporté (CSV)',
      exported_other: '{{count}} événements exportés (CSV)',
      loadMore: 'Charger les événements plus anciens',
      stats: {
        totalEvents: 'Total des événements',
        latestEvents: '{{count}} derniers événements',
        read: 'Lectures',
        accepted: 'Acceptés',
        rejected: 'Rejetés',
        warnings: 'Avertissements',
        today: "Aujourd'hui",
      },
      table: {
        title: 'Journal des événements',
        description:
          'Événements de toutes les instances, les plus récents en premier.',
        searchPlaceholder:
          'Rechercher par événement, instance, client ou acteur…',
        empty: "Aucune entrée du journal d'audit",
        actions: {
          viewDetails: 'Voir les détails',
        },
        headers: {
          event: 'Événement',
          instance: 'Instance',
          customer: 'Client',
          actor: 'Acteur',
          status: 'Statut',
          timestamp: 'Heure',
        },
        filters: {
          allEvents: 'Tous les événements',
          allInstances: 'Toutes les instances',
          allCustomers: 'Tous les clients',
          allStatuses: 'Tous les statuts',
          accepted: 'Accepté',
          read: 'Lecture',
          rejected: 'Rejeté',
          clear: 'Effacer les filtres',
          eventFilterLabel: 'Filtrer par événement',
          instanceFilterLabel: 'Filtrer par instance',
          customerFilterLabel: 'Filtrer par client',
          statusFilterLabel: 'Filtrer par statut',
          all: 'Tout',
          warning: 'Avertissement',
          eventType: "Type d'événement",
          shownOfTotal: '{{shown}} sur {{total}}',
          resultsCount_one: '{{count}} résultat',
          resultsCount_other: '{{count}} résultats',
        },
        range: {
          label: 'Filtrer par période',
          last24h: '24h',
          last7d: '7 jours',
          last30d: '30 jours',
          all: 'Tout le temps',
        },
      },
      detail: {
        eventId: "ID de l'événement",
        eventType: "Type d'événement",
        status: 'Statut',
        timestamp: 'Horodatage',
        instance: 'Instance',
        customer: 'Client',
        actor: 'Acteur',
        reason: 'Motif',
        fullPayload: 'Charge utile complète',
      },
      feed: {
        today: "Aujourd'hui",
        yesterday: 'Hier',
        eventsCount_one: '{{count}} événement',
        eventsCount_other: '{{count}} événements',
      },
      Error: {
        title: "Impossible de charger le journal d'audit",
        description:
          "Le journal d'audit n'a pas pu être chargé pour le moment.",
      },
    },
    Access: {
      readOnlyAccess:
        'Lecture seule : l’écriture des utilisateurs et des permissions suffisantes sont nécessaires pour modifier cet utilisateur ou ce rôle.',
      grantAdministrator: 'Accorder les accès administrateur',
      grantAdministratorDescription:
        'Ajoutez un autre administrateur qui pourra gérer les utilisateurs et les rôles de façon autonome. Vos propres accès administrateur sont conservés.',
      singleAdministrator: 'Un seul administrateur',
      singleAdministratorDescription:
        'Évitez un point de défaillance unique : ouvrez un autre utilisateur actif et accordez-lui les accès Administrateur. Tous les administrateurs peuvent en nommer d’autres.',

      requestFailed: 'Impossible d’enregistrer les modifications',
      fullAdministrator: 'Accès administrateur complet',
      effectiveAccess: 'Accès effectifs aux ressources',
      inherited: 'Via les rôles',
      direct: 'Permission directe',
      noResourceAccess: 'Aucun accès aux ressources accordé',
      rolesAdded: 'Rôles ajoutés',
      rolesRemoved: 'Rôles retirés',
      directScopesChanged:
        'Permissions directes : {{added}} ajoutées, {{removed}} retirées',
      discard: 'Abandonner les modifications',
      discardDescription:
        'Les modifications non enregistrées du profil ou des accès seront perdues. Les modifications enregistrées sont conservées.',
      roleSaveImpact:
        'Les modifications concernent {{count}} utilisateurs associés',

      errors: {
        LastAdministrator:
          'Le dernier administrateur ne peut être désactivé ni perdre son rôle. Attribuez d’abord ce rôle à un autre utilisateur.',
        RoleInUse:
          'Ce rôle est encore attribué à des utilisateurs. Retirez ces attributions avant de le supprimer.',
        BuiltInRole:
          'Les rôles prédéfinis ne peuvent être modifiés ni supprimés.',
        InvalidAuthorization:
          'La sélection de rôles ou de permissions est invalide. Actualisez et vérifiez les accès disponibles.',
      },
      title: 'Utilisateurs et rôles',
      subtitle:
        'Gérez les utilisateurs, regroupez les permissions en rôles et contrôlez les accès.',
      cardDescription:
        'Gérez les profils, les rôles réutilisables et les accès à votre organisation.',
      manageAccess: 'Gérer les utilisateurs et rôles',
      users: 'Utilisateurs',
      roles: 'Rôles',
      user: 'Utilisateur',
      role: 'Rôle',
      you: 'Vous',
      name: 'Nom',
      email: 'Adresse e-mail',
      description: 'Description',
      identity: 'Identifiant du fournisseur d’identité',
      status: 'Statut',
      enabled: 'Activé',
      disabled: 'Désactivé',
      allStatuses: 'Tous les statuts',
      searchUsers: 'Rechercher des utilisateurs',
      searchRoles: 'Rechercher des rôles',
      manage: 'Gérer',
      edit: 'Modifier',
      view: 'Consulter',
      manageNamedUser: 'Gérer {{name}}',
      manageNamedRole: 'Gérer le rôle {{name}}',
      noRoles: 'Aucun rôle attribué',
      scopeCount: '{{count}} permissions',
      effectiveScopes:
        '{{count}} permissions effectives issues des rôles et des ajouts directs',
      overrides: 'Permissions directes',
      scopeOverrides: 'Avancé : permissions directes',
      overridesExplanation:
        'Les permissions directes s’ajoutent aux rôles. Aucun retire uniquement l’ajout direct, sans supprimer les accès hérités d’un rôle.',
      assignedUsers: 'Utilisateurs attribués',
      access: 'Accès',
      administrator: 'Administrateur',
      builtIn: 'Prédéfini',
      adminExplanation:
        'La lecture des utilisateurs permet de consulter les utilisateurs et les rôles. L’écriture permet de les gérer. Les rôles regroupent des permissions ; vous ne pouvez déléguer que les accès que vous possédez.',
      accessDenied: 'Accès à l’annuaire requis',
      accessDeniedDescription:
        'Vos accès actuels ont été vérifiés par Kaiten Core. Demandez à une personne disposant de l’écriture des utilisateurs de les gérer ou d’attribuer des rôles.',
      loading: 'Vérification des accès et chargement des utilisateurs…',
      notFound:
        'Cet utilisateur ou ce rôle n’existe plus. Actualisez la liste et réessayez.',
      resourceAccess: 'Accès à {{resource}}',
      profile: 'Profil',
      saveProfile: 'Enregistrer le profil',
      profileSaved: 'Profil enregistré',
      userEditorDescription:
        'Le nom et l’adresse e-mail sont partagés entre les organisations. Les rôles et accès ne concernent que cette organisation.',
      selfProtection:
        'Vous ne pouvez pas désactiver votre propre compte. Le dernier administrateur doit conserver ses accès.',
      enableAccount: 'Compte activé',
      saveAccess: 'Enregistrer les accès',
      saving: 'Enregistrement…',
      accessSaved: 'Accès mis à jour',
      confirm: 'Confirmer',
      confirmAccess: 'Modifier les accès ?',
      confirmEnable: 'Réactiver cet utilisateur ?',
      confirmDisable: 'Désactiver cet utilisateur ?',
      accessImpact:
        'Les accès de {{name}} changeront immédiatement. Les sessions existantes utiliseront les nouvelles autorisations.',
      disableImpact:
        '{{name}} perdra immédiatement ses accès, y compris dans ses sessions existantes. Son profil et ses rôles sont conservés pour permettre une réactivation.',
      disableUser: 'Désactiver l’utilisateur',
      enableUser: 'Réactiver l’utilisateur',
      discardChanges: 'Abandonner les modifications non enregistrées ?',
      createRole: 'Créer un rôle',
      editRole: 'Détails du rôle',
      roleEditorDescription:
        'Un rôle est un groupe nommé et réutilisable de permissions. Attribuez-le aux utilisateurs depuis leur éditeur d’accès.',
      slug: 'Identifiant du rôle',
      slugExplanation:
        'Lettres minuscules, chiffres et tirets. Ne peut plus être modifié après création.',
      permissions: 'Permissions par ressource',
      rolePermissionsExplanation:
        'Lecture et écriture inclut la lecture. Les modifications s’appliquent immédiatement à tous les utilisateurs de ce rôle.',
      builtInExplanation:
        'Les rôles prédéfinis sont gérés par Kaiten et ne peuvent être modifiés ni supprimés.',
      deleteRoleExplanation:
        '{{count}} utilisateurs attribués. Un rôle ne peut être supprimé que si aucun utilisateur ne le possède.',
      deleteRole: 'Supprimer le rôle',
      confirmDeleteRole: 'Supprimer ce rôle ?',
      deleteRoleImpact:
        'Le rôle {{name}} sera définitivement supprimé. Cette action est irréversible.',
      roleSaved: 'Rôle enregistré',
      roleDeleted: 'Rôle supprimé',
      levels: {
        none: 'Aucun',
        read: 'Lecture',
        write: 'Lecture et écriture',
      },
      validation: {
        name: 'Saisissez un nom.',
        email: 'Saisissez une adresse e-mail valide.',
        slug: 'Utilisez des lettres minuscules, des chiffres et des tirets.',
      },
      resources: {
        addons: 'Add-ons',
        beta_features: 'Fonctionnalités bêta',
        billing: 'Facturation',
        components: 'Composants',
        customer_sessions: 'Sessions client',
        customers: 'Clients',
        deployment_zones: 'Zones de déploiement',
        entitlements: 'Droits',
        feature_flags: 'Feature flags',
        features: 'Fonctionnalités',
        instances: 'Instances',
        licenses: 'Licences',
        metadata_fields: 'Champs de métadonnées',
        models: 'Modèles',
        notifications: 'Notifications',
        organizations: 'Organisations',
        profile: 'Profil',
        publishable_keys: 'Clés publiables',
        releases: 'Versions',
        tokens: 'Jetons',
        users: 'Utilisateurs',
        voucher_redemptions: 'Utilisations de codes promo',
        vouchers: 'Codes promo',
        webhooks: 'Webhooks',
      },
      local: {
        checking: 'Vérification des accès',
        unavailable: 'Accès indisponibles',
        administrator: 'Administrateur',
        member: 'Membre',
        description: 'Accès actuels vérifiés par Kaiten Core',
      },
    },
    Settings: {
      title: 'Paramètres',
      subtitle:
        'Les réglages de votre organisation, et ce que ce navigateur mémorise.',
      groups: {
        organization: 'Organisation',
        browser: 'Ce navigateur',
      },
      Plan: {
        title: 'Offre et consommation',
        subtitle:
          'L’offre Kaiten Cloud de votre organisation : ce qu’elle comprend, ce que vous consommez et comment vous payez.',
        cardDescription:
          'Consultez votre offre Kaiten Cloud et votre consommation, changez d’offre, gérez votre moyen de paiement et vos factures.',
        openButton: 'Ouvrir l’offre et la consommation',
        loading: 'Chargement de votre offre',
        retry: 'Réessayer',
        Change: {
          title: 'Changer d’offre',
          description:
            'Passez à une autre offre Kaiten Cloud. Le montant dû s’affiche avant que vous confirmiez.',
          back: 'Choisir une autre offre',
        },
        Problems: {
          notEnabled: {
            title: 'Indisponible pour cette organisation',
            description:
              'L’offre et la consommation ne sont pas disponibles pour votre organisation. Contactez-nous pour changer d’offre.',
          },
          notProvisioned: {
            title: 'Votre organisation est en cours de création',
            description:
              'Kaiten Cloud n’a pas encore d’offre pour votre organisation. Réessayez dans quelques minutes.',
          },
          forbidden: {
            title: 'Réservé aux administrateurs',
            description:
              'Seul un administrateur de l’organisation peut consulter et changer son offre.',
          },
          unavailable: {
            title: 'Impossible de charger votre offre pour le moment',
            description:
              'Kaiten Cloud n’a pas répondu. Rien n’a changé sur votre offre. Réessayez.',
          },
        },
      },
      BetaFeatures: {
        title: 'Fonctionnalités en bêta',
        subtitle:
          'Les fonctionnalités que Kaiten teste encore et que votre organisation peut activer ou désactiver elle-même.',
        cardDescription:
          'Voyez les bêtas ouvertes à votre organisation et activez ou désactivez chacune.',
        openButton: 'Ouvrir les fonctionnalités en bêta',
        loading: 'Chargement des fonctionnalités en bêta',
        appliesWithinMinute:
          'Un changement s’applique à toute votre organisation en moins d’une minute.',
        offDeletesNothing:
          'Désactiver une bêta ne supprime rien : réactivez-la et vous retrouvez tout tel quel.',
        noDescription: 'Pas encore de description pour cette bêta.',
        readOnly:
          'Lecture seule : modifier une bêta demande le scope write:beta_features.',
        saving: 'Enregistrement…',
        retry: 'Réessayer',
        dismiss: 'Fermer',
        stages: {
          publicBeta: {
            label: 'Bêta publique',
            hint: 'Désactivée tant que votre organisation ne l’active pas.',
          },
          openBeta: {
            label: 'Bêta ouverte',
            hint: 'Activée pour toutes les organisations tant que la vôtre ne la désactive pas.',
          },
        },
        Empty: {
          title: 'Aucune bêta n’est ouverte à votre organisation',
          description:
            'Quand Kaiten ouvre une bêta que votre organisation peut essayer, elle apparaît ici.',
        },
        LoadError: {
          title: 'Les bêtas ne peuvent pas être chargées pour le moment',
          description:
            'Les feature flags de votre organisation n’ont pas pu être lus. Réessayez.',
        },
        Problems: {
          invalidBody: {
            title: '{{title}} n’a pas été modifiée',
            description:
              'La requête a été refusée comme mal formée. Rechargez la page et réessayez.',
          },
          missingScope: {
            title: '{{title}} n’a pas été modifiée',
            description:
              'Modifier une bêta demande le scope write:beta_features, que votre session n’a pas.',
          },
          notToggleable: {
            title: '{{title}} n’est plus ouverte',
            description:
              'Kaiten a fermé cette bêta aux changements de votre organisation. La liste a été relue.',
          },
          notProvisioned: {
            title: 'Votre organisation est encore en cours de création',
            description:
              'Kaiten Cloud n’a pas encore de trace de votre organisation. Réessayez dans quelques minutes.',
          },
          notAccepted: {
            title: '{{title}} n’a pas été modifiée',
            description:
              'Kaiten n’a pas encore ouvert cette bêta à ce réglage. Rien n’a changé.',
          },
          unavailable: {
            title: '{{title}} n’a pas été modifiée',
            description:
              'Kaiten Cloud n’a pas répondu. Rien n’a changé. Réessayez.',
          },
          unexpected: {
            title: '{{title}} n’a pas été modifiée',
            description: 'Une erreur est survenue. Rien n’a changé.',
          },
        },
        // Une entrée par bêta, indexée par le slug de son flag : { title, description }.
        betas: {},
      },
      Notifications: {
        title: 'Notifications',
        subtitle:
          'Choisissez les événements pour lesquels vous souhaitez être notifié.',
        cardDescription:
          'Choisissez les événements pour lesquels vous souhaitez être notifié.',
        configureButton: 'Configurer les notifications',
        summary:
          'Vous recevez {{enabled}} des {{total}} types de notification.',
        enableAll: 'Tout activer',
        pauseAll: 'Tout suspendre',
        saved: 'Enregistré',
        groupOnCount: '{{enabled}}/{{total}} activés',
        groupToggle: 'Basculer toutes les notifications {{group}}',
        Groups: {
          deployments: {
            label: 'Déploiements & releases',
            description: 'Cycle de vie des releases sur vos instances.',
          },
          instances: {
            label: 'Instances',
            description:
              'Provisionnement et cycle de vie des instances clients.',
          },
          usage: {
            label: 'Usage & limites',
            description:
              'Consommation des entitlements par rapport aux seuils.',
          },
          integrations: {
            label: 'Intégrations',
            description:
              'Webhooks sortants et synchronisations de connecteurs.',
          },
          customers: {
            label: 'Clients',
            description: 'Fiches clients et résultats d’onboarding.',
          },
          licensing: {
            label: 'Licences',
            description: 'Licences et entitlements qui y sont rattachés.',
          },
          billing: {
            label: 'Facturation',
            description: "Abonnements et factures qu'ils émettent.",
          },
          security: {
            label: 'Sécurité',
            description: 'Identifiants émis pour votre organisation.',
          },
          other: {
            label: 'Autres',
            description: "Tout ce qui n'est couvert par aucun autre groupe.",
          },
        },
        Events: {
          INSTANCE_CREATED: 'Une instance a été créée pour un client.',
          INSTANCE_DEPLOYED:
            'Une instance a été placée dans une zone de déploiement.',
          INSTANCE_DELETED: 'Une instance a été supprimée ou déprovisionnée.',
          INSTANCE_MIGRATED: 'Une instance a changé de zone de déploiement.',
          INSTANCE_LIFECYCLE_STAGE_CHANGED:
            "Une instance a changé d'étape commerciale.",
          INSTANCE_STATUS_CHANGED:
            'Une instance a signalé un nouveau statut opérationnel.',
          INSTANCE_UPDATED:
            'Une instance a été modifiée, depuis la console ou l’API, ou par la facturation : la licence achetée par un checkout payé, ou la licence de repli vers laquelle la fait passer un abonnement terminé (licenseChangeReason BILLING_FALLBACK). Se déclenche à chaque changement.',
          CUSTOMER_CREATED: 'Un nouveau client a été ajouté.',
          CUSTOMER_UPDATED: 'Une fiche client a été modifiée.',
          CUSTOMER_DELETED: 'Un client a été supprimé.',
          CUSTOMER_CREATION_REJECTED: "La création d'un client a été refusée.",
          RELEASE_CREATED:
            'Une nouvelle release est disponible dans le catalogue.',
          RELEASE_DEPLOYED:
            'Une release a été déployée dans une zone de déploiement.',
          RELEASE_DELETED: 'Une release a été retirée du catalogue.',
          DEPLOYMENT_ZONE_CREATED:
            'Une nouvelle zone de déploiement a été créée.',
          DEPLOYMENT_ZONE_DELETED: 'Une zone de déploiement a été supprimée.',
          COMPONENT_CREATED: 'Un composant a été ajouté au catalogue.',
          COMPONENT_UPDATED:
            "Un composant a été mis à jour, y compris par auto-versionnage lors d'une release.",
          INSTANCE_ENTITLEMENT_USAGE_WARNING_THRESHOLD_REACHED:
            "L'usage a dépassé le seuil d'alerte d'un entitlement.",
          INSTANCE_ENTITLEMENT_USAGE_REACHED:
            "L'usage a atteint la totalité d'un entitlement.",
          INSTANCE_ENTITLEMENT_CAP_EXCEEDED:
            "L'usage a atteint ou dépassé le plafond d'un entitlement.",
          ENTITLEMENT_USAGE_REPORT_REJECTED:
            "Un rapport d'usage a été refusé ; la mesure est interrompue pour cette instance.",
          INSTANCE_ENTITLEMENT_USAGE_PERIOD_ROLLED_OVER:
            "Une nouvelle période d'usage a commencé pour un entitlement.",
          LICENSE_CREATED: 'Une nouvelle licence a été créée.',
          LICENSE_UPDATED: 'Une licence a été modifiée.',
          LICENSE_DELETED: 'Une licence a été supprimée.',
          LICENSE_ENTITLEMENT_ASSIGNED:
            'Un entitlement a été ajouté à une licence.',
          LICENSE_ENTITLEMENT_UNASSIGNED:
            "Un entitlement a été retiré d'une licence.",
          INSTANCE_BILLING_STARTED:
            'Une instance a été abonnée, ou un abonnement résilié a repris.',
          INSTANCE_BILLING_STATUS_CHANGED:
            'Un essai a été converti, ou un abonnement est passé en retard de paiement ou en est sorti.',
          INSTANCE_BILLING_CANCELED:
            'Un abonnement a été résilié, en fin de période ou immédiatement.',
          INSTANCE_INVOICE_HELD:
            "Une facture a été retenue car son journal d'usage a échoué à une vérification ; elle attend d'être libérée ou recomposée.",
          SYSTEM_ORGANIZATION_TOKEN_ISSUED:
            'Un identifiant a été émis pour votre organisation.',
        },
      },
      App: {
        title: "Paramètres de l'application",
        description:
          "Gérer les paramètres locaux de l'application stockés dans votre navigateur.",
        language: 'Langue',
        languages: {
          en: 'English',
          fr: 'Français',
        },
        localStateTitle: 'Paramètres stockés dans le navigateur',
        localStateDescription:
          'Ces paramètres restent locaux à votre navigateur et sont partagés entre les onglets.',
        sideNavState: 'La navigation latérale est actuellement {{state}}.',
        sideNavExpanded: 'dépliée',
        sideNavCollapsed: 'repliée',
        resetButton: 'Réinitialiser les paramètres locaux',
        ResetDialog: {
          title: "Réinitialiser les paramètres locaux de l'application ?",
          description:
            'Cette action restaure la navigation latérale et les futurs paramètres stockés dans le navigateur à leurs valeurs par défaut sur cet appareil.',
          confirmButton: 'Réinitialiser les paramètres',
        },
      },
      Billing: {
        title: 'Facturation',
        subtitle:
          'Qui encaisse vos factures, les valeurs par défaut d’un abonnement et la durée de conservation de l’usage.',
        cardDescription:
          'Qui encaisse vos factures, les valeurs par défaut d’un abonnement et la durée de conservation de l’usage.',
        configureButton: 'Ouvrir les réglages de facturation',
        loading: 'Chargement des réglages de facturation',
        Providers: {
          title: 'Fournisseurs de paiement',
          description: 'Qui encaisse les factures de votre organisation.',
          available: 'Disponible',
          connected: 'Connecté',
          lost: 'Connexion perdue',
          notConnected: 'Non connecté',
          Noop: {
            title: 'Transmission manuelle',
            description:
              'Rien à connecter. Kaiten enregistre chaque facture et la transmet à votre propre système, comme votre ERP, par la file de transmission ; vous l’encaissez comme aujourd’hui.',
            handoff: 'Ouvrir la file de transmission',
          },
          unavailable: 'Indisponible',
          Stripe: {
            description:
              'Encaisse les factures des abonnements qui l’utilisent.',
            connect: 'Connecter Stripe',
            manage: 'Gérer la connexion',
            reconnect: 'Reconnecter Stripe',
            why: 'Voir pourquoi',
            lost: 'L’accès de Kaiten au compte Stripe ne fonctionne plus. Les factures attendent que Stripe soit reconnecté.',
            Mode: {
              test: 'Mode test',
              live: 'Mode production',
            },
            Unavailable: {
              NOT_ENTITLED: 'Non inclus dans votre offre.',
              VAULT_NOT_CONFIGURED:
                'Nécessite un Vault pour stocker la clé, et ce déploiement n’en a pas de configuré.',
              UNKNOWN: 'Indisponible sur ce déploiement.',
            },
            Sync: {
              never:
                'Pas encore lu : aucune synchronisation de Stripe n’a eu lieu.',
              ok: 'Dernière synchronisation : {{ago}}.',
              partial:
                'Dernière synchronisation : {{ago}}, mais certaines factures n’ont pas pu être appliquées.',
              failing_one: 'La dernière synchronisation a échoué : {{ago}}.',
              failing_other:
                '{{count}} synchronisations de suite ont échoué. La dernière : {{ago}}.',
              error: 'Dernière erreur : {{error}}',
              lastSuccess: 'Dernière synchronisation réussie : {{ago}}.',
              noSuccess: 'Aucune synchronisation n’a encore réussi.',
            },
          },
        },
        Health: {
          title: 'Santé',
          description:
            'Ce qui demande de l’attention en facturation, et si votre fournisseur de paiement est à jour.',
          loading: 'Chargement de la santé de la facturation',
          syncNow: 'Synchroniser maintenant',
          syncing: 'Synchronisation…',
          AllClear: {
            title: 'Tout est en ordre',
            description:
              'Rien n’est retenu, en retard ou en attente, et aucun fournisseur de paiement n’est décalé.',
          },
          Sync: {
            nothingNew:
              'Synchronisé avec le fournisseur de paiement. Rien n’avait changé.',
            done_one:
              'Synchronisé avec le fournisseur de paiement : {{count}} facture mise à jour.',
            done_other:
              'Synchronisé avec le fournisseur de paiement : {{count}} factures mises à jour.',
            partial:
              'Synchronisé avec le fournisseur de paiement, avec des problèmes.',
            failed:
              'La synchronisation avec le fournisseur de paiement a échoué.',
          },
          Items: {
            held: {
              label: 'Factures retenues',
              helper: 'En attente que quelqu’un les libère ou les recompose.',
            },
            pushFailures: {
              label: 'Envois en échec',
              helper: 'Le fournisseur de paiement continue de les refuser.',
              oldest: 'La plus ancienne a échoué {{ago}}.',
            },
            overdue: {
              label: 'Factures en retard',
              helper: 'Impayées après leur échéance.',
            },
            handoff: {
              label: 'En attente de votre comptabilité',
              helper: 'Émises, et pas encore comptabilisées.',
              oldest: 'La plus ancienne a été émise {{ago}}.',
            },
            mismatches: {
              label: 'Montants différents, 30 derniers jours',
              helper:
                'Kaiten et le fournisseur de paiement ne s’accordent pas sur le total.',
            },
            closeBacklog: {
              label: 'Périodes non clôturées',
              helper: 'Périodes terminées et pas encore clôturées.',
              oldest: 'La plus ancienne était due {{ago}}.',
            },
            pastDue: {
              label: 'Abonnements en retard de paiement',
              helper: 'Leur paiement est en retard.',
            },
          },
        },
        Defaults: {
          title: 'Valeurs par défaut des abonnements',
          description:
            'Un abonnement qui ne précise pas ses propres conditions prend celles-ci. Elles s’appliquent aux factures émises à partir de maintenant : une facture déjà émise garde les conditions de son émission.',
          save: 'Enregistrer les valeurs par défaut',
          saved: 'Valeurs par défaut de facturation enregistrées',
          readOnly:
            'Votre session peut lire ces valeurs par défaut, mais pas les modifier.',
          Labels: {
            collectionMethod: 'Mode d’encaissement',
            daysUntilDue: 'Délai de paiement (jours)',
            handoffStripeInvoices: 'Transmettre les factures Stripe',
          },
          Descriptions: {
            collectionMethod:
              'La façon d’encaisser une facture quand son abonnement ne le précise pas. Un abonnement en transmission manuelle envoie ses factures quel que soit ce choix, puisque rien ne peut les prélever.',
            daysUntilDue:
              'Nombre de jours entre l’émission d’une facture et son échéance, de 0 à 365.',
            handoffStripeInvoices:
              'Place aussi dans la file de transmission les factures émises par un fournisseur de paiement, pour une comptabilité qui veut toutes les factures.',
          },
          CollectionMethod: {
            SEND_INVOICE: 'Envoyer la facture',
            CHARGE_AUTOMATICALLY: 'Prélever automatiquement',
            unavailable: '{{method}} (nécessite un fournisseur de paiement)',
          },
          Errors: {
            daysUntilDue: 'Saisissez un nombre entier de jours, de 0 à 365',
          },
        },
        Retention: {
          title: 'Conservation de l’usage',
          description:
            'La durée pendant laquelle les rapports d’usage derrière vos factures sont conservés.',
          months_one: 'Les rapports d’usage sont conservés {{count}} mois.',
          months_other: 'Les rapports d’usage sont conservés {{count}} mois.',
          unlimited:
            'Aucune limite de durée n’est indiquée pour les rapports d’usage de ce déploiement.',
          idempotency_one:
            'Un rapport renvoyé avec le même identifiant de transaction est ignoré pendant {{count}} jour.',
          idempotency_other:
            'Un rapport renvoyé avec le même identifiant de transaction est ignoré pendant {{count}} jours.',
        },
      },
      DataExport: {
        title: 'Exportez vos données',
        description:
          'Supprimer une organisation efface ce que la facturation a enregistré pour elle, le journal d’usage compris, et Kaiten n’est pas votre outil de comptabilité. Exportez ce que vous devez conserver avant de le faire.',
        Invoices: {
          title: 'Factures',
          description:
            'Toutes les factures de l’organisation, avec leurs lignes.',
        },
        Usage: {
          title: 'Rapports d’usage',
          description_one:
            'Les rapports de toutes les instances, un fichier par mois. Kaiten conserve {{count}} mois d’usage.',
          description_other:
            'Les rapports de toutes les instances, un fichier par mois. Kaiten conserve {{count}} mois d’usage.',
          descriptionUnknown:
            'Les rapports de toutes les instances, un fichier par mois. Les {{count}} derniers mois sont listés ; une période plus ancienne s’exporte par l’API.',
          list: 'Mois d’usage',
          export: 'Exporter en CSV',
          exportMonth: 'Exporter l’usage de {{month}} en CSV',
        },
      },
      Metadata: {
        title: 'Champs de métadonnées',
        subtitle:
          'Gérez les champs de métadonnées typés des zones de déploiement et des instances.',
        cardDescription:
          'Configurez les champs de métadonnées typés des zones de déploiement et des instances.',
        configureFieldsButton: 'Configurer les champs metadata',
        createButton: 'Créer un champ',
        activeCount: 'actifs',
        archivedCount: 'archivés',
        showArchived: 'Afficher les archivés',
        Restricted: {
          title: 'Accès restreint',
          description:
            'Vos scopes actuels ne permettent pas de lire les champs de métadonnées.',
          mutationToast:
            "Accès restreint : les modifications sont désactivées jusqu'au rechargement.",
          mutationBanner:
            "L'API a retourné un accès restreint. Les actions de modification sont désactivées jusqu'au prochain rechargement ou refetch.",
        },
        Error: {
          title: 'Impossible de charger les champs',
          description:
            'Les champs de métadonnées ne peuvent pas être chargés pour le moment.',
          mutationFallback: 'La mise à jour du champ de métadonnées a échoué.',
        },
        Empty: {
          title: 'Aucun champ de métadonnées',
          activeTitle: 'Aucun champ actif',
          description:
            'Créez un champ de métadonnées pour ajouter des métadonnées typées à cette ressource.',
          createButton: 'Créer votre premier champ',
        },
        Dialog: {
          createTitle: 'Créer un champ de métadonnées',
          editTitle: 'Modifier le champ de métadonnées',
          duplicateTitle: 'Dupliquer le champ de métadonnées',
          description:
            'Définissez le champ de métadonnées typé exposé sur cette ressource.',
          duplicateDescription:
            'Une copie du champ source avec une nouvelle clé. Ajustez le schema avant de sauver si nécessaire.',
          keyLabel: 'Clé',
          labelLabel: 'Libellé',
          typeLabel: 'Type primaire',
          optionsLabel: 'Options',
          optionsHint:
            'Une option par ligne. Les virgules sont conservées dans la valeur.',
          descriptionLabel: 'Description',
          descriptionPlaceholder:
            'Contexte optionnel pour les admins qui utilisent ce champ.',
          descriptionHint: 'Texte brut — le Markdown n’est pas rendu.',
          editRawSchema: 'Éditer le JSON Schema brut',
          useStructured: 'Utiliser l’éditeur structuré',
          rawSchemaLabel: 'JSON Schema brut',
          rawSchemaDraftTooltip:
            'Rédigé en JSON Schema draft 2020-12 — le dialecte qui détermine les mots-clés valides (type, enum, items, format, …).',
          rawSchemaHint:
            'Échappatoire — le serveur applique toujours les règles de transition et rejette les changements unsafe.',
        },
        List: {
          reorderField: 'Réordonner le champ',
          archivedBadge: 'Archivé',
          archiveButton: 'Archiver',
          duplicateButton: 'Dupliquer',
          readOnly: 'Lecture seule',
          unarchiveButton: 'Désarchiver',
        },
        Types: {
          unsupported: 'Non supporté',
        },
        Archive: {
          title: 'Archiver le champ de métadonnées ?',
          description:
            "Les champs archivés restent lisibles pour l'historique, mais ne peuvent plus être modifiés ni réordonnés.",
          confirmButton: 'Archiver',
          lastActiveWarning:
            'C’est le dernier champ actif pour cette ressource. Les colonnes et filtres dynamiques générés à partir du schema disparaîtront du tableau des ressources.',
        },
        DryRun: {
          title: 'Des valeurs existantes peuvent devenir invalides',
          description:
            '{{count}} valeur(s) existante(s) ne correspondent plus au nouveau schema.',
          examplesTitle: 'Exemples',
          confirmButton: 'Enregistrer quand même',
        },
        Toast: {
          created: 'Champ de métadonnées créé.',
          updated: 'Champ de métadonnées mis à jour.',
          archived: 'Champ de métadonnées archivé.',
          unarchived: 'Champ de métadonnées désarchivé.',
          reordered: 'Champs de métadonnées réordonnés.',
        },
      },
      Demo: {
        title: 'Bac à sable de démonstration',
        description:
          'Cette organisation est un bac à sable de démonstration en libre-service. Les données peuvent être réinitialisées à tout moment.',
        seedButton: 'Générer les données de démonstration',
        resetButton: 'Réinitialiser les données de démonstration',
        seedingProgress: 'Génération des données de démonstration…',
        ResetDialog: {
          title: 'Réinitialiser les données de démonstration ?',
          description:
            'Cette action efface toutes les données actuelles de l’organisation et régénère le jeu de données de démonstration.',
          confirmButton: 'Réinitialiser les données',
        },
      },
    },
  },
  Features: {
    Billing: {
      Unavailable: {
        DEPLOYMENT_DISABLED: {
          title: 'La facturation n’est pas activée',
          description:
            'La facturation est désactivée sur ce déploiement. Positionnez KAITEN_BILLING_ENABLED à true sur l’API pour l’activer.',
        },
        NOT_ENTITLED: {
          title: 'La facturation ne fait pas partie de votre offre',
          description:
            'L’offre de votre organisation n’inclut pas la facturation. Passez à une offre supérieure pour l’utiliser.',
        },
        MISSING_SCOPE: {
          title: 'Vous n’avez pas accès à la facturation',
          description:
            'La facturation ne peut pas être ouverte avec les accès de cette session.',
        },
        FEATURE_UNAVAILABLE: {
          title: 'Fonction de facturation indisponible',
          description:
            'Cette fonctionnalité de facturation n’est pas disponible pour cette organisation sur le déploiement actuel.',
        },
        UNREACHABLE: {
          title: 'La facturation est injoignable',
          description:
            'Les capacités de facturation n’ont pas pu être chargées : la facturation reste masquée. Rien n’a été modifié. Réessayez dans un instant.',
        },
      },
      MissingScope: {
        title: 'Accès manquant',
        description: 'Le jeton de votre session ne porte pas le scope requis :',
        unknownScope: 'un scope requis par cette action',
        templateHint:
          'Si vous devriez l’avoir, le modèle de jeton de votre fournisseur d’identité doit lister les scopes de facturation (read:billing et write:billing).',
      },
      Problems: {
        title: 'La requête a été refusée',
        unreadableTitle: 'Les données n’ont pas pu être lues',
        generic: 'Une erreur est survenue en dialoguant avec la facturation.',
        transient: 'Rien n’a été modifié. Vous pouvez réessayer.',
        providerUnreachable:
          'Le fournisseur de paiement est injoignable. Rien n’a été modifié.',
        boundaryPending:
          'La période de cet abonnement est terminée et en cours de clôture. Rien n’a été modifié. Réessayez dans {{wait}}.',
        rateLimited:
          'Trop de requêtes ont été envoyées en peu de temps. C’est temporaire : réessayez dans {{wait}}.',
        retryIn: 'Réessayez dans {{wait}}.',
        Wait: {
          seconds_one: 'une seconde',
          seconds_other: '{{count}} secondes',
          minutes_one: 'une minute',
          minutes_other: '{{count}} minutes',
        },
        BoundaryClosing: {
          title: 'Clôture de la période…',
          description:
            'La période de cet abonnement est terminée et en cours de clôture. Votre demande est renvoyée dans un instant.',
        },
        reference: 'Référence {{id}}',
        outsideRetention: 'L’usage antérieur au {{date}} n’est plus conservé.',
        providerCode: 'Code : {{code}}',
        providerParam: 'Champ : {{param}}',
        providerRequest: 'Requête : {{id}}',
        openConnector: 'Ouvrir le connecteur Stripe',
      },
      InvoiceStatus: {
        DRAFT: 'Brouillon',
        MANUAL: 'Prêt à facturer',
        PUSHED: 'En attente de paiement',
        PAID: 'Payée',
        PUSH_FAILED: 'Envoi échoué',
        PAYMENT_FAILED: 'Paiement échoué',
        UNCOLLECTIBLE: 'Passée en perte',
        VOID: 'Annulée',
        held: 'Bloquée',
        overdue: 'En retard',
      },
      HoldReason: {
        LEDGER_SEQUENCE_GAP: 'Des rapports d’usage manquent dans le journal',
        LEDGER_CHAIN_BREAK: 'La chaîne du journal d’usage est rompue',
        LEDGER_COUNTER_MISMATCH:
          'Le compteur d’usage ne correspond pas au journal',
        PROVIDER_ITEM_LIMIT:
          'Plus de lignes que le prestataire de paiement n’en accepte',
      },
      InvoiceLineType: {
        BASE: 'Forfait',
        ADDON: 'Option',
        USAGE: 'Consommation',
        OVERAGE: 'Dépassement',
        DISCOUNT: 'Remise',
        unknown: 'Autre',
      },
      SubscriptionStatus: {
        INCOMPLETE: 'En attente de paiement',
        TRIAL: 'Essai',
        ACTIVE: 'Actif',
        PAST_DUE: 'En retard de paiement',
        CANCELED: 'Annulé',
        cancellationScheduled: 'Annulation en fin de période',
        none: 'Pas d’abonnement',
      },
      CancellationReasons: {
        INCOMPLETE_EXPIRED:
          'Le premier paiement n’est pas arrivé à temps : l’abonnement n’a jamais démarré et l’instance a gardé sa licence.',
        TRIAL_ENDED_WITHOUT_PAYMENT_METHOD:
          'L’essai s’est terminé sans moyen de paiement enregistré : il n’est pas devenu un abonnement payant.',
      },
      LicensePriceSummary: {
        free: 'Gratuit',
        custom: 'Tarif sur mesure',
        unpriced: 'Pas encore de prix',
        usage: 'À l’usage',
        plusUsage: '+ usage',
      },
      SubscriptionActions: {
        Reasons: {
          trial: 'Indisponible pendant un essai',
          cancellationScheduled: 'Réactivez d’abord l’abonnement',
          incomplete:
            'Indisponible tant que le premier paiement n’est pas fait',
        },
      },
      InvoiceKind: {
        ACTIVATION: 'Activation',
        RENEWAL: 'Renouvellement',
        FINAL: 'Finale',
      },
      InvoiceLines: {
        capped: 'Plafonnée',
        cappedExplanation:
          'L’échantillon dépasse ce que la licence accepte. Les rapports au-delà du plafond sont rejetés : l’excédent n’est donc pas facturé.',
        empty: 'Cette facture n’a aucune ligne.',
        Columns: {
          line: 'Ligne',
          servicePeriod: 'Période de service',
          amount: 'Montant',
        },
        Discount: {
          line: 'Ligne {{seq}}',
          percentageOf: '{{value}} de {{base}}',
          amountOff: '{{value}} de remise sur {{base}}',
          application:
            'Facture {{application}} sur {{max}} pour cette utilisation',
          applicationUnbounded:
            'Facture {{application}} pour cette utilisation',
          bearsOn: 'Porte sur {{targets}}',
        },
        Addon: {
          from: 'Provient de l’add-on {{name}}',
          fromRemoved: 'Provient de l’add-on {{name}}, retiré le {{date}}',
          fromUnknown: 'Provient d’un add-on',
          trueUp:
            'Régularisation de la période écoulée : jusqu’à {{max}} détenus, {{billed}} facturés d’avance',
        },
      },
      InvoiceTotals: {
        subtotal: 'Sous-total',
        discounts: 'Remises',
        total: 'Total',
        discounted: 'Après {{amount}} de remises',
      },
      InvoicePreview: {
        bannerTitle: 'Aperçu, pas une facture',
        bannerDescription:
          'Voici ce que serait la facture à une échéance maintenant. Rien n’est enregistré, envoyé ni facturé.',
        resultLabel: 'Aperçu de facture',
        composed: 'Facture de type {{kind}}, composée le {{asOf}}.',
      },
      Fingerprint: {
        empty: 'Aucun rapport d’usage sur cette période.',
        summary_one: 'Rapport {{first}} · {{count}} ligne · Σ {{sum}}',
        summary_other:
          'Rapports {{first}}–{{last}} · {{count}} lignes · Σ {{sum}}',
      },
      HandoffStatus: {
        PENDING: 'En attente de votre ERP',
        ACKNOWLEDGED: 'Acquittée',
        NOT_REQUIRED: 'Non requise',
      },
      Invoices: {
        notIssued: 'Non émise',
        Columns: {
          customer: 'Client',
          invoice: 'Facture',
          period: 'Période de service',
          total: 'Total',
          status: 'Statut',
          due: 'Échéance de paiement',
          provider: 'Fournisseur',
          handoff: 'Transmission',
        },
      },
      MarkPaid: {
        Errors: {
          referenceTooLong: 'La référence est trop longue',
          noteTooLong: 'La note est trop longue',
          paidAtInvalid: 'Saisissez une date et une heure valides',
          paidAtInFuture: 'Le paiement ne peut pas être dans le futur',
        },
      },
      Overage: {
        unlimited: 'Aucune limite',
        limit: 'Limite {{limit}} (+{{percent}} % accepté)',
        reports_one: '{{count}} rapport',
        reports_other: '{{count}} rapports',
        measured: 'Usage {{usage}}, dont {{overage}} au-dessus de la limite',
        limitsLabel: 'Limites appliquées',
      },
      ProviderKind: {
        NOOP: 'Manuel',
        STRIPE: 'Stripe',
      },
      Price: {
        perUnit: 'par {{unit}}',
        Meter: {
          label: 'Droit mesuré',
          none: 'Cette version n’accorde aucun droit qu’un prix puisse mesurer. Accordez un nombre compté ou sommé qui se remet à zéro, puis revenez.',
          stock:
            'Un stock : il ne se remet jamais à zéro, il ne peut donc pas être mesuré.',
          stockHint:
            'Un stock, comme des sièges ou du stockage, se vend comme un add-on avec une quantité, il ne se mesure pas.',
          stockHintLink: 'Voir les add-ons',
          stockHintAddon:
            'Un stock, comme des sièges ou du stockage, ne se mesure pas : facturez-le en forfait avec une quantité.',
          overage:
            'Facture au-delà de {{limit}} {{unit}}/{{period}}, jusqu’à {{cap}}',
          overageInstance:
            'Facture l’usage au-delà de la limite que détient l’instance : sa licence et ses add-ons réunis',
          overageUnknown:
            'Facture l’usage au-delà de l’allocation accordée par la version',
          overageUnreachable:
            'Le dépassement ne peut pas survenir sur cet octroi : sa limite est dure ou illimitée.',
          usageSum: 'Somme, remis à zéro chaque {{period}}',
          usageCount: 'Décompte, remis à zéro chaque {{period}}',
        },
        Models: {
          FLAT_FEE: {
            label: 'Forfait',
            blurb: 'Revient à chaque période, quantité 1.',
          },
          USAGE_BASED: {
            label: 'À l’usage',
            blurb: 'Mesuré dès la première unité, par unité de vente.',
          },
          OVERAGE: {
            label: 'Dépassement',
            blurb:
              'Facture seulement ce qui dépasse l’octroi, jusqu’à son plafond.',
          },
        },
        Timings: {
          ADVANCE: {
            label: 'À l’avance',
            blurb: 'Facture la période qui commence à l’échéance.',
          },
          ARREARS: {
            label: 'À terme échu',
            blurb: 'Facture la période qui se termine à l’échéance.',
          },
        },
        Periods: {
          MONTHLY: 'Mensuel',
          QUARTERLY: 'Trimestriel',
          SEMI_ANNUAL: 'Semestriel',
          ANNUAL: 'Annuel',
        },
        PeriodSuffix: {
          MONTHLY: '/mois',
          QUARTERLY: '/trimestre',
          SEMI_ANNUAL: '/semestre',
          ANNUAL: '/an',
        },
        Status: {
          ACTIVE: 'Actif',
          DEPRECATED: 'Déprécié',
        },
        ResetUnits: {
          HOUR: 'heure',
          DAY: 'jour',
          WEEK: 'semaine',
          MONTH: 'mois',
          YEAR: 'an',
        },
      },
      Reason: {
        description:
          'Obligatoire, {{max}} caractères au plus. Conservé avec votre nom dans le journal d’audit.',
        Errors: {
          required: 'Un motif est obligatoire',
          tooLong: 'Le motif est trop long',
        },
      },
      UsageReports: {
        Columns: {
          report: 'Rapport',
          reportedAt: 'Reçu le',
          resource: 'Ressource',
          behavior: 'Mode',
          value: 'Valeur',
          counter: 'Compteur',
          delta: 'Variation',
          overageDelta: 'Variation du dépassement',
          limit: 'Limite',
          transaction: 'Transaction',
          properties: 'Propriétés',
        },
        Behavior: {
          append: 'Ajout',
          set: 'Remplacement',
        },
        unlimited: 'Sans limite',
        limitChanged: 'Limite modifiée',
        propertiesTitle: 'Propriétés du rapport {{report}}',
        propertiesOpen: 'Afficher les propriétés du rapport {{report}}',
      },
      PeriodFilter: {
        from: 'Du',
        before: 'Avant le',
        periodInvalid: 'La période doit se terminer après son début.',
      },
      InvoiceExport: {
        button: 'Exporter',
        csvLines: 'CSV par ligne de facture',
        csvInvoices: 'CSV par facture',
        ndjson: 'NDJSON, une facture par ligne',
        unapplied_one: 'Ce filtre n’est pas appliqué au fichier : {{filters}}.',
        unapplied_other:
          'Ces filtres ne sont pas appliqués au fichier : {{filters}}.',
      },
      InvoicesCard: {
        title: 'Factures',
        loading: 'Chargement des factures',
        emptyTitle: 'Aucune facture pour le moment',
      },
      DeletionRefusal: {
        title: {
          instance: 'Cette instance ne peut pas être supprimée',
          customer: 'Ce client ne peut pas être supprimé',
          entitlement: 'Ce droit ne peut pas être supprimé',
        },
        description: {
          instance:
            'La facturation dépend encore de cette instance : elle a été conservée. Rien n’a été supprimé.',
          customer:
            'La facturation dépend encore de ce client : il a été conservé. Rien n’a été supprimé.',
          entitlement:
            'Quelque chose accorde ou facture encore ce droit : il a été conservé. Rien n’a été supprimé.',
        },
        subscriptionTitle: 'Abonnement',
        subscriptionLive: 'L’abonnement est toujours en cours.',
        subscriptionEnded:
          'L’abonnement est terminé, mais certaines de ses factures ne sont pas réglées.',
        openSubscription: 'Ouvrir l’abonnement',
        customerLive:
          'L’abonnement d’une de ses instances est toujours en cours.',
        customerNoneLive:
          'Aucun de ses abonnements n’est en cours, mais certaines factures ne sont pas réglées.',
        openInstances: 'Ouvrir le client',
        unsettledTitle_one: '{{count}} facture non réglée',
        unsettledTitle_other: '{{count}} factures non réglées',
        unsettledHint:
          'Réglez-les une à une (payée, annulée ou passée en perte), puis réessayez.',
        referencesTitle: 'Encore utilisé',
        references: {
          licenseGrants_one: 'Accordé par {{count}} version de licence',
          licenseGrants_other: 'Accordé par {{count}} versions de licence',
          licensePrices_one: 'Mesuré par {{count}} prix de licence',
          licensePrices_other: 'Mesuré par {{count}} prix de licence',
          addonPrices_one: 'Mesuré par {{count}} prix d’option',
          addonPrices_other: 'Mesuré par {{count}} prix d’option',
          addonGrants_one: 'Accordé par {{count}} option',
          addonGrants_other: 'Accordé par {{count}} options',
          boostGrants_one: 'Accordé par {{count}} bonus de code promo',
          boostGrants_other: 'Accordé par {{count}} bonus de codes promo',
          combinedEntitlements_one: 'Additionné par {{count}} droit combiné',
          combinedEntitlements_other:
            'Additionné par {{count}} droits combinés',
        },
        removeFirst:
          'Retirez ces références, puis supprimez à nouveau le droit.',
        hideInstead:
          'Un prix ou un bonus de code promo ne peut plus être retiré une fois créé : ce droit ne peut donc plus être supprimé. Pour ne plus l’afficher dans les composants destinés aux clients, désactivez « Visible côté client » sur sa page.',
        openEntitlement: 'Ouvrir le droit',
      },
      VoucherStatus: {
        DRAFT: 'Brouillon',
        ACTIVE: 'Actif',
        EXPIRED: 'Expiré',
        EXHAUSTED: 'Épuisé',
        ARCHIVED: 'Archivé',
      },
      VoucherType: {
        PRICE: 'Remise',
        ENTITLEMENT_BOOST: 'Bonus de droits',
        FLAG_GRANT: 'Activation de fonctionnalité',
        COMPOSITE: 'Lot',
      },
      RedemptionStatus: {
        ACTIVE: 'Active',
        EXPIRED: 'Expirée',
        REVOKED: 'Révoquée',
      },
      Redemptions: {
        title: 'Utilisations',
        loading: 'Chargement des utilisations',
        emptyTitle: 'Aucune utilisation pour l’instant',
        codeHint: 'Code se terminant par {{hint}}',
        from: 'Depuis le {{date}}',
        applications: '{{count}}/{{max}} factures',
        applicationsUnbounded_one: '{{count}} facture jusqu’ici',
        applicationsUnbounded_other: '{{count}} factures jusqu’ici',
        revokedBecause: 'Révoquée : {{reason}}',
        revoke: 'Révoquer {{name}}',
        Columns: {
          instance: 'Instance',
          voucher: 'Code promo',
          redeemed: 'Utilisée le',
          window: 'S’applique',
          applications: 'Factures',
          status: 'Statut',
        },
        Revoke: {
          title: 'Révoquer {{name}} sur {{instance}}',
          description:
            'Un bonus cesse de s’appliquer immédiatement et une remise ne s’applique plus à aucune facture à venir. Les factures déjà émises ne changent pas, et le code promo continue de compter cette utilisation.',
          reason: 'Motif',
          confirm: 'Révoquer',
          success: '{{name}} révoqué',
        },
      },
      Voucher: {
        Offer: {
          price: '{{discount}} de remise sur {{target}}, {{duration}}',
          boost: '{{changes}}, {{duration}}',
          Target: {
            LICENSE_BASE: 'le prix de base',
            ADDONS: 'les add-ons',
            BOTH: 'le prix de base et les add-ons',
            SELECTED_PRICES_one: 'le prix sélectionné',
            SELECTED_PRICES_other: 'les {{count}} prix sélectionnés',
          },
          PriceDuration: {
            ONE_TIME: 'sur une seule facture',
            REPEATING_one: 'sur la prochaine facture',
            REPEATING_other: 'sur les {{count}} prochaines factures',
            FOREVER: 'sur toutes les factures',
          },
          BoostDuration: {
            ONE_TIME: 'pendant une période de facturation',
            REPEATING_one: 'pendant {{count}} période de facturation',
            REPEATING_other: 'pendant {{count}} périodes de facturation',
            FOREVER: 'sans limite de durée',
          },
          Change: {
            SET: '{{entitlement}} fixé à {{value}}',
            ADD: '{{entitlement}} + {{value}}',
            MULTIPLY: '{{entitlement}} × {{value}}',
            UNLIMITED: '{{entitlement}} illimité',
          },
        },
      },
    },
    AuditTrail: {
      licenseChangeReasons: {
        BILLING_FALLBACK:
          'Passée sur la licence de repli : son abonnement a pris fin, par une annulation ou un essai terminé sans moyen de paiement.',
      },
      events: {
        ADDON_ARCHIVED: "Version d'add-on archivée",
        ADDON_CREATED: 'Add-on créé',
        ADDON_DELETED: 'Add-on supprimé',
        ADDON_ENTITLEMENT_ASSIGNED: 'Droit attribué à un add-on',
        ADDON_ENTITLEMENT_UNASSIGNED: "Droit retiré d'un add-on",
        ADDON_ENTITLEMENT_UPDATED: 'Droit modifié sur un add-on',
        ADDON_PRICE_CREATED: "Prix d'add-on ajouté",
        ADDON_PRICE_DEPRECATED: "Prix d'add-on déprécié",
        ADDON_PUBLISHED: "Version d'add-on publiée",
        ADDON_UNARCHIVED: "Version d'add-on désarchivée",
        ADDON_UPDATED: 'Add-on mis à jour',
        BILLING_PROVIDER_CONNECTED: 'Fournisseur de paiement connecté',
        BILLING_PROVIDER_CONNECTION_LOST:
          'Connexion au fournisseur de paiement perdue',
        BILLING_PROVIDER_DISCONNECTED: 'Fournisseur de paiement déconnecté',
        BILLING_PROVIDER_SYNC_FAILED:
          'Échec de synchronisation du fournisseur de paiement',
        CHECKOUT_SESSION_ABANDONED: 'Checkout abandonné',
        CHECKOUT_SESSION_COMPLETED: 'Checkout terminé',
        CHECKOUT_SESSION_STARTED: 'Checkout commencé',
        MODEL_CREATED: 'Modèle créé',
        MODEL_UPDATED: 'Modèle modifié',
        MODEL_DELETED: 'Modèle supprimé',
        LICENSE_CONVERSION_RULE_CREATED: 'Règle de conversion créée',
        LICENSE_CONVERSION_RULE_UPDATED: 'Règle de conversion modifiée',
        LICENSE_CONVERSION_RULE_ARCHIVED: 'Règle de conversion archivée',
        INSTANCE_ENTITLEMENT_MAXIMUM_EXCEEDED: 'Maximum autorisé dépassé',
        INSTANCE_AI_MODEL_USAGE_UNAUTHORIZED: 'Usage de modèle IA non autorisé',

        COMPONENT_CREATED: 'Component ajouté',
        COMPONENT_DELETED: 'Component supprimé',
        COMPONENT_UPDATED: 'Component mis à jour',
        CUSTOMER_CREATED: 'Client créé',
        CUSTOMER_CREATION_REJECTED: 'Création de client refusée',
        CUSTOMER_DELETED: 'Client supprimé',
        CUSTOMER_PAYMENT_METHOD_ATTACHED: 'Moyen de paiement ajouté',
        CUSTOMER_PAYMENT_METHOD_DETACHED: 'Moyen de paiement retiré',
        CUSTOMER_PAYMENT_METHOD_EXPIRING: 'Moyen de paiement bientôt expiré',
        CUSTOMER_UPDATED: 'Client mis à jour',
        DEPLOYMENT_ZONE_CREATED: 'Zone de déploiement créée',
        DEPLOYMENT_ZONE_DELETED: 'Zone de déploiement supprimée',
        DEPLOYMENT_ZONE_UPDATED: 'Zone de déploiement mise à jour',
        ENTITLEMENT_CREATED: 'Droit créé',
        ENTITLEMENT_DELETED: 'Droit supprimé',
        ENTITLEMENT_GROUP_CREATED: 'Groupe de droits créé',
        ENTITLEMENT_GROUP_DELETED: 'Groupe de droits supprimé',
        ENTITLEMENT_GROUP_UPDATED: 'Groupe de droits mis à jour',
        ENTITLEMENT_UPDATED: 'Droit mis à jour',
        ENTITLEMENT_USAGE_REPORT_ACCEPTED: 'Usage rapporté',
        ENTITLEMENT_USAGE_REPORT_REJECTED: 'Usage rejeté',
        ENTITLEMENT_VALUE_GET: 'Lecture de droit',
        FEATURE_CARRIED_CHANGED:
          'Lieux de livraison de la fonctionnalité modifiés',
        FEATURE_CREATED: 'Fonctionnalité créée',
        FEATURE_DELETED: 'Fonctionnalité supprimée',
        FEATURE_FLAG_CREATED: 'Feature flag créé',
        FEATURE_FLAG_DELETED: 'Feature flag supprimé',
        FEATURE_FLAG_EVALUATED: 'Feature flag évalué',
        FEATURE_FLAG_UPDATED: 'Feature flag mis à jour',
        FEATURE_LINKED_ENTITLEMENTS_CHANGED:
          'Droits liés à la fonctionnalité modifiés',
        FEATURE_LINKED_FLAGS_CHANGED:
          'Feature flags liés à la fonctionnalité modifiés',
        FEATURE_STAGE_CHANGED: 'Étape de la fonctionnalité modifiée',
        FEATURE_TARGET_CHANGED: 'Cible de la fonctionnalité modifiée',
        FEATURE_UPDATED: 'Fonctionnalité mise à jour',
        INSTANCE_ADDON_ADDED: 'Add-on ajouté à une instance',
        INSTANCE_ADDON_QUANTITY_CHANGED: "Quantité d'add-on modifiée",
        INSTANCE_ADDON_REMOVED: "Add-on retiré d'une instance",
        INSTANCE_BILLING_CANCELED: 'Abonnement résilié',
        INSTANCE_BILLING_CANCELLATION_REVERTED:
          "Résiliation de l'abonnement annulée",
        INSTANCE_BILLING_CANCELLATION_SCHEDULED:
          "Résiliation de l'abonnement programmée",
        INSTANCE_BILLING_PLAN_CHANGED: "Plan de l'abonnement modifié",
        INSTANCE_BILLING_PLAN_CHANGE_CANCELED: 'Changement de plan annulé',
        INSTANCE_BILLING_PLAN_CHANGE_SCHEDULED: 'Changement de plan programmé',
        INSTANCE_BILLING_PROVIDER_CHANGED:
          "Fournisseur de paiement de l'abonnement modifié",
        INSTANCE_BILLING_STARTED: 'Abonnement démarré',
        INSTANCE_BILLING_TRIAL_WILL_END: 'Fin d’essai proche',
        INSTANCE_BILLING_STATUS_CHANGED: "Statut de l'abonnement modifié",
        INSTANCE_CREATED: 'Instance créée',
        INSTANCE_DELETED: 'Instance supprimée',
        INSTANCE_DEPLOYED: 'Instance déployée',
        INSTANCE_ENTITLEMENT_CAP_EXCEEDED: 'Plafond du droit dépassé',
        INSTANCE_ENTITLEMENT_EXCEPTION_CREATED: 'Exception de droit créée',
        INSTANCE_ENTITLEMENT_EXCEPTION_EXPIRED: 'Exception de droit expirée',
        INSTANCE_ENTITLEMENT_EXCEPTION_REVOKED: 'Exception de droit révoquée',
        INSTANCE_ENTITLEMENT_RESOURCE_DELETED: "Ressource d'un droit supprimée",
        INSTANCE_ENTITLEMENT_USAGE_PERIOD_ROLLED_OVER:
          "Nouvelle période d'usage",
        INSTANCE_ENTITLEMENT_USAGE_REACHED: 'Droit entièrement consommé',
        INSTANCE_ENTITLEMENT_USAGE_WARNING_THRESHOLD_REACHED:
          'Droit proche du seuil',
        INSTANCE_INVOICE_HANDOFF_ACKNOWLEDGED:
          'Transmission de facture confirmée',
        INSTANCE_INVOICE_HELD: 'Facture retenue',
        INSTANCE_INVOICE_ISSUED: 'Facture émise',
        INSTANCE_INVOICE_MARKED_UNCOLLECTIBLE: 'Facture déclarée irrécouvrable',
        INSTANCE_INVOICE_PAID: 'Facture payée',
        INSTANCE_INVOICE_PAYMENT_FAILED: 'Échec du paiement de la facture',
        INSTANCE_INVOICE_PUSHED: 'Facture envoyée au fournisseur de paiement',
        INSTANCE_INVOICE_PUSH_FAILED:
          "Échec de l'envoi de la facture au fournisseur de paiement",
        INSTANCE_INVOICE_RECONCILIATION_MISMATCH:
          'Montants de la facture différents chez le fournisseur de paiement',
        INSTANCE_INVOICE_RELEASED: 'Facture retenue libérée',
        INSTANCE_INVOICE_VOIDED: 'Facture annulée',
        INSTANCE_LIFECYCLE_STAGE_CHANGED: "Cycle de vie de l'instance modifié",
        INSTANCE_MIGRATED: 'Instance migrée',
        INSTANCE_STATUS_CHANGED: "Statut de l'instance modifié",
        INSTANCE_UPDATED: 'Instance mise à jour',
        INSTANCE_VOUCHER_EXPIRED: "Utilisation d'un code promo expirée",
        INSTANCE_VOUCHER_REDEEMED: 'Code promo utilisé',
        INSTANCE_VOUCHER_REVOKED: "Utilisation d'un code promo révoquée",
        LICENSE_ARCHIVED: 'Version de licence archivée',
        LICENSE_CREATED: 'Licence créée',
        LICENSE_DELETED: 'Licence supprimée',
        LICENSE_ENTITLEMENT_ASSIGNED: 'Droit attribué à une licence',
        LICENSE_ENTITLEMENT_UNASSIGNED: "Droit retiré d'une licence",
        LICENSE_ENTITLEMENT_UPDATED: 'Droit modifié sur une licence',
        LICENSE_FAMILY_CREATED: 'Famille de licences créée',
        LICENSE_FAMILY_DELETED: 'Famille de licences supprimée',
        LICENSE_FAMILY_UPDATED: 'Famille de licences mise à jour',
        LICENSE_PRICE_CREATED: 'Prix de licence ajouté',
        LICENSE_PRICE_DEPRECATED: 'Prix de licence déprécié',
        LICENSE_PRICE_UPDATED: 'Prix de licence mis à jour',
        LICENSE_PUBLISHED: 'Version de licence publiée',
        LICENSE_UNARCHIVED: 'Version de licence désarchivée',
        LICENSE_UPDATED: 'Licence mise à jour',
        METADATA_FIELD_ARCHIVED: 'Champ de métadonnées archivé',
        METADATA_FIELD_CREATED: 'Champ de métadonnées créé',
        METADATA_FIELD_REORDERED: 'Champs de métadonnées réordonnés',
        METADATA_FIELD_UNARCHIVED: 'Champ de métadonnées désarchivé',
        METADATA_FIELD_UPDATED: 'Champ de métadonnées mis à jour',
        PUBLISHABLE_KEY_CREATED: 'Clé publiable créée',
        PUBLISHABLE_KEY_REVOKED: 'Clé publiable révoquée',
        RELEASE_CREATED: 'Release publiée',
        RELEASE_DELETED: 'Release supprimée',
        RELEASE_DEPLOYED: 'Release déployée sur une zone',
        SYSTEM_ORGANIZATION_TOKEN_ISSUED: "Token d'organisation émis",
        VOUCHER_ARCHIVED: 'Code promo archivé',
        VOUCHER_CREATED: 'Code promo créé',
        VOUCHER_DELETED: 'Code promo supprimé',
        VOUCHER_EXHAUSTED: 'Code promo épuisé',
        VOUCHER_EXPIRED: 'Code promo expiré',
        VOUCHER_PUBLISHED: 'Code promo publié',
        VOUCHER_UPDATED: 'Code promo mis à jour',
      },
    },
    EntitlementUsage: {
      warning: 'Seuil d’avertissement {{percent}} %',
      outlook: {
        reached: 'Limite déjà atteinte',
        over: 'Limite déjà dépassée de {{amount}} {{unit}}',
        ceilingReached: 'Plafond toléré déjà atteint',
        ceilingOver: 'Plafond toléré déjà dépassé de {{amount}} {{unit}}',
        grantOn_zero:
          'Au rythme actuel, la limite sera atteinte le {{date}}, moins d’un jour avant la remise à zéro',
        grantOn_one:
          'Au rythme actuel, la limite sera atteinte le {{date}}, {{count}} jour avant la remise à zéro',
        grantOn_other:
          'Au rythme actuel, la limite sera atteinte le {{date}}, {{count}} jours avant la remise à zéro',
        grantAfterReset:
          'Au rythme actuel, la remise à zéro arrivera avant que la limite soit atteinte',
        ceilingOn_zero:
          'Au rythme actuel, le plafond toléré sera atteint le {{date}}, moins d’un jour avant la remise à zéro',
        ceilingOn_one:
          'Au rythme actuel, le plafond toléré sera atteint le {{date}}, {{count}} jour avant la remise à zéro',
        ceilingOn_other:
          'Au rythme actuel, le plafond toléré sera atteint le {{date}}, {{count}} jours avant la remise à zéro',
        ceilingAfterReset:
          'Au rythme actuel, la remise à zéro arrivera avant le plafond toléré',
        thenCeilingOn: 'Le plafond toléré serait atteint le {{date}}.',
        thenCeilingAfterReset:
          'Le plafond toléré ne serait pas atteint avant la remise à zéro.',
        lifetime:
          'Pas de projection : ce compteur n’a pas de fenêtre, il ne se remet jamais à zéro.',
        short: {
          grantOn: 'Limite le {{date}}',
          ceilingOn: 'Plafond le {{date}}',
          afterReset: 'Tient jusqu’à la remise à zéro',
        },
      },
      status: {
        healthy: 'Sain',
        watch: 'À surveiller',
        nearLimit: 'Proche de la limite',
        inAllowance: 'Dépassement toléré',
        atLimit: 'Limite atteinte',
        overLimit: 'Au-delà de la limite',
        unlimited: 'Illimité',
      },
    },
    FeatureCatalog: {
      stage: {
        PLANNED: 'Planifiée',
        ALPHA: 'Alpha',
        BETA: 'Bêta',
        GA: 'Disponible',
        DEPRECATED: 'Dépréciée',
        ARCHIVED: 'Archivée',
      },
      target: {
        none: 'Sans cible',
      },
      roles: {
        none: 'Aucun',
        GATING: 'Contrôle d’accès',
        ROLLOUT: 'Déploiement progressif',
        AB_TEST: 'Test A/B',
        KILL_SWITCH: 'Coupe-circuit',
      },
      roleField: {
        label: 'Rôle',
        edit: 'Modifier le rôle de {{name}}',
      },
      linkRefusals: {
        flagLinkedElsewhere:
          'Ce flag sert déjà la fonctionnalité « {{name}} ».',
        flagLinkedElsewhereUnnamed:
          'Ce flag sert déjà une autre fonctionnalité.',
        featureGone: 'Cette fonctionnalité n’existe plus.',
        featureGoneNamed: 'La fonctionnalité « {{name}} » n’existe plus.',
        flagGone: 'Ce flag n’existe plus.',
        entitlementGone: 'Ce droit n’existe plus.',
        releaseGone: 'Cette release n’existe plus.',
        flagNotLinked: 'Ce flag n’est plus lié à cette fonctionnalité.',
        flagNotLinkedNamed:
          'Ce flag n’est plus lié à la fonctionnalité « {{name}} ».',
        entitlementNotLinked: 'Ce droit n’est plus lié à cette fonctionnalité.',
        entitlementNotLinkedNamed:
          'Ce droit n’est plus lié à la fonctionnalité « {{name}} ».',
        releaseNotLinked:
          'Cette release n’est plus liée à cette fonctionnalité.',
        releaseNotLinkedNamed:
          'Cette release n’est plus liée à la fonctionnalité « {{name}} ».',
        entitlementCombined:
          'Ce droit est combiné : il n’est jamais accordé, liez les droits qu’il additionne.',
        invalidRole: 'Une fonctionnalité ne peut pas donner ce rôle à un flag.',
      },
      linkToFeature: {
        title: 'Lier à une fonctionnalité',
        submit: 'Lier',
        needsInput: 'Choisissez une fonctionnalité à lier.',
        readFailed: 'Les fonctionnalités n’ont pas pu être lues',
        noFeature: 'Votre organisation n’a pas encore de fonctionnalité.',
        allArchived:
          'Toutes les fonctionnalités sont archivées, et une fonctionnalité archivée n’est pas proposée.',
        searchPlaceholder: 'Rechercher par nom',
        Labels: {
          feature: 'Fonctionnalité',
        },
        Placeholders: {
          feature: 'Choisir une fonctionnalité',
        },
        Errors: {
          featureRequired: 'Choisissez une fonctionnalité.',
        },
      },
      linked: {
        loading: 'Chargement des fonctionnalités liées',
        problem: 'Les fonctionnalités liées n’ont pas pu être lues',
        more_one: 'Afficher {{count}} autre fonctionnalité',
        more_other: 'Afficher {{count}} autres fonctionnalités',
      },
      periodUnit: {
        year: 'Année',
        half: 'Semestre',
        quarter: 'Trimestre',
        month: 'Mois',
      },
      period: {
        half: 'S{{index}} {{year}}',
        quarter: 'T{{index}} {{year}}',
      },
      periodIndex: {
        half: 'S{{index}}',
        quarter: 'T{{index}}',
      },
    },
    InstanceStanding: {
      standing: {
        atLimit: 'À la limite',
        watch: 'À surveiller',
        healthy: 'Saine',
        silent: 'Silencieuse',
      },
    },
    InstanceSignals: {
      days: {
        in_zero: 'aujourd’hui',
        in_one: 'dans {{count}} jour',
        in_other: 'dans {{count}} jours',
        over_zero: 'échu aujourd’hui',
        over_one: 'échu depuis {{count}} jour',
        over_other: 'échu depuis {{count}} jours',
      },
      term: { open: 'Sans date de fin' },
      nextDue: {
        renewal: 'Renouvellement',
        cancellation: 'Fin de l’abonnement',
        pastDue: 'Impayé depuis le {{date}}',
        pastDueUndated: 'Impayé',
      },
      signals: {
        expired_one: 'Terme échu',
        expired_other: 'Termes échus',
        soon_one: 'Terme proche',
        soon_other: 'Termes proches',
        soonHelper: 'Sous 30 jours',
        trial_one: 'Essai en cours',
        trial_other: 'Essais en cours',
        pastDue_one: 'Impayé',
        pastDue_other: 'Impayés',
        atLimit_one: 'À la limite',
        atLimit_other: 'À la limite',
        watch_one: 'À surveiller',
        watch_other: 'À surveiller',
        silent_one: 'Silencieuse',
        silent_other: 'Silencieuses',
      },
      activity: {
        report: 'Relevé',
        read: 'Lecture',
        noneSame: 'Ni relevé accepté ni lecture depuis le {{date}}',
        noneApart:
          'Ni relevé accepté depuis le {{usage}}, ni lecture depuis le {{audit}}',
      },
      period: {
        label: 'Période lue pour la situation',
        '7d': '7 jours',
        '30d': '30 jours',
        '90d': '90 jours',
        last_one: 'Relevés et lectures sur le dernier jour',
        last_other: 'Relevés et lectures sur les {{count}} derniers jours',
        read: {
          full: 'Relevés et lectures lus depuis le {{from}}',
          usageShort:
            'Lectures et refus lus depuis le {{from}} ; relevés depuis le {{usage}} seulement : l’historique d’usage n’est pas conservé au-delà.',
          auditShort:
            'Relevés lus depuis le {{from}} ; lectures et refus depuis le {{audit}} seulement : la piste d’audit n’est pas conservée au-delà.',
          both: 'Relevés depuis le {{usage}} seulement : l’historique d’usage n’est pas conservé au-delà ; lectures et refus depuis le {{audit}} seulement : la piste d’audit n’est pas conservée au-delà.',
        },
      },
      meter: {
        none: 'Aucun droit mesuré',
        of: '{{used}} sur {{max}}',
        unlimited: '{{used}} · illimité',
        line: '{{name}} : {{reading}}',
        limit: 'Limite atteinte',
        warning: 'Seuil d’alerte dépassé',
      },
    },
    Targeting: {
      rule: 'Règle',
      variant: 'Variante',
      Types: {
        basic: 'Ciblage simple',
        rolloutDate: 'Rollout par date',
        rolloutPercentage: 'Rollout par pourcentage',
      },
      List: {
        title: 'Règles de ciblage',
        description:
          "Définissez les conditions d'évaluation du feature flag. L'ordre compte !",
        addButton: 'Ajouter une règle',
        addFirstButton: 'Ajouter une première règle',
        emptyState:
          "Aucune règle de ciblage pour l'instant. Cliquez sur le bouton ci-dessus pour ajouter votre première règle.",
        noVariantsWarning:
          "Veuillez définir des variantes à l'étape 2 avant d'ajouter des règles de ciblage.",
        deleteConfirmTitle: 'Supprimer la règle de ciblage ?',
        deleteConfirmDescription:
          'Cette action est irréversible. La règle de ciblage sera définitivement supprimée.',
      },
      Dialog: {
        titleCreate: 'Créer une règle de ciblage',
        titleEdit: 'Modifier la règle de ciblage',
        description:
          'Configurez les conditions de ciblage avec des expressions CEL',
        selectType: 'Type de ciblage',
        basicDescription:
          "Règle simple qui renvoie une seule variante quand l'expression CEL est vraie",
        rolloutDateDescription:
          'Déploiement progressif dans le temps avec dates de début et de fin',
        rolloutPercentageDescription:
          'A/B testing avec distribution en pourcentage entre les variantes',
      },
      BasicForm: {
        name: 'Nom',
        namePlaceholder: 'Clients Enterprise',
        rule: 'Expression CEL',
        rulePlaceholder:
          "__kaiten.license.familySlug == 'scale' && __kaiten.deploymentZone.type == 'production'",
        ruleDescription:
          "Expression CEL à évaluer (ex. __kaiten.deploymentZone.type == 'production')",
        variant: 'Variante',
        variantPlaceholder: 'Sélectionner une variante',
      },
      RolloutDateForm: {
        name: 'Nom',
        namePlaceholder: 'Rollout progressif EU',
        rule: 'Expression CEL',
        rulePlaceholder: "__kaiten.deploymentZone.type == 'production'",
        ruleDescription:
          "Expression CEL à évaluer (ex. __kaiten.deploymentZone.type == 'production')",
        startConfiguration: 'Configuration de début',
        endConfiguration: 'Configuration de fin',
        startDate: 'Date de début',
        startPercentage: 'Pourcentage de début',
        startVariant: 'Variante de début',
        endDate: 'Date de fin',
        endPercentage: 'Pourcentage de fin',
        endVariant: 'Variante de fin',
        variantPlaceholder: 'Sélectionner une variante',
      },
      RolloutPercentageForm: {
        name: 'Nom',
        namePlaceholder: 'A/B test Premium',
        rule: 'Expression CEL',
        rulePlaceholder: "__kaiten.license.familySlug == 'scale'",
        ruleDescription:
          'Expression CEL déterminant les utilisateurs éligibles',
        distribution: 'Distribution en pourcentage',
        addVariant: 'Ajouter une variante',
        noVariants:
          'Aucune variante dans la distribution. Cliquez sur « Ajouter une variante » pour commencer.',
        total: 'Total',
        distributionError: 'Le total des pourcentages doit être égal à 100 %',
        equalDistribution: 'Répartir équitablement entre toutes les variantes',
      },
      Errors: {
        distributionSum:
          'La somme des pourcentages de distribution doit être 100',
        nameRequired: 'Le nom est requis',
        ruleRequired: 'La règle CEL est requise',
        invalidCel: 'Expression CEL invalide',
        variantRequired: 'La variante est requise',
        startDateRequired: 'La date de début est requise',
        startVariantRequired: 'La variante de début est requise',
        endDateRequired: 'La date de fin est requise',
        endVariantRequired: 'La variante de fin est requise',
        percentageRequired: 'Le pourcentage est requis',
        percentageInvalid: 'Doit être un nombre valide',
        percentageMin: 'Le pourcentage doit être au moins 0',
        percentageMax: 'Le pourcentage doit être au plus 100',
      },
      Editor: {
        test: 'Tester',
        testDisabledHint: 'Ecrivez une regle pour la tester',
        testTitle: 'Tester cette règle',
        testDescription:
          "Exécute la règle exactement comme une évaluation le ferait, contre le contexte ci-dessous. Rien n'est enregistré.",
        testInstance: 'Instance',
        testInstancePlaceholder: 'Sélectionner une instance (optionnel)',
        testInstanceNone: 'Aucune instance',
        testTargetingKey: 'Clé de ciblage',
        testTargetingKeyPlaceholder: 'slug client, id utilisateur…',
        testContext: 'Contexte additionnel (JSON)',
        testContextPlaceholder: '{ "user": { "cohort": "beta" } }',
        testContextInvalid: "Ce n'est pas du JSON valide",
        testRun: 'Exécuter la règle',
        testRunFailed: "La règle n'a pas pu être exécutée",
        testMatched: 'A matché',
        testNotMatched: "N'a pas matché",
        testInvalidRule:
          "La règle contient des erreurs et n'a pas été exécutée",
        testEvaluationError:
          "La règle n'a pas pu être évaluée — en production, elle ne matcherait simplement pas",
        testFacts: 'Ce que le serveur a vu (__kaiten)',
      },
    },
    Variants: {
      List: {
        title: 'Variantes',
        description: 'Définissez les valeurs possibles de ce feature flag',
        addButton: 'Ajouter une variante',
        addFirstButton: 'Ajouter une première variante',
        emptyState:
          "Aucune variante pour l'instant. Cliquez sur le bouton ci-dessus pour ajouter votre première variante.",
        duplicateWarning:
          'Noms de variantes en double détectés ! Chaque variante doit avoir un nom unique.',
        lockedVariantTooltip:
          'Cette variante système ne peut pas être supprimée.',
        deleteConfirmTitle: 'Supprimer la variante ?',
        deleteConfirmDescription:
          'Cette action est irréversible. La variante sera définitivement supprimée.',
      },
      Form: {
        name: 'Nom',
        namePlaceholder: 'nom_de_variante',
        description: 'Description',
        descriptionPlaceholder: 'Une courte description de cette variante',
        value: 'Valeur',
        valuePlaceholder: 'Saisir une valeur',
        valueDescription: {
          string: 'Valeur texte',
          number: 'Valeur numérique',
          object: 'Objet JSON',
        },
        Errors: {
          nameRequired: 'Le nom de la variante est requis',
          valueRequired: 'La valeur est requise',
          valueInvalidNumber: 'La valeur doit être un nombre valide',
          valueInvalidJSON: 'La valeur doit être un JSON valide',
        },
      },
    },
    Releases: {
      Table: {
        Columns: {
          name: 'Nom',
          version: 'Version',
          type: 'Type',
          description: 'Description',
          features: 'Features',
          deploymentZones: 'Zones de déploiement',
          currentRelease: 'Release courante',
          createdAt: 'Créé',
          updatedAt: 'Mis à jour',
          status: 'Statut',
          components: 'Components',
          instances: 'Instances',
          component: 'Component',
          releases: 'Releases',
          release: 'Release',
          deploymentZone: 'Zone de déploiement',
          zoneType: 'Type de zone',
          deployedAt: 'Déployé le',
          deployedBy: 'Déployé par',
          metadata: 'Métadonnées',
          extraMetadata: 'Métadonnées hors schema',
        },
        notDeployed: 'Non déployé',
      },
      Stats: {
        totalReleases: 'Total des releases',
        deployed: 'Déployées',
        inStaging: 'En staging',
        superseded: 'Remplacées',
        planned: 'Planifiées',
        totalComponents: 'Total des components',
        active: 'Actifs',
        deprecated: 'Dépréciés',
        totalZones: 'Total des zones',
        productionZones: 'Zones de production',
        totalInstances: 'Total des instances',
        totalDeployments: 'Total des déploiements',
        production: 'Production',
        staging: 'Staging',
        development: 'Développement',
      },
      Form: {
        name: 'Nom',
        version: 'Version',
        type: 'Type',
        description: 'Description',
        descriptionPlaceholder: 'Décrivez cette release...',
        zoneDescriptionPlaceholder: 'Décrivez cette zone de déploiement...',
        slug: 'Slug',
        slugDescription: 'Généré automatiquement — modifiable.',
        zoneSlugPlaceholder: 'production-eu',
        releaseSlugPlaceholder: 'v1-0-0',
        features: 'Features (JSON)',
        featuresHelp: 'Métadonnées au format objet JSON',
        invalidJson: 'Format JSON invalide',
        selectType: 'Choisir ou saisir un type',
        searchType: 'Rechercher ou créer un type',
        typeDescription:
          'Tout type autre que staging ou development compte comme de la production.',
        selectRelease: 'Sélectionner une release',
        selectReleasePlaceholder: 'Choisir une release...',
        deployRelease: 'Déployer la release',
        createRelease: 'Créer une release',
        editRelease: 'Modifier la release',
        SubmitBlockers: {
          title:
            'Vous devez encore corriger les points suivants avant de soumettre :',
          stepTitle: 'Complétez cette étape avant de continuer :',
          submissionInProgress: 'La soumission est déjà en cours.',
          validationInProgress: 'La validation est encore en cours.',
          noChanges: 'Remplissez le formulaire avant de créer la release.',
          creationModeRequired: 'Choisissez comment créer la release.',
          previousReleaseRequired: 'Sélectionnez une release de base.',
          versionRequired: 'La version est requise.',
          reviewForm: 'Vérifiez les champs en surbrillance avant de soumettre.',
        },
        createZone: 'Créer une zone de déploiement',
        deployToZone: 'Déployer une release sur {{zone}}',
        deployVersion: 'Déployer {{version}}',
        deployVersionDescription:
          'Choisissez la zone de déploiement où elle doit tourner.',
        selectZone: 'Zone de déploiement',
        selectZonePlaceholder: 'Choisir une zone de déploiement...',
        zoneAlreadyRuns: 'Cette zone fait déjà tourner {{version}}.',
        noMetadataFieldsTitle: 'Aucun champ de métadonnées déclaré',
        noMetadataFieldsDescription:
          'Déclarez des champs de métadonnées de zone dans les réglages pour les saisir ici, ou modifiez le JSON brut.',
        configureMetadataFields: 'Configurer les champs de métadonnées',
        editAsJson: 'Modifier en JSON',
        metadata: 'Métadonnées',
        metadataHelp: 'Métadonnées au format objet JSON',
        extraMetadataTitle: 'Métadonnées stockées hors schema',
        extraMetadataHint:
          'Ces clés ne sont pas couvertes par un schema actif. Les clés archivées sont préservées à la sauvegarde ; les clés inconnues seront supprimées pour respecter le schema strict.',
      },
      Types: {
        production: 'Production',
        staging: 'Staging',
        development: 'Développement',
      },
      Status: {
        deployed: 'Déployée',
        staging: 'En staging',
        superseded: 'Remplacée',
        planned: 'Planifiée',
      },
      Actions: {
        deploy: 'Déployer',
        delete: 'Supprimer',
      },
      Success: {
        releaseCreated: 'Release créée avec succès',
        releaseUpdated: 'Release mise à jour avec succès',
        releaseDeleted: 'Release supprimée avec succès',
        releaseDeployed: 'Release déployée avec succès',
        zoneCreated: 'Zone de déploiement créée avec succès',
        zoneDeleted: 'Zone de déploiement supprimée avec succès',
      },
      deleteError: 'Échec de la suppression de la release',
      alreadyDeletedError: 'La release {{version}} a déjà été supprimée.',
      deleteDeployedError:
        'La release {{version}} a été déployée sur une zone : elle ne peut pas être supprimée.',
      deleteZoneError: 'Échec de la suppression de la zone de déploiement',
      Metadata: {
        title: 'Configuration des métadonnées',
        description:
          'Configuration JSON des métadonnées pour cette zone de déploiement. Cliquez pour voir tous les détails.',
      },
      ExtraMetadata: {
        title: 'Métadonnées hors schema',
        description:
          'Valeurs stockées sur cette zone qui ne sont couvertes par aucun schema de metadata field actif.',
      },
      Dialogs: {
        releaseHistoryTitle: 'Historique des releases',
      },
    },
    DemoSandbox: {
      Banner: {
        warning:
          'Ceci est un environnement de démonstration / bac à sable — les données peuvent être réinitialisées à tout moment.',
        seedButton: 'Générer les données de démonstration',
        seedingProgress: 'Génération des données de démonstration…',
        manageLink: 'Gérer les données de démonstration dans les paramètres',
      },
      Toasts: {
        seedStarted: 'La génération des données de démonstration a démarré.',
        resetStarted:
          'La réinitialisation des données de démonstration a démarré.',
        alreadyRunning:
          'Une génération ou réinitialisation des données de démonstration est déjà en cours.',
      },
    },
  },
} as const;
