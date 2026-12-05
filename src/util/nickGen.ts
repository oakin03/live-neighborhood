import { pick, type Rng, defaultRng } from './random.js';

/** Mock için rastgele, Türkçe karakterli nick üretici. */
const FIRST = [
  'Ayşe',
  'Fatma',
  'Zeynep',
  'Elif',
  'Şeyma',
  'Gülşen',
  'Özlem',
  'Çiğdem',
  'Ümran',
  'İpek',
  'Büşra',
  'Hülya',
  'Nur',
  'Dilan',
  'Rojda',
  'Mehmet',
  'Ahmet',
  'Mustafa',
  'Hüseyin',
  'İbrahim',
  'Çağrı',
  'Şükrü',
  'Ömer',
  'Gökhan',
  'Ağabey',
  'Barış',
  'Serhat',
  'Rıza',
  'Dündar',
  'Erdoğan',
];
const SUFFIX = ['halaycı', 'davulcu', 'zurna', 'oyuncu', 'kral', 'usta', 'gülüm', 'can', 'dayı', 'abla', 'efe', 'yiğit', 'kuzu', 'çiçek', 'şahin'];
const CITY = ['Van', 'Urfa', 'Hakkari', 'Muş', 'Bitlis', 'Diyarbakır', 'Mardin', 'Elazığ', 'Malatya', 'Erzurum', 'İzmir', 'Çorum', 'Iğdır', 'Şırnak'];
const DECOR = ['_', '.', '', '', ''];

export function randomTurkishNick(rng: Rng = defaultRng): string {
  const style = Math.floor(rng() * 5);
  const n = Math.floor(rng() * 99) + 1;
  switch (style) {
    case 0:
      return `${pick(FIRST, rng)}${pick(DECOR, rng)}${n}`;
    case 1:
      return `${pick(SUFFIX, rng)}${pick(DECOR, rng)}${pick(FIRST, rng).toLocaleLowerCase('tr')}`;
    case 2:
      return `${pick(CITY, rng)}lı${pick(FIRST, rng)}`;
    case 3:
      return `${pick(FIRST, rng)} ${pick(SUFFIX, rng)} ✨`;
    default:
      return `${pick(FIRST, rng).toLocaleLowerCase('tr')}${pick(CITY, rng).toLocaleLowerCase('tr')}${n}`;
  }
}
