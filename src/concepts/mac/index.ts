import type { ConceptModule } from '../Concept.js';
import { MacConcept } from './MacConcept.js';
import data from './mac.json' with { type: 'json' };

/** Konsept keşfi bu default export'u okur (src/concepts/registry.ts). Mahalle köşesi: "Sokak Maçı". */
const mac: ConceptModule = {
  id: 'mac',
  displayName: data.displayName,
  cornerName: data.cornerName,
  create: () => new MacConcept(),
};

export default mac;
