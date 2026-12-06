"use strict";
// Adaptor fetch untuk proses utama Electron memakai net.request (mengikuti
// proxy sistem). net.fetch dengan redirect:"manual" melempar "Redirect was
// cancelled", sedangkan self-update.js perlu memeriksa tiap lompatan alihan.
// Hasilnya mirip Response: status, ok, headers.get, body.getReader(), text().

function createNetFetch(net) {
  return function netFetch(url) {
    return new Promise((resolve, reject) => {
      const request = net.request({ method: "GET", url, redirect: "manual" });
      let settled = false;
      const fail = (e) => {
        if (!settled) { settled = true; reject(e); }
      };

      request.on("redirect", (status, _method, redirectUrl) => {
        if (settled) return;
        settled = true;
        try { request.abort(); } catch { /* sudah selesai */ }
        resolve({
          status,
          ok: false,
          headers: { get: (name) => (String(name).toLowerCase() === "location" ? redirectUrl : null) },
        });
      });

      request.on("response", (response) => {
        if (settled) return;
        settled = true;
        const iterator = response[Symbol.asyncIterator]();
        const status = response.statusCode;
        const headers = {
          get: (name) => {
            const v = response.headers[String(name).toLowerCase()];
            return Array.isArray(v) ? v[0] : v === undefined ? null : v;
          },
        };
        resolve({
          status,
          ok: status >= 200 && status < 300,
          headers,
          body: {
            getReader: () => ({
              read: async () => {
                const r = await iterator.next();
                return r.done ? { done: true, value: undefined } : { done: false, value: new Uint8Array(r.value) };
              },
            }),
          },
          text: async () => {
            const parts = [];
            for await (const chunk of response) parts.push(Buffer.from(chunk));
            return Buffer.concat(parts).toString("utf8");
          },
        });
      });

      request.on("error", fail);
      request.end();
    });
  };
}

module.exports = { createNetFetch };
