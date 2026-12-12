import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { open, seal, change } from "../src/vault.ts";
import { tick, user, local, acknowledge } from "../src/model.ts";
import { handle } from "../src/dialog.ts";
import worker from "../src/index.ts";
const key = btoa("a".repeat(32)),
  ids = ["12", "34"];
const now = Date.parse("2026-12-14T08:00Z");
function database() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync("schema.sql", "utf8"));
  return {
    sql,
    prepare(q) {
      const stmt = sql.prepare(q);
      return {
        first: () => stmt.get(),
        bind: (...args) => ({ run: () => ({ meta: stmt.run(...args) }) }),
      };
    },
  };
}
function setup(mode = "2") {
  const s = { "12": user(), "34": user() };
  let i = 0;
  const call = (t = "", a = "", who = "12") =>
    handle(s, ids, who, ++i, t, a, now);
  call("", "add");
  for (const v of ["Secret", "09:00, 13:15", "135", "2026-12-14", "3", mode])
    call(v);
  call("", "save");
  return { s, call, u: s["12"] };
}
test("vault authenticates ciphertext, key and version", async () => {
  const x = await seal(key, 1, "Secret");
  assert.notEqual(x, await seal(key, 1, "Secret"));
  assert.equal(await open(key, 1, x), "Secret");
  await assert.rejects(open(key, 2, x));
  await assert.rejects(open(btoa("b".repeat(32)), 1, x));
  await assert.rejects(
    open(key, 1, x.slice(0, 17) + (x[17] === "A" ? "B" : "A") + x.slice(18)),
  );
});
test("concurrent D1 writes retry without lost updates", async () => {
  const db = database();
  await Promise.all(
    ids.map((id) =>
      change(db, key, (s) => {
        s[id] = "Secret";
      }),
    ),
  );
  assert.deepEqual(await change(db, key, (s) => s), {
    "12": "Secret",
    "34": "Secret",
  });
  assert.ok(
    !db.sql
      .prepare("select payload from vault")
      .get()
      .payload.includes("Secret"),
  );
});
test("weekday, multiple times, inclusive expiry and duplicates", () => {
  const { s } = setup();
  assert.equal(tick(s, ids, now).length, 1);
  assert.equal(tick(s, ids, now).length, 0);
  assert.equal(tick(s, ids, now + 255 * 60000).length, 1);
  assert.equal(tick(s, ids, now + 86400000).length, 0);
  assert.equal(tick(s, ids, now + 2 * 86400000).length, 1);
  assert.equal(tick(s, ids, now + 4 * 86400000).length, 0);
});
test("followup, snooze, cross-user denial and confirmation", () => {
  const { s, u, call } = setup();
  assert.ok(!tick(s, ids, now)[0].text.includes("Secret"));
  const e = u.events[0];
  call("", "ok:" + e.id, "34");
  call("", "delete:" + e.med, "34");
  assert.equal(u.meds.length, 1);
  assert.equal(tick(s, ids, now + 540000).length, 0);
  assert.equal(tick(s, ids, now + 600000).length, 1);
  handle(s, ids, "12", 90, "", "later:" + e.id + ":2", now + 600000);
  assert.equal(tick(s, ids, now + 7800000).length, 1);
  call("", "ok:" + e.id);
  call("", "skip:" + e.id);
  assert.equal(e.status, "Принято");
});
test("simple and tracking have no automatic follow-up", () => {
  for (const mode of ["0", "1"]) {
    const { s } = setup(mode);
    s["12"].quiet = false;
    assert.equal(tick(s, ids, now)[0].buttons.length, +mode);
    assert.deepEqual(tick(s, ids, now + 600000), []);
  }
});
test("letters require consent and replace one greeting", () => {
  const { s, call } = setup();
  const f = s["34"];
  f.morning = "10:00";
  call("", "letter:next");
  call("Hi");
  assert.equal(f.queue.length, 0);
  call("", "consent", "34");
  call("", "letter:next");
  call("Hi");
  assert.match(tick(s, ids, now + 3600000)[0].text, /Hi/);
  assert.equal(tick(s, ids, now + 3600000).length, 0);
});
test("Vienna fall-back only sends once", () => {
  const { s, u } = setup("0");
  Object.assign(u.meds[0], {
    activeFrom: 0,
    days: "7",
    start: "2026-10-25",
    end: "",
    times: ["02:30"],
  });
  const t = Date.parse("2026-10-25T00:30Z");
  assert.deepEqual(local(t, u.zone), local(t + 3600000, u.zone));
  assert.equal(tick(s, ids, t).length, 1);
  assert.equal(tick(s, ids, t + 3600000).length, 0);
});
test("webhook rejects missing secret, groups, strangers and mismatched chat", async () => {
  const env = {
    USER_IDS: ids.join(","),
    DB: database(),
    WEBHOOK_SECRET: "secret",
    DATA_KEY: key,
  };
  for (const [type, from, id, secret] of [
    ["private", 12, 12, ""],
    ["group", 12, 12, "secret"],
    ["private", 55, 55, "secret"],
    ["private", 12, 34, "secret"],
  ]) {
    const req = new Request("https://test/telegram", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": secret },
      body: JSON.stringify({
        update_id: 5,
        message: { chat: { type, id }, from: { id: from }, text: "/start" },
      }),
    });
    assert.equal((await worker.fetch(req, env)).status, secret ? 200 : 403);
  }
  assert.equal(env.DB.sql.prepare("select * from vault").get(), undefined);
});
test("late cron catches up within four minutes only", () => {
  const { s } = setup();
  assert.equal(tick(s, ids, now + 240000).length, 1);
  assert.equal(tick(s, ids, now + 240000).length, 0);
  assert.equal(tick(setup().s, ids, now + 300000).length, 0);
});
test("Telegram receives action codes on tracked GIFs, text fallback and snooze buttons", async (t) => {
  const env = {
    USER_IDS: ids.join(","),
    DB: database(),
    DATA_KEY: key,
    TELEGRAM_BOT_TOKEN: "mock",
  };
  const { s } = setup();
  s["12"].quiet = false;
  await change(env.DB, key, (data) => Object.assign(data, s));
  let clock = now;
  t.mock.method(Date, "now", () => clock);
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    requests.push(
      JSON.parse(opts.body)
        .reply_markup.inline_keyboard.flat()
        .map((b) => b.callback_data),
    );
    return new Response(JSON.stringify({ result: { message_id: 4 } }), {
      status: url.endsWith("sendAnimation") ? 400 : 200,
    });
  });
  await worker.scheduled({}, env);
  const id = await change(env.DB, key, (data) => data["12"].events[0].id);
  clock += 600000;
  await worker.scheduled({}, env);
  const actions = ["ok:" + id, "skip:" + id];
  assert.deepEqual(requests, [
    actions,
    actions,
    [
      ...actions,
      ...[1, 2, 5].map((h) => "later:" + id + ":" + h),
      "custom:" + id,
    ],
  ]);
});
test("course preview normalizes times, validates input and accepts weekday taps", () => {
  const { u, call } = setup();
  call("", "add");
  call("Demo");
  for (const v of ["24:00", "10:75", "9,,10", "9:5"])
    assert.match(call(v)[0].text, /⚠️/);
  call(" 19.30, 0:05,  9, 09:00; 8:30 ");
  assert.deepEqual(u.draft.times, ["00:05", "08:30", "09:00", "19:30"]);
  call("", "toggle:5");
  call("", "toggle:2");
  call("", "done");
  call("", "choose:start:2026-12-14");
  call("", "choose:duration:7");
  call("", "choose:mode:1");
  assert.equal(u.meds.length, 1);
  call("", "save");
  assert.equal(u.meds[1].days, "25");
  assert.equal(u.meds[1].end, "2026-12-20");
});
test("editing only time retains name, ID, pause and history; cancel discards changes", () => {
  const { u, call, s } = setup();
  tick(s, ids, now);
  const id = u.meds[0].id;
  call("", "pause:" + id);
  const original = structuredClone(u.meds[0]);
  call("", "edit:" + id);
  call("", "field:name");
  call("", "keep");
  call("", "field:times");
  call("8:15");
  assert.deepEqual(u.meds[0], original);
  call("", "save");
  assert.deepEqual(u.meds[0], { ...original, times: ["08:15"] });
  assert.equal(u.events[0].med, id);
  call("", "edit:" + id);
  call("", "field:name");
  call("Changed");
  call("", "menu");
  assert.equal(u.meds[0].name, "Secret");
});
test("Telegram edits the same panel for buttons and typed replies and recovers after deletion", async (t) => {
  const env = {
    USER_IDS: ids.join(","),
    DB: database(),
    DATA_KEY: key,
    TELEGRAM_BOT_TOKEN: "mock",
    WEBHOOK_SECRET: "test",
  };
  const calls = [];
  let missing = false,
    seq = 0,
    panel = 40;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const method = url.split("/").pop();
    if (method === "setMyCommands") return Response.json({ ok: true });
    if (method === "answerCallbackQuery") return Response.json({});
    calls.push([method, JSON.parse(opts.body).message_id]);
    if (method === "sendMessage")
      return Response.json({ result: { message_id: ++panel } });
    if (method === "deleteMessage") return Response.json({ ok: true });
    if (missing)
      return Response.json(
        { description: "message to edit not found" },
        { status: 400 },
      );
    return Response.json({ ok: true });
  });
  async function submit(text, data) {
    const message = {
      from: { id: 12 },
      chat: { id: 12, type: "private" },
      text,
      message_id: data ? panel : 100 + seq,
    };
    const update = data
      ? { callback_query: { id: "q", from: message.from, message, data } }
      : { message };
    await worker.fetch(
      new Request("https://test/telegram", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "test" },
        body: JSON.stringify({ ...update, update_id: ++seq }),
      }),
      env,
    );
  }
  await submit("/start");
  await submit("", "add");
  await submit("Demo");
  await submit("25:10");
  missing = true;
  await submit("9:30");
  missing = false;
  await submit("", "toggle:2");
  await submit("/menu");
  assert.deepEqual(calls, [
    ["sendMessage", undefined],
    ["editMessageText", 41],
    ["editMessageText", 41],
    ["deleteMessage", 102],
    ["editMessageText", 41],
    ["deleteMessage", 103],
    ["editMessageText", 41],
    ["sendMessage", undefined],
    ["deleteMessage", 104],
    ["editMessageText", 42],
    ["sendMessage", undefined],
  ]);
});
test("timezone stays in settings and out of course navigation", () => {
  const { call, u } = setup();
  u.zone = "Asia/Tokyo";
  for (const action of [
    "menu",
    "list",
    "edit:" + u.meds[0].id,
    "field:times",
    "keep",
    "save",
    "morning",
  ]) {
    assert.doesNotMatch(call("", action)[0].text, /Asia\/Tokyo/);
  }
  assert.match(call("", "settings")[0].text, /Asia\/Tokyo/);
});
test("simultaneous reminders share one GIF but track each course independently", () => {
  const { s, u, call } = setup();
  u.meds.push(
    { ...u.meds[0], name: "Second", id: "second" },
    { ...u.meds[0], name: "Third", id: "third", mode: 0 },
  );
  call("/names");
  const notes = tick(s, ids, now);
  assert.equal(notes.length, 1);
  assert.ok(notes[0].gif);
  assert.match(notes[0].text, /Secret.*Second.*Third/s);
  assert.equal(notes[0].buttons.length, 2);
  call("", notes[0].buttons[0][0].split("|")[1]);
  assert.deepEqual(
    u.events.map((e) => e.status),
    ["Принято", "Без отметки", "Без отслеживания"],
  );
  call("/hide");
  const [follow] = tick(s, ids, now + 600000);
  assert.ok(!JSON.stringify(follow).includes("Second"));
  assert.ok(
    follow.buttons.flat().includes("2. 👁 Название|reveal:" + u.events[1].id),
  );
  assert.equal(tick(s, ids, now + 600000).length, 0);
});
test("slash commands respect ownership and do not become form input", () => {
  const { call, u } = setup();
  assert.match(call("/today")[0].text, /09:00 · Secret/);
  assert.doesNotMatch(call("/today", "", "34")[0].text, /Secret/);
  call("/add");
  call("/unknown");
  assert.equal(u.step, "name");
  call("/cancel");
  assert.equal(u.step, "");
  assert.ok(
    call("/meds")[0]
      .buttons.flat()
      .some((b) => b.includes("Secret")),
  );
});
test("hidden names only appear in the owner's callback popup", async (t) => {
  const env = {
    USER_IDS: ids.join(","),
    DB: database(),
    DATA_KEY: key,
    TELEGRAM_BOT_TOKEN: "mock",
    WEBHOOK_SECRET: "test",
  };
  const { s, u } = setup();
  const [note] = tick(s, ids, now);
  assert.ok(!JSON.stringify(note).includes("Secret"));
  const data = note.buttons[0][0].split("|")[1];
  await change(env.DB, key, (state) => Object.assign(state, s));
  const answers = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    answers.push(JSON.parse(opts.body));
    return Response.json({ ok: true });
  });
  for (const id of [12, 34]) {
    await worker.fetch(
      new Request("https://test/telegram", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "test" },
        body: JSON.stringify({
          update_id: id,
          callback_query: {
            id: "q",
            data,
            from: { id },
            message: { chat: { id, type: "private" }, message_id: 4 },
          },
        }),
      }),
      env,
    );
  }
  assert.equal(answers[0].show_alert, true);
  assert.equal(answers[0].text, "Secret");
  assert.doesNotMatch(answers[1].text, /Secret/);
});
test("morning rotation includes letters without repeating GIFs", () => {
  const f = user();
  f.morning = "09:00";
  f.zone = "UTC";
  f.letters = true;
  f.queue = [{ date: "2026-12-14", text: "hello" }];
  const state = { "34": f };
  const first = tick(state, ids, now + 3600000)[0];
  assert.match(first.text, /hello/);
  assert.match(first.gif, /^https:\/\/(?:media\d*\.)?tenor\.com\//);
  assert.notEqual(first.gif, tick(state, ids, now + 3600000 + 86400000)[0].gif);
});
test("morning delivery retries with GIF bytes or falls back to text on HTML", async (t) => {
  const env = {
    USER_IDS: ids.join(","),
    DB: database(),
    DATA_KEY: key,
    TELEGRAM_BOT_TOKEN: "mock",
  };
  await change(env.DB, key, (s) => {
    s["12"] = { ...user(), zone: "UTC", morning: "08:00" };
  });
  let at = now;
  t.mock.method(Date, "now", () => at);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (new URL(url).hostname.endsWith("tenor.com"))
      return new Response(at === now ? "GIF89a" : "<html>");
    if (opts.body instanceof FormData) {
      calls.push("upload");
      return Response.json({ ok: true });
    }
    if (url.endsWith("sendAnimation")) {
      calls.push("link");
      return new Response(null, { status: 400 });
    }
    calls.push("text");
    return Response.json({ result: { message_id: 1 } });
  });
  await worker.scheduled({}, env);
  at += 86400000;
  await worker.scheduled({}, env);
  assert.deepEqual(calls, ["link", "upload", "link", "text"]);
});
test("late cron retries a failed letter without consuming it until accepted", async (t) => {
  const env = {
    USER_IDS: ids.join(","),
    DB: database(),
    DATA_KEY: key,
    TELEGRAM_BOT_TOKEN: "mock",
  };
  await change(env.DB, key, (s) => {
    s["34"] = {
      ...user(),
      zone: "UTC",
      morning: "07:48",
      letters: true,
      queue: [{ text: "Hi", date: "2026-12-14" }],
    };
  });
  let at = now;
  t.mock.method(Date, "now", () => at);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push(JSON.parse(opts.body));
    if (calls.length === 1) return new Response(null, { status: 503 });
    return Response.json({ result: { message_id: 4 } });
  });
  await worker.scheduled({}, env);
  const read = () => change(env.DB, key, (s) => s["34"]);
  assert.equal((await read()).queue.length, 1);
  assert.equal((await read()).last, "");
  await worker.scheduled({}, env);
  at += 120000;
  await worker.scheduled({}, env);
  at += 120000;
  await worker.scheduled({}, env);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].caption, calls[1].text);
  assert.equal((await read()).last, "2026-12-14");
  assert.equal((await read()).queue.length, 0);
});
test("preview does not consume letters, later rescheduling works on the same day", () => {
  const { u, call, s } = setup();
  u.last = "2026-12-14";
  u.morning = "08:30";
  u.letters = true;
  u.queue = [{ date: u.last, text: "Hi" }];
  assert.ok(call("/testmorning")[0].gif);
  assert.equal(u.queue.length, 1);
  call("/morning");
  call("9:05");
  assert.match(tick(s, ids, now + 300000)[0].text, /Hi/);
});
test("night is independent, accepts midnight and delivers a personal letter", () => {
  const { s, call } = setup();
  const f = s["34"];
  call("/night", "", "34");
  call("00:00", "", "34");
  call("", "consent", "34");
  call("", "letter:night");
  call("Sleep well");
  assert.equal(f.queue.length, 0);
  const at = Date.parse("2026-12-14T23:00Z");
  const [note] = tick(s, ["34"], at);
  assert.match(note.text, /Sleep well/);
  assert.ok(note.gif);
  assert.equal(tick(s, ["34"], at).length, 0);
  acknowledge(s, note);
  assert.equal(f.night.queue.length, 0);
  assert.equal(f.night.last, "2026-12-15");
  assert.equal(f.last, "");
});
test("only owner can send, confirmation is single use and checks consent again", () => {
  const { s, call } = setup();
  const f = s["34"];
  call("", "consent", "34");
  call("/send");
  call("Hi");
  const token = "deliver:" + s["12"].outgoing.token;
  assert.ok(call("", token, "34").every((n) => n.to === "34"));
  const result = call("", token);
  assert.equal(result[0].to, "34");
  assert.match(result[0].text, /Hi/);
  assert.ok(call("", token).every((n) => n.to === "12"));
  call("/send");
  call("Second");
  const second = "deliver:" + s["12"].outgoing.token;
  call("", "consent", "34");
  assert.ok(call("", second).every((n) => n.to === "12"));
  assert.equal(f.letters, false);
});
