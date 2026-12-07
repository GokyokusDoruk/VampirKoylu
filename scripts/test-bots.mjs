// Yerel deneme: node scripts/test-bots.mjs <oda kodu> [bot sayısı 1-7] [--enisteyi-as]
// Botlar rol onayı, gece seçimi, gündüz oyu ve Enişte intikamını kendileri yapar.
const code = process.argv[2]; const B = "http://localhost:8787";
const voted = {};
const roles = {}; // botlar aynı süreçte: test için birbirinin rolünü bilir
// --enisteyi-as: botlar varsa Küçük Enişte botuna oy verir (intikam ekranını denemek için).
const lynchEniste = process.argv.includes("--enisteyi-as");
const count = Number(process.argv.find((a) => /^\d$/.test(a)) ?? 3);
for (const name of ["Ece", "Can", "İpek", "Mert", "Selin", "Deniz", "Zeynep"].slice(0, count)) {
  const r = await fetch(`${B}/api/rooms/${code}/join`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) }).then((r) => r.json());
  const w = new WebSocket(`ws://localhost:8787/ws/${code}`);
  w.onopen = () => w.send(JSON.stringify({ t: "RESUME", token: r.token }));
  w.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === "ERROR") console.log(name, "ERROR", m.message);
    if (m.t !== "SNAPSHOT" || !m.view.game) return;
    const ph = m.view.game.phase;
    if (ph.kind === "SETUP" && ph.step === "LOOK_ROLE" && !ph.acknowledged) { roles[name] = { role: m.view.game.me.role, id: m.view.me.id }; console.log(name, "rol:", m.view.game.me.role); w.send(JSON.stringify({ t: "GAME", action: { type: "ACK_ROLE" } })); }
    if (ph.kind === "SETUP" && ph.reveal && !ph.acknowledged) w.send(JSON.stringify({ t: "GAME", action: { type: "ACK_ROLE" } }));
    if ((ph.kind === "NIGHT" || (ph.kind === "NIGHT_CHAOS" && ph.stage === "ACT")) && ph.myTurn && (ph.kind === "NIGHT_CHAOS" || ph.myTurn.needsConfirm) && ph.myTurn.myPick && !ph.myTurn.confirmed) {
      setTimeout(() => w.send(JSON.stringify({ t: "GAME", action: { type: "NIGHT_CONFIRM" } })), 1500);
    }
    if ((ph.kind === "NIGHT" || (ph.kind === "NIGHT_CHAOS" && ph.stage === "ACT")) && ph.myTurn && !ph.myTurn.myPick) {
      const target = ph.myTurn.options[0]; console.log(name, ph.turn, "→ seçiyor", target?.slice(0, 6));
      w.send(JSON.stringify({ t: "GAME", action: { type: "NIGHT_PICK", target } }));
    }
    if (ph.kind === "DAY" && ph.stage === "OPEN" && ph.canVote && !voted[name]) {
      voted[name] = true;
      const others = m.view.players.filter((p) => p.alive && p.id !== m.view.me.id);
      const eniste = Object.values(roles).find((r) => r.role === "KUCUK_ENISTE" && r.id !== m.view.me.id);
      const target = (lynchEniste && eniste && others.find((p) => p.id === eniste.id)) || others[Math.floor(Math.random() * others.length)];
      console.log(name, "oy →", target.name);
      setTimeout(() => w.send(JSON.stringify({ t: "GAME", action: { type: "DAY_VOTE", target: target.id } })), 3000);
    }
    if (ph.kind !== "DAY") voted[name] = false;
    if (ph.kind === "DEATH_CHAIN" && ph.revenge?.amEniste && !voted[name + "r"]) {
      voted[name + "r"] = true;
      const target = ph.revenge.options[0];
      console.log(name, "intikam →", target.slice(0, 6));
      setTimeout(() => w.send(JSON.stringify({ t: "GAME", action: { type: "REVENGE_PICK", target } })), 6000);
    }
    if ((ph.kind === "NIGHT" || ph.kind === "NIGHT_CHAOS") && ph.myTurn?.result) console.log(name, "sonuç", JSON.stringify(ph.myTurn.result));
  };
}
setTimeout(() => process.exit(0), 10 * 60_000);
