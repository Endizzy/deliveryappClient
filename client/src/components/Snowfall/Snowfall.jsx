import React, { useEffect, useRef } from "react";
import { useTheme } from "../../provider/ThemeContext.jsx";
import styles from "./Snowfall.module.css";

function flakeCount(width) {
  return Math.round(Math.min(90, Math.max(36, width / 18)));
}

function makeFlake(width, height, fromTop) {
  return {
    x: Math.random() * width,
    y: fromTop ? -12 - Math.random() * height : Math.random() * height,
    r: 3.1 + Math.random() * 2.3,
    speed: 0.35 + Math.random() * 0.9,
    drift: 0.25 + Math.random() * 0.55,
    phase: Math.random() * Math.PI * 2,
    angle: Math.random() * Math.PI,
    spin: (Math.random() - 0.5) * 0.02,
    opacity: 0.55 + Math.random() * 0.4,
    arms: Math.random() > 0.35 ? 6 : 5,
  };
}

function drawFlake(ctx, flake) {
  const { x, y, r, angle, opacity, arms } = flake;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = `rgba(71, 85, 105, ${opacity * 0.35})`;
  ctx.lineWidth = Math.max(1.4, r * 0.38);
  strokeCrystal(ctx, r, arms);
  ctx.strokeStyle = `rgba(255, 255, 255, ${opacity})`;
  ctx.lineWidth = Math.max(0.9, r * 0.24);
  strokeCrystal(ctx, r, arms);
  ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, opacity + 0.15)})`;
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0.55, r * 0.16), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function strokeCrystal(ctx, r, arms) {
  const step = (Math.PI * 2) / arms;
  for (let i = 0; i < arms; i += 1) {
    ctx.save();
    ctx.rotate(step * i);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r);
    const branchAt = r * 0.52;
    const branch = r * 0.38;
    ctx.moveTo(0, -branchAt);
    ctx.lineTo(branch * 0.62, -branchAt - branch * 0.42);
    ctx.moveTo(0, -branchAt);
    ctx.lineTo(-branch * 0.62, -branchAt - branch * 0.42);
    ctx.stroke();
    ctx.restore();
  }
}

export default function Snowfall() {
  const { snowEnabled } = useTheme();
  const canvasRef = useRef(null);

  useEffect(() => {
    document.documentElement.classList.toggle("winter", snowEnabled);
    return () => document.documentElement.classList.remove("winter");
  }, [snowEnabled]);

  useEffect(() => {
    if (!snowEnabled) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const ctx = canvas.getContext("2d");
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 0;
    let height = 0;
    let flakes = [];
    let frame = 0;
    let raf = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      flakes = Array.from({ length: flakeCount(width) }, () => makeFlake(width, height, false));
    };

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      for (const flake of flakes) drawFlake(ctx, flake);
    };

    const tick = () => {
      frame += 1;
      for (const flake of flakes) {
        flake.y += flake.speed;
        flake.x += Math.sin(frame * 0.01 + flake.phase) * flake.drift;
        flake.angle += flake.spin;
        if (flake.y - flake.r > height) {
          Object.assign(flake, makeFlake(width, height, true));
        }
        if (flake.x < -8) flake.x = width + 8;
        if (flake.x > width + 8) flake.x = -8;
      }
      draw();
      raf = requestAnimationFrame(tick);
    };

    resize();
    draw();
    window.addEventListener("resize", resize);
    if (!reduceMotion) raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [snowEnabled]);

  if (!snowEnabled) return null;

  return <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />;
}
