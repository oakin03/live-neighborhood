# "Sevimli Mahalle" görsel stil rehberi

Mahalle'nin bütün köşeleri (Meydan, Kedi Sokağı ve gelecekteki köşeler) **tek bir dünyaya** ait görünmelidir.
Bu belge o dünyanın kimliğidir. İlk uygulaması: `src/concepts/kedi/render/` (Kedi Sokağı).

## 1. Duygu

- **Sıcak, güvenli, komşuluk.** Akşamüstü çay saati; herkesin birbirini tanıdığı bir sokak.
- **Sevimli ama çocukça değil.** Yuvarlak şekiller, büyük kafalar; ama renkler toprak tonlu ve olgun — her yaştan izleyici.
- **Paylaşılabilir.** Her kare ekran görüntüsü alınıp gönderilecek kadar "tatlı" olmalı: bir kedi esniyor, biri yumakla
  boğuşuyor, biri pencere önünde uyuyor.

## 2. Işık: altın saat (golden hour)

- Güneş **sol tarafta, alçakta** (batıya yakın). Işık soldan gelir → nesnelerin **sol üst kenarında sıcak parlama**,
  **sağ altında lavanta gölge**.
- Gölgeler **siyah değil**: lavanta/mor (`#6B4A7A`, %15–25 opaklık). Yer gölgeleri sıcak kahve (`#3B2418`, %18–25).
- Gökyüzü yukarıdan aşağı: lavanta mavi → şeftali → bal sarısı. Ufukta yumuşak bir güneş halesi.
- Gece/karanlık sahne yok (Meydan'ın akşam düğünü bu kuralın tek istisnası: orada bile ampuller sıcak sarı).

## 3. Palet (hex)

| Rol | Renkler |
|---|---|
| Gökyüzü | `#8FB4DE` (üst) · `#C9B8DC` · `#F6C99A` · `#FFDDA0` (ufuk) |
| Güneş / parlama | `#FFF1C9` · `#FFD27A` · `#FFB347` |
| Ev duvarları (pastel) | krem `#F3E3C3` · gül kurusu `#E8A593` · nane `#A8D5C2` · tereyağı `#F5D58A` · gök `#9CC7E0` · lila `#C9B3D9` |
| Ahşap (cumba, kapı) | ceviz `#8A5A3B` · açık ceviz `#B07A4F` · koyu `#5A3A26` |
| Kiremit / çatı | `#C9623F` · `#A84D33` (gölge) |
| Taş / parke | `#C8B79D` · `#B9A48C` · `#A38F78` · derz `#8C7964` |
| Yeşil (çınar, saksı) | `#5E9B5A` · `#467F47` · `#2F5E35` |
| Çiçek | sardunya `#E8504A` · pembe `#FF8FB1` · beyaz `#FFF6E8` · sarı `#F2B630` |
| Vurgu (tasma, UI) | kırmızı `#E8504A` · mavi `#3F8FD9` · yeşil `#3FAE6A` · altın `#F2B630` · mor `#A368D8` · pembe `#FF8FB1` |
| Dış hat | `#3B2A20` (sıcak koyu kahve) — koyu karakterlerde `#1D1820` |
| Pembe (burun, kulak içi, yanak) | burun `#F28A9A` · kulak içi `#F6B3BF` · yanak `#FF8FA3` (%45) |

Kural: saf siyah (`#000`) ve saf beyaz (`#FFF`) **çizimde kullanılmaz** (göz parıltısı hariç). Beyaz kedi bile `#FBF7F1`.

## 4. Çizgi (outline)

- **Karakterler:** tek parça siluet dış hattı, **2,4 px @1x** (mantıksal birim), renk `#3B2A20`, köşeler yuvarlak (`join: round`).
  İç çizgi yok: siluet önce dış hat rengiyle biraz büyük çizilir, sonra renkler üstüne (bkz. `cats.ts → outlinePass`).
  Arka bacaklar / arkadaki kulak ayrı hatlıdır ve ana renkten **%18 koyu** (derinlik).
- **Sahne nesneleri (ev kapısı, kap, minder):** 2 px, aynı renk.
- **Arka plan (evler, ağaç, cami):** dış hat yok veya **1–1,5 px, %50 opak** — karakterler her zaman arka plandan daha
  "keskin" görünür. Uzak katmanlar (cami silueti, bulut) hatsız, atmosferle açılmış (ufuk rengine %40 karışık).

## 5. Gölgelendirme

- **İki ton yeter:** ana renk + alt-sağda lavanta gölge elipsi (`#6B4A7A` %16) + üst-solda sıcak parlama (`#FFF1D0` %22).
  Gölge ve parlama şeklin içine maskelenir (taşmaz).
- Göbek / ağız çevresi bir ton açık (cinsin "açık" rengi).
- Gradyan sadece gökyüzünde ve büyük ışık halelerinde. Karakterlerde gradyan yok.

## 6. Oranlar (karakterler)

- **Kafa büyük:** kafa genişliği ≈ gövde yüksekliğinin **1,3 katı**; ayakta kafa, toplam boyun ~%45'i.
- **Yuvarlak:** gövde elips, bacaklar kısa ve kalın uçlu (pati yuvarlak), kuyruk kalın ve uçta kıvrık.
- **Yüz 3/4 dönük:** gövde yandan, yüz izleyiciye yarı dönük (iki göz görünür) — sıcaklık ve bağ kurma.
- **Gözler:** büyük oval, koyu bebek + renkli halka + **2 beyaz parıltı** (büyük sol üst, küçük sağ alt). Mutlu/uyku hâlinde
  `^ ^` / `‿ ‿` yaylar.
- **Yanak allığı** her karakterde (pembe, %45). Ağız küçük "w".
- Tombulluk (kedi tokluğu 1–5) gövdeyi **yatayda %7, dikeyde %3,5** büyütür; kafa oranı korunur.

## 7. Hareket

- Yumuşak ve esnek: zıplamada "esneme-sıkışma" (squash & stretch), konmada %8 yassılma.
- Bekleme hâlinde bile canlı: kuyruk kıpırdar, göz kırpar, kulak oynar (seyrek, rastgele aralıklarla).
- Hız: yürüyüş yavaş (~40 px/sn), "zoomies" hızlı (~260 px/sn) — karşıtlık komiktir.

## 8. Tipografi

- Nick: `BitmapText` (`HalayNick`), kalın, beyaz + koyu kontur; arka planda yarı saydam **tasma rengi** etiket
  (kedi ile nick'in bağı görülsün). Asla 13 px'ten küçük değil.
- Başlık / duyuru: `HalayUi` (Arial Black tabanlı) — kısa, BÜYÜK HARF, Türkçe karakterler (`İ`, `Ş`, `Ğ`) doğru.
- Emoji sadece HUD duyurularında (sistem fontu); BitmapText içinde emoji kullanmayın (atlas glifi yok) — yerine minik
  ikon sprite'ı (pati, kalp, çan).

## 9. Yapılacaklar / yapılmayacaklar

**Yap**
- Her köşeye en az bir "mahalle" öğesi: çay bardağı, cumba, saksı, çamaşır ipi, çınar, sokak lambası.
- Hediye etkisi ekranda sabit ve açık yazılı (kumar algısı yok).
- Kalabalıkta (60 karakter) okunabilirlik: derinlik şeritleri, öndekiler büyük, nick etiketleri sırayla.
- `low` kalitede arka plan tamamen statik; animasyon karakterlerde.

**Yapma**
- Hayvana zarar, korku, kavga, hastalık **asla** gösterme. "Düello" iki neşeli kedi çetesinin oyunudur.
- Gerçek bağış / mama yardımı / hayır kurumu iddiası yok ("mama" oyun içi bir ödüldür).
- Rastgele ödül, çark, sandık yok. Görünüm (cins, tasma) oyuncu anahtarından deterministik.
- Serbest sohbet metnini ekrana yazma — sadece komut sonucu (ör. seçilen cinsin sabit adı) ve temizlenmiş nick.
- Neon, saf siyah gölge, sert kontrast, gerçekçi doku. Telifli müzik / ses dosyası.

## 10. Teknik notlar

- Karakterler açılışta procedural çizilip **tek atlas**a pişirilir (≤ 2048²). Gerçek sprite'lar aynı kare adlarıyla
  `assets/sprites/<köşe>/atlas.json` üzerinden kare kare ezilebilir (bkz. ilgili `cats.ts` / `characters.ts` başlığı).
- Arka plan bir kez dokuya pişirilir; sadece bulut, çamaşır, buhar gibi küçük katmanlar ayrı sprite (medium/high'da oynar).
- Filtreler (bloom vb.) sadece `high` kalitede.
