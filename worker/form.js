// The volunteer and contact forms post here. Each one is emailed through Resend, then the sender lands on /thanks/.
// Set in Cloudflare: RESEND_API_KEY, FORM_TO (where submissions go; commas for more than one),
// FORM_FROM (a sender on the verified domain, e.g. "Local Roots <forms@localrootsoxford.co.uk>") and
// TURNSTILE_SECRET_KEY (the bot check; it's skipped until this is set).

const FIELDS = { name: "Name", email: "Email", topic: "About", help: "Can help with", message: "Message" };

// asks Cloudflare whether the page's Turnstile check was passed
async function human(token, request, env) {
  if (!env.TURNSTILE_SECRET_KEY) return true;
  if (!token) return false;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: env.TURNSTILE_SECRET_KEY,
        response: String(token),
        remoteip: request.headers.get("CF-Connecting-IP") || undefined,
      }),
    });
    const result = await res.json();
    if (!result.success) console.error("Turnstile refused", result["error-codes"]);
    return result.success === true;
  } catch (err) {
    console.error("Turnstile failed", err);
    return false;
  }
}

function notSent(status, reason) {
  return new Response(
    `<!doctype html><html lang="en-GB"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not sent · Local Roots</title>
<p style="font: 1.1rem/1.5 system-ui, sans-serif; max-width: 30rem; margin: 3rem auto; padding: 0 1rem">Sorry, your message didn't send. Please <a href="javascript:history.back()">go back</a>${reason}</p>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

export async function form(request, env) {
  const form = await request.formData();
  const thanks = Response.redirect(new URL("/thanks/", request.url), 303);

  // the hidden "Leave this empty" field: people never see it, spam bots fill it in
  if (form.get("bot-field")) return thanks;

  const volunteer = form.get("form-name") === "volunteer";
  const name = String(form.get("name") || "").replace(/\s+/g, " ").trim();
  const email = String(form.get("email") || "").trim();
  const message = String(form.get("message") || "").trim();
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || (!volunteer && !message)) {
    return notSent(400, `, check your name, email${volunteer ? "" : " and message"}, and try again.`);
  }
  if (!(await human(form.get("cf-turnstile-response"), request, env))) {
    return notSent(403, ", wait for the \"Success\" tick above the button, and try again.");
  }

  const lines = Object.entries(FIELDS).flatMap(([key, label]) => {
    const values = form.getAll(key).map((v) => String(v).trim()).filter(Boolean);
    if (!values.length) return [];
    return key === "message" ? [`\n${label}:\n${values.join("\n")}`] : [`${label}: ${values.join(", ")}`];
  });

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.FORM_FROM,
      to: String(env.FORM_TO).split(",").map((s) => s.trim()),
      reply_to: email,
      subject: `${volunteer ? "Volunteer offer" : "Message"} from ${name}`,
      text: lines.join("\n"),
    }),
  });
  if (res.ok) return thanks;

  console.error("Resend failed", res.status, await res.text());
  return notSent(502, " and try again in a minute.");
}
