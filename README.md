# 双人旅图 · Two Travellers

Muir 和 Nancy 的旅行地图。切换海外和中国，查看旅行城市及主要景点，也可以只显示想去或去过的地点。每位旅行者都有独立的标记。

正式站点：[打开双人旅图](https://bestioannis.github.io/two-travellers/)

## 本机打开

克隆仓库后，在其上级目录运行下面两行，再打开 http://localhost:8000/ 。

```sh
cd two-travellers
python3 -m http.server 8000 --bind 127.0.0.1
```

## 发布到 GitHub Pages

1. 将这个目录的内容放到你选择的 GitHub 仓库的 main 分支根目录，保留 index.html、assets 文件夹和 .nojekyll。
2. 打开仓库 Settings → Pages，选择 Deploy from a branch，再选 main 和 / (root)，保存。
3. 等 Pages 显示发布完成。从手机 Safari 打开 GitHub 给出的网址，一般为 `https://用户名.github.io/仓库名/`。
4. 从 Safari 分享菜单选「添加到主屏幕」，如出现「作为网页 App 打开」选项请开启。首次联网打开待地图加载和离线缓存完成，再尝试断网重开。

前端可独立部署，所有资源均使用项目相对路径。个人记录保存在浏览器或配置好的 Supabase 中。备份文件应存放在发布目录以外。

## 两人同步与备份

按 [双账号配置](CONFIG.md) 创建两位成员并填写 config.js。两人分别在「双人空间」登录。还可以从这里导出 JSON，或从备份恢复。旧版共同记录自动归入 Muir。已有标记、日期和文字随备份保留。

## 地图与内容

首页默认查看 Muir 在中国的地级市足迹，海外默认按国家查看。可切换 Nancy、去过或想去，再选行政层级。当地景点等下级标记可汇总到所属区域。选择「浏览地点」或搜索即可添加标记。首次安装会保存基本地图与地点索引，浏览过的详细边界、公共交通与航线资料可以离线重用。完全离线时，卫星底图会切换为边界简图。

地图边界与数据覆盖说明见 [数据来源](SOURCES.md)。

修改网页或地图数据后，从项目根目录运行 `python3 tools/update_cache.py`，把生成的 sw.js 和 release.json 随网页一起发布。已安装的旅图会在启动、回到前台及恢复联网时检查更新。如果仍看到旧界面，可从平常使用的入口打开[更新页](./update.html)。更新保留该入口已有的旅行标记。
