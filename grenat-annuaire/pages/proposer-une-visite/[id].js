// Lien personnel pour proposer une visite : /proposer-une-visite/<id de la fiche Adhérents>
// Vérifie le guide et ouvre le formulaire Tally rattaché à lui. Voir lib/liens.js.
import { TALLY_VISITE } from '../../lib/visites';
import { resoudreLien, normId } from '../../lib/liens';

export async function getServerSideProps({ params, res }) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  const lien = await resoudreLien(params.id);
  if (!lien?.fiche) return { props: { error: true } };

  const p = lien.fiche.properties;
  const qs = new URLSearchParams({
    // Nouveau lien : identifiant secret (Adhérents) ; ancien lien : identifiant de la fiche, jusqu'à fin février
    guide_id: lien.ancien ? normId(lien.fiche.id) : normId(lien.adh.id),
    prenom: (p['Prénom']?.rich_text || []).map((t) => t.plain_text).join(''),
    nom: (p['Nom']?.title || []).map((t) => t.plain_text).join(''),
  });
  return { redirect: { destination: `${TALLY_VISITE}?${qs}`, permanent: false } };
}

export default function LienInvalide() {
  return (
    <main className="container" style={{ padding: '4rem 1rem', maxWidth: 640 }}>
      <h1>Lien non valide</h1>
      <p>
        Ce lien pour proposer une visite n&apos;est pas reconnu (ou n&apos;est plus valable). Vérifiez que vous avez
        copié le lien complet reçu par e-mail, ou écrivez à{' '}
        <a href="mailto:contact@lesguidesgrenat.fr">contact@lesguidesgrenat.fr</a> pour recevoir votre lien.
      </p>
    </main>
  );
}
