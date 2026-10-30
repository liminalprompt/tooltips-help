export default {
  async fetch(req, env) {
    if (req.method !== "POST") return new Response("POST { text, speaker, model }", { status: 405 });
    const { text, speaker = "asteria", model = "@cf/deepgram/aura-2-en" } = await req.json();
    try {
      const resp = await env.AI.run(model, { text, speaker, encoding: "mp3" }, { returnRawResponse: true });
      return new Response(resp.body, { status: resp.status, headers: { "Content-Type": resp.headers.get("Content-Type") || "audio/mpeg" } });
    } catch (e) {
      return new Response(JSON.stringify({ error: String(e?.message ?? e) }), { status: 500, headers: { "Content-Type": "application/json" } });
    }
  },
};
