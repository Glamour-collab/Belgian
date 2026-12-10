export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // معالجة طلبات التتبع السيرفري القادمة من الموقع
    if (url.pathname === "/api/track" && request.method === "POST") {
      try {
        // قراءة النص أولاً لتجنب خطأ 500 إذا كان الطلب فارغاً من بوتات الفحص
        const rawBody = await request.text();
        if (!rawBody) {
          return new Response(
            JSON.stringify({ success: false, error: "Empty request body" }),
            {
              status: 400,
              headers: { "Content-Type": "application/json" },
            }
          );
        }

        let body;
        try {
          body = JSON.parse(rawBody);
        } catch (e) {
          return new Response(
            JSON.stringify({ success: false, error: "Invalid JSON" }),
            {
              status: 400,
              headers: { "Content-Type": "application/json" },
            }
          );
        }

        // وضع التوكن ورقم البيكسل مباشرة لتجنب أخطاء قراءة المتغيرات
        const accessToken = env.TIKTOK_ACCESS_TOKEN || "dffedb39c1f6542095949a2cee96e9c0c25d8d69";
        const pixelCode = env.TIKTOK_PIXEL_ID || "DBORA73C77U0SUQ3RGEG";

        const clientIp =
          request.headers.get("CF-Connecting-IP") ||
          request.headers.get("X-Forwarded-For") ||
          "";

        const userAgent = request.headers.get("User-Agent") || "";

        const eventData = {
          event: body.event || "PageView",
          event_time: Math.floor(Date.now() / 1000),
          event_id: body.event_id || crypto.randomUUID(),
          user: {
            ip: clientIp,
            user_agent: userAgent,
            external_id: body.external_id || undefined,
            ttclid: body.ttclid || undefined,
            ttp: body.ttp || undefined,
          },
          page: {
            url: body.url || request.headers.get("Referer") || "",
          },
          properties: body.properties || {},
        };

        const payload = {
          event_source: "web",
          event_source_id: pixelCode,
          data: [eventData],
        };

        // تمرير كود الاختبار إذا كان موجوداً
        if (body.test_event_code) {
          payload.test_event_code = body.test_event_code;
        }

        const tiktokResponse = await fetch(
          "https://business-api.tiktok.com/open_api/v1.3/event/track/",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Access-Token": accessToken,
            },
            body: JSON.stringify(payload),
          }
        );

        const result = await tiktokResponse.json();
        console.log("TikTok API Response:", JSON.stringify(result));

        if (!tiktokResponse.ok || (result.code && result.code !== 0)) {
          console.error("TikTok API Error:", JSON.stringify(result));
          return new Response(
            JSON.stringify({ success: false, error: result }),
            {
              status: 502,
              headers: { "Content-Type": "application/json" },
            }
          );
        }

        return new Response(JSON.stringify({ success: true, result }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      } catch (err) {
        console.error("Worker Tracking Error:", err.message);
        return new Response(
          JSON.stringify({ success: false, error: err.message }),
          {
            status: 500,
            headers: { "Content-Type": "application/json" },
          }
        );
      }
    }

    // تمرير باقي الطلبات لملفات الموقع الثابتة (index.html)
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return fetch(request);
  },
};
