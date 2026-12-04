# juese-html

海岛领主角色卡 · 前端资源（酒馆助手脚本）

## 文件

| 文件 | 用途 |
|---|---|
| `panel.js` | 状态面板渲染器（Tab / JSON Patch 回放 / 流式门控） |
| `varstruct.js` | MVU 变量结构（zod schema 注册） |

## 卡内引用方式

```js
// 自动拿最新版（时间戳绕过 CDN 缓存）
import('https://cdn.jsdelivr.net/gh/fang20030603-dot/juese-html@main/panel.js?t=' + Date.now());
import('https://testingcf.jsdelivr.net/gh/fang20030603-dot/juese-html@main/panel.js?t=' + Date.now());
```

## 更新流程

1. 改 `panel.js` / `varstruct.js`
2. push 到 `main`
3. 打开酒馆重新加载角色 → **自动生效，不用重导卡**

## 版本记录

- v1.0.1 — 概览页删进度条、资源改 3 列、间距收紧
- v1.0.0 — Tab 面板 + JSON Patch 回放 + 流式门控
