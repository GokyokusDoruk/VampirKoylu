// Sunucu ve motor oyuncuya Türkçe yazı gönderir; web bunu sözlükten İngilizceye çevirir.
// Yeni eklenen bir hata yazısının İngilizcesi unutulursa bu test düşer.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MAX_PLAYERS, MIN_PLAYERS, NARRATION_TEXT, NARRATION_TEXT_EN, ROLE_SET_ERROR_TEXT } from "@vk/engine";
import { expect, it } from "vitest";
import { EN } from "../../web/src/i18n/en.ts";
import { MAX_NAME_LENGTH } from "./room.ts";

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const TEXT = String.raw`("(?:[^"\\]|\\.)*"|\`[^\`]*\`)`;

function messages(path, pattern) {
  const found = [...read(path).matchAll(new RegExp(pattern.replace("TEXT", () => TEXT), "g"))].map((m) =>
    m[1].slice(1, -1).replace("${MAX_NAME_LENGTH}", MAX_NAME_LENGTH).replace("${MAX_PLAYERS}", MAX_PLAYERS).replace("${MIN_PLAYERS}", MIN_PLAYERS),
  );
  expect(found.length, `${path}: ${pattern}`).toBeGreaterThan(0);
  return found;
}

it("oyuncuya giden her yazının İngilizcesi var", () => {
  const all = [
    ...messages("./index.ts", "message: TEXT"),
    ...messages("./room.ts", String.raw`fail\("\w+", TEXT\)`),
    ...messages("./roomDO.ts", "message: TEXT"),
    ...messages("./roomDO.ts", String.raw`CLOSED_REASON = TEXT`),
    ...messages("./roomDO.ts", String.raw`CLOSE_\w+, TEXT`),
    ...messages("./roomDO.ts", String.raw`sendError\(ws, "\w+", TEXT\)`),
    ...messages("../../../packages/engine/src/game.ts", String.raw`GameError\(TEXT\)`).filter((m) => !m.includes("${")),
    ...messages("../../web/src/api.ts", String.raw`Error\((?:data[^:]*: )?TEXT\)`),
    ...messages("../../web/src/api.ts", String.raw`data\.message : TEXT`),
    ...messages("../../web/src/avatar.ts", String.raw`Error\(TEXT\)`),
    ...messages("../../web/src/useRoom.ts", String.raw`e\.reason \|\| TEXT`),
    ...Object.values(ROLE_SET_ERROR_TEXT),
  ];
  expect(all.filter((m) => !(m in EN))).toEqual([]);
});

it("çevirilerdeki {yer tutucular} Türkçesiyle aynı", () => {
  const slots = (s) => [...new Set(s.match(/\{\w+\}/g) ?? [])].filter((x) => x !== "{br}").sort();
  expect(Object.entries(EN).filter(([tr, en]) => slots(tr).join() !== slots(en).join())).toEqual([]);
});

it("her anonsun İngilizcesi var ve Türkçe harf kalmamış", () => {
  expect(Object.keys(NARRATION_TEXT_EN).sort()).toEqual(Object.keys(NARRATION_TEXT).sort());
  expect([...Object.values(NARRATION_TEXT_EN), ...Object.values(EN)].filter((s) => /[çğışÇĞİŞ]/.test(s))).toEqual([]);
});
