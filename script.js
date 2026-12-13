const weddingDate = new Date("2027-03-13T15:30:00+03:00");
const weddingEndDate = new Date("2027-03-13T23:00:00+03:00");
const storageKey = "vera-roman-wedding-rsvp";

const header = document.getElementById("site-header");
const menu = document.getElementById("main-nav");
const menuToggle = document.querySelector(".menu-toggle");
const toast = document.getElementById("toast");
let toastTimer;

function showToast(message) {
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add("show");
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 3500);
}

function updateHeader() {
  header.classList.toggle("scrolled", window.scrollY > 24);
}

updateHeader();
window.addEventListener("scroll", updateHeader, { passive: true });

function closeMenu() {
  menu.classList.remove("open");
  menuToggle.setAttribute("aria-expanded", "false");
  menuToggle.setAttribute("aria-label", "Открыть меню");
  document.body.classList.remove("menu-open");
}

menuToggle.addEventListener("click", () => {
  const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
  if (isOpen) {
    closeMenu();
  } else {
    menu.classList.add("open");
    menuToggle.setAttribute("aria-expanded", "true");
    menuToggle.setAttribute("aria-label", "Закрыть меню");
    document.body.classList.add("menu-open");
  }
});

menu.querySelectorAll("a").forEach((link) => link.addEventListener("click", closeMenu));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeMenu();
});

// Live countdown
const countdownElements = {
  days: document.querySelector("[data-days]"),
  hours: document.querySelector("[data-hours]"),
  minutes: document.querySelector("[data-minutes]"),
  seconds: document.querySelector("[data-seconds]"),
};

function updateCountdown() {
  const distance = Math.max(0, weddingDate.getTime() - Date.now());
  const days = Math.floor(distance / 86_400_000);
  const hours = Math.floor((distance / 3_600_000) % 24);
  const minutes = Math.floor((distance / 60_000) % 60);
  const seconds = Math.floor((distance / 1_000) % 60);

  countdownElements.days.textContent = String(days).padStart(3, "0");
  countdownElements.hours.textContent = String(hours).padStart(2, "0");
  countdownElements.minutes.textContent = String(minutes).padStart(2, "0");
  countdownElements.seconds.textContent = String(seconds).padStart(2, "0");
}

updateCountdown();
window.setInterval(updateCountdown, 1000);

// Calendar file generation
function toICSDate(date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function escapeICS(value) {
  return value.replace(/\\/g, "\\\\").replace(/,/g, "\\,").replace(/;/g, "\\;").replace(/\n/g, "\\n");
}

function downloadCalendarEvent() {
  const event = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "PRODID:-//Vera and Roman//Wedding Invitation//RU",
    "BEGIN:VEVENT",
    `UID:vera-roman-20270313@wedding.invitation`,
    `DTSTAMP:${toICSDate(new Date())}`,
    `DTSTART:${toICSDate(weddingDate)}`,
    `DTEND:${toICSDate(weddingEndDate)}`,
    `SUMMARY:${escapeICS("Свадьба Веры и Романа")}`,
    `DESCRIPTION:${escapeICS("Церемония начинается в 15:30. Сбор гостей — с 15:00. Будем счастливы разделить этот день с вами!")}`,
    `LOCATION:${escapeICS("GREEN HALL, г. Саранск, ул. Гожувская")}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const blob = new Blob([event], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "svadba-vera-roman-13-03-2027.ics";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("Событие для календаря скачано");
}

document.querySelectorAll("[data-calendar]").forEach((button) => {
  button.addEventListener("click", downloadCalendarEvent);
});

// RSVP form
const form = document.getElementById("rsvp-form");
const success = document.getElementById("rsvp-success");
const successTitle = document.getElementById("success-title");
const successMessage = document.getElementById("success-message");
const attendanceDetails = document.getElementById("attendance-details");
const editButton = document.getElementById("edit-response");
const formError = document.getElementById("form-error");
const submitButton = form.querySelector("button[type='submit']");
const submitButtonContent = submitButton.innerHTML;
let currentResponse = null;

function updateAttendanceFields() {
  const attendance = new FormData(form).get("attendance");
  attendanceDetails.classList.toggle("is-hidden", attendance === "no");
}

form.querySelectorAll('input[name="attendance"]').forEach((radio) => {
  radio.addEventListener("change", updateAttendanceFields);
});

function showSuccess(response) {
  currentResponse = response;
  const firstName = response.name.trim().split(/\s+/)[0];
  successTitle.textContent = `Спасибо, ${firstName}!`;
  successMessage.textContent = response.attendance === "yes"
    ? "Мы очень рады и будем вас ждать! Ваш ответ уже у нас. Если планы изменятся, вы можете изменить его на этом устройстве."
    : "Спасибо, что дали знать. Ваш ответ уже у нас. Нам будет вас не хватать!";
  form.hidden = true;
  success.hidden = false;
}

function fillForm(response) {
  form.elements.namedItem("name").value = response.name;
  form.elements.namedItem("attendance").value = response.attendance;
  form.elements.namedItem("guests").value = response.guests || "1";
  form.elements.namedItem("menu").value = response.menu || "Без предпочтений";
  form.elements.namedItem("allergies").value = response.allergies || "";
  form.elements.namedItem("message").value = response.message || "";
  updateAttendanceFields();
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const payload = {
    name: String(data.get("name") || "").trim(),
    attendance: String(data.get("attendance") || "yes"),
    guests: Number(data.get("guests") || 1),
    menu: String(data.get("menu") || "Без предпочтений"),
    allergies: String(data.get("allergies") || "").trim(),
    message: String(data.get("message") || "").trim(),
  };

  if (!payload.name) return;
  if (currentResponse?.id && currentResponse?.editToken) {
    payload.id = currentResponse.id;
    payload.editToken = currentResponse.editToken;
  }

  formError.hidden = true;
  submitButton.disabled = true;
  submitButton.textContent = "Отправляем ответ…";

  try {
    const response = await fetch("/api/rsvp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      if (response.status === 404 && payload.id) {
        currentResponse = null;
        try { localStorage.removeItem(storageKey); } catch { /* Storage is optional. */ }
        throw new Error("Прежний ответ был удалён. Нажмите кнопку ещё раз, чтобы отправить новый.");
      }
      throw new Error(result.error || "Не удалось отправить ответ. Попробуйте ещё раз.");
    }

    const savedResponse = { ...result.response, editToken: result.editToken };
    try {
      localStorage.setItem(storageKey, JSON.stringify(savedResponse));
    } catch {
      // The response is safely stored on the server even if local storage is unavailable.
    }
    showSuccess(savedResponse);
  } catch (error) {
    formError.textContent = error.message === "Failed to fetch"
      ? "Нет связи с сервером. Проверьте интернет и попробуйте ещё раз."
      : error.message;
    formError.hidden = false;
  } finally {
    submitButton.disabled = false;
    submitButton.innerHTML = submitButtonContent;
  }
});

editButton.addEventListener("click", () => {
  success.hidden = true;
  form.hidden = false;
  formError.hidden = true;
  updateAttendanceFields();
  document.getElementById("guest-name").focus();
});

function restoreResponse() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (!saved || !saved.name || !saved.attendance) return;
    fillForm(saved);
    if (saved.id && saved.editToken) showSuccess(saved);
  } catch {
    // A malformed or unavailable saved response should not affect the invitation.
  }
}

restoreResponse();

// Gentle section reveals
const revealElements = document.querySelectorAll(".reveal");
if ("IntersectionObserver" in window) {
  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("visible");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12, rootMargin: "0px 0px -40px" });

  revealElements.forEach((element) => revealObserver.observe(element));
} else {
  revealElements.forEach((element) => element.classList.add("visible"));
}
