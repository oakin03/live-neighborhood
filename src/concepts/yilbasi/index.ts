import type { ConceptModule } from '../Concept.js';
import { YilbasiConcept } from './YilbasiConcept.js';
import data from './yilbasi.json' with { type: 'json' };

/** Konsept keşfi bu default export'u okur (src/concepts/registry.ts). Mahalle köşesi: "Yılbaşı Gökyüzü". */
const yilbasi: ConceptModule = {
  id: 'yilbasi',
  displayName: data.displayName,
  cornerName: data.cornerName,
  create: () => new YilbasiConcept(),
};

export default yilbasi;
