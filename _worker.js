async function sha256Hex(value) {
  const normalized = String(value).trim().toLowerCase();
  if (!normalized) return "";
  const data = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function normalizePhone(phone) {
  const digits = String(phone).replace(/\D+/g, "");
  return digits.length >= 7 ? digits : "";
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // معالجة طلبات التتبع السيرفري القادمة من الموقع
    if (url.pathname === "/api/track" && request.method === "POST") {
      try {
        const rawBody = await request.text();
        if (!rawBody) {
          return new Response(
            JSON.stringify({ success: false, error: "Empty request body" }),
            { status: 400, headers: { "Content-Type": "application/json" } }
          );
        }

        let body;
        try {
          body = JSON.parse(rawBody);
        } catch (e) {
          return new Response(
            JSON.stringify({ success: false, error: "Invalid JSON" }),
            { status: 400, headers: { "Content-Type": "application/json" } }
          );
        }

        const accessToken =
          env.TIKTOK_ACCESS_TOKEN || "dffedb39c1f6542095949a2cee96e9c0c25d8d69";
        const pixelCode = env.TIKTOK_PIXEL_ID || "DBORA73C77U0SUQ3RGEG";

        const rawIp =
          request.headers.get("CF-Connecting-IP") ||
          (request.headers.get("X-Forwarded-For") || "").split(",")[0].trim() ||
          "";
        const userAgent = request.headers.get("User-Agent") || "";

        const eventName = body.event || "PageView";
        const props = Object.assign({}, body.properties || {});

        // فرض وجود content_id و contents في أحداث المنتج لمنع تنبيهات النقص
        const needsContentId = [
          "ViewContent",
          "InitiateCheckout",
          "Contact",
          "AddToCart",
          "Purchase",
        ].includes(eventName);

        if (needsContentId) {
          const contentId =
            (typeof props.content_id === "string" && props.content_id.trim()) ||
            "glamour_beauty_wa";
          const value =
            typeof props.value === "number" && props.value > 0 ? props.value : 1;

          props.content_id = contentId;
          props.content_type = props.content_type || "product";
          props.content_name = props.content_name || "Glamour Beauty";
          props.currency = props.currency || "USD";
          props.value = value;

          if (!Array.isArray(props.contents) || props.contents.length === 0) {
            props.contents = [
              {
                content_id: contentId,
                content_type: props.content_type,
                content_name: props.content_name,
                price: value,
                quantity: 1,
              },
            ];
          } else {
            props.contents = props.contents.map(function (item) {
              const entry = Object.assign({}, item || {});
              entry.content_id = entry.content_id || contentId;
              entry.content_type = entry.content_type || props.content_type;
              entry.content_name = entry.content_name || props.content_name;
              entry.price =
                typeof entry.price === "number" && entry.price > 0
                  ? entry.price
                  : value;
              entry.quantity =
                typeof entry.quantity === "number" && entry.quantity > 0
                  ? entry.quantity
                  : 1;
              return entry;
            });
          }
        }

        // بناء كائن user بدون حقول فارغة + تشفير اختياري للبريد والهاتف
        const incomingUser =
          body.user && typeof body.user === "object" ? body.user : {};
        const user = {};
        if (rawIp) user.ip = rawIp;
        if (userAgent) user.user_agent = userAgent;

        const externalId = body.external_id || incomingUser.external_id;
        const ttclid = body.ttclid || incomingUser.ttclid;
        const ttp = body.ttp || incomingUser.ttp;

        if (externalId) user.external_id = externalId;
        if (ttclid) user.ttclid = ttclid;
        if (ttp) user.ttp = ttp;

        const rawEmail = body.email || incomingUser.email;
        if (typeof rawEmail === "string" && rawEmail.trim()) {
          const hashedEmail = await sha256Hex(rawEmail);
          if (hashedEmail) user.email = hashedEmail;
        }

        const rawPhone = body.phone_number || incomingUser.phone_number;
        if (typeof rawPhone === "string" || typeof rawPhone === "number") {
          const normalizedPhone = normalizePhone(rawPhone);
          if (normalizedPhone) {
            const hashedPhone = await sha256Hex(normalizedPhone);
            if (hashedPhone) user.phone_number = hashedPhone;
          }
        }

        const eventData = {
          event: eventName,
          event_time: Math.floor(Date.now() / 1000),
          event_id: body.event_id || crypto.randomUUID(),
          user,
          page: {
            url: body.url || request.headers.get("Referer") || "",
          },
          properties: props,
        };

        const payload = {
          event_source: "web",
          event_source_id: pixelCode,
          data: [eventData],
        };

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

        if (!tiktokResponse.ok || (result.code && result.code !== 0)) {
          return new Response(
            JSON.stringify({ success: false, error: result }),
            { status: 502, headers: { "Content-Type": "application/json" } }
          );
        }

        return new Response(JSON.stringify({ success: true, result }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      } catch (err) {
        return new Response(
          JSON.stringify({ success: false, error: err.message }),
          { status: 500, headers: { "Content-Type": "application/json" } }
        );
      }
    }

    // تمرير باقي الطلبات لملفات الموقع الثابتة
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return fetch(request);
  },
};
