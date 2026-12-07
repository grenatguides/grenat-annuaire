// =============================================================================
//  LIENS PERSONNELS (réadhésion, proposer une visite)
// =============================================================================
//
//  Un lien personnel contient l'identifiant de la fiche du guide dans la base
//  ADHÉRENTS (interne, réservée au CA). Cet identifiant n'apparaît jamais sur le
//  site public : le lien ne peut pas être deviné.
//    https://annuaire.lesguidesgrenat.fr/renouveler/<id Adhérents>
//    https://annuaire.lesguidesgrenat.fr/proposer-une-visite/<id Adhérents>
//  Les liens tout prêts sont dans les colonnes « Lien réadhésion » et
//  « Lien visite » de la base Adhérents.
//
//  Transition : les anciens liens (envoyés en novembre 2026, avec l'identifiant
//  de la fiche annuaire, qui lui est visible sur le site) restent acceptés
//  jusqu'au 28 février 2027 inclus, mais sans aucune donnée privée pré-remplie.
// =============================================================================

import { lirePage, BASE_ANNUAIRE, BASE_ADHERENTS } from './adhesions';

export const FIN_ANCIENS_LIENS = '2027-03-01'; // à partir de cette date, anciens liens refusés

export const normId = (s) => String(s || '').replace(/-/g, '').toLowerCase();
const parent = (page) => normId(page?.parent?.database_id);

export function anciensLiensAcceptes(maintenant = new Date()) {
  return maintenant.toISOString().slice(0, 10) < FIN_ANCIENS_LIENS;
}

// Retourne { adh, fiche, ancien } ou null si le lien n'est pas valable.
export async function resoudreLien(id) {
  id = normId(id);
  if (!/^[0-9a-f]{32}$/.test(id)) return null;
  const page = await lirePage(id);
  if (!page) return null;

  if (parent(page) === normId(BASE_ADHERENTS)) {
    const lien = page.properties?.['Fiche annuaire']?.relation?.[0]?.id;
    const fiche = lien ? await lirePage(lien) : null;
    return { adh: page, fiche: fiche && parent(fiche) === normId(BASE_ANNUAIRE) ? fiche : null, ancien: false };
  }
  if (parent(page) === normId(BASE_ANNUAIRE) && anciensLiensAcceptes()) {
    return { adh: null, fiche: page, ancien: true };
  }
  return null;
}
