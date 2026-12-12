import { date, plus, uid, msg, type Med, type State } from "./model.ts";

const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const modes = [
  "🔔 Только напоминание",
  "✅ С отметкой",
  "⏳ С повтором через 10 мин",
];
export function clock(input: string) {
  const match = /^([01]?\d|2[0-3])(?:[:.]([0-5]\d))?$/.exec(input.trim());
  return match ? match[1].padStart(2, "0") + ":" + (match[2] ?? "00") : null;
}
function daysText(days: string) {
  return days === "1234567"
    ? "Каждый день"
    : days === "12345"
      ? "По будням"
      : days === "67"
        ? "По выходным"
        : [...days].map((x) => weekdays[+x - 1]).join(" · ");
}
export function summary(m: Med) {
  return [
    "💊 " + m.name,
    "🕒 " + m.times.join("  ·  "),
    "📅 " + daysText(m.days),
    "С " +
      m.start +
      (m.end ? " по " + m.end + " включительно" : " • без срока"),
    modes[m.mode],
    m.paused ? "⏸ На паузе" : "",
  ]
    .filter(Boolean)
    .join("\n");
}
const steps = ["name", "times", "days", "start", "duration", "mode"];
export function course(
  u: State[string],
  to: string,
  today: string,
  now: number,
  text: string,
  action: string,
) {
  const [a, id, arg] = action.split(":");
  const say = (title: string, ...buttons: string[][]) => [
    msg(to, title, ...buttons),
  ];
  const expired = () =>
    say("Этот шаг уже закрыт. Вернись в меню.", ["🏠 Меню|menu"]);
  if (a === "add" || a === "edit") {
    const m = u.meds.find((x) => x.id === id);
    if (a === "edit" && !m) return expired();
    if (a === "add" && u.meds.length >= 20)
      return say(
        "Уже есть 20 курсов. Удали завершённый курс, чтобы добавить новый.",
        ["Мои курсы|list"],
      );
    u.draft = m ? { ...m } : {};
    u.reviewing = !!m;
    u.step = m ? "review" : "name";
  }
  const d = u.draft;
  const cancel = ["Отмена|menu"];
  function review() {
    u.step = "review";
    u.reviewing = true;
    return say(
      "📝 Проверь расписание\n\n" +
        summary(d as Med) +
        "\n🌍 " +
        u.zone +
        "\n\nНажми на поле, чтобы изменить его. Остальное останется как есть.",
      ["Название|field:name", "Время|field:times"],
      ["Дни недели|field:days", "Дата начала|field:start"],
      ["Срок|field:duration", "Отметки|field:mode"],
      ["✅ Сохранить|save"],
      cancel,
    );
  }
  function prompt(step: string, error = "") {
    u.step = step;
    const buttons: string[][] = [];
    let hint = "";
    switch (step) {
      case "name":
        hint =
          "💊 Как называется лекарство?\nОтправь название одним сообщением.";
        break;
      case "times":
        hint =
          "🕒 Во сколько напоминать?\nНапример, 8:30, 14, 21:00. До 8 раз в день.\n🌍 " +
          u.zone;
        break;
      case "days": {
        const selected = u.selectedDays ?? "";
        hint =
          "📅 В какие дни напоминать?\nВыбери готовый вариант или отметь дни и нажми «Готово».";
        const keys = weekdays.map(
          (day, i) =>
            (selected.includes(String(i + 1)) ? "✓ " : "") +
            day +
            "|toggle:" +
            (i + 1),
        );
        buttons.push(
          ["Каждый день|choose:days:1234567"],
          ["Будни|choose:days:12345", "Выходные|choose:days:67"],
          keys.slice(0, 4),
          keys.slice(4),
          ["Готово|done"],
        );
        break;
      }
      case "start":
        hint =
          "📆 Когда начать?\nМожно отправить дату в формате ГГГГ-ММ-ДД." +
          (d.start ? " Срок курса сохранится, дата окончания сдвинется." : "");
        buttons.push([
          "Сегодня|choose:start:" + today,
          "Завтра|choose:start:" + plus(today, 1),
        ]);
        break;
      case "duration":
        hint =
          "⏳ Сколько дней длится курс?\nОтправь число или выбери вариант. Первый день — " +
          d.start +
          ". Выходные тоже входят в срок.";
        buttons.push(
          [7, 14, 30].map((n) => n + " дн.|choose:duration:" + n),
          ["Без срока|choose:duration:0"],
        );
        break;
      case "mode":
        hint =
          "🔔 Как напоминать?\n\nТолько напоминание — без кнопок.\nС отметкой — можно отметить приём или пропуск.\nС повтором — если отметки нет, через 10 минут напомню ещё раз и предложу отложить.";
        buttons.push(...modes.map((x, i) => [x + "|choose:mode:" + i]));
        break;
      default:
        return expired();
    }
    if (u.reviewing) buttons.push(["↩ Оставить как есть|keep"]);
    else if (step !== "name") buttons.push(["← Назад|back"]);
    const values: Record<string, string | undefined> = {
      name: d.name,
      times: d.times?.join(", "),
      days: d.days ? daysText(d.days) : undefined,
      start: d.start,
      duration: d.end ? "по " + d.end : "без срока",
      mode: d.mode === undefined ? undefined : modes[d.mode],
    };
    if (u.reviewing) hint += "\n\nСейчас: " + values[step];
    const title = u.reviewing
      ? "✏️ Изменение курса"
      : "Новый курс  ·  " + (steps.indexOf(step) + 1) + " из 6";
    return say(
      title + "\n\n" + hint + (error ? "\n\n⚠️ " + error : ""),
      ...buttons,
      cancel,
    );
  }
  function enter(step: string) {
    if (step === "days") u.selectedDays = d.days ?? "";
    return prompt(step);
  }
  if (a === "add") return enter("name");
  if (a === "edit") return review();
  if (u.step === "review") {
    if (a === "field" && steps.includes(id)) return enter(id);
    if (a !== "save") return review();
    const existing = u.meds.find((x) => x.id === d.id);
    if (d.id && !existing) return expired();
    if (
      !d.name ||
      !d.times?.length ||
      !d.days ||
      !d.start ||
      d.end === undefined ||
      d.mode === undefined
    )
      return expired();
    if (d.end && d.end < today)
      return say(
        "Курс уже закончился. Измени дату начала или срок.",
        ["Дата начала|field:start", "Срок|field:duration"],
        cancel,
      );
    const med = { paused: false, ...d, id: d.id ?? uid() } as Med;
    if (
      !existing ||
      existing.times.join() !== med.times.join() ||
      existing.days !== med.days ||
      existing.start !== med.start
    )
      med.activeFrom = now;
    if (existing) {
      if (existing.mode !== med.mode)
        for (const e of u.events) if (e.med === med.id) e.next = 0;
      Object.assign(existing, med);
    } else u.meds.push(med);
    u.step = "";
    u.draft = {};
    u.reviewing = false;
    return say(
      "✅ " +
        (existing ? "Изменения сохранены" : "Курс добавлен") +
        "\n\n" +
        summary(med) +
        "\n🌍 " +
        u.zone,
      ["💊 Мои курсы|list", "🏠 Меню|menu"],
    );
  }
  const index = steps.indexOf(u.step);
  if (index < 0) return expired();
  if (a === "keep" && u.reviewing) return review();
  if (a === "back" && !u.reviewing && index > 0) return enter(steps[index - 1]);
  if (a === "toggle" && u.step === "days" && /^[1-7]$/.test(id)) {
    const selected = u.selectedDays ?? "";
    u.selectedDays = selected.includes(id)
      ? selected.replace(id, "")
      : selected + id;
    return prompt("days");
  }
  const done = a === "done" && u.step === "days";
  if (action && !done && !(a === "choose" && id === u.step && index >= 2))
    return expired();
  const value = done
    ? (u.selectedDays ?? "")
    : a === "choose"
      ? arg
      : text.trim();
  switch (u.step) {
    case "name":
      if (!value || value.length > 50 || /[|\n]/.test(value))
        return prompt(
          "name",
          "Нужно от 1 до 50 символов в одну строку без знака |.",
        );
      d.name = value;
      break;
    case "times": {
      const times = new Set<string>();
      for (const part of value.split(/[,;\n]/)) {
        const t = clock(part);
        if (!t)
          return prompt(
            "times",
            "Проверь время. Подойдут 9, 9:05 или 19.30. Удали лишние запятые.",
          );
        times.add(t);
      }
      if (times.size > 8)
        return prompt("times", "Оставь не больше восьми разных значений.");
      d.times = [...times].sort();
      break;
    }
    case "days":
      if (!/^[1-7]{1,7}$/.test(value))
        return prompt("days", "Выбери хотя бы один день.");
      d.days = [...new Set(value)].sort().join("");
      break;
    case "start":
      if (!date(value))
        return prompt("start", "Проверь дату. Например, " + today + ".");
      if (d.start && d.end)
        d.end = plus(
          value,
          (Date.parse(d.end) - Date.parse(d.start)) / 86400000,
        );
      d.start = value;
      break;
    case "duration": {
      if (!/^\d{1,4}$/.test(value))
        return prompt(
          "duration",
          "Введи число дней от 1 до 9999 или выбери «Без срока».",
        );
      const end = +value ? plus(d.start!, +value - 1) : "";
      if (end && end < today)
        return prompt("duration", "Курс закончился бы до сегодняшнего дня.");
      d.end = end;
      break;
    }
    case "mode":
      if (!/^[012]$/.test(value))
        return prompt("mode", "Выбери один из вариантов.");
      d.mode = +value;
      break;
  }
  return u.reviewing || index === steps.length - 1
    ? review()
    : enter(steps[index + 1]);
}
