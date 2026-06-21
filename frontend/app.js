const form = document.querySelector("#quoteForm");
const list = document.querySelector("#campaignList");
const template = document.querySelector("#campaignTemplate");
const message = document.querySelector("#message");
const refreshBtn = document.querySelector("#refreshBtn");
const quotePreview = document.querySelector("#quotePreview");
const confirmModal = document.querySelector("#confirmModal");
const money = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" });
const number = new Intl.NumberFormat("zh-CN");

const statusLabels = {
  quoted: "已报价",
  executing: "执行中",
  settlement_pending: "待确认结算",
  settled: "已结算"
};

function readQuoteForm() {
  const data = new FormData(form);
  return {
    clientName: data.get("clientName").trim(),
    campaignName: data.get("campaignName").trim(),
    channel: data.get("channel"),
    startDate: data.get("startDate"),
    endDate: data.get("endDate"),
    unitPrice: Number(data.get("unitPrice")),
    quotedQuantity: Number(data.get("quotedQuantity"))
  };
}

function updatePreview() {
  const payload = readQuoteForm();
  const total = payload.unitPrice * payload.quotedQuantity;
  quotePreview.textContent = Number.isFinite(total) ? money.format(total) : money.format(0);
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "请求失败");
  }
  return data;
}

function showMessage(text, isError = false) {
  message.textContent = text;
  message.classList.toggle("error", isError);
}

function showConfirm(title, body) {
  return new Promise((resolve) => {
    const modal = confirmModal;
    modal.querySelector(".modal-title").textContent = title;
    modal.querySelector(".modal-body").textContent = body;
    modal.hidden = false;

    const handleCancel = () => {
      cleanup();
      resolve(false);
    };
    const handleConfirm = () => {
      cleanup();
      resolve(true);
    };
    const handleKey = (event) => {
      if (event.key === "Escape") {
        cleanup();
        resolve(false);
      }
    };
    const cleanup = () => {
      modal.hidden = true;
      modal.querySelector(".modal-cancel").removeEventListener("click", handleCancel);
      modal.querySelector(".modal-confirm").removeEventListener("click", handleConfirm);
      document.removeEventListener("keydown", handleKey);
    };

    modal.querySelector(".modal-cancel").addEventListener("click", handleCancel);
    modal.querySelector(".modal-confirm").addEventListener("click", handleConfirm);
    document.addEventListener("keydown", handleKey);
  });
}

async function loadCampaigns() {
  const data = await request("/api/campaigns");
  renderCampaigns(data.campaigns || []);
}

function renderCampaigns(campaigns) {
  list.textContent = "";
  const counts = { quoted: 0, executing: 0, settlement_pending: 0, settled: 0 };
  campaigns.forEach((item) => {
    counts[item.status] = (counts[item.status] || 0) + 1;
    list.appendChild(renderCampaign(item));
  });
  document.querySelector("#quotedCount").textContent = counts.quoted;
  document.querySelector("#executingCount").textContent = counts.executing;
  document.querySelector("#pendingCount").textContent = counts.settlement_pending;
  document.querySelector("#settledCount").textContent = counts.settled;
}

function renderCampaign(item) {
  const node = template.content.firstElementChild.cloneNode(true);
  node.querySelector("h3").textContent = item.campaignName;
  node.querySelector(".meta").textContent = `${item.clientName} · ${item.channel} · ${item.startDate} 至 ${item.endDate}`;

  const pill = node.querySelector(".status-pill");
  pill.textContent = statusLabels[item.status] || item.status;
  if (item.status === "settlement_pending") pill.classList.add("pending");
  if (item.status === "settled") pill.classList.add("settled");

  node.querySelector(".settlement-amount").textContent = money.format(item.settlementAmount || 0);
  node.querySelector(".quote-amount").textContent = money.format(item.quoteAmount || 0);
  node.querySelector(".unit-price").textContent = money.format(item.unitPrice || 0);
  node.querySelector(".quoted-qty").textContent = number.format(item.quotedQuantity || 0);
  node.querySelector(".executed-qty").textContent = number.format(item.executedQuantity || 0);
  node.querySelector(".note").textContent = item.executionNote || "尚未登记执行说明。";

  const executionForm = node.querySelector(".execution-form");
  const qty = executionForm.elements.executedQuantity;
  const note = executionForm.elements.executionNote;
  qty.value = item.executedQuantity || "";
  note.value = item.executionNote || "";

  const disabled = item.status === "settled";
  qty.disabled = disabled;
  note.disabled = disabled;
  executionForm.querySelector("button[type='submit']").disabled = disabled;
  node.querySelector(".settle-btn").disabled = disabled || !item.executedQuantity;
  node.querySelector(".confirm-btn").disabled = item.status !== "settlement_pending";
  node.querySelector(".revoke-btn").disabled = item.status !== "settled";

  executionForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await request(`/api/campaigns/${item.id}/execution`, {
        method: "PUT",
        body: JSON.stringify({
          executedQuantity: Number(qty.value),
          executionNote: note.value.trim()
        })
      });
      showMessage("执行数据已保存。");
      await loadCampaigns();
    } catch (error) {
      showMessage(error.message, true);
    }
  });

  node.querySelector(".settle-btn").addEventListener("click", async () => {
    try {
      await request(`/api/campaigns/${item.id}/settlement`, { method: "POST", body: "{}" });
      showMessage("结算单已生成。");
      await loadCampaigns();
    } catch (error) {
      showMessage(error.message, true);
    }
  });

  node.querySelector(".confirm-btn").addEventListener("click", async () => {
    try {
      await request(`/api/campaigns/${item.id}/confirm`, { method: "POST", body: "{}" });
      showMessage("结算已确认。");
      await loadCampaigns();
    } catch (error) {
      showMessage(error.message, true);
    }
  });

  node.querySelector(".revoke-btn").addEventListener("click", async () => {
    const ok = await showConfirm(
      "确认撤回结算",
      "确定要撤回该结算吗？撤回后执行数据将恢复可编辑状态，可重新生成结算并确认。"
    );
    if (!ok) return;
    try {
      await request(`/api/campaigns/${item.id}/revoke`, { method: "POST", body: "{}" });
      showMessage("结算已撤回。");
      await loadCampaigns();
    } catch (error) {
      showMessage(error.message, true);
    }
  });

  return node;
}

form.addEventListener("input", updatePreview);
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await request("/api/campaigns", {
      method: "POST",
      body: JSON.stringify(readQuoteForm())
    });
    showMessage("报价已创建。");
    await loadCampaigns();
  } catch (error) {
    showMessage(error.message, true);
  }
});

refreshBtn.addEventListener("click", async () => {
  try {
    await loadCampaigns();
    showMessage("数据已刷新。");
  } catch (error) {
    showMessage(error.message, true);
  }
});

updatePreview();
loadCampaigns().catch((error) => showMessage(error.message, true));
