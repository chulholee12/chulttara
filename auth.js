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
export async function authenticate(req, db, env, route, fromApp = false) {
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
    (!fromApp && req.headers.get("Origin") !== new URL(req.url).origin) ||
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
  const finish = route === "reset";
  const sending = route === "forgot";
  const invalid = () =>
    respond(
      "링크가 만료되었거나 이미 사용됐습니다. 재설정 메일을 다시 요청해 주세요.",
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
  if (route === "signup") {
    const nickname =
      typeof body.nickname === "string" ? body.nickname.trim() : "";
    if (!/^[\p{L}\p{N}_-]{2,20}$/u.test(nickname))
      return respond(
        "닉네임은 글자, 숫자, 밑줄, 하이픈으로 2~20자까지 입력하세요.",
      );
    if (body.confirm !== password) return respond("비밀번호가 서로 다릅니다.");
    if (body.terms !== true || body.privacy !== true)
      return respond("필수 동의 항목을 확인하세요.");
    const salt = randomBytes(16).toString("hex");
    if (
      admin ||
      !(await db.register(
        email,
        salt,
        derive(password, salt).toString("hex"),
        nickname,
      ))
    )
      return respond(
        "사용할 수 없는 이메일입니다. 다른 이메일로 가입하거나 로그인하세요.",
        409,
      );
    return respond(
      "회원가입이 완료됐습니다. 비밀번호를 입력해 로그인하세요.",
      201,
    );
  }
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
      "비밀번호를 변경하고 기존 기기에서 로그아웃했습니다. 다시 로그인해 주세요.",
      200,
    );
  }
  if (sending) {
    const message =
      "가입된 주소라면 재설정 메일이 전송됩니다. 스팸함도 확인해 주세요.";
    if (admin || !(await db.member(email))) return respond(message, 200);
    const token = randomBytes(32).toString("hex");
    await db.issueLink(digest(token), email, "reset");
    const origin = env.SITE_ORIGIN || "https://chulttara.com";
    const subject = "비밀번호 재설정";
    const text = `철따라 비밀번호 재설정\n\n15분 안에 아래 링크에서 새 비밀번호를 설정하세요.\n${origin}/auth/#reset=${token}`;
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
    if (fromApp) return fail();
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
    user = { sub: member.id, email, nickname: member.nickname, admin: false };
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
