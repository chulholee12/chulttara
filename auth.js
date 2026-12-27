import { Buffer } from "node:buffer";
import {
  scryptSync,
  randomBytes,
  createHash,
  timingSafeEqual,
} from "node:crypto";
const digest = (value) => createHash("sha256").update(value).digest("hex");
const derive = (password, salt) =>
  scryptSync(password, salt, 32, { N: 16384, r: 8, p: 5 });
const lifetime = 7 * 86400;
const cookieName = "__Host-chulttara";
function sessionToken(req) {
  const token = req.headers
    .get("cookie")
    ?.match(/(?:^|;\s*)__Host-chulttara=([a-f0-9]{64})(?:;|$)/)?.[1];
  return token;
}
export async function localIdentity(req, db, env) {
  const current = sessionToken(req);
  const key = current ? digest(current) : null;
  if (!key) return null;
  const session = await db.readSession(key);
  if (
    session?.admin &&
    (session.email !== env.ADMIN_EMAIL?.trim().toLowerCase() ||
      !env.ADMIN_PASSWORD ||
      session.version !== digest(current + env.ADMIN_PASSWORD))
  )
    return null;
  return session;
}
export async function authenticate(req, db, env, route) {
  const respond = (message, status = 400, cookie) =>
    Response.json(
      { message },
      {
        status,
        headers: {
          "Cache-Control": "no-store",
          ...(cookie ? { "Set-Cookie": cookie } : {}),
        },
      },
    );
  if (
    req.method !== "POST" ||
    req.headers.get("Origin") !== new URL(req.url).origin ||
    req.headers.get("Content-Type") !== "application/json"
  )
    return respond("허용되지 않은 요청입니다.", 403);
  const current = sessionToken(req);
  const key = current ? digest(current) : null;
  const cookie = (token, age) =>
    cookieName +
    "=" +
    token +
    "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" +
    age;
  if (route === "logout") {
    if (key) await db.endSession(key);
    return respond("", 200, cookie("", 0));
  }
  if (!(Number(req.headers.get("content-length")) <= 4096))
    return respond("입력값을 확인하세요.");
  const body = await req.json().catch(() => null);
  const password = body?.password;
  const finish = route === "verify" || route === "reset";
  const sending = route === "signup" || route === "forgot";
  const invalid = () =>
    respond(
      "링크가 만료되었거나 이미 사용됐습니다. 인증 메일을 다시 요청해 주세요.",
    );
  const tokenHash =
    finish &&
    typeof body?.token === "string" &&
    /^[a-f0-9]{64}$/.test(body.token)
      ? digest(body.token)
      : null;
  const email = finish
    ? tokenHash && (await db.linkEmail(tokenHash, route))
    : typeof body?.email === "string"
      ? body.email.trim().toLowerCase()
      : "";
  if (finish && !email) return invalid();
  if (
    !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email) ||
    email.length > 254
  )
    return respond("이메일을 확인하세요.");
  if (
    !sending &&
    (typeof password !== "string" ||
      password.length < 12 ||
      password.length > 128)
  )
    return respond("비밀번호는 12~128자로 입력하세요.");
  if (sending && (!env.RESEND_API_KEY || !env.MAIL_FROM))
    return respond("메일 발송 준비 중입니다. 관리자에게 문의해 주세요.", 503);
  if (
    !(await db.allowAuth(
      digest(req.headers.get("CF-Connecting-IP") || "local"),
      digest((sending ? "mail" : route) + ":" + email),
      sending ? 3 : 10,
    ))
  )
    return respond("시도가 너무 많습니다. 10분 후 다시 시도하세요.", 429);
  const admin = email === env.ADMIN_EMAIL?.trim().toLowerCase();
  if (finish) {
    if (admin) return invalid();
    const salt = randomBytes(16).toString("hex");
    if (
      !(await db.finishLink(
        tokenHash,
        route,
        salt,
        derive(password, salt).toString("hex"),
      ))
    )
      return invalid();
    return respond(
      route === "verify"
        ? "이메일 인증과 회원가입이 완료됐습니다. 로그인해 주세요."
        : "비밀번호를 변경하고 기존 기기에서 로그아웃했습니다. 다시 로그인해 주세요.",
      200,
    );
  }
  if (sending) {
    const existing = await db.member(email);
    const signup = route === "signup";
    const message =
      "입력한 주소로 안내가 가능한 경우 메일을 보냈습니다. 스팸함도 확인해 주세요.";
    if (admin || (!signup && !existing)) return respond(message, 200);
    let text =
      "이미 가입된 이메일입니다. 로그인 화면에서 비밀번호 찾기를 이용하세요.";
    const subject = signup ? "회원가입 안내" : "비밀번호 재설정";
    if (!existing || !signup) {
      const token = randomBytes(32).toString("hex");
      const purpose = signup ? "verify" : "reset";
      await db.issueLink(digest(token), email, purpose);
      const origin = env.SITE_ORIGIN || "https://chulttara.com";
      text = `철따라 ${subject}\n\n15분 안에 아래 링크에서 ${signup ? "이메일 인증과 회원가입을 완료하세요" : "새 비밀번호를 설정하세요"}.\n${origin}/auth/#${purpose}=${token}`;
    }
    try {
      const result = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + env.RESEND_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: env.MAIL_FROM,
          to: [email],
          subject: "[철따라] " + subject,
          text: text + "\n\n직접 요청하지 않았다면 이 메일을 무시하세요.",
        }),
      });
      if (!result.ok) throw Error();
    } catch {
      return respond(
        "메일을 전송하지 못했습니다. 잠시 후 다시 요청해 주세요.",
        503,
      );
    }
    return respond(message, 200);
  }
  const member = await db.member(email);
  const fail = () => respond("이메일 또는 비밀번호가 일치하지 않습니다.", 401);
  const token = randomBytes(32).toString("hex");
  let user;
  if (admin) {
    if (
      !env.ADMIN_PASSWORD ||
      !timingSafeEqual(
        Buffer.from(digest(password)),
        Buffer.from(digest(env.ADMIN_PASSWORD)),
      )
    )
      return fail();
    user = {
      sub: "admin:" + email,
      email,
      admin: true,
      version: digest(token + env.ADMIN_PASSWORD),
    };
  } else {
    const hash = derive(password, member?.salt || "missing");
    if (!member || !timingSafeEqual(hash, Buffer.from(member.hash, "hex")))
      return fail();
    user = { sub: member.id, email, admin: false };
  }
  if (
    !(await db.startSession(
      digest(token),
      user,
      Date.now() + lifetime * 1000,
      key,
      member?.hash || null,
    ))
  )
    return fail();
  return respond("", 200, cookie(token, lifetime));
}
