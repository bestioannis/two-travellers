# 地图与旅行资料

本版地点目录整理于 2026 年 11 月 16 日。去过、想去和手记由使用者自行添加，目录中的推荐目的地不会自动生成旅行记录。

## 底图与行政区

- 世界底图、海外省州边界、城市中心与多语言名称来自 [Natural Earth 1:10m Cultural Vectors](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/)。Natural Earth 将这些数据置于[公有领域](https://www.naturalearthdata.com/about/terms-of-use/)。本应用将坐标转换为等距圆柱投影并简化线段，精度适合旅行浏览。一级区划按 Natural Earth 的行政地理版本展示，部分国家可能已有后续区划调整。部分很小的国家没有可单独显示的省州。
- 中国省级及地级轮廓、行政编码与标记中心使用阿里云 [DataV GeoAtlas](https://datav.aliyun.com/portal/school/atlas/area_selector) 的[省级集合](https://geo.datav.aliyun.com/areas_v3/bound/100000_full.json)及各省级文件。保留 34 个省级区域。地级图层有 333 个地级行政区及北京、天津、上海、重庆四个直辖市入口。沿用快照中的行政区名称和边界，县、区、省直管县级市等不单列。
- 全球 1,096 个城市标记选取国家或地区首府、大城市、地图骨干城市并补充部分历史名城和旅行目的地。中国内地城市由地级图层承载。省级目的地和同名城市可分别记录。地图轮廓用于旅行标记，不用于导航或行政界线认定。

## 旅行介绍与景点

- 主要城市另有本项目编写的中文路线提示。部分地点的简介、景点名称和坐标节选或改编自[中文维基导游](https://zh.wikivoyage.org/)的 [2026 年 11 月数据转储](https://dumps.wikimedia.org/zhwikivoyage/20261101/)，按 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 使用并以相同许可提供这些改编内容。原词条及该页作者可由每条记录中的 `guideUrl` 或 `contextUrl` 到达，点击词条的“查看历史”即可查看贡献者记录。处理包含繁简转换、提取简介与景点条目、缩短文字、按距离匹配和排版。
- 世界遗产名称、类别、入选年份、代表坐标及中国部分遗产简介来自 UNESCO 的 [World Heritage List（WHC001）](https://data.unesco.org/explore/dataset/whc001/) 和[世界遗产中心](https://whc.unesco.org/en/list/)，按 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 使用。经过字段选取、节录、名称整理与距离计算的这些内容沿用相同许可。跨区域或系列遗产可以有多个遗产点；地图标记只代表其中一处，附近景点按与各组成点的大致直线距离计算。
- 中国景点图层含 61 项世界遗产和 354 个来自维基导游的景点标记。遗产项目与导游中的单体景点有时描述同一个建筑群的不同范围。名称相近时可打开来源查看具体范围。
- 对没有本地旅行指南的地点，显示所在地、地理纬度带、按可用资料生成的邻近景点，以及部分国家的地理或历史背景。国家背景在文字中明确标出。详情内可继续打开在线百科和旅行指南。离线目录不提供实时票价、预约余量和开放时间。

## 放大后的边界

世界底图使用 Natural Earth 1:10m [国家边界](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/)与[一级区划轮廓](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-1-states-provinces/)原始矢量。中国地区还使用 DataV 各行政编码对应的独立文件，例如[浙江省](https://geo.datav.aliyun.com/areas_v3/bound/330000.json)和[杭州市](https://geo.datav.aliyun.com/areas_v3/bound/330100.json)。每个区域在独立文件和同一行政区的集合文件之间选取顶点较多的一份，保留该来源中的各个岛屿、多边形与内部环。资料本身的制图比例尺决定了可见细节。

高精度边界保留 2,263,286 个顶点，导出时保留六位小数坐标，小岛和曲折的边界均由数据源提供。30 个按地理位置分组的数据文件合计约 47 MB，地图根据视野按需读取。视野索引还包含 249 个国家或地区的名称及标签坐标。国旗与图例根据国家或地区编码关联；没有正式编码的地理对象使用内部标识。

### 由同一批源数据重新生成

先准备下列文件，放在应用目录之外的一个源数据目录中。

- Natural Earth 三份原始 ZIP 分别保存为 `admin_0_countries.zip`、`admin_1_states_provinces.zip`、`populated_places.zip`。保留压缩包内的原始文件名。
- DataV 全国省级集合保存为 `china.json`，各省地级集合保存为 `cn-省级六位编码.json`。367 份各区划独立文件放在 `cn-detail/六位行政编码.json`。
- 应用目录包含既有的 `atlas.json` 和 `world.json`。安装 Python `pyshp` 后，从应用根目录运行 `python datasets/build_detail.py /绝对路径/源数据目录 .`。脚本更新目录中的国家编码，并重建 `detail/` 中的视野索引和边界分块。

## 自然地理底图

山脉起伏与地表颜色来自 Natural Earth 的 [Cross-blended Hypsometric Tints with Shaded Relief](https://www.naturalearthdata.com/downloads/10m-raster-data/10m-cross-blend-hypso/)（1:10m，HYP_LR_SR 3.2.0）。它将地形晕渲与按地势和气候调整的分层设色结合。原始图像为 WGS84 等距圆柱投影、16,200 × 8,100 像素；应用内的世界全图采用 4,096 × 2,048 像素 JPEG。

水系来自 Natural Earth 1:10m 的[河流与湖心线](https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-rivers-lake-centerlines/)与[湖泊、水库](https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-lakes/) 5.0.0。保留 1,214 个河流或运河要素与 1,355 个湖泊、水库等水面要素，按原始制图等级供不同缩放级别选择。湖心线是用于连接河网的辅助线，地图在湖面内省略这些线条。两类底图均来自 [Natural Earth 公有领域资料](https://www.naturalearthdata.com/about/terms-of-use/)。

中国视图另截取东经 72° 至 136°、北纬 15° 至 55° 的原分辨率地形（2,880 × 1,800 像素），覆盖上述范围内的大陆、台湾及附近岛屿。范围外使用世界全图。两幅影像取自同一份地形数据。

## 街道与旅行记录图层

应用按当前视野从 [OpenFreeMap](https://openfreemap.org/) 加载 [OpenMapTiles](https://openmaptiles.org/) 格式的 [OpenStreetMap](https://www.openstreetmap.org/copyright) 矢量图块，用于卫星影像上的地名、道路和轨道交通叠加层。放大超过源图块分辨率后继续绘制同一批矢量要素。服务请求包含图块坐标。个人手记、日期和去过或想去的标记保存在原有旅行册中。

国家及地区目录将 Natural Earth 国界按地区编码合并，保留同一目的地下已有地点记录的索引。台湾图层含 22 个县市和 64 个主要景点。县市边界来自[国土测绘中心行政区界线](https://data.gov.tw/dataset/7442)，参照 2025 年县市边界。景点名称、坐标与部分介绍来自[交通部观光署观光资讯资料库](https://data.gov.tw/dataset/7777)。县市与景点资料按[政府资料开放授权条款第 1 版](https://data.gov.tw/license)使用，已简化边界、转换文字并整理旅行提示。

海南地级市视图提供海口、三亚、三沙、儋州和 15 个省直辖县级行政区。三沙标记定位到永兴岛，县级行政区按实际层级统计。[海南省政府区划资料](https://www.hainan.gov.cn/hainan/zcfw/202104/70cab629a2b54696a5460b7f695e7a8d/files/0bd14404d150488da33e9dc619a77a5c.pdf#page=22)。

海南省直辖县级行政区、香港十八区和澳门八个区域的多边形来自[阿里云 DataV 行政区划边界](https://datav.aliyun.com/portal/school/atlas/area_selector)。地铁与轻轨线路、颜色和车站来自 [OpenStreetMap Subway Validator](https://maps.mail.ru/osm/tools/subways/latest/) 2026-11-16 的全球网络快照。几何和颜色均由 OpenStreetMap 贡献者维护，遵循 [ODbL](https://www.openstreetmap.org/copyright)。线路无配色时使用中性灰。数据按视野分块读取，普通铁路使用独立开关。


## 卫星地球与目的地旅行提示

球形地图由 MapLibre GL JS 6.19.0 渲染，按 BSD 3-Clause 授权使用，完整许可证见 maplibre-LICENSE.txt。卫星影像来自 Esri World Imagery，署名包括 Esri、Vantor、Earthstar Geographics 和 GIS User Community。影像随视野按需加载，分辨率与拍摄日期随区域不同。

travel-tips.json 包含 148 条目的地提示。中文维基导游的改写内容保留每篇文章的修订链接，遵循 CC BY-SA 4.0 授权；遗产景点另附 UNESCO 世界遗产中心资料链接。应用以本文件中的专属提示替换对应旧文本，并隐藏高频重复的默认旅行提示。尚无专属提示的地点保留旅行指南入口。海南及港澳的县区边界已改用 DataV 各行政区单独文件中的精细坐标。


## 旅行城市、航线、星空与铁路概览（2026-11-19）

旅行城市层使用 tourist-cities.json 中的 538 个目的地，按国家的主要旅游门户、历史文化城市与度假目的地整理，保留对应 Wikivoyage 国家指南链接供核对。这是精选目录，不是客流排名，也不表示未列出的城市不值得旅行；既有记录不会删除。

足迹页面固定使用卫星底图。海外城市与省州的对应关系采用同一国家内 Natural Earth 行政区多边形的包含关系。

星空背景取自 NASA Scientific Visualization Studio 的 [Deep Star Maps 2020](https://svs.gsfc.nasa.gov/4851/)，采用真实恒星资料制作的全天星图（NASA/Goddard Space Flight Center Scientific Visualization Studio；Gaia / ESA）。这是固定背景图，不是实时天文定位。

铁路低缩放概览来自 [Natural Earth 1:10m Railroads](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_10m_railroads.geojson)，公有领域数据。应用简化为概览线，放大时渐隐并由 OpenStreetMap 矢量铁路接替。铁路与地铁均从缩放级别 5 开始显示；铁路统一金色实线，不代表班次或运营状态。

2026-11-27 的航线快照采用 [WhatFliesWhere 航线明细](https://whatflieswhere.com/data/routes) 与[机场资料](https://whatflieswhere.com/data)，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用。应用精简字段、配对都市机场、翻译部分城市名，并按出发方向绘制大圆航线。机场所属都市代码补自 [AirportMiles](https://airportmiles.com/downloads/airports.json)（CC0）。航线含已公布、计划开航或恢复的班次。季节间歇、尚待核验的班次及部分机场连接可能缺失。地图与统计仅采用有明确两端机场的路线，个别机场资料页的汇总数会略高。国内与国际及地区按两端机场所在航空市场划分。中国内地往返港澳台归入「国际及地区」。

站内阅读资料依据目录既有地点介绍与中文维基导游旅行目的地文章整理、节选和改写。place-reading.json 保留文章修订编号，阅读卡片「资料来源」可核对相应修订，维基导游内容及改写遵循 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。地名显示使用简体中文及大陆常用简称，数据记录仍以原地点编号关联。

## 内地区县和重庆主城景点

内地 31 个省级行政区的区县层共收录 2,844 个县级行政区，按六位区划代码标识。采用[阿里云 DataV 区域边界](https://datav.aliyun.com/portal/school/atlas/area_selector)的省、市两级下辖区域文件及海南省直辖县级行政区单独边界文件。区划名称、数量和边界按这份资料统计，尚未反映其发布后发生的撤并和设区。县级覆盖率的分母是本图册收录数。东莞、中山、儋州、嘉峪关四个不辖县级行政区的地级市计入地级覆盖率。港澳分区和台湾县市沿用上节列出的独立资料。

区县边界保留源多边形、孔洞与分岛，依照 [DataV 坐标说明](https://help.aliyun.com/zh/datav/datav-6-0/user-guide/map-data-format)转换至底图使用的经纬度并保留五位小数，按省拆分为 31 个按需获取的文件。介绍中的距离从资料提供的行政中心计算，均为直线距离。工具 `python3 tools/build_localities.py --source /本地缓存路径 --download` 可重建目录和分块。

重庆中心城区新增洪崖洞、解放碑、朝天门广场、长江索道北站、三峡博物馆、人民大礼堂、李子坝轨道观景平台、磁器口古镇、鹅岭公园和湖广会馆的独立标记。地点信息参考[渝中区文化旅游委](https://www.cqyz.gov.cn/bm_229/qwhlyw/)与[重庆市文化旅游委景区名录](https://whlyw.cq.gov.cn/hdjl_221/xzzq/202601/t20260106_15295212.html)。点位为游览参考位置。

颐和园等十组重合的名录条目各保留一个可浏览景点。原世界遗产编号保留为历史记录索引，游客使用的地点卡片保留原遗产资料链接。丝绸之路长安—天山廊道的中国图层标记取自跨国系列遗产的汉长安城未央宫遗址，详见[世界遗产中心分项地图](https://whc.unesco.org/en/list/1442/maps/)。

## 景点坐标、常用名与城市景点

这次检查覆盖更新前地图上全部 479 个可标记景点，均位于中国图层。354 个维基导游条目的原坐标与来源页面快照吻合，64 个台湾景点与观光署景点编号对应的坐标吻合，51 个世界遗产点与 UNESCO 原名录坐标吻合。另外核对了 10 个重庆自编景点的地点身份与地图资料。原名录可能给出整个景区的代表点，或跨城市系列遗产的一个组成部分。[维基导游](https://zh.wikivoyage.org/)、[台湾观光开放资料](https://taiwan.net.tw/)、[UNESCO 世界遗产名录](https://whc.unesco.org/en/list/)。

为查找位置偏差，另比对了公开地图地点及中文维基百科带坐标的同名条目。更新后的坐标中，原有 479 项里有 231 项在一公里内找到至少一个同名坐标，其中 170 项来自维基百科、124 项来自高德，两组重合 63 项。这个距离只表示坐标接近，无法证明落点正好在游客入口。遇到同名异地、博物馆迁址、景区多个入口时，按具体场馆和行政区核对。55 个旧景点写入了经复核的地图参考点和来源链接，24 个旧景点改用常用中文名，原名保留供搜索。涉及景区、古城或遗产群时，卡片注明所取地点。[逐项修订资料](tools/sight_review.json)。

江西省博物馆标在南昌红谷滩赣江北大道新馆，海昏侯遗址公园标在新建区园内的遗址博物馆。高德地点的 GCJ-02 经纬度经转换后写入 WGS84 地图。[江西省博物馆](https://www.jxmuseum.cn/)、[新馆地图](https://ditu.amap.com/place/B0FFGY018L)、[南昌市政府遗址公园介绍](https://www.nc.gov.cn/ncszf/rwfg/202208/8621e793af2543cbbb817e2ca2b7c1ca.shtml)、[遗址博物馆地图](https://www.amap.com/place/B0FFMAHLBA)。

更新后共有 489 个可标记景点。武汉新增黄鹤楼、湖北省博物馆、东湖听涛景区、武汉长江大桥、晴川阁、江汉关博物馆、江汉路、户部巷、归元寺和武汉大学早期建筑。北京故宫独立标记，原先位于沈阳的明清故宫标记继续对应沈阳故宫。156 个城市或台湾县市的卡片关联当地已收录的景点。武汉名单按游览地组织，其余名单根据行政归属汇总本图册收录的地点。[武汉市旅游资料](https://english.wuhan.gov.cn/travel/)、[故宫博物院](https://www.dpm.org.cn/)。

海外与中国的范围筛选使用国界和海岸多边形。为涵盖小岛及沿岸城区，china-coasts.json 另收录经坐标转换、简化的[香港海岸边界](https://geo.datav.aliyun.com/areas_v3/bound/810000.json)和[澳门海岸边界](https://geo.datav.aliyun.com/areas_v3/bound/820000.json)。
