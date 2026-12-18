// Matches the 10 ms scheduling lead and 330 ms build-up in sounds.tripleStrike.
const IMPACT_MS = 340;
const clamp = value => Math.min(1, Math.max(0, value));

// Subdivide each segment perpendicular to its direction so even the short
// branches have sharp, irregular bends.
function lightningPath(nodes, spread) {
  const path = [nodes[0]];
  function split(a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (length < 5) {
      path.push(b);
      return;
    }
    const offset = (Math.random() - 0.5) * Math.min(spread / length, 0.38);
    const t = 0.4 + Math.random() * 0.2;
    const mid = [a[0] + dx * t - dy * offset, a[1] + dy * t + dx * offset];
    split(a, mid);
    split(mid, b);
  }
  for (let i = 1; i < nodes.length; i++) split(nodes[i - 1], nodes[i]);
  return path;
}

function makeBolt(nodes, spread, width) {
  const path = lightningPath(nodes, spread);
  const forks = [];
  for (let i = 5; i < path.length - 5; i += 7 + Math.floor(Math.random() * 10)) {
    const [x, y] = path[i];
    const [nextX, nextY] = path[i + 3];
    const angle = Math.atan2(nextY - y, nextX - x) + (Math.random() > 0.5 ? 1 : -1) * (0.38 + Math.random() * 0.85);
    const length = 8 + Math.random() * 24;
    const tip = [x + Math.cos(angle) * length, y + Math.sin(angle) * length];
    forks.push({ path: lightningPath([path[i], tip], 7), start: i / path.length });
  }
  return { path, forks, width };
}

function stroke(ctx, path, width, color, alpha, fraction = 1) {
  if (alpha <= 0 || fraction <= 0) return;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.moveTo(...path[0]);
  for (let i = 1; i < path.length * fraction; i++) ctx.lineTo(...path[i]);
  ctx.stroke();
}

function glow(ctx, x, y, radius, inner, outer, alpha, scaleY = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, scaleY);
  ctx.globalAlpha = alpha;
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  gradient.addColorStop(0, inner);
  gradient.addColorStop(0.32, outer);
  gradient.addColorStop(1, 'rgba(255,154,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(-radius, -radius, 2 * radius, 2 * radius);
  ctx.restore();
}

const layers = [
  [10, '#ff9100', 0.046], [5, '#ffad15', 0.12], [2.5, '#ffb900', 0.35],
  [1.45, '#ffc42c', 0.63], [0.78, '#ffffed', 1],
];

function drawBolt(ctx, { path, forks, width }, progress, fade) {
  if (!progress || !fade) return;
  const tip = path[Math.floor(progress * (path.length - 1))];
  glow(ctx, ...tip, 26, '#fff39a', '#ff99004d', fade);
  for (const branch of forks) {
    const part = clamp((progress - branch.start) * 8);
    stroke(ctx, branch.path, 3, '#ff9900', 0.18 * fade, part);
    stroke(ctx, branch.path, 0.85, '#ffdf87', 0.84 * fade, part);
  }
  for (const [size, color, alpha] of layers) {
    stroke(ctx, path, width * size, color, alpha * fade, progress);
  }
}

function drawImpact(ctx, [x, y], sparks, progress) {
  const power = (1 - progress) ** 2;
  const distance = 1 - (1 - progress) ** 3;
  glow(ctx, x, y, 81, '#fff39b', '#ffae194f', power, 0.76);
  glow(ctx, x, y, 52, '#ffffff', '#ffce45a1', power, 0.17);
  glow(ctx, x, y, 27, '#fff', '#fff2a398', power, 0.51);
  ctx.beginPath();
  ctx.arc(x, y, 9 + distance * 56, 0, 2 * Math.PI);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#ffe185';
  ctx.globalAlpha = power * 0.55;
  ctx.stroke();
  for (const { dx, dy, strength } of sparks) {
    const travel = (19 + strength * 70) * distance;
    const sx = x + dx * travel;
    const sy = y + dy * travel * 0.8 + progress ** 2 * 24;
    const length = (1 + strength * 8) * (1 - progress);
    stroke(ctx, [[sx, sy], [sx + dx * length, sy + dy * length]], 0.7 + strength * 1.25, '#ffda70', power);
  }
}

function boltRoutes(canvas, answer, score) {
  const box = canvas.getBoundingClientRect();
  const target = score.getBoundingClientRect();
  const tile = answer.getBoundingClientRect();
  const w = box.width;
  const x = target.left - box.left + target.width / 2;
  const y = target.bottom - box.top + 14;
  const end = [x, y];
  const top = Math.max(x + 15, w / 2 - 39);
  const mid = (w + x) / 2;
  // On a two-column grid follow the gutter, away from the other answer's text.
  const right = tile.left - box.left >= w / 2;
  const left = tile.left - box.left + (tile.width - answer.offsetWidth) / 2;
  const sy = tile.top - box.top + tile.height / 2 - (right ? answer.offsetHeight / 2 + 8 : 0);
  const start = right ? [left + 7, sy + 14] : [left + 3, sy];
  return [
    [[start, [12, sy], [18, sy - 31], [9, sy - 29], [15, (sy + y) / 2], [9, y + 46], [x * .48, y + 21], [x * .39, y + 19], end], 12, 2.65],
    [[[w + 2, y + 16], [w * .82, y - 2], [w * .835, y + 4], [mid + 8, y + 7], [mid + 14, y + 1], [x + (w - x) * .25, y + 13], [x + 45, y + 6], end], 17, 1.8],
    [[[top, -2], [top - 8, y * .3], [top - 1, y * .26], [x + (top - x) * .67, y * .63], [x + (top - x) * .79, y * .58], [x + 22, y * .85], end], 10, 2.2],
  ];
}

export function animateStrike(canvas, answer, score, startedAt) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const sparks = Array.from({ length: 29 }, () => {
    const angle = Math.random() * 2 * Math.PI;
    return { dx: Math.cos(angle), dy: Math.sin(angle), strength: Math.random() };
  });
  let width, height, routes, bolts, frame;
  let stage = -1;
  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(3000000 / Math.max(1, width * height)));
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx.scale(ratio, ratio);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = 'lighter';
    routes = boltRoutes(canvas, answer, score);
    stage = -1;
  }
  // Resize the backing buffer only when we can redraw it in the same frame.
  const observer = new ResizeObserver(() => { routes = null; });
  observer.observe(canvas);
  observer.observe(answer);
  observer.observe(score);
  function stop() {
    cancelAnimationFrame(frame);
    observer.disconnect();
    score.style.removeProperty('scale');
    canvas.width = canvas.height = 0;
  }
  function draw(now) {
    const dt = now - startedAt - IMPACT_MS;
    if (dt >= 560) return stop();
    frame = requestAnimationFrame(draw);
    if (dt < -225) return;
    if (!routes) resize();
    ctx.clearRect(0, 0, width, height);
    // Keep each arc stable while it travels, then redraw it in quick bursts.
    const nextStage = dt < 0 ? 0 : dt < 64 ? 1 : dt < 104 ? 2 : dt < 155 ? 3 : 4;
    if (nextStage !== stage) {
      stage = nextStage;
      bolts = routes.map(route => makeBolt(...route));
    }
    const charge = clamp((dt + 225) / 225);
    const fade = clamp(1 - (dt - 75) / 350);
    glow(ctx, 0, height * 0.45, 65, '#ffb52a88', '#ffb50044', fade * charge, 2.4);
    bolts.forEach((bolt, i) => drawBolt(ctx, bolt, i === 0 ? charge : clamp((dt + 82) / 82), fade));
    if (dt >= 0) {
      score.style.scale = String(1 + 0.2 * Math.exp(-dt / 120));
      drawImpact(ctx, bolts[0].path.at(-1), sparks, dt / 560);
    }
  }
  frame = requestAnimationFrame(draw);
  return stop;
}
