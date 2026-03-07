import { useState, useEffect, useRef, useCallback } from "react";

const W = 800, H = 560;
const COLS = Math.floor(W / 16);

const RAIN_CHARS = "EoOEAO0123456789ABCDEFNAIJAPIDGINLAGOSABUJAIKEJANAIJA";

const NG = {
  green: "#008751",
  lightGreen: "#00c96e",
  brightGreen: "#00ff8a",
  gold: "#f0a500",
  orange: "#e85d04",
  white: "#f0ffe8",
  red: "#c0392b",
  darkBg: "#020e06",
  midBg: "#041a0a",
};

const LEVEL_MSGS = [
  "E DON LEVEL UP!",
  "NAIJA NO DEY CARRY LAST!",
  "YOU DON PASS LEVEL!",
  "E EASY NI! NEXT LEVEL!",
  "EKO ONI BAJE! HIGHER!",
  "AREA BOY UPGRADED!",
  "WAHALA DEY O! NEW STAGE!",
  "NA YOU BIKO! LEVEL UP!",
  "HUSTLE PAY! NEXT STAGE!",
  "ABUJA MODE ACTIVATED!",
];

function drawAnkaraPattern(ctx, frame) {
  ctx.save();
  ctx.globalAlpha = 0.035;
  const size = 44;
  for (let x = 0; x < W; x += size) {
    for (let y = 0; y < H; y += size) {
      const t = (frame * 0.0015 + x * 0.009 + y * 0.009) % (Math.PI * 2);
      const hue = 120 + Math.sin(t) * 35;
      ctx.fillStyle = `hsl(${hue},80%,28%)`;
      ctx.beginPath();
      ctx.moveTo(x + size / 2, y);
      ctx.lineTo(x + size, y + size / 2);
      ctx.lineTo(x + size / 2, y + size);
      ctx.lineTo(x, y + size / 2);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

function randomChar() {
  return RAIN_CHARS[Math.floor(Math.random() * RAIN_CHARS.length)];
}

function scoreForNextLevel(level) {
  return level * 150 + 100;
}

function createAgent(level) {
  const x = Math.random() * (W - 60) + 30;
  const hp = 1 + Math.floor(level / 2);
  const speed = 0.8 + level * 0.2 + Math.random() * 0.4;
  const zigzag = level >= 4 ? (Math.random() - 0.5) * 2.5 : 0;
  return { x, y: -50, w: 32, h: 32, hp, maxHp: hp, speed, zigzag, zigTimer: 0, id: Math.random() };
}

const INITIAL_PLAYER = { x: W / 2, y: H - 90, w: 36, h: 36, hp: 100, bulletTime: 100, invincible: 0 };

export default function MatrixGame() {
  const canvasRef = useRef(null);
  const audioRef = useRef({ inited: false, ctx: null, master: null });
  const gameRef = useRef({
    state: "title",
    player: { ...INITIAL_PLAYER },
    agents: [], bullets: [], agentBullets: [], particles: [],
    score: 0, level: 1, levelScore: 0,
    scoreForNext: scoreForNextLevel(1),
    levelUpTimer: 0, levelUpMsg: "",
    keys: {}, bulletCooldown: 0,
    spawnTimer: 0, spawnInterval: 110,
    agentShootTimer: 0, glitch: 0, frame: 0,
    bulletTimeSlow: false,
    rainDrops: Array.from({ length: COLS }, (_, i) => ({
      x: i * 16, y: Math.random() * H,
      speed: 0.8 + Math.random() * 2,
      chars: Array.from({ length: 28 }, () => randomChar()),
      opacity: 0.25 + Math.random() * 0.55,
    })),
  });

  // Simple WebAudio sound engine (synthesized sounds — no assets required)
  const initAudio = useCallback(() => {
    if (audioRef.current.inited) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      const master = ctx.createGain(); master.gain.value = 0.18; master.connect(ctx.destination);
      audioRef.current = { inited: true, ctx, master };
    } catch (e) { audioRef.current.inited = false; }
  }, []);

  const playSound = useCallback((type) => {
    const a = audioRef.current; if (!a || !a.inited) return;
    const ctx = a.ctx; const master = a.master;
    const now = ctx.currentTime;
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.connect(g); g.connect(master);
    if (type === 'shoot') { o.type = 'square'; o.frequency.value = 820; g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.16, now + 0.01); g.gain.exponentialRampToValueAtTime(0.001, now + 0.14); o.start(now); o.stop(now + 0.16); }
    else if (type === 'explode') { o.type = 'sawtooth'; o.frequency.setValueAtTime(240, now); o.frequency.exponentialRampToValueAtTime(80, now + 0.26); g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.28, now + 0.008); g.gain.exponentialRampToValueAtTime(0.001, now + 0.36); o.start(now); o.stop(now + 0.36); }
    else if (type === 'hit') { o.type = 'sine'; o.frequency.setValueAtTime(140, now); o.frequency.linearRampToValueAtTime(60, now + 0.22); g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(0.22, now + 0.01); g.gain.linearRampToValueAtTime(0.001, now + 0.28); o.start(now); o.stop(now + 0.28); }
    else if (type === 'levelup') { o.type = 'triangle'; o.frequency.setValueAtTime(560, now); o.frequency.exponentialRampToValueAtTime(980, now + 0.08); g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.26, now + 0.01); g.gain.exponentialRampToValueAtTime(0.001, now + 0.36); o.start(now); o.stop(now + 0.36); }
  }, []);

  const animRef = useRef(null);
  const [ui, setUi] = useState({
    state: "title", score: 0, level: 1, hp: 100, bt: 100,
    glitch: false, levelUpMsg: "",
    scoreForNext: scoreForNextLevel(1), levelScore: 0,
  });

  const spawnParticles = useCallback((x, y, color, count = 12) => {
    const g = gameRef.current;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
      const speed = 1.5 + Math.random() * 3.5;
      g.particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1, color, char: randomChar() });
    }
  }, []);

  const triggerLevelUp = useCallback((g) => {
    g.level++;
    g.levelScore = 0;
    g.scoreForNext = scoreForNextLevel(g.level);
    g.spawnInterval = Math.max(28, 110 - g.level * 6);
    g.levelUpMsg = LEVEL_MSGS[(g.level - 2) % LEVEL_MSGS.length];
    g.levelUpTimer = 180;
    g.glitch = 22;
    g.player.hp = Math.min(100, g.player.hp + 15);
    g.agentBullets = [];
    spawnParticles(W / 2, H / 2, NG.gold, 32);
    try { playSound('levelup'); } catch (e) {}
  }, [spawnParticles]);

  const resetGame = useCallback(() => {
    const g = gameRef.current;
    g.state = "playing";
    g.player = { ...INITIAL_PLAYER };
    g.agents = []; g.bullets = []; g.agentBullets = []; g.particles = [];
    g.score = 0; g.level = 1; g.levelScore = 0;
    g.scoreForNext = scoreForNextLevel(1);
    g.levelUpTimer = 0; g.levelUpMsg = "";
    g.spawnTimer = 0; g.spawnInterval = 110;
    g.bulletCooldown = 0; g.glitch = 0;
    g.bulletTimeSlow = false; g.agentShootTimer = 0;
    setUi({ state: "playing", score: 0, level: 1, hp: 100, bt: 100, glitch: false, levelUpMsg: "", scoreForNext: scoreForNextLevel(1), levelScore: 0 });
  }, []);

  useEffect(() => {
    const handleKey = (e) => {
      const g = gameRef.current;
      if (e.type === "keydown") {
        // initialize audio on first user gesture
        initAudio();
        try { const ac = audioRef.current.ctx; if (ac && ac.state === 'suspended') ac.resume(); } catch (e) {}
        g.keys[e.code] = true;
        if (e.code === "Space" || e.code === "Enter") {
          if (g.state === "title" || g.state === "dead") { resetGame(); e.preventDefault(); }
          if (g.state === "playing") e.preventDefault();
        }
        if ((e.code === "ShiftLeft" || e.code === "ShiftRight") && g.player.bulletTime > 20) g.bulletTimeSlow = true;
      }
      if (e.type === "keyup") {
        g.keys[e.code] = false;
        if (e.code === "ShiftLeft" || e.code === "ShiftRight") g.bulletTimeSlow = false;
      }
    };
    window.addEventListener("keydown", handleKey);
    window.addEventListener("keyup", handleKey);
    return () => { window.removeEventListener("keydown", handleKey); window.removeEventListener("keyup", handleKey); };
  }, [resetGame]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");

    const loop = () => {
      const g = gameRef.current;
      g.frame++;
      const slow = g.bulletTimeSlow && g.player.bulletTime > 0;
      const dt = slow ? 0.28 : 1;

      g.rainDrops.forEach(d => {
        d.y += d.speed * dt;
        if (d.y > H + 220) d.y = -Math.random() * 200;
        if (Math.random() < 0.04) d.chars[Math.floor(Math.random() * d.chars.length)] = randomChar();
      });

      if (g.state === "playing") {
        if (slow) {
          g.player.bulletTime = Math.max(0, g.player.bulletTime - 0.7);
          if (g.player.bulletTime === 0) g.bulletTimeSlow = false;
        } else {
          g.player.bulletTime = Math.min(100, g.player.bulletTime + 0.18);
        }

        if (g.levelUpTimer > 0) g.levelUpTimer -= dt;

        const spd = slow ? 2 : Math.min(5.5, 4 + g.level * 0.07);
        if (g.keys["ArrowLeft"]  || g.keys["KeyA"]) g.player.x -= spd;
        if (g.keys["ArrowRight"] || g.keys["KeyD"]) g.player.x += spd;
        if (g.keys["ArrowUp"]    || g.keys["KeyW"]) g.player.y -= spd;
        if (g.keys["ArrowDown"]  || g.keys["KeyS"]) g.player.y += spd;
        g.player.x = Math.max(20, Math.min(W - 20, g.player.x));
        g.player.y = Math.max(20, Math.min(H - 20, g.player.y));
        if (g.player.invincible > 0) g.player.invincible -= dt;

        g.bulletCooldown -= dt;
        const fireCooldown = Math.max(5, 13 - g.level * 0.5);
        if ((g.keys["Space"] || g.keys["KeyZ"]) && g.bulletCooldown <= 0) {
          const bspd = -(10 + g.level * 0.2) * (slow ? 0.5 : 1);
          g.bullets.push({ x: g.player.x, y: g.player.y - 20, vy: bspd, id: Math.random() });
          if (g.level >= 6) {
            g.bullets.push({ x: g.player.x - 14, y: g.player.y - 8, vy: bspd * 0.95, id: Math.random() });
            g.bullets.push({ x: g.player.x + 14, y: g.player.y - 8, vy: bspd * 0.95, id: Math.random() });
          }
          try { playSound('shoot'); } catch (e) {}
          g.bulletCooldown = slow ? fireCooldown * 0.4 : fireCooldown;
        }

        g.spawnTimer += dt;
        if (g.spawnTimer >= g.spawnInterval) {
          g.spawnTimer = 0;
          const count = 1 + Math.floor(g.level / 3);
          for (let i = 0; i < count; i++) g.agents.push(createAgent(g.level));
        }

        g.agentShootTimer -= dt;
        const shootInterval = Math.max(14, 90 - g.level * 5);
        const bulletSpd = 3 + g.level * 0.28;
        if (g.agentShootTimer <= 0 && g.agents.length > 0) {
          const numShooters = Math.min(g.agents.length, 1 + Math.floor(g.level / 4));
          for (let i = 0; i < numShooters; i++) {
            const shooter = g.agents[Math.floor(Math.random() * g.agents.length)];
            const dx = g.player.x - shooter.x, dy = g.player.y - shooter.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            g.agentBullets.push({ x: shooter.x, y: shooter.y, vx: (dx / dist) * bulletSpd, vy: (dy / dist) * bulletSpd, id: Math.random() });
          }
          g.agentShootTimer = slow ? shootInterval * 2 : shootInterval;
        }

        g.bullets = g.bullets.filter(b => b.y > -10);
        g.bullets.forEach(b => { b.y += b.vy * dt; });

        g.agentBullets = g.agentBullets.filter(b => b.x > -20 && b.x < W + 20 && b.y > -20 && b.y < H + 20);
        g.agentBullets.forEach(b => { b.x += b.vx * dt; b.y += b.vy * dt; });

        g.agents.forEach(a => {
          a.zigTimer = (a.zigTimer || 0) + dt;
          const dx = g.player.x - a.x, dy = g.player.y - a.y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const zag = a.zigzag * Math.sin(a.zigTimer * 0.05);
          a.x += ((dx / dist) * a.speed + zag) * dt;
          a.y += (dy / dist) * a.speed * dt;
        });

        g.bullets = g.bullets.filter(b => {
          let hit = false;
          g.agents = g.agents.filter(a => {
            if (!hit && Math.abs(b.x - a.x) < 22 && Math.abs(b.y - a.y) < 22) {
              a.hp--; hit = true;
              if (a.hp <= 0) {
                spawnParticles(a.x, a.y, NG.brightGreen, 18);
                const pts = 10 * g.level;
                g.score += pts; g.levelScore += pts; g.glitch = 5;
                try { playSound('explode'); } catch (e) {}
                if (g.levelScore >= g.scoreForNext) triggerLevelUp(g);
                return false;
              } else { spawnParticles(a.x, a.y, NG.gold, 6); }
            }
            return true;
          });
          return !hit;
        });

        if (g.player.invincible <= 0) {
          g.agentBullets = g.agentBullets.filter(b => {
            if (Math.abs(b.x - g.player.x) < 20 && Math.abs(b.y - g.player.y) < 20) {
              g.player.hp -= 8 + g.level; g.player.invincible = 40;
              spawnParticles(g.player.x, g.player.y, NG.red, 10); g.glitch = 14; try { playSound('hit'); } catch (e) {}
              if (g.player.hp <= 0) { g.state = "dead"; setUi(u => ({ ...u, state: "dead" })); }
              return false;
            }
            return true;
          });
        }

        if (g.player.invincible <= 0) {
          g.agents.forEach(a => {
            if (Math.abs(a.x - g.player.x) < 28 && Math.abs(a.y - g.player.y) < 28) {
              g.player.hp -= 5 + g.level * 0.5; g.player.invincible = 30; g.glitch = 10;
              spawnParticles(g.player.x, g.player.y, NG.orange, 6); try { playSound('hit'); } catch (e) {}
              if (g.player.hp <= 0) { g.state = "dead"; setUi(u => ({ ...u, state: "dead" })); }
            }
          });
        }

        g.particles = g.particles.filter(p => p.life > 0);
        g.particles.forEach(p => { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.92; p.life -= 0.035 * dt; });
        if (g.glitch > 0) g.glitch -= dt;

        setUi({ state: g.state, score: g.score, level: g.level, hp: Math.max(0, Math.floor(g.player.hp)), bt: Math.floor(g.player.bulletTime), glitch: g.glitch > 0, levelUpMsg: g.levelUpTimer > 0 ? g.levelUpMsg : "", scoreForNext: g.scoreForNext, levelScore: g.levelScore });
      }

      // DRAW
      const glitch = g.glitch > 0;
      const gx = glitch ? (Math.random() - 0.5) * 7 : 0;
      const gy = glitch ? (Math.random() - 0.5) * 3 : 0;

      const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      bgGrad.addColorStop(0, "#010f04"); bgGrad.addColorStop(0.5, "#021608"); bgGrad.addColorStop(1, "#000b03");
      ctx.fillStyle = bgGrad; ctx.fillRect(0, 0, W, H);

      drawAnkaraPattern(ctx, g.frame);

      const leftGlow = ctx.createLinearGradient(0, 0, 30, 0);
      leftGlow.addColorStop(0, "rgba(0,135,81,0.18)"); leftGlow.addColorStop(1, "rgba(0,135,81,0)");
      ctx.fillStyle = leftGlow; ctx.fillRect(0, 0, 30, H);
      const rightGlow = ctx.createLinearGradient(W, 0, W - 30, 0);
      rightGlow.addColorStop(0, "rgba(0,135,81,0.18)"); rightGlow.addColorStop(1, "rgba(0,135,81,0)");
      ctx.fillStyle = rightGlow; ctx.fillRect(W - 30, 0, 30, H);

      ctx.font = "13px monospace";
      g.rainDrops.forEach(d => {
        d.chars.forEach((ch, i) => {
          const fy = d.y - i * 16;
          if (fy < -10 || fy > H + 10) return;
          const bright = 1 - i / d.chars.length;
          if (i === 0) ctx.fillStyle = `rgba(210,255,225,${d.opacity})`;
          else if (i < 3) ctx.fillStyle = `rgba(0,${Math.floor(210 * bright)},${Math.floor(80 * bright)},${d.opacity * bright})`;
          else ctx.fillStyle = `rgba(0,${Math.floor(160 * bright)},${Math.floor(55 * bright)},${d.opacity * bright * 0.65})`;
          ctx.fillText(ch, d.x + gx * 0.2, fy + gy * 0.1);
        });
      });

      for (let y = 0; y < H; y += 5) { ctx.fillStyle = "rgba(0,0,0,0.055)"; ctx.fillRect(0, y, W, 2); }

      if (g.state === "title") {
        const pulse = 0.75 + 0.25 * Math.sin(g.frame * 0.045);
        ctx.save();
        ctx.fillStyle = NG.green;  ctx.fillRect(W/2-54, 52, 36, 26);
        ctx.fillStyle = "#ffffff"; ctx.fillRect(W/2-18, 52, 36, 26);
        ctx.fillStyle = NG.green;  ctx.fillRect(W/2+18, 52, 36, 26);
        ctx.textAlign = "center";
        ctx.shadowColor = NG.brightGreen; ctx.shadowBlur = 38;
        ctx.fillStyle = `rgba(0,255,138,${pulse})`; ctx.font = "bold 70px monospace";
        ctx.fillText("NAIJA", W/2, 158);
        ctx.font = "bold 33px monospace"; ctx.fillStyle = NG.gold; ctx.shadowColor = NG.gold;
        ctx.fillText("MATRIX PROTOCOL", W/2, 207);
        ctx.shadowBlur = 0; ctx.fillStyle = "#004d25"; ctx.font = "12px monospace";
        ctx.fillText("---------------------------------------", W/2, 244);
        ctx.fillStyle = NG.lightGreen; ctx.font = "14px monospace";
        ctx.fillText("WASD / ARROWS  ->  MOVE", W/2, 280);
        ctx.fillText("SPACE  ->  SHOOT  |  SHIFT  ->  BULLET TIME", W/2, 306);
        ctx.fillText("SCORE ENOUGH POINTS -> LEVEL UP -> MORE WAHALA!", W/2, 332);
        ctx.fillStyle = "#004d25"; ctx.fillText("---------------------------------------", W/2, 358);
        ctx.fillStyle = `rgba(0,255,138,${pulse})`; ctx.font = "bold 18px monospace";
        ctx.fillText("[ PRESS SPACE - NAIJA NO DEY CARRY LAST! ]", W/2, 412);
        ctx.restore();
        animRef.current = requestAnimationFrame(loop);
        return;
      }

      if (g.state === "playing" || g.state === "dead") {
        ctx.save();
        g.agentBullets.forEach(b => {
          ctx.save(); ctx.shadowColor = NG.orange; ctx.shadowBlur = 10; ctx.fillStyle = NG.orange;
          ctx.beginPath(); ctx.arc(b.x+gx, b.y+gy, 5, 0, Math.PI*2); ctx.fill(); ctx.restore();
        });
        g.bullets.forEach(b => {
          ctx.save(); ctx.shadowColor = NG.gold; ctx.shadowBlur = 14; ctx.fillStyle = NG.gold;
          ctx.fillRect(b.x+gx-2, b.y-10, 4, 16); ctx.restore();
        });
        g.agents.forEach(a => {
          const px = a.x+gx, py = a.y+gy;
          ctx.save(); ctx.shadowColor = NG.red; ctx.shadowBlur = 18;
          ctx.fillStyle = "#1a0000"; ctx.strokeStyle = NG.red; ctx.lineWidth = 2;
          ctx.fillRect(px-16, py-16, 32, 32); ctx.strokeRect(px-16, py-16, 32, 32);
          ctx.fillStyle = NG.orange; ctx.font = "bold 18px monospace"; ctx.textAlign = "center";
          ctx.fillText("X", px, py+7);
          if (a.maxHp > 1) {
            ctx.fillStyle = "#2a0000"; ctx.fillRect(px-16, py-24, 32, 5);
            ctx.fillStyle = NG.red; ctx.fillRect(px-16, py-24, (32*a.hp)/a.maxHp, 5);
          }
          ctx.restore();
        });
        g.particles.forEach(p => {
          ctx.save(); ctx.globalAlpha = p.life; ctx.shadowColor = p.color; ctx.shadowBlur = 8;
          ctx.fillStyle = p.color; ctx.font = "11px monospace"; ctx.textAlign = "center";
          ctx.fillText(p.char, p.x+gx, p.y+gy); ctx.restore();
        });

        const px = g.player.x+gx, py = g.player.y+gy;
        const blink = g.player.invincible > 0 && Math.floor(g.frame/4) % 2 === 0;
        if (!blink) {
          ctx.save();
          const pc = slow ? "#00eeff" : NG.brightGreen;
          ctx.shadowColor = pc; ctx.shadowBlur = slow ? 32 : 20;
          ctx.fillStyle = slow ? "rgba(0,22,36,0.92)" : "rgba(0,18,7,0.92)";
          ctx.strokeStyle = pc; ctx.lineWidth = 2.5;
          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const ang = (Math.PI/3)*i - Math.PI/6;
            const fx = px+18*Math.cos(ang), fy = py+18*Math.sin(ang);
            i === 0 ? ctx.moveTo(fx,fy) : ctx.lineTo(fx,fy);
          }
          ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = pc; ctx.font = "bold 18px monospace"; ctx.textAlign = "center";
          ctx.fillText("N", px, py+6);
          if (slow) {
            ctx.globalAlpha = 0.22 + 0.1*Math.sin(g.frame*0.25);
            ctx.strokeStyle = "#00eeff"; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.arc(px, py, 50+Math.sin(g.frame*0.2)*6, 0, Math.PI*2); ctx.stroke();
          }
          ctx.restore();
        }
        if (slow) {
          ctx.fillStyle = "rgba(0,14,22,0.17)"; ctx.fillRect(0,0,W,H);
          ctx.save(); ctx.font = "11px monospace"; ctx.fillStyle = "rgba(0,175,255,0.28)";
          ctx.textAlign = "left"; ctx.fillText("// BULLET TIME - E DON SLOW!", 10, H-12); ctx.restore();
        }
        ctx.restore();

        if (g.levelUpTimer > 0) {
          const t = g.levelUpTimer / 180;
          const alpha = t < 0.18 ? t/0.18 : t > 0.82 ? (1-t)/0.18 : 1;
          const scale = 1 + 0.06 * Math.sin(g.frame * 0.18);
          ctx.save(); ctx.globalAlpha = alpha * 0.95;
          ctx.fillStyle = "rgba(1,12,4,0.9)"; ctx.strokeStyle = NG.gold; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.roundRect(W/2-285, H/2-75, 570, 150, 14); ctx.fill(); ctx.stroke();
          ctx.fillStyle = NG.green;
          ctx.fillRect(W/2-285, H/2-75, 570, 9); ctx.fillRect(W/2-285, H/2+66, 570, 9);
          ctx.textAlign = "center";
          ctx.shadowColor = NG.gold; ctx.shadowBlur = 35; ctx.fillStyle = NG.gold;
          ctx.font = `bold ${Math.floor(34*scale)}px monospace`;
          ctx.fillText(`LEVEL ${g.level} UNLOCKED!`, W/2, H/2-10);
          ctx.shadowColor = NG.brightGreen; ctx.shadowBlur = 20; ctx.fillStyle = NG.brightGreen;
          ctx.font = `bold ${Math.floor(19*scale)}px monospace`;
          ctx.fillText(g.levelUpMsg, W/2, H/2+28);
          ctx.shadowBlur = 0; ctx.fillStyle = "rgba(0,200,110,0.6)"; ctx.font = "11px monospace";
          ctx.fillText(`NEXT LEVEL IN ${g.scoreForNext} PTS  |  +15 HP RESTORED`, W/2, H/2+56);
          ctx.restore();
        }
      }

      if (g.state === "dead") {
        const pulse = 0.6 + 0.4 * Math.sin(g.frame * 0.07);
        ctx.save(); ctx.fillStyle = "rgba(0,0,0,0.72)"; ctx.fillRect(0,0,W,H);
        ctx.textAlign = "center";
        ctx.fillStyle = "rgba(0,135,81,0.2)"; ctx.fillRect(0,0,W,65); ctx.fillRect(0,H-65,W,65);
        ctx.shadowColor = NG.red; ctx.shadowBlur = 45;
        ctx.fillStyle = `rgba(192,57,43,${pulse})`; ctx.font = "bold 56px monospace";
        ctx.fillText("GAME OVER O!", W/2, 200);
        ctx.shadowBlur = 0; ctx.fillStyle = NG.gold; ctx.font = "21px monospace";
        ctx.fillText(`SCORE: ${g.score}   |   LEVEL REACHED: ${g.level}`, W/2, 268);
        ctx.fillStyle = NG.lightGreen; ctx.font = "15px monospace";
        ctx.fillText("You tried, but the Matrix no gree for you!", W/2, 310);
        ctx.fillStyle = `rgba(0,255,138,${pulse})`; ctx.font = "bold 17px monospace";
        ctx.fillText("[ PRESS SPACE TO TRY AGAIN - NAIJA STRONG! ]", W/2, 388);
        ctx.restore();
      }

      animRef.current = requestAnimationFrame(loop);
    };
    animRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animRef.current);
  }, [spawnParticles, triggerLevelUp]);

  const hpPct = Math.max(0, ui.hp);
  const hpColor = hpPct > 55 ? NG.lightGreen : hpPct > 25 ? NG.gold : NG.red;
  const progressPct = Math.min(100, Math.floor((ui.levelScore / Math.max(1, ui.scoreForNext)) * 100));

  return (
    <div style={{ background: "#010f04", minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", fontFamily: "monospace", userSelect: "none" }}>
      <div style={{ width: W, display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 14px", background: "rgba(0,28,10,0.97)", border: "2px solid #004d25", borderBottom: "none", boxSizing: "border-box" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 18 }}>🇳🇬</span>
          <span style={{ color: "#005522", fontSize: 11, letterSpacing: 2 }}>NAIJA MATRIX PROTOCOL</span>
        </div>
        {ui.state === "playing" && (
          <div style={{ display: "flex", gap: 22, alignItems: "center" }}>
            <span style={{ color: "#004d25", fontSize: 11 }}>LVL <span style={{ color: NG.brightGreen, fontSize: 16, fontWeight: "bold" }}>{ui.level}</span></span>
            <span style={{ color: "#004d25", fontSize: 11 }}>SCORE <span style={{ color: NG.gold, fontSize: 14 }}>{ui.score}</span></span>
          </div>
        )}
      </div>
      <div style={{ position: "relative", border: "2px solid #004d25", boxShadow: "0 0 55px rgba(0,135,81,0.22)", filter: ui.glitch ? "hue-rotate(14deg) contrast(1.13)" : "none", transition: "filter 0.05s" }}>
        <canvas ref={canvasRef} width={W} height={H} style={{ display: "block" }} />
      </div>
      <div style={{ width: W, display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 14px", background: "rgba(0,28,10,0.97)", border: "2px solid #004d25", borderTop: "none", boxSizing: "border-box", gap: 12 }}>
        {ui.state === "playing" ? (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 165 }}>
              <span style={{ color: "#004d25", fontSize: 10 }}>HP</span>
              <div style={{ flex: 1, height: 8, background: "#031206", border: "1px solid #002d14" }}>
                <div style={{ width: `${hpPct}%`, height: "100%", background: hpColor, transition: "width 0.12s", boxShadow: `0 0 8px ${hpColor}` }} />
              </div>
              <span style={{ color: hpColor, fontSize: 11, minWidth: 26 }}>{hpPct}</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 7, flex: 1 }}>
              <span style={{ color: "#004d25", fontSize: 10, whiteSpace: "nowrap" }}>NEXT LVL</span>
              <div style={{ flex: 1, height: 8, background: "#031206", border: "1px solid #002d14" }}>
                <div style={{ width: `${progressPct}%`, height: "100%", background: NG.gold, transition: "width 0.2s", boxShadow: `0 0 8px ${NG.gold}` }} />
              </div>
              <span style={{ color: NG.gold, fontSize: 10, minWidth: 34 }}>{progressPct}%</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 165 }}>
              <span style={{ color: "#002f33", fontSize: 10, whiteSpace: "nowrap" }}>SLOW MO</span>
              <div style={{ flex: 1, height: 8, background: "#031206", border: "1px solid #001a1a" }}>
                <div style={{ width: `${ui.bt}%`, height: "100%", background: "#00ccff", transition: "width 0.12s", boxShadow: "0 0 6px #00ccff" }} />
              </div>
              <span style={{ color: "#00ccff", fontSize: 10, minWidth: 26 }}>{ui.bt}%</span>
            </div>
          </>
        ) : (
          <div style={{ color: "#004d25", fontSize: 11, letterSpacing: 2, width: "100%", textAlign: "center" }}>
            {ui.state === "title" ? "🇳🇬  NAIJA MATRIX — PRESS SPACE TO BEGIN  🇳🇬" : `FINAL SCORE: ${ui.score}  |  LEVEL REACHED: ${ui.level}`}
          </div>
        )}
      </div>
    </div>
  );
}