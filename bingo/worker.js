// Bingo musical: sirve la página y guarda cada sala en un Durable Object.
import { DurableObject } from "cloudflare:workers";
import { SONGS } from "./songs.js";
import HTML from "./index.html";

const PAGE = HTML.replace("/*SONGS*/[]", () => JSON.stringify(SONGS));
const LINES = [[0,1,2],[3,4,5],[6,7,8],[9,10,11],[0,3,6,9],[1,4,7,10],[2,5,8,11]];
const MIX = { e: 0.5, c: 0.3, r: 0.2 };

const rnd = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
function shuffle(a) {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/api/sala" && req.method === "POST") {
      for (let i = 0; i < 20; i++) {
        const code = String(1000 + rnd(9000));
        if (await env.SALA.getByName(code).crear()) return Response.json({ code });
      }
      return new Response("Sin salas libres", { status: 503 });
    }
    const m = url.pathname.match(/^\/ws\/(\d{4})$/);
    if (m) {
      if (req.headers.get("Upgrade") !== "websocket") return new Response("WebSocket", { status: 426 });
      return env.SALA.getByName(m[1]).fetch(req);
    }
    if (url.pathname !== "/") return Response.redirect(url.origin + "/", 302);
    // NAMES (variable opcional): [["Nombre", nº de pareja], …] para elegir el nombre con un toque.
    return new Response(PAGE.replace("/*NAMES*/[]", () => (env.NAMES || "[]").replace(/</g, "")), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
  },
};

export class Sala extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    ctx.blockConcurrencyWhile(async () => { this.s = await ctx.storage.get("s"); });
  }

  async crear() {
    if (this.s) return false;
    this.s = { phase: "lobby", round: 0, players: [], order: [], played: 0, shown: false, used: [], wins: [] };
    await this.save();
    return true;
  }

  async save() {
    await this.ctx.storage.put("s", this.s);
    await this.ctx.storage.setAlarm(Date.now() + 48 * 3600e3);
  }

  // La sala se borra sola a los dos días sin uso.
  async alarm() {
    this.s = undefined;
    for (const ws of this.ctx.getWebSockets()) ws.close(4404, "caducada");
    await this.ctx.storage.deleteAll();
  }

  async fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  online(except) {
    return new Set(this.ctx.getWebSockets().filter((w) => w !== except && w.readyState === 1).map((w) => w.deserializeAttachment()).filter(Boolean));
  }

  view(p, on) {
    const s = this.s;
    const seen = s.order.slice(0, s.shown ? s.played : Math.max(0, s.played - 1));
    return {
      t: "state", me: p.id, key: p.key, host: p.host, phase: s.phase, round: s.round, card: p.card,
      played: s.played, shown: s.shown, total: s.order.length, seen, wins: s.wins,
      order: p.host ? s.order : undefined,
      players: s.players.map((q) => ({ id: q.id, name: q.name, team: q.team, host: q.host, plays: q.plays, on: on.has(q.id) })),
    };
  }

  send(msg, except) {
    const on = this.online(except);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const p = this.s.players.find((q) => q.id === ws.deserializeAttachment());
      if (!p) continue;
      try { ws.send(JSON.stringify(msg || this.view(p, on))); } catch {}
    }
  }

  deal(p) { p.card = p.plays ? shuffle(this.s.order).slice(0, 12) : null; }

  start(size) {
    const s = this.s, pool = [];
    const n = [24, 30, 40].includes(size) ? size : 30;
    const quota = { e: Math.round(n * MIX.e), r: Math.round(n * MIX.r) };
    quota.c = n - quota.e - quota.r;
    for (const cat of "ecr") {
      const all = SONGS.map((x, i) => i).filter((i) => SONGS[i][0] === cat);
      const fresh = shuffle(all.filter((i) => !s.used.includes(i)));
      const old = shuffle(all.filter((i) => s.used.includes(i)));
      if (fresh.length < quota[cat]) s.used = s.used.filter((i) => SONGS[i][0] !== cat);
      pool.push(...[...fresh, ...old].slice(0, quota[cat]));
    }
    s.used.push(...pool);
    s.order = shuffle(pool);
    s.phase = "play"; s.round++; s.played = 0; s.shown = false;
    s.players.forEach((p) => this.deal(p));
  }

  async webSocketMessage(ws, raw) {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const s = this.s, fail = (e) => ws.send(JSON.stringify({ t: "error", e }));
    if (!s) return fail("nosala");

    if (m.t === "join") {
      const name = String(m.name || "").trim().slice(0, 14);
      let p = s.players.find((q) => q.id === m.id && q.key === m.key);
      if (!p) {
        if (m.id && !m.fresh) return fail("fuera");
        if (!name) return fail("nombre");
        const same = s.players.find((q) => q.name.toLowerCase() === name.toLowerCase());
        if (same && this.online(ws).has(same.id)) return fail("repetido");
        if (same) p = same; // ha perdido la sesión: recupera su sitio y su cartón
        else {
          if (s.players.length >= 14) return fail("llena");
          p = { id: crypto.randomUUID().slice(0, 8), key: crypto.randomUUID(), name, team: [0, 1, 2, 3].includes(m.team) ? m.team : 0, host: !s.players.length, plays: true, card: null };
          if (p.host && m.plays === false) p.plays = false;
          s.players.push(p);
          if (s.phase === "play") this.deal(p);
        }
      }
      ws.serializeAttachment(p.id);
      await this.save();
      return this.send();
    }

    const p = s.players.find((q) => q.id === ws.deserializeAttachment());
    if (!p) return;

    if (m.t === "claim" && s.phase === "play" && p.card && ["linea", "bingo"].includes(m.kind)) {
      if (s.wins.some((w) => w.round === s.round && w.kind === m.kind)) return;
      const marks = Array.isArray(m.marks) ? m.marks : [];
      const heard = new Set(s.order.slice(0, s.played));
      const ok = (i) => marks.includes(p.card[i]) && heard.has(p.card[i]);
      const won = m.kind === "bingo" ? p.card.every((_, i) => ok(i)) : LINES.some((l) => l.every(ok));
      if (!won) {
        ws.send(JSON.stringify({ t: "wrong", ids: p.card.filter((i) => marks.includes(i) && !heard.has(i)) }));
        return this.send({ t: "false", name: p.name, kind: m.kind });
      }
      s.wins.push({ round: s.round, kind: m.kind, name: p.name, team: p.team });
      if (m.kind === "bingo") { s.phase = "end"; s.shown = true; }
      await this.save();
      this.send();
      return this.send({ t: "win", kind: m.kind, name: p.name, team: p.team });
    }

    if (!p.host) return;
    if (m.t === "start" && s.phase !== "play") this.start(m.size);
    else if (m.t === "next" && s.phase === "play" && m.n === s.played) {
      if (s.played >= s.order.length) { s.phase = "end"; s.shown = true; } else { s.played++; s.shown = false; }
    } else if (m.t === "show" && s.phase === "play") s.shown = true;
    else if (m.t === "stop" && s.phase === "play") { s.phase = "end"; s.shown = true; }
    else if (m.t === "kick") {
      const q = s.players.find((x) => x.id === m.id && !x.host);
      if (!q) return;
      s.players = s.players.filter((x) => x !== q);
      for (const w of this.ctx.getWebSockets()) if (w.deserializeAttachment() === q.id) w.close(4001, "fuera");
    } else return;
    await this.save();
    this.send();
  }

  webSocketClose(ws) { if (this.s) this.send(null, ws); }
  webSocketError(ws) { if (this.s) this.send(null, ws); }
}
