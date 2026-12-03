'use strict';

const COPY = {
  skip: 'Skip to content',
  title: 'Unified Zero-Shot Synthesis of<br>Singing Voices and Instruments',
  authors: 'Authors & affiliations',
  contributions: '‡ Equal contribution · † Corresponding author',
  navAbstract: 'Abstract',
  navMidi: 'MIDI → Singing', navF0: 'F0 → Singing', navInstruments: 'Instruments',
  navAblation: 'Ablation',
  abstractTitle: 'Abstract',
  methodTitle: 'Conditioning modes', midiMode: 'MIDI mode', f0Mode: 'F0 mode',
  timbreInput: 'TIMBRE', melodyInput: 'MELODY', referenceAudio: 'Reference audio',
  sharedModel: 'Shared Diffusion Transformer', outputLabel: 'OUTPUT',
  voicesInstruments: 'Singing voices<br> & instruments',
  midiCondition: 'MIDI score', midiDetail: 'Notes and timing · lyrics for singing',
  f0Condition: 'Continuous F0', f0Detail: 'Pitch contour',
  loading: 'Loading showcase sections…',
  backTop: 'Back to top ↑', soon: 'Coming soon',
  example: 'Example', pending: 'Samples forthcoming',
  referencePending: 'Audio forthcoming', scorePending: 'MIDI forthcoming', f0Pending: 'F0 forthcoming',
  pendingCaption: 'Curated examples will appear here. No audio has been added to this preview.',
  noMatches: 'No examples for this language yet.',
  language: 'Target language', all: 'All', zh: 'Chinese', en: 'English', ja: 'Japanese', mixed: 'Chinese / English / Japanese', none: 'Instrument',
  lyrics: 'Lyrics', wordless: 'Wordless (Scat)', accompaniment: 'Contains accompaniment',
  comparisonProtocol: 'Comparison settings',
  scrollHint: 'Scroll horizontally to compare all inputs and outputs.',
  file: 'Download', scoreFile: 'MIDI file ↓', f0File: 'F0 data ↓',
  audioError: 'Audio could not be loaded.', playing: 'Now playing: ',
  loadError: 'The showcase data could not be loaded. Please reload the page.',
};
let catalog;
let ablationData;
let mode = 'midi';
let currentAudio = null;
const selected = new Map();
const filters = new Map();
const tr = key => COPY[key] ?? key;
const label = value => typeof value === 'string' ? value : value?.en ?? '';
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

// Audio and assets must stay on this origin. No absolute NAS paths or third-party media.
function localURL(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const url = new URL(value, document.baseURI);
  return url.origin === location.origin && ['http:', 'https:'].includes(url.protocol) ? url.href : null;
}

function pauseAudio() {
  if (currentAudio) currentAudio.pause();
}

function taskURL(taskId, language = filters.get(taskId) || 'all') {
  const url = new URL(location.href);
  url.searchParams.delete('lang');
  url.searchParams.set('filter', language);
  url.hash = taskId;
  return url;
}

function updateMode(next = mode) {
  mode = next;
  document.querySelectorAll('[data-mode]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)));
  document.querySelector('#condition-label').textContent = tr(`${mode}Condition`);
  document.querySelector('#condition-detail').textContent = tr(`${mode}Detail`);
}

function translateStatic() {
  document.documentElement.lang = 'en';
  updateMode();
}

function renderResources() {
  const container = document.querySelector('#author-names');
  if (container) {
    container.replaceChildren();
    catalog.project.authors.forEach((raw, idx) => {
      const m = raw.match(/^(.*?)([‡†]+)$/);
      const name = m ? m[1] : raw;
      const mark = m ? m[2] : '';
      const span = el('span', 'author-item');
      span.append(document.createTextNode(name));
      if (mark) {
        const sup = el('sup', 'author-mark', mark);
        span.append(sup);
      }
      container.append(span);
      if (idx < catalog.project.authors.length - 1) {
        container.append(el('span', 'author-sep', ','), document.createTextNode(' '));
      }
    });
  }
  const root = document.querySelector('#resource-links');
  root.replaceChildren();
  catalog.project.resources.forEach(resource => {
    const valid = resource.url && /^https:\/\//.test(resource.url);
    if (!valid) return;
    const node = el(valid ? 'a' : 'span', 'resource-link');
    if (valid) {
      node.href = resource.url;
      node.target = '_blank';
      node.rel = 'noopener noreferrer';
    } else node.setAttribute('aria-disabled', 'true');
    const icon = el('span', 'resource-icon', resource.icon);
    icon.setAttribute('aria-hidden', 'true');
    node.append(icon, el('span', '', label(resource.label)));
    if (!valid) node.append(el('small', '', tr('soon')));
    root.append(node);
  });
}

function emptyMedia(kind) {
  const node = el('div', 'sample-empty');
  const icon = el('span', 'empty-icon', kind === 'score' ? '♩' : kind === 'f0' ? '∿' : '—');
  icon.setAttribute('aria-hidden', 'true');
  node.append(icon, el('span', '', tr(kind === 'score' ? 'scorePending' : kind === 'f0' ? 'f0Pending' : 'referencePending')));
  return node;
}

function audioPlayer(url, title) {
  const audio = el('audio', 'audio-player');
  audio.controls = true;
  audio.preload = 'none';
  audio.src = url;
  audio.setAttribute('aria-label', title);
  audio.addEventListener('play', () => {
    if (currentAudio && currentAudio !== audio) currentAudio.pause();
    currentAudio = audio;
    const video = document.querySelector('#mv-player');
    if (video) video.pause();
    document.querySelector('#player-status').textContent = tr('playing') + title;
  });
  audio.addEventListener('error', () => {
    if (!audio.parentNode.querySelector('.media-error')) audio.after(el('p', 'media-error', tr('audioError')));
  });
  return audio;
}

// Plots are drawn only from actual supplied annotations; empty slots never show synthetic data.
function pitchPlot(media, kind, title) {
  const notes = (media.notes || []).filter(n => Number.isFinite(n.start) && Number.isFinite(n.end) && Number.isFinite(n.pitch) && n.end > n.start);
  const points = (media.points || []).filter(p => Number.isFinite(p.time) && Number.isFinite(p.hz));
  const pitches = kind === 'score' ? notes.map(n => n.pitch) : points.filter(p => p.hz > 0).map(p => 69 + 12 * Math.log2(p.hz / 440));
  if (!pitches.length) return null;
  const times = kind === 'score' ? notes.flatMap(n => [n.start, n.end]) : points.map(p => p.time);
  const minT = Math.min(0, ...times), maxT = Math.max(.1, ...times);
  const minP = Math.min(...pitches) - 2, maxP = Math.max(...pitches) + 2;
  const x = t => 8 + (t - minT) / (maxT - minT) * 284;
  const y = p => 57 - (p - minP) / (maxP - minP) * 48;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 300 76');
  svg.setAttribute('class', 'score-plot');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', title);
  const shape = (tag, attrs) => {
    const node = document.createElementNS(ns, tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    svg.append(node);
    return node;
  };
  [13, 28, 43, 58].forEach(yy => shape('path', {d: `M8 ${yy} H292`, stroke: '#e1eaed', 'stroke-width': '.6'}));
  if (kind === 'score') notes.forEach(n => shape('rect', {x: x(n.start), y: y(n.pitch) - 2, width: Math.max(1, x(n.end) - x(n.start)), height: 4, rx: 1, fill: '#007a80'}));
  else {
    let d = '', pen = false, previousTime = null;
    points.forEach(p => {
      if (p.hz <= 0) { pen = false; return; }
      if (previousTime !== null && p.time - previousTime > .1) pen = false;
      d += `${pen ? 'L' : 'M'}${x(p.time).toFixed(2)} ${y(69 + 12 * Math.log2(p.hz / 440)).toFixed(2)} `;
      pen = true;
      previousTime = p.time;
    });
    shape('path', {d, fill: 'none', stroke: '#007a80', 'stroke-width': '1.5'});
  }
  shape('text', {x: 8, y: 71, fill: '#627a85', 'font-size': 8}).textContent = `${minT.toFixed(1)} s`;
  shape('text', {x: 292, y: 71, fill: '#627a85', 'font-size': 8, 'text-anchor': 'end'}).textContent = `${maxT.toFixed(1)} s`;
  return svg;
}

function mediaContent(media, column, sample) {
  const box = el('div', 'media-cell');
  if (!media) { box.append(emptyMedia(column.kind)); return box; }
  const title = `${label(sample.title)} · ${label(column.label)}`;
  let hasMedia = false;
  if (column.key === 'first' && sample.task === 'f0-dual-reference') {
    const waveform = localURL(media.audio);
    if (waveform) box.append(audioPlayer(waveform, title));
    const guide = el('details', 'first-pass-guide');
    guide.append(el('summary', '', 'F0 used for the second pass'));
    const plot = pitchPlot(media, 'f0', title);
    if (plot) guide.append(plot);
    const file = localURL(media.file);
    if (file) {
      const download = el('a', '', tr('f0File'));
      download.href = file; download.download = ''; guide.append(download);
    }
    box.append(guide);
    return box;
  }
  const visual = localURL(media.visual);
  if (visual) {
    const img = el('img', 'media-visual');
    img.src = visual; img.alt = title; img.loading = 'lazy';
    box.append(img); hasMedia = true;
  } else {
    const plot = pitchPlot(media, column.kind, title);
    if (plot) { box.append(plot); hasMedia = true; }
  }
  const audioURL = localURL(media.audio);
  if (audioURL) { box.append(audioPlayer(audioURL, title)); hasMedia = true; }
  const fileURL = localURL(media.file);
  if (fileURL) {
    const links = el('div', 'media-links');
    const link = el('a', '', tr(column.kind === 'score' ? 'scoreFile' : column.kind === 'f0' ? 'f0File' : 'file'));
    link.href = fileURL; link.download = '';
    links.append(link); box.append(links); hasMedia = true;
  }
  if (!hasMedia) box.append(emptyMedia(column.kind));
  // Technical captions live in the optional source record; column headings identify players.
  if (media.contains_accompaniment) box.append(el('p', 'sample-note', tr('accompaniment')));
  return box;
}

function sampleInfo(sample) {
  const cell = el('td');
  cell.append(el('div', 'sample-name', label(sample.title)));
  if (sample.reference_language && sample.language && (sample.language !== 'none' || sample.reference_language !== 'none')) cell.append(el('p', 'sample-meta', `${tr(sample.reference_language)} → ${tr(sample.language)}`));
  else if (sample.language && sample.language !== 'none') cell.append(el('p', 'sample-meta', tr(sample.language)));
  if (sample.wordless) cell.append(el('p', 'sample-note', tr('wordless')));
  else if (sample.lyrics) {
    const details = el('details', 'lyrics');
    details.append(el('summary', '', tr('lyrics')), el('p', '', label(sample.lyrics)));
    cell.append(details);
  }
  return cell;
}

const DUAL_TITLE_PREFIX = {
  zh: 'Chinese example',
  en: 'English example',
  ja: 'Japanese example',
};

function expandTaskSamples(samples) {
  if (!samples.some(s => s.previous_versions)) return samples;
  const legacy = [];
  samples.forEach(sample => {
    (sample.previous_versions || []).forEach(take => {
      const sameScore = take.target_score === sample.target_score;
      const scoreMedia = sameScore && !take.media.score?.notes && sample.media.score?.notes
        ? {...take.media.score, notes: sample.media.score.notes}
        : take.media.score;
      legacy.push({
        ...sample,
        lyrics: take.lyrics || sample.lyrics,
        media: {...take.media, score: scoreMedia},
        previous_versions: null,
      });
    });
  });
  const counts = {};
  return legacy.map(row => {
    const lang = row.language || 'zh';
    counts[lang] = (counts[lang] || 0) + 1;
    const num = String(counts[lang]).padStart(2, '0');
    const prefix = DUAL_TITLE_PREFIX[lang];
    return prefix ? {...row, title: `${prefix} ${num}`} : row;
  });
}

function renderTable(task, panel, subset = null, allSamples = null) {
  const lang = filters.get(task.id) || 'all';
  const taskSamples = allSamples || catalog.samples.filter(s => s.task === task.id);
  const samples = subset || taskSamples.filter(s => lang === 'all' || s.language === lang);
  if (task.language_columns && !subset) {
    if (lang === 'all') {
      for (const language of ['zh', 'en', 'ja']) {
        const group = samples.filter(s => s.language === language);
        if (!group.length) continue;
        panel.append(el('h4', 'language-heading', tr(language)));
        const keys = task.language_columns[language];
        renderTable({...task, language_columns: null, columns: keys ? task.columns.filter(c => keys.includes(c.key)) : task.columns}, panel, group);
      }
      return;
    }
    const keys = task.language_columns[lang];
    if (keys) task = {...task, columns: task.columns.filter(c => keys.includes(c.key))};
  }
  const wrapper = el('div', 'table-wrap');
  wrapper.tabIndex = 0;
  wrapper.setAttribute('role', 'region');
  wrapper.setAttribute('aria-label', label(task.title));
  const table = el('table', 'sample-table' + (task.columns.length > 3 ? ' wide-table' : ''));
  if (task.columns.length > 4) table.style.minWidth = `${155 + task.columns.length * 205}px`;
  const caption = el('caption', 'sr-only', label(task.title));
  const head = el('thead'), heading = el('tr'), example = el('th', '', tr('example'));
  example.scope = 'col'; heading.append(example);
  task.columns.forEach(column => {
    const th = el('th', column.key === 'output' ? 'output-column' : '', label(column.label));
    th.scope = 'col';
    if (column.hint) th.append(el('small', '', label(column.hint)));
    heading.append(th);
  });
  head.append(heading);
  const body = el('tbody');
  const rows = expandTaskSamples(samples);
  if (rows.length) rows.forEach(sample => {
    const row = el('tr'); row.dataset.sample = sample.id;
    row.append(sampleInfo(sample));
    task.columns.forEach(column => {
      const td = el('td', column.key === 'output' ? 'output-column' : '');
      if (task.id === 'f0-dual-reference') td.dataset.label = label(column.label);
      td.append(mediaContent(sample.media?.[column.key], column, sample));
      row.append(td);
    });
    body.append(row);
  });
  else {
    const row = el('tr', 'placeholder-row');
    const info = el('td');
    info.append(el('div', 'sample-name', tr('pending')), el('p', 'sample-meta', taskSamples.length ? tr('noMatches') : '—'));
    row.append(info);
    task.columns.forEach(column => {
      const td = el('td', column.key === 'output' ? 'output-column' : '');
      td.append(emptyMedia(column.kind)); row.append(td);
    });
    body.append(row);
  }
  const scrollHint = el('p', 'table-scroll-hint', tr('scrollHint'));
  scrollHint.hidden = true;
  table.append(caption, head, body); wrapper.append(table); panel.append(scrollHint, wrapper);
  if (!taskSamples.length) panel.append(el('p', 'table-caption', tr('pendingCaption')));
}

function renderPanel(group) {
  const task = group.tasks.find(t => t.id === selected.get(group.id)) || group.tasks[0];
  const root = document.querySelector(`#${group.id} .panel-host`);
  const panel = el('div', 'task-panel');
  panel.id = task.id; panel.role = 'tabpanel'; panel.tabIndex = 0;
  panel.setAttribute('aria-labelledby', `tab-${task.id}`);
  const top = el('div', 'panel-top'), info = el('div');
  info.append(el('h3', '', label(task.title)), el('p', 'panel-description', label(task.description)));
  top.append(info, el('span', 'panel-tag', task.tag)); panel.append(top);
  if (task.language_filter) {
    const bar = el('div', 'language-filters');
    bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', tr('language'));
    bar.append(el('span', '', tr('language')));
    const available = new Set(catalog.samples.filter(s => s.task === task.id).map(s => s.language));
    const languages = ['all', ...['zh', 'en', 'ja', 'mixed'].filter(language => available.has(language))];
    if (!languages.includes(filters.get(task.id) || 'all')) filters.set(task.id, 'all');
    languages.forEach(language => {
      const button = el('button', '', tr(language)); button.type = 'button';
      button.dataset.language = language;
      button.setAttribute('aria-pressed', String((filters.get(task.id) || 'all') === language));
      button.addEventListener('click', () => {
        pauseAudio(); filters.set(task.id, language);
        history.replaceState(null, '', taskURL(task.id, language));
        renderPanel(group);
        document.querySelector(`#${group.id} [data-language="${language}"]`).focus({preventScroll: true});
      });
      bar.append(button);
    });
    panel.append(bar);
  }
  renderTable(task, panel); root.replaceChildren(panel);
  requestAnimationFrame(refreshTableHints);
  group.tasks.forEach(t => {
    const button = document.querySelector(`#tab-${t.id}`);
    button.setAttribute('aria-selected', String(t.id === task.id));
    button.tabIndex = t.id === task.id ? 0 : -1;
    // Only the active panel is mounted. Inactive tabs never point at a nonexistent element.
    if (t.id === task.id) button.setAttribute('aria-controls', task.id);
    else button.removeAttribute('aria-controls');
  });
}

function refreshTableHints() {
  document.querySelectorAll('.table-wrap').forEach(wrapper => {
    const hint = wrapper.previousElementSibling;
    if (hint?.classList.contains('table-scroll-hint')) hint.hidden = wrapper.scrollWidth <= wrapper.clientWidth + 1;
  });
}
window.addEventListener('resize', refreshTableHints);

function selectTask(group, task, push = true) {
  const section = document.getElementById(group.id);
  const tabs = section.querySelector('.tabs');
  const host = section.querySelector('.panel-host');
  const revealPanel = push && host.getBoundingClientRect().top < tabs.getBoundingClientRect().bottom;
  pauseAudio(); selected.set(group.id, task.id); renderPanel(group);
  if (push) history.pushState(null, '', taskURL(task.id));
  if (revealPanel) {
    const offset = document.querySelector('.section-nav').offsetHeight + tabs.offsetHeight + 24;
    window.scrollTo({top: window.scrollY + host.getBoundingClientRect().top - offset, behavior: 'instant'});
  }
}

function renderGroups() {
  pauseAudio();
  const root = document.querySelector('#showcases'); root.replaceChildren();
  catalog.groups.forEach(group => {
    const section = el('section', 'showcase'); section.id = group.id;
    section.setAttribute('aria-labelledby', `${group.id}-title`);
    const heading = el('div', 'section-heading'), title = el('h2', '', label(group.title));
    title.id = `${group.id}-title`; heading.append(el('span', 'section-number', group.number), title);
    section.append(heading);
    const tabs = el('div', 'tabs'); tabs.role = 'tablist'; tabs.setAttribute('aria-label', label(group.title));
    group.tasks.forEach((task, index) => {
      const button = el('button', '', label(task.title)); button.type = 'button'; button.role = 'tab'; button.id = `tab-${task.id}`;
      button.addEventListener('click', () => selectTask(group, task));
      button.addEventListener('keydown', event => {
        let next;
        if (event.key === 'ArrowRight') next = (index + 1) % group.tasks.length;
        if (event.key === 'ArrowLeft') next = (index + group.tasks.length - 1) % group.tasks.length;
        if (event.key === 'Home') next = 0;
        if (event.key === 'End') next = group.tasks.length - 1;
        if (next === undefined) return;
        event.preventDefault(); selectTask(group, group.tasks[next]);
        document.querySelector(`#tab-${group.tasks[next].id}`).focus({preventScroll: true});
      });
      tabs.append(button);
    });
    section.append(tabs, el('div', 'panel-host')); root.append(section); renderPanel(group);
  });
}

function navigateToHash(scroll = true) {
  if (!catalog) return;
  const params = new URLSearchParams(location.search);
  let id = location.hash.slice(1);
  if (id === 'ablation') {
    filters.set('ablation', params.get('filter') || 'all'); renderAblation();
    if (scroll) document.getElementById('ablation').scrollIntoView({behavior: 'instant'});
    return;
  }
  let refreshTask = false;
  if (id === 'midi-japanese') {
    id = 'midi-same-language'; filters.set(id, 'ja');
    refreshTask = true;
    history.replaceState(null, '', taskURL(id, 'ja'));
  }
  if (['abstract', ...catalog.groups.map(g => g.id)].includes(id)) {
    if (scroll) document.getElementById(id).scrollIntoView({behavior: 'instant'});
    return;
  }
  for (const group of catalog.groups) {
    const task = group.tasks.find(t => t.id === id);
    if (task) {
      if (!refreshTask) {
        const language = params.get('filter') || 'all';
        refreshTask = (filters.get(id) || 'all') !== language;
        filters.set(id, language);
      }
      if (refreshTask || selected.get(group.id) !== task.id) selectTask(group, task, false);
      if (scroll) document.getElementById(group.id).scrollIntoView({behavior: 'instant'});
      break;
    }
  }
}

document.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => updateMode(button.dataset.mode)));
// The music video and the listening tables never play at the same time.
// Tab and filter changes pause only table audio, so the video is not tracked as currentAudio.
const musicVideo = document.querySelector('#mv-player');
if (musicVideo) musicVideo.addEventListener('play', pauseAudio);
window.addEventListener('hashchange', () => navigateToHash());
window.addEventListener('popstate', () => navigateToHash());
translateStatic();

async function init() {
  try {
    const [response, ablationResponse] = await Promise.all([
      fetch('data/catalog.json'),
      fetch('data/ablation.json'),
    ]);
    if (!response.ok) throw new Error(`Catalog HTTP ${response.status}`);
    catalog = await response.json();
    if (!ablationResponse.ok) throw new Error(`Ablation HTTP ${ablationResponse.status}`);
    ablationData = await ablationResponse.json();
    if (catalog.version !== 1 || !Array.isArray(catalog.samples)) throw new Error('Unsupported catalog');
    catalog.groups.forEach(group => selected.set(group.id, (group.tasks.find(t => catalog.samples.some(s => s.task === t.id)) || group.tasks[0]).id));
    const nav = document.querySelector('.section-nav');
    const updateAnchorOffset = () => {
      const height = nav.getBoundingClientRect().height;
      document.documentElement.style.setProperty('--section-nav-height', `${height}px`);
      document.documentElement.style.setProperty('--sticky', `${height + 24}px`);
    };
    updateAnchorOffset();
    renderResources(); renderGroups(); renderAblation(); navigateToHash();
    const ids = ['abstract', ...catalog.groups.map(g => g.id), 'ablation'];
    const setNav = () => {
      let active = ids[0];
      for (const id of ids) if (document.getElementById(id).getBoundingClientRect().top <= nav.offsetHeight + 32) active = id;
      document.querySelectorAll('.section-nav a').forEach(link => {
        const on = link.hash === `#${active}`;
        link.classList.toggle('active', on);
        if (on) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current');
      });
    };
    nav.querySelectorAll('a').forEach(link => link.addEventListener('click', event => {
      const target = document.getElementById(link.hash.slice(1));
      if (!target) return;
      event.preventDefault();
      history.pushState(null, '', link.hash === '#ablation' ? taskURL('ablation', filters.get('ablation') || 'all') : link.hash);
      updateAnchorOffset(); target.scrollIntoView({behavior: 'instant'}); setNav();
    }));
    window.addEventListener('resize', () => { updateAnchorOffset(); setNav(); });
    new ResizeObserver(updateAnchorOffset).observe(nav);
    window.addEventListener('scroll', setNav, {passive: true}); setNav();
    document.documentElement.dataset.ready = 'true';
  } catch (error) {
    document.querySelector('#showcases').replaceChildren(el('p', 'load-error', tr('loadError')));
    console.error('Mureka-Synth catalog:', error);
  }
}
init();
