// Yerel deneme: node scripts/test-bots.mjs <oda kodu> — odaya 3 bot katar; rol onayı ve gece seçimlerini kendileri yapar.
const code = process.argv[2]; const B = "http://localhost:8787";
const voted = {};
for (const name of ["Ece", "Can", "İpek"]) {
  const r = await fetch(`${B}/api/rooms/${code}/join`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) }).then((r) => r.json());
  const w = new WebSocket(`ws://localhost:8787/ws/${code}`);
  w.onopen = () => w.send(JSON.stringify({ t: "RESUME", token: r.token }));
  w.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === "ERROR") console.log(name, "ERROR", m.message);
    if (m.t !== "SNAPSHOT" || !m.view.game) return;
    const ph = m.view.game.phase;
    if (ph.kind === "SETUP" && ph.step === "LOOK_ROLE" && !ph.acknowledged) { console.log(name, "rol:", m.view.game.me.role); w.send(JSON.stringify({ t: "GAME", action: { type: "ACK_ROLE" } })); }
    if (ph.kind === "NIGHT" && ph.myTurn && !ph.myTurn.myPick) {
      const target = ph.myTurn.options[0]; console.log(name, ph.turn, "→ seçiyor", target?.slice(0, 6));
      w.send(JSON.stringify({ t: "GAME", action: { type: "NIGHT_PICK", target } }));
    }
    if (ph.kind === "DAY" && ph.stage === "OPEN" && ph.canVote && !voted[name]) {
      voted[name] = true;
      const others = m.view.players.filter((p) => p.alive && p.id !== m.view.me.id);
      const target = others[Math.floor(Math.random() * others.length)];
      console.log(name, "oy →", target.name);
      setTimeout(() => w.send(JSON.stringify({ t: "GAME", action: { type: "DAY_VOTE", target: target.id } })), 3000);
    }
    if (ph.kind !== "DAY") voted[name] = false;
    if (ph.kind === "NIGHT" && ph.myTurn?.result) console.log(name, "sonuç", JSON.stringify(ph.myTurn.result));
  };
}
setTimeout(() => process.exit(0), 10 * 60_000);
