export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 1. استقبال طلبات التتبع القادمة من الصفحة (TikTok Events API)
    if (request.method === "POST" && url.pathname === "/api/track") {
      try {
        const data = await request.json();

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
              url: data.url || request.headers.get("Referer") || url.origin,
            },
            user: {
              external_id: data.external_id || undefined,
              ttclid: data.ttclid || undefined,
              ip: clientIp,
              user_agent: userAgent,
            },
          },
          properties: data.properties || {},
        };

        // إضافة كود الاختبار إذا كان مضافاً في إعدادات البيئة
        if (env.TIKTOK_TEST_EVENT_CODE) {
          eventPayload.test_event_code = env.TIKTOK_TEST_EVENT_CODE;
        }

        const ttResponse = await fetch(
          "https://business-api.tiktok.com/open_api/v1.3/pixel/track/",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Access-Token": accessToken,
            },
            body: JSON.stringify(eventPayload),
          }
        );

        const ttResult = await ttResponse.json();

        return new Response(JSON.stringify({ status: "ok", tiktok: ttResult }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
          },
        });
      } catch (err) {
        return new Response(
          JSON.stringify({ status: "error", message: err.message }),
          { status: 500, headers: { "Content-Type": "application/json" } }
        );
      }
    }

    // 2. معالجة طلبات CORS المسبقة (OPTIONS)
    if (request.method === "OPTIONS" && url.pathname === "/api/track") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      });
    }

    // 3. تمرير باقي الطلبات لملفات الموقع الأساسية (index.html)
    if (env && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};
