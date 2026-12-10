export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // استقبال بيانات الأحداث المرسلة من الموقع عبر طلب POST
    if (request.method === 'POST' && url.pathname === '/api/track') {
      try {
        const body = await request.json();

        // الحصول على بيانات الزائر (IP و User-Agent) لرفع جودة التتبع
        const clientIp = request.headers.get('cf-connecting-ip') || '';
        const userAgent = request.headers.get('user-agent') || '';

        // التحقق من رمز Cloudflare Turnstile إذا تم إرساله من الواجهة
        const turnstileToken = body['cf-turnstile-response'] || body.turnstileToken || body.token;
        if (turnstileToken && env.TURNSTILE_SECRET_KEY) {
          const verifyForm = new FormData();
          verifyForm.append('secret', env.TURNSTILE_SECRET_KEY);
          verifyForm.append('response', turnstileToken);
          verifyForm.append('remoteip', clientIp);

          const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
            method: 'POST',
            body: verifyForm
          });
          const verifyData = await verifyRes.json();

          if (!verifyData.success) {
            return new Response(JSON.stringify({ success: false, error: 'Turnstile verification failed' }), {
              status: 403,
              headers: { 'Content-Type': 'application/json' }
            });
          }
        }
        
        const pixelCode = "DBORA73C77U0SUQ3RGEG";
        const accessToken = "fc59c1c6de1be020947fe20abf1c7f5da6613541";

        // تجهيز البيانات بصيغة TikTok Events API v1.3
        const tiktokPayload = {
          event_source: "web",
          event_source_id: pixelCode,
          data: [
            {
              event: body.event || "PageView",
              event_time: Math.floor(Date.now() / 1000),
              event_id: body.event_id || crypto.randomUUID(),
              user: {
                ip: clientIp,
                user_agent: userAgent,
                ...(body.ttclid && { ttclid: body.ttclid }),
                ...(body.ttp && { ttp: body.ttp }),
                ...(body.external_id && { external_id: body.external_id })
              },
              page: {
                url: body.url || request.headers.get('referer') || url.origin
              },
              properties: body.properties || {}
            }
          ]
        };

        // إذا كنت تختبر الأحداث حالياً، يمكنك إرسال رمز الاختبار من الواجهة
        if (body.test_event_code) {
          tiktokPayload.test_event_code = body.test_event_code;
        }

        // إرسال الحدث إلى خوادم تيك توك
        const tiktokResponse = await fetch('https://business-api.tiktok.com/open_api/v1.3/event/track/', {
          method: 'POST',
          headers: {
            'Access-Token': accessToken,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(tiktokPayload)
        });

        const result = await tiktokResponse.json();

        return new Response(JSON.stringify({ success: true, tiktok: result }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });

      } catch (err) {
        return new Response(JSON.stringify({ success: false, error: err.message }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    }

    // عرض ملفات الموقع الأساسية (HTML/CSS/JS) لأي طلبات أخرى
    return env.ASSETS.fetch(request);
  }
};
