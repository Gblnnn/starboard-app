import { createClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";

const supabaseUrl = process.env.SUPABASE_URL || "https://layonfapjyiupkjdswbj.supabase.co";
const CONFIG_ID = "starboard";

interface Notice {
  empId: string;
  subject: string;
  message: string;
}

interface TestEmail {
  recipient: string;
  subject: string;
  message: string;
}

const jsonResponse = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

export default async function sendEmailHandler(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    return jsonResponse({ error: "Email sending is not configured on the server." }, 500);
  }

  const accessToken = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) {
    return jsonResponse({ error: "Sign in before sending email." }, 401);
  }

  let payload: Record<string, unknown>;
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new Error("Invalid body");
    }
    payload = body as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid request body." }, 400);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const { data: authData, error: authError } = await supabase.auth.getUser(accessToken);
    if (authError || !authData.user?.email) {
      return jsonResponse({ error: "Your session is invalid or expired." }, 401);
    }

    const { data: adminRows, error: adminError } = await supabase
      .from("users")
      .select("role")
      .eq("email", authData.user.email)
      .limit(1);
    if (adminError) throw adminError;
    const isAdmin = adminRows?.some((row) => row.role === "admin") === true;

    const testEmail = payload.testEmail as TestEmail | undefined;
    const notices = Array.isArray(payload.notices) ? payload.notices as Notice[] : [];
    if (testEmail && !isAdmin) {
      return jsonResponse({ error: "Only administrators can send a test email." }, 403);
    }
    if (!testEmail && notices.length === 0) {
      return jsonResponse({ error: "No email notices were provided." }, 400);
    }

    const { data: configurationData, error: configurationError } = await supabase.rpc(
      "get_email_configuration",
      { p_id: CONFIG_ID },
    );
    if (configurationError) throw configurationError;
    const configuration = (Array.isArray(configurationData)
      ? configurationData[0]
      : configurationData) as {
      sender_email: string;
      sender_name: string;
      smtp_host: string;
      smtp_port: number;
      smtp_secure: boolean;
      smtp_password: string;
      active: boolean;
    } | null;

    if (!configuration?.smtp_password || !configuration.active) {
      return jsonResponse({ error: "Email configuration is missing or inactive." }, 400);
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

    let sent = 0;
    let failed = 0;
    const failures: string[] = [];

    if (testEmail) {
      const recipient = testEmail.recipient.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
        return jsonResponse({ error: "Enter a valid test recipient email address." }, 400);
      }
      await transporter.sendMail({
        from: `"${configuration.sender_name}" <${configuration.sender_email}>`,
        to: recipient,
        subject: testEmail.subject.trim() || "Starboard email configuration test",
        text: testEmail.message.trim() || "This is a test email from Starboard.",
      });
      sent = 1;
    } else {
      const empIds = [...new Set(notices.map((notice) => String(notice.empId)))];
      const { data: users, error: usersError } = await supabase
        .from("users")
        .select("emp_id, email")
        .in("emp_id", empIds);
      if (usersError) throw usersError;
      const emailByEmpId = new Map(
        (users || []).map((user) => [String(user.emp_id), String(user.email || "")]),
      );

      for (const notice of notices) {
        const recipient = emailByEmpId.get(String(notice.empId));
        if (!recipient) {
          failed += 1;
          failures.push(String(notice.empId));
          continue;
        }
        try {
          await transporter.sendMail({
            from: `"${configuration.sender_name}" <${configuration.sender_email}>`,
            to: recipient,
            subject: `Starboard notification: ${notice.subject.replace(/^Starboard notification:\s*/i, "")}`,
            text: notice.message,
          });
          sent += 1;
        } catch {
          failed += 1;
          failures.push(String(notice.empId));
        }
      }
    }

    return jsonResponse({ sent, failed, failures });
  } catch (error) {
    console.error("Email send failed:", error);
    const message = error instanceof Error ? error.message : "Unable to send email.";
    return jsonResponse({ error: message }, 500);
  }
}
