# Jasinga Lion River City — Interactive 3D Masterplan (500 Ha)

Visualisasi arsitektur & tata kota **Web 3D interaktif** berbasis **Three.js (WebGL)** lengkap dengan algoritma **Watertight Loop Subdivision Surface**, tekstur prosedural **PBR Seamless 4D-Torus**, pemetaan **Arc-Length & Polar UV Mapping**, langit **HDR Sky Shader + PMREM Reflections**, serta simulasi air sungai dan lalu lintas kota secara *real-time*.

## Live Demo (GitHub Pages)

- **Masterplan Utama 500 Ha (10 Zona A–J)**: [https://git-rey-08.github.io/jasinga-lion-river-city-3d/](https://git-rey-08.github.io/jasinga-lion-river-city-3d/)
- **Mode Detail Close-Up Zona B — CBD & Pusat Bisnis (55 Ha)**: [https://git-rey-08.github.io/jasinga-lion-river-city-3d/zona-b-detail.html](https://git-rey-08.github.io/jasinga-lion-river-city-3d/zona-b-detail.html)
- **Bonus — Rumah Minimalis Tropis 2 Lantai 3D**: [https://git-rey-08.github.io/jasinga-lion-river-city-3d/rumah-minimalis.html](https://git-rey-08.github.io/jasinga-lion-river-city-3d/rumah-minimalis.html)

## 10 Zona Kawasan Masterplan 500 Ha

| Kode | Nama Zona | Luas | Fitur Utama 3D |
| :--- | :--- | :--- | :--- |
| **A** | **Lion Gate & Landmark** | 20 Ha | Gapura utama 3 lengkung, 2 patung Singa Emas raksasa (*Subsurf*), boulevard 6 lajur & plaza air mancur |
| **B** | **CBD & Pusat Bisnis** | 55 Ha | Pulau bundar kanal melingkar, *Icon Tower*, 12+ menara *office cluster*, mal, hotel, MICE & 8 jembatan |
| **C** | **Hunian Premium** | 120 Ha | *Cluster villa* & *townhouse* tepi sungai, 2 *pocket lakes*, *clubhouse*, & Masjid Lingkungan berkubah emas |
| **D** | **Hunian Menengah & Karyawan** | 80 Ha | Kawasan rumah tapak terpadu, apartemen *low-rise*, pasar modern, sekolah & fasilitas warga |
| **E** | **Agro Industrial & Food Estate** | 75 Ha | Gudang pangan & *cold storage* bentang lebar ber-PLTS serta 6 silo pengolahan beras/jagung |
| **F** | **Education & Training Center** | 35 Ha | Kampus vokasi melengkung, kubah kaca *greenhouse* riset agroteknologi, kolam riset & lapangan bola |
| **G** | **Medical & Health Hub** | 25 Ha | Rumah sakit modern bersayap lengkung dengan Helipad Medis (`H`) di puncak atap & klinik spesialis |
| **H** | **Riverwalk, Danau & Resort** | 45 Ha | Danau buatan luas dengan 3 air mancur tinggi animasi, *cottage* kafe tepi air & lintasan olahraga |
| **I** | **Sport Center & Green Park** | 45 Ha | Stadion mini beratap tribun lengkung, lapangan tenis/basket, *amphitheater* & taman kota |
| **J** | **Utilities & Service Area** | 20 Ha | 4 kolam bundar instalasi WTP & IPAL, *power house* PLTS, TPS terpadu & *workshop* |

## Fitur Teknis 3D

- **Loop Subdivision Surface (`vendor/LoopSubdivision.js`)**: Menggabungkan *vertex* lintas batas UV (*watertight seam-welded*) dan mendukung peralihan *real-time* antara `0x Cage`, `1x Smooth`, dan `2x Ultra` beserta mode **Wireframe Subsurf**.
- **Seamless 4D-Torus PBR & Precision UV (`vendor/SeamlessTextures.js`)**: Tekstur periodik tanpa garis sambungan dengan *Contour Arc-Length UV*, *Polar Ring UV*, *Triplanar Metric UV*, serta tombol **Inspeksi UV Grid**.
- **Zero External CDN Dependency**: Seluruh modul Three.js dan *shader* tersimpan lokal di folder `vendor/`.
