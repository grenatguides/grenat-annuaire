// =============================================================================
//  PAIEMENTS HELLOASSO : validation automatique de l'adhésion dans Notion
// =============================================================================
//
//  1. Un guide paie sa cotisation sur une campagne d'adhésion HelloAsso.
//  2. HelloAsso prévient https://annuaire.lesguidesgrenat.fr/api/helloasso
//  3. Ce fichier redemande la commande à HelloAsso (pour être sûr qu'elle est
//     authentique), retrouve l'adhérent par son e-mail et remplit :
//       - Adhérents : Date de paiement, Montant payé, Réf. HelloAsso,
//         Moyen de paiement, Année de cotisation, Valide jusqu'au
//       - Annuaire  : Adhésion valide jusqu'au (ce qui rend la fiche visible)
//
//  Règles :
//   - seules les campagnes de type « Adhésion » dont l'adresse contient
//     « adhesion » comptent (un repas ou un éductour ne valide rien) ;
//   - l'année de cotisation est lue dans l'adresse de la campagne (la plus
//     grande année citée, ex. « adhesion-2027-… » => 2027) ; à défaut, un
//     paiement à partir du 16 octobre compte pour l'année suivante ;
//   - « Valide jusqu'au » = 31 décembre de l'année de cotisation (comme sur
//     HelloAsso). Notion et l'annuaire laissent ensuite 2 mois de délai de
//     grâce : la fiche reste visible jusqu'à fin février.
//
//  L'adhérent est retrouvé par l'e-mail du paiement, sinon par nom + prénom
//  (si un seul adhérent correspond). À défaut, une fiche Adhérents est créée
//  avec un message « à vérifier » dans « Autres réponses ».
//
//  Chaque paiement ajoute aussi une ligne dans la base « Cotisations »
//  (historique : une ligne par adhérent et par année, pour les statistiques).
//  Si la ligne existe déjà (même Réf. HelloAsso), rien n'est ajouté.
//
//  Variables Vercel : HELLOASSO_CLIENT_ID, HELLOASSO_CLIENT_SECRET
// =============================================================================

import { notion, val, chercherParEmail, chercherParNom, lirePage, BASE_ANNUAIRE, BASE_ADHERENTS } from './adhesions';

const API = 'https://api.helloasso.com';
const BASE_COTISATIONS = '42feef96524a81e3902feca6db9767fa';
const ORGANISATION = 'grenat';

let jeton = null; // { valeur, expire }

async function obtenirJeton() {
  if (jeton && jeton.expire > Date.now() + 60_000) return jeton.valeur;
  const r = await fetch(`${API}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: process.env.HELLOASSO_CLIENT_ID || '',
      client_secret: process.env.HELLOASSO_CLIENT_SECRET || '',
    }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error(`Connexion HelloAsso refusée (${r.status}) : vérifier les identifiants`);
  jeton = { valeur: d.access_token, expire: Date.now() + (d.expires_in || 1800) * 1000 };
  return jeton.valeur;
}

async function lireCommande(id) {
  const r = await fetch(`${API}/v5/orders/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${await obtenirJeton()}` },
  });
  if (!r.ok) throw new Error(`Commande HelloAsso ${id} introuvable (${r.status})`);
  return r.json();
}

// Année de cotisation et date de fin de validité
export function validite(dateIso, formSlug = '') {
  const annees = (String(formSlug).match(/20\d{2}/g) || []).map(Number);
  let cotisation = annees.length ? Math.max(...annees) : null;
  if (!cotisation) {
    const [annee, mois, jour] = new Intl.DateTimeFormat('fr-CA', {
      timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(dateIso)).split('-').map(Number);
    cotisation = mois > 10 || (mois === 10 && jour >= 16) ? annee + 1 : annee;
  }
  return { cotisation, valideJusquau: `${cotisation}-12-31` };
}

// Catégorie d'après l'adresse de la campagne HelloAsso
export function categorieCampagne(formSlug = '') {
  if (/partenaire/i.test(formSlug)) return 'Membre partenaire';
  if (/affili/i.test(formSlug)) return 'Membre affilié';
  return 'Guide actif';
}

export function estAdhesion(commande) {
  return commande?.formType === 'Membership' && /adhesion/i.test(commande?.formSlug || '');
}

export async function traiterNotification(notif) {
  const type = notif?.eventType;
  const idCommande = type === 'Order' ? notif?.data?.id : type === 'Payment' ? notif?.data?.order?.id : null;
  if (!idCommande) return { ignore: `événement ${type || 'inconnu'}` };

  const commande = await lireCommande(idCommande);
  if (commande.organizationSlug && commande.organizationSlug !== ORGANISATION) return { ignore: 'autre organisation' };
  if (!estAdhesion(commande)) return { ignore: `campagne ${commande.formSlug} (pas une adhésion)` };

  const paiement = (commande.payments || []).find((p) => p.state === 'Authorized');
  if (!paiement) return { ignore: 'paiement pas encore autorisé' };

  const email = (commande.payer?.email || '').trim().toLowerCase();
  const date = paiement.date || commande.date;
  const { cotisation, valideJusquau } = validite(date, commande.formSlug);
  // Montant de l'adhésion seule (un éventuel don en plus n'est pas compté)
  const lignesAdhesion = (commande.items || []).filter((i) => i.type === 'Membership');
  const montant = (lignesAdhesion.length
    ? lignesAdhesion.reduce((t, i) => t + (i.amount || 0), 0)
    : commande.amount?.total ?? paiement.amount ?? 0) / 100;

  const proprietes = {
    'Date de paiement': val.date(date.slice(0, 10)),
    'Montant payé': val.nombre(montant),
    'Réf. HelloAsso': val.texte(String(commande.id)),
    'Moyen de paiement': val.choix('HelloAsso'),
    'Année de cotisation': val.nombre(cotisation),
    "Valide jusqu'au": val.date(valideJusquau),
  };

  // Adhérent : par e-mail, sinon via la fiche annuaire qui porte cet e-mail
  let adh = await chercherParEmail(BASE_ADHERENTS, email);
  let fiche = null;
  if (adh) {
    const lien = adh.properties?.['Fiche annuaire']?.relation?.[0]?.id;
    if (lien) fiche = await lirePage(lien);
  }
  if (!fiche) fiche = await chercherParEmail(BASE_ANNUAIRE, email);
  // E-mail différent de celui du formulaire : on essaie par nom + prénom
  if (!adh && !fiche) {
    const { lastName, firstName } = commande.payer || {};
    adh = await chercherParNom(BASE_ADHERENTS, lastName, firstName);
    if (adh) {
      const lien = adh.properties?.['Fiche annuaire']?.relation?.[0]?.id;
      if (lien) fiche = await lirePage(lien);
    }
  }
  if (!adh && fiche) {
    const lien = fiche.properties?.['Adhérent (interne)']?.relation?.[0]?.id;
    if (lien) adh = await lirePage(lien);
  }

  if (adh) {
    // Campagne affiliés / partenaires : on note la catégorie (sauf membre d'honneur)
    const cat = categorieCampagne(commande.formSlug);
    const actuelle = adh.properties?.['Catégorie']?.select?.name;
    if (cat !== 'Guide actif' && actuelle !== "Membre d'honneur") proprietes['Catégorie'] = val.choix(cat);
    await notion(`pages/${adh.id}`, { method: 'PATCH', body: { properties: proprietes } });
  } else {
    const p = commande.payer || {};
    adh = await notion('pages', {
      method: 'POST',
      body: {
        parent: { database_id: BASE_ADHERENTS },
        properties: {
          ...proprietes,
          Nom: val.titre(p.lastName || email),
          'Prénom': val.texte(p.firstName || ''),
          Email: val.email(email),
          'Catégorie': val.choix(categorieCampagne(commande.formSlug)),
          'Autres réponses': val.texte(
            "⚠️ Paiement HelloAsso reçu sans fiche correspondante (e-mail différent de celui du formulaire ?). À vérifier et relier à la bonne fiche."
          ),
          ...(fiche ? { 'Fiche annuaire': val.relation([fiche.id]) } : {}),
        },
      },
    });
  }

  // Historique des cotisations (une erreur ici ne bloque pas la validation)
  try {
    await ajouterCotisation(adh, commande, { cotisation, montant, date, cat: proprietes['Catégorie']?.select?.name });
  } catch (e) {
    console.error('Cotisations :', e.message);
  }

  if (fiche) {
    await notion(`pages/${fiche.id}`, {
      method: 'PATCH',
      body: { properties: { "Adhésion valide jusqu'au": val.date(valideJusquau) } },
    });
  }

  return { adherent: adh.id, fiche: fiche?.id || null, cotisation, valideJusquau };
}

async function ajouterCotisation(adh, commande, { cotisation, montant, date, cat }) {
  const ref = String(commande.id);
  const deja = await notion(`databases/${BASE_COTISATIONS}/query`, {
    method: 'POST',
    body: { filter: { property: 'Réf. HelloAsso', rich_text: { equals: ref } }, page_size: 1 },
  });
  if (deja.results.length) return;
  const pr = adh.properties || {};
  const nom = pr.Nom?.title?.map((t) => t.plain_text).join('') || commande.payer?.lastName || '';
  const prenom = pr['Prénom']?.rich_text?.map((t) => t.plain_text).join('') || commande.payer?.firstName || '';
  const categorie = cat || pr['Catégorie']?.select?.name || categorieCampagne(commande.formSlug);
  const situation = pr.Situation?.select?.name;
  await notion('pages', {
    method: 'POST',
    body: {
      parent: { database_id: BASE_COTISATIONS },
      properties: {
        Cotisation: val.titre(`${cotisation} – ${nom} ${prenom}`.trim()),
        'Adhérent': val.relation([adh.id]),
        'Année': val.nombre(cotisation),
        'Catégorie': val.choix(categorie),
        Montant: val.nombre(montant),
        'Date de paiement': val.date(date.slice(0, 10)),
        'Moyen de paiement': val.choix('HelloAsso'),
        ...(situation ? { Situation: val.choix(situation) } : {}),
        'Réf. HelloAsso': val.texte(ref),
      },
    },
  });
}
