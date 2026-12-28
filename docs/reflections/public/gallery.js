const modal = document.querySelector('dialog');
const image = modal.querySelector('img');

const dashboard = document.querySelector('#comparison');
const dates = [...dashboard.querySelectorAll('.chronology button[data-view]')];
const views = [...dashboard.querySelectorAll('.choices button')];
const stages = [...document.querySelectorAll('.stage')];
let active = dates.findIndex(button => button.getAttribute('aria-pressed') === 'true');

function select(date, view = Number(dates[date].dataset.view)) {
  active = date;
  dates.forEach((button, i) => button.setAttribute('aria-pressed', i === date));
  stages.forEach((stage, i) => stage.hidden = i !== date);
  const panel = stages[date];
  const captures = [...panel.querySelectorAll('.shot')];
  const available = captures.map(el => Number(el.dataset.index));
  const chosen = available.includes(view) ? view : 1;
  views.forEach((button, i) => {
    button.disabled = !available.includes(i);
    button.setAttribute('aria-pressed', i === chosen);
  });
  captures.forEach(el => el.hidden = Number(el.dataset.index) !== chosen);
  dashboard.querySelector('.sr').textContent = dates[date].textContent + ' ' + views[chosen].textContent;
}
dates.forEach((button, i) => button.addEventListener('click', () => select(i)));
views.forEach((button, i) => button.addEventListener('click', () => {
  select(active, i);
}));
function enlarge(selected) {
  image.src = selected.src;
  image.alt = selected.alt;
  modal.querySelector('#capture-title').textContent = selected.alt;
  modal.showModal();
  modal.scrollTo(0, 0);
}
for (const zoom of document.querySelectorAll('.zoom')) {
  zoom.addEventListener('click', () => enlarge(zoom.querySelector('img')));
}
for (const link of document.querySelectorAll('a[aria-haspopup="dialog"]')) {
  const capture = document.querySelector('.shot img[src="' + link.getAttribute('href') + '"]');
  if (!capture && !link.dataset.caption) continue;
  link.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    enlarge(capture || {src: link.href, alt: link.dataset.caption});
  });
}
modal.addEventListener('click', event => {
  if (event.target === modal || event.target === image || event.target.matches('button')) modal.close();
});
