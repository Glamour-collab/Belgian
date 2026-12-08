export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api')) {
      const modifiedRequest = new Request(request, {
        headers: {
          ...request.headers,
          'Authorization': `Bearer ${env.tiktokAccessToken}`
        }
      });
      return fetch(modifiedRequest);
    }

    return env.ASSETS.fetch(request);
  }
};
