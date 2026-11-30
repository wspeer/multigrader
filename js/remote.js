/* MultiGrader — use a phone as the laptop's camera.
 *
 * The phone and the laptop connect directly (WebRTC data channel) on the
 * same network; nothing goes through a server. Pairing needs no server
 * either: the laptop shows a QR code with a link that carries its
 * connection details, the phone opens it and shows a QR code with its own,
 * and the laptop reads that one with its webcam. No STUN/TURN servers are
 * used, so both must be on the same Wi-Fi.
 *
 * Connection details are cut down to what a data channel needs (ICE user
 * fragment and password, DTLS fingerprint, role, and the host candidates)
 * so the QR codes stay small, and rebuilt into a minimal SDP on arrival.
 *
 * QR codes: vendor/qr (qrcode-generator, MIT; jsQR, Apache-2.0), loaded on
 * first use.
 */
(function (root) {
  "use strict";
  const BASE = "vendor/qr/";
  let qrLoading = null;
  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = res;
      s.onerror = () => rej(new Error("couldn't load " + src));
      document.head.appendChild(s);
    });
  }
  function loadQR() {
    if (!qrLoading) {
      qrLoading = Promise.all([root.qrcode ? null : loadScript(BASE + "qrcode.js"), root.jsQR ? null : loadScript(BASE + "jsQR.js")]);
      qrLoading.catch(() => { qrLoading = null; });
    }
    return qrLoading;
  }

  /* A QR code as SVG (black on white, with a quiet zone). */
  function qrSVG(text) {
    const q = root.qrcode(0, "L");
    q.addData(text);
    q.make();
    const n = q.getModuleCount(), pad = 4;
    let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + pad} ${r + pad}h1v1h-1z`;
    const size = n + 2 * pad;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  }

  /* Read a QR code in an image (ImageData), or null. */
  function readQR(img) {
    const r = root.jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
    return r ? r.data : null;
  }

  /* ---------- connection details ↔ short text ---------- */

  const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

  function compact(sdp) {
    const get = (re) => (sdp.match(re) || [])[1];
    const fp = get(/a=fingerprint:sha-256 ([0-9A-Fa-f:]+)/);
    if (!fp) throw new Error("no fingerprint");
    const cands = [];
    for (const m of sdp.matchAll(/a=candidate:\S+ \d+ udp \d+ (\S+) (\d+) typ host/gi)) {
      const c = `${m[1]} ${m[2]}`;
      if (!cands.includes(c)) cands.push(c);
    }
    const setup = { actpass: "a", active: "c", passive: "p" }[get(/a=setup:(\w+)/)] || "a";
    return [get(/a=ice-ufrag:(\S+)/), get(/a=ice-pwd:(\S+)/), b64u(fp.split(":").map((h) => parseInt(h, 16))), setup, ...cands.map((c) => c.replace(" ", "~"))].join(",");
  }

  function expand(code) {
    const [ufrag, pwd, fp, setup, ...cands] = code.split(",");
    const hex = [...unb64u(fp)].map((b) => b.toString(16).padStart(2, "0").toUpperCase()).join(":");
    const lines = [
      "v=0", `o=- ${Date.now()} 2 IN IP4 127.0.0.1`, "s=-", "t=0 0", "a=group:BUNDLE 0", "a=msid-semantic: WMS",
      "m=application 9 UDP/DTLS/SCTP webrtc-datachannel", "c=IN IP4 0.0.0.0",
      ...cands.map((c, i) => { const [ip, port] = c.split("~"); return `a=candidate:${i + 1} 1 udp ${2122260223 - i} ${ip} ${port} typ host`; }),
      "a=end-of-candidates",
      `a=ice-ufrag:${ufrag}`, `a=ice-pwd:${pwd}`, `a=fingerprint:sha-256 ${hex}`,
      `a=setup:${{ a: "actpass", c: "active", p: "passive" }[setup] || "actpass"}`,
      "a=mid:0", "a=sctp-port:5000", "a=max-message-size:262144",
    ];
    return lines.join("\r\n") + "\r\n";
  }

  async function gathered(pc, ms = 3000) {
    if (pc.iceGatheringState === "complete") return;
    await new Promise((res) => {
      const t = setTimeout(res, ms);
      pc.addEventListener("icegatheringstatechange", () => { if (pc.iceGatheringState === "complete") { clearTimeout(t); res(); } });
    });
  }

  /* ---------- a connected channel: JSON messages and chunked binary ---------- */

  const CHUNK = 16000;
  function wrap(ch, pc) {
    const handlers = { message: () => {}, close: () => {} };
    let incoming = null;
    ch.binaryType = "arraybuffer";
    ch.onmessage = (e) => {
      if (typeof e.data === "string") {
        const m = JSON.parse(e.data);
        if (m.type === "blob") {
          incoming = { meta: m, parts: [], got: 0 };
          if (!m.size) { const done = incoming; incoming = null; handlers.message({ ...done.meta.meta, blob: new Blob([], { type: done.meta.mime }) }); }
          return;
        }
        handlers.message(m);
      } else if (incoming) {
        incoming.parts.push(e.data);
        incoming.got += e.data.byteLength;
        if (incoming.got >= incoming.meta.size) {
          const done = incoming;
          incoming = null;
          handlers.message({ ...done.meta.meta, blob: new Blob(done.parts, { type: done.meta.mime }) });
        }
      }
    };
    ch.onclose = () => handlers.close();
    pc.addEventListener("connectionstatechange", () => { if (["failed", "closed", "disconnected"].includes(pc.connectionState)) handlers.close(); });
    const waitDrain = () => new Promise((res) => {
      if (ch.bufferedAmount < 1 << 20) return res();
      ch.bufferedAmountLowThreshold = 1 << 18;
      ch.onbufferedamountlow = () => { ch.onbufferedamountlow = null; res(); };
    });
    return {
      send: (m) => { if (ch.readyState === "open") ch.send(JSON.stringify(m)); },
      async sendBlob(blob, meta) {
        const buf = new Uint8Array(await blob.arrayBuffer());
        ch.send(JSON.stringify({ type: "blob", size: buf.length, mime: blob.type, meta }));
        for (let i = 0; i < buf.length; i += CHUNK) {
          await waitDrain();
          ch.send(buf.slice(i, i + CHUNK));
        }
      },
      onMessage: (f) => (handlers.message = f),
      onClose: (f) => (handlers.close = f),
      close: () => { try { ch.close(); } catch (e) { /* closed */ } try { pc.close(); } catch (e) { /* closed */ } },
    };
  }

  const PREFIX = "MG1:"; // marks the phone's reply QR code

  /* Laptop side: the link for the phone, then accept the phone's reply. */
  async function host() {
    const pc = new RTCPeerConnection({ iceServers: [] });
    const ch = pc.createDataChannel("multigrader", { ordered: true });
    const open = new Promise((res, rej) => { ch.onopen = () => res(wrap(ch, pc)); pc.addEventListener("connectionstatechange", () => { if (pc.connectionState === "failed") rej(new Error("connection failed")); }); });
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    const code = compact(pc.localDescription.sdp);
    return {
      code,
      open,
      async accept(reply) {
        const c = reply.startsWith(PREFIX) ? reply.slice(PREFIX.length) : reply;
        await pc.setRemoteDescription({ type: "answer", sdp: expand(c) });
      },
      close: () => { try { pc.close(); } catch (e) { /* closed */ } },
    };
  }

  /* Phone side: answer the laptop's link; returns the reply to show as a QR code. */
  async function join(code) {
    const pc = new RTCPeerConnection({ iceServers: [] });
    const open = new Promise((res, rej) => {
      pc.ondatachannel = (e) => { const ch = e.channel; if (ch.readyState === "open") res(wrap(ch, pc)); else ch.onopen = () => res(wrap(ch, pc)); };
      pc.addEventListener("connectionstatechange", () => { if (pc.connectionState === "failed") rej(new Error("connection failed")); });
    });
    await pc.setRemoteDescription({ type: "offer", sdp: expand(code) });
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered(pc);
    return { reply: PREFIX + compact(pc.localDescription.sdp), open, close: () => { try { pc.close(); } catch (e) { /* closed */ } } };
  }

  root.MGRemote = { loadQR, qrSVG, readQR, host, join, PREFIX, _internal: { compact, expand } };
})(typeof window !== "undefined" ? window : globalThis);
