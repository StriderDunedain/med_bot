import {
  morningGifs,
  bedtime,
  nightGifs,
  uid,
  user,
  msg,
  date,
  local,
  plus,
  type State,
  type Out,
} from "./model.ts";
import { clock, course, summary } from "./course.ts";
export const commands = [
  ["menu", "Главное меню"],
  ["today", "Расписание на сегодня"],
  ["add", "Добавить курс"],
  ["meds", "Мои курсы"],
  ["history", "История приёмов"],
  ["names", "Показывать названия в напоминаниях"],
  ["hide", "Скрыть названия в напоминаниях"],
  ["night", "Настроить пожелания на ночь"],
  ["testnight", "Проверить вечернее сообщение"],
  ["testmorning", "Проверить утреннее сообщение"],
  ["morning", "Настроить пожелания"],
  ["settings", "Настройки"],
  ["cancel", "Отменить ввод"],
  ["help", "Все команды"],
].map(([command, description]) => ({ command, description }));
export const commandsFor = (owner: boolean) =>
  owner
    ? [
        ...commands,
        { command: "send", description: "Написать подруге" },
        { command: "letters", description: "Запланировать письмо" },
      ]
    : commands;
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
  const [today, current] = local(now, u.zone);
  const say = (t: string, ...rows: string[][]) => [msg(to, t, ...rows)];
  const ask = (step: string, t: string, ...rows: string[][]) => {
    u.step = step;
    return say(t, ...rows, ["Отмена|menu"]);
  };
  const owner = to === ids[0];
  const friend = to === ids[0] ? s[ids[1]] : undefined;
  const menu = (title = "🌿 Твоё расписание") => {
    u.step = "";
    u.draft = {};
    delete u.outgoing;
    return say(
      title +
        "\n\n💊 Курсов: " +
        u.meds.length +
        "   ·   🌤 Утро: " +
        (u.morning || "выкл.") +
        "   ·   🌙 Ночь: " +
        (u.night?.morning || "выкл."),
      ["➕ Добавить|add", "💊 Лекарства|list"],
      ["🗓 История|history", "⚙️ Настройки|settings"],
      ...(owner ? [["💌 Письма|letters"]] : []),
    );
  };
  if (
    !action &&
    text.startsWith("/") &&
    !["/start", "/delete"].includes(text)
  ) {
    const command = text.slice(1);
    if (command === "testnight")
      return [
        {
          ...msg(
            to,
            "🌙 Сладких снов! Это проверка. Расписание и письма не изменились.",
          ),
          gif: nightGifs[Math.floor(Math.random() * nightGifs.length)],
        },
      ];
    if (command === "testmorning")
      return [
        {
          ...msg(
            to,
            "🌤 Доброе утро! Это проверка. Расписание и письма остались без изменений.",
          ),
          gif: morningGifs[Math.floor(Math.random() * morningGifs.length)],
        },
      ];
    if (!commandsFor(owner).some((c) => c.command === command))
      return say("Не знаю такую команду. Список команд — /help.");
    u.step = "";
    u.draft = {};
    delete u.outgoing;
    action = command === "meds" ? "list" : command;
    if (command === "help")
      return say(
        commandsFor(owner)
          .map((c) => "/" + c.command + " — " + c.description)
          .join("\n"),
        ["🏠 Меню|menu"],
      );
    if (command === "today") {
      const dow = String(new Date(today).getUTCDay() || 7);
      const rows = u.meds
        .filter(
          (m) =>
            !m.paused &&
            m.start <= today &&
            (!m.end || today <= m.end) &&
            m.days.includes(dow),
        )
        .flatMap((m) => m.times.map((t) => t + " · " + m.name))
        .sort();
      return say(
        "📅 Сегодня · " +
          today +
          "\n\n" +
          (rows.join("\n") || "На сегодня ничего не запланировано."),
        ["🏠 Меню|menu"],
      );
    }
  }
  const [a, id, arg] = action.split(":");
  const bad = () => say("Проверь ввод и попробуй ещё раз.", ["🏠 Меню|menu"]);
  const expired = () => say("Эта кнопка уже не действует. Открой /menu.");
  if (["/start", "/cancel", "/menu"].includes(text) || a === "menu")
    return menu();
  if (text === "/delete")
    return ask("erase", "Удалить все твои данные? Введи УДАЛИТЬ.");
  if (!action && u.step === "erase" && text === "УДАЛИТЬ") {
    if (friend) {
      friend.queue = [];
      if (friend.night) {
        friend.night.queue = [];
        if (friend.night.pending?.letter) delete friend.night.pending;
      }
      if (friend.pending?.letter) delete friend.pending;
    }
    delete s[to];
    return say("Данные удалены.");
  }
  if (["settings", "list", "history", "view", "letters"].includes(a)) {
    u.step = "";
    u.draft = {};
    delete u.outgoing;
  }
  if (a === "settings")
    return say(
      "⚙️ Настройки\n\n🌍 Часовой пояс: " +
        u.zone +
        "\nУтро: " +
        (u.morning || "выкл") +
        "\nУдаление данных: /delete\n\n" +
        (u.quiet
          ? "🔒 В напоминаниях названия скрыты. Нажми 👁, чтобы увидеть название."
          : "👁 В напоминаниях видны названия. Они могут появиться на экране блокировки.") +
        "\nРасписание и история всегда показывают названия.",
      ["Часовой пояс|zone"],
      [
        "🌤 Утро|morning",
        "🌙 Ночь · " + (u.night?.morning || "выкл.") + "|night",
      ],
      [u.quiet ? "👁 Показывать названия|names" : "🔒 Скрыть названия|hide"],
      ...(to === ids[1]
        ? [["Письма от друга: " + (u.letters ? "да" : "нет") + "|consent"]]
        : []),
      ["Назад|menu"],
    );
  if (["quiet", "hide", "names"].includes(a)) {
    u.quiet = a === "quiet" ? !u.quiet : a === "hide";
    return menu(
      u.quiet
        ? "🔒 В новых напоминаниях названия скрыты. Нажми 👁 для просмотра. Старые сообщения не изменятся."
        : "👁 В новых напоминаниях будут названия. Они могут появиться на экране блокировки. Скрыть — /hide.",
    );
  }
  if (a === "consent" && to === ids[1]) {
    u.letters = !u.letters;
    if (!u.letters) {
      u.queue = [];
      if (u.night) {
        u.night.queue = [];
        if (u.night.pending?.letter) delete u.night.pending;
      }
      if (u.pending?.letter) delete u.pending;
    }
    return menu(
      u.letters
        ? "Письма разрешены. Они могут прийти сразу или вместе с утренним и вечерним пожеланием."
        : "Письма отключены, очередь очищена.",
    );
  }
  if (a === "zone") return ask("zone", "Часовой пояс, например Europe/Vienna");
  if (a === "morning")
    return ask(
      "morning",
      "🌤 Доброе утро\nСейчас " +
        current +
        "\nРасписание: " +
        (u.morning || "выкл.") +
        "\nПоследняя отправка: " +
        (u.last || "нет данных") +
        (u.pending
          ? "\nПопыток без подтверждения: " + u.pending.attempts
          : "") +
        "\nПроверить сейчас: /testmorning\n\nВо сколько присылать пожелание? Например, 8:30. Для отключения отправь 0.",
    );
  if (a === "night")
    return ask(
      "night",
      "🌙 Спокойной ночи\nСейчас " +
        current +
        " · Расписание: " +
        (u.night?.morning || "выкл.") +
        "\nВо сколько пожелать спокойной ночи? Например, 23:30. Отключить — 0. Полночь — 00:00.\nПроверить: /testnight",
    );
  if (["letters", "letter", "send", "deliver"].includes(a)) {
    if (!owner) return expired();
    if (!friend?.letters)
      return menu(
        "Для писем подруга должна разрешить «Письма от друга» в /settings.",
      );
    if (a === "send")
      return ask(
        "compose",
        "💌 Напиши сообщение до 1000 символов. Перед отправкой покажу черновик.",
      );
    if (a === "deliver") {
      if (u.step !== "confirm" || !u.outgoing || u.outgoing.token !== id)
        return expired();
      const note = msg(ids[1], "💌 Письмо от друга\n" + u.outgoing.text);
      return [note, ...menu("✅ Письмо отправлено")];
    }
    if (a === "letters")
      return say(
        "💌 Письма\n" +
          [
            ...friend.queue.map(
              (l) => "🌤 " + l.date + " " + l.text.slice(0, 20),
            ),
            ...(friend.night?.queue ?? []).map(
              (l) => "🌙 " + l.date + " " + l.text.slice(0, 20),
            ),
          ].join("\n") +
          "\nВыбери отправку сейчас или вместе с включённым пожеланием.",
        ["💌 Сейчас|send"],
        ...(friend.morning
          ? [
              ["Следующее утро|letter:next", "Случайное утро|letter:random"],
              ["Дата утром|letter:date"],
            ]
          : []),
        ...(friend.night?.morning
          ? [["Ближайшая ночь|letter:night", "Дата на ночь|letter:nightdate"]]
          : []),
        ["Назад|menu"],
      );
    const night = id.startsWith("night");
    const slot = night ? friend.night?.morning : friend.morning;
    if (!slot) return expired();
    const [d, t] = local(now, friend.zone);
    const earliest = plus(d, Number(t >= slot));
    const prefix = night ? "nightletter" : "letter";
    if (id.endsWith("date"))
      return ask(prefix + "date", "Дата ГГГГ-ММ-ДД, начиная с " + earliest);
    return ask(
      prefix +
        ":" +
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
        ? "💊 Мои курсы" +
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
        (a === "ok" ? "✅ Приём отмечен" : "Пропуск отмечен") +
          " · " +
          e.when +
          (e.number ? " · №" + e.number : "") +
          (u.quiet ? "" : " · " + e.name),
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
    case "night": {
      const t = value === "0" ? "" : clock(value);
      if (t === null)
        return ask(
          "night",
          "Введи время, например 22:30, или 0 для отключения.",
        );
      const n = bedtime(u);
      if (n.morning !== t) {
        if (t && t > current && n.last === today) n.last = "";
        delete n.pending;
        n.morningChanged = now;
      }
      n.morning = t;
      return menu(
        t
          ? "🌙 Пожелание спокойной ночи каждый день в " + t
          : "Вечерние пожелания отключены",
      );
    }
    case "compose":
      if (!friend?.letters) return menu("Письма отключены.");
      if (value.length > 1000)
        return ask("compose", "Сократи сообщение до 1000 символов.");
      u.outgoing = { token: uid(), text: value };
      return ask("confirm", "💌 Отправить сейчас?\n\n" + value, [
        "Отправить|deliver:" + u.outgoing.token,
      ]);
    case "morning": {
      const t = value === "0" ? "" : clock(value);
      if (t === null)
        return ask(
          "morning",
          "🌤 Не удалось разобрать время. Попробуй 8:30 или 0 для отключения.",
        );
      if (u.morning !== t) {
        if (t && t > current && u.last === today) u.last = "";
        delete u.pending;
        u.morningChanged = now;
      }
      u.morning = t;
      return menu(
        t
          ? "🌤 Утренние сообщения каждый день в " +
              t +
              (t < current || u.last === today
                ? " · со следующего дня"
                : " · начиная сегодня")
          : "Утренние сообщения отключены",
      );
    }
    case "nightletterdate":
    case "letterdate": {
      const night = u.step === "nightletterdate";
      if (!friend?.letters || !date(value)) return bad();
      const slot = night ? friend.night?.morning : friend.morning;
      const [d, t] = local(now, friend.zone);
      if (!slot || value < plus(d, Number(t >= slot))) return bad();
      return ask(
        (night ? "nightletter:" : "letter:") + value,
        "Напиши послание (до 1000 символов)",
      );
    }
    default: {
      const [kind, day] = u.step.split(":");
      const target =
        kind === "nightletter"
          ? friend?.night
          : kind === "letter"
            ? friend
            : undefined;
      if (
        !friend?.letters ||
        !target?.morning ||
        !day ||
        !date(day) ||
        value.length > 1000 ||
        target.queue.length >= 50
      )
        return bad();
      target.queue.push({ date: day, text: value });
      target.queue.sort((x, y) => x.date.localeCompare(y.date));
      return menu("Письмо в очереди · " + day);
    }
  }
}
