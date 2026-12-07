// Lien personnel de réadhésion : /renouveler/<id de la fiche Adhérents>
// Lit les fiches du guide et redirige vers le formulaire Tally pré-rempli.
// Voir lib/liens.js (identifiant secret, anciens liens acceptés jusqu'à fin février 2027
// mais sans données privées).

import { lireBase } from '../../lib/notion';
import { resoudreLien } from '../../lib/liens';

const TALLY_FORM = 'https://tally.so/r/zxpZ4M';

const SITUATION_RENOUVELLEMENT = "Je renouvelle mon adhésion (j'étais adhérent·e en 2026)";

// Libellés Notion -> libellés Tally quand ils diffèrent
const MUSEES_TALLY = {
  'Musée des Beaux-arts': 'Musée des Beaux-arts (Lyon)',
  'Musée Gallo-Romain (Saint Romain en Gal)': 'Musée Gallo-Romain (Saint-Romain-en-Gal)',
  'Musée Champollion (Vif Isère)': 'Musée Champollion (Vif)',
};

// "Coordonnées masquées" (Notion) -> cases "coordonnées affichées" (Tally)
const COORDS = [
  ['Téléphone', 'Mon téléphone'],
  ['E-mail', 'Mon e-mail'],
  ['Réseaux et site', 'Mes réseaux sociaux et site internet'],
];

const normId = (s) => String(s || '').replace(/-/g, '').toLowerCase();

// Informations internes (adresse, carte pro…) lues dans la fiche Adhérents.
// Jamais affichées sur le site : seulement pré-remplies dans le formulaire.
function lireAdherent(adh) {
  if (!adh) return {};
  const p = adh.properties || {};
  const text = (f) => (f?.rich_text || f?.title || []).map((t) => t.plain_text).join('').trim();
  return {
    adresse: text(p['Adresse']),
    cp: text(p['Code Postal']),
    ville: text(p['Ville']),
    structure: text(p['Société']),
    carte: text(p['N°carte de guide et année']),
  };
}

// Membre sans fiche annuaire (affilié) : pré-remplissage depuis la fiche Adhérents
function paramsAdherentSeul(adh) {
  const p = adh.properties || {};
  const text = (f) => (f?.rich_text || f?.title || []).map((t) => t.plain_text).join('').trim();
  const values = {
    guide_id: normId(adh.id),
    situation: SITUATION_RENOUVELLEMENT,
    nom: text(p['Nom']),
    prenom: text(p['Prénom']),
    email: p['Email']?.email || '',
    tel: p['Numéro de téléphone']?.phone_number || '',
    ...lireAdherent(adh),
  };
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) if (v) qs.set(k, v);
  return qs.toString();
}

function buildParams(page, interne = {}, cle = '', ancien = false) {
  const p = page.properties;
  const text = (f) => (f?.rich_text || []).map((t) => t.plain_text).join('');
  const multi = (f) => (f?.multi_select || []).map((s) => s.name);
  const list = (arr) => arr.join(',');

  const masquees = multi(p['Coordonnées masquées']);
  const coords = COORDS.filter(([n]) => !masquees.includes(n)).map(([, t]) => t);

  const values = {
    guide_id: cle,
    situation: SITUATION_RENOUVELLEMENT,
    nom: (p['Nom']?.title || []).map((t) => t.plain_text).join(''),
    prenom: text(p['Prénom']),
    // Ancien lien (visible sur le site) : aucune coordonnée pré-remplie
    email: ancien ? '' : p['Email']?.email || '',
    tel: ancien ? '' : p['Téléphone']?.phone_number || '',
    base: lireBase(p),
    langues: list(multi(p['Langues'])),
    departements: list(multi(p['Départements'])),
    villes: list(multi(p['Villes / Sites'])),
    musees: list(multi(p['Musées et sites']).map((m) => MUSEES_TALLY[m] || m)),
    musees_autres: text(p['Musées et sites - autres']),
    vah: text(p["Villes d'Art et d'Histoire"]),
    nature: text(p['Espaces naturels']),
    lieux_autres: text(p['Autres lieux de guidage']),
    publics: list(multi(p['Public'])),
    thematiques: list(multi(p['Thématiques'])),
    types: list(multi(p['Types de visites'])),
    presentation: text(p['Biographie']),
    petitplus: text(p['Le + de ce guide']),
    vp_titre: text(p['Visite phare – titre']),
    vp_desc: text(p['Visite phare – description']),
    site: p['Site Web']?.url || '',
    instagram: p['Instagram']?.url || '',
    facebook: p['Facebook']?.url || '',
    linkedin: p['LinkedIn']?.url || '',
    youtube: p['Youtube']?.url || '',
    coords: list(coords),
    // Les guides de l'annuaire sont membres actifs : « Membre actif » pré-coché
    carte_pro: p['Statut']?.select?.name === 'Guide actif' ? 'Membre actif' : '',
    ...interne,
  };

  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) if (v) qs.set(k, v);
  return qs.toString();
}

export async function getServerSideProps({ params, res }) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');

  const lien = await resoudreLien(params.id);
  if (!lien) return { props: { error: true } };
  const { adh, fiche, ancien } = lien;

  const qs = fiche
    ? buildParams(fiche, ancien ? {} : lireAdherent(adh), ancien ? '' : normId(adh.id), ancien)
    : paramsAdherentSeul(adh);
  return { redirect: { destination: `${TALLY_FORM}?${qs}`, permanent: false } };
}

export default function Renouveler() {
  return (
    <main className="container" style={{ padding: '4rem 1rem', maxWidth: 640 }}>
      <h1>Lien non valide</h1>
      <p>
        Ce lien de réadhésion n&apos;est pas reconnu. Vérifiez que vous avez copié le lien complet
        reçu par e-mail, ou remplissez le{' '}
        <a href={TALLY_FORM}>formulaire d&apos;adhésion</a> sans pré-remplissage.
      </p>
    </main>
  );
}
