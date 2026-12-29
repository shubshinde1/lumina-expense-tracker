import nodemailer from "nodemailer";
import { env } from "../config/env";
import { escapeHtml } from "./validators";
import { logger } from "./logger";

const RESEND_BATCH_SIZE = 50;

export const sendOtpEmail = async (email: string, otp: string, type: "register" | "reset" | "login") => {
  const subject =
    type === "register"
      ? "Wealthy: Verify Your Registration"
      : type === "reset"
        ? "Wealthy: Reset Your Password"
        : "Wealthy: Admin Login Verification Code";

  const copy =
    type === "register"
      ? "To finalize your registration, use the code below:"
      : type === "reset"
        ? "A password reset was requested. If this was not you, ignore this email."
        : "To complete your admin login authentication, please use the verification code below:";

  const html = `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; text-align: center; padding: 40px; background: #09090b; color: #ffffff; border-radius: 16px; border: 1px solid #27272a; max-width: 500px; margin: 0 auto;">
      <h2 style="color: #6bfe9c; letter-spacing: 3px; font-weight: 800;">WEALTHY</h2>
      <div style="height: 1px; background: linear-gradient(90deg, transparent, #27272a, transparent); margin: 20px 0;"></div>
      <p style="color: #a1a1aa; font-size: 16px;">${copy}</p>
      <div style="font-size: 38px; font-weight: 900; background: #18181b; color: #6bfe9c; padding: 24px; border-radius: 12px; margin: 30px auto; width: fit-content; letter-spacing: 8px; border: 1px solid #3f3f46;">
        ${escapeHtml(otp)}
      </div>
      <p style="color: #ef4444; font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 1px;">Expiring in 2 minutes</p>
    </div>
  `;

  // METHOD 1: Resend API (recommended on Render)
  if (env.resendApiKey) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.resendApiKey}`,
        },
        body: JSON.stringify({
          from: env.resendFromAuth,
          to: [email],
          subject,
          html,
        }),
      });

      const data: any = await response.json();
      if (!response.ok) {
        if (data?.message?.includes("verify a domain")) {
          throw new Error(
            "Resend Sandbox Mode: verify a domain at resend.com/domains before sending to external emails."
          );
        }
        throw new Error(data?.message || "Resend API Error");
      }

      logger.info("otp_email_sent", { provider: "resend", type });
      return data;
    } catch (err: any) {
      logger.error("resend_otp_failed", { type, error: err });
      if (env.isProduction) {
        throw err;
      }
    }
  }

  // METHOD 2: SMTP (with TLS certificate verification enabled) or Ethereal in non-prod
  let transporter;
  if (env.smtpHost && env.smtpUser) {
    transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpPort === 465,
      auth: { user: env.smtpUser, pass: env.smtpPass },
      tls: { minVersion: "TLSv1.2" },
    });
  } else if (!env.isProduction) {
    logger.info("using_ethereal_mock_mailer", { type });
    const testAccount = await nodemailer.createTestAccount();
    transporter = nodemailer.createTransport({
      host: "smtp.ethereal.email",
      port: 587,
      auth: { user: testAccount.user, pass: testAccount.pass },
    });
  } else {
    throw new Error("No email transport configured in production.");
  }

  const info = await transporter.sendMail({
    from: `"Wealthy Security" <${env.smtpUser || "noreply@wealthyapp.com"}>`,
    to: email,
    subject,
    html,
  });
  logger.info("otp_email_sent", { provider: env.smtpHost ? "smtp" : "ethereal", type });
  if (!env.smtpHost && !env.isProduction) {
    logger.debug("ethereal_preview_url", { url: nodemailer.getTestMessageUrl(info) });
  }
  return info;
};

export const sendBroadcastEmail = async (emails: string[], subject: string, message: string) => {
  const safeSubject = escapeHtml(subject);
  const safeMessage = escapeHtml(message).replace(/\r?\n/g, "<br />");

  const html = `
    <div style="font-family: sans-serif; padding: 40px; background: #09090b; color: #ffffff; border-radius: 16px; border: 1px solid #27272a; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #6bfe9c;">WEALTHY UPDATE</h2>
      <h3 style="color: #ffffff; font-size: 18px; margin: 12px 0;">${safeSubject}</h3>
      <div style="height: 1px; background: #27272a; margin: 20px 0;"></div>
      <p style="color: #a1a1aa; font-size: 16px; line-height: 1.6;">${safeMessage}</p>
      <div style="margin-top: 40px; padding-top: 20px; border-top: 1px solid #27272a; font-size: 11px; color: #52525b;">
        You're receiving this as a registered user of Wealthy.
      </div>
    </div>
  `;

  if (env.resendApiKey) {
    // Use BCC batches so recipients never see each other's email addresses
    for (let i = 0; i < emails.length; i += RESEND_BATCH_SIZE) {
      const batch = emails.slice(i, i + RESEND_BATCH_SIZE);
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.resendApiKey}`,
        },
        body: JSON.stringify({
          from: env.resendFromUpdates,
          to: [env.resendFromUpdates],
          bcc: batch,
          subject,
          html,
        }),
      });
      if (!response.ok) {
        const data: any = await response.json().catch(() => ({}));
        throw new Error(data?.message || `Resend broadcast failed with status ${response.status}`);
      }
    }
    logger.info("broadcast_email_sent", { provider: "resend", recipients: emails.length });
    return { success: true };
  }

  if (!env.smtpHost || !env.smtpUser) {
    if (!env.isProduction) {
      logger.warn("broadcast_email_skipped_no_transport", { recipients: emails.length });
      return { success: true };
    }
    throw new Error("No email transport configured for broadcast.");
  }

  const transporter = nodemailer.createTransport({
    host: env.smtpHost,
    port: env.smtpPort,
    secure: env.smtpPort === 465,
    auth: { user: env.smtpUser, pass: env.smtpPass },
    tls: { minVersion: "TLSv1.2" },
  });

  await transporter.sendMail({
    from: `"Wealthy" <${env.smtpUser}>`,
    bcc: emails,
    subject,
    html,
  });
  logger.info("broadcast_email_sent", { provider: "smtp", recipients: emails.length });

  return { success: true };
};
