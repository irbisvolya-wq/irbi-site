import {servicePricing as pricing,addonPrices,loadPriceCatalog,isPriceCatalogReady} from "/pricing.js?v=20261219-5";
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];



const serviceType = $("#serviceType");
const rooms = $("#rooms");
const totalPrice = $("#totalPrice");
const summaryService = $("#summaryService");
const summaryRooms = $("#summaryRooms");
const summaryAddons = $("#summaryAddons");
const summaryWarning = $("#summaryWarning");

function formatMoney(value) {
  return new Intl.NumberFormat("uk-UA").format(value) + " ₴";
}

function calculate() {
  if(!isPriceCatalogReady()){totalPrice.textContent="Ціни недоступні";summaryWarning.textContent="Не вдалося отримати актуальний прайс. Оновіть ціни кнопкою нижче.";return;}
  const service = pricing[serviceType.value];
  const roomCount = Number(rooms.value);
  let base = service.prices[roomCount];
  let total = base || 0;
  const selected = [];
  const bookingParams = new URLSearchParams({ service: serviceType.value, rooms: String(roomCount) });

  const moveInOut = serviceType.value === "move";
  $$("[data-addon]").forEach((checkbox) => {
    const isIncluded = moveInOut && checkbox.dataset.addon === "balcony";
    checkbox.disabled = isIncluded;

    const card = checkbox.closest(".check");
    if (card) {
      card.style.opacity = isIncluded ? "0.55" : "1";
      const priceLabel = card.querySelector("b");
      if (priceLabel && checkbox.dataset.addon === "balcony") {
        priceLabel.textContent = isIncluded ? "включено" : "від +" + addonPrices.balcony + " ₴";
      }
    }

    if (isIncluded) {
      checkbox.checked = false;
      return;
    }

    if (checkbox.checked) {
      bookingParams.set(checkbox.dataset.addon, "1");
      total += Number(addonPrices[checkbox.dataset.addon] || 0);
      selected.push(checkbox.nextElementSibling?.textContent?.trim() || "Додаткова робота");
    }
  });

  $('a[href^="/booking.html"]').href = "/booking.html?" + bookingParams.toString();

  summaryService.textContent = service.name;
  summaryRooms.textContent = roomCount;
  summaryAddons.textContent = selected.length ? selected.join(", ") : "—";

  if (base === null) {
    totalPrice.textContent = "Індивідуально";
    summaryWarning.textContent = "Для 4-кімнатного житла після ремонту вартість визначається після оцінки обсягу робіт.";
  } else {
    totalPrice.textContent = serviceType.value === "repair" ? "від " + formatMoney(total) : formatMoney(total);
    summaryWarning.textContent = "Фінальна ціна підтверджуватиметься до оформлення замовлення.";
  }
}

[serviceType, rooms, ...$$("[data-addon]")].forEach((el) => {
  el.addEventListener("change", calculate);
});

let modalTrigger;
function openModal() {
  modalTrigger = document.activeElement;
  const modal = $("#interestModal");
  modal.classList.add("show");
  modal.setAttribute("aria-hidden", "false");
  document.querySelector("main").inert = true;
  document.querySelector("header").inert = true;
  document.querySelector("footer").inert = true;
  document.body.style.overflow = "hidden";
  ($("#interestName").disabled ? $("#privacyAccepted") : $("#interestName"))?.focus();
}

function closeModal() {
  const modal = $("#interestModal");
  modal.classList.remove("show");
  modal.setAttribute("aria-hidden", "true");
  document.querySelector("main").inert = false;
  document.querySelector("header").inert = false;
  document.querySelector("footer").inert = false;
  document.body.style.overflow = "";
  modalTrigger?.focus();
}

$("#openInterest")?.addEventListener("click", openModal);
$("#openInterestBottom")?.addEventListener("click", openModal);
$("[data-close]")?.addEventListener("click", closeModal);
$("#interestModal")?.addEventListener("click", (event) => {
  if (event.target.id === "interestModal") closeModal();
});

document.addEventListener("keydown", (event) => {
  if (!$("#interestModal").classList.contains("show")) return;
  if (event.key === "Escape") closeModal();
  if (event.key === "Tab") {
    const controls = [...$("#interestModal").querySelectorAll('button, input, a[href]')]
      .filter(el => !el.disabled && el.tabIndex !== -1 && !el.closest('[aria-hidden="true"]'));
    const first = controls[0], last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
});

const interestStorageKey = "irbi.prelaunch.pending.v1";
let pendingInterest = null;
let interestSending = false;
function validPending(value) {
  return value && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.requestId)
    && typeof value.name === "string" && value.name.length >= 2 && value.name.length <= 120
    && typeof value.contact === "string" && value.contact.length <= 255
    && (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.contact) || /^\+?[0-9 ()-]{9,20}$/.test(value.contact))
    && value.privacyAccepted === true && typeof value.marketingConsent === "boolean"
    && ["regular","general","move","repair"].includes(value.service) && Number.isInteger(value.rooms) && value.rooms >= 1 && value.rooms <= 4
    && value.website === "";
}
function storePendingInterest() {
  try {
    if (pendingInterest) sessionStorage.setItem(interestStorageKey, JSON.stringify(pendingInterest));
    else sessionStorage.removeItem(interestStorageKey);
  } catch { /* The current page still retains the request if browser storage is unavailable. */ }
}
function updateInterestControls() {
  const form = $("#interestForm");
  for (const id of ["interestName", "interestContact", "marketingConsent"]) {
    $("#" + id).disabled = interestSending || !!pendingInterest;
  }
  $("#privacyAccepted").disabled = interestSending;
  form.querySelector('button[type="submit"]').disabled = interestSending;
  form.querySelector('button[type="submit"]').textContent = interestSending ? "Надсилаємо…" : pendingInterest ? "Перевірити збереження" : "Залишити контакт";
  form.setAttribute("aria-busy", String(interestSending));
}
try {
  const saved = JSON.parse(sessionStorage.getItem(interestStorageKey));
  if (validPending(saved)) {
    pendingInterest = saved;
    $("#interestName").value = saved.name;
    $("#interestContact").value = saved.contact;
    $("#marketingConsent").checked = saved.marketingConsent;
    $("#privacyAccepted").checked = false;
    $("#interestStatus").textContent = "Є непідтверджена спроба. Перевірте контакт, підтвердьте згоду й натисніть «Перевірити збереження». Повтор перевіряє ту саму заявку.";
  } else if (saved) sessionStorage.removeItem(interestStorageKey);
} catch { /* Invalid or unavailable storage must not prevent opening the form. */ }
updateInterestControls();

function normalizeContact(value) {
  const contact = value.trim();
  if (contact.includes("@")) return contact;
  // Only remove phone formatting; do not turn arbitrary text into a valid number.
  if (!/^\+?[0-9 ()-]+$/.test(contact)) return contact;
  const digits = contact.replace(/\D/g, "");
  if (/^0\d{9}$/.test(digits)) return "+38" + digits;
  if (/^380\d{9}$/.test(digits)) return "+" + digits;
  return (contact.startsWith("+") ? "+" : "") + digits;
}

$("#interestForm")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = $("#interestForm");
  const success = $("#interestSuccess");
  const status = $("#interestStatus");
  if (interestSending || !form.reportValidity()) return;
  if (!$("#privacyAccepted").checked) {
    status.textContent = "Підтвердіть згоду на обробку контактних даних.";
    return;
  }
  const payload = pendingInterest || {
    name: $("#interestName").value.trim(),
    contact: normalizeContact($("#interestContact").value),
    privacyAccepted: true,
    marketingConsent: $("#marketingConsent").checked,
    website: $("#interestWebsite").value,
    service: serviceType.value,
    rooms: Number(rooms.value),
    requestId: crypto.randomUUID()
  };
  if (!validPending(payload)) {
    status.textContent = "Вкажіть ім’я від 2 до 120 символів та коректний телефон або email.";
    return;
  }
  pendingInterest = payload;
  storePendingInterest();
  interestSending = true;
  success.hidden = true;
  updateInterestControls();
  status.textContent = "Надсилаємо заявку…";
  try {
    const response = await fetch("https://xcfbzlyososeetbnrvhf.supabase.co/functions/v1/irbi-prelaunch-lead", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) {
      // Only these explicit validation responses confirm that no write was attempted.
      if ([400, 413].includes(response.status)) {
        pendingInterest = null;
        storePendingInterest();
        status.textContent = "Перевірте ім’я, телефон або email та згоду на обробку даних.";
      } else if (response.status === 429) {
        status.textContent = "Забагато спроб. Спробуйте пізніше — номер вашої заявки збережено для повтору.";
      } else {
        throw new Error("save_unconfirmed");
      }
      return;
    }
    const result = await response.json();
    if (result.ok !== true || typeof result.id !== "string" || !result.id.trim()) throw new Error("save_unconfirmed");
    pendingInterest = null;
    storePendingInterest();
    form.reset();
    success.textContent = "Дякуємо! Контакт збережено. Номер звернення: " + result.id + ".";
    success.hidden = false;
    status.textContent = "";
  } catch {
    status.textContent = "Збереження поки не підтверджено. Перевірте інтернет і натисніть «Перевірити збереження». Повтор не створить другу заявку.";
  } finally {
    interestSending = false;
    updateInterestControls();
  }
});

function renderPriceCatalog(){
 for(const row of document.querySelectorAll('[data-price-service]')){
  const service=pricing[row.dataset.priceService],cells=row.querySelectorAll('td');if(!service)continue;
  for(let room=1;room<=4;room++)cells[room].textContent=service.prices[room]==null?'індивідуально':(row.dataset.priceService==='repair'?'від ':'')+formatMoney(service.prices[room]);
 }
 const cards=[...document.querySelectorAll('.service-card')];
 Object.values(pricing).forEach((service,index)=>{const label=cards[index]?.querySelector('.price-tag');if(label)label.textContent='від '+formatMoney(service.prices[1]);});
 for(const checkbox of document.querySelectorAll('[data-addon]')){const label=checkbox.closest('.check')?.querySelector('b');if(label)label.textContent=(['balcony','cabinets'].includes(checkbox.dataset.addon)?'від ':'')+'+'+formatMoney(addonPrices[checkbox.dataset.addon]);}
 $("#priceTable").hidden=false;
 $("#addonPriceNote").textContent='Додатково: балкон/лоджія від '+formatMoney(addonPrices.balcony)+' · холодильник усередині '+formatMoney(addonPrices.fridge)+' · духовка усередині '+formatMoney(addonPrices.oven)+' · шафи всередині від '+formatMoney(addonPrices.cabinets)+'. Вікна та посуд — за обсягом.';
}
async function updatePriceCatalog(){
 $("#retryPrices").disabled=true;
 try{await loadPriceCatalog();renderPriceCatalog();calculate();$("#retryPrices").hidden=true;}
 catch{$("#priceTable").hidden=true;calculate();$("#retryPrices").hidden=false;}
 finally{$("#retryPrices").disabled=false;}
}
$("#retryPrices").addEventListener("click",()=>void updatePriceCatalog());
void updatePriceCatalog();
