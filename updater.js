/* 海岛领主 · 云端更新
 * 在酒馆助手脚本 iframe 中运行。提供「云端更新」按钮：
 * 点击后从 CDN 拉取 update.json，覆盖角色卡字段与世界书条目。
 */
(function () {
  'use strict';
  if (window.__ISLAND_UPDATER__ && window.__ISLAND_UPDATER__.destroy) {
    try { window.__ISLAND_UPDATER__.destroy(); } catch (e) {}
  }

  var CDN = [
    'https://cdn.jsdelivr.net/gh/fang20030603-dot/juese-html@main/update.json',
    'https://testingcf.jsdelivr.net/gh/fang20030603-dot/juese-html@main/update.json'
  ];

  function hostWin() {
    try { if (window.parent && window.parent !== window) return window.parent; } catch (e) {}
    return window;
  }
  function toast(msg, type) {
    try {
      var w = hostWin();
      if (w.toastr && w.toastr[type || 'info']) w.toastr[type || 'info'](msg, '海岛领主');
      else if (typeof toastr !== 'undefined' && toastr[type || 'info']) toastr[type || 'info'](msg, '海岛领主');
      else console.log('[海岛领主]', msg);
    } catch (e) { console.log('[海岛领主]', msg); }
  }

  function fetchJson(url) {
    return fetch(url + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }

  /* ---------- CDN 缓存刷新 ---------- */
  var REPO = 'fang20030603-dot/juese-html';
  async function purgeCDN() {
    var targets = [
      'https://purge.jsdelivr.net/gh/' + REPO + '@main/',
      'https://purge.jsdelivr.net/gh/' + REPO + '@main/panel.js',
      'https://purge.jsdelivr.net/gh/' + REPO + '@main/updater.js',
      'https://purge.jsdelivr.net/gh/' + REPO + '@main/varstruct.js'
    ];
    var ok = 0, fail = 0;
    for (var i = 0; i < targets.length; i++) {
      try {
        var r = await fetch(targets[i], { cache: 'no-store' });
        var j = await r.json();
        if (j && j.status === 'finished') ok++; else fail++;
      } catch (e) { fail++; }
    }
    return { ok: ok, fail: fail };
  }

  /* ---------- 世界书写入 ---------- */
  function v3EntryToSt(e, uid) {
    return {
      uid: uid,
      key: Array.isArray(e.keys) ? e.keys : [],
      keysecondary: Array.isArray(e.secondary_keys) ? e.secondary_keys : [],
      comment: e.name || e.comment || '',
      content: e.content || '',
      constant: !!e.constant,
      selective: !!e.selective,
      selectiveLogic: 0,
      addMemo: true,
      order: Number(e.insertion_order) || 100,
      position: 0,
      disable: e.enabled === false,
      excludeRecursion: false,
      preventRecursion: false,
      delayUntilRecursion: false,
      probability: Number(e.priority) > 0 ? 100 : 100,
      useProbability: true,
      depth: 4,
      group: '',
      groupOverride: false,
      groupWeight: 100,
      scanDepth: null,
      caseSensitive: !!e.case_sensitive,
      matchWholeWords: null,
      useGroupScoring: null,
      automationId: '',
      role: 0,
      vectorized: false,
      sticky: null,
      cooldown: null,
      delay: null,
      displayIndex: uid
    };
  }

  async function writeWorldbook(wb) {
    var ST = hostWin().SillyTavern;
    if (!ST || typeof ST.saveWorldInfo !== 'function') {
      throw new Error('无法访问世界书接口（SillyTavern.saveWorldInfo 缺失）');
    }
    var name = wb.name;
    var data = { entries: {} };
    wb.entries.forEach(function (e, i) {
      data.entries[i] = v3EntryToSt(e, i);
    });
    await ST.saveWorldInfo(name, data);
    return wb.entries.length;
  }

  /* ---------- 角色卡写入 ---------- */
  async function writeCard(fields, payload) {
    var w = hostWin();
    var TH = w.TavernHelper;
    if (!TH || typeof TH.replaceCharacter !== 'function') {
      throw new Error('无法访问角色卡接口（TavernHelper.replaceCharacter 缺失）');
    }
    var ST = w.SillyTavern;
    var ctx = (ST && typeof ST.getContext === 'function') ? ST.getContext() : ST;
    var avatar = ctx && ctx.characters && ctx.characters[ctx.characterId]
      ? ctx.characters[ctx.characterId].avatar : null;
    if (!avatar) throw new Error('未找到当前角色卡');

    var current = ctx.characters[ctx.characterId];
    var updated = JSON.parse(JSON.stringify(current));

    // 顶层字段
    ['description','scenario','system_prompt','post_history_instructions',
     'mes_example','first_mes','alternate_greetings','tags'].forEach(function (k) {
      if (fields[k] !== undefined) updated[k] = fields[k];
    });
    // 版本号也要写回，否则卡列表一直显示旧版本
    if (fields.character_version !== undefined) {
      updated.character_version = fields.character_version;
      updated.character_version_id = fields.character_version;   // ST 内部字段
    }
    // 脚本（可选）：按名字合并——同名覆盖、云端没有的本地脚本保留
    if (payload.scripts && payload.scripts.length) {
      updated.extensions = updated.extensions || {};
      updated.extensions.tavern_helper = updated.extensions.tavern_helper || {};
      var local = updated.extensions.tavern_helper.scripts || [];
      var byName = {};
      payload.scripts.forEach(function (s) { byName[s.name] = s; });
      var merged = [];
      var used = {};
      local.forEach(function (s) {
        if (byName[s.name]) { merged.push(byName[s.name]); used[s.name] = 1; }
        else merged.push(s);                       // 云端没这个脚本 → 保留本地
      });
      Object.keys(byName).forEach(function (n) {
        if (!used[n]) merged.push(byName[n]);       // 云端新增的脚本 → 追加
      });
      updated.extensions.tavern_helper.scripts = merged;
    }
    if (payload.regex_scripts && payload.regex_scripts.length) {
      updated.extensions = updated.extensions || {};
      updated.extensions.regex_scripts = payload.regex_scripts;
    }
    // ST 内部常用驼峰名
    if (fields.description !== undefined) updated.description = fields.description;
    if (fields.first_mes !== undefined) updated.first_mes = fields.first_mes;
    if (fields.mes_example !== undefined) updated.mes_example = fields.mes_example;
    if (fields.system_prompt !== undefined) updated.system_prompt = fields.system_prompt;
    if (fields.post_history_instructions !== undefined) updated.post_history_instructions = fields.post_history_instructions;
    if (fields.alternate_greetings !== undefined) updated.alternate_greetings = fields.alternate_greetings;

    await TH.replaceCharacter(avatar, updated);
    return true;
  }

  /* ---------- 主流程 ---------- */
  var running = false;
  async function doUpdate(silent) {
    if (running) { toast('更新进行中，请稍候…', 'warning'); return; }
    running = true;
    try {
      if (!silent) toast('正在检查云端更新…', 'info');

      var data = null, lastErr = null;
      for (var i = 0; i < CDN.length; i++) {
        try { data = await fetchJson(CDN[i]); break; }
        catch (e) { lastErr = e; }
      }
      if (!data) throw new Error('下载失败：' + (lastErr && lastErr.message));

      var cur = (function () {
        try {
          var ST = hostWin().SillyTavern;
          var ctx = ST.getContext ? ST.getContext() : ST;
          return ctx.characters[ctx.characterId].character_version || '0';
        } catch (e) { return '0'; }
      })();

      if (data.version === cur) {
        toast('已是最新版本 v' + cur, 'success');
        running = false;
        return;
      }

      if (!silent) toast('发现 v' + data.version + '，正在写入…', 'info');

      var wbCount = 0;
      try { wbCount = await writeWorldbook(data.worldbook); }
      catch (e) { console.warn('[海岛领主] 世界书写入失败', e); }

      var cardOk = false;
      try { cardOk = await writeCard(data.fields, data); }
      catch (e) { console.warn('[海岛领主] 角色卡写入失败', e); }

      if (cardOk || wbCount) {
        toast('✅ 更新完成：v' + data.version + '（世界书 ' + wbCount + ' 条）', 'success');
        setTimeout(function () {
          try { if (hostWin().location) hostWin().location.reload(); } catch (e) {}
        }, 1200);
      } else {
        toast('更新失败：接口不可用', 'error');
      }
    } catch (e) {
      toast('更新失败：' + (e && e.message), 'error');
    } finally {
      running = false;
    }
  }


  /* ---------- 刷新 CDN 缓存 ---------- */
  var REPO = 'fang20030603-dot/juese-html';
  var FILES = ['panel.js', 'varstruct.js', 'updater.js', 'update.json'];

  function purgeOne(file, ref) {
    var url = 'https://purge.jsdelivr.net/gh/' + REPO + '@' + ref + '/' + file;
    return fetch(url, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
      .then(function (j) {
        var p = j.paths && Object.keys(j.paths).length ? j.paths[Object.keys(j.paths)[0]] : null;
        return { file: file, ok: !!(p && !p.throttled), throttled: !!(p && p.throttled), detail: p };
      })
      .catch(function (e) { return { file: file, ok: false, error: e.message }; });
  }

  async function refreshCdn() {
    if (running) { toast('操作进行中，请稍候…', 'warning'); return; }
    running = true;
    try {
      toast('正在刷新 CDN 缓存（4 个文件）…', 'info');
      var results = [];
      for (var i = 0; i < FILES.length; i++) {
        var r = await purgeOne(FILES[i], 'main');
        results.push(r);
        await new Promise(function (res) { setTimeout(res, 350); });
      }
      var okList = results.filter(function (r) { return r.ok; });
      var failList = results.filter(function (r) { return !r.ok; });

      if (okList.length) {
        toast('✅ 已刷新 ' + okList.length + '/' + FILES.length + ' 个文件' +
              (failList.length ? '（' + failList.map(function (f) { return f.file; }).join('、') + ' 失败/限流）' : ''), 'success');
        setTimeout(function () {
          toast('请刷新页面（F5 或下拉刷新）以加载新版本', 'info');
        }, 1200);
      } else {
        toast('刷新失败：' + (failList[0] && (failList[0].error || '限流中')) + '（可稍后重试）', 'error');
      }
      console.log('[海岛领主] purge 结果', results);
    } catch (e) {
      toast('刷新失败：' + (e && e.message), 'error');
    } finally {
      running = false;
    }
  }

  /* ---------- 注册按钮 ---------- */
  var disposers = [];
  try {
    if (typeof replaceScriptButtons === 'function') {
      replaceScriptButtons([
        { name: '云端更新', visible: true },
        { name: '刷新CDN', visible: true },
        { name: '检查版本', visible: true }
      ]);
    }
  } catch (e) {}

  try {
    if (typeof getButtonEvent === 'function' && typeof eventOn === 'function') {
      var h1 = eventOn(getButtonEvent('云端更新'), function () { doUpdate(false); });
      if (h1 && h1.stop) disposers.push(h1);
      var hp = eventOn(getButtonEvent('刷新CDN'), async function () {
        toast('正在刷新 CDN 缓存…', 'info');
        try {
          var r = await purgeCDN();
          if (r.ok > 0) {
            toast('✅ 缓存已刷新（' + r.ok + ' 条成功）\n请刷新页面或重新打开角色卡', 'success');
          } else {
            toast('刷新失败，请稍后重试', 'error');
          }
        } catch (e) {
          toast('刷新失败：' + (e && e.message), 'error');
        }
      });
      if (hp && hp.stop) disposers.push(hp);
      var hCdn = eventOn(getButtonEvent('刷新CDN'), function () { refreshCdn(); });
      if (hCdn && hCdn.stop) disposers.push(hCdn);
      var h2 = eventOn(getButtonEvent('检查版本'), function () {
        toast('当前版本 v' + (function () {
          try {
            var ST = hostWin().SillyTavern, ctx = ST.getContext ? ST.getContext() : ST;
            return ctx.characters[ctx.characterId].character_version || '未知';
          } catch (e) { return '未知'; }
        })(), 'info');
      });
      if (h2 && h2.stop) disposers.push(h2);
    }
  } catch (e) {}

  window.__ISLAND_UPDATER__ = {
    update: function () { return doUpdate(false); },
    refreshCdn: function () { return refreshCdn(); },
    destroy: function () {
      disposers.forEach(function (h) { try { h.stop(); } catch (e) {} });
    }
  };
  console.log('[海岛领主] 已就绪，按钮：云端更新 / 刷新CDN / 检查版本');
})();
