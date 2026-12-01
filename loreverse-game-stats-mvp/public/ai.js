(() => {
  const launcher = document.getElementById("loreverse-ai-launcher");
  const panel = document.getElementById("loreverse-ai-panel");
  const close = document.getElementById("loreverse-ai-close");
  const form = document.getElementById("loreverse-ai-form");
  const input = document.getElementById("loreverse-ai-input");
  const messages = document.getElementById("loreverse-ai-messages");
  const send = document.getElementById("loreverse-ai-send");
  const status = document.getElementById("loreverse-ai-status");
  if (!launcher || !panel || !form) return;

  const addMessage = (text, role) => {
    const item = document.createElement("div");
    item.className = "loreverse-ai-message " + role;
    item.textContent = text;
    messages.appendChild(item);
    messages.scrollTop = messages.scrollHeight;
    return item;
  };

  let authenticated = false;
  fetch("/api/me").then(r => { authenticated = r.ok; }).catch(() => { authenticated = false; });

  launcher.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden && !authenticated) {
      status.textContent = "AI ашиглахын тулд Steam-ээр нэвтэрнэ үү.";
    } else if (!panel.hidden) {
      status.textContent = "Монгол хэлээр асуултаа бичнэ үү.";
    }
    if (!panel.hidden) input.focus();
  });
  close.addEventListener("click", () => { panel.hidden = true; });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message || send.disabled) return;
    if (!authenticated) {
      addMessage("AI ашиглахын тулд эхлээд Steam-ээр нэвтэрнэ үү.", "assistant");
      return;
    }

    addMessage(message, "user");
    input.value = "";
    send.disabled = true;
    status.textContent = "Хариулт боловсруулж байна…";
    const pending = addMessage("Түр хүлээнэ үү…", "assistant");

    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "AI хүсэлт амжилтгүй.");
      pending.textContent = data.answer;
      status.textContent = "Бэлэн";
    } catch (error) {
      pending.textContent = error.message || "Алдаа гарлаа.";
      status.textContent = "Хүсэлт амжилтгүй";
    } finally {
      send.disabled = false;
      input.focus();
    }
  });
})();
