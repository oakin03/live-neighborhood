# Canavar Yuvası sprite'ları (opsiyonel)

Boşsa her şey açılışta procedural çizilip tek atlasa (≤ 2048², şu an ~2035×788) pişirilir: `src/concepts/canavar/render/parts.ts`.
Gerçek çizimler aynı kare adlarıyla kare kare ezebilir (kare adları ve orijinler `parts.ts` başlığında):
`mon_<palet>_<parça>` (palet: bal, lila, nane, seftali, mavi; parça: body, belly, head, ear, arm, foot, tail, mane),
`eyes_*`, `mouth_*`, `horn_*`, `wing_*`, `egg`, `crack_1..3`, `shell_hat`, `fruit_0..3`, `toy_*`, `kid_head_<ten>_<saç>`, `kid_body_*` …

1. PNG'leri `frames/` altına koyun → `npm run atlas-pack -- canavar` → `atlas.png` + `atlas.json`.
2. Eksik kareler procedural kalır. Stil: `docs/mahalle-stil.md`. Özgün tasarım: hiçbir markaya/karaktere benzetmeyin.
