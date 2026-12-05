/* 海岛领主 · 面板渲染器（全局脚本）
 * 在酒馆助手脚本 iframe 中运行，扫描消息里的 .ip-panel 占位节点并渲染交互面板。
 * 不依赖消息内联 <script>。
 */
(function () {
  'use strict';
  if (window.__ISLAND_PANEL_RENDERER__) {
    try { window.__ISLAND_PANEL_RENDERER__.destroy(); } catch (e) {}
  }

  var BUILD = 'v4.11.0';   // 面板版本，显示在页脚，便于确认加载的是哪一版
  var GOLD = '#ffd98a', DIM = '#93a4cc', LINE = 'rgba(212,175,55,.35)';
  var CARD = 'background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:6px 9px';
  var INIT = {
    海岛: { 范围: '小型(Lv2)', 面积平方米: 13333, 当前周数: 1 },
    领主: { 等级: 1, 境界: '凡人境', 战力: 10, 经验: 0, 性别: '男', 年龄: 18 },
    资源: { 食物: 100, 木材: 80, 石材: 50, 金币: 30, 魔力: 10 },
    天赋: ['多子多福'], 血脉特性: [],
    伴侣: [], 仆人: [], 宠物: [], 后代: [], 俘虏: [], 女奴: [], 奴隶: [],
    岛内: { 野兽: [], 异族部落: [] }
  };

  function hostDoc() {
    try { if (window.parent && window.parent !== window && window.parent.document) return window.parent.document; } catch (e) {}
    return document;
  }

  /* ---------- 路径 / 补丁 ---------- */
  function seg(p) {
    var out = [];
    String(p || '').replace(/^\//, '').split('/').forEach(function (part) {
      var m = part.match(/^([^\[\]]*)((?:\[\d+\])*)$/);
      if (!m) { if (part !== '') out.push(part); return; }
      if (m[1]) out.push(m[1]);
      (m[2].match(/\d+/g) || []).forEach(function (i) { out.push(Number(i)); });
    });
    return out;
  }
  function getSeg(o, s) {
    var cur = o;
    for (var i = 0; i < s.length; i++) { if (cur == null) return undefined; cur = cur[s[i]]; }
    return cur;
  }
  function setSeg(o, s, v) {
    var cur = o;
    for (var i = 0; i < s.length - 1; i++) {
      var k = s[i], nx = s[i + 1];
      if (cur[k] == null || typeof cur[k] !== 'object') cur[k] = (typeof nx === 'number') ? [] : {};
      cur = cur[k];
    }
    cur[s[s.length - 1]] = v;
  }
  function applyPatch(st, arr) {
    if (!Array.isArray(arr)) return;
    arr.forEach(function (op) {
      try {
        var s = seg(op.path); if (!s.length) return;
        var key = s[s.length - 1], parent = s.length > 1 ? getSeg(st, s.slice(0, -1)) : st;
        if (op.op === 'replace' || op.op === 'set') setSeg(st, s, op.value);
        else if (op.op === 'delta') {
          var cur = getSeg(st, s);
          var d = typeof op.value === 'number' ? op.value : Number(op.value) || 0;
          setSeg(st, s, (typeof cur === 'number' ? cur : 0) + d);
        } else if (op.op === 'add') {
          // add 遵循 JSON Patch 语义：数组末尾/指定位插入，对象则覆盖字段
          if (Array.isArray(parent)) {
            if (key === '-' || key === '') parent.push(op.value);
            else parent.splice(Number(key), 0, op.value);
          } else if (op.value !== null && typeof op.value === 'object' && !Array.isArray(op.value)
                     && parent && typeof parent === 'object' && key !== '-' && parent[key] && typeof parent[key] === 'object'
                     && !Array.isArray(parent[key])) {
            // 对象合并（AI 常用 add 增量更新对象字段）
            Object.keys(op.value).forEach(function (k) { parent[key][k] = op.value[k]; });
          } else {
            setSeg(st, s, op.value);
          }
        } else if (op.op === 'insert' || op.op === 'append') {
          if (Array.isArray(parent)) {
            if (key === '-' || key === '') parent.push(op.value);
            else parent.splice(Number(key), 0, op.value);
          } else setSeg(st, s, op.value);
        } else if (op.op === 'remove') {
          if (Array.isArray(parent)) parent.splice(Number(key), 1);
          else if (parent && typeof parent === 'object') delete parent[key];
        }
      } catch (e) {}
    });
  }

  var lastDiag = { msgs: 0, parsed: 0, source: '?' };

  /* 多路读取聊天记录：对 iframe 自身与 parent 都尝试，选变量块最多的来源 */
  function collectChatArrays() {
    var wins = [];
    // iframe 自身优先（酒馆助手注入的代理通常在这里）
    try { wins.push(window); } catch (e) {}
    try { if (window.parent && window.parent !== window) wins.push(window.parent); } catch (e) {}
    var arrays = [];
    wins.forEach(function (w) {
      var ST = null;
      try { ST = w.SillyTavern; } catch (e) {}
      // 路径 1: getContext().chat
      try {
        if (ST && typeof ST.getContext === 'function') {
          var ctx = ST.getContext();
          if (ctx && Array.isArray(ctx.chat) && ctx.chat.length) arrays.push(ctx.chat);
        }
      } catch (e) {}
      // 路径 2: SillyTavern.chat
      try { if (ST && Array.isArray(ST.chat) && ST.chat.length) arrays.push(ST.chat); } catch (e) {}
      // 路径 3: TavernHelper.getChatMessages
      try {
        var TH = w.TavernHelper;
        if (TH && typeof TH.getChatMessages === 'function') {
          var arr = TH.getChatMessages('0-{{lastMessageId}}');
          if (Array.isArray(arr) && arr.length) {
            arrays.push(arr.map(function (x) {
              return { mes: (typeof x === 'string') ? x : (x.message || x.mes || ''), is_user: x.is_user };
            }));
          }
        }
      } catch (e) {}
    });
    // 路径 4: DOM 兜底
    try {
      var doc = hostDoc();
      var nodes = doc.querySelectorAll('.mes[mesid] .mes_text');
      if (nodes && nodes.length) {
        var out = [];
        for (var i = 0; i < nodes.length; i++) out.push({ mes: nodes[i].innerText || '' });
        arrays.push(out);
      }
    } catch (e) {}
    return arrays;
  }

  function countVarBlocks(arr) {
    var n = 0;
    arr.forEach(function (m) {
      var t = (m && (m.mes || m.message)) || '';
      if (typeof t === 'string') n += (t.match(/<UpdateVariable>/g) || []).length;
    });
    return n;
  }

  function getChat() {
    var all = collectChatArrays();
    if (!all.length) return [];
    // 选含变量块最多的来源；都没有变量块则选消息最多的
    var best = all[0], bestScore = countVarBlocks(best);
    for (var i = 1; i < all.length; i++) {
      var s = countVarBlocks(all[i]);
      if (s > bestScore || (s === 0 && bestScore === 0 && all[i].length > best.length)) {
        best = all[i]; bestScore = s;
      }
    }
    lastDiag.source = best;
    return best;
  }

  function readState() {
    var st = JSON.parse(JSON.stringify(INIT));
    var chat = getChat();
    lastDiag.msgs = chat.length;
    lastDiag.parsed = 0;
    chat.forEach(function (m) {
      var t = (m && (m.mes || m.message)) || '';
      if (typeof t !== 'string') return;
      var re = /<UpdateVariable>([\s\S]*?)<\/UpdateVariable>/g, b, hit = false;
      while ((b = re.exec(t))) {
        hit = true;
        var pm = b[1].match(/<JSONPatch>([\s\S]*?)<\/JSONPatch>/);
        if (pm) { try { applyPatch(st, JSON.parse(pm[1])); lastDiag.parsed++; } catch (e) {} }
        else {
          try { applyPatch(st, JSON.parse(b[1].trim())); } catch (e) {}
        }
      }
      if (!hit) {
        // 兜底：模型漏写标签，直接裸输出 JSON Patch 数组
        var bare = t.match(/\[\s*\{[\s\S]*?"op"\s*:[\s\S]*?"path"[\s\S]*?\}\s*\]/);
        if (bare) { try { applyPatch(st, JSON.parse(bare[0])); } catch (e) {} }
      }
      // 叙事时间：与变量推进取较大值，避免重复计数
      var lastW = Number((st.海岛 || {}).当前周数) || 0;
      var beforeW = lastW;
      var weeksFromText = parseTimeWeeks(t);
      if (weeksFromText > 0) {
        var delta = 0;
        try {
          var re2 = /<JSONPatch>([\s\S]*?)<\/JSONPatch>/g, m2;
          while ((m2 = re2.exec(t))) {
            JSON.parse(m2[1]).forEach(function (op) {
              if (op.path === '/海岛/当前周数' && op.op === 'delta') delta += Number(op.value) || 0;
            });
          }
        } catch (e) {}
        // 文本明确说了 N 周，但变量只加了 delta → 补足差额
        var gained = Math.max(0, weeksFromText - delta);
        if (gained > 0) {
          st.海岛 = st.海岛 || {};
          st.海岛.当前周数 = beforeW + weeksFromText;
          // 时间推进了，所有孕者的孕周同步 +gained（AI 漏写时兜底）
          var touched = false;
          try {
            var re3 = /<JSONPatch>([\s\S]*?)<\/JSONPatch>/g, m3;
            while ((m3 = re3.exec(t))) {
              JSON.parse(m3[1]).forEach(function (op) {
                if (/\/孕$/.test(op.path || '')) touched = true;
              });
            }
          } catch (e) {}
          if (!touched) {
            ['伴侣','女奴','仆人','俘虏'].forEach(function (arrName) {
              var arr = st[arrName];
              if (!Array.isArray(arr)) return;
              arr.forEach(function (o) {
                if (o && typeof o === 'object' && o['孕'] != null) {
                  o['孕'] = (Number(o['孕']) || 0) + gained;
                }
              });
            });
          }
        }
      }
    });
    return normalizeState(st);
  }

  /* 归一化：把 AI 写错的容器结构纠正回数组 */
  var ARRAY_KEYS = ['天赋','血脉特性','伴侣','仆人','宠物','后代','俘虏','女奴','奴隶'];
  var OBJ_ARRAY_KEYS = { '岛内': ['野兽','异族部落'] };
  function normalizeState(st) {
    ARRAY_KEYS.forEach(function (k) {
      var v = st[k];
      if (Array.isArray(v)) return;
      if (v === undefined || v === null || v === 0 || v === '' || typeof v === 'number') { st[k] = []; return; }
      if (typeof v === 'object') st[k] = [v];          // 单个对象 → 包成数组
      else st[k] = [];
    });
    Object.keys(OBJ_ARRAY_KEYS).forEach(function (box) {
      var o = st[box];
      if (!o || typeof o !== 'object' || Array.isArray(o)) { st[box] = {}; o = st[box]; }
      OBJ_ARRAY_KEYS[box].forEach(function (k) {
        var v = o[k];
        if (Array.isArray(v)) return;
        if (v === undefined || v === null || v === 0 || typeof v === 'number') { o[k] = []; return; }
        if (typeof v === 'object') o[k] = [v];
        else o[k] = [];
      });
    });
    // 资源：剔除非法键，只留五项
    var RES = ['食物','木材','石材','金币','魔力'];
    if (!st.资源 || typeof st.资源 !== 'object' || Array.isArray(st.资源)) st.资源 = {};
    Object.keys(st.资源).forEach(function (k) {
      if (RES.indexOf(k) === -1) {
        var num = Number(st.资源[k]);
        if (!isNaN(num) && num) st.资源['金币'] = (Number(st.资源['金币']) || 0) + num; // 非法资源折算成金币
        delete st.资源[k];
      }
    });
    RES.forEach(function (k) { st.资源[k] = Number(st.资源[k]) || 0; });
    return st;
  }

  /* ---------- 渲染片段 ---------- */
  /* 境界由等级推导，避免 AI 写错 */
  function realmOf(lv) {
    var n = Number(lv) || 1;
    if (n <= 20) return '凡人境';
    if (n <= 40) return '超凡境';
    if (n <= 60) return '支配境';
    if (n <= 80) return '神话境';
    return '神格境';
  }

  /* 大数字缩写：1.5万 / 3亿 */
  function fmtNum(v) {
    var n = Number(v) || 0;
    if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + '亿';
    if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
    return n.toLocaleString('en-US');
  }

  function fmtArea(v) {
    var n = Number(v) || 0;
    if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + '亿㎡';
    if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万㎡';
    return n.toLocaleString('en-US') + '㎡';
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function chip(t) {
    return '<span style="display:inline-block;padding:2px 10px;margin:3px 5px 3px 0;border-radius:12px;' +
      'background:rgba(120,150,255,.16);border:1px solid rgba(120,150,255,.38);font-size:12px;color:#cfe0ff">' + esc(t) + '</span>';
  }
  function stat(k, v) {
    return '<div style="' + CARD + '"><div style="font-size:11px;color:' + DIM + ';line-height:1.3">' + k + '</div>' +
      '<div style="font-size:15px;font-weight:700;color:#fff;line-height:1.35">' + v + '</div></div>';
  }
  function bar(name, val) {
    // 支持纯数字或「当前 / 上限」这类字符串
    var txt = (typeof val === 'number') ? fmtNum(val) : String(val == null ? 0 : val);
    return '<div style="' + CARD + '">' +
      '<div style="font-size:11px;color:' + DIM + ';line-height:1.3">' + esc(name) + '</div>' +
      '<div style="font-size:15px;font-weight:700;color:#fff;line-height:1.3">' + esc(txt) + '</div></div>';
  }
  function person(x, role) {
    if (typeof x === 'string') return esc(x);
    if (!x || typeof x !== 'object') return '';
    var p = [x['名字'] || '?'];
    if (x['种族']) p.push(x['种族']);
    if (x['性别']) p.push(x['性别']);
    if (x['年龄'] != null) p.push(x['年龄'] + '岁');
    if (x['等级']) p.push('Lv' + x['等级']);
    if (role && x['职责']) p.push('(' + x['职责'] + ')');
    if (x['孕']) {
      var lv = Number(x['等级']) || 1;
      var need = 40 + (lv >= 100 ? 25 : lv >= 80 ? 20 : lv >= 60 ? 15 : lv >= 40 ? 10 : lv >= 20 ? 5 : 0);
      var w = Number(x['孕']) || 0;
      p.push('孕' + w + '/' + need + '周');
    }
    if (x['奴性'] != null) p.push('奴性' + x['奴性']);
    return esc(p.join('·'));
  }
  /* 按名字去重：同一角色多次 insert 时只保留最后一条（最新状态） */

  /* ---------- 叙事时间解析 ----------
     支持「过了 5 周」「5 个月」「3 天后」「2 年过去」等明确表述，
     换算成周数与变量 delta 合并（同一消息内取较大值，避免重复计数）。 */
  var TIME_PATTERNS = [
    /(?:过了|经过|又过|转眼|一晃|不知不觉)(?:了)?\s*(\d+)\s*个?\s*年/g,
    /(?:过了|经过|又过|转眼|一晃|不知不觉)(?:了)?\s*(\d+)\s*个?\s*月/g,
    /(?:过了|经过|又过|转眼|一晃|不知不觉)(?:了)?\s*(\d+)\s*个?\s*周/g,
    /(?:过了|经过|又过|转眼)(?:了)?\s*(\d+)\s*天/g,
    /(\d+)\s*个?\s*年\s*(?:之后|后|过去|过去了)/g,
    /(\d+)\s*个?\s*月\s*(?:之后|后|过去|过去了)/g,
    /(\d+)\s*个?\s*周\s*(?:之后|后|过去|过去了)/g,
    /(\d+)\s*天\s*(?:之后|后|过去|过去了)/g
  ];
  function parseTimeWeeks(text) {
    if (typeof text !== 'string' || !text) return 0;
    // 剔除变量块与代码，避免把「孕 12 周」「孕期 40 周」误当跨越
    var clean = text
      .replace(/<UpdateVariable>[\s\S]*?<\/UpdateVariable>/g, ' ')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/孕\s*\d+\s*\/?\s*\d*\s*周/g, ' ')
      .replace(/孕期\s*\d+\s*周/g, ' ')
      // 剔除「第 N 周刷新/分娩」这类播报，避免把当前周号误当跨越
      .replace(/第\s*\d+\s*周\s*(刷新|分娩|结算|开始|结束)/g, ' ')
      .replace(/第\s*\d+\s*周/g, ' ');
    var weeks = 0;
    // 单次扫描：一个时间表述只计一次（先匹配先消费）
    var ONE = /(?:过了|经过|又过|转眼|一晃|不知不觉)?\s*(\d+)\s*个?\s*(年|个月|月|周|天)\s*(?:之后|后|过去|过去了)?/g;
    var m;
    while ((m = ONE.exec(clean))) {
      var n = Number(m[1]) || 0;
      if (!n) continue;
      var unit = m[2];
      if (unit === '年') weeks += n * 52;
      else if (unit === '个月' || unit === '月') weeks += n * 4;
      else if (unit === '周') weeks += n;
      else weeks += Math.floor(n / 7);
    }
    return weeks;
  }

  /* 占位名：这些名字说明 AI 没起名，不能作为去重键 */
  var PH_NAME = /^(未知|未命名|未知名|无名|待定|佚名|\?+|-+|—+|N\/?A|na)$/i;
  function isPhName(n) {
    n = String(n == null ? '' : n).trim();
    return !n || PH_NAME.test(n);
  }

  /* 去重：名字为主键；占位名时用「种族+性别+年龄」作替代键，
     两者任一命中即视为同一角色，保留最后出现的那条（最新状态）。 */
  function dedupe(arr) {
    if (!Array.isArray(arr) || !arr.length) return arr;
    var out = [], byName = {}, byTrait = {};
    arr.forEach(function (x) {
      if (!x || typeof x !== 'object') { out.push(x); return; }
      var nm = x['名字'] || x['name'] || '';
      var ph = isPhName(nm);
      var trait = (x['种族'] || '') + '|' + (x['性别'] || '') + '|' + (x['年龄'] || '');
      var nk = ph ? null : ('n:' + String(nm).trim());
      var tk = 't:' + trait;
      var pos = -1;
      if (nk && byName.hasOwnProperty(nk)) pos = byName[nk];
      else if (byTrait.hasOwnProperty(tk)) pos = byTrait[tk];
      if (pos >= 0) out[pos] = x;          // 覆盖为最新
      else { pos = out.length; out.push(x); }
      if (nk) byName[nk] = pos;
      byTrait[tk] = pos;
    });
    return out;
  }

  function list(a, role) {
    a = dedupe(a);
    if (!Array.isArray(a) || !a.length) {
      // 空列表时提示：可能 AI 只在正文写了角色但没写变量
      var hint = lastDiag.parsed === 0
        ? '暂无（未读到变量块）'
        : '暂无（若正文有角色登场，说明 AI 漏写 insert）';
      return '<span style="color:#5d6d95;font-style:italic">' + hint + '</span>';
    }
    return a.map(function (x) { return person(x, role); }).join('<span style="color:#46527a"> ｜ </span>');
  }
  function row(k, v) {
    return '<div style="display:flex;gap:10px;padding:6px 0;border-bottom:1px dashed rgba(255,255,255,.08)">' +
      '<span style="color:' + DIM + ';min-width:3.6em;font-size:12px">' + k + '</span>' +
      '<span style="flex:1;font-size:13px">' + v + '</span></div>';
  }
  function label(t) { return '<div style="font-size:12px;color:#c9d6f5;margin:8px 0 3px">' + t + '</div>'; }

  function paneOverview(st) {
    var hd = st.海岛 || {}, lo = st.领主 || {}, re = st.资源 || {};
    var cap = 200 + (Number(lo.等级) || 1) * 50;   // 魔力上限 = 200 + 领主等级×50
    var res = Object.keys(re).map(function (k) {
      if (k === '魔力') return bar(k, fmtNum(re[k]) + ' / ' + fmtNum(cap));
      return bar(k, re[k]);
    }).join('');
    return '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px">' +
        stat('海岛范围', esc(hd.范围 || '—') + '·' + fmtArea(hd.面积平方米)) +
        stat('当前周数', '第 ' + esc(hd.当前周数 || '?') + ' 周') +
        stat('领主等级', 'Lv' + esc(lo.等级 || '?') + ' ' + realmOf(lo.等级)) +
        stat('战力', fmtNum(lo.战力)) +
      '</div>' + label('资源') +
      '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px">' + res + '</div>' +
      label('天赋（' + (st.天赋 || []).length + '）') +
      '<div>' + ((st.天赋 || []).length ? st.天赋.map(chip).join('') : '<span style="color:#5d6d95">暂无</span>') + '</div>' +
      label('血脉特性') +
      '<div>' + ((st.血脉特性 || []).length ? st.血脉特性.map(chip).join('') : '<span style="color:#5d6d95">暂无</span>') + '</div>';
  }
  function panePeople(st) {
    return '<div style="margin-top:8px">' + row('伴侣', list(st.伴侣, true)) + row('仆人', list(st.仆人, true)) +
      row('宠物', list(st.宠物)) + row('后代', list(st.后代)) + '</div>';
  }
  function paneSlave(st) {
    return '<div style="margin-top:8px">' + row('俘虏', list(st.俘虏)) + row('女奴', list(st.女奴)) + row('奴隶', list(st.奴隶)) + '</div>';
  }
  function paneThreat(st) {
    var isle = st.岛内 || {};
    return '<div style="margin-top:8px">' + row('野兽', list(isle.野兽)) + row('部族', list(isle.异族部落)) + '</div>';
  }

  var TABS = [['概览', paneOverview], ['人物', panePeople], ['奴役', paneSlave], ['威胁', paneThreat]];

  function tabBtn(i, name, cur) {
    var on = i === cur;
    return '<span data-ip-tab="' + i + '" style="cursor:pointer;padding:5px 14px;border-radius:14px;font-size:12px;' +
      (on ? 'background:#ffe6b0;color:#2a1f06;font-weight:700'
          : 'background:rgba(255,255,255,.05);color:#b9c6e8;border:1px solid rgba(160,180,230,.28)') +
      '">' + name + '</span>';
  }

  function render(st, cur) {
    var hd = st.海岛 || {};
    return '<div style="color:' + GOLD + ';font-weight:700;letter-spacing:.5px;font-size:15px">✦ 繁星海域 · 领主面板</div>' +
      '<div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap">' +
        TABS.map(function (t, i) { return tabBtn(i, t[0], cur); }).join('') + '</div>' +
      '<div>' + TABS[cur][1](st) + '</div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:9px;padding-top:7px;border-top:1px dashed ' + LINE + '">' +
        '<span style="font-size:12px;color:#7d8bb3">消息 ' + lastDiag.msgs + ' 条 · 变量块 ' + lastDiag.parsed + ' 个 · ' + BUILD + '</span>' +
        '<span data-ip-refresh="1" style="cursor:pointer;color:' + GOLD + ';border:1px solid ' + LINE + ';border-radius:14px;padding:3px 14px;font-size:12px">⟳ 刷新</span>' +
      '</div>';
  }

  /* ---------- 挂载到消息 ---------- */
  var tabState = {};   // key: 消息节点稳定标识 -> 当前 Tab（不随 DOM 重建丢失）
  function panelKey(el, idx) {
    var mes = el.closest ? el.closest('.mes') : null;
    if (mes && (mes.getAttribute('mesid') || mes.id)) return 'm' + (mes.getAttribute('mesid') || mes.id);
    return 'i' + idx;   // 兜底：同索引（位置稳定）
  }

  function mountAll() {
    var doc = hostDoc();
    if (!doc || !doc.querySelectorAll) return 0;
    var nodes = doc.querySelectorAll('[data-ip-panel]');
    var n = 0;
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      try {
        var key = panelKey(el, i);
        var cur = tabState[key] != null ? tabState[key] : 0;
        if (cur < 0 || cur >= TABS.length) cur = 0;
        var st = readState();
        var sig = JSON.stringify(st) + '#' + cur;
        if (el.__ipSig === sig && el.getAttribute('data-ip-ready') === '1') { n++; continue; }
        el.__ipSig = sig; tabState[key] = cur;
        el.innerHTML = '<div style="border:1px solid #d4af37;border-radius:12px;padding:11px 13px;' +
          'background:linear-gradient(160deg,#0b1226,#101b3d 55%,#0d1630);color:#e8eefc;' +
          "font-family:'Noto Sans SC',system-ui,sans-serif;font-size:13px;line-height:1.65;" +
          'max-width:640px;margin:8px auto">' + render(st, cur) + '</div>';
        el.setAttribute('data-ip-ready', '1');
        n++;
      } catch (e) {
        el.textContent = '面板渲染失败：' + (e && e.message);
      }
    }
    return n;
  }

  function onClick(ev) {
    var t = ev.target;
    if (!t || !t.closest) return;
    var tab = t.closest('[data-ip-tab]');
    var rf = t.closest('[data-ip-refresh]');
    if (!tab && !rf) return;
    ev.preventDefault();
    var host = t.closest('[data-ip-panel]');
    if (tab && host) {
      var nodes = doc.querySelectorAll('[data-ip-panel]');
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i] === host) { tabState[panelKey(host, i)] = Number(tab.getAttribute('data-ip-tab')); break; }
      }
    }
    mountAll();
  }

  var doc = hostDoc();
  try { doc.addEventListener('click', onClick, true); } catch (e) {}

  var generating = false;
 var pendingTimer = null;
  function scheduleMount() {
    if (generating) return;                       // 流式期间不挂
    if (pendingTimer) clearTimeout(pendingTimer);
    pendingTimer = setTimeout(mountAll, 350);     // 防抖
  }

  mountAll();
  [300, 900, 2000].forEach(function (ms) { setTimeout(mountAll, ms); });

  // 只监听 #chat 的直接子节点增删（新消息楼层出现），不理正文变化
  try {
    if (doc.querySelector('#chat') && window.MutationObserver) {
      new MutationObserver(function (muts) {
        var added = false;
        for (var i = 0; i < muts.length; i++) {
          if (muts[i].addedNodes && muts[i].addedNodes.length) { added = true; break; }
        }
        if (added) scheduleMount();
      }).observe(doc.querySelector('#chat'), { childList: true });
    }
  } catch (e) {}

  // 用事件精确控制：生成开始置位、结束才挂载（唯一可靠的重绘时机）
  var on = (typeof eventOn === 'function') ? eventOn : null;
  var disposers = [];
  if (on) {
    function bindEv(names, cb) {
      names.forEach(function (nm) {
        if (!nm) return;
        try { var h = on(nm, cb); if (h && h.stop) disposers.push(h); } catch (e) {}
      });
    }
    // 生成开始：多个版本事件名都绑（js_ 前缀 = 酒馆助手 iframe 事件）
    bindEv(['js_generation_started', 'generation_started'],
      function () { generating = true; });
    // 生成结束：结束/停止都复位并只挂一次
    bindEv(['js_generation_ended', 'generation_ended', 'js_generation_stopped', 'generation_stopped'],
      function () { generating = false; setTimeout(mountAll, 250); });
    // 流式 token 事件也置位（只要它在吐字，就别碰面板）
    bindEv(['js_stream_token_received_incrementally'], function () { generating = true; });
    bindEv(['js_stream_token_received_fully'], function () { setTimeout(mountAll, 300); });
    bindEv(['message_received'], function () { if (!generating) setTimeout(mountAll, 350); });
    bindEv(['chat_id_changed'], function () { setTimeout(mountAll, 300); });
  }
  // 兜底低频轮询（签名相同会跳过，不产生重绘）
  var timer = setInterval(function () { if (!generating) mountAll(); }, 4000);

  window.__ISLAND_PANEL_RENDERER__ = {
    refresh: mountAll,
    destroy: function () {
      try { clearInterval(timer); } catch (e) {}
      try { doc.removeEventListener('click', onClick, true); } catch (e) {}
      disposers.forEach(function (h) { try { h.stop(); } catch (e) {} });
    }
  };
})();
