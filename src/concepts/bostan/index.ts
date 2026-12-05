import type { ConceptModule } from '../Concept.js';
import { BostanConcept } from './BostanConcept.js';
import data from './bostan.json' with { type: 'json' };

/** Konsept keşfi bu default export'u okur (src/concepts/registry.ts). Mahalle köşesi: "Mahalle Bostanı". */
const bostan: ConceptModule = {
  id: 'bostan',
  displayName: data.displayName,
  cornerName: data.cornerName,
  create: () => new BostanConcept(),
};

export default bostan;
