const DURATION = 1350;

export default function playHistoryCollapse() {
  const column = document.getElementById('MiddleColumn');
  if (!column || column.inert || !Element.prototype.animate || document.hidden
    || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const bounds = column.getBoundingClientRect();
  if (!bounds.width || !bounds.height || bounds.left >= window.innerWidth || bounds.right <= 0) return;

  const layer = document.createElement('div');
  layer.inert = true;
  layer.setAttribute('aria-hidden', 'true');
  Object.assign(layer.style, {
    position: 'fixed', pointerEvents: 'none', overflow: 'hidden', isolation: 'isolate',
    left: `${bounds.left}px`, top: `${bounds.top}px`, width: `${bounds.width}px`, height: `${bounds.height}px`,
    zIndex: '100', background: 'radial-gradient(ellipse at 50% 8%, #100919 0%, #090611ee 45%, #040409c9)',
    backdropFilter: 'blur(6px)',
  });

  const center = bounds.width / 2;
  const horizon = Math.min(92, bounds.height * 0.15);
  const rows = column.querySelectorAll<HTMLElement>('.MessageList .Message[data-message-id]:not(.is-protected)');
  try {
    for (const row of rows) {
      const bubble = row.querySelector<HTMLElement>('.message-content');
      if (!bubble || layer.childElementCount >= 32) continue;
      const box = bubble.getBoundingClientRect();
      if (!box.width || box.bottom <= bounds.top || box.top >= bounds.bottom
        || box.right <= bounds.left || box.left >= bounds.right) continue;

      const rect = row.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const dx = bounds.left + center - x;
      const dy = bounds.top + horizon - y;
      const bend = Math.min(110, Math.abs(dy) * 0.28) * (dx < 0 ? -1 : 1);
      const copy = row.cloneNode(true) as HTMLElement;
      copy.removeAttribute('id');
      copy.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
      copy.querySelectorAll('video, audio, iframe').forEach((el) => el.remove());
      Object.assign(copy.style, {
        position: 'absolute', left: `${rect.left - bounds.left}px`, top: `${rect.top - bounds.top}px`,
        width: `${rect.width}px`, margin: '0', transformOrigin: `${x - rect.left}px ${y - rect.top}px`,
      });
      layer.append(copy);
      copy.animate([
        { transform: 'none' },
        {
          transform: `translate(${dx * 0.42 + bend}px, ${dy * 0.46}px) rotate(${bend / 6}deg) scale(.76, .94)`,
          offset: 0.61,
        },
        { transform: `translate(${dx}px, ${dy}px) rotate(${bend / 2}deg) scale(.01, .15)` },
      ], {
        duration: 690, delay: 130 + Math.max(0, Math.min(300, (y - bounds.top) / bounds.height * 300)),
        easing: 'cubic-bezier(.4,0,.75,.5)', fill: 'both',
      });
    }
    if (!layer.childElementCount) return;

    const disk = document.createElement('div');
    Object.assign(disk.style, {
      position: 'absolute', left: `${center - 46}px`, top: `${horizon - 46}px`,
      width: '92px', height: '92px', borderRadius: '50%', background: 'black',
      boxShadow: '0 0 2px 2px ivory, 0 0 10px 5px #ffc777, 0 0 42px 15px #e9642c99, 0 0 96px 36px #9151eb66',
    });
    const ring = document.createElement('div');
    Object.assign(ring.style, {
      position: 'absolute', inset: '33% -65%', borderRadius: '50%', borderBottom: '3px solid #fff4cb',
      boxShadow: '0 5px 7px #ff9b47, 0 9px 15px #ff8d3644',
    });
    disk.append(ring);
    layer.append(disk);
    document.body.append(layer);
    ring.animate([{ transform: 'rotate(-24deg)' }, { transform: 'rotate(15deg)' }], { duration: DURATION });
    const closed = `translateY(${-horizon}px) scale(.7,.12)`;
    disk.animate([
      { transform: closed }, { transform: 'scale(1.12)', offset: 0.23 },
      { transform: 'scale(1)', offset: 0.46 }, { transform: 'scale(1.07)', offset: 0.83 },
      { transform: closed },
    ], { duration: DURATION, easing: 'ease-in-out' });
    const fade = layer.animate([
      { opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 },
    ], { duration: DURATION });
    fade.onfinish = fade.oncancel = () => layer.remove();
    window.setTimeout(() => layer.remove(), DURATION + 200);
  } catch {
    layer.remove();
  }
}
