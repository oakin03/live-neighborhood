# Kedi Sokağı sprite'ları (opsiyonel)

Boşsa kediler açılışta procedural çizilir (`src/concepts/kedi/render/cats.ts`). Gerçek çizimler kare kare ezebilir:

1. Kareleri `frames/` altına PNG olarak koyun: `cat_<cins>_<set>_<f>.png`
   (cins: tekir, sarman, siyah, beyaz, smokin, ucrenkli, van, ankara, gri; set/kare sayıları `cats.ts` başlığında),
   aksesuarlar: `collar`, `bell`, `ribbon`, `crown`, `yarn`, `kibble_0..2`, `bowl`, `heart`, `zzz`, `paw`, `shadow`, `glow`.
2. Kedi SAĞA bakar; orijin ayakların yer noktası; kafa merkezini procedural karedeki noktada tutun (aksesuarlar oraya oturur).
3. `npm run atlas-pack -- kedi` → `atlas.png` + `atlas.json`. Eksik kareler procedural karşılığıyla tamamlanır.

Stil: `docs/mahalle-stil.md`.
