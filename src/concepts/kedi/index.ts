import type { ConceptModule } from '../Concept.js';
import { KediConcept } from './KediConcept.js';
import data from './kedi.json' with { type: 'json' };

/** Konsept keşfi bu default export'u okur (src/concepts/registry.ts). Mahalle köşesi: "Kedi Sokağı". */
const kedi: ConceptModule = {
  id: 'kedi',
  displayName: data.displayName,
  create: () => new KediConcept(),
};

export default kedi;
