import { user, msg, date, local, plus, type State, type Out } from "./model.ts";
import { clock, course, summary } from "./course.ts";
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
  const menu = (title = "🌿 Твоё расписание") => {
    u.step = "";
    u.draft = {};
    return say(
      title +
        "\n\n💊 Курсов: " +
        u.meds.length +
        "   ·   🌤 Утро: " +
        (u.morning || "выкл.") +
        "\n🌍 " +
        u.zone,
      ["➕ Добавить|add", "💊 Лекарства|list"],
      ["🗓 История|history", "⚙️ Настройки|settings"],
      ...(friend?.letters && friend.morning ? [["💌 Письма|letters"]] : []),
    );
  };
  const [a, id, arg] = action.split(":");
  const bad = () => say("Проверь ввод и попробуй ещё раз.", ["🏠 Меню|menu"]);
  const expired = () => say("Эта кнопка уже не действует. Открой /menu.");
  if (["/start", "/cancel", "/menu"].includes(text) || a === "menu")
    return menu();
  if (text === "/delete")
    return ask("erase", "Удалить все твои данные? Введи УДАЛИТЬ.");
  if (!action && u.step === "erase" && text === "УДАЛИТЬ") {
    if (friend) friend.queue = [];
    delete s[to];
    return say("Данные удалены.");
  }
  if (["settings", "list", "history", "view", "letters"].includes(a)) {
    u.step = "";
    u.draft = {};
  }
  if (a === "settings")
    return say(
      "⚙️ Настройки\n\n🌍 Часовой пояс: " +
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
    return ask(
      "morning",
      "🌤 Доброе утро\n\nВо сколько присылать пожелание? Например, 8:30. Для отключения отправь 0.\n🌍 " +
        u.zone,
    );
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
        .join("\n") ||
        "🗓 Здесь появятся приёмы с отслеживанием. Включи отметки в настройках курса.",
      ["Назад|menu"],
    );
  if (a === "list")
    return say(
      u.meds.length
        ? "💊 Мои курсы · " +
            u.zone +
            "\nВыбери курс, чтобы изменить расписание или сделать паузу."
        : "🌱 Здесь появятся твои курсы. Добавим первый?",
      ...u.meds.map((m) => [
        (m.paused ? "⏸ " : "") +
          m.name +
          " " +
          m.times.join(", ") +
          "|view:" +
          m.id,
      ]),
      ["➕ Добавить|add", "🏠 Меню|menu"],
    );
  const m = u.meds.find((m) => m.id === id);
  if (a === "view" && m)
    return say(
      summary(m),
      [
        "✏️ Изменить|edit:" + id,
        (m.paused ? "▶️ Продолжить" : "⏸ Пауза") + "|pause:" + id,
      ],
      ["🗑 Удалить|remove:" + id],
      ["Назад|list"],
    );
  if (a === "pause" && m) {
    m.paused = !m.paused;
    m.activeFrom = now;
    for (const e of u.events) if (e.med === id) e.next = 0;
    return menu(
      m.name +
        (m.paused
          ? " — напоминания приостановлены."
          : " — напоминания снова включены."),
    );
  }
  if (a === "remove" && m)
    return say("Удалить " + m.name + " и историю?", [
      "Да|delete:" + id,
      "Нет|menu",
    ]);
  if (a === "delete" && m) {
    u.meds = u.meds.filter((x) => x !== m);
    u.events = u.events.filter((e) => e.med !== id);
    return menu("🗑 " + m.name + " — курс и история удалены.");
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
      return say(
        (a === "ok" ? "✅ Приём отмечен" : "Пропуск отмечен") + " · " + e.when,
      );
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
  if (
    action ||
    ["name", "times", "days", "start", "duration", "mode", "review"].includes(
      u.step,
    )
  )
    return course(u, to, today, now, text, action);
  const value = text.trim();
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
      return menu(
        "🌍 Часовой пояс изменён: " +
          u.zone +
          "\nВремя в расписании осталось прежним.",
      );
    case "morning": {
      const t = value === "0" ? "" : clock(value);
      if (t === null)
        return ask(
          "morning",
          "🌤 Не удалось разобрать время. Попробуй 8:30 или 0 для отключения.",
        );
      u.morning = t;
      return menu(
        t
          ? "🌤 Утренние сообщения каждый день в " + t + " · " + u.zone
          : "Утренние сообщения отключены",
      );
    }
    case "letterdate":
      if (
        !friend?.letters ||
        !date(value) ||
        value < local(now, friend.zone)[0]
      )
        return bad();
      return ask("letter:" + value, "Напиши послание (до 1000 символов)");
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
