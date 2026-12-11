
const enc = new TextEncoder();

async function hmac(secret, value) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), {name:"HMAC", hash:"SHA-256"}, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}

function b64url(s) {
  return btoa(unescape(encodeURIComponent(s))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}

function unb64url(s) {
  return decodeURIComponent(escape(atob(s.replace(/-/g,"+").replace(/_/g,"/"))));
}

async function makeCookie(env) {
  const payload = b64url(JSON.stringify({u:env.ADMIN_USERNAME, exp:Date.now()+8*60*60*1000}));
  return `${payload}.${await hmac(env.SESSION_SECRET,payload)}`;
}

async function validCookie(request, env) {
  const raw = (request.headers.get("Cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith("studio="))?.slice(7);
  if (!raw) return false;
  const [payload, sig] = raw.split(".");
  if (!payload || !sig || sig !== await hmac(env.SESSION_SECRET,payload)) return false;
  try {
    const data=JSON.parse(unb64url(payload));
    return data.u===env.ADMIN_USERNAME && data.exp>Date.now();
  } catch {
    return false;
  }
}

const html = (body, title="Private Shortlink Studio") => new Response(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>
*{box-sizing:border-box}body{margin:0;background:#f4f6fb;color:#182033;font:16px system-ui}main{max-width:760px;margin:35px auto;padding:18px}.card{background:white;border:1px solid #e2e6ef;border-radius:16px;padding:22px;margin:14px 0}h1{font-size:24px;margin:0 0 8px}p{color:#667085}input{width:100%;padding:13px;border:1px solid #ccd3df;border-radius:9px;margin:7px 0 15px;font:inherit}button,.btn{background:#245eea;color:white;border:0;border-radius:9px;padding:12px 17px;font:inherit;text-decoration:none;display:inline-block}small{color:#667085}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:10px;border-bottom:1px solid #eee;overflow-wrap:anywhere}
</style></head><body><main>${body}</main></body></html>`, {headers:{"Content-Type":"text/html; charset=utf-8"}});

function redirect(url) {
  return Response.redirect(url, 302);
}

function safeUrl(s) {
  try {
    const u=new URL(s);
    return ["http:","https:"].includes(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

function code() {
  const a="abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let s="";
  for(let i=0;i<8;i++) s+=a[Math.floor(Math.random()*a.length)];
  return s;
}

export default {
 async fetch(request, env) {
  if (!env.DB || !env.ADMIN_USERNAME || !env.ADMIN_PASSWORD || !env.SESSION_SECRET) {
    return html('<div class="card"><h1>Setup incomplete</h1><p>Cloudflare Worker needs DB binding and ADMIN_USERNAME, ADMIN_PASSWORD, SESSION_SECRET secrets.</p></div>');
  }

  const url=new URL(request.url), path=url.pathname;

  if (path==="/logout") {
    return new Response("",{status:302,headers:{"Location":"/","Set-Cookie":"studio=; Max-Age=0; HttpOnly; Secure; SameSite=Strict; Path=/" }});
  }

  if (path==="/login" && request.method==="POST") {
    const form=await request.formData(), u=form.get("username"), p=form.get("password");
    if (u!==env.ADMIN_USERNAME || p!==env.ADMIN_PASSWORD) {
      return html('<div class="card"><h1>Login failed</h1><p>Username or password is incorrect.</p><a class="btn" href="/">Try again</a></div>');
    }
    const token=await makeCookie(env);
    return new Response("",{status:302,headers:{"Location":"/","Set-Cookie":`studio=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`}});
  }

  if (!(await validCookie(request,env))) {
    return html(`<div class="card"><h1>Private Shortlink Studio</h1><p>Sign in to manage your short links.</p><form method="post" action="/login"><label>Username</label><input name="username" required autocomplete="username"><label>Password</label><input name="password" type="password" required autocomplete="current-password"><button>Login</button></form></div>`);
  }

  if (path==="/create" && request.method==="POST") {
    const form=await request.formData(), target=safeUrl(String(form.get("url")||""));
    if (!target) return html('<div class="card"><h1>Invalid URL</h1><a class="btn" href="/">Back</a></div>');

    let slug=code();
    for(let i=0;i<5;i++) {
      try {
        await env.DB.prepare("INSERT INTO links (code, original_url) VALUES (?, ?)").bind(slug,target).run();
        break;
      } catch(e) {
        slug=code();
        if(i===4) throw e;
      }
    }
    return new Response("",{status:302,headers:{Location:"/?created="+encodeURIComponent(slug)}});
  }

  if (path!=="/") {
    const row=await env.DB.prepare("SELECT original_url FROM links WHERE code=?").bind(path.slice(1)).first();
    if (!row) return new Response("Link not found", {status:404});
    await env.DB.prepare("UPDATE links SET clicks=clicks+1 WHERE code=?").bind(path.slice(1)).run();
    return redirect(row.original_url);
  }

  const rows=await env.DB.prepare("SELECT code, original_url, clicks, created_at FROM links ORDER BY id DESC LIMIT 100").all();
  const list=(rows.results||[]).map(r=>`<tr><td><a href="/${r.code}" target="_blank">/${r.code}</a></td><td>${r.original_url.replace(/&/g,"&amp;").replace(/</g,"&lt;")}</td><td>${r.clicks}</td></tr>`).join("");
  const created=url.searchParams.get("created");

  return html(`<div class="card"><h1>Private Shortlink Studio</h1><p>Create and manage your short links.</p><form method="post" action="/create"><label>Original URL</label><input name="url" type="url" placeholder="https://example.com/video" required><button>Create short link</button></form>${created?`<p><b>Created:</b> <a href="/${created}">${url.origin}/${created}</a></p>`:""}<p><a href="/logout">Logout</a></p></div><div class="card"><h2>Your links</h2><table><tr><th>Short link</th><th>Destination</th><th>Clicks</th></tr>${list||"<tr><td colspan=3>No links yet</td></tr>"}</table></div>`);
 }
};
                                       
