// LiquidGlassPainter.buildBlobPath, iOS Profile V2 7.15.3.
// Each quadratic ends halfway to the next sample, keeping the contour tangent continuous.
const angles = Array.from({ length: 40 }, (_, i) => i * Math.PI / 20);
export function dropOutline(phase: number, energy: number, tug: number, direction: number, held: boolean) {
  return angles.map((a) => {
    const d = a - direction;
    const r = 23 * Math.max(0.42, 1
      + (0.044 + energy * 0.02 + (held ? 0.028 : 0)) * Math.cos(2 * a - 0.85 * phase)
      + (0.03 + energy * 0.014) * Math.cos(3 * a + 0.62 * phase - 1.15)
      + (0.012 + 0.01 * tug) * Math.cos(4 * a - 1.3 * phase - 2.1)
      + Math.sin(a) * 0.022
      + tug * (0.36 * Math.cos(2 * d) + 0.14 * Math.cos(d)));
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  });
}

export function createGlass(node: HTMLElement) {
  const canvas = node.querySelector<HTMLCanvasElement>('canvas[data-gift-drop]');
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return undefined;
  canvas.width = canvas.height = 216;
  ctx.setTransform(3, 0, 0, 3, 108, 108);
  const tint = node.style.getPropertyValue('--kiwi-color').trim() || '#8e95ad';
  const edge = node.style.getPropertyValue('--kiwi-edge').trim() || tint;
  const fill = ctx.createRadialGradient(-2.3, -3.2, 0, -2.3, -3.2, 24.15);
  fill.addColorStop(0, tint);
  fill.addColorStop(0.58, tint);
  fill.addColorStop(0.86, edge);
  fill.addColorStop(1, '#ffffff');
  const rim = ctx.createLinearGradient(-14, -20, 14, 22);
  rim.addColorStop(0, '#ffffffdd');
  rim.addColorStop(0.52, '#ffffff4a');
  rim.addColorStop(1, '#ffffffb0');
  let last = -Infinity;
  return (phase: number, energy: number, tug: number, direction: number, held: boolean, now: number) => {
    if (!held && !energy && tug < 0.02 && now - last < 32) return;
    last = now;
    const points = dropOutline(phase, energy, tug, direction, held);
    ctx.clearRect(-36, -36, 72, 72);
    ctx.save();
    ctx.beginPath();
    const end = points[39];
    ctx.moveTo((points[0].x + end.x) / 2, (points[0].y + end.y) / 2);
    points.forEach(({ x, y }, i) => {
      const next = points[(i + 1) % points.length];
      ctx.quadraticCurveTo(x, y, (x + next.x) / 2, (y + next.y) / 2);
    });
    ctx.closePath();
    ctx.globalAlpha = held ? 0.58 : 0.42;
    ctx.shadowBlur = 15;
    ctx.shadowColor = tint;
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    ctx.strokeStyle = rim;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.clip();
    ctx.lineCap = 'round';
    function reflection(from: number, to: number, alpha: number, width: number) {
      ctx!.beginPath();
      ctx!.strokeStyle = 'white';
      ctx!.globalAlpha = alpha;
      ctx!.lineWidth = width;
      for (let i = from; i <= to; i++) {
        const p = points[i];
        ctx!.lineTo(p.x * 0.78, p.y * 0.78);
      }
      ctx!.stroke();
    }
    reflection(23, 29, 0.94, 1.8);
    reflection(5, 13, 0.38, 1.55);
    ctx.beginPath();
    ctx.arc(points[31].x * 0.78, points[31].y * 0.78, 1.1, 0, Math.PI * 2);
    ctx.globalAlpha = 0.96;
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.restore();
  };
}

