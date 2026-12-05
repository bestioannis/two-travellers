# 开通两个人的旅行地图同步

首次打开即可在本机记地点。要让两部 iPhone 看到同一本旅行册，需要一个 Supabase 项目、两个邮箱账号，以及下面四步。两位成员共用旅行册，可以切换旅行者分别记录状态和感想；每次重访拥有单独编号。

## 1. 建立云端数据表

在 Supabase 创建专用于这本旅行册的项目，打开 SQL Editor，粘贴并运行同目录 `schema.sql`。确保项目已开启 Data API，且暴露 `public` schema。已有项目升级时，也需以项目所有者身份运行新版完整脚本。它会建立 travel_entries 和对应访问策略，把旧地点记录和重访归入 Muir。可通过 travel_marks 查看按现有旅行者归属的记录。旧设备稍后上传的编辑同样归入 Muir，和 Nancy 的记录独立保存。脚本可以重复执行。

## 2. 加入两位成员

在 Authentication 的用户管理中分别创建两个已确认邮箱的用户，并为每个人设置独立密码。复制两人的 User UID。回到 SQL Editor，把下面两个占位符替换为实际 UUID 后执行。

```sql
insert into public.travel_members (slot, user_id) values
  (1, 'Muir 的用户 UUID'),
  (2, 'Nancy 的用户 UUID');
```

数据库最多允许两个成员。只有这两个 UID 可以读写云端旅行记录。登录后，slot 1 对应 Muir，slot 2 对应 Nancy。两个授权账号都可以查看和编辑两人的旅行册。需要重置密码时，可在 Supabase 管理账号。

## 3. 连接前端

从项目 Connect / API Keys 复制 Project URL 与 publishable key，编辑仓库中的 `config.js`。

```js
window.TRAVEL_CONFIG = {
  url: "https://YOUR_PROJECT_REF.supabase.co",
  publishableKey: "sb_publishable_填入项目的公开密钥"
};
```

只使用 publishable key 或旧版 anon key。两人的密码、secret key、service_role key 均应保存在仓库和前端之外。部署更新后的页面，在两台设备上分别登录。

## 4. 在两部手机上验证

在第一台以 Muir 标记一个地点为「去过」。在第二台以 Nancy 登录并同步，应可查看 Muir 的标记。Nancy 可将同一地点标为「想去」。回到第一台同步，应能分别看到两人的标记。

离线修改先存入当前设备的持久队列。连网、切回前台、手动同步或应用前台每 30 秒检查时会重试。冲突按同一旅行者、同一地点、同一条手记的编辑时间处理。来自不同成员或不同重访的修改分别合并；同一条记录的并发编辑以最新时间戳为准。

首次登录成功后会将本机旅行册合并到授权账号。退出后可继续创建本地旅行册；之前尚未上传的修改保留在该账号的设备缓存，重新登录同一账号即可重试。清除浏览器数据或卸载应用前，先同步并导出 JSON 备份。第三版 JSON 备份包含两人的标记和原有的日期、备注、重访。首次打开新版会在设备上自动迁移较早保存的记录。第一版备份和第二版备份中原先未区分成员的标记与重访，都归入 Muir。如果同一地点已有 Muir 的标记，它保持为当前标记。旧标记的状态、日期和文字另存于同一地点的 previousMark，仍可随备份导出。

[Supabase 邮箱密码登录](https://supabase.com/docs/guides/auth/passwords) · [API 密钥](https://supabase.com/docs/guides/getting-started/api-keys) · [行级访问控制](https://supabase.com/docs/guides/database/postgres/row-level-security)
