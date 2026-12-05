import type { ConceptModule } from '../Concept.js';
import { KurbagaConcept } from './KurbagaConcept.js';
import data from './kurbaga.json' with { type: 'json' };

/** Konsept keşfi bu default export'u okur (src/concepts/registry.ts). Mahalle köşesi: "Kurbağa Korosu" (gece havuz kenarı). */
const kurbaga: ConceptModule = {
  id: 'kurbaga',
  displayName: data.displayName,
  cornerName: data.cornerName,
  create: () => new KurbagaConcept(),
};

export default kurbaga;
