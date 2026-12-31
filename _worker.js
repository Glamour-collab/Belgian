async function sha256Hex(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized) return "";
  const data = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function isSha256Hex(value) {
  return /^[a-f0-9]{64}$/i.test(String(value || "").trim());
}

function normalizePhone(phone) {
  const digits = String(phone || "").replace(/\D+/g, "");
  return digits.length >= 7 ? digits : "";
}

function normalizeEventName(name) {
  const clean = String(name || "PageView").trim();
  const map = {
    "view content": "ViewContent",
    viewcontent: "ViewContent",
    "initiate checkout": "InitiateCheckout",
    initiatecheckout: "InitiateCheckout",
    "add to cart": "AddToCart",
    addtocart: "AddToCart",
    contact: "Contact",
    purchase: "Purchase",
    pageview: "PageView",
    "page view": "PageView",
  };
  return map[clean.toLowerCase()] || clean;
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      });
    }

    if (url.pathname === "/api/track" && request.method === "POST") {
      try {
        const rawBody = await request.text();
        if (!rawBody) {
          return jsonResponse({ success: false, error: "Empty request body" }, 400);
        }

        let body;
        try {
          body = JSON.parse(rawBody);
        } catch (e) {
          return jsonResponse({ success: false, error: "Invalid JSON" }, 400);
        }

        const accessToken = String(env.TIKTOK_ACCESS_TOKEN || "").trim();
        const pixelCode = String(
          env.TIKTOK_PIXEL_ID || "DBORA73C77U0SUQ3RGEG"
        ).trim();

        if (!accessToken) {
          return jsonResponse(
            { success: false, error: "Missing TIKTOK_ACCESS_TOKEN" },
            500
          );
        }

        if (!pixelCode) {
          return jsonResponse(
            { success: false, error: "Missing TIKTOK_PIXEL_ID" },
            500
          );
        }

        const rawIp =
          request.headers.get("CF-Connecting-IP") ||
          (request.headers.get("X-Forwarded-For") || "").split(",")[0].trim() ||
          "";
        const userAgent = request.headers.get("User-Agent") || "";

        const eventName = normalizeEventName(body.event || body.event_name);
        const props = Object.assign({}, body.properties || {});

        const refCode = String(body.ref || props.marketer_code || "direct")
          .trim()
          .toLowerCase();
        props.marketer_code = refCode || "direct";

        const needsContentId = [
          "ViewContent",
          "InitiateCheckout",
          "Contact",
          "AddToCart",
          "Purchase",
        ].includes(eventName);

        if (needsContentId) {
          const rawContentId =
            props.content_id ||
            (Array.isArray(props.contents) && props.contents[0]?.content_id) ||
            "glamour_beauty_wa";
          const contentId = String(rawContentId).trim() || "glamour_beauty_wa";
          const numericValue = Number(props.value);
          const value =
            Number.isFinite(numericValue) && numericValue > 0 ? numericValue : 1;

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
            props.contents = props.contents.map((item) => {
              const entry = Object.assign({}, item || {});
              const itemPrice = Number(entry.price);
              const itemQty = Number(entry.quantity);
              entry.content_id =
                String(entry.content_id || contentId).trim() || contentId;
              entry.content_type = entry.content_type || props.content_type;
              entry.content_name = entry.content_name || props.content_name;
              entry.price =
                Number.isFinite(itemPrice) && itemPrice > 0 ? itemPrice : value;
              entry.quantity =
                Number.isFinite(itemQty) && itemQty > 0 ? itemQty : 1;
              return entry;
            });
          }
        }

        const incomingUser =
          body.user && typeof body.user === "object" ? body.user : {};
        const user = {};
        if (rawIp) user.ip = rawIp;
        if (userAgent) user.user_agent = userAgent;

        const externalId = body.external_id || incomingUser.external_id;
        const ttclid = body.ttclid || incomingUser.ttclid;
        const ttp = body.ttp || incomingUser.ttp;

        if (externalId) {
          const cleanExt = String(externalId).trim().toLowerCase();
          user.external_id = isSha256Hex(cleanExt)
            ? cleanExt
            : await sha256Hex(cleanExt);
        }
        if (ttclid) user.ttclid = String(ttclid).trim();
        if (ttp) user.ttp = String(ttp).trim();

        const rawEmail = body.email || incomingUser.email;
        if (typeof rawEmail === "string" && rawEmail.trim()) {
          const hashedEmail = isSha256Hex(rawEmail)
            ? rawEmail.trim().toLowerCase()
            : await sha256Hex(rawEmail);
          if (hashedEmail) user.email = hashedEmail;
        }

        const rawPhone = body.phone_number || incomingUser.phone_number;
        if (typeof rawPhone === "string" || typeof rawPhone === "number") {
          const normalizedPhone = normalizePhone(rawPhone);
          if (normalizedPhone) {
            const hashedPhone = isSha256Hex(normalizedPhone)
              ? normalizedPhone.toLowerCase()
              : await sha256Hex(normalizedPhone);
            if (hashedPhone) user.phone_number = hashedPhone;
          }
        }

        const eventId =
          String(body.event_id || "").trim() || crypto.randomUUID();
        const eventData = {
          event: eventName,
          event_time: Math.floor(Date.now() / 1000),
          event_id: eventId,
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

        const testCode = String(body.test_event_code || "").trim();
        if (testCode) {
          payload.test_event_code = testCode;
        }

        const tiktokResponse = await fetch(
          "https://business-api.tiktok.com/open_api/v1.3/event/track/",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Access-Control-Allow-Origin": "*",
              "Access-Control-Allow-Methods": "POST, OPTIONS",
              "Access-Control-Allow-Headers": "Content-Type",
              "Access-Token": accessToken,
            },
            body: JSON.stringify(payload),
          }
        );

        const rawTikTokText = await tiktokResponse.text();
        let result;
        try {
          result = JSON.parse(rawTikTokText);
        } catch (e) {
          return jsonResponse(
            {
              success: false,
              error: "Non-JSON response from TikTok API",
              status: tiktokResponse.status,
              raw: rawTikTokText.slice(0, 500),
            },
            502
          );
        }

        if (!tiktokResponse.ok || (result.code && result.code !== 0)) {
          return jsonResponse(
            {
              success: false,
              error: result,
              http_status: tiktokResponse.status,
            },
            502
          );
        }

        return jsonResponse(
          { success: true, event_id: eventId, ref: refCode, result },
          200
        );
      } catch (err) {
        return jsonResponse(
          {
            success: false,
            error: err && err.message ? err.message : "Unknown error",
          },
          500
        );
      }
    }

    if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};
