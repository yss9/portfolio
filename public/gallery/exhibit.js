import {galleryFrames} from './gallery-frames.js';
import { projects } from './projects.js';

const $ = selector => document.querySelector(selector);
const root = document.documentElement;
const canvas = $('#surface');
const compact = matchMedia('(max-width:999px), (max-aspect-ratio:6/5)');
const reduced = matchMedia('(prefers-reduced-motion:reduce)');
const isRail = () => !compact.matches && !reduced.matches;
const projectUrl = project => '/work/' + project.slug + '/';
const number = n => String(n).padStart(2, '0');
const wrap = (n, limit) => ((n % limit) + limit) % limit;
const link = (project, className) => {
  const a = document.createElement('a');
  a.className = className;
  a.href = projectUrl(project);
  a.dataset.project = project.slug;
  return a;
};

const cards = [], images = [], indexLinks = [];
for (const project of projects) {
  const card = link(project, 'project-card');
  const image = new Image();
  const picture = document.createElement('picture');
  const still = document.createElement('source');
  still.media = '(prefers-reduced-motion: reduce)';
  still.srcset = project.coverPoster;
  picture.append(still, image);
  image.src = project.cover;
  image.alt = project.coverAlt;
  if (!cards.length) image.fetchPriority = 'high';
  card.setAttribute('aria-label', project.name + ' · ' + project.tagline + ' 상세');
  const caption = document.createElement('span');
  caption.className = 'card-caption';
  const name = document.createElement('strong');
  name.textContent = project.name;
  const description = document.createElement('span');
  description.textContent = project.tagline;
  caption.append(name, description);
  card.append(picture, caption);
  const entry = link(project, 'index-link');
  entry.textContent = project.name;
  $('#projects').append(card);
  $('#index-links').append(entry);
  cards.push(card); images.push(image); indexLinks.push(entry);
}
$('#project-count').textContent = number(projects.length);

const profileTabs = Array.from(document.querySelectorAll('.profile-tabs button'));
function selectProfileTab(selected) {
  for (const tab of profileTabs) {
    const active = tab === selected;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !active;
  }
  wake();
}
profileTabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectProfileTab(tab));
  tab.addEventListener('keydown', event => {
    const next = {ArrowRight:index + 1, ArrowLeft:index - 1, Home:0, End:profileTabs.length - 1}[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const selected = profileTabs[wrap(next, profileTabs.length)];
    selectProfileTab(selected);
    selected.focus();
  });
});

const animations = galleryFrames(() => wake(0));
let active = null, renderer;
let rail = 0, target = 0, stride = 1, laneX = 0, width = 1, photoHeight = 1, inset = 0;
let lastTime = 0, lastScroll = 0, frameId = 0, paintUntil = 0;


function highlight(project) {
  if (active === project) return;
  active = project;
  const index = projects.indexOf(project);
  indexLinks.forEach((a, i) => {
    if (i === index) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  });
  $('.count b').textContent = number(index + 1);
}

function wake(ms = 320) {
  paintUntil = Math.max(paintUntil, performance.now() + ms);
  if (!document.hidden && !frameId) frameId = requestAnimationFrame(paint);
}

function measure() {
  root.classList.toggle('enhanced', isRail());
  if (!isRail()) cards.forEach(card => card.style.removeProperty('transform'));
  const bounds = $('#projects').getBoundingClientRect();
  laneX = bounds.left; width = bounds.width;
  inset = parseFloat(getComputedStyle($('.masthead')).paddingLeft);
  photoHeight = images[0].getBoundingClientRect().height || width / 1.64;
  stride = cards[0].getBoundingClientRect().height + inset;
  renderer?.resize();
  wake();
}

function paint(time) {
  frameId = 0;
  if (document.hidden) return;
  const dt = lastTime ? Math.max(.001, Math.min(.05, (time - lastTime) / 1000)) : 1/60;
  lastTime = time;
  let velocity, geometry;
  if (isRail()) {
    const previous = rail;
    rail += (target - rail) * (1 - Math.exp(-10.5 * dt));
    if (Math.abs(target - rail) < .05) rail = target;
    velocity = (rail - previous) / dt;
    let nearest = 0, distance = Infinity;
    geometry = cards.map((card, index) => {
      const top = inset + wrap(index * stride - rail + stride, stride * cards.length) - stride;
      card.style.transform = 'translate3d(0,' + top + 'px,0)';
      if (Math.abs(top - inset) < distance) { nearest = index; distance = Math.abs(top - inset); }
      return { image:images[index], rect:{left:laneX, top, width, height:photoHeight} };
    });
    highlight(projects[nearest]);
  } else {
    const y = window.scrollY;
    velocity = reduced.matches ? 0 : (y - lastScroll) / dt;
    lastScroll = y;
    geometry = images.map(image => ({ image, rect:image.getBoundingClientRect() }));
    if (!compact.matches) {
      const nearest = geometry.reduce((best, card, i) =>
        Math.abs(card.rect.top - inset) < Math.abs(geometry[best].rect.top - inset) ? i : best, 0);
      highlight(projects[nearest]);
    }
  }
  const visible = geometry.filter(({rect:r}) => r.top < innerHeight + 64 && r.top + r.height > -64);
  animations.sync(renderer && !reduced.matches ? visible : []);
  const ready = renderer?.render({time:time / 1000, delta:dt, cards:geometry, frames:animations, velocity, reducedMotion:reduced.matches});
  root.classList.toggle('graphics-ready', Boolean(ready));
  if (time < paintUntil || (isRail() && rail !== target)) frameId = requestAnimationFrame(paint);
  else lastTime = 0;
}

document.addEventListener('click', event => {
  const anchor = event.target.closest('a[data-project]');
  if (!anchor || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const card = cards.find(item => item.dataset.project === anchor.dataset.project);
  card?.setAttribute('data-entering', '');
  history.replaceState({rail, pageY:window.scrollY}, '', location.href);
});

window.addEventListener('pageshow', () => {
  cards.forEach(card => card.removeAttribute('data-entering'));
  target = rail = history.state?.rail || 0;
  measure();
  if (!isRail() && history.state?.pageY) window.scrollTo(0, history.state.pageY);
});

window.addEventListener('wheel', e => {
  if (!isRail() || e.ctrlKey) return;
  const panel = e.target.closest?.('[role="tabpanel"]');
  if (panel && panel.scrollHeight > panel.clientHeight) return;
  e.preventDefault();
  target += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1) * .8;
  wake();
},{passive:false});
window.addEventListener('keydown', e => {
  if (!isRail() || e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
  if (e.target.closest?.('[role="tabpanel"]')) return;
  const step = {ArrowDown:1,ArrowUp:-1,PageDown:1,PageUp:-1}[e.key];
  if (!step && !['Home','End'].includes(e.key)) return;
  e.preventDefault();
  if (step) target += step * stride;
  else target = e.key === 'Home' ? 0 : (projects.length - 1) * stride;
  wake();
});
cards.forEach(card => card.addEventListener('focus', () => {
  if (isRail() && card.matches(':focus-visible')) {
    const r = card.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) { target = rail + r.top - inset; wake(); }
  }
}));
window.addEventListener('pointermove', e => {
  if (reduced.matches || (e.pointerType === 'touch' && !e.buttons)) return;
  renderer?.pointer(e.clientX,e.clientY);wake(2850);
},{passive:true});
document.addEventListener('pointerleave',()=>renderer?.pointer(NaN,NaN));
window.addEventListener('pointerup',e=>{if(e.pointerType==='touch') renderer?.pointer(NaN,NaN)});
window.addEventListener('scroll',()=>wake(),{passive:true});
window.addEventListener('resize',measure);
reduced.addEventListener('change',measure);
document.addEventListener('visibilitychange',()=>{if(document.hidden) animations.sync([]); else wake()});
window.addEventListener('pagehide',()=>animations.sync([]));
images.forEach(image=>image.addEventListener('load',measure));

highlight(projects[0]);
measure();
import('./graphics.js').then(({createExhibitRenderer})=>{
  renderer = createExhibitRenderer(canvas);
  if (!renderer) return;
  canvas.addEventListener('webglcontextlost',()=>root.classList.remove('graphics-ready'));
  canvas.addEventListener('webglcontextrestored',()=>wake());
  measure();
}).catch(()=>root.classList.remove('graphics-ready'));
