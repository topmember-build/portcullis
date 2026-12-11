export async function notify(text: string): Promise<void> {
  if (process.env.TELEGRAM_NOTIFY !== "true") return;
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text: text.slice(0, 4000), disable_web_page_preview: true }),
    });
    if (!r.ok) console.error("[telegram]", r.status);
  } catch (e) {
    console.error("[telegram]", (e as Error).message);
  }
}