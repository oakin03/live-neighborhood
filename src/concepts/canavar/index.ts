import type { ConceptModule } from '../Concept.js';
import { CanavarConcept } from './CanavarConcept.js';
import data from './canavar.json' with { type: 'json' };

/** Konsept keşfi bu default export'u okur (src/concepts/registry.ts). Mahalle köşesi: "Canavar Yuvası". */
const canavar: ConceptModule = {
  id: 'canavar',
  displayName: data.displayName,
  cornerName: data.cornerName,
  create: () => new CanavarConcept(),
};

export default canavar;
