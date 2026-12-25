const local = document.querySelector('meta[name="match-review-mode"]').content === 'local';
const colors = ['#6453ce', '#137b72', '#bd4c61', '#345a9e', '#935a1b'];
const number = new Intl.NumberFormat('zh-CN');
const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 });
const date = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const $ = selector => document.querySelector(selector);
const pageSize = 10;
let chartObserver;
let radarScores;
let radarSelection;

function html(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
}

const shortName = id => id.split('#')[0];
const displayDate = value => value ? date.format(new Date(value)) : '—';
const displayRate = value => value == null ? '—' : percent.format(value);
const logo = '<img class="joker-icon" src="./public/logo.png" width="19" height="19" alt="小丑" title="伤害和海斗分均最低">';

async function getData(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error || '数据读取失败，请重试。');
  }
  return response.json();
}

function showStatus(message, bad = false) {
  const status = $('#board-status');
  status.hidden = !message;
  status.textContent = message;
  status.classList.toggle('bad', bad);
}

function renderRanks(scores) {
  $('#dataset-meta').textContent = scores.generatedAt
    ? `近 ${scores.window.size} 场 · 更新于 ${displayDate(scores.generatedAt)}`
    : '暂无已生成的战绩';
  $('#rank-list').innerHTML = scores.leaderboard.map((row, index) => `<li class="rank-item ${index === 0 && row.score != null ? 'rank-first' : ''}">
    <div class="rank-person"><span class="rank-place">${row.score == null ? '—' : index + 1}</span><div><strong>${html(shortName(row.riotId))}</strong><small>${html(row.riotId.split('#')[1] ? `#${row.riotId.split('#')[1]}` : '')}</small></div></div>
    <div class="rank-score">${row.score == null ? '—' : number.format(row.score)}</div>
    <div class="rank-detail"><span>${html(row.tier || '暂无评分')}</span><span>${row.games} 场</span></div>
  </li>`).join('');
}

const radarAxes = [
  { key: 'participation', label: '参团率', format: percent },
  { key: 'gold', label: '经济', format: number },
  { key: 'taken', label: '承伤', format: number },
  { key: 'damage', label: '伤害', format: number },
];

function renderRadar() {
  if (!radarScores) return;
  const { members, comparisons = {} } = radarScores;
  const picker = $('#radar-player');
  const current = $('#connection')?.dataset.riotId?.toLowerCase();
  const selected = radarSelection ?? members.find(id => id.toLowerCase() === current) ?? members.find(id => comparisons[id]) ?? members[0];
  picker.innerHTML = members.map(id => `<option value="${html(id)}">${html(id)}</option>`).join('');
  picker.value = selected;
  const comparison = comparisons[selected];
  const root = $('#radar-content');
  $('#radar-summary').textContent = comparison ? `最近 30 场团队对局中的 ${comparison.games} 场有效对比` : '个人与同场队友场均对比';
  if (!comparison) {
    root.innerHTML = '<p class="empty">该玩家暂无对比数据。本地生成战绩后更新。</p>';
    return;
  }

  const center = 130;
  const radius = 72;
  const directions = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const points = ratios => ratios.map((ratio, index) => {
    const [dx, dy] = directions[index];
    return `${center + dx * radius * ratio},${center + dy * radius * ratio}`;
  }).join(' ');
  const ratios = series => radarAxes.map(({ key }) => {
    const limit = key === 'participation' ? 1 : Math.max(comparison.player[key], comparison.team[key], 1) * 1.15;
    return Math.max(0, Math.min(1, series[key] / limit));
  });
  root.innerHTML = `<div class="radar-layout">
    <figure class="radar-figure">
      <svg viewBox="0 0 260 260" aria-hidden="true">
        ${[.25, .5, .75, 1].map(level => `<polygon class="radar-grid" points="${points(Array(4).fill(level))}"/>`).join('')}
        <path class="radar-grid" d="M130 58V202 M58 130H202"/>
        <polygon class="radar-team" points="${points(ratios(comparison.team))}"/>
        <polygon class="radar-person" points="${points(ratios(comparison.player))}"/>
        <text x="130" y="42" text-anchor="middle">参团率</text><text x="214" y="134">经济</text>
        <text x="130" y="224" text-anchor="middle">承伤</text><text x="46" y="134" text-anchor="end">伤害</text>
      </svg>
    </figure>
    <table class="radar-values" aria-label="个人与同场队友场均数值">
      <thead><tr><th scope="col">场均指标</th><th scope="col"><i class="person-dot"></i>个人</th><th scope="col"><i class="team-dot"></i>队友平均</th></tr></thead>
      <tbody>${radarAxes.map(({ key, label, format }) => `<tr><th scope="row">${label}</th><td>${format.format(key === 'participation' ? comparison.player[key] : Math.round(comparison.player[key]))}</td><td>${format.format(key === 'participation' ? comparison.team[key] : Math.round(comparison.team[key]))}</td></tr>`).join('')}</tbody>
    </table>
  </div>`;
}

$('#radar-player').addEventListener('change', event => {
  radarSelection = event.target.value;
  renderRadar();
});
document.addEventListener('match-review-account', renderRadar);

function renderJokers(jokers) {
  const marked = jokers.filter(player => player.count > 0);
  const most = [...marked].sort((a, b) => b.count - a.count || b.rate - a.rate)[0];
  const highestRate = [...marked].sort((a, b) => b.rate - a.rate || b.games - a.games)[0];
  const total = jokers.reduce((sum, player) => sum + player.count, 0);
  let angle = 0;
  const slices = jokers.map((player, index) => {
    const start = angle;
    angle += total ? player.count / total * 360 : 0;
    return `${colors[index]} ${start}deg ${angle}deg`;
  });
  const card = (title, player, detail) => `<article class="glass joker-card"><h3>${title}</h3>
    ${player ? `<div class="joker-name">${logo}<strong>${html(shortName(player.riotId))}</strong></div><p>${detail}</p>` : '<p class="empty">暂无标记</p>'}</article>`;
  $('#joker-grid').innerHTML = card('小丑王', most, most ? `${most.count} 次 · ${displayRate(most.rate)}` : '') +
    card('真·Joker', highestRate, highestRate ? `${displayRate(highestRate.rate)} · ${highestRate.count} / ${highestRate.games} 场` : '') +
    `<section class="glass joker-card distribution"><h3>标记分布</h3><div class="distribution-body">
      <div class="donut" style="--slices: ${total ? slices.join(',') : '#e5e0ee 0deg 360deg'}" aria-hidden="true"><span><strong>${total}</strong><small>次</small></span></div>
      <ul class="distribution-list">${jokers.map((player, index) => `<li><i style="--series:${colors[index]}"></i><span>${html(shortName(player.riotId))}</span><strong>${player.count}</strong></li>`).join('')}</ul>
    </div></section>`;
}

function renderTrend(history, members) {
  const root = $('#trend');
  chartObserver?.disconnect();
  const games = history.slice(0, 15).reverse();
  $('#trend-summary').textContent = `最近 ${games.length || 15} 把 · 对英雄伤害`;
  if (!games.length) { root.innerHTML = '<p class="empty">有战绩后显示趋势。</p>'; return; }
  root.innerHTML = `<canvas height="225" aria-hidden="true"></canvas>
    <div class="trend-controls"><label for="trend-match">查看单场</label><input id="trend-match" type="range" min="1" max="${games.length}" value="${games.length}"></div>
    <div class="trend-values" aria-live="polite"></div>`;
  const canvas = root.querySelector('canvas');
  const control = root.querySelector('input');
  const values = root.querySelector('.trend-values');
  const points = games.map(match => members.map(id => match.participantIds.includes(id) ? match.damageByRiotId[id] : null));
  const ceiling = Math.max(10000, Math.ceil(Math.max(0, ...points.flat().filter(Number.isFinite)) / 10000) * 10000);
  let index = games.length - 1;

  function draw() {
    const width = canvas.clientWidth;
    const height = 225;
    if (!width) return;
    const scale = window.devicePixelRatio || 1;
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    const left = 44;
    const x = step => left + (width - left - 12) * (games.length === 1 ? .5 : step / (games.length - 1));
    const y = damage => height - 23 - (height - 37) * damage / ceiling;
    ctx.font = '11px system-ui';
    for (let tick = 0; tick <= 4; tick++) {
      const value = ceiling * tick / 4;
      ctx.strokeStyle = '#d9d4e4';
      ctx.beginPath(); ctx.moveTo(left, y(value)); ctx.lineTo(width - 12, y(value)); ctx.stroke();
      ctx.fillStyle = '#605973'; ctx.fillText(`${value / 1000}k`, 0, y(value) + 4);
    }
    ctx.strokeStyle = '#aaa0bc';
    ctx.beginPath(); ctx.moveTo(x(index), 13); ctx.lineTo(x(index), y(0)); ctx.stroke();
    for (const [memberIndex, color] of colors.entries()) {
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2;
      ctx.beginPath();
      let prev = false;
      for (const [step, point] of points.entries()) {
        const damage = point[memberIndex];
        if (!Number.isFinite(damage)) { prev = false; continue; }
        if (prev) ctx.lineTo(x(step), y(damage));
        else ctx.moveTo(x(step), y(damage));
        prev = true;
      }
      ctx.stroke();
      for (const [step, point] of points.entries()) {
        if (!Number.isFinite(point[memberIndex])) continue;
        ctx.beginPath(); ctx.arc(x(step), y(point[memberIndex]), index === step ? 4 : 2.4, 0, 2 * Math.PI); ctx.fill();
      }
    }
  }
  function select(step) {
    index = step;
    control.value = String(step + 1);
    const when = displayDate(games[step].playedAt);
    control.setAttribute('aria-valuetext', when);
    values.innerHTML = `<strong>${when}</strong>` + members.map((id, memberIndex) => `<span style="--series:${colors[memberIndex]}"><i></i>${html(shortName(id))} <b>${Number.isFinite(points[step][memberIndex]) ? number.format(points[step][memberIndex]) : '—'}</b></span>`).join('');
    draw();
  }
  control.addEventListener('input', () => select(Number(control.value) - 1));
  canvas.addEventListener('click', event => {
    const ratio = (event.offsetX - 44) / Math.max(canvas.clientWidth - 56, 1);
    select(Math.min(games.length - 1, Math.max(0, Math.round(ratio * (games.length - 1)))));
  });
  chartObserver = new ResizeObserver(draw);
  chartObserver.observe(canvas);
  select(index);
}

function renderHistory(history, scores, page = 0) {
  const root = $('#team-history');
  $('#history-count').textContent = `共 ${history.length} 场`;
  if (!history.length) { root.innerHTML = '<p class="empty">暂无已收录的对局。</p>'; return; }
  const members = scores.members;
  const current = history.slice(page * pageSize, (page + 1) * pageSize);
  const pages = Math.ceil(history.length / pageSize);
  const totals = members.map(id => current.filter(match => match.participantIds.includes(id))
    .map(match => match.damageByRiotId[id]).filter(Number.isFinite));
  const rows = current.map(match => {
    const values = match.participantIds.map(id => match.damageByRiotId[id]).filter(Number.isFinite);
    const max = values.length >= 2 ? Math.max(...values) : null;
    const min = values.length >= 2 ? Math.min(...values) : null;
    const winner = scores.marks[match.matchKey]?.joker;
    return `<tr><th scope="row">${displayDate(match.playedAt)}</th>${members.map(id => {
      if (!match.participantIds.includes(id)) return '<td class="absent">—</td>';
      const damage = match.damageByRiotId[id];
      if (damage == null) return '<td class="absent">缺数据</td>';
      const top = max !== min && damage === max;
      const low = max !== min && damage === min;
      return `<td class="${top ? 'high-damage' : low ? 'low-damage' : ''}"><span class="damage-value">${number.format(damage)}${top ? '<span role="img" aria-label="最高伤害" title="最高伤害">👍</span>' : ''}${winner === id ? logo : ''}</span></td>`;
    }).join('')}</tr>`;
  });
  const footer = [false, true].map(average => `<tr><th scope="row">本页${average ? '场均' : '总伤害'}</th>${totals.map(entries => {
    const sum = entries.reduce((acc, value) => acc + value, 0);
    return `<td>${entries.length ? number.format(average ? Math.round(sum / entries.length) : sum) : '—'}</td>`;
  }).join('')}</tr>`).join('');
  root.innerHTML = `<div class="table-scroll" tabindex="0" aria-label="历史伤害表"><table><thead><tr><th scope="col">对局时间</th>${members.map(id => `<th scope="col" title="${html(id)}">${html(shortName(id))}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody><tfoot>${footer}</tfoot></table></div>
    <nav class="pager" aria-label="历史分页"><button type="button" data-page="back" ${page === 0 ? 'disabled' : ''}>上一页</button><span>第 ${page + 1} / ${pages} 页</span><button type="button" data-page="next" ${page + 1 >= pages ? 'disabled' : ''}>下一页</button></nav>`;
  for (const button of root.querySelectorAll('[data-page]')) {
    button.addEventListener('click', () => {
      renderHistory(history, scores, page + (button.dataset.page === 'next' ? 1 : -1));
      (root.querySelector(`[data-page="${button.dataset.page}"]:enabled`) || root.querySelector('[data-page]:enabled'))?.focus();
    });
  }
}

function render({ history, scores }) {
  radarScores = scores;
  renderRanks(scores);
  renderRadar();
  renderJokers(scores.jokers);
  renderTrend(history.list, scores.members);
  renderHistory(history.list, scores);
}

async function refresh() {
  if (local) return getData('./api/team');
  const [history, scores] = await Promise.all([getData('./history.json'), getData('./scores.json')]);
  return { history, scores };
}

if (local) {
  const generate = $('#generate-team');
  generate.addEventListener('click', async () => {
    generate.disabled = true;
    generate.textContent = '正在生成…';
    showStatus('正在查询固定玩家并计算海斗分。');
    try {
      const result = await getData('./api/team/generate', { method: 'POST' });
      render(result);
      showStatus([`新增 ${result.added} 场，累计 ${result.history.list.length} 场。`, ...result.scores.notices].join(' '));
    } catch (error) {
      showStatus(error.message, true);
    } finally {
      generate.disabled = false;
      generate.textContent = '生成战绩';
    }
  });
  const tabs = [...document.querySelectorAll('[data-view]')];
  for (const tab of tabs) tab.addEventListener('click', () => {
    for (const item of tabs) {
      const selected = tab === item;
      item.setAttribute('aria-pressed', selected);
      $(`#${item.dataset.view}-view`).hidden = !selected;
    }
  });
}

refresh().then(snapshot => {
  render(snapshot);
  if (snapshot.scores.notices.length) showStatus(snapshot.scores.notices.join(' '));
}).catch(error => {
  $('#dataset-meta').textContent = '战绩暂时无法读取';
  showStatus(error.message, true);
}).finally(() => {
  if (local) $('#generate-team').disabled = false;
});
