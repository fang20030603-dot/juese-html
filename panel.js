/* 海岛领主 · 面板渲染器 (Panel Renderer) v5.0.0
 * 运行于酒馆助手脚本 iframe；扫描消息中的 [data-ip-panel] 占位节点并渲染交互面板。
 * 状态来源：以世界书 [InitVar] 的默认值为基线，重放聊天记录里的 <UpdateVariable>/<JSONPatch> 增量。
 * 与卡片版本 1.0.0 配套；BUILD 为本渲染器独立版本号。
 * 不依赖消息内联 <script>，不依赖 CDN 之外的第三方库。
 */
(function () {
  'use strict';

  /* 单例保护：重复加载时先销毁旧实例 */
  if (window.__ISLAND_PANEL_RENDERER__ && window.__ISLAND_PANEL_RENDERER__.destroy) {
    try { window.__ISLAND_PANEL_RENDERER__.destroy(); } catch (e) {}
  }

  var BUILD = 'v5.0.0';
  var GOLD = '#ffd98a', DIM = '#93a4cc', LINE = 'rgba(212,175,55,.35)';
  var CARD = 'background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:6px 9px';

  /* 基线状态：必须与 varstruct.js 的 prefault、世界书 [InitVar] 完全一致 */
  var INIT = {
    海岛: { 范围: '小型(Lv2)', 面积平方米: 13333, 耕地平方米: 0, 当前周数: 1 },
    领主: { 等级: 1, 境界: '凡人境', 战力: 10, 经验: 0, 性别: '男', 年龄: 18, 威望: 0 },
    资源: { 食物: 100, 木材: 80, 石材: 50, 金币: 30, 魔力: 10 },
    天赋: ['多子多福'], 血脉特性: [],
    伴侣: [], 仆人: [], 宠物: [], 后代: [], 俘虏: [], 女奴: [], 奴隶: [],
    岛内: { 野兽: [], 异族部落: [], 设施: [] }
  };

  function hostDoc() {
    try { if (window.parent && window.parent !== window && window.parent.document) return window.parent.document; } catch (e) {}
    return document;
  }

  /* ---------- JSON Pointer 路径与补丁 ---------- */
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
  /* 白名单 7 种：add / replace / set / delta / insert / append / remove，与规则、正则一致 */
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
          if (Array.isArray(parent)) {
            if (key === '-' || key === '') parent.push(op.value);
            else parent.splice(Math.max(0, Number(key) || 0), 0, op.value);
          } else if (op.value && typeof op.value === 'object' && !Array.isArray(op.value) &&
                     parent && typeof parent === 'object' && key !== '-' &&
                     parent[key] && typeof parent[key] === 'object' && !Array.isArray(parent[key])) {
            Object.keys(op.value).forEach(function (k) { parent[key][k] = op.value[k]; });
          } else setSeg(st, s, op.value);
        } else if (op.op === 'insert' || op.op === 'append') {
          if (Array.isArray(parent)) {
            if (key === '-' || key === '') parent.push(op.value);
            else parent.splice(Math.max(0, Number(key) || 0), 0, op.value);
          } else setSeg(st, s, op.value);
        } else if (op.op === 'remove') {
          if (Array.isArray(parent)) parent.splice(Math.max(0, Number(key) || 0), 1);
          else if (parent && typeof parent === 'object') delete parent[key];
        }
      } catch (e) {}
    });
  }

  var lastDiag = { msgs: 0, parsed: 0, source: '未读取' };

  /* ---------- 多路读取聊天记录 ---------- */
  function collectChatArrays() {
    var wins = [];
    try { wins.push({ w: window, tag: 'iframe' }); } catch (e) {}
    try { if (window.parent && window.parent !== window) wins.push({ w: window.parent, tag: 'parent' }); } catch (e) {}
    var arrays = [];
    wins.forEach(function (entry) {
      var w = entry.w, tag = entry.tag, ST = null;
      try { ST = w.SillyTavern; } catch (e) {}
      try {
        if (ST && typeof ST.getContext === 'function') {
          var ctx = ST.getContext();
          if (ctx && Array.isArray(ctx.chat) && ctx.chat.length) arrays.push({ tag: tag + '/getContext', data: ctx.chat });
        }
      } catch (e) {}
      try { if (ST && Array.isArray(ST.chat) && ST.chat.length) arrays.push({ tag: tag + '/ST.chat', data: ST.chat }); } catch (e) {}
      try {
        var TH = w.TavernHelper;
        if (TH && typeof TH.getChatMessages === 'function') {
          var arr = TH.getChatMessages('0-{{lastMessageId}}');
          if (Array.isArray(arr) && arr.length) {
            arrays.push({ tag: tag + '/TavernHelper', data: arr.map(function (x) {
              return { mes: (typeof x === 'string') ? x : (x.message || x.mes || ''), is_user: x.is_user };
            }) });
          }
        }
      } catch (e) {}
    });
    try {
      var doc = hostDoc();
      var nodes = doc.querySelectorAll('.mes[mesid] .mes_text');
      if (nodes && nodes.length) {
        var out = [];
        for (var i = 0; i < nodes.length; i++) out.push({ mes: nodes[i].innerText || '' });
        arrays.push({ tag: 'DOM', data: out });
      }
    } catch (e) {}
    return arrays;
  }
  function countVarBlocks(data) {
    var n = 0;
    data.forEach(function (m) {
      var t = (m && (m.mes || m.message)) || '';
      if (typeof t === 'string') n += (t.match(/<UpdateVariable>/g) || []).length;
    });
    return n;
  }
  function getChat() {
    var all = collectChatArrays();
    if (!all.length) { lastDiag.source = '无可用消息源'; return []; }
    var best = all[0].data, bestScore = countVarBlocks(best), tag = all[0].tag;
    for (var i = 1; i < all.length; i++) {
      var s = countVarBlocks(all[i].data);
      if (s > bestScore || (s === 0 && bestScore === 0 && all[i].data.length > best.length)) {
        best = all[i].data; bestScore = s; tag = all[i].tag;
      }
    }
    lastDiag.source = tag;
    return best;
  }

  /* ---------- 从聊天记录重建状态 ---------- */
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
        else { try { applyPatch(st, JSON.parse(b[1].trim())); lastDiag.parsed++; } catch (e) {} }
      }
      if (!hit) {
        var bare = t.match(/\[\s*\{[\s\S]*?"op"\s*:[\s\S]*?"path"[\s\S]*?\}\s*\]/);
        if (bare) { try { applyPatch(st, JSON.parse(bare[0])); } catch (e) {} }
      }
      /* 叙事时间与变量推进取较大值，避免重复计数；孕周同步兜底 */
      var beforeW = Number((st.海岛 || {}).当前周数) || 0;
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
        var gained = weeksFromText - Math.max(0, delta);
        if (gained > 0) {
          st.海岛 = st.海岛 || {};
          st.海岛.当前周数 = beforeW + weeksFromText;
          var touched = false;
          try {
            var re3 = /<JSONPatch>([\s\S]*?)<\/JSONPatch>/g, m3;
            while ((m3 = re3.exec(t))) {
              JSON.parse(m3[1]).forEach(function (op) { if (/\/孕$/.test(op.path || '')) touched = true; });
            }
          } catch (e) {}
          if (!touched) {
            ['伴侣', '女奴', '仆人', '俘虏'].forEach(function (arrName) {
              var arr = st[arrName];
              if (!Array.isArray(arr)) return;
              arr.forEach(function (o) {
                if (o && typeof o === 'object' && o['孕'] != null) o['孕'] = (Number(o['孕']) || 0) + gained;
              });
            });
          }
        }
      }
    });
    return normalizeState(st);
  }

  /* ---------- 归一化：把 AI 写错的容器结构纠正回规范类型 ---------- */
  var ARRAY_KEYS = ['天赋', '血脉特性', '伴侣', '仆人', '宠物', '后代', '俘虏', '女奴', '奴隶'];
  var OBJ_ARRAY_KEYS = { 岛内: ['野兽', '异族部落', '设施'] };
  function normalizeState(st) {
    ARRAY_KEYS.forEach(function (k) {
      var v = st[k];
      if (Array.isArray(v)) return;
      if (v == null || v === 0 || v === '' || typeof v === 'number') { st[k] = []; return; }
      if (typeof v === 'object') st[k] = [v]; else st[k] = [];
    });
    Object.keys(OBJ_ARRAY_KEYS).forEach(function (box) {
      var o = st[box];
      if (!o || typeof o !== 'object' || Array.isArray(o)) { st[box] = {}; o = st[box]; }
      OBJ_ARRAY_KEYS[box].forEach(function (k) {
        var v = o[k];
        if (Array.isArray(v)) return;
        if (v == null || v === 0 || typeof v === 'number') { o[k] = []; return; }
        if (typeof v === 'object') o[k] = [v]; else o[k] = [];
      });
    });
    var RES = ['食物', '木材', '石材', '金币', '魔力'];
    if (!st.资源 || typeof st.资源 !== 'object' || Array.isArray(st.资源)) st.资源 = {};
    Object.keys(st.资源).forEach(function (k) {
      if (RES.indexOf(k) === -1) {
        var num = Number(st.资源[k]);
        if (!isNaN(num) && num) st.资源['金币'] = (Number(st.资源['金币']) || 0) + num;
        delete st.资源[k];
      }
    });
    RES.forEach(function (k) { st.资源[k] = Number(st.资源[k]) || 0; });
    return st;
  }

  /* ---------- 格式化助手 ---------- */
  function realmOf(lv) {
    var n = Number(lv) || 1;
    if (n <= 20) return '凡人境';
    if (n <= 40) return '超凡境';
    if (n <= 60) return '支配境';
    if (n <= 80) return '神话境';
    return '神格境';
  }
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
    var txt = (typeof val === 'number') ? fmtNum(val) : String(val == null ? 0 : val);
    return '<div style="' + CARD + '">' +
      '<div style="font-size:11px;color:' + DIM + ';line-height:1.3">' + esc(name) + '</div>' +
      '<div style="font-size:15px;font-weight:700;color:#fff;line-height:1.3">' + esc(txt) + '</div></div>';
  }
  function pregnancyWeeks(lv) {
    var n = Number(lv) || 1;
    return 40 + (n >= 100 ? 25 : n >= 80 ? 20 : n >= 60 ? 15 : n >= 40 ? 10 : n >= 20 ? 5 : 0);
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
    if (x['孕']) p.push('孕' + (Number(x['孕']) || 0) + '/' + pregnancyWeeks(x['等级']) + '周');
    if (x['奴性'] != null) p.push('奴性' + x['奴性']);
    return esc(p.join('·'));
  }
  var PH_NAME = /^(未知|未命名|未知名|无名|待定|佚名|\?+|-+|—+|N\/?A|na)$/i;
  function dedupe(arr) {
    if (!Array.isArray(arr) || !arr.length) return arr;
    var out = [], byName = {}, byTrait = {};
    arr.forEach(function (x) {
      if (!x || typeof x !== 'object') { out.push(x); return; }
      var nm = String(x['名字'] || x['name'] || '').trim();
      var ph = !nm || PH_NAME.test(nm);
      var trait = (x['种族'] || '') + '|' + (x['性别'] || '') + '|' + (x['年龄'] || '');
      var nk = ph ? null : ('n:' + nm), tk = 't:' + trait, pos = -1;
      if (nk && byName.hasOwnProperty(nk)) pos = byName[nk];
      else if (byTrait.hasOwnProperty(tk)) pos = byTrait[tk];
      if (pos >= 0) out[pos] = x; else { pos = out.length; out.push(x); }
      if (nk) byName[nk] = pos;
      byTrait[tk] = pos;
    });
    return out;
  }
  function list(a, role) {
    a = dedupe(a);
    if (!Array.isArray(a) || !a.length) {
      var hint = lastDiag.parsed === 0 ? '暂无（未读到变量块）' : '暂无（若正文有角色登场，说明 AI 漏写 insert）';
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

  /* ---------- 叙事时间解析 ---------- */
  function parseTimeWeeks(text) {
    if (typeof text !== 'string' || !text) return 0;
    var clean = text
      .replace(/<UpdateVariable>[\s\S]*?<\/UpdateVariable>/g, ' ')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/孕\s*\d+\s*\/?\s*\d*\s*周/g, ' ')
      .replace(/孕期\s*\d+\s*周/g, ' ')
      .replace(/第\s*\d+\s*周\s*(刷新|分娩|结算|开始|结束)/g, ' ')
      .replace(/第\s*\d+\s*周/g, ' ');
    var ONE = /(?:过了|经过|又过|转眼|一晃|不知不觉)?\s*(\d+)\s*个?\s*(年|个月|月|周|天)\s*(?:之后|后|过去|过去了)?/g;
    var weeks = 0, m;
    while ((m = ONE.exec(clean))) {
      var n = Number(m[1]) || 0; if (!n) continue;
      var u = m[2];
      if (u === '年') weeks += n * 52;
      else if (u === '个月' || u === '月') weeks += n * 4;
      else if (u === '周') weeks += n;
      else weeks += Math.floor(n / 7);
    }
    return weeks;
  }

  /* ---------- 面板分页 ---------- */
  function paneOverview(st) {
    var hd = st.海岛 || {}, lo = st.领主 || {}, re = st.资源 || {};
    var cap = 200 + (Number(lo.等级) || 1) * 50;   // 魔力上限 = 200 + 领主等级×50，被动不叠加
    var res = Object.keys(re).map(function (k) {
      return bar(k, k === '魔力' ? (fmtNum(re[k]) + ' / ' + fmtNum(cap)) : re[k]);
    }).join('');
    return '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px">' +
        stat('海岛范围', esc(hd.范围 || '—') + '·' + fmtArea(hd.面积平方米)) +
        stat('耕地面积', fmtArea(hd.耕地平方米)) +
        stat('当前周数', '第 ' + esc(hd.当前周数 || '?') + ' 周') +
        stat('领主威望', fmtNum(lo.威望)) +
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
    return '<div style="margin-top:8px">' +
      row('伴侣', list(st.伴侣, true)) + row('仆人', list(st.仆人, true)) +
      row('宠物', list(st.宠物)) + row('后代', list(st.后代)) + '</div>';
  }
  function paneSlave(st) {
    return '<div style="margin-top:8px">' +
      row('俘虏', list(st.俘虏)) + row('女奴', list(st.女奴)) + row('奴隶', list(st.奴隶)) + '</div>';
  }
  function paneThreat(st) {
    var isle = st.岛内 || {};
    return '<div style="margin-top:8px">' +
      row('设施', list(isle.设施)) + row('野兽', list(isle.野兽)) + row('部族', list(isle.异族部落)) + '</div>';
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
    return '<div style="color:' + GOLD + ';font-weight:700;letter-spacing:.5px;font-size:15px">✦ 繁星海域 · 领主面板</div>' +
      '<div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap">' +
        TABS.map(function (t, i) { return tabBtn(i, t[0], cur); }).join('') + '</div>' +
      '<div>' + TABS[cur][1](st) + '</div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:9px;padding-top:7px;border-top:1px dashed ' + LINE + '">' +
        '<span style="font-size:12px;color:#7d8bb3">消息 ' + lastDiag.msgs + ' · 变量块 ' + lastDiag.parsed + ' · ' + esc(lastDiag.source) + ' · ' + BUILD + '</span>' +
        '<span data-ip-refresh="1" style="cursor:pointer;color:' + GOLD + ';border:1px solid ' + LINE + ';border-radius:14px;padding:3px 14px;font-size:12px">⟳ 刷新</span>' +
      '</div>';
  }

  /* ---------- 挂载 ---------- */
  var tabState = {};
  function panelKey(el, idx) {
    var mes = el.closest ? el.closest('.mes') : null;
    if (mes && (mes.getAttribute('mesid') || mes.id)) return 'm' + (mes.getAttribute('mesid') || mes.id);
    return 'i' + idx;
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
      } catch (e) { el.textContent = '面板渲染失败：' + (e && e.message); }
    }
    return n;
  }
  function onClick(ev) {
    var t = ev.target;
    if (!t || !t.closest) return;
    var tab = t.closest('[data-ip-tab]'), rf = t.closest('[data-ip-refresh]');
    if (!tab && !rf) return;
    ev.preventDefault();
    var doc = hostDoc();
    if (tab) {
      var host = t.closest('[data-ip-panel]');
      if (host) {
        var nodes = doc.querySelectorAll('[data-ip-panel]');
        for (var i = 0; i < nodes.length; i++) {
          if (nodes[i] === host) { tabState[panelKey(host, i)] = Number(tab.getAttribute('data-ip-tab')); break; }
        }
      }
    }
    mountAll();
  }

  var doc = hostDoc();
  try { doc.addEventListener('click', onClick, true); } catch (e) {}

  var generating = false, pendingTimer = null;
  function scheduleMount() {
    if (generating) return;
    if (pendingTimer) clearTimeout(pendingTimer);
    pendingTimer = setTimeout(mountAll, 350);
  }
  mountAll();
  [300, 900, 2000].forEach(function (ms) { setTimeout(mountAll, ms); });

  try {
    if (doc.querySelector('#chat') && window.MutationObserver) {
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) if (muts[i].addedNodes && muts[i].addedNodes.length) { scheduleMount(); break; }
      }).observe(doc.querySelector('#chat'), { childList: true });
    }
  } catch (e) {}

  var on = (typeof eventOn === 'function') ? eventOn : null, disposers = [];
  if (on) {
    function bindEv(names, cb) {
      names.forEach(function (nm) { if (!nm) return; try { var h = on(nm, cb); if (h && h.stop) disposers.push(h); } catch (e) {} });
    }
    bindEv(['js_generation_started', 'generation_started'], function () { generating = true; });
    bindEv(['js_generation_ended', 'generation_ended', 'js_generation_stopped', 'generation_stopped'],
      function () { generating = false; setTimeout(mountAll, 250); });
    bindEv(['js_stream_token_received_incrementally'], function () { generating = true; });
    bindEv(['js_stream_token_received_fully'], function () { setTimeout(mountAll, 300); });
    bindEv(['message_received'], function () { if (!generating) setTimeout(mountAll, 350); });
    bindEv(['chat_id_changed'], function () { setTimeout(mountAll, 300); });
  }
  var timer = setInterval(function () { if (!generating) mountAll(); }, 4000);

  window.__ISLAND_PANEL_RENDERER__ = {
    refresh: mountAll,
    version: BUILD,
    destroy: function () {
      try { clearInterval(timer); } catch (e) {}
      try { clearTimeout(pendingTimer); } catch (e) {}
      try { doc.removeEventListener('click', onClick, true); } catch (e) {}
      disposers.forEach(function (h) { try { h.stop(); } catch (e) {} });
    }
  };
  console.log('[海岛领主] 面板渲染器 ' + BUILD + ' 已就绪');
})();
