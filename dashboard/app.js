// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable table, a per-protocol detail view with the model's own
// inputs and the protocol's farm plan, and a model sandbox that re-ranks the board live. No
// network: every byte it shows is in data.js.
(() => {
  'use strict';

  const DATA = window.RADAR;
  if (!DATA) return;
  const app = document.getElementById('board');
  const state = {
    q: '',
    category: 'all',
    chain: 'all',
    status: 'all',
    tab: 'pre-token',
    sort: 'implied',
    dir: -1,
    selected: null,
    sandbox: null,
  };

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  /** A compact dollar figure: $2.75B, $512.4M, $48K. */
  const fmtUsd = (n) => {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    const a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  };
  /** The same, without the n/a guard (the farm plan's own numbers are never null). */
  const fmtUsdShort = (n) => {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  };
  const fmtPct = (n) => {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  };
  const fmtAge = (days) => {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  };
  /** A multiple with four decimals, trailing zeroes trimmed but one decimal kept. */
  const fmtMult = (n) => (Math.round(n * 10000) / 10000).toFixed(4).replace(/0+$/, '').replace(/\.$/, '.0');

  // The model in one function: the page recomputes a row from the snapshot figures and checks
  // the number board.json carries, so the page's code and the board's data are visibly the same
  // arithmetic. The category multiple is the market's own price for the row's category, read from
  // the snapshot's live-token protocols; the sandbox may change the three weights, never the
  // multiple, so a re-ranked board still prices every category off the same market.
  const impliedOf = (row, model) => {
    const growth = clamp(row.change_7d ?? 0, model.growth_floor, model.growth_cap);
    const growthMult = 1 + (growth / 100) * model.growth_weight;
    const age = row.age_days ?? model.unknown_age_days;
    const maturity =
      model.maturity_floor + (clamp(age, 0, model.maturity_days) / model.maturity_days) * model.maturity_range;
    const chainMult = 1 + model.chain_step * clamp((row.chains || []).length - 1, 0, model.chain_max_extra);
    return Math.max(1, Math.round(row.tvl_usd * row.category_multiple * growthMult * maturity * chainMult));
  };

  /** Build an element: h('td', {class: 'num'}, 'text', childNode, [moreNodes]). */
  const h = (tag, attrs, ...kids) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'html') node.innerHTML = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined) continue;
      node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    }
    return node;
  };

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL, age,
  // seven-day growth and implied value decide the action, the capital, the hold and every cost and
  // time. No name is special-cased.
  const chainOf = (p) => (p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain');
  const capitalFor = (p) => {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  };
  const holdDaysFor = (age) => {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  };
  const actionFor = (p, capital, chain) => {
    const c = (p.category || '').toLowerCase();
    const name = p.name;
    if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
      return `Lend $${capital} of USDC on ${name} (${chain}) and leave the deposit earning.`;
    }
    if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) {
      return `Add $${capital} of liquidity to ${name}'s busiest pool on ${chain} and leave it in place.`;
    }
    if (c.includes('bridge')) {
      return `Bridge $${capital} of USDC to ${chain} with ${name}, then put the bridged funds to work in its app.`;
    }
    if (c.includes('staking') || c.includes('restak')) {
      return `Stake $${capital} of the chain's staking asset through ${name} and hold the receipt token.`;
    }
    if (c.includes('perpetual') || c.includes('derivative')) {
      return `Put $${capital} of USDC up as margin on ${name} and open one small hedged trade.`;
    }
    if (c.includes('prediction')) {
      return `Fund the account with $${capital} and take one position on a ${name} market.`;
    }
    if (c.includes('curator') || c.includes('allocator')) {
      return `Put $${capital} into a ${name} vault on ${chain} and hold the shares.`;
    }
    if (c.includes('stable')) {
      return `Mint or hold $${capital} of the stable asset through ${name} on ${chain}.`;
    }
    if (c.includes('rwa')) {
      return `Mint $${capital} of the yield-bearing asset ${name} issues on ${chain} and hold it.`;
    }
    if (c.includes('insurance')) {
      return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy live.`;
    }
    return `Put $${capital} of USDC into ${name} on ${chain} and leave the position open.`;
  };
  const stepText = (step) => {
    let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
    if (s.length > 600) s = `${s.slice(0, 596)}...`;
    if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
    return s;
  };
  const farmSteps = (p) => {
    const chain = chainOf(p);
    const capital = capitalFor(p);
    const hold = holdDaysFor(p.age_days);
    const growth = p.change_7d;
    let check;
    if (growth !== null && growth !== undefined && growth <= -10) {
      check = `TVL fell ${Math.abs(growth).toFixed(1)}% in 7 days to ${fmtUsdShort(p.tvl_usd)}: put in half the $${capital} now and add the rest only once the next snapshot is flat or up.`;
    } else if (growth !== null && growth !== undefined && growth >= 20) {
      check = `TVL rose ${growth.toFixed(1)}% in 7 days to ${fmtUsdShort(p.tvl_usd)}: the crowd is already here, so keep the stake small and do not add to it.`;
    } else {
      check = `At ${fmtUsdShort(p.tvl_usd)} of TVL and a model value of ${fmtUsdShort(p.implied_value_usd)}, a $${capital} position is a scouting stake: look again in a week before adding more.`;
    }
    return [
      {
        text: 'Open a new wallet that will only ever hold this farm, and write its seed phrase on paper, never in a file.',
        cost: 'under $3 of gas for the first transaction',
        time: '5 minutes',
      },
      {
        text: actionFor(p, capital, chain),
        cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
        time: '15 minutes to set up',
      },
      {
        text: 'Do one qualifying action every week — a deposit, a borrow, a swap or a vote — so the wallet looks used, not parked.',
        cost: 'about $2 of gas a week',
        time: '10 minutes a week',
      },
      {
        text: `Leave the position untouched for at least ${hold} days, so the activity shows up in more than one snapshot.`,
        cost: `the $${capital} stays in the position`,
        time: `${hold} days`,
      },
      { text: check, cost: 'nothing but the check', time: '10 minutes' },
      {
        text: "Before withdrawing anything, open the protocol's own points or rewards page and claim only from the link it publishes itself.",
        cost: 'no fee to check, and never pay to claim',
        time: '10 minutes',
      },
      {
        text: 'Keep a farm log — wallet, dates, every transaction — so you can repeat the position or unwind it cleanly.',
        cost: 'nothing but the log',
        time: '5 minutes',
      },
    ].map(stepText);
  };

  /** The board's state lives in the URL hash, so a filtered view is a link. */
  const readHash = () => {
    const hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    const params = new URLSearchParams(hash);
    for (const key of ['q', 'category', 'chain', 'status', 'tab']) {
      const v = params.get(key);
      if (v) state[key] = v;
    }
    const selected = params.get('p');
    if (selected) state.selected = selected;
  };
  const writeHash = () => {
    const params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.status !== 'all') params.set('status', state.status);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    const next = params.toString();
    window.history.replaceState(
      null,
      '',
      next ? `#${next}` : window.location.pathname + window.location.search,
    );
  };

  // The rows as the board carries them, with the sandbox's re-rank applied on top when it is on.
  const effectiveRows = () => {
    if (!state.sandbox) return DATA.rows;
    const m = { ...DATA.model, ...state.sandbox };
    return DATA.rows.map((r) => ({ ...r, implied_value_usd: impliedOf(r, m) }));
  };
  const rows = () => {
    const q = state.q.trim().toLowerCase();
    return effectiveRows().filter((r) => {
      if (state.status === 'watchlist' && !r.on_watchlist) return false;
      if (state.status === 'early' && r.on_watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
      if (!q) return true;
      const hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.includes(q);
    });
  };
  const sortedRows = (list) => {
    const key = state.sort;
    const valueOf = (r) => {
      if (key === 'name') return r.name.toLowerCase();
      if (key === 'tvl') return r.tvl_usd;
      if (key === 'growth') return r.change_7d === null ? -Infinity : r.change_7d;
      if (key === 'age') return r.age_days === null ? Infinity : r.age_days;
      return r.implied_value_usd;
    };
    return list.slice().sort((a, b) => {
      const av = valueOf(a);
      const bv = valueOf(b);
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  };

  const header = () =>
    h('header', { class: 'top' },
      h('div', { class: 'brand' },
        h('span', { class: 'mark' }),
        h('span', { class: 'brand-name', text: 'Token Radar' })),
      h('div', { class: 'top-meta' },
        h('span', { text: `Snapshot ${DATA.as_of}` }),
        h('span', { text: 'DefiLlama protocol index' }),
        h('span', { text: `${DATA.model_version} model` })));

  const lede = () =>
    h('section', { class: 'lede' },
      h('div', null,
        h('h1', { text: `${DATA.watchlist_size} watchlist protocols, ranked by implied value` }),
        h('p', {
          text:
            `The watchlist is the floor: every protocol with at least $${Math.round(DATA.floor_usd / 1e6)}M of TVL and no token on record. ` +
            `The early radar adds ${DATA.early_size} pre-token protocols below that floor, priced off the market itself. ` +
            'Implied value is a model, not a promise, and no token on record is not proof a protocol has none.',
        })),
      h('div', { class: 'facts' },
        h('div', { class: 'fact' }, h('span', { text: 'Watchlist covered' }), h('b', { text: `${DATA.watchlist_size} / ${DATA.watchlist_size}` })),
        h('div', { class: 'fact' }, h('span', { text: 'Pre-token rows scored' }), h('b', { text: String(DATA.board_size) })),
        h('div', { class: 'fact' }, h('span', { text: 'Early rows below the floor' }), h('b', { text: String(DATA.early_size) })),
        h('div', { class: 'fact' }, h('span', { text: 'Live-token protocols set aside' }), h('b', { text: String(DATA.live_size) }))));

  const controls = () => {
    const categories = [...new Set(DATA.rows.map((r) => r.category || 'Other'))].sort();
    const chains = [...new Set(DATA.rows.flatMap((r) => r.chains || []))].sort();
    const search = h('input', {
      type: 'search',
      id: 'q',
      placeholder: 'Search name, category or chain',
      value: state.q,
      'aria-label': 'Search the board',
    });
    search.addEventListener('input', () => {
      state.q = search.value;
      writeHash();
      render();
    });
    const select = h('select', { id: 'category', 'aria-label': 'Filter by category' },
      h('option', { value: 'all', text: 'All categories' }),
      categories.map((c) => h('option', { value: c, text: c, selected: c === state.category ? 'selected' : null })));
    select.addEventListener('change', () => {
      state.category = select.value;
      writeHash();
      render();
    });
    const chainSelect = h('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      h('option', { value: 'all', text: 'All chains' }),
      chains.map((c) => h('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null })));
    chainSelect.addEventListener('change', () => {
      state.chain = chainSelect.value;
      writeHash();
      render();
    });
    const seg = (label, active, onClick) =>
      h('button', {
        type: 'button',
        'aria-pressed': active ? 'true' : 'false',
        text: label,
        onclick: onClick,
      });
    const setStatus = (s) => () => {
      state.status = s;
      writeHash();
      render();
    };
    const setTab = (t) => () => {
      state.tab = t;
      writeHash();
      render();
    };
    return h('div', { class: 'controls' },
      h('div', { class: 'field' }, h('label', { for: 'q', text: 'Search' }), search),
      h('div', { class: 'field' }, h('label', { for: 'category', text: 'Category' }), select),
      h('div', { class: 'field' }, h('label', { for: 'chain', text: 'Chain' }), chainSelect),
      h('div', { class: 'field' }, h('span', { class: 'sub', text: 'Board' }),
        h('div', { class: 'seg' },
          seg('All rows', state.status === 'all', setStatus('all')),
          seg('Watchlist', state.status === 'watchlist', setStatus('watchlist')),
          seg('Early', state.status === 'early', setStatus('early')))),
      h('div', { class: 'field' }, h('span', { class: 'sub', text: 'Token status' }),
        h('div', { class: 'tabs' },
          seg('Pre-token', state.tab === 'pre-token', setTab('pre-token')),
          seg('Live token', state.tab === 'live', setTab('live')))),
      h('span', {
        class: 'count',
        text:
          (state.tab === 'pre-token' ? `${rows().length} rows shown` : `${DATA.live.length} live-token protocols`) +
          (state.sandbox ? ' (sandbox re-rank)' : ''),
      }));
  };

  const sortHeader = (key, label) =>
    h('th', { scope: 'col' },
      h('button', {
        type: 'button',
        onclick: () => {
          if (state.sort === key) state.dir = -state.dir;
          else {
            state.sort = key;
            state.dir = -1;
          }
          render();
        },
      },
        label,
        state.sort === key ? h('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null));

  /** "Dexs on Ethereum, Solana" for a row's sub-line, or a neutral phrase when it names none. */
  const chainLine = (r) =>
    (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain');

  const boardTable = () => {
    const list = sortedRows(rows());
    if (list.length === 0) {
      return h('div', { class: 'panel' },
        h('div', { class: 'empty' },
          h('h2', { text: 'No protocol matches that filter' }),
          h('p', { text: 'Clear the search or pick another category to see the board again.' }),
          h('button', {
            class: 'button primary',
            type: 'button',
            text: 'Clear filters',
            onclick: () => {
              state.q = '';
              state.category = 'all';
              state.chain = 'all';
              state.status = 'all';
              writeHash();
              render();
            },
          })));
    }
    const max = list[0].implied_value_usd || 1;
    const tbody = h('tbody');
    list.forEach((r, i) => {
      const growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      const growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      const rankShown = state.sandbox ? i + 1 : r.rank;
      const tr = h('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: () => openDetail(r.slug),
        onkeydown: (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openDetail(r.slug);
          }
        },
      },
        h('td', { class: 'num', text: String(rankShown) }),
        h('td', null,
          h('div', { class: 'name' },
            h('b', null, r.name,
              r.on_watchlist
                ? h('span', { class: 'badge watch', text: 'Watchlist' })
                : h('span', { class: 'badge early', text: 'Early' })),
            h('span', { class: 'sub', text: chainLine(r) }))),
        h('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        h('td', { class: `num ${growthClass}`, text: growth }),
        h('td', { class: 'num', text: fmtAge(r.age_days) }),
        h('td', null,
          h('div', { class: 'implied' },
            h('div', { class: 'bar', 'aria-hidden': 'true' },
              h('i', { style: `width:${Math.max(3, Math.round((r.implied_value_usd / max) * 100))}%` })),
            h('span', { class: 'num', text: fmtUsd(r.implied_value_usd) }))),
        h('td', null, h('span', { class: 'status', text: 'no token on record' })));
      tbody.appendChild(tr);
    });
    return h('div', { class: 'panel' },
      h('div', { class: 'table-wrap' },
        h('table', null,
          h('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          h('thead', null,
            h('tr', null,
              sortHeader('implied', 'Rank'),
              sortHeader('name', 'Protocol'),
              sortHeader('tvl', 'TVL'),
              sortHeader('growth', '7d'),
              sortHeader('age', 'Age'),
              sortHeader('implied', 'Implied value'),
              h('th', { scope: 'col', text: 'Token' }))),
          tbody)));
  };

  const liveTable = () => {
    const tbody = h('tbody');
    for (const r of DATA.live) {
      tbody.appendChild(
        h('tr', null,
          h('td', { class: 'num', text: 'live' }),
          h('td', null,
            h('div', { class: 'name' },
              h('b', { text: r.name }),
              h('span', { class: 'sub', text: chainLine(r) }))),
          h('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
          h('td', { class: `num ${r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'}`, text: fmtPct(r.change_7d) }),
          h('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
          h('td', null, h('span', { class: 'status', text: 'already trades' }))));
    }
    return h('div', { class: 'panel' },
      h('div', { class: 'table-wrap' },
        h('table', null,
          h('caption', {
            class: 'sub',
            text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking, and their market caps price the categories below.',
          }),
          h('thead', null,
            h('tr', null,
              h('th', { scope: 'col', text: 'Status' }),
              h('th', { scope: 'col', text: 'Protocol' }),
              h('th', { scope: 'col', text: 'TVL' }),
              h('th', { scope: 'col', text: '7d' }),
              h('th', { scope: 'col', text: 'Market cap' }),
              h('th', { scope: 'col', text: 'Token' }))),
          tbody)));
  };

  const modelPanel = () => {
    const m = DATA.model;
    const mults = Object.keys(DATA.multiples.by_category)
      .map((c) => {
        const e = DATA.multiples.by_category[c];
        return { category: c, multiple: e.multiple, n: e.n, fallback: e.fallback };
      })
      .sort((a, b) => b.multiple - a.multiple || (a.category < b.category ? -1 : 1));
    const rows = mults.map((e) =>
      h('tr', null,
        h('td', { text: e.category }),
        h('td', { class: 'num', text: fmtMult(e.multiple) }),
        h('td', { class: 'num', text: String(e.n) }),
        h('td', { text: e.fallback ? 'global median' : 'category median' })));
    const gw = h('input', { type: 'number', id: 'sb-growth', min: '0', max: '2', step: '0.1', value: String(m.growth_weight), 'aria-label': 'Growth weight' });
    const mr = h('input', { type: 'number', id: 'sb-maturity', min: '0', max: '1', step: '0.1', value: String(m.maturity_range), 'aria-label': 'Maturity range' });
    const cs = h('input', { type: 'number', id: 'sb-chain', min: '0', max: '0.1', step: '0.01', value: String(m.chain_step), 'aria-label': 'Chain step' });
    const applySandbox = () => {
      const g = parseFloat(gw.value);
      const r = parseFloat(mr.value);
      const c = parseFloat(cs.value);
      if (!isFinite(g) || !isFinite(r) || !isFinite(c)) return;
      state.sandbox = { growth_weight: g, maturity_range: r, chain_step: c };
      render();
    };
    for (const input of [gw, mr, cs]) input.addEventListener('change', applySandbox);
    const reset = h('button', {
      class: 'button ghost',
      type: 'button',
      text: 'Reset to radar-2',
      onclick: () => {
        state.sandbox = null;
        render();
      },
    });
    return h('section', { class: 'panel model' },
      h('h2', { text: 'How implied value is computed' }),
      h('p', {
        class: 'sub',
        text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked. The base multiple is not a guess: it is the median market-cap-to-TVL ratio of the live-token protocols in the same category, read from this same snapshot.',
      }),
      h('div', { class: 'formula' },
        `implied = round( tvl_usd x category_multiple x (1 + clamp(change_7d, ${m.growth_floor}, ${m.growth_cap}) / 100 x ${m.growth_weight}) x (${m.maturity_floor} + min(age_days, ${m.maturity_days}) / ${m.maturity_days} x ${m.maturity_range}) x (1 + ${m.chain_step} x min(chains - 1, ${m.chain_max_extra})) )`),
      h('p', {
        class: 'sub',
        text:
          `TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ${m.unknown_age_days} days. ` +
          `A protocol on more chains earns up to ${Math.round(m.chain_step * m.chain_max_extra * 100)}% more for the same TVL: locked value spread over several chains is harder to lose at once. ` +
          `Categories with fewer than ${m.min_category_n} live comparables use the global median of ${fmtMult(DATA.multiples.global_multiple)} from ${DATA.multiples.global_n} live protocols; every multiple is clamped to [${m.multiple_floor}, ${m.multiple_cap}].`,
      }),
      h('div', { class: 'table-wrap' },
        h('table', null,
          h('caption', { class: 'sub', text: 'What the market pays per dollar of TVL, by category.' }),
          h('thead', null,
            h('tr', null,
              h('th', { scope: 'col', text: 'Category' }),
              h('th', { scope: 'col', text: 'Multiple' }),
              h('th', { scope: 'col', text: 'Live priced' }),
              h('th', { scope: 'col', text: 'Priced from' }))),
          h('tbody', null, rows))),
      h('div', { class: 'sandbox' },
        h('div', { class: 'field' }, h('label', { for: 'sb-growth', text: 'Growth weight' }), gw),
        h('div', { class: 'field' }, h('label', { for: 'sb-maturity', text: 'Maturity range' }), mr),
        h('div', { class: 'field' }, h('label', { for: 'sb-chain', text: 'Chain step' }), cs),
        reset,
        h('span', { class: 'note', text: 'Sandbox: change a weight and the board re-ranks live. The multiples stay the market’s; board.json still carries radar-2’s numbers.' })));
  };

  const dialog = h('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', () => {
    state.selected = null;
    writeHash();
  });

  const openDetail = (slug) => {
    const row = DATA.rows.find((r) => r.slug === slug);
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    const steps = farmSteps(row);
    const recomputed = impliedOf(row, DATA.model);
    dialog.appendChild(
      h('div', { class: 'detail-head' },
        h('div', null,
          h('span', { class: 'brand-name', text: `Rank ${row.rank} of ${DATA.board_size}${row.on_watchlist ? ' · Watchlist' : ' · Early'}` }),
          h('h2', { id: 'detail-title', text: row.name }),
          h('p', { class: 'sub', text: `${row.category || 'Other'} on ${row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain'}` })),
        h('button', {
          class: 'close',
          type: 'button',
          'aria-label': 'Close details',
          text: 'Close',
          onclick: () => dialog.close(),
        })));
    const fact = (label, value) =>
      h('div', null, h('span', { text: label }), h('b', { class: 'num', text: value }));
    dialog.appendChild(
      h('section', { class: 'detail-section' },
        h('h3', { text: 'Implied value' }),
        h('div', { class: 'equation' },
          fact('TVL', fmtUsd(row.tvl_usd)),
          fact('Seven-day growth', fmtPct(row.change_7d)),
          fact('Age with no token', fmtAge(row.age_days)),
          fact('Category multiple', fmtMult(row.category_multiple) + (row.category_fallback ? ' (global)' : ` (${row.category_n} live)`)),
          fact('Growth multiplier', fmtMult(row.growth_multiplier)),
          fact('Maturity multiplier', fmtMult(row.maturity_multiplier)),
          fact('Chain multiplier', fmtMult(row.chain_multiplier)),
          fact('Implied value', fmtUsd(row.implied_value_usd))),
        h('p', {
          class: 'sub',
          text:
            `Model ${DATA.model_version}: the same function scores every protocol. The page recomputes this row as ${fmtUsd(recomputed)}` +
            (recomputed === row.implied_value_usd
              ? ', the same number board.json carries.'
              : ', which differs from the board: the data would be stale.') +
            ' This is an estimate, not a price.',
        })));
    dialog.appendChild(
      h('section', { class: 'detail-section' },
        h('h3', { text: 'Farm plan' }),
        h('ol', { class: 'steps' },
          steps.map((s) => {
            const at = s.indexOf(' Cost: ');
            const action = at >= 0 ? s.slice(0, at) : s;
            const tail = at >= 0 ? s.slice(at + 1) : '';
            return h('li', null, h('b', { text: action }), h('span', { class: 'cost', text: tail }));
          }))));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  };

  const render = () => {
    app.textContent = '';
    const shell = h('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  };

  readHash();
  render();
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
