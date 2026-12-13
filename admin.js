import { supabase } from "./supabase.js";

const loginView = document.getElementById("login-view");
const dashboardView = document.getElementById("dashboard-view");
const loginForm = document.getElementById("login-form");
const loginError = document.getElementById("login-error");
const logoutButton = document.getElementById("logout-button");
const refreshButton = document.getElementById("refresh-button");
const exportButton = document.getElementById("export-button");
const searchInput = document.getElementById("guest-search");
const tableBody = document.getElementById("guest-table-body");
const tableWrap = document.querySelector(".table-wrap");
const emptyState = document.getElementById("empty-state");
const adminError = document.getElementById("admin-error");
const toast = document.getElementById("admin-toast");

const sessionKey = "vera-roman-admin-session";
let adminKey = sessionStorage.getItem(sessionKey) || "";
let allResponses = [];
let currentFilter = "all";
let isLoading = false;
let toastTimer;

function plural(number, forms) {
  const value = Math.abs(number) % 100;
  const last = value % 10;
  if (value > 10 && value < 20) return forms[2];
  if (last > 1 && last < 5) return forms[1];
  if (last === 1) return forms[0];
  return forms[2];
}

function showToast(message) {
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add("show");
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 3000);
}

async function api(action, options = {}) {
  const { data, error } = action === "delete"
    ? await supabase.rpc("delete_rsvp", { admin_code: adminKey, response_id: options.id })
    : await supabase.rpc("get_rsvps", { admin_code: adminKey });

  if (error) {
    const normalized = new Error(error.message || "Не удалось загрузить данные.");
    normalized.status = error.message.includes("Неверный код доступа") ? 401 : 400;
    throw normalized;
  }
  return action === "delete" ? { success: data } : data;
}

function showLogin(message = "") {
  dashboardView.hidden = true;
  loginView.hidden = false;
  logoutButton.hidden = true;
  loginError.textContent = message;
  loginError.hidden = !message;
}

function showDashboard() {
  loginView.hidden = true;
  dashboardView.hidden = false;
  logoutButton.hidden = false;
  loginError.hidden = true;
}

function renderStats(stats) {
  ["attendingGuests", "attendingResponses", "declinedResponses", "totalResponses"].forEach((key) => {
    document.querySelector(`[data-stat="${key}"]`).textContent = stats[key] || 0;
  });
  document.querySelector("[data-guest-word]").textContent = plural(stats.attendingGuests || 0, ["гость", "гостя", "гостей"]);
  ["attendingResponses", "declinedResponses"].forEach((key) => {
    document.querySelector(`[data-response-word="${key}"]`).textContent = plural(stats[key] || 0, ["ответ", "ответа", "ответов"]);
  });

  const menuSummary = document.getElementById("menu-summary");
  const menuList = document.getElementById("menu-summary-list");
  menuList.replaceChildren();
  const menuEntries = Object.entries(stats.menu || {});
  menuSummary.hidden = menuEntries.length === 0;
  menuEntries.forEach(([name, count]) => {
    const chip = document.createElement("span");
    chip.className = "menu-chip";
    chip.append(document.createTextNode(name));
    const strong = document.createElement("strong");
    strong.textContent = count;
    chip.append(strong);
    menuList.append(chip);
  });
}

function makeCell(label, value) {
  const cell = document.createElement("td");
  cell.dataset.label = label;
  if (value !== undefined) cell.textContent = value;
  return cell;
}

function formatDate(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function createGuestRow(record) {
  const row = document.createElement("tr");

  const nameCell = makeCell("Гость");
  const name = document.createElement("span");
  name.className = "guest-name";
  name.textContent = record.name;
  nameCell.append(name);
  row.append(nameCell);

  const statusCell = makeCell("Ответ");
  const badge = document.createElement("span");
  badge.className = `status-badge${record.attendance === "no" ? " declined" : ""}`;
  badge.textContent = record.attendance === "yes" ? "Придёт" : "Не сможет";
  statusCell.append(badge);
  row.append(statusCell);

  const guestsCell = makeCell("Гостей", record.attendance === "yes" ? record.guests : "—");
  if (record.attendance === "yes") {
    guestsCell.innerHTML = `<span class="guest-number">${record.guests}</span>`;
  }
  row.append(guestsCell);
  row.append(makeCell("Меню", record.attendance === "yes" ? record.menu : "—"));

  const notesCell = makeCell("Пожелания");
  if (record.allergies) {
    const note = document.createElement("span");
    note.className = "note-text";
    const label = document.createElement("span");
    label.className = "note-label";
    label.textContent = "Пожелания: ";
    note.append(label, document.createTextNode(record.allergies));
    notesCell.append(note);
  }
  if (record.message) {
    const note = document.createElement("span");
    note.className = "note-text";
    const label = document.createElement("span");
    label.className = "note-label";
    label.textContent = "Сообщение: ";
    note.append(label, document.createTextNode(record.message));
    notesCell.append(note);
  }
  if (!record.allergies && !record.message) notesCell.textContent = "—";
  row.append(notesCell);

  const dateCell = makeCell("Обновлено", formatDate(record.updated_at || record.created_at));
  dateCell.className = "date-cell";
  row.append(dateCell);

  const actionsCell = makeCell("Действия");
  const deleteButton = document.createElement("button");
  deleteButton.className = "delete-button";
  deleteButton.type = "button";
  deleteButton.textContent = "×";
  deleteButton.setAttribute("aria-label", `Удалить ответ: ${record.name}`);
  deleteButton.addEventListener("click", async () => {
    if (!window.confirm(`Удалить ответ «${record.name}»? Это действие нельзя отменить.`)) return;
    deleteButton.disabled = true;
    try {
      await api("delete", { id: record.id });
      showToast("Ответ удалён");
      await loadResponses({ silent: true });
    } catch (error) {
      showToast(error.message);
      deleteButton.disabled = false;
    }
  });
  actionsCell.append(deleteButton);
  row.append(actionsCell);
  return row;
}

function renderTable() {
  const query = searchInput.value.trim().toLocaleLowerCase("ru");
  const filtered = allResponses.filter((record) => {
    const matchesFilter = currentFilter === "all" || record.attendance === currentFilter;
    const matchesSearch = !query || record.name.toLocaleLowerCase("ru").includes(query);
    return matchesFilter && matchesSearch;
  });

  tableBody.replaceChildren();
  filtered.forEach((record) => tableBody.append(createGuestRow(record)));
  document.getElementById("list-count").textContent = `Показано ${filtered.length} ${plural(filtered.length, ["ответ", "ответа", "ответов"])}`;
  tableWrap.hidden = filtered.length === 0;
  emptyState.hidden = filtered.length !== 0;

  if (filtered.length === 0) {
    const title = emptyState.querySelector("h2");
    const text = emptyState.querySelector("p");
    if (allResponses.length === 0) {
      title.textContent = "Здесь появятся ваши гости";
      text.textContent = "Как только кто-то ответит на приглашение, вы увидите ответ в этом списке.";
    } else {
      title.textContent = "Ничего не найдено";
      text.textContent = "Попробуйте изменить запрос или выбрать другой фильтр.";
    }
  }
}

async function loadResponses({ silent = false, notify = false } = {}) {
  if (isLoading) return;
  isLoading = true;
  if (!silent) refreshButton.disabled = true;
  adminError.hidden = true;

  try {
    const data = await api("list");
    allResponses = data.responses;
    sessionStorage.setItem(sessionKey, adminKey);
    renderStats(data.stats);
    renderTable();
    showDashboard();
    document.getElementById("last-update").textContent = `Обновлено в ${new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date())}`;
    if (notify) showToast("Список гостей обновлён");
  } catch (error) {
    if (error.status === 401) {
      sessionStorage.removeItem(sessionKey);
      showLogin("Неверный код доступа. Попробуйте ещё раз.");
    } else {
      adminError.textContent = error.message;
      adminError.hidden = false;
      if (!allResponses.length && !silent) showLogin("Не удалось подключиться к серверу. Попробуйте ещё раз.");
    }
  } finally {
    isLoading = false;
    refreshButton.disabled = false;
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  adminKey = document.getElementById("admin-key").value.trim();
  if (!adminKey) return;
  const button = loginForm.querySelector("button[type='submit']");
  button.disabled = true;
  loginError.hidden = true;
  await loadResponses();
  button.disabled = false;
});

logoutButton.addEventListener("click", () => {
  adminKey = "";
  allResponses = [];
  sessionStorage.removeItem(sessionKey);
  document.getElementById("admin-key").value = "";
  showLogin();
});

refreshButton.addEventListener("click", () => loadResponses({ notify: true }));
searchInput.addEventListener("input", renderTable);

document.querySelectorAll("[data-filter]").forEach((button) => {
  button.addEventListener("click", () => {
    currentFilter = button.dataset.filter;
    document.querySelectorAll("[data-filter]").forEach((item) => item.classList.toggle("active", item === button));
    renderTable();
  });
});

exportButton.addEventListener("click", async () => {
  exportButton.disabled = true;
  try {
    const header = ["Имя и фамилия", "Ответ", "Количество гостей", "Меню", "Аллергии и пожелания", "Сообщение", "Дата ответа"];
    const rows = allResponses.map((record) => [
      record.name,
      record.attendance === "yes" ? "Придёт" : "Не сможет",
      record.guests,
      record.menu,
      record.allergies,
      record.message,
      record.updated_at || record.created_at,
    ]);
    const csvCell = (value) => {
      let text = String(value ?? "");
      if (/^[=+\-@]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const csv = `\uFEFF${[header, ...rows].map((row) => row.map(csvCell).join(";")).join("\r\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "guests-vera-roman-13-03-2027.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Список гостей скачан");
  } catch (error) {
    showToast(error.message);
  } finally {
    exportButton.disabled = false;
  }
});

window.setInterval(() => {
  if (!dashboardView.hidden) loadResponses({ silent: true });
}, 30_000);

if (adminKey) {
  loadResponses({ silent: true });
} else {
  showLogin();
}
