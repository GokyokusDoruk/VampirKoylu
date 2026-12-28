// Ölenler için eski usul yılan oyunu (duvara veya kendine çarpınca biter).
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "./i18n/index.tsx";

const N = 18;
const TICK_MS = 104; // 130 ms idi: %25 daha hızlı (130 / 1,25)
type Dir = "U" | "D" | "L" | "R";
type Cell = [number, number];
const DELTA: Record<Dir, Cell> = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
const OPP: Record<Dir, Dir> = { U: "D", D: "U", L: "R", R: "L" };

interface Game {
  body: Cell[];
  dir: Dir;
  food: Cell;
  score: number;
  over: boolean;
}

function newFood(body: Cell[]): Cell {
  for (;;) {
    const c: Cell = [Math.floor(Math.random() * N), Math.floor(Math.random() * N)];
    if (!body.some(([x, y]) => x === c[0] && y === c[1])) return c;
  }
}

function fresh(): Game {
  const body: Cell[] = [[9, 9], [8, 9], [7, 9]];
  return { body, dir: "R", food: newFood(body), score: 0, over: false };
}

interface Props {
  best: { name: string; score: number } | null;
  onScore: (score: number) => unknown;
  onClose: () => void;
}

export function Snake({ best, onScore, onClose }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game>(fresh());
  const queued = useRef<Dir | null>(null);
  const [running, setRunning] = useState(false);
  const [score, setScore] = useState(0);
  const [over, setOver] = useState(false);
  const [size, setSize] = useState(() => fit());

  useEffect(() => {
    const on = () => setSize(fit());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);

  const turn = useCallback((d: Dir) => {
    const g = game.current;
    const last = queued.current ?? g.dir;
    if (d !== OPP[last]) queued.current = d;
  }, []);

  const draw = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    const cell = c.width / N;
    ctx.fillStyle = "#0b0710";
    ctx.fillRect(0, 0, c.width, c.height);
    const g = game.current;
    ctx.fillStyle = "#e0384f";
    ctx.beginPath();
    ctx.arc((g.food[0] + 0.5) * cell, (g.food[1] + 0.5) * cell, cell * 0.38, 0, Math.PI * 2);
    ctx.fill();
    g.body.forEach(([x, y], i) => {
      ctx.fillStyle = i === 0 ? "#9be28f" : "#6fbf73";
      ctx.fillRect(x * cell + 1, y * cell + 1, cell - 2, cell - 2);
    });
  }, []);

  useEffect(draw, [draw, size, running, over]);

  const start = () => {
    game.current = fresh();
    queued.current = null;
    setScore(0);
    setOver(false);
    setRunning(true);
  };

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const g = game.current;
      if (queued.current) g.dir = queued.current;
      queued.current = null;
      const [dx, dy] = DELTA[g.dir];
      const head: Cell = [g.body[0]![0] + dx, g.body[0]![1] + dy];
      const eating = head[0] === g.food[0] && head[1] === g.food[1];
      const body = eating ? g.body : g.body.slice(0, -1);
      const hit = head[0] < 0 || head[1] < 0 || head[0] >= N || head[1] >= N || body.some(([x, y]) => x === head[0] && y === head[1]);
      if (hit) {
        g.over = true;
        setRunning(false);
        setOver(true);
        onScore(g.score);
        draw();
        return;
      }
      g.body = [head, ...body];
      if (eating) {
        g.score += 1;
        g.food = newFood(g.body);
        setScore(g.score);
      }
      draw();
    }, TICK_MS);
    return () => clearInterval(id);
  }, [running, draw, onScore]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const m: Record<string, Dir> = { ArrowUp: "U", ArrowDown: "D", ArrowLeft: "L", ArrowRight: "R", w: "U", s: "D", a: "L", d: "R" };
      const d = m[e.key];
      if (d) {
        e.preventDefault();
        turn(d);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [turn]);

  // Kaydırarak yön ver.
  const touch = useRef<{ x: number; y: number } | null>(null);
  const swipe = {
    onPointerDown: (e: React.PointerEvent) => {
      e.stopPropagation();
      touch.current = { x: e.clientX, y: e.clientY };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const t = touch.current;
      if (!t) return;
      const dx = e.clientX - t.x;
      const dy = e.clientY - t.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return;
      turn(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "R" : "L") : dy > 0 ? "D" : "U");
      touch.current = { x: e.clientX, y: e.clientY };
    },
    onPointerUp: () => (touch.current = null),
    onPointerCancel: () => (touch.current = null),
  };

  return (
    <div className="snake" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
      <div className="snake-head">
        <b>{t("🐍 Yılan")}</b>
        <span>{t("Skor: {n}", { n: score })}</span>
        <button className="btn small-btn" onClick={onClose}>{t("Kapat")}</button>
      </div>
      <p className="muted snake-best">
        {best ? t("En yüksek: {name} — {score}", { name: best.name, score: best.score }) : t("Henüz skor yok")}
      </p>
      <div className="snake-body">
        <div className="snake-board" style={{ width: size, height: size }}>
          <canvas ref={canvas} width={N * 20} height={N * 20} style={{ width: size, height: size }} {...swipe} />
          {!running && (
            <div className="snake-overlay">
              {over && <p>{t("Oyun bitti — {n} puan", { n: score })}</p>}
              <button className="btn primary big" onClick={start}>{over ? t("Tekrar") : t("Başla")}</button>
            </div>
          )}
        </div>
        <div className="snake-pad" aria-label={t("Yön tuşları")}>
          <button className="btn" onClick={() => turn("U")} aria-label={t("Yukarı")}>▲</button>
          <div>
            <button className="btn" onClick={() => turn("L")} aria-label={t("Sol")}>◀</button>
            <button className="btn" onClick={() => turn("D")} aria-label={t("Aşağı")}>▼</button>
            <button className="btn" onClick={() => turn("R")} aria-label={t("Sağ")}>▶</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Ekrana sığan kare kenarı (dikeyde genişliğe, yatayda yüksekliğe göre). */
function fit(): number {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const land = w > h;
  return Math.max(140, Math.floor(land ? Math.min(h - 90, w - 260, 340) : Math.min(w - 32, h - 330, 360)));
}
