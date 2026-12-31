import { supabase } from "@/lib/supabase";

export interface PettyCashEmailNotice {
  empId: string;
  subject: string;
  message: string;
}

export async function sendPettyCashEmailNotices(
  notices: PettyCashEmailNotice[],
): Promise<number> {
  if (notices.length === 0) return 0;

  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Sign in before sending email notifications.");

  const response = await fetch("/.netlify/functions/send-email", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ notices }),
  });
  const responseText = await response.text();
  let result: { failed?: number; error?: string } = {};
  try {
    result = JSON.parse(responseText) as { failed?: number; error?: string };
  } catch {
    throw new Error(
      `Email function returned HTTP ${response.status} (${response.statusText || "request failed"}) instead of JSON.`,
    );
  }
  if (!response.ok) throw new Error(result.error || "Failed to send email notifications.");
  return result.failed || 0;
}
