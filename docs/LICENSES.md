# 外部アセットとライセンス

すべての外部アセットは **Poly Haven（https://polyhaven.com）の CC0 1.0（パブリックドメイン）** です。
帰属表示の義務はありませんが、出典としてここに記録します。
バイナリはリポジトリに含めず（`.gitignore`）、取得スクリプトで再現します。

| 種別 | アセットID | 用途 | 取得 / 加工 |
|---|---|---|---|
| テクスチャ | dark_wood, lacquered_cherry_wood, american_walnut_veneer, plaster…（Phase 1 分） | ロビー木部・壁 | `scripts/fetch_polyhaven.py` |
| テクスチャ | leafy_grass, rock_face, coast_sand_rocks_02, aerial_rocks_02 | 崖上の芝・岩肌・浜 | 同上（2k） |
| テクスチャ | painted_plaster_wall | 客室棟の塗装壁（法線・粗さのみ使用） | 同上 |
| テクスチャ | rough_linen | シーツ・枕・羽毛布団・ドレープの地・客室カーペットのパイル | 同上 |
| テクスチャ | waffle_pique_cotton | タオル・スリッパ | 同上 |
| テクスチャ | velour_velvet | ヘッドボード・椅子・ベッドスロー | 同上 |
| テクスチャ | long_white_tiles | 浴室の壁・床タイル | 同上 |
| テクスチャ | herringbone_parquet | 客室入口ホールの床 | 同上 |
| テクスチャ | marble_tiles | 取得のみ（汚れが強いため不採用） | 同上 |
| モデル | ArmChair_01 | 客室の窓際アームチェア | `scripts/fetch_models.py`（glTF そのまま） |
| モデル | round_wooden_table_01 | 窓際のティーテーブル | 同上 |
| モデル | vintage_suitcase | 荷物台の上のスーツケース | 同上 |
| モデル | fancy_picture_frame_01 | 廊下の額装画 | 同上 |
| モデル | tea_set_01, potted_plant_02 | ティーセット・鉢植え | Blender でデシメーション（`scripts/blender/decimate_models.py`） |
| モデル | coastal_cliff_01/02/04, coast_rocks_01, coast_land_rocks_02, rock_moss_set_01 | 海岸の崖・岩 | 同上（40–50k tris に削減） |
| 取得のみ | Sofa_01, sofa_03, GreenChair_01, ClassicNightstand_01, ClassicConsole_01, side_table_tall_01, vintage_grandfather_clock_01, mantel_clock_01, brass_vase_01, potted_plant_01, tea_set_01 | 今後のロビー小物差し替え候補 | 未使用 |

## 自作（本リポジトリのコードから生成）
- 羽毛布団：`scripts/blender/bed_cloth.py`（Blender のクロスシミュレーションで重力ドレープ → GLB）。生成物は `public/models/baked/`。
- 枕・ヘッドボードのタフティング・ベッドスロー・ドレープ・レース・タオル：`src/zones/guestroom.js` / `corridor.js` の手続き形状。
- 標識（非常口・館内案内・消火栓・新聞・パンフレット・案内冊子）：`src/assets/signs.js` の Canvas 描画。架空の名称（「伊豆日報」など）のみを使い、実在のブランドは描いていません。
- 空・海・地形・遠景の岬：`src/exterior/*` の手続き生成。

## 再取得
```bash
python3 scripts/fetch_polyhaven.py
python3 scripts/fetch_models.py
/Applications/Blender.app/Contents/MacOS/Blender -b -P scripts/blender/decimate_models.py
/Applications/Blender.app/Contents/MacOS/Blender -b -P scripts/blender/bed_cloth.py -- public/models/baked/bed_a.glb 1
/Applications/Blender.app/Contents/MacOS/Blender -b -P scripts/blender/bed_cloth.py -- public/models/baked/bed_b.glb 3
```
