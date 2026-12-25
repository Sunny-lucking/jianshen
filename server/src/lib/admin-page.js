/**
 * 管理后台单页（GET /fit/admin）：举报处理 + 意见反馈查看。纯静态 HTML，无外部依赖。
 * 所有数据通过 /fit/api/admin/* 携带口令（x-admin-token，本地存 localStorage）获取。
 */
export const ADMIN_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex, nofollow" />
<link rel="icon" href="data:," />
<title>每日健身打卡 · 管理后台</title>
<style>
  :root { --brand:#ff2b4e; --ink:#1c1c22; --ink-2:#55555f; --ink-3:#8a8a95; --line:#ececf1; --bg:#f6f6f8; --ok:#15803d; --warn:#b45309; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font: 14px/1.6 -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; }
  a { color: var(--brand); }
  .wrap { max-width: 880px; margin: 0 auto; padding: 16px 14px 60px; }
  header { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom: 12px; }
  header h1 { font-size: 18px; margin: 0; }
  .card { background:#fff; border:1px solid var(--line); border-radius: 14px; padding: 14px; margin-bottom: 12px; }
  .row { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
  .grow { flex: 1; min-width: 0; }
  input[type=password], input[type=text] { height: 40px; border:1px solid var(--line); border-radius: 10px; padding: 0 12px; font-size: 14px; outline: none; background:#fff; }
  input:focus { border-color: var(--brand); }
  button { height: 36px; padding: 0 14px; border-radius: 10px; border: 1px solid var(--line); background:#fff; font-size: 13px; font-weight: 600; cursor: pointer; white-space: nowrap; }
  button.primary { background: var(--brand); border-color: var(--brand); color:#fff; }
  button.danger { background:#fff1f2; border-color:#ffc7cf; color:#c81e3b; }
  button.ghost { color: var(--ink-2); }
  button:active { transform: scale(0.98); }
  .tabs { display:flex; gap:8px; margin: 4px 0 12px; }
  .tabs button { height: 40px; border-radius: 999px; padding: 0 16px; font-size: 14px; }
  .tabs button.on { background: var(--ink); border-color: var(--ink); color:#fff; }
  .badge { display:inline-block; min-width: 18px; padding: 0 5px; height: 18px; line-height: 18px; text-align:center; border-radius: 9px; background: var(--brand); color:#fff; font-size: 11px; margin-left: 4px; }
  .item { background:#fff; border:1px solid var(--line); border-radius: 14px; padding: 12px 14px; margin-bottom: 10px; }
  .item-head { display:flex; align-items:center; justify-content:space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
  .tag { display:inline-block; padding: 1px 8px; border-radius: 999px; font-size: 12px; font-weight:600; background:#f1f1f4; color: var(--ink-2); }
  .tag.pending, .tag.new { background:#fff1f2; color:#c81e3b; }
  .tag.hidden { background:#ecfdf3; color: var(--ok); }
  .tag.dismissed, .tag.done { background:#f1f1f4; color: var(--ink-3); }
  .tag.restored { background:#eff6ff; color:#1d4ed8; }
  .meta { font-size: 12px; color: var(--ink-3); margin-bottom: 6px; }
  .quote { background:#f8f8fa; border-radius: 10px; padding: 8px 10px; font-size: 13px; white-space: pre-wrap; word-break: break-word; margin: 6px 0; }
  .photos { display:flex; gap:6px; flex-wrap: wrap; margin: 6px 0; }
  .photos img { width: 64px; height: 64px; object-fit: cover; border-radius: 8px; border:1px solid var(--line); }
  .actions { display:flex; gap:8px; flex-wrap: wrap; margin-top: 8px; }
  .empty { text-align:center; color: var(--ink-3); padding: 28px 0; }
  .toast { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); background: rgba(20,20,26,.9); color:#fff; padding: 9px 14px; border-radius: 10px; font-size: 13px; display:none; z-index: 9; max-width: 90vw; }
  .hint { font-size: 12px; color: var(--ink-3); }
  .stat-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; margin-bottom: 12px; }
  .stat-box { background:#fff; border:1px solid var(--line); border-radius: 12px; padding: 10px 12px; }
  .stat-box span { display:block; font-size: 12px; color: var(--ink-3); }
  .stat-box b { font-size: 22px; font-weight: 800; color: var(--ink); line-height: 1.3; }
  .stat-box small { font-size: 12px; font-weight: 400; color: var(--ink-3); margin-left: 2px; }
  .bars { display:flex; flex-direction:column; gap:6px; margin-top: 8px; }
  .bar-row { display:flex; align-items:center; gap:8px; font-size: 12px; color: var(--ink-2); }
  .bar-row .d { width: 48px; flex:none; color: var(--ink-3); }
  .bar-track { flex:1; height: 10px; background:#f1f1f4; border-radius: 6px; overflow:hidden; }
  .bar-fill { height:100%; background: var(--brand); border-radius: 6px; min-width: 2px; }
  .bar-row .v { width: 76px; flex:none; text-align:right; color: var(--ink-2); }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>每日健身打卡 · 管理后台</h1>
    <button class="ghost" id="clearToken" type="button" style="display:none">清除口令</button>
  </header>

  <div class="card" id="tokenCard">
    <div class="row">
      <input id="token" class="grow" type="password" placeholder="请输入管理口令（FIT_ADMIN_TOKEN）" autocomplete="off" />
      <button class="primary" id="saveToken" type="button">保存并加载</button>
    </div>
    <div class="hint" style="margin-top:6px">口令只保存在本机浏览器 localStorage，仅用于调用 /fit/api/admin 接口。</div>
  </div>

  <div id="main" style="display:none">
    <div class="tabs">
      <button type="button" data-tab="reports" class="on">举报处理<span class="badge" id="badgeReports">0</span></button>
      <button type="button" data-tab="feedback">意见反馈<span class="badge" id="badgeFeedback">0</span></button>
      <button type="button" data-tab="stats">运营数据</button>
    </div>
    <div class="row" style="margin-bottom:10px">
      <select id="filter" style="height:36px;border:1px solid var(--line);border-radius:10px;padding:0 8px;background:#fff">
        <option value="pending">只看待处理</option>
        <option value="all">全部</option>
      </select>
      <span class="hint grow" id="stat"></span>
      <button type="button" id="refresh">刷新</button>
    </div>
    <div id="list"></div>
  </div>
</div>
<div class="toast" id="toast"></div>
<script>
(function () {
  var API = '/fit/api/admin';
  var state = { token: localStorage.getItem('fit_admin_token') || '', tab: 'reports', filter: 'pending' };
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toast._t); toast._t = setTimeout(function () { t.style.display = 'none'; }, 2600); }
  function fmt(iso) { if (!iso) return ''; var d = new Date(iso); if (isNaN(d.getTime())) return iso; var p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }
  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ 'x-admin-token': state.token }, opts.body ? { 'Content-Type': 'application/json' } : {});
    return fetch(API + path, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new Error(data.error || ('请求失败（' + res.status + '）'));
        return data;
      });
    });
  }
  function showMain(on) { $('main').style.display = on ? 'block' : 'none'; $('tokenCard').style.display = on ? 'none' : 'block'; $('clearToken').style.display = on ? 'inline-block' : 'none'; }
  function setFilterByTab() {
    var f = $('filter');
    f.innerHTML = state.tab === 'reports'
      ? '<option value="pending">只看待处理</option><option value="all">全部举报</option>'
      : '<option value="new">只看新反馈</option><option value="all">全部反馈</option>';
    f.value = state.filter;
  }
  function load() {
    if (!state.token) { showMain(false); return; }
    showMain(true);
    $('list').innerHTML = '<div class="empty">加载中…</div>';
    if (state.tab === 'stats') {
      $('filter').style.display = 'none';
      api('/stats').then(function (data) {
        renderStats(data);
        $('stat').textContent = '数据截至 ' + data.today + '（北京时间）';
        refreshBadges();
      }).catch(function (err) { $('list').innerHTML = '<div class="empty">' + esc(err.message) + '</div>'; });
      return;
    }
    $('filter').style.display = 'inline-block';
    var path = state.tab === 'reports' ? '/reports?status=' + state.filter : '/feedback?status=' + state.filter;
    api(path).then(function (data) {
      if (state.tab === 'reports') { renderReports(data); $('stat').textContent = '待处理 ' + data.counts.pending + ' 条 · 累计 ' + data.counts.total + ' 条'; }
      else { renderFeedback(data); $('stat').textContent = '未处理 ' + data.counts.news + ' 条 · 累计 ' + data.counts.total + ' 条'; }
      refreshBadges();
    }).catch(function (err) {
      $('list').innerHTML = '<div class="empty">' + esc(err.message) + '</div>';
      if (/口令|UNAUTHORIZED/.test(err.message)) { /* 口令失效时停留在提示页 */ }
    });
  }
  function statBox(label, value, unit) {
    return '<div class="stat-box"><span>' + esc(label) + '</span><b>' + esc(value) + (unit ? '<small>' + esc(unit) + '</small>' : '') + '</b></div>';
  }
  function renderStats(data) {
    var t = data.totals || {};
    var boxes = statBox('累计用户', t.users) + statBox('近 7 天新用户', t.newUsers7d)
      + statBox('今日打卡', t.todayCheckins, '次 / ' + t.todayUsers + ' 人') + statBox('近 7 天打卡', t.weekCheckins, '次')
      + statBox('近 7 天活跃', t.weekUsers, '人') + statBox('累计正式打卡', t.formalTotal, '次')
      + statBox('补卡', t.makeupTotal, '次')
      + statBox('公开动态', t.publicPosts, '条') + statBox('点赞', t.likes) + statBox('快捷回应', t.reactions)
      + statBox('待处理举报', t.reportsPending, '条') + statBox('新反馈', t.feedbackNew, '条');
    var maxN = 1; (data.series || []).forEach(function (p) { if (p.checkins > maxN) maxN = p.checkins; });
    var bars = (data.series || []).map(function (p) {
      return '<div class="bar-row"><span class="d">' + esc(String(p.date).slice(5)) + '</span><div class="bar-track"><div class="bar-fill" style="width:' + Math.round((p.checkins / maxN) * 100) + '%"></div></div><span class="v">' + p.users + ' 人 · ' + p.checkins + ' 次</span></div>';
    }).join('');
    $('list').innerHTML = '<div class="stat-grid">' + boxes + '</div>'
      + '<div class="card"><b>最近 7 天：每日正式打卡人数 / 次数</b><div class="bars">' + bars + '</div></div>';
  }
  function refreshBadges() {
    api('/reports?status=pending').then(function (d) { $('badgeReports').textContent = d.counts.pending; }).catch(function () {});
    api('/feedback?status=new').then(function (d) { $('badgeFeedback').textContent = d.counts.news; }).catch(function () {});
  }
  var TYPE = { strength: '力量', cardio: '有氧', stretch: '拉伸', other: '其他' };
  var STATUS = { pending: '待处理', dismissed: '已忽略', hidden: '已下架', restored: '已恢复' };
  function renderReports(data) {
    if (!data.reports.length) { $('list').innerHTML = '<div class="empty">' + (state.filter === 'pending' ? '没有待处理的举报 🎉' : '暂无举报记录') + '</div>'; return; }
    $('list').innerHTML = data.reports.map(function (r) {
      var photoHtml = r.photos.length ? '<div class="photos">' + r.photos.map(function (u) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener"><img src="' + esc(u) + '" alt="打卡照片" /></a>'; }).join('') + '</div>' : '';
      var checkinInfo = r.checkinMissing
        ? '<div class="quote">打卡记录已不存在（可能已被用户撤销或删除）</div>'
        : '<div class="meta">打卡：' + esc(r.checkinDate) + ' · ' + esc(TYPE[r.type] || r.type || '其他') + (r.durationMin != null ? ' · ' + r.durationMin + ' 分钟' : '') + (r.location ? ' · 📍 ' + esc(r.location) : '') + (r.isPublic ? '' : ' · 用户未公开') + (r.adminHidden ? ' · 已下架' : '') + '</div>' + (r.note ? '<div class="quote">' + esc(r.note) + '</div>' : '') + photoHtml;
      var actions = '';
      if (r.status === 'pending') {
        actions += '<button type="button" class="danger" data-act="hide" data-id="' + esc(r.id) + '">下架该动态</button>';
        actions += '<button type="button" class="ghost" data-act="dismiss" data-id="' + esc(r.id) + '">忽略举报</button>';
      } else if (r.status === 'hidden') {
        actions += '<button type="button" data-act="restore" data-id="' + esc(r.id) + '">恢复显示</button>';
      } else if (r.status === 'restored') {
        actions += '<button type="button" class="danger" data-act="hide" data-id="' + esc(r.id) + '">再次下架</button>';
      }
      return '<div class="item">'
        + '<div class="item-head"><span><span class="tag ' + esc(r.status) + '">' + esc(STATUS[r.status] || r.status) + '</span> <b>' + esc(r.reason) + '</b></span><span class="meta">' + fmt(r.reportedAt) + '</span></div>'
        + '<div class="meta">举报人：' + esc(r.reporterName) + ' → 作者：' + esc(r.authorName) + (r.handledAt ? ' · 处理于 ' + fmt(r.handledAt) : '') + '</div>'
        + (r.detail ? '<div class="quote">补充说明：' + esc(r.detail) + '</div>' : '')
        + checkinInfo
        + (actions ? '<div class="actions">' + actions + '</div>' : '')
        + '</div>';
    }).join('');
  }
  function renderFeedback(data) {
    if (!data.feedback.length) { $('list').innerHTML = '<div class="empty">' + (state.filter === 'new' ? '没有未处理的反馈' : '暂无反馈记录') + '</div>'; return; }
    $('list').innerHTML = data.feedback.map(function (f) {
      var actions = f.status === 'new'
        ? '<button type="button" class="primary" data-fb="done" data-id="' + esc(f.id) + '">标记已处理</button>'
        : '<button type="button" class="ghost" data-fb="reopen" data-id="' + esc(f.id) + '">重新打开</button>';
      return '<div class="item">'
        + '<div class="item-head"><span><span class="tag ' + esc(f.status) + '">' + (f.status === 'new' ? '新反馈' : '已处理') + '</span> <b>' + esc(f.userName) + '</b></span><span class="meta">' + fmt(f.createdAt) + '</span></div>'
        + '<div class="meta">' + (f.page ? '页面：' + esc(f.page) + ' · ' : '') + (f.contact ? '联系方式：' + esc(f.contact) : '未留联系方式') + (f.handledAt ? ' · 处理于 ' + fmt(f.handledAt) : '') + '</div>'
        + '<div class="quote">' + esc(f.content) + '</div>'
        + '<div class="actions">' + actions + '</div>'
        + '</div>';
    }).join('');
  }
  $('saveToken').addEventListener('click', function () {
    var v = $('token').value.trim();
    if (!v) { toast('请输入管理口令'); return; }
    state.token = v; localStorage.setItem('fit_admin_token', v); state.filter = 'pending'; setFilterByTab(); load();
  });
  $('token').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('saveToken').click(); });
  $('clearToken').addEventListener('click', function () { state.token = ''; localStorage.removeItem('fit_admin_token'); $('token').value = ''; showMain(false); });
  $('refresh').addEventListener('click', load);
  $('filter').addEventListener('change', function () { state.filter = this.value; load(); });
  Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (btn) {
    btn.addEventListener('click', function () {
      state.tab = btn.getAttribute('data-tab');
      state.filter = state.tab === 'reports' ? 'pending' : state.tab === 'feedback' ? 'new' : 'all';
      Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) { b.classList.toggle('on', b === btn); });
      setFilterByTab(); load();
    });
  });
  $('list').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-act],button[data-fb]');
    if (!b) return;
    var id = b.getAttribute('data-id');
    var isReport = b.hasAttribute('data-act');
    var action = b.getAttribute(isReport ? 'data-act' : 'data-fb');
    if (isReport && action === 'hide' && !confirm('确认下架这条动态？下架后它不会出现在首页动态流，可随时恢复。')) return;
    b.disabled = true;
    var p = isReport
      ? api('/reports/' + encodeURIComponent(id) + '/action', { method: 'POST', body: JSON.stringify({ action: action }) })
      : api('/feedback/' + encodeURIComponent(id) + '/action', { method: 'POST', body: JSON.stringify({ action: action }) });
    p.then(function () { toast(isReport ? ({ hide: '已下架该动态', dismiss: '已忽略该举报', restore: '已恢复显示' }[action] || '操作成功') : (action === 'done' ? '已标记处理' : '已重新打开')); load(); })
      .catch(function (err) { b.disabled = false; toast(err.message); });
  });
  setFilterByTab();
  if (state.token) load(); else showMain(false);
})();
</script>
</body>
</html>`;
