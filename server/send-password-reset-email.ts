import type { SupabaseClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";

const CONFIG_ID = "starboard";

interface EmailConfiguration {
  sender_email: string;
  sender_name: string;
  smtp_host: string;
  smtp_port: number;
  smtp_secure: boolean;
  smtp_password: string;
}

export async function sendPasswordResetEmail(
  supabase: SupabaseClient,
  recipientEmail: string,
  recipientName: string,
): Promise<void> {
  const { data, error } = await supabase.rpc("get_email_configuration", {
    p_id: CONFIG_ID,
  });
  if (error) throw error;

  const configuration = (Array.isArray(data) ? data[0] : data) as EmailConfiguration | null;
  if (!configuration?.smtp_password) {
    throw new Error("Email configuration is missing or inactive.");
  }

  const transporter = nodemailer.createTransport({
    host: configuration.smtp_host,
    port: configuration.smtp_port,
    secure: configuration.smtp_secure,
    auth: {
      user: configuration.sender_email,
      pass: configuration.smtp_password,
    },
  });

  const resetTime = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Muscat",
  }).format(new Date());

  const message =
    `Dear ${recipientName || "User"}, ` +
    `Your Starboard password is reset to SoharStar at ${resetTime}. ` +
    "If this is not done by you please contact Administrator or reset the password in Starboard.";

  await transporter.sendMail({
    from: `"${configuration.sender_name}" <${configuration.sender_email}>`,
    to: recipientEmail,
    subject: "Starboard password reset notification",
    text: message,
  });
}
