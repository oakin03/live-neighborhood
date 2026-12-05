# Yılbaşı Gökyüzü sesleri

Bu köşe **yeni ses dosyası eklemez** (lisans yükü yok):

| Anahtar | Kaynak | Not |
|---|---|---|
| `boom` | `../common/firework-01..03.ogg` (ortak kütüphane, CC0 — bkz. `../LICENSES.md`) | grup `yilbasi-fisek`: ≥ 280 ms arayla, ≤ 45/dk; perde ±1,5 yarım ses |
| `vote_tick` / `vote_tick_final` | ortak | son 10 sn geri sayımı (son 3 sn belirgin) |
| `levelup` | ortak | "Gece Yarısı" anı (müziği 9 dB kısar) |
| `launch` (ıslık), `cheer` (kalabalık + alkış), `chime`, `sparkle` | **sentez** (`src/concepts/yilbasi/render/sounds.ts`, WebAudio, projenin özgün CC0 üretimi) | dosya yok; sentez sesleri de saniyede ≤ 4 |

Boştaki gökyüzü sessizdir (müzik yatağı yok); yalnızca ~9 sn'de bir uzak, tek bir fişek ve olay sesleri.
Gerçek bir kayıt eklemek için: dosyayı bu klasöre koyun, `manifest.json → sounds.<anahtar>.variants` ekleyin, lisansını `../LICENSES.md`'ye yazın.
