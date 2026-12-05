# Kedi Sokağı sesleri

Bu klasör `npm run audio:build` ile üretilir (tarifler: `tools/audio/catalog.ts`; tasarım: `docs/ses-tasarimi.md`;
lisanslar: `../LICENSES.md` — hepsi CC0 / projenin özgün CC0 sentezi).

- `music/kedi-sokagi.ogg` sakin akustik fon, `ambiyans/sokak.ogg` + `ambiyans/esinti.ogg` sokak ambiyansı,
  `music/kedi-bed-karisik.ogg` ikisinin hazır karışımı (bugünkü `AudioManager` tek döngü çaldığı için `music.loop`).
- `miyav/` 29 kedi vokali (miyav, yavru, trill, mırlama, fısss), `esya/` çan, mama, oyuncak, "pıt".
- `manifest.json → sfx`: bugünkü kodun okuduğu düz harita (`purr`, `crunch`, `bell`, `pop`). `miyav` bilerek yok:
  tek dosyanın tekrar tekrar çalmasını önlemek için, ses yönetmeni (Phase 2) varyant dönüşümünü uygulayana kadar
  miyav WebAudio sentezinde kalır. `manifest.json → sounds` Phase 2 meta verisidir (varyantlar, bütçe, perde).

Elle dosya koyacaksanız: sadece kendi kaydınız veya ticari kullanıma açık lisanslı ses; lisansı `../LICENSES.md`'ye yazın.
