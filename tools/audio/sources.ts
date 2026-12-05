/**
 * İndirilen (üçüncü taraf) ses kaynakları. YALNIZCA ticari kullanıma açık lisans: CC0 (Freesound), Kenney (CC0).
 * `fetch.ts` her Freesound sayfasında lisans bağlantısının CC0 olduğunu indirmeden ÖNCE doğrular; değilse derleme durur.
 * Freesound dosyaları: herkese açık "HQ önizleme" (128 kbps mp3) — CC0 olduğu için önizleme kullanımı da serbesttir.
 */
export interface FsSource {
  kind: 'freesound';
  id: number;
  user: string;
  uid: number;
  title: string;
  /** kullanım amacı (belge için) */
  use: string;
}
export interface KenneySource {
  kind: 'kenney';
  pack: string;
  title: string;
}
export type Source = FsSource | KenneySource;

export const DOWNLOADED_AT = '2026-11-29';

const fs = (id: number, user: string, uid: number, title: string, use: string): FsSource => ({ kind: 'freesound', id, user, uid, title, use });

export const FREESOUND: FsSource[] = [
  // --- kediler: miyav ---
  fs(110011, 'tuberatanka', 1537422, 'cat meow', 'miyav'),
  fs(412017, 'skymary', 3652520, 'cat meow short', 'miyav'),
  fs(732521, 'Lukey1028', 13416215, 'Begging Meow', 'miyav'),
  fs(479272, 'steffcaffrey', 1844073, 'New Cat Meow 1', 'miyav'),
  fs(763906, 'Countrygirls13', 13111422, 'Cat_Meow', 'miyav'),
  fs(508686, 'megrez7274', 10953321, 'SND_CatHighMeows.wav', 'miyav (ince)'),
  fs(795848, 'PolterKaist', 17024390, 'Small Cat Meow', 'miyav (küçük)'),
  fs(668816, 'MBPL', 14585550, 'Cat meow 2', 'miyav'),
  fs(569528, 'jbdelgado', 12648757, 'cats meow', 'miyav'),
  fs(735643, 'XxTamisxx', 15456922, 'Kitten mewing / young baby cat meowing', 'yavru miyav'),
  fs(220019, 'Chocktaw', 3330777, 'Fiji-meow-01.wav', 'miyav'),
  fs(448018, 'Lupsi', 9260253, 'female cat short meoow', 'miyav'),
  fs(163286, 'amphibian_probe', 1102035, 'meow_sample.wav', 'miyav'),
  // --- kediler: mırlama / trill / tıslama ---
  fs(656500, 'druulian', 6497685, 'Cat purr', 'mırlama'),
  fs(436542, 'Mafon2', 1196472, 'Cat short purr', 'mırlama'),
  fs(200344, 'kipshu', 1444989, 'prrmeow.WAV', 'mırıl-miyav'),
  fs(850104, 'CatPhony', 18444603, 'Cat trills shortly (calm/quiet)', 'trill'),
  fs(668825, 'MBPL', 14585550, 'Cat trill 4', 'trill'),
  fs(850103, 'CatPhony', 18444603, 'Chatter and Trill', 'trill'),
  fs(874259, 'TheKingOfGeeks360', 15895934, 'House Cats - Hiss, Medium Perspective', 'tıslama'),
  fs(269111, 'VisualPony', 5110261, 'Hissing', 'tıslama'),
  // --- kedi eşyaları ---
  fs(874633, 'loganzsound', 16682330, 'Cat Collar Bell Shakes Short', 'tasma çanı'),
  fs(491746, '_lourii', 9624076, 'Cat collar.wav', 'tasma çanı'),
  fs(323730, 'Reitanna', 950925, 'tiny bell.wav', 'minik çan'),
  fs(323043, 'piermic', 3874114, 'My cat Athos while eating dry food', 'mama çıtırtısı'),
  fs(801808, 'Sadiquecat', 5287430, 'Cat eating dry-food (croquettes)', 'mama çıtırtısı'),
  fs(594132, 'Kiano.ow', 12624077, 'Cat Playing with Toy.wav', 'oyuncak/yumak'),
  fs(629517, 'Abir19', 11298046, 'pettoy;jingle.wav', 'oyuncak çıngırağı'),
  // --- sokak ambiyansı ---
  fs(563547, 'ValentinPetiteau', 10443988, 'Ambience - European city park - morning - birds - light wind.wav', 'ambiyans'),
  fs(481964, 'ahriik', 6657854, 'Quiet Neighborhood Ambience (light wind, no people)', 'ambiyans'),
  fs(181255, 'mario1298', 499617, 'a gentle breeze, wind 6', 'esinti'),
  // --- canavar ham sesleri (perde/formant işlenir) ---
  fs(235165, 'Reitanna', 950925, 'giggle4.wav', 'kıkırdama'),
  fs(235168, 'Reitanna', 950925, 'giggle.wav', 'kıkırdama'),
  fs(121103, 'a_lalani', 2190301, 'Baby giggling.wav', 'kıkırdama'),
  fs(323702, 'Reitanna', 950925, 'great giggle laugh!.wav', 'gülme'),
  fs(180158, 'Roland Katarn', 2327225, 'Munching Sound', 'çiğneme'),
  fs(382650, 'bbrocer', 4297074, 'Chomp Chew Bite.wav', 'ısırma'),
  fs(570266, 'scooterfort', 3436454, 'The Best Burp Sample On The Internet', 'geğirme'),
  fs(399769, 'tehteho', 5077031, 'Burp 3', 'geğirme'),
  fs(151240, 'OwlStorm', 140737, 'Yawn 1', 'esneme'),
  fs(388774, 'ThatMisfit', 6131603, 'YAWN 1', 'esneme'),
  fs(167642, 'SoundCollectah', 1868848, 'Sneeze 01.aiff', 'hapşırma'),
  fs(185415, 'unfa', 1038806, 'Sneeze Shot', 'hapşırma'),
  fs(772686, 'Piement_infernal', 11449939, 'Baby beast or dinosaure', 'mutlu kükreme'),
  // --- ortak ---
  fs(71852, 'ludvique', 1062668, 'digital_whoosh_soft.wav', 'geçiş vınlaması'),
  // --- davul (Meydan müziğinde gerçek davul katmanı) ---
  fs(538257, 'McDrok_the_RhythmDoc', 3608182, 'Davul Room Mid Percussion Bass Drum', 'davul düm katmanı'),
];

export const KENNEY: KenneySource[] = [
  { kind: 'kenney', pack: 'interface-sounds', title: 'Interface Sounds' },
  { kind: 'kenney', pack: 'ui-audio', title: 'UI Audio' },
  { kind: 'kenney', pack: 'impact-sounds', title: 'Impact Sounds' },
  { kind: 'kenney', pack: 'music-jingles', title: 'Music Jingles' },
  { kind: 'kenney', pack: 'digital-audio', title: 'Digital Audio' },
  { kind: 'kenney', pack: 'rpg-audio', title: 'RPG Audio' },
];

export const fsPage = (s: FsSource): string => `https://freesound.org/people/${encodeURIComponent(s.user)}/sounds/${s.id}/`;
export const fsPreview = (s: FsSource): string => `https://cdn.freesound.org/previews/${Math.floor(s.id / 1000)}/${s.id}_${s.uid}-hq.mp3`;
export const kenneyPage = (k: KenneySource): string => `https://kenney.nl/assets/${k.pack}`;
