// The fixture scene page for the in-place look safety proof: each key a view that a kept page
// could draw differently from a fresh load.
import {
  SCENE_LOOK_ATTR,
  SCENE_LOOK_CHANGE,
  SCENE_LOOK_REUSABLE,
} from '@buffcore/contracts/prototype';

export function documentFor(key: string) {
  const reusable = key === 'module' ? '' : SCENE_LOOK_REUSABLE;
  return `<!doctype html><html lang="en" ${reusable}><head><title>Fixture</title></head>
<body style="margin:0;color:black"><div id="root"><div id="view"></div></div><script>
const root = document.getElementById('view');
let mounts = 0;
function draw(moved) {
  const params = new URLSearchParams(location.search);
  const dark = params.get('mode') === 'dark';
  document.documentElement.lang = params.get('locale') ?? 'en';
  switch (${JSON.stringify(key)}) {
    case 'counter': {
      const count = Number(sessionStorage.getItem('count') ?? '0') + 1;
      sessionStorage.setItem('count', count);
      root.textContent = 'Mount ' + count;
      if (moved) {
        fetch('/api/color');
        return;
      }
      break;
    }
    case 'style': {
      if (!dark || moved) {
        const style = document.createElement('style');
        style.textContent = '#root { color: red }';
        document.head.append(style);
      }
      root.textContent = 'Color of this look';
      break;
    }
    case 'requests':
      root.textContent = 'Requests by mode';
      if (dark) {
        fetch('/api/color');
        const style = document.createElement('link');
        style.rel = 'preload';
        style.as = 'image';
        style.href = '/look.svg';
        document.head.append(style);
      }
      break;
    case 'media':
      root.innerHTML = '<div style="height:4400px">An image below</div>' +
        '<img alt="" loading="lazy" width="40" height="40" src="/delayed.svg">';
      break;
    case 'quick':
      root.innerHTML = '<p>A picture that takes a moment</p>' +
        '<img alt="" width="40" height="40" src="/quick.svg">';
      break;
    // A field that takes the focus back a frame after each blur, on purpose.
    case 'refocus': {
      root.innerHTML = '<input aria-label="Name">';
      const input = root.querySelector('input');
      input.addEventListener('blur', () => requestAnimationFrame(() => input.focus()));
      input.focus();
      break;
    }
    // A field that takes the focus a moment after the view first draws.
    case 'latefocus': {
      root.innerHTML = '<input aria-label="Email" style="outline:4px solid red">';
      const input = root.querySelector('input');
      setTimeout(() => input.focus(), 30);
      break;
    }
    // Module state that shows only on the third mount: a middle look, not the last.
    case 'third':
      root.textContent = ++mounts === 3 ? 'A tip on the third mount' : 'Every mount';
      break;
    // Module state that changes the picture from the second mount on.
    case 'remount':
    case 'module':
      root.textContent = 'Module mounts: ' + (++mounts);
      break;
    case 'fresh':
      if (!moved) fetch('/api/color');
      root.textContent = 'Scene startup';
      break;
    default:
      root.textContent = 'Color of this look';
  }
  document.documentElement.setAttribute('${SCENE_LOOK_ATTR}', location.search);
}
window.addEventListener('${SCENE_LOOK_CHANGE}', () => draw(true));
draw(false);
</script></body></html>`;
}

/** A scene page that never draws its view: a load of it times out. */
export const neverDrawn =
  '<!doctype html><html lang="en"><head><title>Fixture</title></head><body><div id="root"></div></body></html>';
