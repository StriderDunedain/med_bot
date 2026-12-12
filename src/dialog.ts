import {
  user,
  msg,
  time,
  date,
  local,
  plus,
  uid,
  type State,
  type Med,
  type Out,
} from "./model.ts";
export const modes = ["Простое", "С отметкой", "Повтор через 10 мин"];
const summary = (m: Med) =>
  [
    m.name,
    m.times.join(", "),
    "Дни (1 = пн): " + m.days,
    m.start + " → " + (m.end || "∞"),
    modes[m.mode],
    m.paused ? "На паузе" : "",
  ]
    .filter(Boolean)
    .join("\n");
export function handle(
  s: State,
  ids: string[],
  to: string,
  update: number,
  text: string,
  action: string,
  now: number,
): Out[] {
  if (!ids.includes(to)) return [];
  const u = (s[to] ??= user());
  if (u.seen.includes(update)) return [];
  u.seen.push(update);
  u.seen = u.seen.slice(-100);
  const [today] = local(now, u.zone);
  const say = (t: string, ...rows: string[][]) => [msg(to, t, ...rows)];
  const ask = (step: string, t: string, ...rows: string[][]) => {
    u.step = step;
    return say(t, ...rows, ["Отмена|menu"]);
  };
  const friend = to === ids[0] ? s[ids[1]] : undefined;
  const menu = (title = "Главное меню") => {
    u.step = "";
    u.draft = {};
    return say(
      title,
      ["➕ Добавить|add", "💊 Лекарства|list"],
      ["История|history", "Настройки|settings"],
      ...(friend?.letters && friend.morning ? [["💌 Письма|letters"]] : []),
    );
  };
  const [a, id, arg] = action.split(":");
  const bad = () => say("Не получилось. Проверь ввод или нажми /cancel.");
  const expired = () => say("Кнопка устарела. /start");
  if (["/start", "/cancel", "/menu"].includes(text) || a === "menu")
    return menu();
  if (text === "/delete")
    return ask("erase", "Удалить все твои данные? Введи УДАЛИТЬ.");
  if (!action && u.step === "erase" && text === "УДАЛИТЬ") {
    if (friend) friend.queue = [];
    delete s[to];
    return say("Данные удалены.");
  }
  if (a === "settings")
    return say(
      "Часовой пояс: " +
        u.zone +
        "\nУтро: " +
        (u.morning || "выкл") +
        "\nУдаление данных: /delete",
      ["Часовой пояс|zone", "Время утра|morning"],
      ["Скрывать названия: " + (u.quiet ? "да" : "нет") + "|quiet"],
      ...(to === ids[1]
        ? [["Письма от друга: " + (u.letters ? "да" : "нет") + "|consent"]]
        : []),
      ["Назад|menu"],
    );
  if (a === "quiet") {
    u.quiet = !u.quiet;
    return menu("Скрывать названия: " + (u.quiet ? "да" : "нет"));
  }
  if (a === "consent" && to === ids[1]) {
    u.letters = !u.letters;
    if (!u.letters) u.queue = [];
    return menu(
      u.letters
        ? "Письма разрешены. Настрой время утра."
        : "Письма отключены, очередь очищена.",
    );
  }
  if (a === "zone") return ask("zone", "Часовой пояс, например Europe/Vienna");
  if (a === "morning")
    return ask("morning", "Время ЧЧ:ММ или 0 для отключения");
  if (a === "letters" && friend?.letters && friend.morning)
    return say(
      "Письма: " +
        friend.queue.map((l) => l.date + " " + l.text.slice(0, 30)).join("\n"),
      ["Следующее утро|letter:next", "Случайное утро|letter:random"],
      ["Указать дату|letter:date"],
      ["Назад|menu"],
    );
  if (a === "letter" && friend?.letters) {
    const [d, t] = local(now, friend.zone);
    const earliest = plus(d, Number(t >= friend.morning));
    if (id === "date")
      return ask("letterdate", "Дата ГГГГ-ММ-ДД, начиная с " + earliest);
    return ask(
      "letter:" +
        plus(earliest, id === "random" ? Math.floor(Math.random() * 14) : 0),
      "Напиши послание (до 1000 символов)",
    );
  }
  if (a === "history")
    return say(
      u.events
        .filter((e) => e.status !== "Без отслеживания")
        .slice(-30)
        .reverse()
        .map((e) => e.when + " " + e.name + " — " + e.status)
        .join("\n") || "Пока пусто",
      ["Назад|menu"],
    );
  if (a === "list")
    return say(
      "Курсы · " + u.zone,
      ...u.meds.map((m) => [
        (m.paused ? "⏸ " : "") +
          m.name +
          " " +
          m.times.join(", ") +
          "|view:" +
          m.id,
      ]),
      ["Назад|menu"],
    );
  const m = u.meds.find((m) => m.id === id);
  if (a === "view" && m)
    return say(
      summary(m),
      ["Изменить|edit:" + id, "Пауза / продолжить|pause:" + id],
      ["Удалить|remove:" + id],
      ["Назад|list"],
    );
  if (a === "pause" && m) {
    m.paused = !m.paused;
    m.activeFrom = now;
    for (const e of u.events) if (e.med === id) e.next = 0;
    return menu(m.paused ? "Пауза" : "Курс возобновлён");
  }
  if (a === "remove" && m)
    return say("Удалить " + m.name + " и историю?", [
      "Да|delete:" + id,
      "Нет|menu",
    ]);
  if (a === "delete" && m) {
    u.meds = u.meds.filter((x) => x !== m);
    u.events = u.events.filter((e) => e.med !== id);
    return menu("Удалено");
  }
  if (a === "add" || (a === "edit" && m)) {
    if (!m && u.meds.length >= 20) return say("Лимит — 20 курсов.");
    u.draft = m ? { ...m } : {};
    return ask(
      "name",
      "Название лекарства" + (m ? " (сейчас " + m.name + ")" : ""),
    );
  }
  if (
    ["ok", "skip", "later", "custom"].includes(a) ||
    (!action && u.step.startsWith("delay:"))
  ) {
    const e = u.events.find((e) => e.id === (a ? id : u.step.slice(6)));
    if (!e || e.status !== "Без отметки") return expired();
    if (a === "ok" || a === "skip") {
      e.next = 0;
      e.status = a === "ok" ? "Принято" : "Пропуск";
      return say(e.status);
    }
    if (
      !u.meds.some(
        (x) =>
          x.id === e.med &&
          x.mode === 2 &&
          !x.paused &&
          (!x.end || today <= x.end),
      )
    )
      return expired();
    if (a === "custom")
      return ask("delay:" + id, "Через сколько минут напомнить? (1–1440)");
    const n = a ? Number(arg) * 60 : Number(text);
    if (!Number.isInteger(n) || n < 1 || n > 1440) return bad();
    const due = now + n * 60000;
    const course = u.meds.find((x) => x.id === e.med)!;
    if (course.end && local(due, u.zone)[0] > course.end)
      return say("Это уже после окончания курса.");
    e.next = due;
    if (!a) u.step = "";
    return say("Напомню через " + n + " мин.");
  }
  const d = u.draft;
  if (
    action &&
    !(
      a === "choose" &&
      id === u.step &&
      ["days", "start", "duration", "mode"].includes(id)
    )
  )
    return expired();
  const value = a === "choose" ? arg : text;
  if (!value) return bad();
  switch (u.step) {
    case "zone":
      if (value.length > 64) return bad();
      try {
        local(now, value);
      } catch {
        return bad();
      }
      u.zone = value;
      return menu("Сохранено");
    case "morning":
      if (value !== "0" && !time(value)) return bad();
      u.morning = value === "0" ? "" : value;
      return menu("Сохранено");
    case "letterdate":
      if (
        !friend?.letters ||
        !date(value) ||
        value < local(now, friend.zone)[0]
      )
        return bad();
      return ask("letter:" + value, "Напиши послание (до 1000 символов)");
    case "name":
      if (value.length > 50 || /[|\n]/.test(value)) return bad();
      d.name = value;
      return ask(
        "times",
        "Время через запятую, например 09:00, 20:00 · " + u.zone,
      );
    case "times": {
      const times = [...new Set(value.split(",").map((x) => x.trim()))].sort();
      if (times.length > 8 || !times.every(time)) return bad();
      d.times = times;
      return ask(
        "days",
        "Введи номера дней подряд (1 = пн, 7 = вс), например 135",
        ["Ежедневно|choose:days:1234567", "Будни|choose:days:12345"],
      );
    }
    case "days":
      if (!/^[1-7]{1,7}$/.test(value)) return bad();
      d.days = [...new Set(value)].sort().join("");
      return ask("start", "Начало ГГГГ-ММ-ДД", [
        "Сегодня|choose:start:" + today,
      ]);
    case "start":
      if (!date(value)) return bad();
      d.start = value;
      return ask(
        "duration",
        "Сколько календарных дней, включая первый?",
        [
          "7|choose:duration:7",
          "14|choose:duration:14",
          "30|choose:duration:30",
        ],
        ["Бессрочно|choose:duration:0"],
      );
    case "duration":
      if (!/^\d{1,4}$/.test(value)) return bad();
      d.end = +value ? plus(d.start!, +value - 1) : "";
      if (d.end && d.end < today) return bad();
      return ask(
        "mode",
        "Отслеживание",
        ...modes.map((x, i) => [x + "|choose:mode:" + i]),
      );
    case "mode": {
      if (!/^[012]$/.test(value)) return bad();
      if (d.id && !u.meds.some((x) => x.id === d.id))
        return menu("Курс удалён");
      const med = {
        ...d,
        id: uid(),
        activeFrom: now,
        paused: false,
        mode: +value,
      } as Med;
      u.meds = u.meds.filter((x) => x.id !== d.id).concat(med);
      return menu("Сохранено\n" + summary(med));
    }
    default:
      if (
        u.step.startsWith("letter:") &&
        friend?.letters &&
        friend.morning &&
        value.length <= 1000 &&
        friend.queue.length < 50
      ) {
        friend.queue.push({ date: u.step.slice(7), text: value });
        friend.queue.sort((x, y) => x.date.localeCompare(y.date));
        return menu("Письмо в очереди");
      }
      return bad();
  }
}
