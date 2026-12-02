// Routing. Four tabs (Today, Play, Openings, Progress); Study, Drill and Review open from inside them.
import { h, $, app, load, onRender, status, checkServer } from './ui.js';
import { todayView } from './views/today.js';
import { playView } from './views/play.js';
import { openingsView, studyView, drillView } from './views/openings.js';
import { reviewView } from './views/review.js';
import { progressView } from './views/progress.js';

const VIEWS = { today: todayView, play: playView, openings: openingsView, progress: progressView, study: studyView, drill: drillView, review: reviewView };
const TAB = { study: 'openings', drill: 'openings', review: 'progress' }; // which tab a hidden view belongs to
const OLD = { home: 'openings', train: 'drill', spar: 'play' }; // links from before the four tabs
function render() {
  app.epoch++;
  const [name, ...rest] = location.hash.slice(1).split('/');
  if (OLD[name]) { location.replace(`#${OLD[name]}`); return; }
  app.view = VIEWS[name] ? name : 'today'; app.arg = rest.join('/');
  const tab = TAB[app.view] || app.view;
  document.querySelectorAll('nav a').forEach((a) => (a.dataset.v === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  status(app.conflicted ? 'Progress changed in another tab. Reload this one to continue.' : undefined);
  VIEWS[app.view]();
}
onRender(render);
window.addEventListener('hashchange', () => { scrollTo(0, 0); render(); });
try {
  await load();
  render();
  checkServer();
} catch (e) {
  $('main').replaceChildren(h('h1', {}, 'Could not load your progress'), h('p', { class: 'bad' }, `${e.message} Nothing has been changed. A backup is kept beside it as data/progress.json.bak.`));
}
