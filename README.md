# kadikoy-walk-map

<p align="center"><img src="docs/screenshot.png" alt="Kadıköy yürüme haritası" width="420"></p>

Kadıköy İskele Meydanı'ndan yürüyerek ulaşılabilen raylı sistem ve otobüs duraklarını gösteren etkileşimli harita. Kaydırıcıyla yürüme süresini ayarladığınızda, sokak ağı üzerinden o süre içinde ulaşılabilen duraklar öne çıkar.

*An interactive map of Kadıköy, Istanbul: drag the slider to see which rail and bus stops are reachable on foot within N minutes of the ferry pier.*

## Özellikler

- 85 durak: raylı (M4, Marmaray, T3, Metrobüs) ve otobüs
- Mesafeler kuş uçuşu değil, gerçek sokak ağı üzerinden hesaplanır
- Tek dosyalık HTML çıktısı alınabilir

## Kurulum

```bash
npm install
npm run dev
```

Tek dosya HTML için:

```bash
npm run build:single   # dist-single/index.html
```

## Yapı

| Yol | Açıklama |
| --- | --- |
| `src/index.tsx` | Harita bileşeni |
| `src/stops.ts` | Duraklar ve yürüme mesafeleri (m) |
| `src/maps/kadikoy.json` | SVG katmanları: deniz, park, sokaklar, hatlar, vapur |
| `scripts/build_data.py` | `stops.ts` ve harita verisini kaynak verilerden üretir (`shapely` gerektirir) |

Veriyi yeniden üretmek için: `python3 scripts/build_data.py <çıktı> <veri-klasörü>`

## Veri kaynakları

OpenStreetMap türevi veriler (ODbL):

- Sokaklar ve parklar: [Leblat/kadikoy-map](https://github.com/Leblat/kadikoy-map)
- Kıyı çizgisi: [sahircansurmeli/istanbul-geojson](https://github.com/sahircansurmeli/istanbul-geojson)
- Raylı hatlar ve istasyonlar: [Interdimensionel-Net/Istanbul-Accessibility-Map-15minwalk](https://github.com/Interdimensionel-Net/Istanbul-Accessibility-Map-15minwalk)
- Otobüs durakları: İETT GTFS, [luna-cant-code/istanbul-gtfs](https://github.com/luna-cant-code/istanbul-gtfs)

Vapur hatları şematiktir, gerçek seyir izi değildir.
