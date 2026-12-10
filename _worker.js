export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 1. استقبال طلبات التتبع القادمة من الصفحة (TikTok Events API)
    if (request.method === "POST" && url.pathname === "/api/track") {
      try {
        const data = await request.json();

        // 2. التحقق من رمز Turnstile عبر siteverify لإزالة التحذير وحماية السيرفر
        const turnstileToken = data["cf-turnstile-response"];
        if (env.TURNSTILE_SECRET_KEY && turnstileToken) {
          const clientIP = request.headers.get("CF-Connecting-IP") || "";
          const verifyRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              secret: env.TURNSTILE_SECRET_KEY,
              response: turnstileToken,
              remoteip: clientIP
            })
          });
          const verifyOutcome = await verifyRes.json();
          if (!verifyOutcome.success) {
            return new Response(
              JSON.stringify({ status: "error", message: "Turnstile verification failed" }),
              { status: 403, headers: { "Content-Type": "application/json" } }
            );
          }
        }

        const pixelId = env.TIKTOK_PIXEL_ID || "DBORA73C77U0SUQ3RGEG";
        const accessToken = env.TIKTOK_ACCESS_TOKEN;

        if (!accessToken) {
          return new Response(
            JSON.stringify({ status: "error", message: "Missing TIKTOK_ACCESS_TOKEN" }),
            { status: 500, headers: { "Content-Type": "application/json" } }
          );
        }

        const clientIp =
          request.headers.get("CF-Connecting-IP") ||
          request.headers.get("X-Forwarded-For") ||
          "";
        const userAgent = request.headers.get("User-Agent") || "";

        const eventPayload = {
          pixel_code: pixelId,
          event: data.event || "PageView",
          event_id: data.event_id || crypto.randomUUID(),
          timestamp: new Date().toISOString(),
          context: {
            page: {
              url: data.url || request.headers.get("Referer") || url.origin
            },
            user: {
              ip: clientIp,
              user_agent: userAgent
            }
          },
          properties: data.properties || {}
        };

        if (data.ttclid) eventPayload.context.ad = { callback: data.ttclid };
        if (data.ttp) eventPayload.context.user.ttp = data.ttp;
        if (data.external_id) eventPayload.context.user.external_id = data.external_id;
        if (data.test_event_code) eventPayload.test_event_code = data.test_event_code;

        const ttResponse = await fetch("https://business-api.tiktok.com/open_api/v1.3/event/track/", {
          method: "POST",
          headers: {
            "Access-Token": accessToken,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(eventPayload)
        });

        const ttResult = await ttResponse.json();
        return new Response(JSON.stringify({ status: "ok", tiktok: ttResult }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      } catch (err) {
        return new Response(JSON.stringify({ status: "error", message: err.message }), {
          status: 500,
          headers: { "Content-Type": "application/json" }
        });
      }
    }

    // 3. عرض ملفات الموقع الثابتة (index.html)
    return env.ASSETS.fetch(request);
  }
};
