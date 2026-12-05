import type { ConceptModule } from '../Concept.js';
import { GuvercinConcept } from './GuvercinConcept.js';
import data from './guvercin.json' with { type: 'json' };

/** Konsept keşfi bu default export'u okur (src/concepts/registry.ts). Mahalle köşesi: "Güvercinlik" (çatıdaki güvercin kümesi). */
const guvercin: ConceptModule = {
  id: 'guvercin',
  displayName: data.displayName,
  cornerName: data.cornerName,
  create: () => new GuvercinConcept(),
};

export default guvercin;
