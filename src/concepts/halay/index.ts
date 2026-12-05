import type { ConceptModule } from '../Concept.js';
import { HalayConcept } from './HalayConcept.js';
import data from './halay.json' with { type: 'json' };

/** Konsept keşfi bu default export'u okur (src/concepts/registry.ts). */
const halay: ConceptModule = {
  id: 'halay',
  displayName: data.displayName,
  cornerName: data.cornerName,
  create: () => new HalayConcept(),
};

export default halay;
