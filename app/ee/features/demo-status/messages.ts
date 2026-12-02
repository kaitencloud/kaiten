import i18n from '@/lib/i18n/config';

export const DEMO_STATUS_NAMESPACE = 'cloudDemoStatus';

const en = {
  title: 'Demo run status',
  selectOrganization: 'Select an organization to view demo status.',
  denied: 'You do not have access to this demo status.',
  unavailable: 'Demo status is temporarily unavailable.',
  loading: 'Checking demo status…',
  notSandbox: 'Demo status is not enabled for this organization.',
  running: 'A demo data run is in progress.',
  seeded: 'Demo data is ready.',
  notSeeded: 'No demo data run has completed.',
};

const fr: typeof en = {
  title: 'État des données de démonstration',
  selectOrganization: 'Sélectionnez une organisation pour consulter cet état.',
  denied: 'Vous n’avez pas accès à cet état.',
  unavailable: 'L’état des données de démonstration est temporairement indisponible.',
  loading: 'Vérification de l’état…',
  notSandbox: 'Cet état n’est pas disponible pour cette organisation.',
  running: 'Une opération sur les données de démonstration est en cours.',
  seeded: 'Les données de démonstration sont prêtes.',
  notSeeded: 'Aucune opération sur les données de démonstration n’est terminée.',
};

i18n.addResourceBundle('en', DEMO_STATUS_NAMESPACE, en);
i18n.addResourceBundle('fr', DEMO_STATUS_NAMESPACE, fr);
