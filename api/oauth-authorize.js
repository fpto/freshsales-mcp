import crypto from "crypto";
import { createAuthCode, setCorsHeaders } from "./oauth-utils.js";

const AUTH_PASSWORD = process.env.MCP_AUTH_PASSWORD;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function passwordMatches(provided) {
  if (!AUTH_PASSWORD || typeof provided !== "string") return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(AUTH_PASSWORD);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function renderLoginPage(params, { error } = {}) {
  const hidden = [
    "response_type",
    "client_id",
    "redirect_uri",
    "state",
    "code_challenge",
    "code_challenge_method",
  ]
    .map(
      (name) =>
        `<input type="hidden" name="${name}" value="${escapeHtml(
          params[name],
        )}">`,
    )
    .join("\n      ");

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Acceso al MCP</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #0f1115; color: #e7e9ee; margin: 0;
      min-height: 100vh; display: flex; align-items: center; justify-content: center;
    }
    .card {
      background: #1a1d24; border: 1px solid #2a2e38; border-radius: 12px;
      padding: 32px; width: 100%; max-width: 360px;
      box-shadow: 0 8px 30px rgba(0,0,0,.4);
    }
    h1 { font-size: 18px; margin: 0 0 4px; }
    p { font-size: 13px; color: #9aa0ad; margin: 0 0 20px; }
    label { display: block; font-size: 13px; margin-bottom: 6px; color: #c5cad4; }
    input[type=password] {
      width: 100%; padding: 10px 12px; border-radius: 8px;
      border: 1px solid #2a2e38; background: #0f1115; color: #e7e9ee;
      font-size: 14px; outline: none;
    }
    input[type=password]:focus { border-color: #4a78ff; }
    button {
      margin-top: 16px; width: 100%; padding: 10px 12px; border: none;
      border-radius: 8px; background: #4a78ff; color: #fff; font-size: 14px;
      font-weight: 600; cursor: pointer;
    }
    button:hover { background: #3a68ef; }
    .error {
      background: #3a1d22; border: 1px solid #5c2a30; color: #ffb4ba;
      font-size: 13px; padding: 8px 10px; border-radius: 8px; margin-bottom: 16px;
    }
  </style>
</head>
<body>
  <form class="card" method="POST" action="/oauth/authorize">
    <h1>Conectar con Freshsales MCP</h1>
    <p>Introduce la contraseña de acceso para autorizar la conexión.</p>
    ${error ? `<div class="error">${escapeHtml(error)}</div>` : ""}
    <label for="password">Contraseña</label>
    <input type="password" id="password" name="password" autofocus required>
    ${hidden}
    <button type="submit">Autorizar</button>
  </form>
</body>
</html>`;
}

function issueCodeAndRedirect(res, params) {
  const code = createAuthCode({
    client_id: params.client_id,
    code_challenge: params.code_challenge,
    code_challenge_method: params.code_challenge_method || "S256",
    redirect_uri: params.redirect_uri,
  });

  const redirectUrl = new URL(params.redirect_uri);
  redirectUrl.searchParams.set("code", code);
  if (params.state) redirectUrl.searchParams.set("state", params.state);

  res.redirect(302, redirectUrl.toString());
}

export default function handler(req, res) {
  setCorsHeaders(res);
  if (req.method === "OPTIONS") return res.status(204).end();

  if (!AUTH_PASSWORD) {
    return res.status(500).json({
      error: "server_misconfigured",
      error_description: "MCP_AUTH_PASSWORD is not set",
    });
  }

  // OAuth params come from the query string on the initial GET, and are
  // carried through hidden form fields on the POST submission.
  const source = req.method === "POST" ? req.body : req.query;
  const params = {
    response_type: source.response_type,
    client_id: source.client_id,
    redirect_uri: source.redirect_uri,
    state: source.state,
    code_challenge: source.code_challenge,
    code_challenge_method: source.code_challenge_method,
  };

  if (params.response_type !== "code") {
    return res.status(400).json({ error: "unsupported_response_type" });
  }

  if (!params.client_id || !params.redirect_uri || !params.code_challenge) {
    return res.status(400).json({ error: "invalid_request" });
  }

  // GET -> show the login form.
  if (req.method !== "POST") {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(200).send(renderLoginPage(params));
  }

  // POST -> validate the password before issuing an authorization code.
  if (!passwordMatches(source.password)) {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res
      .status(401)
      .send(renderLoginPage(params, { error: "Contraseña incorrecta." }));
  }

  issueCodeAndRedirect(res, params);
}
