import { useEffect, useRef } from '@teact';

import { createGlass } from './giftGlass';
import { sampleBeat } from './profileBeat';
import type { ProfileOptions } from './kiwiOptions';
import { clamp } from '../../../util/math';


// Web port of the bundled iOS Profile V2 7.15.3 ProfileGiftsBubbleRenderer.
const TAU = 2 * Math.PI;
const MARGIN = 23;
const IDLE_RATE = TAU / 32; // radians per second at normal speed
function anchor(angle: number, slot: number, radius: number) {
  const tilt = (slot % 3 - 1) * 0.16;
  const x = Math.cos(angle) * 98 * radius * (slot % 2 ? 1.09 : 0.94);
  const y = Math.sin(angle) * 48 * radius * (slot % 2 ? 1.11 : 0.92);
  return { x: x * Math.cos(tilt) - y * Math.sin(tilt), y: x * Math.sin(tilt) + y * Math.cos(tilt) };
}

function createDrop(node: HTMLElement, strength: number, slot: number) {
  const draw = createGlass(node);
  let previous = -1;
  let px = 0, py = 0, direction = 0, tug = 0, velocity = 0;
  return (x: number, y: number, now: number, reduced: boolean, held: boolean, energy: number) => {
    const elapsed = now - previous;
    if (previous < 0 || reduced || elapsed > 180) {
      tug = velocity = 0;
    } else if (elapsed > 0) {
      const distance = Math.hypot(x - px, y - py);
      if (distance > 0.25) direction = Math.atan2(y - py, x - px);
      const target = Math.min(0.62, distance / elapsed * 0.42 * strength);
      const n = Math.ceil(elapsed / 8);
      const dt = elapsed / (n * 1000);
      for (let i = 0; i < n; i++) {
        velocity += ((target - tug) * (held ? 460 : 340) - velocity * (held ? 14.5 : 13.5)) * dt;
        tug = clamp(tug + velocity * dt, 0, 0.68);
      }
    }
    px = x;
    py = y;
    previous = now;
    draw?.(slot * 1.7 + (reduced ? 0 : now * 0.0016), energy, tug, direction, held, now);
  };
}

export default function useProfileBubbles(key?: string, options?: ProfileOptions) {
  const ref = useRef<HTMLDivElement>();

  useEffect(() => {
    const layer = ref.current;
    const panel = layer?.parentElement;
    if (!key || !layer || !panel) return undefined;

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const opt: ProfileOptions = options || {};
    const speed = [0.5, 1, 1.6, 2.2][opt.orb_spd] || 1;
    const radius = [0.85, 1, 1.15][opt.orb_rad] || 1;
    const size = [0.85, 1, 1.15, 1.3][opt.bub_size] || 1;
    const strength = [0, 0.6, 1, 1.5, 2][opt.bub_stretch] ?? 1;
    const bounce = [0.45, 0.68, 0.84, 0.94][opt.bub_bounce] ?? 0.68;

    const gifts = Array.from(layer.children, (node, i) => ({
      node: node as HTMLElement,
      color: (node as HTMLElement).style.getPropertyValue('--kiwi-color'),
      slot: i,
      angle: (layer.childElementCount > 2 ? 0.68 : -1.22) + TAU * i / Math.max(6, layer.childElementCount),
      angularVelocity: 0, swell: 1, swellVelocity: 0,
      x: 0, y: 0, initialized: false,
      deform: createDrop(node as HTMLElement, strength, i),
      vx: 0, vy: 0, lastMove: 0, previous: 0,
    }));
    if (!gifts.length) return undefined;

    type Gift = typeof gifts[number];
    let drag: { gift: Gift; id: number; x: number; y: number; dx: number; dy: number; moved: boolean } | undefined;
    let suppressClick = false;
    let width = 0;
    let top = 0;
    let bottom = 0;



    let frame = 0;
    let last = 0;
    let visible = true;
    function paint(now: number) {
      const energy = motion.matches ? 0 : sampleBeat(now, opt);
      const shadows: string[] = [];
      const limit = Math.max(0, width / 2 - MARGIN * size);
      for (const gift of gifts) {
        const held = gift === drag?.gift;
        const dt = motion.matches ? 0 : clamp((now - gift.previous) / 1000, 0, 0.05);
        gift.previous = now;
        if (!held && dt) {
          const musicRate = (0.14 + 0.22 * energy) * energy * (0.88 + gift.slot % 4 * 0.08);
          gift.angle += (gift.angularVelocity + (IDLE_RATE + musicRate) * speed) * dt;
          gift.angularVelocity *= Math.exp(-1.05 * dt);
          for (const other of gifts) {
            if (other.slot <= gift.slot || drag?.gift === other) continue;
            const diff = gift.angle - other.angle;
            const wrap = Math.atan2(Math.sin(diff), Math.cos(diff));
            if (Math.abs(wrap) >= 0.56) continue;
            const nudge = (0.56 - Math.abs(wrap)) * 1.45 * dt * (wrap < 0 ? -1 : 1);
            gift.angle += nudge;
            other.angle -= nudge;
          }
        }
        const target = anchor(gift.angle, gift.slot, radius);
        if (!held && (!gift.initialized || motion.matches)) {
          gift.x = target.x;
          gift.y = target.y;
          gift.initialized = true;
        }
        const step = dt / 2;
        for (let j = 0; j < 2; j++) {
          gift.swellVelocity += (((held ? 1.22 : 1) - gift.swell) * 360 - gift.swellVelocity * 14.5) * step;
          gift.swell = clamp(gift.swell + gift.swellVelocity * step, 0.76, 1.42);
          if (held) continue;
          const fast = clamp((Math.hypot(gift.vx, gift.vy) - 90) / 260, 0, 1);
          const spring = 18 - 12.8 * fast;
          const damping = 5.8 - 4.5 * fast;
          gift.vx += ((target.x - gift.x) * spring - damping * gift.vx) * step;
          gift.vy += ((target.y - gift.y) * spring - damping * gift.vy) * step;
          gift.x += gift.vx * step;
          gift.y += gift.vy * step;
          if (Math.abs(gift.x) > limit) gift.vx = -Math.sign(gift.x) * Math.abs(gift.vx) * bounce;
          if (gift.y < MARGIN - top) gift.vy = Math.abs(gift.vy) * bounce;
          if (gift.y > bottom - MARGIN) gift.vy = -Math.abs(gift.vy) * bounce;
          gift.x = clamp(gift.x, -limit, limit);
          gift.y = clamp(gift.y, MARGIN - top, bottom - MARGIN);
        }
        gift.x = clamp(gift.x, -limit, limit);
        gift.y = clamp(gift.y, MARGIN - top, bottom - MARGIN);
        const depth = held ? 1 : (Math.sin(gift.angle) + 1) / 2;
        const front = held || gift.y >= 0 || Math.hypot(gift.x, gift.y) > 80;
        const beat = held ? 0 : energy * (opt.beat_jump ?? 2) / 2;
        const y = Math.max(MARGIN - top, gift.y - beat * 16);
        const zoom = size * (0.82 + depth * 0.30) * gift.swell * (1 + beat * 0.075);
        gift.node.style.zIndex = held ? '5' : front ? '4' : '2';
        gift.node.style.opacity = String(0.9 + depth * 0.1);
        gift.deform(gift.x, y, now, motion.matches, held, energy);
        gift.node.style.transform = 'translate(-50%, -50%) translate3d(' + gift.x + 'px,' + y + 'px,0) scale(' + zoom + ')';
        if (gift.color && opt.av_rim !== 2) {
          const distance = Math.max(1, Math.hypot(gift.x, gift.y));
          const offset = (n: number) => Math.round(n * 7 / distance) + 'px ';
          const xy = opt.av_rim === 1 ? '0px 0px ' : offset(gift.x) + offset(gift.y);
          const color = opt.av_rim_col === 2 ? '#fff' : gift.color;
          shadows.push(xy + (opt.av_rim_col === 1 ? '22px 5px ' : '16px 2px ') + color, xy + '4px 0 ' + color);
        }
      }
      if (shadows.length) panel!.style.setProperty('--kiwi-halo', shadows.join(','));
    }

    function tick(now: number) {
      if (now - last >= 14) {
        paint(now);
        last = now;
      }
      frame = requestAnimationFrame(tick);
    }

    function measure() {
      cancelAnimationFrame(frame);
      const root = panel!.getBoundingClientRect();
      const center = layer!.getBoundingClientRect();
      width = center.width;
      top = center.top - root.top;
      bottom = root.bottom - center.top;
      if (!width || !visible) return;
      paint(performance.now());
      if (!motion.matches) frame = requestAnimationFrame(tick);
    }

    function down(e: PointerEvent) {
      const gift = gifts.find(({ node }) => node.contains(e.target as Node));
      if (opt.bubble_drag === 0 || !gift || drag || e.button !== 0 || !e.isPrimary) return;
      gift.vx = gift.vy = 0;
      gift.lastMove = performance.now();
      suppressClick = false;
      const box = gift.node.getBoundingClientRect();
      drag = { gift, id: e.pointerId, x: e.clientX, y: e.clientY,
        dx: e.clientX - box.left - box.width / 2, dy: e.clientY - box.top - box.height / 2, moved: false };
      gift.node.setPointerCapture(e.pointerId);
      gift.node.style.zIndex = '5';
      e.stopPropagation();
    }

    function move(e: PointerEvent) {
      if (!drag || drag.id !== e.pointerId) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
      drag.moved = true;
      const center = layer!.getBoundingClientRect();
      const now = performance.now();
      const dt = Math.max(8, now - drag.gift.lastMove);
      drag.gift.vx = clamp((e.clientX - center.left - center.width / 2 - drag.dx - drag.gift.x) * 1000 / dt, -900, 900);
      drag.gift.vy = clamp((e.clientY - center.top - drag.dy - drag.gift.y) * 1000 / dt, -900, 900);
      drag.gift.lastMove = now;
      drag.gift.x = e.clientX - center.left - center.width / 2 - drag.dx;
      drag.gift.y = e.clientY - center.top - drag.dy;
      paint(performance.now());
      e.stopPropagation();
    }

    function end(e: PointerEvent) {
      if (!drag || drag.id !== e.pointerId) return;
      const { gift, moved } = drag;
      suppressClick = moved;
      if (moved && width && top + bottom) {
        const fling = performance.now() - gift.lastMove > 95 ? 0.25 : 1;
        gift.vx *= fling;
        gift.vy *= fling;
        gift.angularVelocity = clamp(0.55 * (gift.x * gift.vy - gift.y * gift.vx)
          / Math.max(3600, gift.x ** 2 + gift.y ** 2), -6.5, 6.5);
        const tilt = (gift.slot % 3 - 1) * 0.16;
        const x = gift.x * Math.cos(tilt) + gift.y * Math.sin(tilt);
        const y = gift.y * Math.cos(tilt) - gift.x * Math.sin(tilt);
        if (Math.hypot(x, y) > 16) gift.angle = Math.atan2(y / 48, x / 98);
      } else {
        gift.swellVelocity += 2.15;
      }
      drag = undefined;
      paint(performance.now());
      e.stopPropagation();
    }

    function click(e: MouseEvent) {
      if (suppressClick) {
        e.preventDefault();
        e.stopImmediatePropagation();
        suppressClick = false;
      }
    }

    const resize = new ResizeObserver(measure);
    resize.observe(layer);
    resize.observe(panel);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      measure();
    });
    observer.observe(panel);
    motion.addEventListener('change', measure);
    layer.addEventListener('pointerdown', down);
    layer.addEventListener('pointermove', move);
    layer.addEventListener('pointerup', end);
    layer.addEventListener('pointercancel', end);
    layer.addEventListener('lostpointercapture', end);
    layer.addEventListener('click', click, true);
    measure();

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      observer.disconnect();
      motion.removeEventListener('change', measure);
      panel.style.removeProperty('--kiwi-halo');
      gifts.forEach(({ node }) => {
        node.style.opacity = '';
        node.style.transform = '';
        node.style.zIndex = '';
        node.style.scale = '';
      });
      layer.removeEventListener('pointerdown', down);
      layer.removeEventListener('pointermove', move);
      layer.removeEventListener('pointerup', end);
      layer.removeEventListener('pointercancel', end);
      layer.removeEventListener('lostpointercapture', end);
      layer.removeEventListener('click', click, true);
    };
  }, [key, options]);

  return ref;
}
