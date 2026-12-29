import React, { useEffect, useRef } from "react";
import styles from "./Fireworks.module.css";

const PALETTES = [
  ["#f59e0b", "#fde68a", "#fff7ed"],
  ["#ef4444", "#fb7185", "#ffe4e6"],
  ["#0ea5e9", "#7dd3fc", "#e0f2fe"],
  ["#f97316", "#fdba74", "#ffedd5"],
  ["#84cc16", "#bef264", "#ecfccb"],
  ["#e11d48", "#fda4af", "#fff1f2"],
];

const SHAPES = ["peony", "ring", "willow", "star", "crackle"];

function pickPalette() {
  return PALETTES[Math.floor(Math.random() * PALETTES.length)];
}

function launchVolley(width, height) {
  const count = 6;
  return Array.from({ length: count }, (_, index) => {
    const x = width * (0.14 + (index / (count - 1)) * 0.72) + (Math.random() - 0.5) * 28;
    return {
      x,
      y: height * 0.86,
      vx: (Math.random() - 0.5) * 0.35,
      vy: -(4.2 + Math.random() * 0.6),
      targetY: height * (0.18 + Math.random() * 0.16),
      palette: pickPalette(),
      shape: SHAPES[index % SHAPES.length],
      delay: index * 280 + Math.floor(Math.random() * 80),
      trail: [],
    };
  });
}

function spark(rocket, angle, speed, extras = {}) {
  const [main, soft, core] = rocket.palette;
  return {
    x: rocket.x,
    y: rocket.y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    life: 1,
    decay: extras.decay ?? 0.0024,
    color: extras.color ?? (Math.random() > 0.35 ? main : soft),
    core,
    size: extras.size ?? 2.4 + Math.random() * 1.6,
    gravity: extras.gravity ?? 0.016,
    drag: extras.drag ?? 0.992,
    trail: [],
    trailMax: extras.trailMax ?? 5,
    crackle: Boolean(extras.crackle),
    shape: extras.shape ?? "dot",
  };
}

function explode(rocket) {
  const sparks = [];
  const { shape } = rocket;

  if (shape === "ring") {
    const total = 46;
    for (let i = 0; i < total; i += 1) {
      const angle = (Math.PI * 2 * i) / total;
      sparks.push(spark(rocket, angle, 1.15 + Math.random() * 0.12, { decay: 0.0025, trailMax: 7 }));
    }
  } else if (shape === "willow") {
    const total = 34;
    for (let i = 0; i < total; i += 1) {
      const angle = -Math.PI * 0.15 + (Math.PI * 1.3 * i) / total + (Math.random() - 0.5) * 0.2;
      sparks.push(
        spark(rocket, angle, 0.85 + Math.random() * 1.05, {
          color: Math.random() > 0.4 ? "#f59e0b" : "#fde68a",
          decay: 0.0017,
          gravity: 0.022,
          drag: 0.995,
          size: 2.1,
          trailMax: 16,
          shape: "willow",
        })
      );
    }
  } else if (shape === "star") {
    const points = 5;
    for (let i = 0; i < points * 10; i += 1) {
      const arm = Math.floor(i / 10);
      const along = (i % 10) / 9;
      const angle = -Math.PI / 2 + (Math.PI * 2 * arm) / points;
      sparks.push(
        spark(rocket, angle + (Math.random() - 0.5) * 0.1, 0.75 + along * 1.9, {
          decay: 0.0024,
          size: 2.6 + along * 1.2,
          trailMax: 8,
        })
      );
    }
  } else if (shape === "crackle") {
    const total = 28;
    for (let i = 0; i < total; i += 1) {
      const angle = (Math.PI * 2 * i) / total + Math.random() * 0.2;
      sparks.push(
        spark(rocket, angle, 0.9 + Math.random() * 1.2, {
          decay: 0.0028,
          crackle: true,
          trailMax: 5,
        })
      );
    }
  } else {
    const total = 52;
    for (let i = 0; i < total; i += 1) {
      const angle = (Math.PI * 2 * i) / total + Math.random() * 0.16;
      const speed = 0.7 + Math.random() * 1.45;
      sparks.push(spark(rocket, angle, speed, { decay: 0.0024, trailMax: 9 }));
    }
  }

  return {
    sparks,
    flash: { x: rocket.x, y: rocket.y, life: 1, color: rocket.palette[2] },
  };
}

function crackleBurst(sparkItem) {
  const bits = [];
  for (let i = 0; i < 7; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    bits.push({
      x: sparkItem.x,
      y: sparkItem.y,
      vx: Math.cos(angle) * (0.45 + Math.random() * 0.8),
      vy: Math.sin(angle) * (0.45 + Math.random() * 0.8),
      life: 0.85,
      decay: 0.014,
      color: sparkItem.core,
      core: sparkItem.core,
      size: 1.6,
      gravity: 0.02,
      drag: 0.98,
      trail: [],
      trailMax: 2,
      crackle: false,
      shape: "dot",
    });
  }
  return bits;
}

function drawTrail(ctx, trail, color, width) {
  if (trail.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(trail[0].x, trail[0].y);
  for (let i = 1; i < trail.length; i += 1) ctx.lineTo(trail[i].x, trail[i].y);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.stroke();
}

export default function Fireworks({ shot }) {
  const canvasRef = useRef(null);
  const worldRef = useRef({
    rockets: [],
    sparks: [],
    flashes: [],
    raf: 0,
    width: 0,
    height: 0,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    const world = worldRef.current;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      world.width = window.innerWidth;
      world.height = window.innerHeight;
      canvas.width = Math.floor(world.width * dpr);
      canvas.height = Math.floor(world.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(world.raf);
      world.raf = 0;
      world.rockets = [];
      world.sparks = [];
      world.flashes = [];
    };
  }, []);

  useEffect(() => {
    if (!shot) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const ctx = canvas.getContext("2d");
    const world = worldRef.current;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduceMotion) {
      ctx.clearRect(0, 0, world.width, world.height);
      SHAPES.forEach((shape, index) => {
        const palette = PALETTES[index % PALETTES.length];
        const cx = world.width * (0.2 + index * 0.15);
        const cy = world.height * 0.28;
        ctx.strokeStyle = palette[0];
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, 16, 0, Math.PI * 2);
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
      const timer = window.setTimeout(() => ctx.clearRect(0, 0, world.width, world.height), 800);
      return () => window.clearTimeout(timer);
    }

    world.rockets.push(...launchVolley(world.width, world.height));
    world.lastTime = performance.now();

    const tick = (now) => {
      const dt = Math.min(2, Math.max(0.4, (now - world.lastTime) / 16.67));
      world.lastTime = now;
      ctx.clearRect(0, 0, world.width, world.height);

      world.rockets = world.rockets.filter((rocket) => {
        if (rocket.delay > 0) {
          rocket.delay -= dt * 16.67;
          return true;
        }

        rocket.trail.push({ x: rocket.x, y: rocket.y });
        if (rocket.trail.length > 10) rocket.trail.shift();
        rocket.x += rocket.vx * dt;
        rocket.y += rocket.vy * dt;
        rocket.vy += 0.022 * dt;

        ctx.globalAlpha = 0.55;
        drawTrail(ctx, rocket.trail, rocket.palette[0], 2);
        ctx.globalAlpha = 1;
        ctx.shadowColor = rocket.palette[1];
        ctx.shadowBlur = 10;
        ctx.fillStyle = rocket.palette[2];
        ctx.beginPath();
        ctx.arc(rocket.x, rocket.y, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        if (rocket.y <= rocket.targetY || rocket.vy >= -0.7) {
          const burst = explode(rocket);
          world.sparks.push(...burst.sparks);
          world.flashes.push(burst.flash);
          return false;
        }
        return true;
      });

      world.flashes = world.flashes.filter((flash) => {
        flash.life -= 0.016 * dt;
        if (flash.life <= 0) return false;
        ctx.globalAlpha = flash.life * 0.7;
        ctx.fillStyle = flash.color;
        ctx.beginPath();
        ctx.arc(flash.x, flash.y, 10 + (1 - flash.life) * 18, 0, Math.PI * 2);
        ctx.fill();
        return true;
      });

      const born = [];
      world.sparks = world.sparks.filter((item) => {
        item.trail.push({ x: item.x, y: item.y });
        if (item.trail.length > item.trailMax) item.trail.shift();
        item.x += item.vx * dt;
        item.y += item.vy * dt;
        item.vy += item.gravity * dt;
        item.vx *= item.drag ** dt;
        item.life -= item.decay * dt;

        if (item.crackle && item.life < 0.45 && !item.crackled) {
          item.crackled = true;
          born.push(...crackleBurst(item));
        }

        if (item.life <= 0) return false;

        ctx.globalAlpha = Math.max(item.life, 0) * 0.85;
        drawTrail(ctx, item.trail, item.color, item.shape === "willow" ? 1.6 : 1.2);
        ctx.globalAlpha = Math.max(item.life, 0);
        ctx.shadowColor = item.color;
        ctx.shadowBlur = 8;
        ctx.fillStyle = item.life > 0.7 ? item.core : item.color;
        ctx.beginPath();
        ctx.arc(item.x, item.y, item.size * (0.65 + item.life * 0.35), 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        return true;
      });
      world.sparks.push(...born);

      ctx.globalAlpha = 1;

      if (world.rockets.length || world.sparks.length || world.flashes.length) {
        world.raf = requestAnimationFrame(tick);
      } else {
        world.raf = 0;
        ctx.clearRect(0, 0, world.width, world.height);
      }
    };

    if (!world.raf) world.raf = requestAnimationFrame(tick);
    else world.lastTime = performance.now();
    return undefined;
  }, [shot]);

  return <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />;
}
