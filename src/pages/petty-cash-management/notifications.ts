import { supabase } from "@/lib/supabase";

export interface PettyCashEmailNotice {
  empId: string;
  subject: string;
  message: string;
}

async function getEmailFunctionError(error: unknown): Promise<string> {
  if (
    typeof error === "object" &&
    error !== null &&
    "context" in error &&
    error.context instanceof Response
  ) {
    try {
      const body = await error.context.text();
      const parsed = JSON.parse(body) as { error?: string; message?: string };
      return parsed.error || parsed.message || body || `HTTP ${error.context.status}`;
    } catch {
      return `HTTP ${error.context.status}`;
    }
  }

  return error instanceof Error ? error.message : "Failed to send email notifications.";
}

export async function sendPettyCashEmailNotices(
  notices: PettyCashEmailNotice[],
): Promise<number> {
  if (notices.length === 0) return 0;

  const { data, error } = await supabase.functions.invoke("send-email", {
    body: { notices },
  });
  if (error) throw new Error(await getEmailFunctionError(error));
  const result = data as { failed?: number; error?: string } | null;
  if (result?.error) throw new Error(result.error);
  return result?.failed || 0;
}
