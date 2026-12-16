import React, { useEffect, useRef } from 'react';
import { usePreferences } from '../context/PreferencesContext';

interface NetNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  pulsePhase: number;
}

interface NetPacket {
  fromIdx: number;
  toIdx: number;
  progress: number;
  speed: number;
  useSecondary: boolean;
}

interface WarpStar {
  x: number;
  y: number;
  z: number;
  pz: number;
  useAccent: boolean;
  useSecondary: boolean;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return `rgba(34, 211, 238, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const LavaLampBackground: React.FC = () => {
  const { prefs, themeSpec } = usePreferences();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const usesCanvas = prefs.background !== 'lava-lamp';

  useEffect(() => {
    if (!usesCanvas) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };
    resize();
    window.addEventListener('resize', resize);

    // Neural Net state
    const nodeCount = 38;
    const nodes: NetNode[] = Array.from({ length: nodeCount }, (_, i) => ({
      x: ((i * 193) % Math.max(400, width)) + (Math.random() - 0.5) * 80,
      y: ((i * 137) % Math.max(300, height)) + (Math.random() - 0.5) * 80,
      vx: (Math.random() - 0.5) * 0.72,
      vy: (Math.random() - 0.5) * 0.72,
      r: 2.2 + (i % 3) * 0.9,
      pulsePhase: i * 0.6,
    }));

    const packets: NetPacket[] = Array.from({ length: 14 }, (_, i) => ({
      fromIdx: i % nodeCount,
      toIdx: (i + 3) % nodeCount,
      progress: (i * 0.13) % 1,
      speed: 0.012 + (i % 5) * 0.004,
      useSecondary: i % 2 === 1,
    }));

    // Starfield Warp state
    const starCount = 190;
    const maxDepth = 1000;
    const stars: WarpStar[] = Array.from({ length: starCount }, (_, i) => ({
      x: (Math.random() - 0.5) * 1800,
      y: (Math.random() - 0.5) * 1200,
      z: Math.random() * maxDepth + 40,
      pz: maxDepth,
      useAccent: i % 4 === 0,
      useSecondary: i % 7 === 0,
    }));

    const startTime = performance.now();

    const drawCyberNet = (tSec: number) => {
      const accent = themeSpec.accentHex;
      const secondary = themeSpec.secondaryHex;
      const baseAlpha = themeSpec.isLight ? 0.34 : 0.42;

      // Drifting cyber grid
      const gridStep = 64;
      const offsetX = (tSec * 22) % gridStep;
      const offsetY = (tSec * 16) % gridStep;
      ctx.strokeStyle = hexToRgba(accent, themeSpec.isLight ? 0.12 : 0.14);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = -gridStep + offsetX; gx < width + gridStep; gx += gridStep) {
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, height);
      }
      for (let gy = -gridStep + offsetY; gy < height + gridStep; gy += gridStep) {
        ctx.moveTo(0, gy);
        ctx.lineTo(width, gy);
      }
      ctx.stroke();

      // Update nodes
      if (!prefs.reducedMotion) {
        for (const n of nodes) {
          n.x += n.vx;
          n.y += n.vy;
          if (n.x < -30) n.x = width + 30;
          if (n.x > width + 30) n.x = -30;
          if (n.y < -30) n.y = height + 30;
          if (n.y > height + 30) n.y = -30;
        }
      }

      // Draw proximity edges
      const maxLinkDist = 230;
      const linkedPairs: Array<[number, number, number]> = [];
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const dx = nodes[i].x - nodes[j].x;
          const dy = nodes[i].y - nodes[j].y;
          const distSq = dx * dx + dy * dy;
          if (distSq < maxLinkDist * maxLinkDist) {
            const dist = Math.sqrt(distSq);
            const strength = 1 - dist / maxLinkDist;
            linkedPairs.push([i, j, strength]);
            ctx.strokeStyle = hexToRgba(accent, strength * baseAlpha);
            ctx.lineWidth = 0.8 + strength * 1.2;
            ctx.beginPath();
            ctx.moveTo(nodes[i].x, nodes[i].y);
            ctx.lineTo(nodes[j].x, nodes[j].y);
            ctx.stroke();
          }
        }
      }

      // Draw glowing data packets moving along active edges
      if (linkedPairs.length > 0) {
        for (const p of packets) {
          if (!prefs.reducedMotion) {
            p.progress += p.speed;
            if (p.progress >= 1) {
              p.progress = 0;
              const pick = linkedPairs[Math.floor(Math.random() * linkedPairs.length)];
              p.fromIdx = pick[0];
              p.toIdx = pick[1];
            }
          }
          const a = nodes[p.fromIdx];
          const b = nodes[p.toIdx];
          if (!a || !b) continue;
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          if (dx * dx + dy * dy > maxLinkDist * maxLinkDist * 1.4) continue;

          const px = a.x + (b.x - a.x) * p.progress;
          const py = a.y + (b.y - a.y) * p.progress;
          const color = p.useSecondary ? secondary : accent;

          const grad = ctx.createRadialGradient(px, py, 0, px, py, 14);
          grad.addColorStop(0, hexToRgba(color, 0.95));
          grad.addColorStop(0.45, hexToRgba(color, 0.35));
          grad.addColorStop(1, hexToRgba(color, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(px, py, 14, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Draw pulsing network nodes
      for (const n of nodes) {
        const pulse = 0.65 + 0.35 * Math.sin(tSec * 2.6 + n.pulsePhase);
        const glowR = n.r * (3.2 + pulse * 1.5);
        const halo = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, glowR);
        halo.addColorStop(0, hexToRgba(accent, 0.78 * pulse));
        halo.addColorStop(1, hexToRgba(accent, 0));
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(n.x, n.y, glowR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = themeSpec.isLight ? accent : '#ffffff';
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r * 0.78, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const drawAuroraWaves = (tSec: number) => {
      const accent = themeSpec.accentHex;
      const secondary = themeSpec.secondaryHex;
      const bands = [
        {
          yRatio: 0.24,
          amp: 68,
          freq: 0.0028,
          speed: 0.75,
          height: height * 0.34,
          color: accent,
          alpha: themeSpec.isLight ? 0.26 : 0.34,
        },
        {
          yRatio: 0.46,
          amp: 82,
          freq: 0.0022,
          speed: -0.58,
          height: height * 0.38,
          color: secondary,
          alpha: themeSpec.isLight ? 0.24 : 0.32,
        },
        {
          yRatio: 0.68,
          amp: 58,
          freq: 0.0033,
          speed: 0.92,
          height: height * 0.32,
          color: accent,
          alpha: themeSpec.isLight ? 0.20 : 0.28,
        },
      ];

      for (const b of bands) {
        const baseY = height * b.yRatio;
        const grad = ctx.createLinearGradient(0, baseY - b.height * 0.6, 0, baseY + b.height * 0.6);
        grad.addColorStop(0, hexToRgba(b.color, 0));
        grad.addColorStop(0.45, hexToRgba(b.color, b.alpha));
        grad.addColorStop(0.55, hexToRgba(secondary, b.alpha * 0.85));
        grad.addColorStop(1, hexToRgba(b.color, 0));

        ctx.fillStyle = grad;
        ctx.beginPath();
        const step = 24;
        for (let x = 0; x <= width + step; x += step) {
          const waveY =
            baseY +
            Math.sin(x * b.freq + tSec * b.speed) * b.amp +
            Math.cos(x * b.freq * 1.6 - tSec * b.speed * 0.7) * (b.amp * 0.45);
          if (x === 0) ctx.moveTo(x, waveY - b.height * 0.35);
          else ctx.lineTo(x, waveY - b.height * 0.35);
        }
        for (let x = width + step; x >= 0; x -= step) {
          const waveY =
            baseY +
            Math.sin(x * b.freq + tSec * b.speed) * b.amp +
            Math.cos(x * b.freq * 1.6 - tSec * b.speed * 0.7) * (b.amp * 0.45);
          ctx.lineTo(x, waveY + b.height * 0.45);
        }
        ctx.closePath();
        ctx.fill();

        // Crisp luminous aurora crest line
        ctx.strokeStyle = hexToRgba(b.color, themeSpec.isLight ? 0.42 : 0.55);
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let x = 0; x <= width + step; x += step) {
          const waveY =
            baseY +
            Math.sin(x * b.freq + tSec * b.speed) * b.amp +
            Math.cos(x * b.freq * 1.6 - tSec * b.speed * 0.7) * (b.amp * 0.45);
          if (x === 0) ctx.moveTo(x, waveY);
          else ctx.lineTo(x, waveY);
        }
        ctx.stroke();
      }
    };

    const drawStarfieldWarp = (tSec: number) => {
      const cx = width * 0.5;
      const cy = height * 0.5;
      const accent = themeSpec.accentHex;
      const secondary = themeSpec.secondaryHex;
      const speed = prefs.reducedMotion ? 0 : 7.5;

      // Subtle rotating telemetry radar sweep
      const sweepAngle = tSec * 0.45;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(sweepAngle);
      const sweepGrad = ctx.createRadialGradient(0, 0, 20, 0, 0, Math.max(width, height) * 0.48);
      sweepGrad.addColorStop(0, hexToRgba(accent, 0.08));
      sweepGrad.addColorStop(1, hexToRgba(accent, 0));
      ctx.fillStyle = sweepGrad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, Math.max(width, height) * 0.48, -0.35, 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      for (const s of stars) {
        s.pz = s.z;
        s.z -= speed;
        if (s.z <= 8) {
          s.x = (Math.random() - 0.5) * 1800;
          s.y = (Math.random() - 0.5) * 1200;
          s.z = maxDepth;
          s.pz = maxDepth;
        }

        const k = 320 / s.z;
        const pk = 320 / s.pz;
        const sx = cx + s.x * k;
        const sy = cy + s.y * k;
        const px = cx + s.x * pk;
        const py = cy + s.y * pk;

        if (sx < -40 || sx > width + 40 || sy < -40 || sy > height + 40) continue;

        const life = 1 - s.z / maxDepth;
        const alpha = Math.min(0.95, 0.18 + life * 0.85);
        const color = s.useSecondary
          ? hexToRgba(secondary, alpha)
          : s.useAccent
            ? hexToRgba(accent, alpha)
            : themeSpec.isLight
              ? `rgba(15, 23, 42, ${alpha * 0.65})`
              : `rgba(241, 245, 249, ${alpha})`;

        ctx.strokeStyle = color;
        ctx.lineWidth = 1 + life * 2.1;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(sx, sy);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(sx, sy, 0.9 + life * 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const drawCleanObsidian = (tSec: number) => {
      const accent = themeSpec.accentHex;
      const secondary = themeSpec.secondaryHex;
      // Gentle living breathing horizon scanline & ambient pulse
      const sweepY = ((tSec * 48) % (height + 240)) - 120;
      const scanGrad = ctx.createLinearGradient(0, sweepY - 90, 0, sweepY + 90);
      scanGrad.addColorStop(0, hexToRgba(accent, 0));
      scanGrad.addColorStop(0.5, hexToRgba(accent, themeSpec.isLight ? 0.12 : 0.14));
      scanGrad.addColorStop(1, hexToRgba(secondary, 0));
      ctx.fillStyle = scanGrad;
      ctx.fillRect(0, sweepY - 90, width, 180);

      // Subtle breathing corner vignette glow
      const pulse = 0.5 + 0.5 * Math.sin(tSec * 0.9);
      const orb = ctx.createRadialGradient(
        width * (0.25 + 0.08 * Math.sin(tSec * 0.35)),
        height * (0.35 + 0.08 * Math.cos(tSec * 0.3)),
        0,
        width * 0.25,
        height * 0.35,
        Math.max(width, height) * 0.45
      );
      orb.addColorStop(0, hexToRgba(accent, (themeSpec.isLight ? 0.10 : 0.14) * (0.65 + 0.35 * pulse)));
      orb.addColorStop(1, hexToRgba(accent, 0));
      ctx.fillStyle = orb;
      ctx.fillRect(0, 0, width, height);
    };

    const renderFrame = (now: number) => {
      const tSec = (now - startTime) * 0.001;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      if (prefs.background === 'cyber-net') {
        drawCyberNet(tSec);
      } else if (prefs.background === 'aurora-waves') {
        drawAuroraWaves(tSec);
      } else if (prefs.background === 'starfield-warp') {
        drawStarfieldWarp(tSec);
      } else if (prefs.background === 'clean-obsidian') {
        drawCleanObsidian(tSec);
      }

      ctx.restore();

      if (!prefs.reducedMotion) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.removeEventListener('resize', resize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [usesCanvas, prefs.background, prefs.reducedMotion, themeSpec]);

  return (
    <div
      aria-hidden="true"
      data-testid="lava-lamp-bg"
      data-background={prefs.background}
      data-theme-id={prefs.theme}
      data-reduced-motion={String(prefs.reducedMotion)}
      className="fixed inset-0 z-0 overflow-hidden pointer-events-none bg-[var(--studio-bg)] transition-colors duration-300"
    >
      {/* Subtle theme ambient wash */}
      <div
        className="absolute inset-0 opacity-75"
        style={{
          background:
            'radial-gradient(circle at 18% 20%, color-mix(in srgb, var(--studio-accent) 20%, transparent), transparent 55%), radial-gradient(circle at 82% 80%, color-mix(in srgb, var(--studio-secondary) 18%, transparent), transparent 55%)',
        }}
      />

      {prefs.background === 'lava-lamp' && (
        <>
          <div className="lava-blob lava-blob-1" />
          <div className="lava-blob lava-blob-2" />
          <div className="lava-blob lava-blob-3" />
          <div className="lava-blob lava-blob-4" />
          <div className="lava-blob lava-blob-5" />
        </>
      )}

      {prefs.background === 'aurora-waves' && (
        <>
          <div className="aurora-ribbon aurora-ribbon-1" />
          <div className="aurora-ribbon aurora-ribbon-2" />
        </>
      )}

      {prefs.background === 'starfield-warp' && (
        <>
          <div className="orbit-ring w-[520px] h-[520px] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-40" />
          <div className="orbit-ring w-[860px] h-[860px] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-25" />
        </>
      )}

      {usesCanvas && (
        <canvas
          ref={canvasRef}
          data-testid="live-bg-canvas"
          className="absolute inset-0 w-full h-full block"
        />
      )}
    </div>
  );
};
