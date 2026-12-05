/* 海岛领主 · 云端更新 (Updater) v5.0.0
 * 运行于酒馆助手脚本 iframe。按钮：云端更新 / 刷新CDN / 诊断
 * 从云端 update.json 拉取版本与内容，写入当前角色卡与世界书。
 * 版本比对读取角色卡顶层 character_version（V3 标准字段），与卡片版本 1.0.0 一致。
 * 写入多路兜底：TavernHelper → SillyTavern 接口 → 直连 /api。
 */
(function () {
  'use strict';

  if (window.__ISLAND_UPDATER__ && window.__ISLAND_UPDATER__.destroy) {
    try { window.__ISLAND_UPDATER__.destroy(); } catch (e) {}
  }

  var VERSION = 'v5.0.0';             // 本 updater 自身版本
  var REPO = 'fang20030603-dot/juese-html';
  var REF = 'main';
  var CDN = [
    'https://cdn.jsdelivr.net/gh/' + REPO + '@' + REF + '/update.json',
    'https://testingcf.jsdelivr.net/gh/' + REPO + '@' + REF + '/update.json',
    'https://raw.githubusercontent.com/' + REPO + '/' + REF + '/update.json'
  ];
  var FILES = ['panel.js', 'varstruct.js', 'updater.js', 'update.json'];
  var cooldownUntil = 0, running = false;

  function hostWin() {
    try { if (window.parent && window.parent !== window) return window.parent; } catch (e) {}
    return window;
  }
  function toast(msg, type) {
    try {
      var w = hostWin();
      var fn = (type || 'info');
      if (w.toastr && w.toastr[fn]) w.toastr[fn](msg, '海岛领主');
      else if (typeof toastr !== 'undefined' && toastr[fn]) toastr[fn](msg, '海岛领主');
      else console.log('[海岛领主]', msg);
    } catch (e) { console.log('[海岛领主]', msg); }
  }
  function fetchJson(url) {
    return fetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  function reqHeaders() {
    var w = hostWin(), ST = w.SillyTavern, h = { 'Content-Type': 'application/json' };
    try {
      var ctx = (ST && typeof ST.getContext === 'function') ? ST.getContext() : ST;
      if (ctx && typeof ctx.getRequestHeaders === 'function') return Object.assign(h, ctx.getRequestHeaders());
      if (ST && typeof ST.getRequestHeaders === 'function') return Object.assign(h, ST.getRequestHeaders());
    } catch (e) {}
    return h;
  }
  function currentChar() {
    var w = hostWin(), ST = w.SillyTavern;
    try {
      var ctx = (ST && typeof ST.getContext === 'function') ? ST.getContext() : ST;
      if (ctx && ctx.characters && ctx.characterId != null) return ctx.characters[ctx.characterId] || null;
    } catch (e) {}
    try { if (ST && ST.characters && ST.characterId != null) return ST.characters[ST.characterId] || null; } catch (e) {}
    return null;
  }
  function getCharVersion() {
    var c = currentChar();
    if (!c) return '0';
    return String(c.character_version || c.character_version_id || '0');
  }

  /* ---------- 世界书写入（三路兜底） ---------- */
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
      position: Number(e.position) || 0,
      disable: e.enabled === false,
      excludeRecursion: false,
      preventRecursion: false,
      delayUntilRecursion: false,
      probability: 100,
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
    var w = hostWin(), ST = w.SillyTavern, TH = w.TavernHelper;
    var data = { entries: {} };
    wb.entries.forEach(function (e, i) { data.entries[i] = v3EntryToSt(e, i); });

    if (TH && typeof TH.replaceWorldbook === 'function') {
      await TH.replaceWorldbook(wb.name, data);
      return { count: wb.entries.length, via: 'TH.replaceWorldbook' };
    }
    if (ST && typeof ST.saveWorldInfo === 'function') {
      await ST.saveWorldInfo(wb.name, data);
      return { count: wb.entries.length, via: 'ST.saveWorldInfo' };
    }
    var res = await fetch('/api/worldinfo/edit', {
      method: 'POST', headers: reqHeaders(),
      body: JSON.stringify({ name: wb.name, data: data })
    });
    if (!res.ok) throw new Error('世界书接口 HTTP ' + res.status);
    return { count: wb.entries.length, via: '/api/worldinfo/edit' };
  }

  /* ---------- 角色卡写入（三路兜底） ---------- */
  async function writeCard(fields, payload) {
    var w = hostWin(), ST = w.SillyTavern, TH = w.TavernHelper;
    var cur = currentChar();
    if (!cur) throw new Error('未找到当前角色卡');
    var avatar = cur.avatar;
    var updated = JSON.parse(JSON.stringify(cur));

    ['description', 'scenario', 'system_prompt', 'post_history_instructions',
      'mes_example', 'first_mes', 'alternate_greetings', 'tags',
      'creator_notes', 'character_version'].forEach(function (k) {
      if (fields && fields[k] !== undefined) updated[k] = fields[k];
    });
    if (payload && payload.version) {
      updated.character_version = payload.version;
      updated.character_version_id = payload.version;
    }

    /* 脚本按 name 合并：云端有的覆盖，本地独有的保留 */
    if (payload && payload.scripts && payload.scripts.length) {
      updated.extensions = updated.extensions || {};
      updated.extensions.tavern_helper = updated.extensions.tavern_helper || {};
      var local = updated.extensions.tavern_helper.scripts || [];
      var byName = {}, used = {}, merged = [];
      payload.scripts.forEach(function (s) { byName[s.name] = s; });
      local.forEach(function (s) {
        if (byName[s.name]) { merged.push(byName[s.name]); used[s.name] = 1; }
        else merged.push(s);
      });
      Object.keys(byName).forEach(function (n) { if (!used[n]) merged.push(byName[n]); });
      updated.extensions.tavern_helper.scripts = merged;
    }
    if (payload && payload.regex_scripts && payload.regex_scripts.length) {
      updated.extensions = updated.extensions || {};
      updated.extensions.regex_scripts = payload.regex_scripts;
    }

    /* 路径 1：TavernHelper */
    if (TH && typeof TH.replaceCharacter === 'function') {
      await TH.replaceCharacter(avatar, updated);
      try { Object.assign(cur, updated); } catch (e) {}
      return { via: 'TH.replaceCharacter' };
    }
    /* 路径 2：SillyTavern 全局接口 */
    if (ST && typeof ST.saveCharacter === 'function') {
      try {
        await ST.saveCharacter(avatar, updated);
        try { Object.assign(cur, updated); } catch (e) {}
        return { via: 'ST.saveCharacter' };
      } catch (e) {}
    }
    /* 路径 3：直连后端 */
    var form = new URLSearchParams();
    form.append('ch_name', updated.name || '');
    form.append('json_data', JSON.stringify(updated));
    form.append('avatar_url', avatar);
    var res = await fetch('/api/characters/edit', {
      method: 'POST', headers: reqHeaders(), body: form.toString()
    });
    if (!res.ok) throw new Error('角色卡接口 HTTP ' + res.status);
    try { Object.assign(cur, updated); } catch (e) {}
    return { via: '/api/characters/edit' };
  }

  /* ---------- 主流程 ---------- */
  async function doUpdate(silent) {
    if (running) { toast('操作进行中，请稍候…', 'warning'); return; }
    running = true;
    try {
      if (!silent) toast('正在检查云端更新…', 'info');
      var data = null, lastErr = null;
      for (var i = 0; i < CDN.length; i++) {
        try { data = await fetchJson(CDN[i]); break; } catch (e) { lastErr = e; }
      }
      if (!data) throw new Error('下载失败：' + (lastErr && lastErr.message));
      if (!data.version) throw new Error('update.json 缺少 version 字段');

      var cur = getCharVersion();
      if (String(data.version) === cur) { toast('已是最新版本 v' + cur, 'success'); return; }
      if (!silent) toast('发现 v' + data.version + '，正在写入…', 'info');

      var wbRes = null, wbErr = null;
      if (data.worldbook) {
        try { wbRes = await writeWorldbook(data.worldbook); }
        catch (e) { wbErr = e; console.warn('[海岛领主] 世界书失败', e); }
      }
      var cardRes = null, cardErr = null;
      try { cardRes = await writeCard(data.fields, data); }
      catch (e) { cardErr = e; console.warn('[海岛领主] 角色卡失败', e); }

      if (wbRes || cardRes) {
        var parts = [];
        if (wbRes) parts.push('世界书 ' + wbRes.count + ' 条（' + wbRes.via + '）');
        else if (data.worldbook) parts.push('世界书未写入');
        if (cardRes) parts.push('角色卡（' + cardRes.via + '）');
        toast('✅ 更新完成 v' + data.version + '：' + parts.join('，'), 'success');
        setTimeout(function () { try { if (hostWin().location) hostWin().location.reload(); } catch (e) {} }, 1500);
      } else {
        var why = [];
        if (wbErr) why.push('世界书：' + wbErr.message);
        if (cardErr) why.push('角色卡：' + cardErr.message);
        toast('更新失败 — ' + (why.join('；') || '未知'), 'error');
        console.error('[海岛领主] 更新失败', { wbErr: wbErr, cardErr: cardErr });
      }
    } catch (e) {
      toast('更新失败：' + (e && e.message), 'error');
    } finally { running = false; }
  }

  /* ---------- CDN 刷新 ---------- */
  function purgeOne(file, ref) {
    var url = 'https://purge.jsdelivr.net/gh/' + REPO + '@' + ref + '/' + file;
    return fetch(url, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
      .then(function (j) {
        var keys = j.paths && Object.keys(j.paths).length ? Object.keys(j.paths) : [];
        var p = keys.length ? j.paths[keys[0]] : null;
        if (p && p.throttled && p.throttlingReset) cooldownUntil = Date.now() + p.throttlingReset * 1000;
        return { file: file, ok: !!(p && !p.throttled), throttled: !!(p && p.throttled), reset: p ? (p.throttlingReset || 0) : 0 };
      })
      .catch(function (e) { return { file: file, ok: false, error: e.message }; });
  }
  function fmtLeft(ms) {
    var s = Math.ceil(ms / 1000);
    return s > 60 ? Math.ceil(s / 60) + ' 分钟' : s + ' 秒';
  }
  async function refreshCdn() {
    if (running) { toast('操作进行中，请稍候…', 'warning'); return; }
    running = true;
    try {
      if (cooldownUntil > Date.now()) {
        toast('CDN 刷新限流中，还需等待 ' + fmtLeft(cooldownUntil - Date.now()) +
          '。\n提示：平时不需要点这个——上传文件后刷新页面即可自动加载新版。', 'warning');
        return;
      }
      toast('正在刷新 CDN 缓存…', 'info');
      var results = [];
      for (var i = 0; i < FILES.length; i++) {
        var r = await purgeOne(FILES[i], REF);
        results.push(r);
        if (r.throttled) break;
        await new Promise(function (res) { setTimeout(res, 1200); });
      }
      var okList = results.filter(function (r) { return r.ok; });
      var th = results.filter(function (r) { return r.throttled; })[0];
      if (th) {
        toast('刷新触发限流，需等待 ' + fmtLeft((th.reset || 0) * 1000) + '。已成功 ' + okList.length + ' 个。', 'warning');
      } else if (okList.length) {
        toast('✅ 已刷新 ' + okList.length + '/' + FILES.length + ' 个文件，请刷新页面', 'success');
      } else {
        toast('刷新失败：' + (results[0] && (results[0].error || '未知')), 'error');
      }
    } catch (e) {
      toast('刷新失败：' + (e && e.message), 'error');
    } finally { running = false; }
  }

  /* ---------- 诊断 ---------- */
  function diagnose() {
    var w = hostWin(), ST = w.SillyTavern, TH = w.TavernHelper;
    var cur = currentChar();
    var rows = [
      ['Updater', VERSION],
      ['TavernHelper', !!TH],
      ['TH.replaceCharacter', !!(TH && typeof TH.replaceCharacter === 'function')],
      ['TH.replaceWorldbook', !!(TH && typeof TH.replaceWorldbook === 'function')],
      ['ST.saveCharacter', !!(ST && typeof ST.saveCharacter === 'function')],
      ['ST.saveWorldInfo', !!(ST && typeof ST.saveWorldInfo === 'function')],
      ['ST.getContext', !!(ST && typeof ST.getContext === 'function')],
      ['当前角色', cur ? ((cur.name || '?') + ' / ' + (cur.avatar || '?')) : '(无)'],
      ['当前版本', getCharVersion()]
    ];
    var txt = rows.map(function (r) {
      var v = r[1];
      var shown = typeof v === 'string' ? v : (v ? '可用' : '缺失');
      return (typeof v === 'boolean' ? (v ? '✓ ' : '✗ ') : '· ') + r[0] + ': ' + shown;
    }).join('\n');
    console.log('[海岛领主] 诊断\n' + txt);
    try { alert('【环境诊断】\n\n' + txt); } catch (e) {}
    toast('诊断结果已弹出（也可看控制台）', 'info');
  }

  /* ---------- 按钮 ---------- */
  var disposers = [];
  try {
    if (typeof replaceScriptButtons === 'function') {
      replaceScriptButtons([
        { name: '云端更新', visible: true },
        { name: '刷新CDN', visible: true },
        { name: '诊断', visible: true }
      ]);
    }
  } catch (e) {}
  try {
    if (typeof getButtonEvent === 'function' && typeof eventOn === 'function') {
      [['云端更新', function () { doUpdate(false); }],
        ['刷新CDN', function () { refreshCdn(); }],
        ['诊断', function () { diagnose(); }]].forEach(function (pair) {
        try {
          var h = eventOn(getButtonEvent(pair[0]), pair[1]);
          if (h && h.stop) disposers.push(h);
        } catch (e) {}
      });
    }
  } catch (e) {}

  window.__ISLAND_UPDATER__ = {
    update: function () { return doUpdate(false); },
    refreshCdn: function () { return refreshCdn(); },
    diagnose: diagnose,
    version: VERSION,
    destroy: function () { disposers.forEach(function (h) { try { h.stop(); } catch (e) {} }); }
  };
  console.log('[海岛领主] 云端更新 ' + VERSION + ' 已就绪');
})();
