"""Build the county map and sight corrections from public DataV boundary files.

python tools/build_localities.py --source /path/to/download-cache [--download]
The cache contains province/{code}.json, prefecture/{code}.json and optional
county/{code}.json (higher-resolution boundaries for directly administered counties).
"""
import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
import json
import math
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
PROVINCES = "11 12 13 14 15 21 22 23 31 32 33 34 35 36 37 41 42 43 44 45 46 50 51 52 53 54 61 62 63 64 65".split()
MUNICIPALITIES = {"11", "12", "31", "50"}
# Cross-source identifiers reviewed for the same visitor destination. A district's
# different attractions and individual parts of serial properties remain separate.
ALIASES = {
    "wh-439": "poi-8f9393edb40a",
    "wh-880": "poi-a3a14766b24e", "wh-1541": "poi-df76fed7caa3",
    "wh-1114": "poi-8f28c1046ca4", "wh-1003": "poi-6376b05dddb0",
    "wh-912": "poi-73734d1e23c4", "wh-811": "poi-fceb3d80be80",
    "wh-547": "poi-a61d95dccc36", "wh-1039": "poi-53ebf4ea4427",
    "wh-1112": "poi-5d0d9c77b6c8", "wh-441": "poi-9efe6bacd054",
}
CITY_GUIDE = "https://www.cqyz.gov.cn/bm_229/qwhlyw/"
MUNICIPAL_GUIDE = "https://whlyw.cq.gov.cn/hdjl_221/xzzq/202601/t20260106_15295212.html"
# WGS84 visitor landmarks, identifiers independent of labels and administrative changes.
CHONGQING = [
    ("hongyadong", "洪崖洞", 106.5753, 29.5651, "渝中区", "洪崖洞民俗风貌区", "沿嘉陵江岸依崖而建的吊脚楼群，上接沧白路，下临嘉滨路。", "从江边看建筑全貌，再沿步道上到沧白路。两条路在不同高度，约见面时写清入口。"),
    ("jiefangbei", "解放碑", 106.5734, 29.5602, "渝中区", "人民解放纪念碑 抗战胜利纪功碑", "纪念碑立在渝中半岛的步行街中央，几条商业街从碑下交汇。", "从临江门方向步行到碑下，再沿民族路往洪崖洞，坡路较多。"),
    ("chaotianmen", "朝天门广场", 106.5841, 29.5696, "渝中区", "朝天门 两江交汇", "广场在渝中半岛尖端，面对长江与嘉陵江交汇处，也能望见两岸的码头。", "若接着乘船，请先核对码头编号和登船入口，江边步道与广场存在高差。"),
    ("cableway", "长江索道", 106.57915, 29.56064, "渝中区", "长江索道北站 新华路", "索道连接渝中区新华路与南岸区上新街，车厢从两岸楼群之间横渡长江。标记设在北站。", "安排单程体验时，把南岸的龙门浩老街接在下站之后，可以少走一段回头路。"),
    ("museum", "重庆中国三峡博物馆", 106.54663, 29.5649, "渝中区", "三峡博物馆 重庆博物馆", "博物馆面向人民广场，馆藏和常设展览呈现三峡地区的自然环境、考古发现与巴渝历史。", "与广场对面的人民大礼堂可安排在同一段行程，进馆前查看馆方预约及开馆安排。"),
    ("auditorium", "重庆市人民大礼堂", 106.55029, 29.56441, "渝中区", "重庆人民大礼堂 人民广场", "绿色圆顶的大礼堂位于人民广场东侧，台阶、广场与对面的博物馆形成一条步行轴线。", "从广场中央适合看整座建筑；若想参观室内，出发前查看礼堂活动安排。"),
    ("liziba", "李子坝轨道观景平台", 106.53441, 29.5558, "渝中区", "李子坝轻轨穿楼 李子坝观景台", "嘉陵江边的观景平台可以看到轨道交通2号线列车穿过楼内车站。", "在滨江路一侧的平台等候列车；想体验车内视角，可把李子坝站加入下一段乘车行程。"),
    ("ciqikou", "磁器口古镇", 106.4497, 29.5812, "沙坪坝区", "磁器口 瓷器口", "嘉陵江边的老码头街区，石板街巷沿坡地通向江岸。", "从磁器口站进入古镇步行，主街游人多，可从支巷下到码头再折返。"),
    ("eling", "鹅岭公园", 106.5319, 29.5523, "渝中区", "鹅岭 瞰胜楼", "鹅岭位于长江与嘉陵江之间的山脊，园内的步道和瞰胜楼可从高处眺望山城。", "从鹅岭站上行入园；若再去李子坝，可按下坡方向安排，留意园内台阶。"),
    ("huguang", "重庆湖广会馆", 106.58347, 29.56083, "渝中区", "湖广会馆 禹王宫", "靠近东水门的会馆建筑群保留戏楼和院落，记录清代移民与长江商贸的历史。", "参观后可沿东水门附近的步道看长江，把会馆与白象街放在同一段步行路线。"),
]

def read(path):
    return json.loads(path.read_text(encoding="utf-8"))

def write(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

def is_direct(code):
    return code[2:4] == "90"

def download(cache, level, codes):
    def get(code):
        path = cache / level / (code + ".json")
        if path.exists():
            return
        suffix = "" if level == "county" else "_full"
        url = f"https://geo.datav.aliyun.com/areas_v3/bound/{code}{suffix}.json"
        req = Request(url, headers={"User-Agent": "TwoTravellers-Atlas/1.0"})
        for attempt in range(3):
            try:
                with urlopen(req, timeout=45) as response:
                    raw = response.read()
                assert json.loads(raw)["features"]
                path.write_bytes(raw)
                return
            except (OSError, ValueError):
                if attempt == 2:
                    raise
    (cache / level).mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(get, sorted(codes)))

@lru_cache(maxsize=90000)
def wgs(lon, lat):
    # Local inverse of the GCJ-02 offset used in DataV's source geometries.
    # One more iteration corrects the residual error from the initial estimate.
    x, y = lon, lat
    for _ in range(2):
        dx, dy = x - 105, y - 35
        common = (20 * math.sin(6 * dx * math.pi) + 20 * math.sin(2 * dx * math.pi)) * 2 / 3
        lat_delta = -100 + 2*dx + 3*dy + .2*dy*dy + .1*dx*dy + .2*math.sqrt(abs(dx)) + common
        lon_delta = 300 + dx + 2*dy + .1*dx*dx + .1*dx*dy + .1*math.sqrt(abs(dx)) + common
        lat_delta += (20*math.sin(dy*math.pi) + 40*math.sin(dy*math.pi/3) + 160*math.sin(dy*math.pi/12) + 320*math.sin(dy*math.pi/30))*2/3
        lon_delta += (20*math.sin(dx*math.pi) + 40*math.sin(dx*math.pi/3) + 150*math.sin(dx*math.pi/12) + 300*math.sin(dx*math.pi/30))*2/3
        phi = math.radians(y)
        ellipsoid = 1 - .00669342162296594323*math.sin(phi)**2
        y = lat - math.degrees(lat_delta*ellipsoid**1.5/(6378245*(1-.00669342162296594323)))
        x = lon - math.degrees(lon_delta*math.sqrt(ellipsoid)/(6378245*math.cos(phi)))
    return [round(x, 5), round(y, 5)]

def polygons(geometry):
    if geometry["type"] == "Polygon":
        return [geometry["coordinates"]]
    if geometry["type"] == "MultiPolygon":
        return geometry["coordinates"]
    raise ValueError(geometry["type"])

def convert(geometry):
    polys = [[[wgs(*xy[:2]) for xy in ring] for ring in poly] for poly in polygons(geometry)]
    return {"type":"Polygon","coordinates":polys[0]} if len(polys)==1 else {"type":"MultiPolygon","coordinates":polys}

def bbox(geometry):
    points = [xy for poly in polygons(geometry) for xy in poly[0]]
    xs, ys = zip(*points)
    return [min(xs), min(ys), max(xs), max(ys)]

def in_ring(x, y, ring):
    inside = False
    ax, ay = ring[-1]
    for bx, by in ring:
        if (ay > y) != (by > y) and x < (bx-ax)*(y-ay)/(by-ay)+ax:
            inside = not inside
        ax, ay = bx, by
    return inside

def contains(area, x, y):
    geometry, (w, s, e, n) = area
    if not w <= x <= e or not s <= y <= n:
        return False
    return any(in_ring(x,y,poly[0]) and not any(in_ring(x,y,r) for r in poly[1:]) for poly in polygons(geometry))

def distance(a, b):
    lat1, lat2 = math.radians(a["lat"]), math.radians(b["lat"])
    dx = math.radians(b["lon"]-a["lon"])*math.cos((lat1+lat2)/2)
    return 6371*math.hypot(dx, lat2-lat1)

def build(cache, fetch):
    places = {p["id"]:p for filename in ("atlas.json", "extra.json") for p in read(ROOT/filename)}
    if fetch:
        download(cache, "province", [p+"0000" for p in PROVINCES])
    counties, county_shapes, prefecture_shapes = {}, {}, {}
    chunks = defaultdict(dict)
    for province in PROVINCES:
        province_code = province+"0000"
        province_id = "cn-"+province_code
        features = read(cache/"province"/(province_code+".json"))["features"]
        children = [str(f["properties"]["adcode"]) for f in features if f["properties"].get("childrenNum") and f["properties"].get("level")=="city"]
        if fetch:
            download(cache, "prefecture", children)
            download(cache, "county", [str(f["properties"]["adcode"]) for f in features if is_direct(str(f["properties"]["adcode"])) and province=="46"])
        for pcode in children:
            features.extend(read(cache/"prefecture"/(pcode+".json"))["features"])
        for f in features:
            prop = f["properties"]
            code = str(prop.get("adcode", ""))
            if not code.isdigit() or len(code) != 6:
                continue
            pid = "cn-"+code
            if prop.get("level") != "district" and not is_direct(code):
                if prop.get("level") == "city" and pid in places:
                    g = convert(f["geometry"])
                    prefecture_shapes[pid] = g, bbox(g)
                continue
            single = cache/"county"/(code+".json")
            if single.exists():
                f = next(item for item in read(single)["features"] if str(item["properties"]["adcode"]) == code)
            g = convert(f["geometry"])
            box = bbox(g)
            if pid in counties:
                raise ValueError(f"duplicate county {pid}")
            chunks[province][pid] = g
            county_shapes[pid] = g, box
            lon, lat = wgs(*prop["center"])
            pref_id = "cn-"+str(prop["parent"]["adcode"])
            parent = places[province_id]["name"]
            item = dict(id=pid,name=prop["name"],type="county",country="中国",countryCode="CN",lon=lon,lat=lat,
                        provinceId=province_id,region=parent,countyChunk="counties-"+province+".json",bbox=box)
            if pref_id != province_id:
                item["prefectureId"] = pref_id
                parent = places[pref_id]["name"]
            item.update(parent=parent,parentName=parent)
            counties[pid] = item
        write(ROOT/("counties-"+province+".json"), chunks.pop(province))
    new_sights = []
    for slug, name, lon, lat, district, alias, overview, tip in CHONGQING:
        source = MUNICIPAL_GUIDE if district == "沙坪坝区" else CITY_GUIDE
        new_sights.append(dict(id="poi-cq-"+slug,name=name,alias=alias,type="sight",country="中国",countryCode="CN",provinceId="cn-500000",
                               region="重庆市",parent=district,lon=lon,lat=lat,overview=overview,tip=tip,guideUrl=source,
                               tipSource=source,tipSourceLabel="重庆市文化旅游资料"))
    review = read(ROOT / "tools/sight_review.json")
    wuhan = []
    for item in review["wuhan"]:
        lon, lat = wgs(*item["gcj"])
        sight = dict(id="poi-wh-"+item["slug"], type="sight", countryCode="CN", country="中国",
                     provinceId="cn-420000", prefectureId="cn-420100", region="湖北省", parent=item["district"],
                     name=item["name"], alias=item["alias"], lon=lon, lat=lat, overview=item["overview"], tip=item["tip"],
                     guideUrl="https://english.wuhan.gov.cn/travel/", coordinateSource="https://www.amap.com/place/"+item["poi"])
        wuhan.append(sight)
    new_sights.extend(wuhan)
    # The original two-palace heritage marker was in Shenyang. Keep that
    # identifier there and make the Beijing component independently selectable.
    lon, lat = wgs(116.397029, 39.917839)
    new_sights.append(dict(id="poi-bj-forbidden-city", name="北京故宫", alias="故宫博物院 紫禁城 北京故宫博物院",
                           type="sight", countryCode="CN", country="中国", provinceId="cn-110000", region="北京市", parent="东城区",
                           lon=lon, lat=lat, mapAnchor="故宫博物院宫内", coordinateSource="https://www.amap.com/place/B000A8UIN8",
                           guideUrl="https://www.dpm.org.cn/", heritageUrl="https://whc.unesco.org/en/list/439/",
                           overview="故宫位于北京老城中轴线上，宫殿自午门沿中轴向北展开。它与沈阳故宫同属明清故宫世界遗产。",
                           tip="从午门向北穿过外朝和内廷，由神武门出宫后可继续步行至景山。"))
    for item in new_sights:
        places[item["id"]] = item
    # Use the Chinese component of this transnational serial property for the
    # Chinese atlas. The upstream collection-wide point is in Kazakhstan.
    silk_road = "wh-1442"
    component = dict(lon=108.85722,lat=34.30444,alias="汉长安城未央宫遗址",
                     overview="丝绸之路长安—天山廊道跨越中国、哈萨克斯坦和吉尔吉斯斯坦。此处标记西安市的汉长安城未央宫遗址，为这项系列世界遗产的组成部分。")
    places[silk_road].update(component)
    parents, patches = {}, {silk_road:component}
    for old_id, stable_id in ALIASES.items():
        old, dest = places[old_id], places[stable_id]
        patch = dict(heritageUrl=old["heritageUrl"], alias=" ".join(filter(None,(dest.get("alias"),old["name"],old.get("alias")))))
        if len(dest.get("overview",""))<35:
            patch["overview"] = old["overview"]
        patches[stable_id] = patch
    for pid, name in review["names"].items():
        current = places[pid]
        if current["name"] != name:
            patch = patches.setdefault(pid, {})
            patch["alias"] = " ".join(filter(None, (patch.get("alias", current.get("alias")), current["name"])))
            patch["name"] = name
    for pid, fields in review["patches"].items():
        patch = patches.setdefault(pid, {})
        if fields.get("alias"):
            fields = dict(fields, alias=" ".join(filter(None, (patch.get("alias", places[pid].get("alias")), fields["alias"]))))
        patch.update(fields)
    for pid, point in review["points"].items():
        if "gcj" in point:
            lon, lat = wgs(*point["gcj"])
            source = "https://www.amap.com/place/" + point["poi"]
        else:
            lon, lat = point["wgs"]
            source = point["source"]
        patches.setdefault(pid, {}).update(lon=lon, lat=lat, mapAnchor=point["anchor"], coordinateSource=source)
    for pid, fields in patches.items():
        places[pid].update(fields)
    # Rebuild legacy auto-generated nearby lists against canonical IDs only.
    active_sights = [p for p in places.values() if p["type"]=="sight" and p["id"] not in ALIASES]
    by_county = defaultdict(list)
    for p in places.values():
        if p.get("countryCode")!="CN":
            continue
        pid=p["id"]
        if p["type"] in ("sight","city"):
            if p.get("taiwan") or (p["type"]=="city" and pid not in ("city-1159149085", "city-1159151629")):
                parents[pid] = {"provinceId":"cn-710000"}
                continue
            if pid in ("city-1159149085","city-1159151629"):
                parents[pid]={"provinceId":"cn-"+("820000" if pid=="city-1159149085" else "810000")}
                continue
            if pid == "wh-1110":
                parents[pid] = {"provinceId":"cn-820000"}
                continue
            # This island park in Shinan District is outside the generalized coastline.
            match = "cn-370202" if pid=="poi-6ebad1d63e12" else next((k for k,g in county_shapes.items() if contains(g,p["lon"],p["lat"])), None)
            if match:
                c = counties[match]
                parents[pid] = {k:c[k] for k in ("provinceId","prefectureId") if k in c}
                parents[pid]["countyId"] = match
                if p["type"]=="sight" and pid not in ALIASES:
                    by_county[match].append(p)
            else:
                pref = next((k for k,g in prefecture_shapes.items() if contains(g,p["lon"],p["lat"])),None)
                if pref:
                    parents[pid]={"provinceId":pref[:5]+"0000","prefectureId":pref}
        elif p.get("taiwan"):
            parents[pid] = {"provinceId":"cn-710000"}
    for p in new_sights:
        p.update(parents.get(p["id"], {}))
        # The plaza/observation deck can lie on the water-side of a generalized boundary.
        district_id = next(k for k,c in counties.items() if c["provinceId"]==p["provinceId"] and c["name"]==p["parent"] and (not p.get("prefectureId") or c.get("prefectureId")==p["prefectureId"]))
        old = parents.get(p["id"], {}).get("countyId")
        if old and old!=district_id:
            by_county[old].remove(p)
        if old!=district_id:
            by_county[district_id].append(p)
        p["countyId"]=district_id
        parents[p["id"]] = {key:p[key] for key in ("provinceId","prefectureId","countyId") if key in p}
    for p in active_sights:
        if "距标记约" in p.get("sights","") or p in new_sights:
            near = sorted((distance(p,q),q["name"]) for q in active_sights if q["id"] != p["id"])[:2]
            nearby = "、".join(f"{name}（直线约 {max(1,round(km))} 公里）" for km,name in near if km<=100)
            if p in new_sights:
                p["sights"]=nearby
            else:
                patches.setdefault(p["id"],{})["sights"]=nearby
    for pid,c in counties.items():
        existing = places.get(pid,{})
        local=by_county[pid]
        if local and not existing.get("sights"):
            c["sights"]="区划内已收录："+"、".join(p["name"] for p in sorted(local,key=lambda p:distance(c,p))[:6])+"。"
        if not local and not existing.get("sights"):
            nearest = min(active_sights, key=lambda p:distance(c,p))
            km = round(distance(c,nearest))
            if km<=65:
                c["sights"]=f"附近已收录的景点有{nearest['name']}，距{c['name']}行政中心直线约 {max(1,km)} 公里。"
        if not existing.get("overview"):
            where = [c["region"],c["parent"]] if c["region"]!=c["parent"] else [c["region"]]
            neighbors=sorted((distance(c,other),other["name"]) for other in counties.values() if other["id"]!=pid and other["provinceId"]==c["provinceId"])[:2]
            c["overview"]=f"{c['name']}位于{''.join(where)}。附近的县级行政中心有"+"、".join(f"{n}（直线约 {max(1,round(km))} 公里）" for km,n in neighbors)+"。"
    # City cards reuse actual selectable markers and retain separate points for distinct venues.
    by_city = defaultdict(list)
    municipalities = {"cn-"+code+"0000": "cn-"+code+"0100" for code in MUNICIPALITIES}
    for sight in active_sights:
        pid = sight["id"]
        ancestors = parents.get(pid, {})
        city = ancestors.get("prefectureId") or municipalities.get(ancestors.get("provinceId"))
        if not city and sight.get("taiwan"):
            city = next((key for key,p in places.items() if p["type"]=="prefecture" and p.get("taiwan") and p["name"]==sight.get("parent")),None)
        if city:
            by_city[city].append(sight)
    for city, sights in by_city.items():
        index_order = [s["id"] for s in wuhan] if city=="cn-420100" else []
        sights.sort(key=lambda s: (index_order.index(s["id"]) if s["id"] in index_order else len(index_order),
                                    0 if s.get("heritageUrl") else 1, distance(s,places[city]),s["id"]))
        patches.setdefault(city,{})["sightIds"] = [s["id"] for s in sights]
    index={"counties":list(sorted(counties.values(),key=lambda p:p["id"])),"sights":new_sights,"parents":parents,"aliases":ALIASES,"patches":patches}
    write(ROOT/"china-localities.json", index)
    print(f"{len(counties)} counties, {len(PROVINCES)} chunks, {len(new_sights)} new sights, {len(ALIASES)} aliases")
    missing = [p["name"] for p in active_sights if p["id"] not in parents]
    print("Sights outside matching regional boundaries:", ", ".join(missing))

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source",required=True,type=Path)
    parser.add_argument("--download",action="store_true")
    args=parser.parse_args()
    build(args.source,args.download)
