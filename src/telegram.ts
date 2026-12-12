// Sends an HTML-formatted message. Off unless TELEGRAM_NOTIFY=true.
export async function notify(html: string): Promise<void> {
  if (process.env.TELEGRAM_NOTIFY !== "true") return;
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chat,
        text: html.slice(0, 4000),
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });
    if (!r.ok) console.error("[telegram]", r.status, (await r.text()).slice(0, 120));
  } catch (e) {
    console.error("[telegram]", (e as Error).message);
  }
}
