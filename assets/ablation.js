'use strict';

function renderAblation() {
  if (!ablationData) return;
  const host = document.getElementById('ablation-host');
  const section = el('section', 'showcase ablation');
  section.id = 'ablation'; section.setAttribute('aria-labelledby', 'ablation-title');
  const heading = el('div', 'section-heading');
  const title = el('h2', '', label(ablationData.title)); title.id = 'ablation-title';
  heading.append(el('span', 'section-number', '04'), title);
  section.append(heading);

  const languages = ['all', ...['zh', 'en', 'ja'].filter(value => ablationData.samples.some(sample => sample.language === value))];
  const requested = filters.get('ablation') || 'all';
  const language = languages.includes(requested) ? requested : 'all';
  filters.set('ablation', language);
  const bar = el('div', 'language-filters');
  bar.role = 'group'; bar.setAttribute('aria-label', tr('language'));
  bar.append(el('span', '', tr('language')));
  for (const value of languages) {
    const button = el('button', '', tr(value)); button.type = 'button';
    button.dataset.ablationLanguage = value;
    button.setAttribute('aria-pressed', String(language === value));
    button.addEventListener('click', () => {
      pauseAudio(); filters.set('ablation', value);
      const url = new URL(location.href); url.hash = 'ablation'; url.searchParams.set('filter', value);
      history.replaceState(null, '', url); renderAblation();
      document.querySelector(`#ablation [data-ablation-language="${value}"]`).focus({preventScroll: true});
    });
    bar.append(button);
  }
  section.append(bar);
  const task = {id: 'ablation-midi-singing', title: ablationData.title, columns: ablationData.columns};
  const samples = ablationData.samples.filter(sample => language === 'all' || sample.language === language);
  renderTable(task, section, samples, ablationData.samples);
  host.replaceChildren(section);
  requestAnimationFrame(refreshTableHints);
}
