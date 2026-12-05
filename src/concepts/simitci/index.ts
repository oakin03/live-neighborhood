import type { ConceptModule } from '../Concept.js';
import { SimitciConcept } from './SimitciConcept.js';
import data from './simitci.json' with { type: 'json' };

/** Konsept keşfi bu default export'u okur (src/concepts/registry.ts). Mahalle köşesi: "Simitçi Fırını". */
const simitci: ConceptModule = {
  id: 'simitci',
  displayName: data.displayName,
  cornerName: data.cornerName,
  create: () => new SimitciConcept(),
};

export default simitci;
