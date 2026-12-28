// Centrale et turbine consultées, lues par l'intercepteur axios (lib/api.ts).
// Tenu hors React pour que chaque requête parte avec la sélection courante.

let centraleId: string | null = null;
let turbineId: string | null = null;

export function getScope() {
  return { centraleId, turbineId };
}

export function setScope(next: { centraleId: string | null; turbineId: string | null }) {
  centraleId = next.centraleId;
  turbineId = next.turbineId;
}
