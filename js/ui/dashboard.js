// Dashboard: hero (this month vs last), three tiles, monthly cost & kWh chart.
import { summary, monthlySeries, sortNewestFirst } from '../model.js';

const money = new Intl.NumberFormat('en-SG', { style: 'currency', currency: 'SGD', currencyDisplay: 'narrowSymbol' });
const $m = (x) => money.format(x).replace(/^SGD\s?/, '$');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLong = (key) => `${MON[+key.slice(5, 7) - 1]} ${key.slice(0, 4)}`;
const monthShort = (key) => `${MON[+key.slice(5, 7) - 1]} '${key.slice(2, 4)}`;
const nf = (x, d) => x.toLocaleString('en-SG', { minimumFractionDigits: d, maximumFractionDigits: d });
const cssVar = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

let chart = null;
let refs = null;
let lastEl = null;
let lastState = null;
let schemeListening = false;
let loadListening = false;

function build(el) {
  el.textContent = '';
  const mk = (tag, cls, parent) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    parent.append(n);
    return n;
  };
  const root = mk('div', 'dash', el);
  const banner = mk('button', 'dash-banner', root);
  banner.type = 'button';
  banner.hidden = true;
  banner.addEventListener('click', () => { if (banner.dataset.id) openNeedKwh(banner.dataset.id); });
  const hero = mk('div', 'dash-hero', root);
  const heroLabel = mk('div', 'dash-hero-label', hero);
  const heroBig = mk('div', 'dash-hero-big num', hero);
  const heroCmp = mk('div', 'dash-hero-cmp', hero);
  const heroDelta = mk('span', 'dash-hero-delta num', heroCmp);
  const heroVs = mk('span', 'dash-hero-vs num', heroCmp);
  const heroMeta = mk('div', 'dash-hero-meta num', hero);

  const tilesWrap = mk('div', 'dash-tiles', root);
  const tile = (label) => {
    const t = mk('div', 'dash-tile', tilesWrap);
    mk('small', '', t).textContent = label;
    return mk('b', 'num', t);
  };
  const tAvg = tile('Avg $/kWh');
  const tCost = tile('Total spend');
  const tKwh = tile('Total kWh');

  const card = mk('div', 'card dash-chart-card', root);
  mk('b', 'dash-chart-title', card).textContent = 'Monthly cost & kWh';
  const cv = mk('div', 'dash-cv', card);
  const canvas = mk('canvas', '', cv);
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Monthly cost as bars and kWh as a line');
  refs = { banner, hero, heroLabel, heroBig, heroCmp, heroDelta, heroVs, heroMeta, tAvg, tCost, tKwh, card, canvas };
}

// Opens the edit sheet by clicking the matching row in #sessions (expanding "Show all" first if it's beyond the limit).
function openNeedKwh(id) {
  const find = () => [...document.querySelectorAll('#sessions .ss-row')].find((b) => b.dataset.id === id);
  let row = find();
  if (!row) { document.querySelector('#sessions .ss-more')?.click(); row = find(); }
  row?.click();
}

function renderBanner(need) {
  const b = refs.banner;
  b.hidden = need.length === 0;
  if (!need.length) { delete b.dataset.id; return; }
  const oldest = sortNewestFirst(need).at(-1);
  const names = new Set(need.map((s) => s.charger || ''));
  const what = names.size === 1 && oldest.charger ? oldest.charger : 'receipt';
  b.dataset.id = oldest.id;
  b.textContent = `✉ ${need.length} ${what} charge${need.length === 1 ? '' : 's'} need${need.length === 1 ? 's' : ''} kWh — tap to add`;
}

function renderHero(sum, hasAny) {
  const r = refs;
  r.hero.classList.toggle('dash-hero-empty', !hasAny);
  if (!hasAny) {
    r.heroLabel.textContent = 'No sessions yet';
    r.heroBig.textContent = $m(0);
    r.heroCmp.hidden = true;
    r.heroMeta.textContent = 'Tap + to log your first charge';
    return;
  }
  const emptyMonth = sum.current.n === 0;
  const a = emptyMonth ? sum.latest : sum.current;
  const b = emptyMonth ? sum.latestPrev : sum.previous;
  r.heroLabel.textContent = emptyMonth
    ? `No sessions yet this month · latest: ${monthLong(a.key)}`
    : `This month · ${monthLong(a.key)}`;
  r.heroBig.textContent = $m(a.cost);
  r.heroCmp.hidden = false;
  if (b && b.n > 0) {
    const d = a.cost - b.cost;
    const pct = b.cost ? ` (${Math.round(Math.abs(d / b.cost) * 100)}%)` : '';
    r.heroDelta.textContent = `${d >= 0 ? '▲' : '▼'} ${$m(Math.abs(d))}${pct}`;
    r.heroDelta.hidden = false;
    r.heroVs.textContent = `vs ${monthLong(b.key)} ${$m(b.cost)}`;
  } else {
    r.heroDelta.hidden = true;
    r.heroVs.textContent = b ? `vs ${monthLong(b.key)}: no sessions` : 'No earlier month to compare';
  }
  r.heroMeta.textContent = `${nf(a.kwh, 1)} kWh · ${a.n} session${a.n === 1 ? '' : 's'}`;
}

function renderChart(series) {
  refs.card.hidden = series.length === 0;
  if (!series.length) return;
  if (!window.Chart) {
    if (!loadListening) {
      loadListening = true;
      window.addEventListener('load', () => { loadListening = false; if (lastEl) renderDashboard(lastEl, lastState); }, { once: true });
    }
    return;
  }
  const labels = series.map((m) => monthShort(m.key));
  const cost = series.map((m) => +m.cost.toFixed(2));
  const kwh = series.map((m) => +m.kwh.toFixed(1));
  if (chart) {
    chart.data.labels = labels;
    chart.data.datasets[0].data = cost;
    chart.data.datasets[1].data = kwh;
    chart.$series = series;
    chart.update('none');
    return;
  }
  const accent = cssVar('--accent'), accent2 = cssVar('--accent2'), muted = cssVar('--muted'), line = cssVar('--line');
  chart = new window.Chart(refs.canvas, {
    data: {
      labels,
      datasets: [
        { type: 'bar', label: 'Cost (SGD)', data: cost, backgroundColor: accent, borderRadius: 3, yAxisID: 'y', order: 2 },
        { type: 'line', label: 'kWh', data: kwh, borderColor: accent2, backgroundColor: accent2, pointRadius: 2, tension: 0.3, yAxisID: 'y1', order: 1 },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { labels: { color: muted, boxWidth: 12 } },
        tooltip: {
          callbacks: {
            label: (ctx) => (ctx.datasetIndex === 0 ? `Cost: ${$m(ctx.parsed.y)}` : `Energy: ${nf(ctx.parsed.y, 1)} kWh`),
            afterBody: (items) => {
              const m = chart.$series?.[items[0].dataIndex];
              return m && m.kwh > 0 ? `Rate: $${(m.cost / m.kwh).toFixed(3)}/kWh` : '';
            },
          },
        },
      },
      scales: {
        x: { ticks: { color: muted, maxRotation: 60, autoSkip: true, maxTicksLimit: 8, font: { size: 10 } }, grid: { display: false } },
        y: { position: 'left', beginAtZero: true, ticks: { color: muted, maxTicksLimit: 6, callback: (v) => '$' + v }, grid: { color: line } },
        y1: { position: 'right', beginAtZero: true, ticks: { color: muted, maxTicksLimit: 6 }, grid: { display: false } },
      },
    },
  });
  chart.$series = series;
}

export function renderDashboard(el, state) {
  lastEl = el; lastState = state;
  if (!refs || !el.contains(refs.hero)) {
    if (chart) { chart.destroy(); chart = null; }
    build(el);
  }
  if (!schemeListening) {
    schemeListening = true;
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (chart) { chart.destroy(); chart = null; }
      if (lastEl) renderDashboard(lastEl, lastState);
    });
  }
  const sessions = state.sessions || [];
  const sum = summary(sessions);
  renderBanner(sum.needKwh);
  renderHero(sum, sessions.length > 0);
  refs.tAvg.textContent = '$' + nf(sum.total.avgRate, 3);
  refs.tCost.textContent = $m(sum.total.cost);
  refs.tKwh.textContent = nf(sum.total.kwh, 0);
  renderChart(monthlySeries(sessions));
}
